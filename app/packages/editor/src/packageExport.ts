/**
 * The request exporting blocks as one package through the server
 * (`decisions/0041-exporting-packages.md`): a header naming each manifest's
 * file at the package's root, the part holding its text and where it came
 * from, and per folder the files the editor read from it for those
 * manifests; the server composes the package and answers it as a zip.
 *
 * Each manifest lies at the package's root under the name it wants
 * (`wantedFileName`: its own file's, so an unchanged package keeps its
 * names), equal names numbered (`packageFileNames`). It is sent as the
 * editor's canonical YAML of it (as Export
 * manifest… writes it in YAML), except one whose content equals its file's
 * (the bytes read again from its folder, their digest the one recorded at
 * import), which is sent as those bytes, so an unchanged package is
 * exported byte for byte. Per folder the files sent are, by code point of
 * their paths: the `package.yaml` of the package a manifest belongs to (the
 * nearest folder above the manifest whose `package.yaml` lists it, as the
 * format finds it) with every file of every table it lists, and every file
 * of every table a manifest's resources name; a folder table is every
 * Parquet file directly in its folder whose name starts with neither `.`
 * nor `_`. A MatchClaim table holding beliefs not saved yet is sent as the
 * file the block holds, in the place of the folder's.
 */

import type { PackageHeader } from "@timetoalign/tilie-client";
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

/** Whether `manifest` names a table in its resources. */
function namesTable(manifest: Manifest): boolean {
  return (manifest.resources ?? []).some((resource) => isTableResource(resource));
}

/** The suffix every exported manifest's file name ends in. */
const SUFFIX = ".tts.yaml";

/** The extensions a manifest's file name ends in, longest first, dropped before `SUFFIX` is added. */
const MANIFEST_EXTENSIONS = /(\.tts)?\.(yaml|yml|json)$/iu;

/**
 * The file name a manifest wants in a package: its own file's name where
 * it was read from a file of a folder (`file.path`), its extension written
 * `.tts.yaml` (`bach.tts.yaml` stays, `pieces/x.yaml` gives `x.tts.yaml`),
 * so a package exported unchanged keeps its names; else the name Export
 * manifest… gives it in YAML (`manifestFileName`).
 */
export function wantedFileName(manifest: Manifest, file: ManifestFile): string {
  if (file.path === undefined) return manifestFileName(manifest, "yaml");
  return `${baseName(file.path).replace(MANIFEST_EXTENSIONS, "")}${SUFFIX}`;
}

/**
 * The file names of manifests wanting `wanted` in one package, in their
 * order: each the name it wants, one already given numbered `_2`, `_3`…
 * before `.tts.yaml`, the first number not given yet.
 */
export function packageFileNames(wanted: readonly string[]): string[] {
  const given = new Set<string>();
  return wanted.map((name) => {
    const stem = name.slice(0, -SUFFIX.length);
    let file = name;
    for (let count = 2; given.has(file); count += 1) file = `${stem}_${count}${SUFFIX}`;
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
 * The text a block's manifest is sent as: the bytes of its file where its
 * content equals the file's (read again from its folder, their digest the
 * one recorded at import, the file canonical YAML), else the editor's
 * canonical YAML of it in its file's form.
 */
async function manifestText(block: ExportedBlock): Promise<Blob> {
  const { manifest, file, source } = block;
  const form = { minimal: file.minimal, styling: file.styling, serialization: "yaml" as const };
  const text = saveManifest(manifest, form);
  if (source === null || file.path === undefined || file.sha256 === undefined) {
    return new Blob([text]);
  }
  const bytes = await source.read(file.path);
  if (bytes === null || (await sha256Of(bytes)) !== file.sha256) return new Blob([text]);
  const read = readManifestFile(await bytes.text());
  if (isLoadError(read) || read.file.serialization !== "yaml") return new Blob([text]);
  return saveManifest(read.manifest, form) === text ? bytes : new Blob([text]);
}

/** The refusal for the manifests called `labels`, which name tables though no open folder holds them. */
function sourcelessRefusal(labels: readonly string[]): ExportRefusal {
  const [only] = labels;
  return {
    refused:
      labels.length === 1
        ? `The package was not exported: no open folder holds the manifest ${only}, ` +
          "so the tables it names cannot be sent."
        : `The package was not exported: no open folder holds the manifests ${labels.join(", ")}, ` +
          "so the tables they name cannot be sent.",
  };
}

/**
 * The request exporting `blocks`, in their order, as one package called
 * `name` (`null`: the server keeps a source package's name and gives a
 * composed one none): the manifests' file names by `packageFileNames` of
 * the names they want (`wantedFileName`), the
 * texts by `manifestText`, then each folder's files (by the order the
 * blocks first name the folder) as the module's comment says. Refused
 * where a block of no folder names a table, since none of its tables can
 * be sent, and where two blocks hold different unsaved beliefs in one
 * MatchClaim table.
 */
export async function exportRequest(
  blocks: readonly ExportedBlock[],
  name: string | null,
): Promise<ExportRequest | ExportRefusal> {
  const sourceless = blocks.filter(
    (block) =>
      (block.source === null || block.file.path === undefined) && namesTable(block.manifest),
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
    const found = await packageOf(source, path);
    if (found !== null) {
      reading.paths.add(found.path);
      for (const url of found.tables) {
        for (const each of tablePaths(listed, found.path, url)) reading.paths.add(each);
      }
    }
    for (const resource of block.manifest.resources ?? []) {
      if (!isTableResource(resource)) continue;
      for (const each of tablePaths(listed, path, resource.url)) reading.paths.add(each);
    }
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
  const listing: PackageHeader["sources"][number][] = [];
  for (const source of sources) {
    const reading = read.get(source);
    const entries: [string, number][] = [];
    const kept = [...(reading?.paths ?? [])].filter((path) => !reading?.replaced.has(path));
    const paths = new Set([...kept, ...(reading?.held.keys() ?? [])]);
    for (const path of [...paths].sort(compareCodePoints)) {
      const bytes = reading?.held.get(path) ?? (await source.read(path));
      if (bytes !== null) entries.push([path, part(bytes)]);
    }
    listing.push({ files: Object.fromEntries(entries) });
  }
  return { header: { name, manifests, sources: listing }, parts };
}
