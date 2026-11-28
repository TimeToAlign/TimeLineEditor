/**
 * Folders the user hands the editor, the one way it reads files by path. A
 * web page never learns where a file lies, so the editor reaches the files
 * beside a manifest (the tables it names, a package's other manifests) only
 * inside a folder the user granted as a whole: one chosen in the system's
 * folder dialog or dropped (a file list), a zip file (a folder packed in
 * one file), or the folder the local server was started on (its file
 * routes). Each is a `FolderSource`: a name, the files below it by POSIX
 * path relative to it, and their bytes. Files in hidden places (a segment
 * starting with `.`) and in folders named `node_modules` are not part of a
 * source.
 */

import type { FolderListing } from "@timetoalign/tilie-client";
import { ServerError } from "@timetoalign/tilie-client";
import { compareCodePoints, isRelativePath } from "@timetoalign/tilie-core";

/** A folder the user granted, read by relative path. */
export interface FolderSource {
  /** The granted folder's name (its last segment; a zip's name without `.zip`; the server root's last segment). */
  readonly name: string;
  /** Every file below the folder, POSIX paths relative to it, by code point; segments starting with "." and folders named node_modules skipped. */
  files(): Promise<readonly string[]>;
  /** The file's bytes; null where the folder holds no such file. Never throws for a missing file. */
  read(path: string): Promise<Blob | null>;
}

/** Why a list of files is no folder: none of them names a folder, or they lie in several. */
export type FolderSourceCode = "no_folder" | "several_folders";

/** A list of files the editor cannot read as one folder (`fromFileList`). */
export class FolderSourceError extends Error {
  readonly code: FolderSourceCode;

  constructor(code: FolderSourceCode, message: string) {
    super(message);
    this.name = "FolderSourceError";
    this.code = code;
  }
}

/** The folder of the file `path`: `""` for a file at the top. */
export function folderOf(path: string): string {
  const at = path.lastIndexOf("/");
  return at < 0 ? "" : path.slice(0, at);
}

/** The last segment of `path`: the file's name. */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/**
 * Whether `path`, relative to a folder, is a file of it: no segment empty,
 * `.` or `..`, none starting with `.`, and no folder on the way named
 * `node_modules`.
 */
function isListed(path: string): boolean {
  const segments = path.split("/");
  return segments.every(
    (segment, index) =>
      segment !== "" &&
      !segment.startsWith(".") &&
      !segment.includes("\\") &&
      (index === segments.length - 1 || segment !== "node_modules"),
  );
}

/** `paths` by code point. */
function sorted(paths: Iterable<string>): string[] {
  return [...paths].sort(compareCodePoints);
}

/** The segment `part` of a URL's path, percent-decoded; `null` where it cannot be, or holds a `/` or a backslash once decoded. */
function decoded(part: string): string | null {
  let text: string;
  try {
    text = decodeURIComponent(part);
  } catch {
    return null;
  }
  return /[/\\]/u.test(text) ? null : text;
}

/**
 * The path in a folder of the location `url`, relative to the file `from`
 * of that folder (as a manifest states its resources and a package its
 * entries), the editor's one resolver of a location: its query and
 * fragment dropped, each segment percent-decoded (`%20` a space, `%C3%BC`
 * `ü`), `.` and empty segments dropped, `..` leading up. `null` for an
 * absolute URL or path (a scheme, a leading `/`, a backslash: core's
 * `isRelativePath`), for one leading above the folder, and for a segment
 * that does not decode or decodes to a `/` or a backslash (`%2F`, `%5C`:
 * a segment never names two). A location ending in `/` names a folder; its
 * path is the folder's, `""` for the top.
 */
export function resolveIn(from: string, url: string): string | null {
  const [location = ""] = url.split(/[?#]/u, 1);
  if (!isRelativePath(location)) return null;
  const segments: string[] = [...folderOf(from).split("/")].filter((part) => part !== "");
  for (const part of location.split("/")) {
    const segment = decoded(part);
    if (segment === null) return null;
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (segments.pop() === undefined) return null;
      continue;
    }
    segments.push(segment);
  }
  return segments.join("/");
}

/** Whether the file named `name` belongs to a folder table: a Parquet file whose name starts with neither `.` nor `_`. */
export function isTablePart(name: string): boolean {
  return name.endsWith(".parquet") && !name.startsWith(".") && !name.startsWith("_");
}

/** A source over files held in memory by path (a file list, a dropped folder). */
function heldSource(name: string, files: ReadonlyMap<string, Blob>): FolderSource {
  const listed = new Map([...files].filter(([path]) => isListed(path)));
  const paths = sorted(listed.keys());
  return {
    name,
    files: async () => paths,
    read: async (path) => listed.get(path) ?? null,
  };
}

/**
 * The folder a file input with `webkitdirectory` gave: each file's
 * `webkitRelativePath`, whose first segment is the folder's name, stripped.
 * A list in which a file has no relative path, or whose files lie in
 * several first segments, is refused (`FolderSourceError`); so is an empty
 * one, which names no folder.
 */
export function fromFileList(files: Iterable<File>): FolderSource {
  const held = new Map<string, Blob>();
  let name: string | null = null;
  for (const file of files) {
    const relative = file.webkitRelativePath;
    const at = relative.indexOf("/");
    if (at <= 0) {
      throw new FolderSourceError("no_folder", `${file.name} lies in no folder that was chosen`);
    }
    const first = relative.slice(0, at);
    if (name !== null && first !== name) {
      throw new FolderSourceError(
        "several_folders",
        `the files lie in several folders, ${name} and ${first}`,
      );
    }
    name = first;
    held.set(relative.slice(at + 1), file);
  }
  if (name === null) throw new FolderSourceError("no_folder", "no file of a folder was given");
  return heldSource(name, held);
}

/** The entries `reader` gives, read until it answers none. */
async function allEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  const entries: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (batch.length === 0) return entries;
    entries.push(...batch);
  }
}

function isDirectory(entry: FileSystemEntry): entry is FileSystemDirectoryEntry {
  return entry.isDirectory;
}

function isFile(entry: FileSystemEntry): entry is FileSystemFileEntry {
  return entry.isFile;
}

/** The file of `entry`. */
function fileOf(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

/** Every file below the dropped folder `entry`, by its path relative to it, into `held`. */
async function readFolder(
  entry: FileSystemDirectoryEntry,
  prefix: string,
  held: Map<string, Blob>,
): Promise<void> {
  for (const child of await allEntries(entry.createReader())) {
    const path = `${prefix}${child.name}`;
    if (!isListed(path)) continue;
    if (isDirectory(child)) await readFolder(child, `${path}/`, held);
    else if (isFile(child)) held.set(path, await fileOf(child));
  }
}

/** Whether the file named `name` is a zip file: its extension is `.zip`, any case. */
function isZip(name: string): boolean {
  return name.toLowerCase().endsWith(".zip");
}

/**
 * What was dropped (`DataTransfer.items`): each dropped folder one source,
 * read through `webkitGetAsEntry` (recursively, `readEntries` until it
 * answers none); each dropped file a `File`, a `.zip` among them a zip
 * source (`fromZip`). The entries are taken at once, before anything is
 * read, since the list is emptied once the drop's handler returns.
 */
export async function fromDroppedEntries(
  items: DataTransferItemList,
): Promise<{ sources: FolderSource[]; files: File[] }> {
  const dropped: { entry: FileSystemEntry | null; file: File | null }[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item === undefined || item.kind !== "file") continue;
    dropped.push({ entry: item.webkitGetAsEntry(), file: item.getAsFile() });
  }
  const sources: FolderSource[] = [];
  const files: File[] = [];
  for (const { entry, file } of dropped) {
    if (entry !== null && isDirectory(entry)) {
      const held = new Map<string, Blob>();
      await readFolder(entry, "", held);
      sources.push(heldSource(entry.name, held));
      continue;
    }
    const taken = file ?? (entry !== null && isFile(entry) ? await fileOf(entry) : null);
    if (taken === null) continue;
    if (isZip(taken.name)) sources.push(await fromZip(taken));
    else files.push(taken);
  }
  return { sources, files };
}

/** The folder macOS adds at the top of a zip it makes, holding its own metadata, never part of the folder packed. */
const MACOS_METADATA = "__MACOSX";

/**
 * The folder packed in the zip file `file`, named as the file without
 * `.zip`. A top-level `__MACOSX/` (macOS's metadata) is no part of it.
 * Where every other entry lies in one folder (as a GitHub release's
 * archive does), that folder is the root. The archive is read once; an
 * entry is decompressed only when read. Entries that would lie outside
 * the folder (`..`, an absolute path), hold a backslash or lie in a hidden
 * place are left out.
 */
export async function fromZip(file: File): Promise<FolderSource> {
  const { unzipSync } = await import("fflate");
  const archive = new Uint8Array(await file.arrayBuffer());
  const entries: string[] = [];
  unzipSync(archive, {
    filter: (info) => {
      if (!info.name.endsWith("/") && info.name.split("/", 1)[0] !== MACOS_METADATA)
        entries.push(info.name);
      return false;
    },
  });
  const firsts = new Set(entries.map((entry) => entry.split("/", 1)[0]));
  const [only] = firsts;
  const root =
    firsts.size === 1 && only !== undefined && entries.every((entry) => entry.includes("/"))
      ? `${only}/`
      : "";
  const byPath = new Map<string, string>();
  for (const entry of entries) {
    const path = entry.slice(root.length);
    if (isListed(path)) byPath.set(path, entry);
  }
  const paths = sorted(byPath.keys());
  return {
    name: isZip(file.name) ? file.name.slice(0, -".zip".length) : file.name,
    files: async () => paths,
    read: async (path) => {
      const entry = byPath.get(path);
      if (entry === undefined) return null;
      const unpacked = unzipSync(archive, { filter: (info) => info.name === entry })[entry];
      return unpacked === undefined ? null : new Blob([unpacked]);
    },
  };
}

/** What a source over the server's files needs of it: its file routes (the client's calls). */
export interface ServerFiles {
  listFolder(path: string): Promise<FolderListing>;
  readFile(path: string): Promise<Blob>;
}

/** HTTP 404: the server holds no such file. */
const NOT_FOUND = 404;

/**
 * The folder the local server serves (its root), named `name`, over its
 * file routes: `files` lists every folder from the root down (the server
 * lists the files of the kinds the editor opens and leaves hidden places
 * out) once, at its first call, and gives that listing from then on (a
 * source is one grant; a listing that failed is asked again), `read` reads
 * a file, `null` where the server answers 404. Any other failure rejects.
 */
export function fromServer(server: ServerFiles, name: string): FolderSource {
  const walk = async (folder: string, found: string[]): Promise<void> => {
    const { entries } = await server.listFolder(folder);
    for (const entry of entries) {
      const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
      if (!isListed(path)) continue;
      if (entry.kind === "folder") await walk(path, found);
      else found.push(path);
    }
  };
  let listing: Promise<readonly string[]> | null = null;
  const list = async (): Promise<readonly string[]> => {
    const found: string[] = [];
    await walk("", found);
    return sorted(found);
  };
  return {
    name,
    files: () => {
      listing ??= list().catch((error: unknown) => {
        listing = null;
        throw error;
      });
      return listing;
    },
    read: async (path) => {
      if (!isListed(path)) return null;
      try {
        return await server.readFile(path);
      } catch (error) {
        if (error instanceof ServerError && error.status === NOT_FOUND) return null;
        throw error;
      }
    },
  };
}

/** The lower-case hexadecimal SHA-256 digest of `bytes` (Web Crypto). */
export async function sha256Of(bytes: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await bytes.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
