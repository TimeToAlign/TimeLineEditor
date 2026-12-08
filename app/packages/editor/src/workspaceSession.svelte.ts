/**
 * The open workspace of one editor: its store, the file it belongs to,
 * whether it holds changes that file does not, and the viewer's selection
 * in it. Every way of replacing, saving, importing into or stepping through
 * the workspace goes through this object; the editor's components read its
 * state and call its methods, and the autosave and the host follow it
 * through `listen`.
 *
 * Files come from the browser: picked, dropped, or a whole folder the user
 * granted (`sources.ts`), by its name. The workspace keeps, for each block,
 * which file its manifest came from (`ManifestFile`: the folder's name, the
 * path in it, the digest of its bytes), so the MatchClaim table a manifest
 * names is read from the same folder once it is granted again, and no
 * manifest is imported twice. A workspace the local server was started on
 * (`openServerPath`) is read through the server's file routes, and saved
 * back there.
 */

import type { LiveStore, Pane, Selection } from "@timetoalign/tilie-arranger";
import {
  addCommand,
  blockOf,
  blocksInOrder,
  editedSelection,
  existing,
  isSelected,
  liveStore,
  NOTHING_SELECTED,
  selectionOf,
  shownBlocksInOrder,
  withoutHidden,
} from "@timetoalign/tilie-arranger";
import type { FileServer, NeededFile, Server } from "@timetoalign/tilie-client";
import { ServerError } from "@timetoalign/tilie-client";
import type {
  Address,
  BlockId,
  LoadError,
  ManifestFile,
  Problem,
  Store,
  View,
  Workspace,
} from "@timetoalign/tilie-core";
import {
  compareCodePoints,
  createStore,
  ErrorCode,
  emptyWorkspace,
  importedManifest,
  isLoadError,
  JournalMismatchError,
  manifestFileOf,
  mintBlockId,
  outsideLocations,
  readManifestFile,
  readWorkspace,
  sameView,
  saveManifest,
  UNTITLED_WORKSPACE,
  WORKSPACE,
  writeWorkspace,
} from "@timetoalign/tilie-core";
import { stacksFromMatchClaims, statesStacks } from "@timetoalign/tilie-core/drawing";
import type { FontMetrics } from "@timetoalign/timetoshare";
import { isJsonObject, loads, validatePackage } from "@timetoalign/timetoshare";
import { SvelteMap } from "svelte/reactivity";
import type { Example } from "./examples.ts";
import type { Opened } from "./files.ts";
import {
  isMatchClaimTable,
  isWorkspaceFile,
  MANIFEST_FILE,
  manifestFileKind,
  manifestFileName,
  openFiles,
  openFolder,
  openZip,
  saveFile,
  savesByDownload,
  UNTITLED,
  WORKSPACE_FILE,
  withMatchClaimTable,
  workspaceFileName,
  ZIP_FILE,
  zipFileName,
} from "./files.ts";
import { nameCommand } from "./inspector/properties.ts";
import { sameSelection } from "./inspector/selection.ts";
import { editorName } from "./inspector/words.ts";
import {
  type AskTables,
  type BlockPlace,
  fileNameOf,
  HOW_TO_START_A_SERVER,
  type LoadedTable,
  type MatchClaimServer,
  MatchClaimTables,
  NO_MATCHES,
  namedTable,
  notShownMessage,
  saveFailure,
  type TableMessages,
  unsavedQuestion,
} from "./matchClaims.svelte.ts";
import { messageOf, type Post } from "./messages.svelte.ts";
import { exportRequest, fileStem, packageFileNames, wantedFileName } from "./packageExport.ts";
import type { FolderSource, ServerFiles } from "./sources.ts";
import { baseName, folderOf, fromServer, resolveIn, sha256Of } from "./sources.ts";

/** HTTP 501: the server cannot export packages. */
const NOT_IMPLEMENTED = 501;

/**
 * What the message bar says of an export that failed with `error`: why,
 * as the server's refusal says it, and for a package its check refused
 * every problem, each led by its file (and row), as a refused table's
 * problems are said.
 */
function exportFailure(error: unknown): string {
  const failed = "The package was not exported";
  if (!(error instanceof ServerError)) return `${failed}: ${messageOf(error)}`;
  if (error.code === "unreachable")
    return `${failed}: the server did not answer (${error.message}).`;
  if (error.status === NOT_IMPLEMENTED) return `${failed}: this server cannot export packages.`;
  const listed = (error.refusal?.problems ?? []).map((problem) => {
    const where = [problem.file, problem.row === null ? undefined : `row ${problem.row}`]
      .filter((part) => part !== undefined)
      .join(", ");
    return where === "" ? problem.message : `${where}: ${problem.message}`;
  });
  const reasons = listed.length > 0 ? listed.join("; ") : (error.refusal?.message ?? error.message);
  return `${failed}: ${reasons}`;
}

/** A workspace file the reader refused, with its problems. */
export class WorkspaceRefusedError extends Error {
  readonly problems: readonly Problem[];

  constructor(problems: readonly Problem[]) {
    const lines = problems.map(
      ({ code, message, path }) => `${code} at /${path.join("/")}: ${message}`,
    );
    super(`the workspace file is refused:\n${lines.join("\n")}`);
    this.name = "WorkspaceRefusedError";
    this.problems = problems;
  }
}

/** The part of the canvas an imported block is placed in: what `addCommand` takes. */
type Visible = Parameters<typeof addCommand>[3];

/** What the canvas offers an import: where the view is, and the focus. */
export interface ImportTarget {
  visible(): Visible;
  focus(): void;
}

/** Where an import places its blocks: the canvas, the metrics that measure the drawings, and the view shown. */
interface Placing {
  readonly canvas: ImportTarget;
  readonly metrics: FontMetrics;
  readonly visible: Visible;
}

/**
 * What a scan or an import read of a file: its text, the digest of its
 * bytes and, where the scan read the text's value (`parsed`, for the
 * manifest's name), that value, so the import reads the text no second time.
 */
interface Scanned {
  readonly text: string;
  readonly digest: string;
  readonly value?: unknown;
}

/** A file to import (`#importTexts`): where it lies, what messages call it, whether its block is hidden, and what was read of it. */
interface Incoming extends Scanned {
  readonly source: FolderSource | null;
  readonly path: string;
  readonly label: string;
  readonly hidden: boolean;
}

/** A file to import whose text TimeLineEditor reads as a manifest file. */
interface Readable extends Incoming {
  readonly read: Exclude<ReturnType<typeof readManifestFile>, LoadError>;
}

/** What an import left out, by kind, in the order met (`#sayLeft`). */
interface NotImported {
  /** Files their folder did not give: each one's label and the folder's own name. */
  readonly unread: { readonly label: string; readonly folder: string | undefined }[];
  /** Texts that are no manifest: each one's label and the reader's problems. */
  readonly unreadable: { readonly label: string; readonly problems: readonly Problem[] }[];
  /** Manifests the workspace holds already: each one's label and the block holding it. */
  readonly held: { readonly label: string; readonly block: BlockId }[];
  /** Manifests the store refused to add: each one's label and the refusal. */
  readonly refused: { readonly label: string; readonly problem: Problem }[];
}

/**
 * The manifest files of a view's blocks, found by the path they state and
 * by their digest, in the view's order of blocks, the blocks added since
 * after them (`add`): what `WorkspaceSession.#holder` compares a file
 * with, without walking every block for each file.
 */
class ManifestFiles {
  readonly #order = new Map<BlockId, number>();
  readonly #files = new Map<BlockId, ManifestFile>();
  readonly #byPath = new Map<string, BlockId[]>();
  readonly #byDigest = new Map<string, BlockId[]>();

  constructor(view: View) {
    for (const block of Object.keys(view.blocks)) {
      const file = view.settings.manifests[block];
      if (file !== undefined) this.add(block, file);
    }
  }

  /** Take the block `block`, whose manifest file is `file`, after every other. */
  add(block: BlockId, file: ManifestFile): void {
    this.#order.set(block, this.#order.size);
    this.#files.set(block, file);
    if (file.path !== undefined) listUnder(this.#byPath, file.path, block);
    if (file.sha256 !== undefined) listUnder(this.#byDigest, file.sha256, block);
  }

  /** The blocks whose manifest files state `path` or hold the digest `digest`, each with its file, in order. */
  near(path: string, digest: string): readonly (readonly [BlockId, ManifestFile])[] {
    const blocks = new Set([
      ...(this.#byPath.get(path) ?? []),
      ...(this.#byDigest.get(digest) ?? []),
    ]);
    const rank = (block: BlockId) => this.#order.get(block) ?? 0;
    return [...blocks]
      .sort((left, right) => rank(left) - rank(right))
      .flatMap((block) => {
        const file = this.#files.get(block);
        return file === undefined ? [] : [[block, file] as const];
      });
  }
}

/** Add `block` to the blocks `map` lists under `key`. */
function listUnder(map: Map<string, BlockId[]>, key: string, block: BlockId): void {
  const blocks = map.get(key);
  if (blocks === undefined) map.set(key, [block]);
  else blocks.push(block);
}

/** Nothing left out yet. */
function notImported(): NotImported {
  return { unread: [], unreadable: [], held: [], refused: [] };
}

/** What the file `path` of `source` holds, read now; `null` where it gives nothing (or no source is given). */
async function scannedOf(source: FolderSource | null, path: string): Promise<Scanned | null> {
  const bytes = (await source?.read(path)) ?? null;
  if (bytes === null) return null;
  return { text: await bytes.text(), digest: await sha256Of(bytes) };
}

/** The local server's file routes, as the session uses them: read a folder and its files, write a workspace back. */
export type SessionFiles = Pick<FileServer, "listFolder" | "readFile" | "writeFile">;

/** What exporting a package needs of a server: its package route. */
export type PackageServer = Pick<Server, "exportPackage">;

/** What Export package… exports: every block of the workspace, or those the selection lies in. */
export type PackageScope = "workspace" | "selection";

/**
 * A manifest found in a folder, or a file given alone (`source` `null`),
 * offered for import (`scan`): its path in the folder (a file's name for a
 * file given alone), what it is called (the manifest's `name`, else its
 * file's name) and the block already holding the same manifest, if one
 * does (`null` where none does).
 */
export interface Candidate {
  readonly source: FolderSource | null;
  readonly path: string;
  readonly label: string;
  readonly openAs: BlockId | null;
}

/** A package found in a folder: its `package.yaml`'s path, its name (`null` where it states none) and its manifests, in its order. */
export interface PackageChoice {
  readonly source: FolderSource;
  readonly path: string;
  readonly name: string | null;
  readonly manifests: readonly Candidate[];
}

/**
 * What a scan of folders and files offers for import: the packages found,
 * the manifests outside any package, and what could not be read, in
 * words.
 */
export interface ImportChoice {
  readonly packages: readonly PackageChoice[];
  readonly loose: readonly Candidate[];
  readonly problems: readonly string[];
}

/** What starting the editor on a path of the server's folder opened (`openServerPath`). */
export type ServerOpening =
  | { readonly kind: "workspace"; readonly refusal: LoadError | null }
  | { readonly kind: "folder"; readonly choice: ImportChoice };

/** The file a package lists its manifests and tables in. */
const PACKAGE_FILE = "package.yaml";

/** The extensions of a manifest file named as TimeToShare names them. */
const MANIFEST_EXTENSIONS = [".tts.yaml", ".tts.yml", ".tts.json"];

/** The extensions of a file read by its content where a folder names no manifest file so. */
const DATA_EXTENSIONS = [".yaml", ".yml", ".json"];

/** The largest file read by its content to tell whether it holds a manifest: 1 MiB. */
const LARGEST_SNIFFED = 1024 * 1024;

/** Whether `path` ends with one of `extensions`, any case. */
function endsWithOne(path: string, extensions: readonly string[]): boolean {
  const lower = path.toLowerCase();
  return extensions.some((extension) => lower.endsWith(extension));
}

/**
 * The server's file routes below the folder `folder` of its root (`""` the
 * root itself), as a source reads them: every path relative to that folder.
 */
function below(server: ServerFiles, folder: string): ServerFiles {
  if (folder === "") return server;
  const inside = (path: string) => (path === "" ? folder : `${folder}/${path}`);
  return {
    listFolder: (path) => server.listFolder(inside(path)),
    readFile: (path) => server.readFile(inside(path)),
  };
}

/** The value of the YAML or JSON text `text`; `undefined` where it cannot be read. */
function parsed(text: string): unknown {
  try {
    return loads(text);
  } catch {
    return undefined;
  }
}

/** The `name` of the manifest or package `value`, where it states one as a string. */
function statedName(value: unknown): string | null {
  return isJsonObject(value) && typeof value.name === "string" ? value.name : null;
}

/** Said once, after the first save that downloaded the workspace. */
const SAVED_AS_DOWNLOAD =
  "Saved as a download: this browser cannot write files where they lie; TiLiE started on your own computer (tilie) saves in place.";

/**
 * What a `WorkspaceSession` is made with: where it posts messages, whom it tells of a replaced
 * workspace and a changed selection, the author, and what it reads through a server.
 */
export interface SessionOptions {
  /** Show a message at its level (`Messages.post`); editing goes on. */
  readonly post: Post;
  /** Called after the open workspace was replaced by another. */
  readonly replaced?: () => void;
  /** Called with the selected addresses whenever the selection changes. */
  readonly selected?: (selection: readonly Address[]) => void;
  /** The user's name, every store's author from its creation. */
  readonly author: () => string;
  /** The server MatchClaim tables are read through; without it (the default) none is read. */
  readonly matchClaims?: MatchClaimServer | null;
  /** Ask the user for the folders and files of tables a manifest names that cannot be reached; without it none is asked. */
  readonly askTables?: AskTables | null;
  /**
   * Whether the `matchClaims` server answered its health check now, so it
   * computes: it reads MatchClaim tables from then on, whether or not it
   * offers the user's files; without it, never.
   */
  readonly computes?: () => boolean;
  /**
   * Why the `matchClaims` server's health check failed, as the editor's
   * offline mark says it; `null` while it has not (answered, or not yet);
   * without it, never.
   */
  readonly healthFailure?: () => string | null;
  /**
   * The local server's file routes as far as it offers them now (`null`:
   * it offers none, or has not answered its health check yet): a workspace
   * opened from the server's folder (`openServerPath`) is saved back
   * through them; without it, never.
   */
  readonly files?: () => SessionFiles | null;
  /**
   * The server exporting packages as far as it does now (`null`: none is
   * given, or it has not answered its health check yet); without it, no
   * package is exported.
   */
  readonly packages?: () => PackageServer | null;
  /** The canvas's pane, which a new block is placed by as the canvas draws it; without it, layout's default view. */
  readonly pane?: Pane;
  /**
   * Whether Show matches is on now: a block shown again then has the table
   * its manifest names loaded (`loadNamedTables`, for that block); without
   * it, a block shown again loads its table at the next Show matches.
   */
  readonly matchesShown?: () => boolean;
}

/** The IDs of the blocks of `before` that were hidden and are shown in `after`, in the canvas's order of blocks. */
function shownAgain(before: View, after: View): readonly BlockId[] {
  return blocksInOrder(after)
    .filter(({ id, hidden }) => hidden !== true && before.blocks[id]?.hidden === true)
    .map(({ id }) => id);
}

/**
 * The open workspace of one editor: its store, its file, its unsaved changes, the selection and
 * the MatchClaim tables held for its blocks.
 */
export class WorkspaceSession {
  /** The open workspace. */
  store: Store = $state.raw(createStore(emptyWorkspace()));
  /** The open workspace as Svelte state, for the canvas and the inspector. */
  readonly live: LiveStore = $derived(liveStore(this.store));
  /** The view as last opened or saved; `null` for a workspace never saved (a restored one). */
  savedView: View | null = $state.raw(this.store.view);
  /** The file the workspace was opened from or last saved to. */
  fileName: string = $state(UNTITLED);
  /** Where Save writes back to, when the browser handed over a file handle. */
  handle: FileSystemFileHandle | null = null;
  /** Where Save writes back to through the server: the workspace file's path from its root. */
  path: string | null = null;
  /**
   * The folders the user granted, by the name the workspace's blocks name
   * them by (`ManifestFile.folder`; `""` the workspace's own folder). A name
   * names one folder: a source chosen while another is granted under its
   * name takes another (`#nameFor`); only the missing-folder question
   * grants a source in place of a name (`grant`). A new workspace starts
   * with none but the run's server folder (`#runFolder`).
   */
  readonly #granted = new SvelteMap<string, FolderSource>();
  /** The folder the local server was started on (`openServerPath`), granted in every workspace of the run; `null` while none. */
  #runFolder: FolderSource | null = null;
  /** The name a scan gave each source it read that was not granted (`#nameFor`), which its import grants it under. */
  readonly #proposed = new WeakMap<FolderSource, string>();
  /** What a scan read of each candidate: its text and its bytes' digest, so an import reads nothing twice. */
  readonly #scanned = new WeakMap<Candidate, Scanned>();
  /** The manifest files of the view they were made of (`#filesOf`). */
  #files: { readonly view: View; readonly files: ManifestFiles } | null = null;
  /**
   * Whether the workspace holds changes its file does not: the live view compared with the saved
   * one by content, since a view the store rebuilds (an undo past the views it keeps) is a new
   * object equal to the saved one.
   */
  readonly dirty: boolean = $derived(!sameView(this.live.view, this.savedView));
  /** The MatchClaim tables of the open workspace's blocks, held for the session, never written to its file. */
  readonly tables: MatchClaimTables;

  #selection: Selection = $state.raw(NOTHING_SELECTED);
  /** The view the session last followed: a block hidden there and shown now is shown again (`#changed`). */
  #lastView: View = this.store.view;
  /** The open store's count of openings when the session last followed it: a larger count is an editor opened. */
  #openings = this.store.openings;
  /** The workspace's name at the last open, replace or save: a Save after a rename asks where (Save as). */
  #savedName = this.store.view.name;
  /** Whether the page said that a save downloads. */
  #toldDownload = false;
  #listeners = new Set<() => void>();
  #unsubscribe: () => void;
  #saving = false;
  /** Whether a load of named tables is under way (`#loadTables`). */
  #loadingTables = false;
  /**
   * What was asked while a load was under way, run once it settles
   * (`#loadTables`): Show matches turned on (`all`), blocks shown again
   * (`ids`); `null` while nothing was.
   */
  #askedMeanwhile: { all: boolean; readonly ids: BlockId[] } | null = null;
  readonly #options: SessionOptions;

  constructor(options: SessionOptions) {
    this.#options = options;
    this.tables = new MatchClaimTables(options.matchClaims ?? null, {
      ask: options.askTables ?? null,
      computes: options.computes,
      place: (block) => this.#placeOf(block),
      grant: (source, name) => this.grant(source, name),
      failure: options.healthFailure,
      manifestOf: (block) => this.store.view.blocks[block]?.manifest,
      held: (block, loaded) => this.#recordStacks(block, loaded),
    });
    this.store.setAuthor(options.author());
    this.#unsubscribe = this.store.subscribe(() => this.#changed());
  }

  /**
   * The viewer's selection: addresses of blocks and of their elements;
   * never written to the workspace. Nothing of a hidden block is ever
   * selected (`withoutHidden`), whoever sets it: the canvas, the inspector
   * or a host's `select`.
   */
  get selection(): Selection {
    return this.#selection;
  }

  set selection(wanted: Selection) {
    const next = withoutHidden(this.store.view, wanted);
    if (sameSelection(next, this.#selection)) return;
    this.#selection = next;
    this.#options.selected?.([...next.values()]);
  }

  /**
   * Call `listener` after every change of the open store, after the store
   * is replaced, and after a save; returns the removal.
   */
  listen(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Stop following the open store; the session is not used afterwards. */
  dispose(): void {
    this.#unsubscribe();
    this.#listeners.clear();
  }

  /**
   * Make `workspace` the open one, in a new store; `saved` when it equals its
   * file, which is called `name` and written back through `handle` (the
   * browser's) or at `path` (the server's). A workspace whose journal does
   * not reproduce its view is refused (`journal_mismatch`, at the first
   * place it differs) and the open one kept.
   */
  replace(
    workspace: Workspace,
    name: string,
    handle: FileSystemFileHandle | null,
    saved: boolean,
    path: string | null = null,
  ): LoadError | null {
    let next: Store;
    try {
      next = createStore(workspace, { author: this.#options.author() });
    } catch (error) {
      if (!(error instanceof JournalMismatchError)) throw error;
      return {
        problems: [{ code: ErrorCode.journalMismatch, message: error.message, path: error.path }],
      };
    }
    this.#unsubscribe();
    this.selection = NOTHING_SELECTED;
    // A load under way stops at its next step (`#loadTables`); what was asked
    // for the old workspace meanwhile is dropped, what is asked from now on runs.
    this.tables.clear();
    this.#askedMeanwhile = null;
    // A workspace's folders are its own: the next one names its own, granted anew.
    this.#granted.clear();
    if (this.#runFolder !== null) this.#granted.set(this.#runFolder.name, this.#runFolder);
    this.store = next;
    this.#lastView = next.view;
    this.#openings = next.openings;
    this.#savedName = next.view.name;
    this.savedView = saved ? next.view : null;
    this.fileName = name;
    this.handle = handle;
    this.path = path;
    this.#unsubscribe = next.subscribe(() => this.#changed());
    this.#notify();
    this.#options.replaced?.();
    return null;
  }

  /**
   * Open the workspace file `text` as saved; the reader's refusal, or `null`
   * when it opened. Where the file states old `location`s that lead outside
   * the workspace's folder (`outsideLocations`), one warning names their
   * manifests: no granted folder serves their files.
   */
  open(
    text: string,
    name = UNTITLED,
    handle: FileSystemFileHandle | null = null,
    path: string | null = null,
  ): LoadError | null {
    const workspace = readWorkspace(text);
    if (isLoadError(workspace)) return workspace;
    const refusal = this.replace(workspace, name, handle, true, path);
    if (refusal === null) this.#sayOutside(text);
    return refusal;
  }

  /** Warn once of the manifests whose old `location` in the workspace file `text` leads outside its folder. */
  #sayOutside(text: string): void {
    const outside = outsideLocations(text);
    if (outside.length === 0) return;
    const { view } = this.store;
    const named = outside.map(({ block, location }) => {
      const title = view.blocks[block] === undefined ? block : editorName(view, { block });
      return `"${title}" (${location})`;
    });
    this.#options.post(
      "warning",
      named.length === 1
        ? `The file of the manifest ${named.join("")} cannot be found in a granted folder: its location leads outside the workspace's folder.`
        : `The files of the manifests ${named.join(", ")} cannot be found in a granted folder: their locations lead outside the workspace's folder.`,
    );
  }

  /**
   * Open the file `path` of the folder the local server serves, named
   * `name` (the server's root, its last segment), as the editor starts on
   * it: that folder is the run's, granted under `name` in this workspace
   * and in every workspace opened after it. A workspace file
   * (`isWorkspaceFile`) is opened as saved (`open`), Save writing it back
   * there, and its own folder granted as the workspace's (`""`); `""`
   * scans the whole folder for import (`scan`); a `package.yaml` offers
   * that package alone, read with the manifests it lists and no listing of
   * the folder; any other path is read alone, as the one candidate (none
   * where the server holds no such file). A read the server refuses
   * rejects.
   */
  async openServerPath(path: string, name: string): Promise<ServerOpening> {
    const server = this.#options.files?.() ?? null;
    if (server === null) throw new Error(`${path} was asked of a server that offers no files`);
    const source = fromServer(server, name);
    this.#runFolder = source;
    this.grant(source, name);
    if (isWorkspaceFile(path)) {
      const text = await (await server.readFile(path)).text();
      const refusal = this.open(text, baseName(path), null, path);
      if (refusal === null) this.grant(fromServer(below(server, folderOf(path)), name), "");
      return { kind: "workspace", refusal };
    }
    if (path === "") return { kind: "folder", choice: await this.scan([source], []) };
    const problems: string[] = [];
    if (baseName(path) === PACKAGE_FILE) {
      const found = await this.#package(source, path, problems);
      return {
        kind: "folder",
        choice: { packages: found === null ? [] : [found], loose: [], problems },
      };
    }
    const bytes = await source.read(path);
    const loose = bytes === null ? [] : [await this.#candidate(source, path, bytes)];
    return { kind: "folder", choice: { packages: [], loose, problems } };
  }

  /** Let the user choose a folder in the system's folder dialog (`openFolder`); `null` when they cancel. */
  chooseFolder(): Promise<FolderSource | null> {
    return openFolder();
  }

  /** Let the user choose a zip file packing a folder (`openZip`); `null` when they cancel. */
  chooseZip(): Promise<FolderSource | null> {
    return openZip();
  }

  /**
   * Grant `source` under the name `as`, in place of any source granted
   * under it (what the missing-folder question does, and the run's server
   * folder): the blocks whose manifest files name that folder read their
   * files through it from now on, and the MatchClaim tables that were
   * waiting for it are read (`MatchClaimTables.loadWaiting`), what they say
   * posted (`report`), a failure posted as an error. A folder granted under
   * a name stands for the folder of that name, whatever its own; the
   * workspace's own folder is granted as `""`. A source the user hands over
   * otherwise is granted under a name of its own (`#nameFor`).
   */
  grant(source: FolderSource, as: string): void {
    this.#granted.set(as, source);
    this.tables
      .loadWaiting(as, (block) => this.store.view.blocks[block]?.manifest)
      .then(
        (messages) => this.report(messages),
        (error: unknown) =>
          this.#options.post(
            "error",
            `The MatchClaim tables waiting for ${as === "" ? "the workspace's folder" : `the folder ${as}`} were not loaded: ${messageOf(error)}`,
          ),
      );
  }

  /**
   * The name a source not granted is granted under: its own, where no
   * source is granted under it and `reserved` does not hold it (a folder
   * the blocks name that is missing is taken to be this one); else its own
   * followed by the first number free, `data (2)`, `data (3)`…, past every
   * name granted, named by a block's manifest file, or in `reserved`.
   */
  #nameFor(source: FolderSource, reserved: ReadonlySet<string>): string {
    if (!this.#granted.has(source.name) && !reserved.has(source.name)) return source.name;
    const taken = new Set([...this.#granted.keys(), ...reserved]);
    for (const file of Object.values(this.store.view.settings.manifests))
      if (file.path !== undefined) taken.add(file.folder ?? "");
    for (let number = 2; ; number += 1) {
      const name = `${source.name} (${number})`;
      if (!taken.has(name)) return name;
    }
  }

  /**
   * Grant `source` unless it is granted already, under the name its scan
   * gave it where that is still free, else under `#nameFor`'s; the name it
   * is granted under.
   */
  #granting(source: FolderSource): string {
    const granted = this.#grantedAs(source);
    if (granted !== null) return granted;
    const proposed = this.#proposed.get(source);
    const name =
      proposed !== undefined && !this.#granted.has(proposed)
        ? proposed
        : this.#nameFor(source, new Set());
    this.grant(source, name);
    return name;
  }

  /**
   * The names of the folders the open workspace's blocks name that are not
   * granted, by code point: a block's manifest file stating a `path` names
   * its `folder`, or, without one, the workspace's own folder, `""`.
   */
  missingFolders(): readonly string[] {
    const { view } = this.store;
    const names = new Set<string>();
    for (const block of Object.keys(view.blocks)) {
      const file = view.settings.manifests[block];
      if (file?.path === undefined) continue;
      const name = file.folder ?? "";
      if (!this.#granted.has(name)) names.add(name);
    }
    return [...names].sort(compareCodePoints);
  }

  /** Where block `block`'s manifest file lies (`BlockPlace`): `null` where its file states no path. */
  #placeOf(block: string): BlockPlace | null {
    const file = this.store.view.settings.manifests[block];
    if (file?.path === undefined) return null;
    const name = file.folder ?? "";
    const source = this.#granted.get(name);
    return source === undefined ? { missing: name, path: file.path } : { source, path: file.path };
  }

  /** The manifest files of the open view's blocks (`ManifestFiles`), made once for each view. */
  #filesOf(): ManifestFiles {
    const { view } = this.store;
    if (this.#files?.view !== view) this.#files = { view, files: new ManifestFiles(view) };
    return this.#files.files;
  }

  /** The name `source` is granted under, else the one it would be granted under (`#proposed`, `#nameFor`): the folder its candidates name. */
  #folderName(source: FolderSource): string {
    return (
      this.#grantedAs(source) ?? this.#proposed.get(source) ?? this.#nameFor(source, new Set())
    );
  }

  /** The name `source` itself is granted under; `null` where it is not granted. */
  #grantedAs(source: FolderSource): string | null {
    for (const [name, granted] of this.#granted) if (granted === source) return name;
    return null;
  }

  /**
   * Rename the workspace to `name` (`set {} {name}`, journalled): `null`
   * when it is renamed or already so called, else the store's refusal's
   * message (an empty name; a rename inside an editor).
   */
  rename(name: string): string | null {
    const field = {
      target: WORKSPACE,
      name: this.store.view.name,
      nullable: false,
      manifest: null,
    };
    const command = nameCommand(field, name);
    if (command === null) return null;
    return this.store.dispatch(command)?.message ?? null;
  }

  /**
   * Record on block `block`'s manifest the stacks its MatchClaims `loaded`
   * give (core's `stacksFromMatchClaims`), by one `set` of the block's
   * `stacks`, journaled and undoable, so that the drawing keeps them
   * without the table: only where the manifest states no stacks
   * (`statesStacks`; stated ones are kept as stated, never computed again)
   * and the MatchClaims give any.
   */
  #recordStacks(block: string, loaded: LoadedTable): void {
    const manifest = this.store.view.blocks[block]?.manifest;
    if (manifest === undefined || statesStacks(manifest)) return;
    const stacks = stacksFromMatchClaims(manifest, loaded.table.columns);
    if (stacks.length === 0) return;
    this.store.dispatch({ type: "set", changes: [{ target: { block }, values: { stacks } }] });
  }

  /** The open workspace as Save writes it. */
  text(): string {
    return writeWorkspace(this.store.snapshot());
  }

  /**
   * Save the open workspace: back into its file, or, with `as`, without a
   * file to write back to (a new workspace, one without a handle), or after
   * a rename since it was last opened or saved (until the rename is
   * undone), to a file the user chooses now, offered under the workspace's
   * file name: the one its name gives for a new or renamed workspace, else
   * its file's. A workspace opened from the server's folder
   * (`openServerPath`, or restored with its path) is written back there
   * through the server's file routes unless the file is chosen anew; every
   * other save is the browser's (`saveFile`), and where that downloads, the
   * page says so once. A save requested while one is under way is ignored.
   */
  async save(as: boolean): Promise<void> {
    if (this.#saving) return;
    this.#saving = true;
    const renamed = this.store.view.name !== this.#savedName;
    const offered =
      renamed || (this.handle === null && this.path === null && this.fileName === UNTITLED)
        ? workspaceFileName(this.store.view.name)
        : this.fileName;
    try {
      const server = this.#options.files?.() ?? null;
      const asking = as || renamed;
      if (server !== null && this.path !== null && !asking)
        await this.#saveOnServer(server, this.path);
      else await this.#saveInBrowser(asking, offered);
    } catch (error) {
      this.#options.post("error", `The workspace could not be saved: ${messageOf(error)}`);
    } finally {
      this.#saving = false;
    }
  }

  /** Save through the browser: into the handle unless `asking`, else to a file picked, or downloaded. */
  async #saveInBrowser(asking: boolean, offered: string): Promise<void> {
    const current = this.store.view;
    const text = this.text();
    const saved = await saveFile(text, WORKSPACE_FILE, offered, asking ? null : this.handle);
    if (saved === null) return;
    this.fileName = saved.name;
    this.handle = saved.handle;
    this.path = null;
    this.#saved(current);
    if (saved.handle === null && savesByDownload() && !this.#toldDownload) {
      this.#toldDownload = true;
      this.#options.post("info", SAVED_AS_DOWNLOAD);
    }
  }

  /** Save through the server, back into its file `path`; nothing changes when the write fails. */
  async #saveOnServer(server: SessionFiles, path: string): Promise<void> {
    const current = this.store.view;
    await server.writeFile(path, this.text());
    this.fileName = baseName(path);
    this.handle = null;
    // Changes made while the file was written are not in it, so they stay unsaved.
    this.#saved(current);
  }

  /** The view `current` is now the file's: no changes are unsaved, and its name is the saved one. */
  #saved(current: View): void {
    this.savedView = current;
    this.#savedName = current.name;
    this.#notify();
  }

  /**
   * The question to ask before the workspace and its MatchClaim tables are
   * replaced, naming what holds unsaved changes (`unsavedQuestion`): the
   * workspace, every table a belief changed; `null` when nothing does.
   */
  unsaved(): string | null {
    const tables = this.tables.changed.map(({ loaded }) => loaded.name);
    if (!this.dirty && tables.length === 0) return null;
    return unsavedQuestion(this.dirty ? this.fileName : null, tables);
  }

  /**
   * Save what `unsaved` names: the workspace first (`save`), then each
   * changed MatchClaim table, stopping at the first the viewer does not save
   * (a table that fails to write is reported); whether nothing unsaved is
   * left, so the workspace may be replaced.
   */
  async saveUnsaved(): Promise<boolean> {
    if (this.dirty) await this.save(false);
    if (this.dirty) return false;
    for (const { block } of this.tables.changed) {
      try {
        if ((await this.tables.save(block)) === null) return false;
      } catch (error) {
        this.#options.post("error", saveFailure(error));
        return false;
      }
    }
    return true;
  }

  /**
   * Import the manifest files the viewer picks in the browser's picker,
   * each a file given alone (`scan`, `importChosen`, every one checked), so
   * a file holding the same bytes as a block's is refused, with the
   * MatchClaim tables picked beside them (`readTables`).
   */
  async importManifest(canvas: ImportTarget, metrics: FontMetrics): Promise<void> {
    try {
      const picked = await openFiles(withMatchClaimTable(MANIFEST_FILE), true);
      const manifests = picked.filter(({ name }) => !isMatchClaimTable(name));
      const choice = await this.scan(
        [],
        manifests.map(({ file }) => file),
      );
      const blocks = await this.importChosen(choice, new Set(choice.loose), canvas, metrics);
      await this.readTables(picked, blocks);
    } catch (error) {
      this.#options.post("error", `The file could not be imported: ${messageOf(error)}`);
    }
  }

  /**
   * What the folders `sources` and the files `files` (given alone, with no
   * folder) offer for import. In each folder: every `package.yaml` is a
   * package, read and checked as TimeToShare checks one (`validatePackage`;
   * one it refuses is a problem), its manifests in its order, each resolved
   * against the package's root (`resolveIn`; one outside the folder or
   * missing is a problem); the manifest files outside the packages, named
   * `.tts.yaml`, `.tts.yml` or `.tts.json`, are loose; a folder holding no
   * file named so offers instead every `.yaml`, `.yml` or `.json` file of at
   * most 1 MiB whose value is an object with the keys `timetoshare` and
   * `timelines`. Every file given alone is loose. A candidate is called by
   * its manifest's `name`, else its file's name, and names the block
   * holding the same manifest already (`openAs`, `#holder`).
   * A folder not granted whose name is that of a folder the workspace's
   * blocks name and no source is granted under (`missingFolders`) is taken
   * to be that folder and granted under its name at once, whether or not
   * anything is imported from it; every other folder not granted is given
   * the name it will be granted under (`#nameFor`, two of one name in one
   * scan told apart too), which its candidates name.
   */
  async scan(sources: readonly FolderSource[], files: readonly File[]): Promise<ImportChoice> {
    const packages: PackageChoice[] = [];
    const loose: Candidate[] = [];
    const problems: string[] = [];
    const missing = new Set(this.missingFolders());
    const reserved = new Set<string>();
    for (const source of sources) {
      if (this.#grantedAs(source) !== null) continue;
      if (missing.has(source.name)) {
        missing.delete(source.name);
        this.grant(source, source.name);
        continue;
      }
      const name = this.#nameFor(source, reserved);
      reserved.add(name);
      this.#proposed.set(source, name);
    }
    for (const source of sources) {
      const paths = await source.files();
      const listed = new Set<string>();
      for (const path of paths.filter((item) => baseName(item) === PACKAGE_FILE)) {
        const found = await this.#package(source, path, problems);
        if (found === null) continue;
        packages.push(found);
        for (const candidate of found.manifests) listed.add(candidate.path);
      }
      const named = paths.filter((path) => endsWithOne(path, MANIFEST_EXTENSIONS));
      const outside = (
        named.length > 0 ? named : paths.filter((path) => endsWithOne(path, DATA_EXTENSIONS))
      ).filter((path) => !listed.has(path));
      for (const path of outside) {
        const bytes = await source.read(path);
        if (bytes === null) continue;
        let value: unknown;
        if (named.length === 0) {
          if (bytes.size > LARGEST_SNIFFED) continue;
          value = parsed(await bytes.text());
          if (!isJsonObject(value) || !("timetoshare" in value) || !("timelines" in value))
            continue;
        }
        loose.push(await this.#candidate(source, path, bytes, value));
      }
    }
    for (const file of files) loose.push(await this.#candidate(null, file.name, file));
    return { packages, loose, problems };
  }

  /**
   * The package `path` of `source` (`scan`): `null`, its problem pushed to
   * `problems`, where it cannot be read or TimeToShare refuses it; a
   * manifest it lists that lies outside the folder or is missing is a
   * problem, and left out.
   */
  async #package(
    source: FolderSource,
    path: string,
    problems: string[],
  ): Promise<PackageChoice | null> {
    const where = `${source.name}/${path}`;
    const bytes = await source.read(path);
    if (bytes === null) return null;
    let value: unknown;
    try {
      value = loads(await bytes.text());
      validatePackage(value);
    } catch (error) {
      problems.push(`${where} is not a package TimeLineEditor can read: ${messageOf(error)}`);
      return null;
    }
    const entries = isJsonObject(value) && Array.isArray(value.manifests) ? value.manifests : [];
    const manifests: Candidate[] = [];
    for (const entry of entries) {
      const url = isJsonObject(entry) && typeof entry.url === "string" ? entry.url : null;
      if (url === null) continue;
      const at = resolveIn(path, url);
      const file = at === null ? null : await source.read(at);
      if (at === null || file === null) {
        problems.push(`${url}, listed by ${where}, is not in the folder ${source.name}.`);
        continue;
      }
      manifests.push(await this.#candidate(source, at, file));
    }
    return { source, path, name: statedName(value), manifests };
  }

  /**
   * The candidate of the file `path` of `source` (a file given alone without
   * one), whose bytes are `bytes`; `read` the value of their text where it
   * was read already, which is then not read again.
   */
  async #candidate(
    source: FolderSource | null,
    path: string,
    bytes: Blob,
    read?: unknown,
  ): Promise<Candidate> {
    const text = await bytes.text();
    const digest = await sha256Of(bytes);
    const value = read === undefined ? parsed(text) : read;
    const label = statedName(value) ?? baseName(path);
    const candidate: Candidate = {
      source,
      path,
      label,
      openAs: this.#holder(source, path, digest),
    };
    this.#scanned.set(candidate, { text, digest, value });
    return candidate;
  }

  /**
   * The block of the open workspace holding the same manifest as the file
   * `path` of `source` whose bytes' digest is `digest`, `null` where none
   * does. For a file given alone (`source` `null`): the block whose
   * manifest file's digest is the bytes'. For a file of a folder: the block
   * whose manifest file names the same path in the same folder (by the name
   * it is granted under, `#folderName`); or names the same path, with the
   * same digest, in a folder of the source's own name (the same folder
   * chosen again, granted under another name, `data (2)`); or lies in no
   * folder (a file picked alone) and has the same digest. The same bytes in
   * two folders of other names, or at two paths, are two manifests.
   * The blocks are looked up in `files`, the open view's manifest files
   * unless given (an import adding blocks gives its own, `#importTexts`).
   */
  #holder(
    source: FolderSource | null,
    path: string,
    digest: string,
    files: ManifestFiles = this.#filesOf(),
  ): BlockId | null {
    const folder = source === null ? null : this.#folderName(source);
    for (const [block, file] of files.near(path, digest)) {
      const equal = file.sha256 === digest;
      if (source === null || folder === null) {
        if (equal) return block;
        continue;
      }
      if (file.path === undefined) {
        if (equal) return block;
        continue;
      }
      if (file.path !== path) continue;
      const named = file.folder ?? "";
      if (named === folder) return block;
      if (equal && (this.#granted.get(named)?.name ?? named) === source.name) return block;
    }
    return null;
  }

  /**
   * Import what the user chose of `choice` (`scan`): every manifest of a
   * package, those not among `checked` as hidden blocks; a loose
   * candidate only where checked; a candidate the workspace holds already
   * (`openAs`, or found so now: the same manifest imported earlier in this
   * call) never. Each new block's manifest file records its folder (the
   * name its source is granted under), its path and the digest of its
   * bytes; the folders of the blocks imported are granted. Every file is
   * read first; the blocks are then added in one run (`#importTexts`), so
   * the canvas and the inspector draw the import once. The new blocks, in
   * the order imported.
   */
  async importChosen(
    choice: ImportChoice,
    checked: ReadonlySet<Candidate>,
    canvas: ImportTarget,
    metrics: FontMetrics,
  ): Promise<readonly BlockId[]> {
    const chosen = [
      ...choice.packages.flatMap(({ manifests }) =>
        manifests.map((candidate) => ({ candidate, hidden: !checked.has(candidate) })),
      ),
      ...choice.loose
        .filter((candidate) => checked.has(candidate))
        .map((candidate) => ({ candidate, hidden: false })),
    ];
    const placing = { canvas, metrics, visible: canvas.visible() };
    const left = notImported();
    const texts: Incoming[] = [];
    for (const { candidate, hidden } of chosen) {
      const { source, path, label } = candidate;
      if (source !== null) this.#granting(source);
      const scanned = this.#scanned.get(candidate) ?? (await scannedOf(source, path));
      if (scanned === null) {
        left.unread.push({ label, folder: source?.name });
        continue;
      }
      texts.push({ source, path, label, hidden, ...scanned });
    }
    return this.#importTexts(texts, placing, left);
  }

  /**
   * Read the tables among `picked` as tables of `blocks`: every one is a
   * MatchClaim table, read through the server as the table of the block
   * whose manifest names a MatchClaim table of its file name, else of the
   * only block; a table no block takes is reported. A block whose table is
   * not among them says nothing: Show matches loads it.
   */
  async readTables(picked: readonly Opened[], blocks: readonly string[]): Promise<void> {
    const manifestOf = (block: string) => this.store.view.blocks[block]?.manifest;
    const naming = (name: string) =>
      blocks.filter((block) => {
        const manifest = manifestOf(block);
        const url = manifest === undefined ? null : namedTable(manifest);
        return url !== null && fileNameOf(url) === name;
      });
    for (const opened of picked) {
      if (!isMatchClaimTable(opened.name)) continue;
      const named = naming(opened.name);
      const [block] = named.length > 0 ? named : blocks.length === 1 ? blocks : [];
      const manifest = block === undefined ? undefined : manifestOf(block);
      if (block === undefined || manifest === undefined) {
        this.#options.post(
          "warning",
          `${opened.name} was not loaded: no manifest picked with it names it.`,
        );
        continue;
      }
      const failure = await this.tables.load(block, manifest, [opened.file], opened.name);
      if (failure !== null) this.#options.post("error", failure);
      const notShown = failure === null ? notShownMessage(this.tables.of(block)) : null;
      if (notShown !== null) this.#options.post("info", notShown);
    }
  }

  /**
   * Load the MatchClaim table every block's manifest names where it is not
   * loaded (what turning Show matches on asks), block after block in
   * the canvas's one order of blocks (the arranger's `blocksInOrder`): from
   * the manifest's folder, silently, else as the user chooses it
   * (`MatchClaimTables.loadNamed`), a folder not granted asked for once
   * (the other blocks in it wait for it, `grant`); what each
   * load says is posted (`report`). Where no block holds a table then, the
   * message bar says so as information (`NO_MATCHES`). While no server can
   * read a table nothing is asked: where no block holds a table or a
   * block's manifest names one the block does not hold, the message bar
   * says as information that matches need a running server and how to
   * start one (`HOW_TO_START_A_SERVER`), in place of every question. While the
   * server given has not answered its health check yet
   * (`MatchClaimTables.waiting`) nothing is said: it may be slow rather
   * than missing, and the editor calls this again once it answers. A call
   * while a load is under way returns at once; once that load settles, it
   * is run, unless Show matches was turned off meanwhile (`matchesShown`).
   * It never rejects: what a load throws is posted as an error.
   */
  loadNamedTables(): Promise<void> {
    return this.#loadTables(true, []);
  }

  /**
   * Run one load of named tables: of every shown block (`all`, what Show
   * matches asks, `#loadShown`), else of the blocks `ids` (shown again).
   * While a load is under way it is kept for when that one settles
   * (`#askedMeanwhile`) and this resolves at once; the load under way then
   * runs it, while Show matches is still on. Each round belongs to the
   * workspace open when it began (the tables' `generation`): another
   * workspace opened meanwhile stops it at its next step, saying nothing
   * (`replace` drops what was asked for the old one meanwhile). What a load
   * throws is posted once as an error ("The MatchClaim tables were not
   * loaded: …"), so this never rejects.
   */
  async #loadTables(all: boolean, ids: readonly BlockId[]): Promise<void> {
    if (this.#loadingTables) {
      const meanwhile = this.#askedMeanwhile ?? { all: false, ids: [] };
      meanwhile.all ||= all;
      meanwhile.ids.push(...ids.filter((id) => !meanwhile.ids.includes(id)));
      this.#askedMeanwhile = meanwhile;
      return;
    }
    this.#loadingTables = true;
    try {
      let next: { readonly all: boolean; readonly ids: readonly BlockId[] } | null = { all, ids };
      while (next !== null) {
        const generation = this.tables.generation;
        try {
          if (next.all) await this.#loadShown(generation);
          else await this.#loadTablesOf(next.ids, generation);
        } catch (error) {
          if (this.tables.generation === generation)
            this.#options.post(
              "error",
              `The MatchClaim tables were not loaded: ${messageOf(error)}`,
            );
        }
        next = this.#askedMeanwhile;
        this.#askedMeanwhile = null;
        if (this.#options.matchesShown?.() === false) next = null;
      }
    } finally {
      this.#loadingTables = false;
      this.#askedMeanwhile = null;
    }
  }

  /**
   * What `loadNamedTables` does once no other load is under way, as a round
   * of the tables' `generation` `generation` (`#loadTablesOf`).
   */
  async #loadShown(generation: number): Promise<void> {
    if (this.tables.unavailable !== null) {
      if (!this.tables.waiting && (!this.#holdsTable() || this.#namesUnheldTable()))
        this.#options.post("info", HOW_TO_START_A_SERVER);
      return;
    }
    await this.#loadTablesOf(
      shownBlocksInOrder(this.store.view).map(({ id }) => id),
      generation,
    );
    if (this.tables.generation === generation && !this.#holdsTable())
      this.#options.post("info", NO_MATCHES);
  }

  /**
   * Load the tables the manifests of the blocks `ids` name, block after
   * block (`MatchClaimTables.loadNamed`), one question per folder not
   * granted; what each load says is posted. The blocks are those of the
   * workspace open under the tables' `generation` `generation`: once
   * another is opened the round stops, saying nothing more.
   */
  async #loadTablesOf(ids: readonly BlockId[], generation: number): Promise<void> {
    // One question per folder not granted: the blocks after the first in it wait for it.
    const asked = new Set<string>();
    for (const id of ids) {
      if (this.tables.generation !== generation) return;
      const manifest = this.store.view.blocks[id]?.manifest;
      if (manifest === undefined) continue;
      const messages = await this.tables.loadNamed(id, manifest, asked);
      if (this.tables.generation !== generation) return;
      this.report(messages);
    }
  }

  /** Whether a shown block's manifest names a MatchClaim table the block does not hold. */
  #namesUnheldTable(): boolean {
    return shownBlocksInOrder(this.store.view).some(
      (block) => namedTable(block.manifest) !== null && this.tables.of(block.id) === null,
    );
  }

  /** Whether a block of the open workspace holds a MatchClaim table. */
  #holdsTable(): boolean {
    return Object.keys(this.store.view.blocks).some((id) => this.tables.of(id) !== null);
  }

  /** Post what a load of tables says: its information, then its failures as errors. */
  report(messages: TableMessages): void {
    for (const text of messages.informed) this.#options.post("info", text);
    for (const text of messages.failed) this.#options.post("error", text);
  }

  /**
   * Open the workspace file among `picked` (`isWorkspaceFile`) as saved
   * (`open`), the MatchClaim tables picked beside it read as its blocks'
   * (`readTables`); the reader's refusal, or `null` when it opened. Every
   * other file is reported and left.
   */
  async openPicked(picked: readonly Opened[]): Promise<LoadError | null> {
    const [workspace, ...others] = picked.filter((opened) => isWorkspaceFile(opened.name));
    if (workspace === undefined) {
      this.#options.post(
        "warning",
        "No workspace file was picked: a MatchClaim table opens with its workspace.",
      );
      return null;
    }
    for (const other of others)
      this.#options.post("warning", `${other.name} was not opened: one workspace opens at a time.`);
    for (const other of picked) {
      if (isWorkspaceFile(other.name) || isMatchClaimTable(other.name)) continue;
      this.#options.post(
        "warning",
        `${other.name} was not opened: a manifest is opened without a workspace.`,
      );
    }
    const refusal = this.open(await workspace.file.text(), workspace.name, workspace.handle);
    if (refusal !== null) return refusal;
    await this.readTables(picked, Object.keys(this.store.view.blocks));
    return null;
  }

  /**
   * Add the manifest of the manifest example `example` as one new block
   * (`#importTexts`, refused as a duplicate as any import is): where it says
   * which folder it is served in (`Example.source`), as a file of that
   * folder, which is granted, so the files it names are read from there;
   * else as a file without folder.
   */
  async importExample(example: Example, canvas: ImportTarget, metrics: FontMetrics): Promise<void> {
    try {
      const text = await example.text();
      const served = example.source;
      if (served !== undefined) this.#granting(served.folder);
      const incoming: Incoming = {
        source: served?.folder ?? null,
        path: served?.path ?? example.label,
        label: example.label,
        hidden: false,
        text,
        digest: await sha256Of(new Blob([text])),
      };
      this.#importTexts([incoming], { canvas, metrics, visible: canvas.visible() }, notImported());
    } catch (error) {
      this.#options.post("error", `The example could not be added: ${messageOf(error)}`);
    }
  }

  /**
   * Import the files `incoming`, each as one new block, hidden where it
   * says so, in one synchronous run: the new blocks, in order. First each
   * is checked: a manifest the workspace holds already (the same path in
   * the same folder, or for a file without folder the same bytes:
   * `#holder`) is not added, nor is a text that is no manifest
   * TimeLineEditor can read; then every other is added, a manifest the
   * same run added already left out as held (the run's own `ManifestFiles`
   * take each file it adds), and every new block's manifest file is
   * configured at once. Each text, in any of TimeToShare's
   * serializations, is placed in `placing.visible` (the view shown before
   * any editor was left), its top-left at the centre, moved right past
   * every block it would overlap (`metrics` measure the drawings). How the
   * text writes the manifest (its form, its styling, its serialization) and
   * which file it came from (`folder`, `path`, `sha256`) become the block's
   * manifest file in the settings, so Export writes it back as it came and
   * its folder's files are found again. A manifest without a `graphical`
   * object is given its roots' default timestamps (`importedManifest`). An
   * editor changes only what it edits, so before a manifest is added every
   * open editor is left (Done); duplicates and refused files leave them
   * open.
   * Afterwards, once: where blocks were added, the shown ones are selected
   * (none where every one is hidden); where none was and manifests were
   * held already, the blocks holding them are selected, where shown and the
   * innermost open editor keeps them (`existing`); either way
   * `placing.canvas` takes the focus. What was not imported is said, with
   * what `left` holds already (`#sayLeft`).
   */
  #importTexts(
    incoming: readonly Incoming[],
    placing: Placing,
    left: NotImported,
  ): readonly BlockId[] {
    const files = new ManifestFiles(this.store.view);
    const readable: Readable[] = [];
    for (const file of incoming) {
      const held = this.#holder(file.source, file.path, file.digest, files);
      if (held !== null) {
        left.held.push({ label: file.label, block: held });
        continue;
      }
      const read = readManifestFile(file.text, file.value);
      if (isLoadError(read)) left.unreadable.push({ label: file.label, problems: read.problems });
      else readable.push({ ...file, read });
    }
    const added = new Map<BlockId, ManifestFile>();
    for (const { source, path, label, digest, hidden, read } of readable) {
      const held = this.#holder(source, path, digest, files);
      if (held !== null) {
        left.held.push({ label, block: held });
        continue;
      }
      while (this.store.editing.length > 0) this.store.done();
      const id = mintBlockId();
      const command = addCommand(
        this.store.view,
        id,
        importedManifest(read.manifest),
        placing.visible,
        placing.metrics,
        this.#options.pane,
        hidden,
      );
      const refusal = this.store.dispatch(command);
      if (refusal !== null) {
        left.refused.push({ label, problem: refusal });
        continue;
      }
      const file: ManifestFile = {
        ...read.file,
        ...(source === null ? {} : { folder: this.#folderName(source), path }),
        sha256: digest,
      };
      added.set(id, file);
      files.add(id, file);
    }
    if (added.size > 0) {
      const configured = this.store.configure({ manifests: Object.fromEntries(added) });
      if (configured !== null) throw new Error(`a manifest file is refused: ${configured.message}`);
    }
    const blocks = [...added.keys()];
    const { view } = this.store;
    let holders = NOTHING_SELECTED;
    if (blocks.length > 0) {
      const shown = blocks.filter((block) => view.blocks[block]?.hidden !== true);
      this.selection = selectionOf(shown.map((block) => ({ block })));
    } else if (left.held.length > 0) {
      const shown = left.held.filter(({ block }) => view.blocks[block]?.hidden !== true);
      holders = existing(
        view,
        selectionOf(shown.map(({ block }) => ({ block }))),
        this.store.editing.at(-1) ?? null,
      );
      if (holders.size > 0) this.selection = holders;
    }
    if (blocks.length > 0 || left.held.length > 0) placing.canvas.focus();
    this.#sayLeft(left, holders);
    return blocks;
  }

  /**
   * Say what an import left out, one message for each kind: the manifests
   * held already (a warning, naming the block holding each and whether it
   * is now selected, among `holders`), the files a folder did not give,
   * the texts that are no manifest TimeLineEditor can import and the
   * manifests the store refused to add (errors). One file of a kind is
   * said alone; several are counted, each one listed in the message's
   * details, the readers' problems led by the file they lie in.
   */
  #sayLeft(left: NotImported, holders: Selection): void {
    const { post } = this.#options;
    const { view } = this.store;
    const openAs = ({ label, block }: { label: string; block: BlockId }) =>
      `${label} is already open as "${editorName(view, { block })}"`;
    const [held] = left.held;
    if (left.held.length === 1 && held !== undefined) {
      const selected = isSelected(holders, { block: held.block });
      post("warning", `${openAs(held)}${selected ? ", which is now selected" : ""}.`);
    } else if (left.held.length > 1) {
      post(
        "warning",
        `${left.held.length} manifests are already open${holders.size > 0 ? "; the shown blocks holding them are now selected" : ""}.`,
        [],
        left.held.map(openAs),
      );
    }
    const [unread] = left.unread;
    if (left.unread.length === 1 && unread !== undefined) {
      post("error", `${unread.label} could not be read from the folder ${unread.folder}.`);
    } else if (left.unread.length > 1) {
      post(
        "error",
        `${left.unread.length} files could not be read from their folders.`,
        [],
        left.unread.map(({ label, folder }) => `${label}, in the folder ${folder}`),
      );
    }
    const [unreadable] = left.unreadable;
    if (left.unreadable.length === 1 && unreadable !== undefined) {
      post(
        "error",
        `${unreadable.label} is not a manifest TimeLineEditor can import.`,
        unreadable.problems,
      );
    } else if (left.unreadable.length > 1) {
      post(
        "error",
        `${left.unreadable.length} files are not manifests TimeLineEditor can import.`,
        left.unreadable.flatMap(({ label, problems }) =>
          problems.map((problem) => ({ ...problem, message: `${label}: ${problem.message}` })),
        ),
        left.unreadable.map(({ label }) => label),
      );
    }
    for (const { label, problem } of left.refused)
      post("error", `${label} could not be added.`, [problem]);
  }

  /** The block the whole selection lies in, if it lies in exactly one. */
  get exportable(): string | null {
    const blocks = new Set([...this.selection.values()].map(blockOf));
    const [only] = blocks;
    return blocks.size === 1 && only !== undefined && this.live.view.blocks[only] !== undefined
      ? only
      : null;
  }

  /**
   * Export the manifest of the block the selection lies in as the block's
   * manifest file says (`manifestFileOf`): in its form, with or without its
   * styling, in its serialization, under the file name of that
   * serialization.
   */
  async exportManifest(): Promise<void> {
    const id = this.exportable;
    const block = id === null ? undefined : this.store.view.blocks[id];
    if (id === null || block === undefined) return;
    const file = manifestFileOf(this.store.view.settings, id);
    try {
      const text = saveManifest(block.manifest, file);
      await saveFile(
        text,
        manifestFileKind(file.serialization),
        manifestFileName(block.manifest, file.serialization),
      );
    } catch (error) {
      this.#options.post("error", `The manifest could not be exported: ${messageOf(error)}`);
    }
  }

  /** The blocks the selection lies in, in the canvas's order of blocks (the arranger's `blocksInOrder`). */
  get selectedBlocks(): readonly BlockId[] {
    const blocks = new Set([...this.selection.values()].map(blockOf));
    return blocksInOrder(this.live.view)
      .map(({ id }) => id)
      .filter((id) => blocks.has(id));
  }

  /** The file names the blocks `ids` want in a package, in their order (`wantedFileName`). */
  wantedFileNames(ids: readonly BlockId[]): readonly string[] {
    const { view } = this.live;
    return ids.flatMap((id) => {
      const block = view.blocks[id];
      return block === undefined
        ? []
        : [wantedFileName(block.manifest, manifestFileOf(view.settings, id))];
    });
  }

  /**
   * The blocks Export package… exports for `scope`, in the canvas's order
   * of blocks: every block of the workspace, hidden ones included, or the
   * blocks the selection lies in.
   */
  exportedBlocks(scope: PackageScope): readonly BlockId[] {
    return scope === "workspace"
      ? blocksInOrder(this.live.view).map(({ id }) => id)
      : this.selectedBlocks;
  }

  /**
   * Export the blocks of `scope` as one package through the server
   * (`exportRequest`): each block's manifest with its manifest file's
   * folder where it is granted, and the table it holds. The whole
   * workspace is called by the workspace's name unless that is the default
   * one; a selection is called nothing (a source package keeps its name).
   * The zip the server answers is saved (`saveFile`) as `<workspace
   * name>.zip`, or for a selection `<first manifest's file name>.zip`
   * without `.tts.yaml` or `.tts.json`. A server naming files the request
   * lacks (the tables a registry locates, the source files of parses: the
   * editor cannot read them off their tables) is asked again with every
   * file it named so far (`exportRequest` given them `needed`), as long as
   * it names new ones; one naming only files named before is refused. A
   * refusal, the editor's or the server's (each problem of the
   * package check with its file, `exportFailure`), is posted as an error.
   * Nothing without a server exporting packages.
   */
  async exportPackage(scope: PackageScope): Promise<void> {
    const server = this.#options.packages?.() ?? null;
    const { view } = this.store;
    const ids = this.exportedBlocks(scope);
    if (server === null || ids.length === 0) return;
    const blocks = ids.flatMap((id) => {
      const block = view.blocks[id];
      if (block === undefined) return [];
      const file = manifestFileOf(view.settings, id);
      const source =
        file.path === undefined ? null : (this.#granted.get(file.folder ?? "") ?? null);
      return [{ manifest: block.manifest, file, source, table: this.tables.of(id) }];
    });
    const whole = scope === "workspace";
    const [first = ""] = packageFileNames(
      blocks.map(({ manifest, file }) => wantedFileName(manifest, file)),
    );
    const offered = zipFileName(whole ? view.name : fileStem(first));
    const name = whole && view.name !== UNTITLED_WORKSPACE ? view.name : null;
    try {
      const needed: NeededFile[] = [];
      let zip: Blob | null = null;
      while (zip === null) {
        const request = await exportRequest(blocks, name, needed);
        if ("refused" in request) {
          this.#options.post("error", request.refused);
          return;
        }
        try {
          zip = await server.exportPackage(request.header, request.parts);
        } catch (error) {
          const named = error instanceof ServerError ? (error.refusal?.needed ?? []) : [];
          const fresh = named.filter(
            (file) =>
              !needed.some((sent) => sent.source === file.source && sent.path === file.path),
          );
          if (fresh.length === 0) throw error;
          needed.push(...fresh);
        }
      }
      await saveFile(zip, ZIP_FILE, offered);
    } catch (error) {
      this.#options.post("error", exportFailure(error));
    }
  }

  /** Undo or redo. */
  step(back: boolean): void {
    if (back) this.store.undo();
    else this.store.redo();
  }

  /**
   * The open store changed (a command, an undo or a redo, an editor opened
   * or closed, a setting): an editor that opened selects its edited
   * element (`editedSelection`), every other change keeps of the selection
   * what the view keeps under the innermost open editor (`existing`); then
   * tell the listeners.
   */
  #changed(): void {
    const { store } = this;
    const innermost = store.editing.at(-1) ?? null;
    const opened = store.openings !== this.#openings;
    this.#openings = store.openings;
    this.selection =
      opened && innermost !== null
        ? editedSelection(store.view, innermost)
        : existing(store.view, this.selection, innermost);
    const before = this.#lastView;
    this.#lastView = store.view;
    if (before !== store.view && this.#options.matchesShown?.() === true)
      this.#loadShownAgain(shownAgain(before, store.view));
    this.#notify();
  }

  /**
   * Load the tables of the blocks `ids`, shown again while Show matches is
   * on (`#loadTables`: once a load under way settles, if one is); nothing
   * while no server can read a table.
   */
  #loadShownAgain(ids: readonly BlockId[]): void {
    if (ids.length === 0 || this.tables.unavailable !== null) return;
    void this.#loadTables(false, ids);
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
