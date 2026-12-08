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
  editedSelection,
  existing,
  liveStore,
  NOTHING_SELECTED,
  withoutHidden,
} from "@timetoalign/tilie-arranger";
import type { FileServer } from "@timetoalign/tilie-client";
import type { Address, LoadError, Problem, Store, View, Workspace } from "@timetoalign/tilie-core";
import {
  createStore,
  ErrorCode,
  emptyWorkspace,
  isLoadError,
  JournalMismatchError,
  outsideLocations,
  readWorkspace,
  sameView,
  WORKSPACE,
  writeWorkspace,
} from "@timetoalign/tilie-core";
import type { Opened } from "./files.ts";
import {
  isMatchClaimTable,
  isWorkspaceFile,
  saveFile,
  savesByDownload,
  UNTITLED,
  WORKSPACE_FILE,
  workspaceFileName,
} from "./files.ts";
import { FolderGrants } from "./folderGrants.svelte.ts";
import type { ImportChoice } from "./importer.svelte.ts";
import { Importer } from "./importer.svelte.ts";
import { nameCommand } from "./inspector/properties.ts";
import { sameSelection } from "./inspector/selection.ts";
import { editorName } from "./inspector/words.ts";
import {
  type AskTables,
  type MatchClaimServer,
  MatchClaimTables,
  saveFailure,
  unsavedQuestion,
} from "./matchClaims.svelte.ts";
import { messageOf, type Post } from "./messages.svelte.ts";
import type { PackageServer } from "./packageExporter.svelte.ts";
import { PackageExporter } from "./packageExporter.svelte.ts";
import type { ServerFiles } from "./sources.ts";
import { baseName, folderOf, fromServer } from "./sources.ts";
import { TableLoader } from "./tableLoader.svelte.ts";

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

/** The local server's file routes, as the session uses them: read a folder and its files, write a workspace back. */
export type SessionFiles = Pick<FileServer, "listFolder" | "readFile" | "writeFile">;

/** What starting the editor on a path of the server's folder opened (`openServerPath`). */
export type ServerOpening =
  | { readonly kind: "workspace"; readonly refusal: LoadError | null }
  | { readonly kind: "folder"; readonly choice: ImportChoice };

export type { Candidate, ImportChoice } from "./importer.svelte.ts";
export type { PackageScope } from "./packageExporter.svelte.ts";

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
   * Whether the workspace holds changes its file does not: the live view compared with the saved
   * one by content, since a view the store rebuilds (an undo past the views it keeps) is a new
   * object equal to the saved one.
   */
  readonly dirty: boolean = $derived(!sameView(this.live.view, this.savedView));
  /** The MatchClaim tables of the open workspace's blocks, held for the session, never written to its file. */
  readonly tables: MatchClaimTables;
  /** The folders granted to the open workspace, by the name its blocks name them by. */
  readonly folders: FolderGrants;
  /** The open workspace's exports: Export manifest… and Export package…. */
  readonly exporter: PackageExporter;
  /** The loads of the MatchClaim tables the open workspace's manifests name. */
  readonly tableLoader: TableLoader;
  /** The imports of manifests into the open workspace. */
  readonly importer: Importer;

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
  readonly #options: SessionOptions;

  constructor(options: SessionOptions) {
    this.#options = options;
    this.tableLoader = new TableLoader(this, {
      post: options.post,
      matchesShown: () => options.matchesShown?.(),
    });
    this.folders = new FolderGrants({
      view: () => this.store.view,
      granted: (name) => this.tableLoader.loadWaiting(name),
    });
    this.tables = new MatchClaimTables(options.matchClaims ?? null, {
      ask: options.askTables ?? null,
      computes: options.computes,
      place: (block) => this.folders.placeOf(block),
      grant: (source, name) => this.folders.grant(source, name),
      failure: options.healthFailure,
      manifestOf: (block) => this.store.view.blocks[block]?.manifest,
      held: (block, loaded) => this.tableLoader.recordStacks(block, loaded),
    });
    this.importer = new Importer(this, { post: options.post, pane: options.pane });
    this.exporter = new PackageExporter(this, {
      post: options.post,
      server: () => options.packages?.() ?? null,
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
    // A load under way stops at its next step (`TableLoader`); what was asked
    // for the old workspace meanwhile is dropped, what is asked from now on runs.
    this.tables.clear();
    this.tableLoader.clear();
    // A workspace's folders are its own: the next one names its own, granted anew.
    this.folders.clear();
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
    this.folders.setRunFolder(source);
    this.folders.grant(source, name);
    if (isWorkspaceFile(path)) {
      const text = await (await server.readFile(path)).text();
      const refusal = this.open(text, baseName(path), null, path);
      if (refusal === null) this.folders.grant(fromServer(below(server, folderOf(path)), name), "");
      return { kind: "workspace", refusal };
    }
    return { kind: "folder", choice: await this.importer.choiceAt(source, path) };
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
    await this.tableLoader.readTables(picked, Object.keys(this.store.view.blocks));
    return null;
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
    this.tableLoader.viewChanged(before, store.view);
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
