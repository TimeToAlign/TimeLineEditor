/**
 * The workspace file, `<name>.tle.json`: `{meta, name, settings, graphical,
 * blocks, journal, sessions}` written by TimeToShare's `dumps` as pretty JSON
 * and read losslessly by its `parseJson`. Any other format or version refuses the file before
 * anything else is read; any unknown member and any invalid manifest refuses
 * it too, and so does a session that the journal does not reach exactly
 * once. A file stating no `name` holds a workspace named `untitled`; a
 * workspace or block without an arrangement states none, and a file stating
 * `arrangement: null` holds none; a shown block states no `hidden`, and a
 * file stating `hidden: false` holds a shown block.
 */

import { dumps, parseJson } from "@timetoalign/timetoshare";
import { parseCommand } from "../commands/parse.ts";
import type { LoadError, Problem } from "../errors.ts";
import { ErrorCode, isCommandError, isLoadError, problem } from "../errors.ts";
import type { JsonObject, PathSegment } from "../json.ts";
import { isJsonObject, showJson } from "../json.ts";
import { normalizeManifest } from "../manifest/io.ts";
import type { Manifest } from "../manifest/types.ts";
import type { MemberReader as Reader } from "../values.ts";
import {
  readBoolean,
  readExact,
  readFinite,
  readGraphical,
  readName,
  readPlaces,
  readString,
} from "../values.ts";
import { readAddress } from "./address.ts";
import type { Block } from "./blocks.ts";
import { BLOCK_MEMBERS } from "./blocks.ts";
import type { Entry, Session, SessionId, Sessions } from "./sessions.ts";
import { isSessionEntry, reachedSessions, SESSION_ID } from "./sessions.ts";
import type { Workspace } from "./store.ts";
import type { CanvasArrangement, View, WorkspaceSettings } from "./view.ts";
import {
  createView,
  locationPath,
  PLACEMENT_READERS,
  readCanvasArrangement,
  readItemArrangement,
  readSettings,
  structureProblems,
  UNTITLED_WORKSPACE,
  WORKSPACE_META,
} from "./view.ts";

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** A reader that pushes its problems and returns `undefined` on failure. */
function collecting(
  problems: Problem[],
  read: (value: unknown, path: readonly PathSegment[]) => unknown,
): Reader {
  return (value, path) => {
    const result = read(value, path);
    if (isCommandError(result)) {
      problems.push(result);
      return undefined;
    }
    return result;
  };
}

const META: { readonly [member: string]: Reader } = {
  format: (value, path) =>
    value === WORKSPACE_META.format
      ? value
      : problem(ErrorCode.unsupportedFormat, "not a TimeLineEditor workspace", path),
  version: (value, path) => {
    if (value === WORKSPACE_META.version) return value;
    const older =
      typeof value === "number" && Number.isInteger(value) && value < WORKSPACE_META.version;
    return problem(
      ErrorCode.unsupportedVersion,
      older
        ? `workspace version ${showJson(value)} was written before IDs were journaled and must be imported again: import its manifests into a new workspace`
        : `workspace version ${showJson(value)} is not supported; this editor reads version ${WORKSPACE_META.version} only`,
      path,
    );
  },
};

function readManifest(value: unknown, path: readonly PathSegment[]): Manifest | Problem[] {
  const manifest = normalizeManifest(value);
  if (!isLoadError(manifest)) return manifest;
  return manifest.problems.map((item) => ({
    ...item,
    path: [...path, ...item.path],
  }));
}

function readBlock(problems: Problem[]): Reader {
  const readers: { [member: string]: Reader } = {
    ...PLACEMENT_READERS,
    id: readString,
    parent: (value, path) => (value === null ? null : readString(value, path)),
    index: readString,
    x: readFinite,
    y: readFinite,
    places: readPlaces,
    manifest: (value, path) => {
      const manifest = readManifest(value, path);
      if (!Array.isArray(manifest)) return manifest;
      problems.push(...manifest);
      return undefined;
    },
  };
  return (value, path) => {
    // The arrangement and `hidden` are the members a block may leave out.
    const stated = (member: string) => isJsonObject(value) && Object.hasOwn(value, member);
    const block = readExact(
      value,
      path,
      {
        ...readers,
        ...(stated("arrangement") ? { arrangement: readItemArrangement } : {}),
        ...(stated("hidden") ? { hidden: readBoolean } : {}),
      },
      problems,
    );
    if (block === undefined) return undefined;
    const members = BLOCK_MEMBERS.map((member) => [member, block[member]]);
    const after = BLOCK_MEMBERS.indexOf("places") + 1;
    if (block.hidden === true) members.splice(after, 0, ["hidden", true]);
    if (block.arrangement !== undefined && block.arrangement !== null) {
      members.splice(after, 0, ["arrangement", block.arrangement]);
    }
    return Object.fromEntries(members);
  };
}

const readTime: Reader = (time, at) =>
  typeof time === "string" && TIME.test(time)
    ? time
    : problem(ErrorCode.invalidValue, "time is ISO 8601 UTC with milliseconds", at);

const readSessionId: Reader = (id, at) =>
  typeof id === "string" && SESSION_ID.test(id)
    ? id
    : problem(ErrorCode.invalidValue, "a session id is ten characters of 0-9 and a-z", at);

/** An entry: `{command, author, time}`, or `{session, author, time}` when it names a session. */
function readEntry(problems: Problem[]): Reader {
  const command: Reader = (value, at) => {
    const parsed = parseCommand(value);
    return isCommandError(parsed) ? { ...parsed, path: [...at, ...parsed.path] } : parsed;
  };
  return (value, path) =>
    readExact(
      value,
      path,
      isJsonObject(value) && Object.hasOwn(value, "session")
        ? { session: readSessionId, author: readString, time: readTime }
        : { command, author: readString, time: readTime },
      problems,
    );
}

/** A list of entries: the journal, or a session's entries. */
function readEntries(problems: Problem[]): Reader {
  return collecting(problems, (items, path) => {
    if (!Array.isArray(items)) return problem(ErrorCode.invalidValue, "expected an array", path);
    const read = readEntry(problems);
    const result: Entry[] = [];
    let complete = true;
    for (const [index, item] of items.entries()) {
      const entry = read(item, [...path, index]);
      if (entry === undefined) complete = false;
      else result.push(entry as Entry);
    }
    return complete ? result : undefined;
  });
}

/**
 * A session: `{target, entries}`, and `kind: "children"` for a children
 * editor's or `kind: "flow"` for a flow-control editor's, whose target, a
 * timeline, would open the timeline editor; the kind is written only there.
 */
function readSessions(problems: Problem[]): Reader {
  const session: Reader = (value, path) => {
    if (!isJsonObject(value) || !Object.hasOwn(value, "kind")) return exact(value, path);
    const { kind, ...rest } = value;
    if (kind !== "flow" && kind !== "children") {
      problems.push(
        problem(ErrorCode.invalidValue, "a session states only the kind children or flow", [
          ...path,
          "kind",
        ]),
      );
      return undefined;
    }
    const read = exact(rest, path);
    return read === undefined ? undefined : { target: read.target, kind, entries: read.entries };
  };
  const exact = (value: unknown, path: readonly PathSegment[]) =>
    readExact(
      value,
      path,
      {
        target: (target, at) => readAddress(target, at),
        entries: (entries, at) => {
          // A session without entries is never closed with Done.
          if (Array.isArray(entries) && entries.length === 0) {
            return problem(ErrorCode.invalidValue, "a session holds at least one entry", at);
          }
          return readEntries(problems)(entries, at);
        },
      },
      problems,
    );
  return collecting(problems, (items, path) => {
    if (!isJsonObject(items)) return problem(ErrorCode.invalidValue, "expected an object", path);
    const result: { [id: SessionId]: Session } = {};
    let complete = true;
    for (const [id, item] of Object.entries(items as JsonObject)) {
      const at = [...path, id];
      const bad = readSessionId(id, at);
      if (isCommandError(bad)) problems.push(bad);
      const read = isCommandError(bad) ? undefined : session(item, at);
      if (read === undefined) complete = false;
      else result[id] = read as Session;
    }
    return complete ? result : undefined;
  });
}

/**
 * The problems of how a journal names its sessions: every session entry in
 * turn, the journal's, then each session's, names a session no earlier
 * entry named (else `unknown_session` or `session_referenced_twice`); then
 * every session is reached from the journal (else `unreferenced_session`,
 * also for sessions that only name each other).
 */
function sessionProblems(journal: readonly Entry[], sessions: Sessions): Problem[] {
  const problems: Problem[] = [];
  const named = new Set<SessionId>();
  const check = (entries: readonly Entry[], path: readonly PathSegment[]) => {
    for (const [index, entry] of entries.entries()) {
      if (!isSessionEntry(entry)) continue;
      const at = [...path, index, "session"];
      if (!Object.hasOwn(sessions, entry.session)) {
        problems.push(problem(ErrorCode.unknownSession, `${entry.session} names no session`, at));
      } else if (named.has(entry.session)) {
        problems.push(
          problem(
            ErrorCode.sessionReferencedTwice,
            `session ${entry.session} is named by more than one entry`,
            at,
          ),
        );
      } else named.add(entry.session);
    }
  };
  check(journal, ["journal"]);
  for (const [id, session] of Object.entries(sessions)) {
    check(session.entries, ["sessions", id, "entries"]);
  }
  const reached = reachedSessions(journal, sessions);
  for (const id of Object.keys(sessions)) {
    if (!Object.hasOwn(reached, id)) {
      problems.push(
        problem(ErrorCode.unreferencedSession, `session ${id} is reached from no journal entry`, [
          "sessions",
          id,
        ]),
      );
    }
  }
  return problems;
}

/** An old `location` (`locationPath`) of a block's manifest file that leads above the workspace's folder. */
export interface OutsideLocation {
  readonly block: string;
  readonly location: string;
}

/**
 * The old `location`s of the workspace file `text` (files written before
 * folders) that lead above the workspace file's folder, by block in the
 * file's order: `readWorkspace` reads each such entry without a path, so
 * no granted folder serves its manifest's file. Empty for a file that does
 * not parse, and for one stating no such location.
 */
export function outsideLocations(text: string): readonly OutsideLocation[] {
  if (!text.includes('"location"')) return [];
  let value: unknown;
  try {
    value = parseJson(text);
  } catch {
    return [];
  }
  const settings = isJsonObject(value) ? value.settings : undefined;
  const manifests = isJsonObject(settings) ? settings.manifests : undefined;
  if (!isJsonObject(manifests)) return [];
  return Object.entries(manifests).flatMap(([block, entry]) =>
    isJsonObject(entry) &&
    !Object.hasOwn(entry, "path") &&
    typeof entry.location === "string" &&
    locationPath(entry.location) === null
      ? [{ block, location: entry.location }]
      : [],
  );
}

/** Read a workspace file: the workspace, or every problem found. */
export function readWorkspace(text: string): Workspace | LoadError {
  let value: unknown;
  try {
    value = parseJson(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return { problems: [problem(ErrorCode.invalidJson, message, [])] };
  }
  const problems: Problem[] = [];
  // A file of another format or version is refused for that alone: its other
  // members follow rules this editor does not know.
  if (isJsonObject(value) && isJsonObject(value.meta)) {
    readExact(value.meta, ["meta"], META, problems);
    if (problems.length > 0) return { problems };
  }
  const blocks = collecting(problems, (items, path) => {
    if (!isJsonObject(items)) return problem(ErrorCode.invalidValue, "expected an object", path);
    const read = readBlock(problems);
    const result: { [id: string]: Block } = {};
    let complete = true;
    for (const [id, item] of Object.entries(items as JsonObject)) {
      const block = read(item, [...path, id]);
      if (block === undefined) complete = false;
      else result[id] = block as Block;
    }
    return complete ? result : undefined;
  });
  // The name and the arrangement are the members a file may leave out.
  const stated = isJsonObject(value) && Object.hasOwn(value, "name");
  const arranged = isJsonObject(value) && Object.hasOwn(value, "arrangement");
  const top = readExact(
    value,
    [],
    {
      meta: (meta, path) => readExact(meta, path, META, problems),
      ...(stated ? { name: readName } : {}),
      ...(arranged ? { arrangement: readCanvasArrangement } : {}),
      settings: (settings, path) => readSettings(settings, path, problems, true),
      graphical: readGraphical,
      blocks,
      journal: readEntries(problems),
      sessions: readSessions(problems),
    },
    problems,
  );
  if (top === undefined) return { problems };
  const view: View = {
    meta: WORKSPACE_META,
    name: stated ? (top.name as string) : UNTITLED_WORKSPACE,
    settings: top.settings as WorkspaceSettings,
    graphical: top.graphical as View["graphical"],
    ...(top.arrangement === undefined || top.arrangement === null
      ? {}
      : { arrangement: top.arrangement as CanvasArrangement }),
    blocks: top.blocks as View["blocks"],
  };
  const structure = structureProblems(view);
  if (structure.length > 0) return { problems: structure };
  const journal = top.journal as readonly Entry[];
  const sessions = top.sessions as Workspace["sessions"];
  const named = sessionProblems(journal, sessions);
  if (named.length > 0) return { problems: named };
  return { view, journal, sessions };
}

/** Put `value` in the outline of the workspace file, as a mark when it is an object. */
type Mark = (value: unknown) => unknown;

/** The member of a mark: a key no member of a workspace file states. */
const MARK = "\u0000";

/**
 * A mark `{"\u0000": n}` as pretty JSON writes it at the column of its
 * closing brace (the first group); the second group is `n`.
 */
const MARKED = /\{\n( *) {2}"\\u0000": (\d+)\n\1\}/g;

/**
 * The text of every manifest and entry written so far, by the object and
 * the column its first line stands at. Neither is ever changed in place (a
 * command makes new objects), so the text stays the object's as long as the
 * object lives, and a workspace written again after a change writes anew
 * only the manifests and entries that change made.
 */
const WRITTEN = new WeakMap<object, Map<number, string>>();

/** The text before and after a value wrapped in arrays to stand at a column, by column. */
const WRAPPINGS = new Map<number, readonly [string, string]>();

/**
 * The array lines `dumps` writes around a value wrapped in `column / 2`
 * arrays, which put its first line at `column` and every one of its levels
 * as deep as it stands in the workspace.
 */
function wrapping(column: number): readonly [string, string] {
  const known = WRAPPINGS.get(column);
  if (known !== undefined) return known;
  let before = "";
  let after = "\n";
  for (let level = 0; level < column / 2; level += 1) {
    before += `[\n${" ".repeat(2 * level + 2)}`;
    after = `\n${" ".repeat(2 * level)}]${after}`;
  }
  const made = [before, after] as const;
  WRAPPINGS.set(column, made);
  return made;
}

/**
 * The pretty JSON of `value` standing at `column` of a larger value, as
 * `dumps` writes it there: `value` wrapped in arrays to that depth, so
 * `dumps` checks its depth as in the whole and, the value being no
 * manifest at the top, writes it in the order it has.
 */
function prettyAt(value: unknown, column: number): string {
  let wrapped = value;
  for (let level = 0; level < column / 2; level += 1) wrapped = [wrapped];
  const text = dumps(wrapped, { serialization: "json" });
  const [before, after] = wrapping(column);
  if (!text.startsWith(before) || !text.endsWith(after)) {
    throw new Error("the wrapping arrays are not where pretty JSON writes them");
  }
  return text.slice(before.length, text.length - after.length);
}

/** The text of `value` at `column`: kept, or written and kept. */
function written(value: JsonObject, column: number): string {
  const texts = WRITTEN.get(value);
  const known = texts?.get(column);
  if (known !== undefined) return known;
  const text = prettyAt(value, column);
  if (texts === undefined) WRITTEN.set(value, new Map([[column, text]]));
  else texts.set(column, text);
  return text;
}

/**
 * The text of the value `outline` gives, each object it marks replaced by
 * that object's text (`written`). A mark found more or less than once (a
 * value of the outline's own that looks like one) throws, and the caller
 * writes the whole value instead.
 */
function filled(outline: (mark: Mark) => unknown): string {
  const marked: JsonObject[] = [];
  const mark: Mark = (value) => (isJsonObject(value) ? { [MARK]: marked.push(value) - 1 } : value);
  const text = prettyAt(outline(mark), 0);
  const seen = new Set<number>();
  const result = text.replace(MARKED, (_, pad: string, index: string) => {
    const at = Number(index);
    const value = marked[at];
    if (value === undefined || seen.has(at)) throw new Error("a mark that is not one");
    seen.add(at);
    return written(value, pad.length);
  });
  if (seen.size !== marked.length) throw new Error("a mark not found");
  return result;
}

/**
 * The workspace file's text: TimeToShare's `dumps` in pretty JSON of
 * `{meta, name, settings, graphical, arrangement, blocks, journal,
 * sessions}`. Every block's manifest and every journal and session entry
 * is written apart and its text kept (`WRITTEN`),
 * then put where `dumps` of the whole writes it, so the text is that of
 * `dumps` byte for byte; anything `dumps` of a part refuses is refused by
 * `dumps` of the whole, as before.
 */
export function writeWorkspace(workspace: Workspace): string {
  const { view, journal, sessions } = workspace;
  const { meta, name, settings, graphical, arrangement, blocks } = view;
  const top = {
    meta,
    name,
    settings,
    graphical,
    ...(arrangement === undefined ? {} : { arrangement }),
  };
  try {
    const text = filled((mark) => ({
      ...top,
      blocks: Object.fromEntries(
        Object.entries(blocks).map(([id, block]) => [
          id,
          { ...block, manifest: mark(block.manifest) },
        ]),
      ),
      journal: journal.map((entry) => mark(entry)),
      sessions: Object.fromEntries(
        Object.entries(sessions).map(([id, session]) => [
          id,
          { ...session, entries: session.entries.map((entry) => mark(entry)) },
        ]),
      ),
    }));
    return `${text}\n`;
  } catch {
    // A value `dumps` refuses (or a mark found where none was put): the whole
    // is written as one, and refused as `dumps` refuses it.
    return dumps({ ...top, blocks, journal, sessions }, { serialization: "json" });
  }
}

/** A workspace holding nothing: the empty view, an empty journal, no sessions. */
export function emptyWorkspace(): Workspace {
  return { view: createView(), journal: [], sessions: {} };
}
