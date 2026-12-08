/**
 * The MatchClaim tables of the open workspace: per block the table its
 * manifest's MatchClaims were read from, as the server answered it (the
 * anchor index's columns and every row's beliefs), with the file it was
 * read from. A table is held for the session only, never written to the
 * workspace file: after reopening a workspace its table is picked again. A
 * table is read through the server, which checks it against the block's
 * manifest (`POST /api/match-claims`), once the server answered its health
 * check (`computes`); without a server there is none. The
 * server also reads the provenance of given MatchClaims of the file and
 * records the user's belief in one, answering the new file
 * (`decisions/0031-match-claim-provenance.md`): the block then holds the
 * new file, marked changed until the user saves it, and so does every block
 * holding the same table (`TablePlace`: the manifests of a package may
 * share one), each reading its own rows of it. Whatever replaces a
 * changed table asks first (`unsavedQuestion`). The server reads the
 * events of the nodes of given MatchClaims of the file too (`events`;
 * `decisions/0032-match-claim-events.md`).
 *
 * The MatchClaim table a manifest names is loaded from the folder the
 * manifest's file lies in (`BlockPlace`: the folder the user granted, the
 * file's path in it, `sources.ts`), resolved against that path, when the
 * folder holds it: no question is asked then. Otherwise the user is asked
 * once (`AskTables`): for the folder, where it is not granted (choosing
 * it grants it), or for the table's file, picked in the browser's picker,
 * or for its URL. Nothing is kept of where a picked file lies. Nothing is
 * asked while no server can read a table (`unavailable`). The
 * editor reads no other resource a manifest names: it implements no event
 * resource, and the MatchClaim table alone carries what the match display
 * needs.
 */

import type {
  ClaimEvents,
  ClaimProvenance,
  MatchClaimTable,
  Server,
  StatedBelief,
} from "@timetoalign/tilie-client";
import { ServerError } from "@timetoalign/tilie-client";
import type { Manifest } from "@timetoalign/tilie-core";
import { saveManifest } from "@timetoalign/tilie-core";
import { SvelteMap } from "svelte/reactivity";
import { MATCH_CLAIM_TABLE, openFiles, openFolder, openZip, saveFile } from "./files.ts";
import { messageOf } from "./messages.svelte.ts";
import type { FolderSource } from "./sources.ts";
import { baseName, folderOf, isTablePart, resolveIn } from "./sources.ts";

/**
 * Where a table was read: at `path` in the folder `source` (a folder
 * table's folder, or the file), or at the absolute URL `url`. Blocks
 * holding tables of one place hold one table: the manifests of a package
 * may share it, each reading its rows of it.
 */
export type TablePlace =
  | { readonly source: FolderSource; readonly path: string }
  | { readonly url: string };

/** Whether `a` and `b` are one place: the same folder (the same source) and path, or the same URL. */
function samePlace(a: TablePlace | undefined, b: TablePlace | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  if ("url" in a || "url" in b) return "url" in a && "url" in b && a.url === b.url;
  return a.source === b.source && a.path === b.path;
}

/**
 * What a block's table is read from: its name (its file's, or a folder
 * table's location), the server's answer and the files.
 */
export interface LoadedTable {
  readonly name: string;
  /** Where it was read (`TablePlace`); absent for a file picked in the browser, which no other block holds. */
  readonly place?: TablePlace | undefined;
  readonly table: MatchClaimTable;
  /**
   * The Parquet files the table was read from, in the order they are sent:
   * the one picked, a folder table's files, or the one file the server
   * answers after a belief.
   */
  readonly files: readonly Blob[];
  /** Whether `files` hold beliefs the user has not saved yet. */
  readonly changed: boolean;
}

/** A block's table holding beliefs the user has not saved yet. */
export interface ChangedTable {
  readonly block: string;
  readonly loaded: LoadedTable;
}

/** What the tables need of a server: the table route, the provenance routes and the events route. */
export type MatchClaimServer = Pick<
  Server,
  "matchClaims" | "matchClaimProvenance" | "believeMatchClaim" | "matchClaimEvents"
>;

/** The MatchClaim table a manifest names: its location (`null` where it names none). */
export interface NamedTable {
  readonly url: string | null;
}

/**
 * Where a block's manifest file lies: at `path` in a folder the user
 * granted (`source`), or in a folder not granted now, named `missing` (`""`
 * the workspace's own folder). A block whose file lies in no folder (picked
 * alone, or added by a command) has none (`null`).
 */
export type BlockPlace =
  | { readonly source: FolderSource; readonly path: string }
  | { readonly missing: string; readonly path: string };

/** A file the user located: a table's file picked in the browser, or a folder chosen (`TableQuestion`). */
export type Located = { readonly file: File } | { readonly folder: FolderSource };

/** What the user chose: a URL of the table, or what they located (`Located`). */
export type TableChoice = { readonly url: string } | Located;

/**
 * The question the user is asked: for the folder named `name` where the
 * manifest's file lies and which is not granted (`folder`; `""` the
 * workspace's own folder), or for the table's file (`table`; `missing` the
 * manifest's path in its folder where the folder does not hold the table,
 * `null` when the user asked to load one or the manifest lies in no
 * folder). `locate` lets the user locate what is asked for: the folder in
 * the system's folder dialog (`openFolder`), the table's file in the
 * browser's picker; `locateZip` lets them give the folder as the zip file
 * packing it (`openZip`); each `null` when they cancel.
 */
export type TableQuestion =
  | {
      readonly kind: "folder";
      readonly name: string;
      readonly locate: () => Promise<Located | null>;
      readonly locateZip: () => Promise<Located | null>;
    }
  | {
      readonly kind: "table";
      readonly missing: string | null;
      readonly locate: () => Promise<Located | null>;
    };

/** What the user is asked to choose: the MatchClaim table of the manifest called `manifest`. */
export interface TableRequest {
  readonly manifest: string;
  readonly table: NamedTable;
  readonly question: TableQuestion;
}

/** Ask the user for the file of `request`'s table: what they chose, `null` when they cancel. */
export type AskTables = (request: TableRequest) => Promise<TableChoice | null>;

/** What a load has to say in the message bar: information, and the failures, shown as errors. */
export interface TableMessages {
  readonly informed: readonly string[];
  readonly failed: readonly string[];
}

const NO_MESSAGES: TableMessages = { informed: [], failed: [] };

/**
 * The location of the MatchClaim table `manifest` names in its `resources`
 * (the first resource of type `MatchClaim`), `null` where it names none.
 */
export function namedTable(manifest: Manifest): string | null {
  return manifest.resources?.find((resource) => resource.type === "MatchClaim")?.url ?? null;
}

/**
 * How the table at `url` is called while it is read: a folder table by its
 * location, a file by its file name, without a URL's query and fragment.
 */
function readName(url: string): string {
  return url.endsWith("/") ? url : fileNameOf(url.split(/[?#]/u)[0] ?? url);
}

/** A read of a block's table under way: the name of the file read (`MatchClaimTables.pending`). */
interface Reading {
  readonly name: string;
}

/** A table the user chose or the manifest's source gave: its name, its files and where they were read. */
interface TableFile {
  readonly name: string;
  readonly files: readonly Blob[];
  readonly place?: TablePlace | undefined;
}

/** The last part of a location: the file name a picker gives for it. */
export function fileNameOf(url: string): string {
  return url.split(/[/\\]/).at(-1) ?? url;
}

/** How a manifest is called in a message or the dialog's title: its name, else its ID, else "The manifest". */
export function manifestTitle(manifest: Manifest): string {
  return manifest.name ?? manifest.id ?? "The manifest";
}

/**
 * Whether the location `url` is an absolute `http` or `https` URL: fetched
 * as it stands, never looked for beside a manifest.
 */
function isWebUrl(url: string): boolean {
  return /^https?:\/\//iu.test(url);
}

/** Let the user pick one MatchClaim table in the browser's picker (`openFiles`): the file picked, `null` when they cancel. */
async function pickedTable(): Promise<Located | null> {
  const [opened] = await openFiles(MATCH_CLAIM_TABLE);
  return opened === undefined ? null : { file: opened.file };
}

/** Let the user choose a folder in the system's folder dialog (`openFolder`): the folder chosen, `null` when they cancel. */
async function chosenFolder(): Promise<Located | null> {
  const folder = await openFolder();
  return folder === null ? null : { folder };
}

/** Let the user choose the zip file packing a folder (`openZip`): that folder, `null` when they cancel. */
async function chosenZip(): Promise<Located | null> {
  const folder = await openZip();
  return folder === null ? null : { folder };
}

/** The file at the URL `text` (absolute, or relative to the page), named by its last part. */
async function fetched(text: string): Promise<TableFile> {
  let url: URL;
  try {
    url = new URL(text, globalThis.location?.href);
  } catch {
    throw new Error(`'${text}' is no URL`);
  }
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new Error(`${url.href} could not be read: ${messageOf(error)}`);
  }
  if (!response.ok) {
    throw new Error(
      `${url.href} could not be read: ${response.status} ${response.statusText}`.trim(),
    );
  }
  const files = [await response.blob()];
  return { name: fileNameOf(url.pathname), files, place: { url: url.href } };
}

/** The first sentence of `HOW_TO_START_A_SERVER`: why matches cannot be shown. */
export const MATCHES_NEED_A_SERVER = "Matches need a running tilie-server.";

/** What Export package… says while no server exports packages, in the words matches need one in. */
export const PACKAGES_NEED_A_SERVER = "Exporting a package needs a running tilie-server.";

/**
 * The information a loaded table gives where the server listed MatchClaims
 * its columns do not hold (three or more nodes, or two nodes on one
 * timeline): how many, and each ID with the server's reason, in the table's
 * order; `null` where it listed none.
 */
export function notShownMessage(loaded: LoadedTable | null): string | null {
  const notShown = loaded?.table.notShown ?? [];
  if (notShown.length === 0) return null;
  const listed = notShown.map(({ id, reason }) => `${id} (${reason})`).join(", ");
  const claims = notShown.length === 1 ? "MatchClaim" : "MatchClaims";
  return `${notShown.length} ${claims} of ${loaded?.name} not shown: ${listed}.`;
}

/** The information turning Show matches on gives where no block holds a MatchClaim table then. */
export const NO_MATCHES = "No MatchClaim table loaded.";

/**
 * While no server can read a table, what is said wherever matches are
 * asked for (Show matches turned on, Load MatchClaims… without a server,
 * the disabled controls' hints): that sentence,
 * then how to start the server (the command the repository's README starts
 * it from the source tree with). Plain text: every place shows it as such.
 */
export const HOW_TO_START_A_SERVER =
  `${MATCHES_NEED_A_SERVER} To start it, run ` +
  "uv run tilie --static-dir ../app/packages/editor/dist in the repository's server folder " +
  "(or tilie, once installed with pip install tilie-server), " +
  "then open the editor at the address it prints.";

/** HTTP 501: the server cannot read MatchClaim tables. */
const NOT_IMPLEMENTED = 501;

/** Why the server did not do it, from its failure `error`, for a sentence starting with `failed`. */
function failure(failed: string, error: unknown, notImplemented: string): string {
  if (!(error instanceof ServerError)) return `${failed}: ${messageOf(error)}`;
  if (error.code === "unreachable") {
    return `${failed}: the server did not answer (${error.message}).`;
  }
  if (error.status === NOT_IMPLEMENTED) return `${failed}: ${notImplemented}`;
  const problems = error.refusal?.problems ?? [];
  const listed = problems.map((problem) =>
    problem.row === null ? problem.message : `row ${problem.row}: ${problem.message}`,
  );
  const reasons = listed.length > 0 ? listed.join("; ") : error.message;
  return `${failed}: ${reasons}`;
}

/** Why `name` was not loaded, from the server's failure `error`. */
export function loadFailure(name: string, error: unknown): string {
  return failure(
    `${name} could not be loaded`,
    error,
    "this server cannot read MatchClaim tables.",
  );
}

/** Why the belief in `claim` was not recorded, from the server's failure `error`. */
export function beliefFailure(claim: string, error: unknown): string {
  return failure(
    `Your belief in ${claim} was not recorded`,
    error,
    "this server cannot record beliefs.",
  );
}

/** Why the provenance was not read, from the server's failure `error`. */
export function provenanceFailure(error: unknown): string {
  return failure("The provenance could not be read", error, "this server cannot read provenance.");
}

/** Why the events of MatchClaims were not read, from the server's failure `error`. */
export function eventsFailure(error: unknown): string {
  return failure(
    "The MatchClaims' events could not be read",
    error,
    "this server cannot read MatchClaim tables.",
  );
}

/** Why a table was not saved, from the failure `error`. */
export function saveFailure(error: unknown): string {
  return `The MatchClaims were not saved: ${messageOf(error)}`;
}

/** `names` in one phrase: "a", "a and b", "a, b and c". */
function listed(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * The one question asked before unsaved work is dropped, naming it: the
 * workspace's file `workspace` when the workspace has unsaved changes
 * (`null` when it has none), then the changed MatchClaim tables `tables`
 * by their file names, in the order they were loaded. At least one of the
 * two names something.
 */
export function unsavedQuestion(workspace: string | null, tables: readonly string[]): string {
  const article = workspace === null ? "The" : "the";
  const named =
    tables.length === 0
      ? []
      : [`${article} MatchClaim ${tables.length === 1 ? "table" : "tables"} ${listed(tables)}`];
  const parts = workspace === null ? named : [workspace, ...named];
  const verb = parts.length > 1 || tables.length > 1 ? "have" : "has";
  return `${parts.join(" and ")} ${verb} unsaved changes. Save them?`;
}

/** What the tables know of their server now, and how they ask the user; every member optional. */
export interface TablesOptions {
  /** Ask the user for the files of tables; without it never asked, as if they cancelled. */
  readonly ask?: AskTables | null | undefined;
  /**
   * Whether the server answered its health check now, so it computes: a
   * table is read through it only then. Without it, never.
   */
  readonly computes?: (() => boolean) | undefined;
  /** Where block `block`'s manifest file lies now (`BlockPlace`); without it, in no folder. */
  readonly place?: ((block: string) => BlockPlace | null) | undefined;
  /**
   * The user chose `source` for the folder named `name` a question asked
   * for: grant it under that name (`WorkspaceSession.grant`). Without it the
   * folder is read for this table alone.
   */
  readonly grant?: ((source: FolderSource, name: string) => void) | undefined;
  /** Why the server's health check failed now, `null` while it has not. Without it, never. */
  readonly failure?: (() => string | null) | undefined;
  /**
   * Block `block`'s manifest now (`undefined`: the block is gone), with
   * which the table another block replaced is read again for it. Without
   * it no other block's table is read again.
   */
  readonly manifestOf?: ((block: string) => Manifest | undefined) | undefined;
  /**
   * Block `block`'s table was loaded and is now held (`hold`): what follows
   * from it, the stacks it gives the block's manifest
   * (`WorkspaceSession`). Without it, nothing.
   */
  readonly held?: ((block: string, loaded: LoadedTable) => void) | undefined;
}

/** The MatchClaim tables held for the open workspace's blocks, one per block, read through a server. */
export class MatchClaimTables {
  readonly #tables = new SvelteMap<string, LoadedTable>();
  readonly #server: MatchClaimServer | null;
  /**
   * The provenance asked of each table, by the claims asked for (their
   * JSON): a cache the tab fills while it derives what it shows, so plain
   * maps, never state.
   */
  readonly #provenance = new WeakMap<
    LoadedTable,
    Map<string, Promise<readonly ClaimProvenance[]>>
  >();
  /** The events asked of each table, as `#provenance`. */
  readonly #events = new WeakMap<LoadedTable, Map<string, Promise<readonly ClaimEvents[]>>>();
  /** The blocks whose table waits for a folder not granted, by block: the folder's name. */
  readonly #waiting = new Map<string, string>();
  /** The reads under way, by block (`pending`): state, which the MatchClaim filter shows. */
  readonly #reading = new SvelteMap<string, Reading>();
  /** How many times every table was forgotten (`clear`): a read begun before is let go. */
  #cleared = 0;
  readonly #ask: AskTables | null;
  readonly #computes: () => boolean;
  readonly #place: (block: string) => BlockPlace | null;
  readonly #grant: (source: FolderSource, name: string) => void;
  readonly #failure: () => string | null;
  readonly #manifestOf: (block: string) => Manifest | undefined;
  readonly #held: (block: string, loaded: LoadedTable) => void;

  /**
   * The tables read through `server` (`null`: no server, so no table is
   * ever read), as `options` say what is known of it now: whether it
   * computes, where each block's manifest file lies, why its health check
   * failed. A table is read only through a server that computes.
   */
  constructor(server: MatchClaimServer | null, options: TablesOptions = {}) {
    this.#server = server;
    this.#ask = options.ask ?? null;
    this.#computes = options.computes ?? (() => false);
    this.#place = options.place ?? (() => null);
    this.#grant = options.grant ?? (() => undefined);
    this.#failure = options.failure ?? (() => null);
    this.#manifestOf = options.manifestOf ?? (() => undefined);
    this.#held = options.held ?? (() => undefined);
  }

  /**
   * Why no server can read a table now, `HOW_TO_START_A_SERVER` after the
   * failure of the server's health check where it failed: no server is
   * given, or it has not answered its health check; `null` while one can.
   * Nothing asks the user for a table then.
   */
  get unavailable(): string | null {
    return this.#ready() === null ? this.#why() : null;
  }

  /**
   * Whether the server given has not answered its health check yet, nor
   * failed it: nobody can tell yet whether it will read tables.
   */
  get waiting(): boolean {
    return this.#server !== null && !this.#computes() && this.#failure() === null;
  }

  /**
   * The server while it reads tables (given, and its health check
   * answered); else `null`: everything read through it asks it only then.
   */
  #ready(): MatchClaimServer | null {
    return this.#computes() ? this.#server : null;
  }

  /** What `unavailable` says while no server reads tables. */
  #why(): string {
    const failure = this.#server === null ? null : this.#failure();
    return failure === null ? HOW_TO_START_A_SERVER : `${failure} ${HOW_TO_START_A_SERVER}`;
  }

  /** The table of block `block`; `null` while none is loaded. */
  of(block: string): LoadedTable | null {
    return this.#tables.get(block) ?? null;
  }

  /**
   * The name of the file of block `block`'s table being read now (from the
   * manifest's folder, a URL, or by the server); `null` while none is read,
   * also while the user is asked for one.
   */
  pending(block: string): string | null {
    return this.#reading.get(block)?.name ?? null;
  }

  /**
   * Run `read`, block `block`'s table read under the name `name` meanwhile
   * (`pending`); a read begun later for the block takes the entry over, and
   * this one then removes nothing.
   */
  async #whileReading<T>(block: string, name: string, read: () => Promise<T>): Promise<T> {
    const reading: Reading = { name };
    this.#reading.set(block, reading);
    try {
      return await read();
    } finally {
      if (this.#reading.get(block) === reading) this.#reading.delete(block);
    }
  }

  /** The blocks holding a table, in the order their tables were loaded. */
  get blocks(): readonly string[] {
    return [...this.#tables.keys()];
  }

  /** The tables holding beliefs not saved yet, in the order they were loaded. */
  get changed(): readonly ChangedTable[] {
    return [...this.#tables]
      .filter(([, loaded]) => loaded.changed)
      .map(([block, loaded]) => ({ block, loaded }));
  }

  /** Hold `loaded` as the table of block `block`, replacing any held; then tell `held`. */
  hold(block: string, loaded: LoadedTable): void {
    this.#tables.delete(block);
    this.#tables.set(block, loaded);
    this.#held(block, loaded);
  }

  /** The question for a table that is missing from no place: its file, picked in the browser's picker. */
  #tableQuestion(missing: string | null = null): TableQuestion {
    return { kind: "table", missing, locate: pickedTable };
  }

  /**
   * How many times every table was forgotten (`clear`): a load begun under
   * one count and finding another belongs to a workspace no longer open,
   * and stops.
   */
  get generation(): number {
    return this.#cleared;
  }

  /**
   * Forget every table, every table waiting for a folder and every read
   * under way, whose result is then let go: another workspace was opened.
   * A question open then takes nothing when it is answered: no folder is
   * granted, nothing is read and nothing held.
   */
  clear(): void {
    this.#cleared += 1;
    this.#tables.clear();
    this.#waiting.clear();
    this.#reading.clear();
  }

  /**
   * Load the MatchClaim table block `block`'s manifest `manifest` names,
   * when it names one and the block holds none (what Show matches asks):
   * named by an absolute `http` or `https` URL, fetched from there;
   * otherwise read in the folder of the manifest's file (`BlockPlace`),
   * resolved against the file's path, where the folder is granted and
   * holds it; either silently, else as the user chooses it in one question
   * (cancelled, it is left). Where the folder is not granted the question
   * asks for it, once per folder among `asked` (the folders asked for in
   * this round, which the call adds to): a block whose folder was asked
   * for already, or whose question was cancelled, waits for it
   * (`loadWaiting`). The table is read through the server (`load`); the
   * reads are `pending` meanwhile. Where the block came to hold a table
   * while this load was under way (Load MatchClaims…, a table picked), that
   * table is kept, changed or not, and the late result let go, saying
   * nothing. Where another workspace is opened (`clear`) at any point of
   * the load, a question open then included, the load stops: nothing is
   * granted, read, held, waited for or said. While no server can read a
   * table (`unavailable`) nothing is asked and nothing said: the caller
   * says it once (`WorkspaceSession.loadNamedTables`).
   */
  async loadNamed(
    block: string,
    manifest: Manifest,
    asked: Set<string> = new Set(),
  ): Promise<TableMessages> {
    const url = namedTable(manifest);
    if (this.#ready() === null || this.of(block) !== null || url === null) return NO_MESSAGES;
    this.#waiting.delete(block);
    const cleared = this.#cleared;
    const failed: string[] = [];
    let reached: TableFile | null = null;
    let question: TableQuestion;
    const place = this.#place(block);
    if (isWebUrl(url)) {
      reached = await this.#whileReading(block, readName(url), () =>
        this.#fetchedTable(url, failed),
      );
      question = this.#tableQuestion();
    } else if (place === null) {
      question = this.#tableQuestion();
    } else if ("missing" in place) {
      if (asked.has(place.missing)) {
        this.#waiting.set(block, place.missing);
        return NO_MESSAGES;
      }
      asked.add(place.missing);
      question = {
        kind: "folder",
        name: place.missing,
        locate: chosenFolder,
        locateZip: chosenZip,
      };
    } else {
      const { source, path } = place;
      reached = await this.#whileReading(block, readName(url), () =>
        this.#read(source, path, url, failed),
      );
      question = this.#tableQuestion(place.path);
    }
    // Another workspace was opened while the folder or the URL was read: nothing is asked for this one.
    if (cleared !== this.#cleared) return NO_MESSAGES;
    const from = place?.path ?? null;
    const taken =
      reached ?? (await this.#chosen(block, manifest, url, question, from, failed, cleared));
    if (cleared !== this.#cleared) return NO_MESSAGES;
    const now = this.#place(block);
    if (taken === null && now !== null && "missing" in now) this.#waiting.set(block, now.missing);
    return this.#take(block, manifest, taken, failed, true, cleared);
  }

  /**
   * Load, silently, the tables waiting for the folder named `folder`
   * (`loadNamed`), now that it is granted: each block's manifest as
   * `manifestOf` gives it (a block gone is let go). The messages of every
   * load, in the order the blocks began to wait.
   */
  async loadWaiting(
    folder: string,
    manifestOf: (block: string) => Manifest | undefined,
  ): Promise<TableMessages> {
    const informed: string[] = [];
    const failed: string[] = [];
    for (const [block, name] of [...this.#waiting]) {
      if (name !== folder) continue;
      this.#waiting.delete(block);
      const manifest = manifestOf(block);
      if (manifest === undefined) continue;
      const messages = await this.loadNamed(block, manifest, new Set([folder]));
      informed.push(...messages.informed);
      failed.push(...messages.failed);
    }
    return { informed, failed };
  }

  /**
   * Let the user choose the MatchClaim table of block `block`'s manifest
   * `manifest` (Load MatchClaims…): its file, picked in the browser's
   * picker, or a URL; then load it as `loadNamed` loads it. While no server
   * can read a table nothing is asked and `unavailable` is the failure.
   */
  async choose(block: string, manifest: Manifest): Promise<TableMessages> {
    if (this.#ready() === null) return { informed: [], failed: [this.#why()] };
    const cleared = this.#cleared;
    const failed: string[] = [];
    const url = namedTable(manifest);
    const question = this.#tableQuestion();
    const chosen = await this.#chosen(block, manifest, url, question, null, failed, cleared);
    if (cleared !== this.#cleared) return NO_MESSAGES;
    return this.#take(block, manifest, chosen, failed, false, cleared);
  }

  /** The table at the URL `url`; `null` where (said in `failed`) it cannot be fetched. */
  async #fetchedTable(url: string, failed: string[]): Promise<TableFile | null> {
    try {
      return await fetched(url);
    } catch (error) {
      failed.push(messageOf(error));
      return null;
    }
  }

  /**
   * The table at `url`, relative to the file `from` of `source`; `null`
   * where the folder holds none, or (said in `failed`) where it cannot be
   * read. A `url` ending in `/` names a folder table, called by its `url`:
   * the Parquet files directly in that folder (`isTablePart`), by code
   * point of their paths (as the source lists them), all sent as one table.
   */
  async #read(
    source: FolderSource,
    from: string,
    url: string,
    failed: string[],
  ): Promise<TableFile | null> {
    const path = resolveIn(from, url);
    if (path === null) return null;
    try {
      if (!url.endsWith("/")) {
        const file = await source.read(path);
        return file === null
          ? null
          : { name: fileNameOf(url), files: [file], place: { source, path } };
      }
      const parts = (await source.files()).filter(
        (file) => folderOf(file) === path && isTablePart(baseName(file)),
      );
      const files: Blob[] = [];
      for (const part of parts) {
        const file = await source.read(part);
        if (file === null) return null;
        files.push(file);
      }
      return files.length === 0 ? null : { name: url, files, place: { source, path } };
    } catch (error) {
      failed.push(`${url} could not be read from the manifest's folder: ${messageOf(error)}`);
      return null;
    }
  }

  /**
   * The file the user chooses for the table `url` of block `block`'s
   * manifest `manifest`, asked `question`; `null` when they cancel (or
   * nobody can be asked); what is then read is `pending`. A URL that cannot be fetched adds its failure to `failed` and
   * gives `null`. A folder chosen is granted under the name asked for, and
   * the table read in it beside the manifest's file, at `from` in it; a
   * folder not holding it is said in `failed`. A file picked in the browser
   * is the table as it stands, and nothing is kept of where it lies.
   * Answered once another workspace was opened (the `generation` is no
   * longer `cleared`), the choice is let go: nothing granted, nothing read.
   */
  async #chosen(
    block: string,
    manifest: Manifest,
    url: string | null,
    question: TableQuestion,
    from: string | null,
    failed: string[],
    cleared: number,
  ): Promise<TableFile | null> {
    const request = { manifest: manifestTitle(manifest), table: { url }, question };
    const choice = this.#ask === null ? null : await this.#ask(request);
    if (choice === null || cleared !== this.#cleared) return null;
    if ("file" in choice) return { name: choice.file.name, files: [choice.file] };
    if ("folder" in choice) {
      if (question.kind !== "folder") {
        throw new Error(`a folder was chosen where the question asked for a ${question.kind}`);
      }
      this.#grant(choice.folder, question.name);
      if (url === null || from === null) return null;
      const { folder } = choice;
      const reached = await this.#whileReading(block, readName(url), () =>
        this.#read(folder, from, url, failed),
      );
      if (reached === null && failed.length === 0) {
        failed.push(`${url} is not beside ${baseName(from)}.`);
      }
      return reached;
    }
    const { url: chosenUrl } = choice;
    try {
      return await this.#whileReading(block, readName(chosenUrl), () => fetched(chosenUrl));
    } catch (error) {
      failed.push(`The MatchClaim table was not loaded: ${messageOf(error)}`);
      return null;
    }
  }

  /**
   * Hold `taken` (none: nothing) as block `block`'s table, read through the
   * server; the messages, after `failed`. With `unheld` (what Show matches
   * loads) only while the block holds no table: a table it holds, before
   * or once the server answered, is kept and `taken` let go, saying nothing.
   * A load begun under the `generation` `cleared` is let go, saying
   * nothing, once another workspace is opened.
   */
  async #take(
    block: string,
    manifest: Manifest,
    taken: TableFile | null,
    failed: readonly string[],
    unheld: boolean,
    cleared: number,
  ): Promise<TableMessages> {
    if (taken === null || (unheld && this.of(block) !== null)) return { informed: [], failed };
    const { files, name, place } = taken;
    const read = await this.#load(block, manifest, files, name, place, unheld, cleared);
    if (cleared !== this.#cleared) return NO_MESSAGES;
    if (typeof read === "string") return { informed: [], failed: [...failed, read] };
    if (read === null) return { informed: [], failed };
    const notShown = notShownMessage(read);
    const loaded = `Loaded the MatchClaims of ${taken.name}.`;
    return { informed: notShown === null ? [loaded] : [loaded, notShown], failed };
  }

  /**
   * Read the MatchClaim table of the Parquet files `files` (one, or a
   * folder table's), called `name`, read at `place`, through the server,
   * checked against `manifest` (written as its file writes it), as the
   * table of block `block`: `null` once it is held, else why not
   * (`HOW_TO_START_A_SERVER` without a server, `loadFailure` when the
   * server refuses it or fails). Where another block holds the table of
   * that place, the block reads the files held, changed or not, so that
   * blocks sharing a table hold one copy of it. The read is `pending`
   * meanwhile; a read under way when another workspace is opened (`clear`)
   * is let go.
   */
  async load(
    block: string,
    manifest: Manifest,
    files: readonly Blob[],
    name: string,
    place?: TablePlace,
  ): Promise<string | null> {
    const read = await this.#load(block, manifest, files, name, place, false, this.#cleared);
    return typeof read === "string" ? read : null;
  }

  /**
   * `load`, telling what became of it: the table held, why it failed, or
   * `null` where it was let go (another workspace opened since the load
   * began, under the `generation` `cleared`, before its question was
   * answered or meanwhile; or, with `unheld`, the block came to hold a
   * table meanwhile).
   */
  async #load(
    block: string,
    manifest: Manifest,
    files: readonly Blob[],
    name: string,
    place: TablePlace | undefined,
    unheld: boolean,
    cleared: number,
  ): Promise<LoadedTable | string | null> {
    const server = this.#server;
    if (server === null) return HOW_TO_START_A_SERVER;
    if (cleared !== this.#cleared) return null;
    const held = [...this.#tables].find(
      ([other, loaded]) => other !== block && samePlace(loaded.place, place),
    )?.[1];
    const read = held?.files ?? files;
    let table: MatchClaimTable;
    try {
      table = await this.#whileReading(block, name, () =>
        server.matchClaims(saveManifest(manifest), read),
      );
    } catch (error) {
      return cleared === this.#cleared ? loadFailure(name, error) : null;
    }
    if (cleared !== this.#cleared || (unheld && this.of(block) !== null)) return null;
    const loaded = { name, place, table, files: read, changed: held?.changed ?? false };
    this.hold(block, loaded);
    return loaded;
  }

  /**
   * The provenance of the MatchClaims `claims` of block `block`'s table, in
   * that order, read through the server with `manifest`: asked once per
   * table and list of claims, the promise kept while the table is held (a
   * failed one is let go, so asking again asks the server again). `null`,
   * asking nothing, while no server reads tables (`unavailable` says why)
   * or without a table.
   */
  provenance(
    block: string,
    manifest: Manifest,
    claims: readonly string[],
  ): Promise<readonly ClaimProvenance[]> | null {
    const loaded = this.of(block);
    const server = this.#ready();
    if (server === null || loaded === null) return null;
    let asked = this.#provenance.get(loaded);
    if (asked === undefined) {
      asked = new Map();
      this.#provenance.set(loaded, asked);
    }
    const key = JSON.stringify(claims);
    const known = asked.get(key);
    if (known !== undefined) return known;
    const held = asked;
    const read = server.matchClaimProvenance(saveManifest(manifest), loaded.files, claims);
    held.set(key, read);
    read.catch(() => {
      if (held.get(key) === read) held.delete(key);
    });
    return read;
  }

  /**
   * The nodes of the MatchClaims `claims` of block `block`'s table, in that
   * order (`ClaimEvents`: each node's timeline, event ID, name and parse;
   * the certainty; whether it states synchrony), read through the
   * server with `manifest`: asked once per table and list of claims, the
   * promise kept while the table is held (a failed one is let go, so asking
   * again asks the server again; `eventsFailure` words its error). `null`,
   * asking nothing, while no server reads tables (`unavailable` says why)
   * or without a table.
   */
  events(
    block: string,
    manifest: Manifest,
    claims: readonly string[],
  ): Promise<readonly ClaimEvents[]> | null {
    const loaded = this.of(block);
    const server = this.#ready();
    if (server === null || loaded === null) return null;
    let asked = this.#events.get(loaded);
    if (asked === undefined) {
      asked = new Map();
      this.#events.set(loaded, asked);
    }
    const key = JSON.stringify(claims);
    const known = asked.get(key);
    if (known !== undefined) return known;
    const held = asked;
    const read = server.matchClaimEvents(saveManifest(manifest), loaded.files, claims);
    held.set(key, read);
    read.catch(() => {
      if (held.get(key) === read) held.delete(key);
    });
    return read;
  }

  /**
   * Record `belief` in block `block`'s table through the server, checked
   * against `manifest`: the server answers the new file, which is read again
   * and held as the block's table, marked changed (`#replace`). `null` once
   * it is held, else why not (the table is kept): while no server reads
   * tables, asking nothing, `unavailable`.
   */
  async believe(block: string, manifest: Manifest, belief: StatedBelief): Promise<string | null> {
    const loaded = this.of(block);
    const server = this.#ready();
    if (server === null) return this.#why();
    if (loaded === null)
      return `Your belief in ${belief.claim} was not recorded: no table is loaded.`;
    try {
      const text = saveManifest(manifest);
      const files = [await server.believeMatchClaim(text, loaded.files, belief)];
      await this.#replace(server, block, manifest, files);
      return null;
    } catch (error) {
      return beliefFailure(belief.claim, error);
    }
  }

  /**
   * The blocks holding the table block `block` holds: those holding a
   * table of its place (`TablePlace`), the block first; the block alone
   * where its table was picked.
   */
  #sharing(block: string): readonly [string, LoadedTable][] {
    const loaded = this.of(block);
    if (loaded === null) return [];
    const others = [...this.#tables].filter(
      ([other, held]) => other !== block && samePlace(held.place, loaded.place),
    );
    return [[block, loaded], ...others];
  }

  /**
   * Replace block `block`'s table by the files `files`, changed, read
   * through `server` against `manifest`; every other block holding the
   * same table (`#sharing`) takes them too, read against its own manifest
   * (`manifestOf`; a block gone is left). Nothing is held until every
   * block's table is read, so a failure (thrown) leaves every table as it
   * was.
   */
  async #replace(
    server: MatchClaimServer,
    block: string,
    manifest: Manifest,
    files: readonly Blob[],
  ): Promise<void> {
    const replaced: [string, LoadedTable][] = [];
    for (const [each, loaded] of this.#sharing(block)) {
      const read = each === block ? manifest : this.#manifestOf(each);
      if (read === undefined) continue;
      const table = await server.matchClaims(saveManifest(read), files);
      replaced.push([each, { ...loaded, table, files, changed: true }]);
    }
    for (const [each, loaded] of replaced) this.#tables.set(each, loaded);
  }

  /**
   * Save block `block`'s changed table, the one file the server answered
   * the belief with, offered under its file's name (a folder table's under
   * its folder's name with `.parquet`): the name it was saved under, after
   * which it is no longer changed (if still held); `null` when it is not
   * changed or the viewer cancelled. A failure to write throws.
   */
  async save(block: string): Promise<string | null> {
    const loaded = this.of(block);
    const [file, ...more] = loaded?.files ?? [];
    if (loaded === null || !loaded.changed || file === undefined) return null;
    if (more.length > 0)
      throw new Error(`the changed table ${loaded.name} is held in several files`);
    const offered = loaded.name.endsWith("/")
      ? `${baseName(loaded.name.slice(0, -1))}.parquet`
      : loaded.name;
    const saved = await saveFile(file, MATCH_CLAIM_TABLE, offered);
    if (saved === null) return null;
    this.#saved(block, loaded);
    return saved.name;
  }

  /**
   * The table `loaded` of block `block` was saved: it is no longer
   * changed, if still held, nor in any block holding the same files
   * (`#sharing`).
   */
  #saved(block: string, loaded: LoadedTable): void {
    if (this.of(block) !== loaded) return;
    for (const [each, held] of this.#sharing(block)) {
      if (held.files !== loaded.files) continue;
      const kept = { ...held, changed: false };
      const asked = this.#provenance.get(held);
      if (asked !== undefined) this.#provenance.set(kept, asked);
      const events = this.#events.get(held);
      if (events !== undefined) this.#events.set(kept, events);
      this.#tables.set(each, kept);
    }
  }
}
