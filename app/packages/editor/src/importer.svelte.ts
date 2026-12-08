/**
 * How manifests come into a workspace session: folders and files scanned
 * for what they offer (packages, loose manifests), the viewer's choice
 * imported as new blocks, a manifest example added, each manifest the
 * workspace holds already refused, and what was left out said.
 */

import type { Pane, Selection } from "@timetoalign/tilie-arranger";
import {
  addCommand,
  existing,
  isSelected,
  NOTHING_SELECTED,
  selectionOf,
} from "@timetoalign/tilie-arranger";
import type {
  BlockId,
  LoadError,
  ManifestFile,
  Problem,
  Store,
  View,
} from "@timetoalign/tilie-core";
import {
  importedManifest,
  isLoadError,
  mintBlockId,
  readManifestFile,
} from "@timetoalign/tilie-core";
import type { FontMetrics } from "@timetoalign/timetoshare";
import { isJsonObject, loads, validatePackage } from "@timetoalign/timetoshare";
import type { Example } from "./examples.ts";
import { isMatchClaimTable, MANIFEST_FILE, openFiles, withMatchClaimTable } from "./files.ts";
import type { FolderGrants } from "./folderGrants.svelte.ts";
import { editorName } from "./inspector/words.ts";
import { messageOf, type Post } from "./messages.svelte.ts";
import type { FolderSource } from "./sources.ts";
import { baseName, resolveIn, sha256Of } from "./sources.ts";
import type { TableLoader } from "./tableLoader.svelte.ts";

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
 * after them (`add`): what `Importer.#holder` compares a file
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

/**
 * `choice` without the candidates the workspace holds already: the dialog
 * shows those as open, so an import passes them over without a word.
 */
export function withoutOpen(choice: ImportChoice): ImportChoice {
  return {
    packages: choice.packages.map((found) => ({
      ...found,
      manifests: found.manifests.filter(({ openAs }) => openAs === null),
    })),
    loose: choice.loose.filter(({ openAs }) => openAs === null),
    problems: choice.problems,
  };
}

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

/** What an import reads and changes of its session: the open store, the folders granted and the loads of tables. */
export interface ImportHost {
  readonly store: Store;
  readonly folders: FolderGrants;
  readonly tableLoader: Pick<TableLoader, "readTables">;
}

/** What an `Importer` is made with: where it posts messages, how it selects, and the canvas's pane. */
export interface ImporterOptions {
  /** Show a message at its level (`Messages.post`). */
  readonly post: Post;
  /** Select `selection` in the session: the blocks an import added, or those holding what it left out. */
  readonly select: (selection: Selection) => void;
  /** The canvas's pane, which a new block is placed by as the canvas draws it; without it, layout's default view. */
  readonly pane?: Pane | undefined;
}

/** The imports of one workspace session. */
export class Importer {
  readonly #host: ImportHost;
  readonly #options: ImporterOptions;
  /** What a scan read of each candidate: its text and its bytes' digest, so an import reads nothing twice. */
  readonly #scanned = new WeakMap<Candidate, Scanned>();
  /** The manifest files of the view they were made of (`#filesOf`). */
  #files: { readonly view: View; readonly files: ManifestFiles } | null = null;

  constructor(host: ImportHost, options: ImporterOptions) {
    this.#host = host;
    this.#options = options;
  }

  /** The manifest files of the open view's blocks (`ManifestFiles`), made once for each view. */
  #filesOf(): ManifestFiles {
    const { view } = this.#host.store;
    if (this.#files?.view !== view) this.#files = { view, files: new ManifestFiles(view) };
    return this.#files.files;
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
      await this.#host.tableLoader.readTables(picked, blocks);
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
   * the name it will be granted under (`FolderGrants.nameFor`, two of one name in one
   * scan told apart too), which its candidates name.
   */
  async scan(sources: readonly FolderSource[], files: readonly File[]): Promise<ImportChoice> {
    const packages: PackageChoice[] = [];
    const loose: Candidate[] = [];
    const problems: string[] = [];
    const missing = new Set(this.#host.folders.missingFolders());
    const reserved = new Set<string>();
    for (const source of sources) {
      if (this.#host.folders.grantedAs(source) !== null) continue;
      if (missing.has(source.name)) {
        missing.delete(source.name);
        this.#host.folders.grant(source, source.name);
        continue;
      }
      const name = this.#host.folders.nameFor(source, reserved);
      reserved.add(name);
      this.#host.folders.propose(source, name);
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
   * it is granted under, `FolderGrants.folderName`); or names the same path, with the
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
    const folder = source === null ? null : this.#host.folders.folderName(source);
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
      if (equal && (this.#host.folders.get(named)?.name ?? named) === source.name) return block;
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
      if (source !== null) this.#host.folders.granting(source);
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
   * What the file `path` of `source` offers for import, as the editor
   * starts on it: `""` scans the whole folder (`scan`); a `package.yaml`
   * offers that package alone, read with the manifests it lists and no
   * listing of the folder; any other path is read alone, as the one
   * candidate (none where the folder holds no such file).
   */
  async choiceAt(source: FolderSource, path: string): Promise<ImportChoice> {
    if (path === "") return this.scan([source], []);
    const problems: string[] = [];
    if (baseName(path) === PACKAGE_FILE) {
      const found = await this.#package(source, path, problems);
      return { packages: found === null ? [] : [found], loose: [], problems };
    }
    const bytes = await source.read(path);
    const loose = bytes === null ? [] : [await this.#candidate(source, path, bytes)];
    return { packages: [], loose, problems };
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
      if (served !== undefined) this.#host.folders.granting(served.folder);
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
    const files = new ManifestFiles(this.#host.store.view);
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
      while (this.#host.store.editing.length > 0) this.#host.store.done();
      const id = mintBlockId();
      const command = addCommand(
        this.#host.store.view,
        id,
        importedManifest(read.manifest),
        placing.visible,
        placing.metrics,
        this.#options.pane,
        hidden,
      );
      const refusal = this.#host.store.dispatch(command);
      if (refusal !== null) {
        left.refused.push({ label, problem: refusal });
        continue;
      }
      const file: ManifestFile = {
        ...read.file,
        ...(source === null ? {} : { folder: this.#host.folders.folderName(source), path }),
        sha256: digest,
      };
      added.set(id, file);
      files.add(id, file);
    }
    if (added.size > 0) {
      const configured = this.#host.store.configure({ manifests: Object.fromEntries(added) });
      if (configured !== null) throw new Error(`a manifest file is refused: ${configured.message}`);
    }
    const blocks = [...added.keys()];
    const { view } = this.#host.store;
    let holders = NOTHING_SELECTED;
    if (blocks.length > 0) {
      const shown = blocks.filter((block) => view.blocks[block]?.hidden !== true);
      this.#options.select(selectionOf(shown.map((block) => ({ block }))));
    } else if (left.held.length > 0) {
      const shown = left.held.filter(({ block }) => view.blocks[block]?.hidden !== true);
      holders = existing(
        view,
        selectionOf(shown.map(({ block }) => ({ block }))),
        this.#host.store.editing.at(-1) ?? null,
      );
      if (holders.size > 0) this.#options.select(holders);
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
    const { view } = this.#host.store;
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
}
