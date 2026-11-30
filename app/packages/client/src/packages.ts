/**
 * A package's export as `tilie-server` takes and answers it
 * (`decisions/0041-exporting-packages.md`): the request's bytes and the
 * check of the answer, a zip.
 */

import { lengthPrefix } from "./matchClaims.ts";

/** One manifest of an export. */
export interface ExportedManifest {
  /** Its file name at the package's root: `<name>.tts.yaml`, `.tts.yml` or `.tts.json`. */
  readonly file: string;
  /** The body part holding the editor's text of it. */
  readonly text: number;
  /** The index of the source it came from in `sources`, or `null`. */
  readonly source: number | null;
  /** Its path in that source, or `null` for a manifest of no source. */
  readonly path: string | null;
}

/**
 * One source of an export: the files the editor read from it, each by its
 * path in the source, and the paths it looked for there and did not find.
 */
export interface ExportSource {
  /** Each file's body part, by the file's path in the source. */
  readonly files: Readonly<Record<string, number>>;
  /** The paths of files and table folders (ending in `/`) the server needed that the source does not hold; absent where none. */
  readonly absent?: readonly string[];
}

/**
 * The header of an export: the package's name, the manifests and their
 * sources. Each part index counts the body's parts, part 0 being the
 * header, so `parts[k]` of `exportPackage` is part `k + 1`.
 */
export interface PackageHeader {
  readonly name: string | null;
  readonly manifests: readonly ExportedManifest[];
  readonly sources: readonly ExportSource[];
}

/** The media type of the answer. */
export const ZIP_MEDIA_TYPE = "application/zip";

/** The message of an answer that is not a zip. */
export const MALFORMED_PACKAGE = "the package answer is not a zip";

/**
 * The request's body: the header's compact JSON, then each part, every part
 * behind its length in bytes (little-endian 32-bit), the header's as UTF-8.
 * The parts are not read.
 */
export function packageRequest(header: PackageHeader, parts: readonly Blob[]): Blob {
  const text = new TextEncoder().encode(JSON.stringify(header));
  return new Blob([
    lengthPrefix(text.length),
    text,
    ...parts.flatMap((part) => [lengthPrefix(part.size), part]),
  ]);
}

/** Whether `bytes` start as a zip does: a local file header, or the end of an empty zip. */
export function isZip(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  );
}
