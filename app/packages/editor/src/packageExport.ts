/**
 * The request exporting blocks as one package through the server
 * (`decisions/0041-exporting-packages.md`): a header naming each manifest's
 * file at the package's root, the part holding its text and where it came
 * from, and per folder the files the editor read from it for those
 * manifests; the server composes the package and answers it as a zip.
 *
 * Each manifest lies at the package's root under the name it wants
 * (`wantedFileName`: its own file's, so an unchanged package keeps its
 * names), equal names numbered (`packageFileNames`). One whose content
 * equals its file's (the bytes read again from its folder, their digest the
 * one recorded at import) is sent as those bytes, so an unchanged package
 * is exported byte for byte; an edited one in the form its file came in,
 * with the `@context` that file states less the prefixes nothing uses
 * (core's `saveManifest` given the file's text), so it differs from its
 * file where it was edited and where the file names an unused prefix; one of no
 * folder as Export manifest… writes it. Per folder the files sent are, by
 * code point of their paths: the `package.yaml` of the package a manifest
 * belongs to (the nearest folder above the manifest whose `package.yaml`
 * lists it, as the format finds it) with every file of every table it
 * lists, every file of every table a manifest's resources name, and every
 * other local file they name (a recording, an image, a score file), which
 * lies below the package's root and is not hidden; a folder table is every
 * Parquet file directly in its folder whose name starts with neither `.`
 * nor `_`. No hidden file (a segment starting with `.`) is sent. A MatchClaim table holding beliefs not
 * saved yet is sent as the file the block holds, in the place of the
 * folder's. The tables a registry locates (from a folder without
 * `package.yaml`) and the source files of parses are named in tables the
 * editor cannot read; the files and table folders the server names as
 * needed are sent with a further request, each the folder holds (a table
 * folder's files as above), and the others stated absent.
 */

import type { NeededFile, PackageHeader } from "@timetoalign/tilie-client";
import type { Manifest, ManifestFile } from "@timetoalign/tilie-core";
import {
  compareCodePoints,
  isLoadError,
  readManifestFile,
  saveManifest,
} from "@timetoalign/tilie-core";
import { isJsonObject, loads } from "@timetoalign/timetoshare";
import { manifestFileName } from "./files.ts";
import type { LoadedTable } from "./matchClaims.svelte.ts";
import { manifestTitle, namedTable } from "./matchClaims.svelte.ts";
import type { FolderSource } from "./sources.ts";
import { baseName, folderOf, isTablePart, resolveIn, sha256Of } from "./sources.ts";

/** One block to export: its manifest, its manifest's file, the folder holding that file, its table. */
export interface ExportedBlock {
  readonly manifest: Manifest;
  readonly file: ManifestFile;
  /** The granted folder `file.path` lies in; `null` for a manifest of no folder open now. */
  readonly source: FolderSource | null;
  /** The MatchClaim table the block holds; `null` where it holds none. */
  readonly table: LoadedTable | null;
}

/** What an export sends: the header and its parts (`parts[k]` is body part `k + 1`). */
export interface ExportRequest {
  readonly header: PackageHeader;
  readonly parts: readonly Blob[];
}

/** Why the editor sends no request: a message for the message bar. */
export interface ExportRefusal {
  readonly refused: string;
}

/** The file a package's manifest list lies in. */
const PACKAGE_FILE = "package.yaml";

/** The media type of Parquet, the format's tables' files. */
const PARQUET = "application/vnd.apache.parquet";

/** The resource types the format declares as tables. */
const TABLE_TYPES = new Set(["Registry", "Parse", "MatchClaim"]);

/**
 * Whether `resource` names a table, by the format's one rule: its type is
 * one the format declares as a table, its media type is Parquet's, or its
 * URL's path names a folder or a Parquet file. A recording, an image or a
 * score file names none.
 */
function isTableResource(resource: {
  readonly type: string;
  readonly url: string;
  readonly media_type?: string;
}): boolean {
  if (TABLE_TYPES.has(resource.type) || resource.media_type === PARQUET) return true;
  const [location = ""] = resource.url.split(/[?#]/u, 1);
  return location.endsWith("/") || location.endsWith(".parquet");
}

/** Whether `url` names a file of no package: it has a scheme or names a host (`//`). */
function isRemote(url: string): boolean {
  return /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(url) || url.startsWith("//");
}

/**
 * Whether `manifest` names a file a folder must hold: a table, or any other
 * resource whose URL is not remote.
 */
function namesFiles(manifest: Manifest): boolean {
  return (manifest.resources ?? []).some(
    (resource) => isTableResource(resource) || !isRemote(resource.url),
  );
}

/** The suffixes an exported manifest's file name ends in: YAML's, and JSON's for both JSON forms. */
const YAML_SUFFIX = ".tts.yaml";
const JSON_SUFFIX = ".tts.json";

/** The extensions a manifest's file name ends in, longest first, dropped before its suffix is added. */
const MANIFEST_EXTENSIONS = /(\.tts)?\.(yaml|yml|json)$/iu;

/**
 * The file name a manifest wants in a package: its own file's name where
 * it was read from a file of a folder (`file.path`), its extension written
 * as its serialization names it, `.tts.yaml` or `.tts.json` (`bach.tts.yaml`
 * stays, `pieces/x.yaml` gives `x.tts.yaml`, `y.json` in pretty JSON
 * `y.tts.json`), so a package exported unchanged keeps its names; else the
 * name Export manifest… gives it (`manifestFileName`).
 */
export function wantedFileName(manifest: Manifest, file: ManifestFile): string {
  if (file.path === undefined) return manifestFileName(manifest, file.serialization);
  const suffix = file.serialization === "yaml" ? YAML_SUFFIX : JSON_SUFFIX;
  return `${baseName(file.path).replace(MANIFEST_EXTENSIONS, "")}${suffix}`;
}

/** A package's manifest file name without its `.tts.yaml` or `.tts.json`. */
export function fileStem(name: string): string {
  const suffix = [YAML_SUFFIX, JSON_SUFFIX].find((each) => name.endsWith(each));
  return suffix === undefined ? name : name.slice(0, -suffix.length);
}

/**
 * The file names of manifests wanting `wanted` in one package, in their
 * order: each the name it wants, one already given numbered `_2`, `_3`…
 * before its `.tts.yaml` or `.tts.json`, the first number not given yet.
 */
export function packageFileNames(wanted: readonly string[]): string[] {
  const given = new Set<string>();
  return wanted.map((name) => {
    const stem = fileStem(name);
    const suffix = name.slice(stem.length);
    let file = name;
    for (let count = 2; given.has(file); count += 1) file = `${stem}_${count}${suffix}`;
    given.add(file);
    return file;
  });
}

/** The file names of `packageFileNames(wanted)` other than the one wanted: the numbered ones. */
export function numberedFileNames(wanted: readonly string[]): string[] {
  return packageFileNames(wanted).filter((file, at) => file !== wanted[at]);
}

/** `path` below the folder `folder` (`""` the top). */
function joined(folder: string, path: string): string {
  return folder === "" ? path : `${folder}/${path}`;
}

/** Whether `path` lies below the folder `root` (`""` the top). */
function isBelow(root: string, path: string): boolean {
  return root === "" || path.startsWith(`${root}/`);
}

/** Whether `path` is hidden: a segment of it starts with `.`, as `.git/config` does. No package holds such a file. */
function isHidden(path: string): boolean {
  return path.split("/").some((segment) => segment.startsWith("."));
}

/**
 * What the export reads of one folder: its files by code point, the paths
 * given another file's bytes, and the paths of the tables those replace,
 * which no block sends, whichever names them too.
 */
interface SourceFiles {
  readonly paths: Set<string>;
  readonly held: Map<string, Blob>;
  readonly replaced: Set<string>;
}

/**
 * The paths of the table at `url`, relative to the file `from` of a folder
 * listing `listed`: the file, or a folder table's files (`isTablePart`);
 * none for an absolute URL or one leading out of the folder.
 */
function tablePaths(listed: readonly string[], from: string, url: string): string[] {
  const path = resolveIn(from, url);
  if (path === null) return [];
  const [location = ""] = url.split(/[?#]/u, 1);
  if (!location.endsWith("/")) return [path];
  return listed.filter((file) => folderOf(file) === path && isTablePart(baseName(file)));
}

/** The URLs `value` lists under `member` (a package's `manifests` or `tables`). */
function listedUrls(value: unknown, member: "manifests" | "tables"): string[] {
  const entries = isJsonObject(value) && Array.isArray(value[member]) ? value[member] : [];
  return entries.flatMap((entry) =>
    isJsonObject(entry) && typeof entry.url === "string" ? [entry.url] : [],
  );
}

/**
 * The path of the `package.yaml` of the package the manifest at `path` of
 * `source` belongs to: the nearest folder above it whose `package.yaml`
 * lists it, read as the format reads it; with it its URLs of tables.
 * `null` for a manifest of no package.
 */
async function packageOf(
  source: FolderSource,
  path: string,
): Promise<{ readonly path: string; readonly tables: readonly string[] } | null> {
  let folder = folderOf(path);
  for (;;) {
    const at = joined(folder, PACKAGE_FILE);
    const bytes = await source.read(at);
    if (bytes !== null) {
      let value: unknown = null;
      try {
        value = loads(await bytes.text());
      } catch {
        value = null;
      }
      if (listedUrls(value, "manifests").some((url) => resolveIn(at, url) === path)) {
        return { path: at, tables: listedUrls(value, "tables") };
      }
    }
    if (folder === "") return null;
    folder = folderOf(folder);
  }
}

/**
 * The root of the package of the manifest at `path` that no `package.yaml`
 * lists, as the format finds it (TimeToShare's `package_root_of`): the
 * nearest folder holding the manifest and every file or folder its table
 * resources (of `resources`) name, so that a manifest in `manifests/`
 * naming `../tables/registry.parquet` lies in the top folder's package,
 * and one with its tables beside it in its own folder. A file names the
 * file, a folder the folder itself; a fragment is no part of the path. A
 * resource whose URL is remote, has a query, starts with `/` or leads out
 * of the folder moves the root nowhere.
 */
export function loneRoot(
  path: string,
  resources: readonly {
    readonly type: string;
    readonly url: string;
    readonly media_type?: string;
  }[],
): string {
  const segments = (folder: string) => (folder === "" ? [] : folder.split("/"));
  let common = segments(folderOf(path));
  for (const resource of resources) {
    if (!isTableResource(resource) || /^[^#]*\?[^#]/u.test(resource.url)) continue;
    const target = resolveIn(path, resource.url);
    if (target === null) continue;
    const held = segments(target);
    let kept = 0;
    while (kept < Math.min(common.length, held.length) && common[kept] === held[kept]) kept += 1;
    common = common.slice(0, kept);
  }
  return common.join("/");
}

/**
 * The files of a folder holding `held` that the needed path `path` stands
 * for: the file, or the files of a table folder (`path` ending in `/`) as
 * `tablePaths` takes them; none where the folder holds none, or the path is
 * hidden.
 */
function neededFiles(held: ReadonlySet<string>, path: string): string[] {
  if (isHidden(path)) return [];
  if (!path.endsWith("/")) return held.has(path) ? [path] : [];
  const folder = path.slice(0, -1);
  return [...held].filter((file) => folderOf(file) === folder && isTablePart(baseName(file)));
}

/**
 * The text a block's manifest is sent as, in its file's form (`file`): the
 * bytes of its file where its content equals the file's; else, where the
 * file is the one it was read from (read again from its folder, its digest
 * the one recorded at import), `saveManifest` given the file's text, with
 * the `@context` the file states; else `saveManifest` alone, the format's
 * whole context.
 */
async function manifestText(block: ExportedBlock): Promise<Blob> {
  const { manifest, file, source } = block;
  const form = { minimal: file.minimal, styling: file.styling, serialization: file.serialization };
  const bytes = source === null || file.path === undefined ? null : await source.read(file.path);
  if (bytes === null || file.sha256 === undefined || (await sha256Of(bytes)) !== file.sha256) {
    return new Blob([saveManifest(manifest, form)]);
  }
  const original = await bytes.text();
  const text = saveManifest(manifest, form, original);
  const read = readManifestFile(original);
  if (!isLoadError(read) && saveManifest(read.manifest, form, original) === text) return bytes;
  return new Blob([text]);
}

/** `words` as a list in prose: `a`, `a and b`, `a, b and c`. */
function inProse(words: readonly string[]): string {
  const last = words.at(-1) ?? "";
  return words.length < 2 ? last : `${words.slice(0, -1).join(", ")} and ${last}`;
}

/** The refusal for the manifests called `labels`, which name files though no open folder holds them. */
function sourcelessRefusal(labels: readonly string[]): ExportRefusal {
  const [only] = labels;
  return {
    refused:
      labels.length === 1
        ? `The package was not exported: no open folder holds the manifest ${only}, ` +
          "so the files it names cannot be sent."
        : `The package was not exported: no open folder holds the manifests ${labels.join(", ")}, ` +
          "so the files they name cannot be sent.",
  };
}

/**
 * The files a manifest names that cannot be sent, by why: those its folder
 * does not hold, those leading outside its package (the URLs as stated),
 * and the hidden ones.
 */
interface Lacking {
  readonly missing: string[];
  readonly outside: string[];
  readonly hidden: string[];
}

/** The sentences naming the files the manifest called `label`, of the folder `folder`, lacks. */
function lackingSentences(label: string, folder: string, lacking: Lacking): string[] {
  const { missing, outside, hidden } = lacking;
  const sentences: string[] = [];
  if (missing.length > 0) {
    sentences.push(`${label} names ${inProse(missing)}, which the folder ${folder} does not hold`);
  }
  if (outside.length > 0) {
    const leads = outside.length === 1 ? "leads" : "lead";
    sentences.push(`${label} names ${inProse(outside)}, which ${leads} outside its package`);
  }
  if (hidden.length > 0) {
    const what = hidden.length === 1 ? "a hidden file" : "hidden files";
    sentences.push(`${label} names ${inProse(hidden)}, ${what} no package holds`);
  }
  return sentences;
}

/** The refusal stating `sentences`. */
function refusalOf(sentences: readonly string[]): ExportRefusal {
  return { refused: `The package was not exported: ${sentences.join("; ")}.` };
}

/**
 * The request exporting `blocks`, in their order, as one package called
 * `name` (`null`: the server keeps a source package's name and gives a
 * composed one none): the manifests' file names by `packageFileNames` of
 * the names they want (`wantedFileName`), the
 * texts by `manifestText`, then each folder's files (by the order the
 * blocks first name the folder) as the module's comment says, with the
 * files and table folders the server named `needed` (each by the index of
 * its folder in the request, `neededFiles`), those a folder does not hold
 * stated `absent`. Refused where a block of no folder names a table or a
 * local file, since none of them can be sent; where a manifest names a
 * local file its folder does not hold (the zip would point at nothing), one
 * leading outside its package (the folder of its `package.yaml`, or
 * `loneRoot` for a manifest of no package, as the server finds the root) or
 * a hidden one; where a file the
 * folder lists cannot be read from it; and where two blocks hold different
 * unsaved beliefs in one MatchClaim table.
 */
export async function exportRequest(
  blocks: readonly ExportedBlock[],
  name: string | null,
  needed: readonly NeededFile[] = [],
): Promise<ExportRequest | ExportRefusal> {
  const sourceless = blocks.filter(
    (block) =>
      (block.source === null || block.file.path === undefined) && namesFiles(block.manifest),
  );
  if (sourceless.length > 0)
    return sourcelessRefusal(sourceless.map(({ manifest }) => manifestTitle(manifest)));
  const parts: Blob[] = [];
  const part = (blob: Blob): number => parts.push(blob);
  const files = packageFileNames(
    blocks.map(({ manifest, file }) => wantedFileName(manifest, file)),
  );
  const sources: FolderSource[] = [];
  const read = new Map<FolderSource, SourceFiles>();
  const changedBy = new Map<string, { readonly label: string; readonly file: Blob }>();
  const manifests: PackageHeader["manifests"][number][] = [];
  const listings = new Map<FolderSource, ReadonlySet<string>>();
  const lacking: string[] = [];
  for (const [at, block] of blocks.entries()) {
    const text = part(await manifestText(block));
    const file = files[at] ?? "";
    const { source } = block;
    const path = block.file.path;
    if (source === null || path === undefined) {
      manifests.push({ file, text, source: null, path: null });
      continue;
    }
    if (!sources.includes(source)) sources.push(source);
    let reading = read.get(source);
    if (reading === undefined) {
      reading = { paths: new Set(), held: new Map(), replaced: new Set() };
      read.set(source, reading);
    }
    manifests.push({ file, text, source: sources.indexOf(source), path });
    const listed = await source.files();
    const holds = new Set(listed);
    listings.set(source, holds);
    const found = await packageOf(source, path);
    if (found !== null) {
      reading.paths.add(found.path);
      for (const url of found.tables) {
        for (const each of tablePaths(listed, found.path, url)) reading.paths.add(each);
      }
    }
    const root =
      found === null ? loneRoot(path, block.manifest.resources ?? []) : folderOf(found.path);
    const named: Lacking = { missing: [], outside: [], hidden: [] };
    for (const resource of block.manifest.resources ?? []) {
      if (isTableResource(resource)) {
        for (const each of tablePaths(listed, path, resource.url)) reading.paths.add(each);
        continue;
      }
      if (isRemote(resource.url)) continue;
      const file = resolveIn(path, resource.url);
      if (file === null || !isBelow(root, file)) named.outside.push(resource.url);
      else if (isHidden(file)) named.hidden.push(file);
      else if (holds.has(file)) reading.paths.add(file);
      else named.missing.push(file);
    }
    lacking.push(...lackingSentences(manifestTitle(block.manifest), source.name, named));
    const url = namedTable(block.manifest);
    const changed = block.table?.changed === true ? block.table.files : [];
    const [held] = changed;
    if (url === null || held === undefined) continue;
    const replaced = tablePaths(listed, path, url);
    const target = resolveIn(path, url);
    if (target === null) continue;
    const place = url.split(/[?#]/u, 1)[0]?.endsWith("/")
      ? (replaced[0] ?? joined(target, `${baseName(target)}.parquet`))
      : target;
    const key = `${sources.indexOf(source)}:${place}`;
    const label = manifestTitle(block.manifest);
    const earlier = changedBy.get(key);
    if (earlier !== undefined && earlier.file !== held) {
      return {
        refused:
          `The package was not exported: ${earlier.label} and ${label} hold different beliefs ` +
          `not saved yet in the MatchClaim table ${url}. Save one of them first.`,
      };
    }
    changedBy.set(key, { label, file: held });
    for (const each of replaced) reading.replaced.add(each);
    reading.held.set(place, held);
  }
  if (lacking.length > 0) return refusalOf(lacking);
  const listing: PackageHeader["sources"][number][] = [];
  const unreadable: string[] = [];
  for (const [index, source] of sources.entries()) {
    const reading = read.get(source);
    const held = listings.get(source) ?? new Set();
    const absent: string[] = [];
    for (const file of needed) {
      if (file.source !== index) continue;
      const found = neededFiles(held, file.path);
      for (const each of found) reading?.paths.add(each);
      if (found.length === 0 && !absent.includes(file.path)) absent.push(file.path);
    }
    const entries: [string, number][] = [];
    const failed: string[] = [];
    const kept = [...(reading?.paths ?? [])].filter((path) => !reading?.replaced.has(path));
    const paths = new Set([...kept, ...(reading?.held.keys() ?? [])]);
    for (const path of [...paths].sort(compareCodePoints)) {
      if (isHidden(path)) continue;
      const bytes = reading?.held.get(path) ?? (await source.read(path));
      if (bytes !== null) entries.push([path, part(bytes)]);
      else if (held.has(path)) failed.push(path);
    }
    if (failed.length > 0) {
      unreadable.push(`${inProse(failed)} could not be read from the folder ${source.name}`);
    }
    const files = Object.fromEntries(entries);
    listing.push(absent.length > 0 ? { files, absent: absent.sort(compareCodePoints) } : { files });
  }
  if (unreadable.length > 0) return refusalOf(unreadable);
  return { header: { name, manifests, sources: listing }, parts };
}
