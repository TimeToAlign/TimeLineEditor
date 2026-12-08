/**
 * The workspace store: the current view and the command journal, which is
 * also the undo stack. Replaying the journal from the empty workspace
 * reproduces the view.
 *
 * An editor opened on an element (`open`) starts a session, a level of its
 * own above the journal: its commands are its entries. Done stores the
 * session and journals it as one entry on the level below; Cancel restores
 * that level, the sessions and the view exactly as they were at the
 * opening. `edit` makes several commands at once as one step: a closed
 * session of their own, journalled as one entry of the level they are made
 * on, so that one gesture sending them is one undo step, atomic.
 *
 * Undo and redo move by steps on the innermost level, a change being one
 * command at any depth and its owner the innermost session whose own
 * entries hold it. A change the level owns itself (a command of the open
 * editor's session, or of the main journal) is a step of its own; the
 * changes of a closed session go in runs, a step being a maximal run of
 * consecutive changes owned by one closed session. Undo reverts the level's
 * latest applied step and stops at the level's start; redo re-applies the
 * earliest undone one, so redo mirrors undo step for step. The undone
 * changes of a level are always its last ones, and a new entry on the level
 * discards them, keeping a partly undone session with its applied changes.
 *
 * The store mints the IDs of what a command creates: `dispatch` applies the
 * command with the store's minter, after the IDs the command carries, and
 * journals it with every ID it took (`ids`), so a replay mints nothing. A
 * refused command mints nothing: the minter moves on only with what the
 * store journals.
 *
 * The settings lie outside all of this: `configure` changes them at once,
 * journals nothing and is never undone, so every view the store shows
 * carries the settings last configured, whichever step it shows.
 */

import { withStatedPlacement } from "../commands/add.ts";
import { applyChanges, applyParsed } from "../commands/apply.ts";
import { parseCommand } from "../commands/parse.ts";
import type { Command } from "../commands/types.ts";
import type { CommandError, Problem } from "../errors.ts";
import { ErrorCode, isCommandError, JournalMismatchError, problem } from "../errors.ts";
import type { PathSegment } from "../json.ts";
import { compareCodePoints, jsonEqual } from "../json.ts";
import { addressKey, sameAddress } from "../manifest/address.ts";
import { toJson } from "../values.ts";
import type { Address } from "./address.ts";
import { addressWords } from "./address.ts";
import { editorSideEffect } from "./guard.ts";
import type { IdMinter } from "./ids.ts";
import { createIdMinter } from "./ids.ts";
import type {
  CommandEntry,
  EditorKind,
  Entry,
  ListedEntry,
  OpenEditor,
  OwnedChange,
  Session,
  SessionEntry,
  SessionId,
  Sessions,
} from "./sessions.ts";
import {
  changesOf,
  editorKindOf,
  isSessionEntry,
  keepChanges,
  listEntries,
  mintSessionId,
  opensIn,
  reachedSessions,
  statedKind,
} from "./sessions.ts";
import type { Granularity, View, WorkspaceSettings } from "./view.ts";
import { createView, readSettings } from "./view.ts";

/** A workspace: its view, the journal that produced it and the sessions its journal names. */
export interface Workspace {
  readonly view: View;
  readonly journal: readonly Entry[];
  readonly sessions: Sessions;
}

/**
 * A change of the settings: any of their members, each given in part; the
 * manifest files and the MatchClaim filters block by block, each block's
 * entry whole.
 */
export interface SettingsChange {
  readonly grid?: Partial<WorkspaceSettings["grid"]>;
  readonly blockDefaults?: Partial<WorkspaceSettings["blockDefaults"]>;
  readonly granularity?: Partial<Granularity>;
  readonly manifests?: WorkspaceSettings["manifests"];
  readonly matchClaimFilters?: WorkspaceSettings["matchClaimFilters"];
}

/** The options of `createStore`. */
export interface StoreOptions {
  /** Who dispatches, until `setAuthor` changes it; `"Gerhardt"` by default. */
  readonly author?: string;
  /** The time of each entry; the system clock by default. */
  readonly clock?: () => Date;
  /**
   * What mints the IDs of the elements a dispatched command creates beyond
   * those it carries; a minter of 64 random bits by default. Tests give a
   * seeded one.
   */
  readonly minter?: IdMinter;
}

/**
 * The workspace store: the current view, the journal and the open editors'
 * sessions, changed only through its methods.
 */
export interface Store {
  readonly view: View;
  /** The main level's entries holding an applied change: commands and closed sessions. */
  readonly journal: readonly Entry[];
  /**
   * The closed sessions, by id, their undone changes included until a new
   * entry discards them; `snapshot()` is the replayable form.
   */
  readonly sessions: Sessions;
  /** The editing path: the open editors, outermost first. */
  readonly editing: readonly OpenEditor[];
  /** The entries of the innermost open editor's session holding an applied change; the journal when no editor is open. */
  readonly entries: readonly Entry[];
  /** Every entry of that level in order, its undone ones included, each with its undo state. */
  readonly listed: readonly ListedEntry[];
  /** How many changes Cancel would discard; 0 when no editor is open. */
  readonly changes: number;
  /** How many editors `open` has opened since the store was created. */
  readonly openings: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /**
   * Apply a command and journal it, with the IDs of every element it
   * created as its `ids`; `null` when it was accepted.
   *
   * The store keeps the values of an accepted command as they were given,
   * not copies: the manifest it leaves, the journal entry and every reading
   * remembered by identity hold them. So a value given to `dispatch` is
   * never changed afterwards, by the caller or anyone, and is no reactive
   * proxy, whose later changes would change history in place (a Svelte
   * `$state` value is given as `$state.snapshot` of it).
   */
  dispatch(command: Command): CommandError | null;
  /**
   * `dispatch` of a command not typed: one read from JSON, as an agent
   * sends it through the test hook. Refuses what `dispatch` refuses, a
   * command `parseCommand` refuses included.
   */
  dispatchUnknown(input: unknown): CommandError | null;
  /**
   * A copy of the store's minter at its count (`IdMinter.copy`): it mints the
   * IDs the next `dispatch` mints beyond those its command carries, and
   * minting from it never advances the store's. `preview` with it shows the
   * IDs the dispatch of the same command stores.
   */
  minter(): IdMinter;
  /**
   * Change the settings: journals nothing, is never undone, and gives a new
   * view; `null` when accepted, else the first problem of the settings it
   * would leave (at `["settings", …]`).
   */
  configure(change: SettingsChange): CommandError | null;
  /** Revert the innermost level's latest applied step: one change of its own, or a closed session's run. */
  undo(): void;
  /** Re-apply the innermost level's earliest undone step. */
  redo(): void;
  /**
   * Make `commands`, in order, as one step in the editor of `target` (of
   * `kind` where given, else the one it opens, `editorKindOf`): a new closed
   * session of that editor holding their entries, journalled as one entry,
   * so that undo and redo take them as one step. With no editor open, or
   * where that editor opens inside the innermost open one, it is as if it
   * were opened, the commands dispatched in it and Done pressed; where it is
   * the innermost open editor itself, the session is an entry of that
   * editor's own session, one step of it. Elsewhere `not_inside`, as
   * `open`. Each command is applied to the view the earlier ones left, the
   * IDs it creates minted after theirs, and a command given as a function
   * is made from the earlier ones (`EditCommand`). Atomic: a refused
   * command (its own error) or an editor that does not open leaves the
   * store as it was, its minter included; no commands change nothing.
   * One command is journalled as itself on that level, as `dispatch`
   * journals it, admitted by that editor all the same. `null` when every
   * command was accepted.
   */
  edit(target: Address, commands: readonly EditCommand[], kind?: EditorKind): CommandError | null;
  /**
   * Open the editor of `target` inside the innermost open editor, of `kind`
   * where given (the flow-control editor of a root timeline), else the one the
   * target opens (`editorKindOf`); `null` when it opened.
   */
  open(target: Address, kind?: EditorKind): CommandError | null;
  /** Close the innermost editor, keeping its changes. */
  done(): void;
  /** Close the innermost editor, restoring the state at its opening. */
  cancel(): void;
  /** The workspace as Save writes it, every open editor folded as Done would fold it. */
  snapshot(): Workspace;
  setAuthor(name: string): void;
  /** Call `listener` with the view after every change of it, of a level's entries or undo state, or of `editing`; returns the unsubscriber. */
  subscribe(listener: (view: View) => void): () => void;
}

/** One command of an `edit` as the store made it: the view it left and the IDs it took, in order. */
export interface MadeCommand {
  readonly view: View;
  readonly ids: readonly string[];
}

/**
 * A command of an `edit`: the command itself, or what makes it from the
 * commands before it in the same `edit` (`MadeCommand`, in order), so that
 * a command names what an earlier one created by the ID the store gave it.
 */
export type EditCommand = Command | ((made: readonly MadeCommand[]) => Command);

/** Who dispatches when `StoreOptions.author` states nobody. */
export const DEFAULT_AUTHOR = "Gerhardt";

/** One change replayed: the index of the journal entry holding it and the view it leaves. */
interface Replayed {
  readonly entry: number;
  readonly view: View;
}

/**
 * Replay `journal` from `view`, change by change: each command in order, a
 * session's expanded from `sessions` recursively. A change the replay
 * refuses throws `JournalMismatchError` at `["journal", <index>]`, the index
 * of the journal entry holding it.
 */
function* replaying(
  view: View,
  journal: readonly Entry[],
  sessions: Sessions,
): Generator<Replayed> {
  let current = view;
  function* changes(entries: readonly Entry[], index: number): Generator<Replayed> {
    for (const entry of entries) {
      if (isSessionEntry(entry)) {
        const session = sessions[entry.session];
        if (session === undefined) throw new Error(`journal entry ${index} names no session`);
        yield* changes(session.entries, index);
        continue;
      }
      const next = applyParsed(current, entry.command);
      if (isCommandError(next)) throw new JournalMismatchError(index, ["journal", index]);
      current = next;
      yield { entry: index, view: current };
    }
  }
  for (const [index, entry] of journal.entries()) yield* changes([entry], index);
}

/** `value`, which the store's own bookkeeping holds wherever it is read. */
function held<T>(value: T | null | undefined, what: string): T {
  if (value === undefined || value === null) throw new Error(`the store has lost ${what}`);
  return value;
}

/**
 * The view a journal produces from the empty workspace, and the view after
 * each of its entries, a session's being the view after all of its changes.
 */
export function replay(journal: readonly Entry[], sessions: Sessions): View[] {
  const start = createView();
  const after = new Map<number, View>();
  for (const { entry, view } of replaying(start, journal, sessions)) after.set(entry, view);
  const views = [start];
  for (const index of journal.keys()) {
    views.push(after.get(index) ?? held(views.at(-1), "the view before an entry"));
  }
  return views;
}

/** The keys of two objects, those of `left` first, each once. */
function keysOf(left: object, right: object): string[] {
  return [...new Set([...Object.keys(left), ...Object.keys(right)])];
}

/**
 * The first member in which two objects differ, as JSON, in the order of
 * `keysOf`; `undefined` when they hold the same members.
 */
function firstDifference(left: object, right: object): string | undefined {
  const was = new Map(Object.entries(left));
  const now = new Map(Object.entries(right));
  return keysOf(left, right).find((key) => {
    const a = was.get(key);
    const b = now.get(key);
    return a !== b && (!was.has(key) || !now.has(key) || !jsonEqual(a, b));
  });
}

/**
 * The first path at which `replayed` differs from `view`: its name
 * (`["name"]`), its `graphical` (`["graphical"]`), its arrangement
 * (`["arrangement"]`, an absent one as none), a block one of them lacks
 * (`["blocks", <id>]`) or a member of a block both hold (`["blocks", <id>,
 * <member>]`), blocks in code-point order of their ids; `undefined` when
 * they are the same. The settings are no command's, so never compared.
 */
function viewDifference(replayed: View, view: View): PathSegment[] | undefined {
  if (replayed.name !== view.name) return ["name"];
  if (!jsonEqual(replayed.graphical, view.graphical)) return ["graphical"];
  if (!jsonEqual(replayed.arrangement ?? null, view.arrangement ?? null)) return ["arrangement"];
  for (const id of keysOf(replayed.blocks, view.blocks).sort(compareCodePoints)) {
    const was = replayed.blocks[id];
    const now = view.blocks[id];
    if (was === now) continue;
    if (was === undefined || now === undefined) return ["blocks", id];
    const member = firstDifference(was, now);
    if (member !== undefined) return ["blocks", id, member];
  }
  return undefined;
}

/**
 * The view after each of a workspace's changes (`replaying` its journal),
 * from the empty workspace; the last is the workspace's own view. Throws
 * `JournalMismatchError` when a journal entry is refused (its index, at
 * `["journal", <index>]`) or when the replay does not reproduce the
 * workspace's view (the number of entries replayed, at the first differing
 * path): the journal is the authority, and a view it does not produce is
 * no view of it.
 */
function verified(workspace: Workspace): View[] {
  const start = createView();
  const views = [start];
  for (const { view } of replaying(start, workspace.journal, workspace.sessions)) views.push(view);
  const path = viewDifference(held(views.at(-1), "the replayed view"), workspace.view);
  if (path !== undefined) throw new JournalMismatchError(workspace.journal.length, path);
  views[views.length - 1] = workspace.view;
  return views;
}

/** One level of the store: the main journal, or the session of one open editor. */
interface Level {
  /** `null` for the main journal. */
  readonly editor: OpenEditor | null;
  /** The level's entries in order, its undone ones included. */
  entries: Entry[];
  /**
   * The level's changes in order (`changesOf(entries)`), the undone ones
   * last; the level's own are owned by its session, or by none on the main
   * journal.
   */
  readonly changes: OwnedChange[];
  /** How many of `changes` are applied. */
  applied: number;
  /**
   * `views[k]` is the view after the level's first k changes, where it is
   * known; `views[applied]`, the current view, always is, and so is
   * `views[0]` on an editor's level. `viewAt` fills the gaps, and every
   * change of the store forgets the old ones again (`forgetViews`).
   */
  readonly views: View[];
  /** The applied changes at the opening, which Cancel's count compares by their command entries. */
  readonly opening: readonly OwnedChange[];
  /** Whether the opening took a session entry off the level below. */
  readonly unfolded: boolean;
  /** The level below as it was at the opening, which Cancel puts back. */
  readonly below: Level | null;
  /** The sessions at the opening. */
  readonly sessions: Sessions;
}

/** How many views on either side of its current one a level keeps: the latest undos and redos step to the very views. */
export const RECENT_VIEWS = 64;

/**
 * Further away, a level keeps the view after every `VIEW_CHECKPOINT`-th
 * change only, and an undo or a redo there replays the changes from the
 * known view before it (at most `VIEW_CHECKPOINT − 1`, `viewAt`), so a long
 * session holds one view in this many, not one for every change: each holds
 * the whole manifest a change made.
 */
export const VIEW_CHECKPOINT = 16;

/**
 * Let go of the views of `level` more than `RECENT_VIEWS` changes away from
 * its current one that lie on no checkpoint (`VIEW_CHECKPOINT`); the view
 * before its first change is kept.
 */
function forgetViews(level: Level): void {
  const { applied, views } = level;
  // A sparse array: `forEach` visits the views known only.
  views.forEach((_, k) => {
    if (k > 0 && Math.abs(k - applied) > RECENT_VIEWS && k % VIEW_CHECKPOINT !== 0) {
      delete views[k];
    }
  });
}

/** Whether two JSON values are equal, member by member; a part both share is equal at once. */
function sameContent(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) {
    return false;
  }
  if (Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false;
  if (Array.isArray(left)) {
    const items = right as readonly unknown[];
    return left.length === items.length && left.every((item, k) => sameContent(item, items[k]));
  }
  const members = right as Readonly<Record<string, unknown>>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(members).length &&
    keys.every(
      (key) =>
        Object.hasOwn(members, key) &&
        sameContent((left as Readonly<Record<string, unknown>>)[key], members[key]),
    )
  );
}

/**
 * Whether `view` holds what `other` holds; `false` against no view. An undo
 * or a redo to a view the store let go (`forgetViews`) gives a new object
 * equal to it, so a view compared with one held elsewhere (the view last
 * saved) is compared by content where it is not that very object. The parts
 * two views of one store share are the same objects, so only the parts a
 * change made are walked.
 */
export function sameView(view: View, other: View | null): boolean {
  return other !== null && sameContent(view, other);
}

/** A level's own copy, which the store changes while the original stays as it was. */
function copyLevel(level: Level): Level {
  return {
    ...level,
    entries: [...level.entries],
    changes: [...level.changes],
    views: level.views.slice(),
  };
}

/** Whether a closed session edited `target` in an editor of `kind`. */
function sameSessionTarget(
  session: { readonly target: Address; readonly kind?: EditorKind } | undefined,
  target: Address,
  kind: EditorKind,
) {
  return (
    session !== undefined &&
    sameAddress(session.target, target) &&
    session.kind === statedKind(kind)
  );
}

/** The closed session of an editor of `kind` on `target`, its kind stated where its target does not tell it. */
function sessionOf(target: Address, kind: EditorKind, entries: readonly Entry[]): Session {
  const stated = statedKind(kind);
  return stated === undefined ? { target, entries } : { target, kind: stated, entries };
}

/**
 * A store holding `workspace`, its journal verified first: replaying it from
 * the empty workspace must reproduce the workspace's view, or
 * `JournalMismatchError` is thrown.
 */
export function createStore(workspace: Workspace, options: StoreOptions = {}): Store {
  const clock = options.clock ?? (() => new Date());
  // Replaced by the copy a change minted from once the store journals the change.
  let minter = options.minter ?? createIdMinter();
  let author = options.author ?? DEFAULT_AUTHOR;
  let sessions: Sessions = workspace.sessions;
  const loaded = changesOf(workspace.journal, sessions);
  const loadedViews = verified(workspace);
  // The main level first, then one level per open editor.
  const levels: Level[] = [
    {
      editor: null,
      entries: [...workspace.journal],
      changes: loaded,
      applied: loaded.length,
      views: loadedViews,
      opening: [],
      unfolded: false,
      below: null,
      sessions,
    },
  ];
  let editing: readonly OpenEditor[] = [];
  let openings = 0;
  const listeners = new Set<(view: View) => void>();
  // Counts the changes of the store, so the derived getters are computed once per state.
  let revision = 0;
  let settings = workspace.view.settings;
  // A view with the current settings, by the view it is made from; emptied when they change.
  let configured = new WeakMap<View, View>();
  /** `view` with the current settings, the same object while they are its own. */
  const withSettings = (view: View): View => {
    if (view.settings === settings) return view;
    let shown = configured.get(view);
    if (shown === undefined) {
      shown = { ...view, settings };
      configured.set(view, shown);
    }
    return shown;
  };
  const top = () => held(levels.at(-1), "its main level");
  const current = () => withSettings(held(top().views[top().applied], "its current view"));
  forgetViews(held(levels[0], "its main level"));
  const notify = () => {
    forgetViews(top());
    revision += 1;
    for (const listener of [...listeners]) listener(current());
  };
  const stamp = () => ({ author, time: clock().toISOString() });

  /** `compute`, computed again only after the store changed. */
  const cached = <T>(compute: () => T): (() => T) => {
    let at = -1;
    let value: T;
    return () => {
      if (at !== revision) {
        value = compute();
        at = revision;
      }
      return value;
    };
  };

  /** The view after the level's first `k` changes, applying them from the latest view it knows. */
  const viewAt = (level: Level, k: number): View => {
    let known = k;
    while (known > 0 && level.views[known] === undefined) known -= 1;
    // Only the main level may not know its first view: the empty workspace.
    if (level.views[known] === undefined) level.views[known] = createView();
    for (let next = known + 1; next <= k; next += 1) {
      if (level.views[next] !== undefined) continue;
      const change = held(level.changes[next - 1], `change ${next - 1}`);
      const view = applyParsed(held(level.views[next - 1], "a known view"), change.entry.command);
      if (isCommandError(view)) {
        throw new Error(`change ${next - 1} is refused: ${view.code} ${view.message}`);
      }
      level.views[next] = view;
    }
    return held(level.views[k], `the view after change ${k}`);
  };

  /**
   * Whether the level's changes `k − 1` and `k` belong to one step: both
   * owned by the same closed session, never by the level itself.
   */
  const joined = (level: Level, k: number): boolean => {
    const owner = level.changes[k - 1]?.owner;
    return (
      owner !== undefined &&
      owner !== (level.editor?.session ?? null) &&
      level.changes[k]?.owner === owner
    );
  };

  /** How many changes an entry holds. */
  const count = (entry: Entry): number =>
    isSessionEntry(entry) ? changesOf([entry], sessions).length : 1;

  /** The level's last entry holding an applied change, with the number of changes before it. */
  const lastApplied = (level: Level): { index: number; start: number } | null => {
    let start = level.changes.length;
    for (let index = level.entries.length - 1; index >= 0; index -= 1) {
      start -= count(held(level.entries[index], `entry ${index}`));
      if (start < level.applied) return { index, start };
    }
    return null;
  };

  /** The level's entries holding an applied change. */
  const appliedEntries = (level: Level): Entry[] =>
    level.entries.slice(0, (lastApplied(level)?.index ?? -1) + 1);

  const journal = cached(() => appliedEntries(held(levels[0], "its main level")));
  const entries = cached(() => appliedEntries(top()));
  const listed = cached(() => listEntries(top().entries, sessions, top().applied));

  /** Discard the level's undone changes: a session left with none goes, one left with some keeps those. */
  const discard = (level: Level) => {
    if (level.applied === level.changes.length) return;
    const kept = keepChanges(level.entries, level.applied, sessions);
    level.entries = kept.entries;
    sessions = kept.sessions;
    level.changes.length = level.applied;
    level.views.length = level.applied + 1;
  };

  const drop = (gone: SessionId) => {
    sessions = Object.fromEntries(Object.entries(sessions).filter(([id]) => id !== gone));
  };

  /** Whether the editor of `kind` on `target` opens inside the editor `outer` (`opensIn`). */
  const inside = (outer: OpenEditor, target: Address, kind: EditorKind): boolean =>
    opensIn(current(), outer, target, kind);

  /** `not_inside` where the editor of `kind` on `target` does not open in the innermost open editor. */
  const notInside = (target: Address, kind: EditorKind): CommandError | null => {
    const { editor } = top();
    if (editor === null || inside(editor, target, kind)) return null;
    return problem(
      ErrorCode.notInside,
      `${addressWords(current(), target)} does not lie inside ${addressWords(current(), editor.target)}`,
      [addressKey(target)],
    );
  };

  /**
   * `command` read (`parseCommand`, the one reading of every command the
   * store applies, typed or not) and applied to `before` with `ids`, a copy
   * of the store's minter, as the editor `editor` admits it
   * (`editorSideEffect`; none for the main journal): the entry journalling
   * it, with every ID it took, the IDs and the view it leaves.
   */
  const accepted = (
    before: View,
    command: unknown,
    editor: OpenEditor | null,
    ids: IdMinter,
  ): { entry: CommandEntry; made: MadeCommand } | CommandError => {
    const read = parseCommand(command);
    if (isCommandError(read)) return read;
    const stated = withStatedPlacement(before, read);
    const applied = applyChanges(before, stated, true, ids);
    if (isCommandError(applied)) return applied;
    const { taken } = applied.changes.ids;
    const parsed = taken.length === 0 ? stated : { ...stated, ids: [...taken] };
    const next = applied.view;
    if (editor !== null) {
      const refused = editorSideEffect(before, next, editor, stated, applied.changes);
      if (refused !== null) return refused;
    }
    // Every value of an accepted command has been read, so it has a JSON form.
    const json = toJson(parsed, []);
    const stored = isCommandError(json) ? json : parseCommand(json);
    if (isCommandError(stored))
      throw new Error(`an accepted command has no JSON form: ${stored.message}`);
    return { entry: { command: stored, ...stamp() }, made: { view: next, ids: taken } };
  };

  /** Journal `entry`, leading to `view`, as the level's own change: a step of its own. */
  const push = (level: Level, entry: CommandEntry, view: View) => {
    level.entries.push(entry);
    level.changes.push({ entry, owner: level.editor?.session ?? null });
    level.applied += 1;
    level.views[level.applied] = view;
  };

  /** Apply `command` on the innermost level and journal it: `dispatch`, typed or not. */
  const dispatched = (command: unknown): CommandError | null => {
    const level = top();
    const ids = minter.copy();
    const next = accepted(current(), command, level.editor, ids);
    if (isCommandError(next)) return next;
    minter = ids;
    discard(level);
    push(level, next.entry, next.made.view);
    notify();
    return null;
  };

  const close = () => {
    levels.pop();
    editing = editing.slice(0, -1);
  };

  return {
    get view() {
      return current();
    },
    get journal() {
      return journal();
    },
    get sessions() {
      return sessions;
    },
    get editing() {
      return editing;
    },
    get entries() {
      return entries();
    },
    get listed() {
      return listed();
    },
    get changes() {
      const level = top();
      if (level.editor === null) return 0;
      const { opening, changes, applied } = level;
      let common = 0;
      while (
        common < opening.length &&
        common < applied &&
        opening[common]?.entry === changes[common]?.entry
      ) {
        common += 1;
      }
      return opening.length - common + (applied - common);
    },
    get openings() {
      return openings;
    },
    get canUndo() {
      return top().applied > 0;
    },
    get canRedo() {
      const level = top();
      return level.applied < level.changes.length;
    },
    dispatch: dispatched,
    dispatchUnknown: dispatched,
    minter: () => minter.copy(),
    configure(change) {
      const merged = {
        grid: { ...settings.grid, ...change.grid },
        blockDefaults: { ...settings.blockDefaults, ...change.blockDefaults },
        granularity: { ...settings.granularity, ...change.granularity },
        manifests: { ...settings.manifests, ...change.manifests },
        matchClaimFilters: { ...settings.matchClaimFilters, ...change.matchClaimFilters },
      };
      const problems: Problem[] = [];
      const read = readSettings(merged, ["settings"], problems);
      const [first] = problems;
      if (first !== undefined) return first;
      if (read === undefined) throw new Error("settings read without a problem are settings");
      if (jsonEqual(read, settings)) return null;
      // A member the change leaves as it was stays the same object, so its identity says whether it changed.
      const kept = <M extends keyof WorkspaceSettings>(member: M): WorkspaceSettings[M] =>
        jsonEqual(read[member], settings[member]) ? settings[member] : read[member];
      settings = {
        grid: kept("grid"),
        blockDefaults: kept("blockDefaults"),
        granularity: kept("granularity"),
        manifests: kept("manifests"),
        matchClaimFilters: kept("matchClaimFilters"),
      };
      configured = new WeakMap();
      notify();
      return null;
    },
    undo() {
      const level = top();
      if (level.applied === 0) return;
      do {
        level.applied -= 1;
      } while (joined(level, level.applied));
      viewAt(level, level.applied);
      notify();
    },
    redo() {
      const level = top();
      if (level.applied === level.changes.length) return;
      do {
        level.applied += 1;
      } while (joined(level, level.applied));
      viewAt(level, level.applied);
      notify();
    },
    edit(target, commands, asked) {
      const kind = editorKindOf(current(), target, asked);
      if (isCommandError(kind)) return kind;
      const level = top();
      const open = level.editor;
      if (open === null || !sameAddress(open.target, target) || open.kind !== kind) {
        const refused = notInside(target, kind);
        if (refused !== null) return refused;
      }
      let session = mintSessionId();
      while (Object.hasOwn(sessions, session)) session = mintSessionId();
      const editor: OpenEditor = { session, target, kind, earlier: null };
      const ids = minter.copy();
      const entries: CommandEntry[] = [];
      const made: MadeCommand[] = [];
      for (const given of commands) {
        const command = typeof given === "function" ? given(made) : given;
        const next = accepted(made.at(-1)?.view ?? current(), command, editor, ids);
        if (isCommandError(next)) return next;
        entries.push(next.entry);
        made.push(next.made);
      }
      const [only] = entries;
      if (only === undefined) return null;
      minter = ids;
      discard(level);
      if (entries.length === 1) {
        push(level, only, held(made[0], "change 0").view);
        notify();
        return null;
      }
      sessions = { ...sessions, [session]: sessionOf(target, kind, entries) };
      level.entries.push({ session, ...stamp() });
      // The session's changes, owned by it and not by the level, form one run: one step.
      for (const [k, entry] of entries.entries()) {
        level.changes.push({ entry, owner: session });
        level.applied += 1;
        level.views[level.applied] = held(made[k], `change ${k}`).view;
      }
      notify();
      return null;
    },
    open(target, asked) {
      const kind = editorKindOf(current(), target, asked);
      if (isCommandError(kind)) return kind;
      const refused = notInside(target, kind);
      if (refused !== null) return refused;
      const original = top();
      const opened = sessions;
      const below = copyLevel(original);
      levels[levels.length - 1] = below;
      const last = lastApplied(below);
      const entry = last === null ? undefined : below.entries[last.index];
      let level: Level;
      if (
        last !== null &&
        entry !== undefined &&
        isSessionEntry(entry) &&
        sameSessionTarget(sessions[entry.session], target, kind)
      ) {
        // The level's last entry holding an applied change is a session of the
        // same target: it is unfolded, its applied changes the editor's
        // entries, its undone ones the editor's to redo. Its own changes keep
        // their owner, now the open level's, so they step one at a time.
        const { index, start } = last;
        const total = count(entry);
        viewAt(below, start);
        level = {
          editor: { session: entry.session, target, kind, earlier: null },
          entries: [...held(sessions[entry.session], `session ${entry.session}`).entries],
          changes: below.changes.slice(start, start + total),
          applied: below.applied - start,
          views: below.views.slice(start, start + total + 1),
          opening: below.changes.slice(start, below.applied),
          unfolded: true,
          below: original,
          sessions: opened,
        };
        // The undone entries after it stay on the level below until Done discards them.
        below.entries.splice(index, 1);
        below.changes.splice(start, total);
        below.applied = start;
        below.views.length = start + 1;
        drop(entry.session);
      } else {
        const earlier = below.entries
          .slice(0, (last?.index ?? -1) + 1)
          .findLast(
            (item) =>
              isSessionEntry(item) && sameSessionTarget(sessions[item.session], target, kind),
          ) as SessionEntry | undefined;
        let session = mintSessionId();
        while (Object.hasOwn(sessions, session)) session = mintSessionId();
        level = {
          editor: { session, target, kind, earlier: earlier?.session ?? null },
          entries: [],
          changes: [],
          applied: 0,
          views: [current()],
          opening: [],
          unfolded: false,
          below: original,
          sessions: opened,
        };
      }
      levels.push(level);
      editing = [...editing, held(level.editor, "the editor it opened")];
      openings += 1;
      notify();
      return null;
    },
    done() {
      const level = top();
      if (level.editor === null) return;
      discard(level);
      close();
      const below = top();
      // Taking an unfolded session off the level below changed that level, so
      // its undone changes go even when the session closes without entries.
      if (level.entries.length > 0 || level.unfolded) discard(below);
      if (level.entries.length > 0) {
        const { session, target, kind } = level.editor;
        sessions = { ...sessions, [session]: sessionOf(target, kind, level.entries) };
        below.entries.push({ session, ...stamp() });
        // The session's own changes, owned by it, now go in runs below.
        for (let k = 1; k <= level.applied; k += 1) {
          below.changes.push(held(level.changes[k - 1], `change ${k - 1}`));
          const view = level.views[k];
          if (view !== undefined) below.views[below.applied + k] = view;
        }
        below.applied += level.applied;
      }
      notify();
    },
    cancel() {
      const level = top();
      if (level.editor === null) return;
      close();
      levels[levels.length - 1] = held(level.below, "the level below an editor");
      sessions = level.sessions;
      notify();
    },
    snapshot() {
      let all = sessions;
      /** The level's applied changes only, a partly undone session with its applied ones. */
      const applied = (level: Level): Entry[] => {
        if (level.applied === level.changes.length) return [...level.entries];
        const kept = keepChanges(level.entries, level.applied, all);
        all = kept.sessions;
        return kept.entries;
      };
      let carried: SessionEntry | null = null;
      for (const level of levels.slice(1).reverse()) {
        const { session, target, kind } = held(level.editor, "an editor's session");
        const entries = applied(level);
        if (carried !== null) entries.push(carried);
        carried = null;
        if (entries.length === 0) continue;
        all = { ...all, [session]: sessionOf(target, kind, entries) };
        carried = { session, ...stamp() };
      }
      const journal = applied(held(levels[0], "its main level"));
      if (carried !== null) journal.push(carried);
      return { view: current(), journal, sessions: reachedSessions(journal, all) };
    },
    setAuthor(name) {
      author = name;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
