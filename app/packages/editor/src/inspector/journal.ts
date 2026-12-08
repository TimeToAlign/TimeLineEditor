/**
 * The Journal tab's rows: the entries of the level the user works on, each
 * one sentence, newest first at every depth. A session's row holds its
 * entries as rows of their own. On the arranger the main journal; in an
 * editor the open session's entries, then the read-only earlier session of
 * the same element.
 */

import type {
  AddKind,
  EditorKind,
  Entry,
  ListedEntry,
  ParsedCommand,
  Session,
  Store,
  StyleCommand,
  View,
} from "@timetoalign/tilie-core";
import {
  ADD_KINDS,
  addressWords,
  bundleWords,
  editorKindOf,
  inBlock,
  isCommandError,
  isSessionEntry,
  listEntries,
} from "@timetoalign/tilie-core";
import { propertyWord } from "./properties.ts";
import { editorName } from "./words.ts";

/** One row of the Journal tab. */
export interface JournalRow {
  /** The entry the row reads; listed once, so it identifies the row. */
  readonly entry: Entry;
  /** `HH:MM:SS` of the entry's UTC time. */
  readonly time: string;
  readonly author: string;
  readonly text: string;
  /** Undone, every change of it, and not redone yet: listed until a new command replaces it. */
  readonly undone: boolean;
  /** Of the earlier session of the edited element, listed read only. */
  readonly earlier: boolean;
  /** A session's entries as rows, newest first; `[]` for a command. */
  readonly children: readonly JournalRow[];
}

/** What the rows are read from: the store's editing path and its innermost level. */
export type JournalSource = Pick<Store, "editing" | "listed" | "sessions">;

/**
 * The session `id` of the store's sessions. The store keeps every session
 * its entries and open editors name, so a missing one is a broken store.
 */
function sessionOf(sessions: JournalSource["sessions"], id: string): Session {
  const session = sessions[id];
  if (session === undefined) throw new RangeError(`the store holds no session ${id}`);
  return session;
}

/** The word of each kind of element `add` puts in. */
const ADD_WORDS: { readonly [kind in AddKind]: string } = {
  block: "block",
  timeline: "timeline",
  group: "group",
  measure_map: "measure map",
  child: "child timeline",
  map: "conversion map",
  region: "region",
  flow_control: "flow-control element",
  timestamp: "timestamp",
  matchstamp: "MatchStamp",
  elision: "elision",
  flow_map: "FlowMap",
  virtual_timeline: "virtual timeline",
};

/** What a session's row calls the kind of editor it was made in, before the name of its target. */
const SESSION_WORDS: { readonly [kind in EditorKind]: string } = {
  bundle: "bundle",
  group: "group",
  timeline: "timeline",
  children: "children of",
  flow: "flow control of",
};

/** The string member `member` of an added value; `null` for a value without one. */
function addedMember(value: unknown, member: "id" | "name"): string | null {
  if (typeof value !== "object" || value === null) return null;
  const found: unknown = Reflect.get(value, member);
  return typeof found === "string" ? found : null;
}

/**
 * An added block the view does not hold (its `add` undone, or the block
 * removed since), by the manifest its `add` carries, as a held block's
 * bundle is worded: its `name`, else its `id`, else as the anonymous
 * bundle; `null` for a value carrying no manifest.
 */
function carriedBundleWords(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const manifest: unknown = Reflect.get(value, "manifest");
  if (typeof manifest !== "object" || manifest === null) return null;
  return bundleWords({ name: addedMember(manifest, "name"), id: addedMember(manifest, "id") });
}

/**
 * What one `add` put in: an added block by its bundle, read from the view
 * while it holds the block, else from the manifest the command carries;
 * anything else by its kind and its name or id.
 */
function addedWords(command: Extract<ParsedCommand, { type: "add" }>, view: View): string {
  const kind = ADD_KINDS.find((item) => command[item] !== undefined);
  if (kind === undefined) return "nothing";
  const value = command[kind];
  const id = addedMember(value, "id");
  if (kind === "block" && id !== null && view.blocks[id] !== undefined) {
    return addressWords(view, { block: id });
  }
  const carried = kind === "block" ? carriedBundleWords(value) : null;
  if (carried !== null) return carried;
  const name = kind === "block" ? null : addedMember(value, "name");
  const named = name ?? id;
  const word = ADD_WORDS[kind];
  const article = /^[aeiou]/.test(word) ? "an" : "a";
  const added = named === null ? `${article} ${word}` : `${word} '${named}'`;
  return kind === "block" ? added : `${added} to ${addressWords(view, command.into)}`;
}

/** What a `style` selects: the addresses it lists, else the elements its selector matches. */
function styledWords(command: StyleCommand, view: View): string {
  const { addresses } = command.select;
  if (addresses === undefined) return "matching elements";
  const [block] = command.blocks ?? [];
  const alone = command.blocks?.length === 1 ? block : undefined;
  return addresses
    .map((address) => addressWords(view, alone === undefined ? address : inBlock(alone, address)))
    .join(", ");
}

/** One command as a sentence, every address worded (`addressWords`). */
function commandText(command: ParsedCommand, view: View): string {
  switch (command.type) {
    case "add":
      return `Added ${addedWords(command, view)}`;
    case "set": {
      const [first, ...more] = command.changes;
      const properties = Object.keys(first?.values ?? {})
        .map(propertyWord)
        .join(", ");
      const rest = more.length > 0 ? ` and ${more.length} more` : "";
      const target = first === undefined ? "" : addressWords(view, first.target);
      return `Set ${properties} of ${target}${rest}`;
    }
    case "remove":
      return `Removed ${command.targets.map((target) => addressWords(view, target)).join(", ")}`;
    case "style":
      return `Styled ${Object.keys(command.set).join(", ")} of ${styledWords(command, view)}`;
  }
}

/**
 * One entry as a sentence: its command, or the session it closed with its
 * kind, name and count of changes (at every depth), and how many of them are
 * undone while some are applied: "Edited timeline Score (2 changes)", a
 * flow-control editor's "Edited flow control of Score (2 changes)". A target
 * the view no longer holds has no kind word: what it was is not read back
 * from earlier views.
 */
function entryText(
  { entry, changes, applied }: ListedEntry,
  sessions: JournalSource["sessions"],
  view: View,
): string {
  if (!isSessionEntry(entry)) return commandText(entry.command, view);
  const session = sessionOf(sessions, entry.session);
  const { target } = session;
  const count = changes === 1 ? "1 change" : `${changes} changes`;
  const partly = applied > 0 && applied < changes ? `, ${changes - applied} undone` : "";
  // A flow session states its kind; any other is the kind its target opens.
  const kind = editorKindOf(view, target, session.kind);
  const word = isCommandError(kind) ? "" : `${SESSION_WORDS[kind]} `;
  return `Edited ${word}${editorName(view, target)} (${count}${partly})`;
}

/** The Journal tab's rows for the level the user works on, newest first. */
export function journalRows(store: JournalSource, view: View): JournalRow[] {
  const innermost = store.editing.at(-1);
  const earlier =
    innermost === undefined || innermost.earlier === null
      ? []
      : listEntries(sessionOf(store.sessions, innermost.earlier).entries, store.sessions);
  const rows = (listed: readonly ListedEntry[], isEarlier: boolean): JournalRow[] =>
    listed
      .map((item) => ({
        entry: item.entry,
        time: item.entry.time.slice(11, 19),
        author: item.entry.author,
        text: entryText(item, store.sessions, view),
        undone: item.applied === 0,
        earlier: isEarlier,
        children: rows(item.children, isEarlier),
      }))
      .reverse();
  return [...rows(store.listed, false), ...rows(earlier, true)];
}
