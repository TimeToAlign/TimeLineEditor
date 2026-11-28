/**
 * The file a graphic export writes, and what it copies: SVG, a PNG image
 * rasterised from the SVG, or TikZ, standalone with its fonts in a ZIP, with
 * a font directory, or as the picture alone.
 */

import { assertNever } from "@timetoalign/tilie-core";
import type { EmbeddedFonts } from "@timetoalign/tilie-writers";
import { fontDirectoryRefusal, page, writeSvg, writeTikz } from "@timetoalign/tilie-writers";
import type { FontSource } from "./fonts.ts";
import { type Background, rasterize } from "./raster.ts";
import { type ExportScope, fileStem } from "./scope.ts";
import { pngSize } from "./size.ts";

/** The formats an export writes. */
export type ExportFormat = "svg" | "png" | "tikz";

/** What the viewer chose; `ExportSettings` holds them. */
export interface ExportChoices {
  readonly format: ExportFormat;
  /** The file's stem as typed; `null` or empty for the one derived from the selection. */
  readonly stem: string | null;
  /** The PNG image's scale. */
  readonly scale: number;
  readonly background: Background;
  /** Embed the fonts in the SVG. */
  readonly embedFonts: boolean;
  /** A whole LuaLaTeX document, else the `tikzpicture` alone. */
  readonly standalone: boolean;
  /** Put the document in a ZIP beside the font files. */
  readonly includeFonts: boolean;
  /** Where a standalone document without the font files finds them. */
  readonly fontDirectory: string;
}

/** A written file. */
export interface Exported {
  readonly name: string;
  readonly blob: Blob;
}

/** A font directory the TikZ writer refused, with its words. */
export interface Refused {
  readonly refused: string;
}

/** Draw an SVG as a PNG image; `rasterize` in the browser. */
export type Rasterize = typeof rasterize;

const SVG_TYPE = "image/svg+xml";
const PNG_TYPE = "image/png";
const TEXT_TYPE = "text/plain";
const TEX_TYPE = "text/x-tex";
const ZIP_TYPE = "application/zip";

/** The stem of the file: the one typed, else the one the selection gives. */
export function stemOf(scope: ExportScope, choices: Pick<ExportChoices, "stem">): string {
  const typed = choices.stem?.trim() ?? "";
  return typed === "" ? scope.stem : fileStem(typed);
}

/** Whether `choices` write a ZIP: a standalone TikZ document with its font files. */
function zipped(choices: ExportChoices): boolean {
  return choices.format === "tikz" && choices.standalone && choices.includeFonts;
}

/** The extension of the file `choices` write, with its point. */
export function extensionOf(choices: ExportChoices): string {
  if (choices.format === "tikz") return zipped(choices) ? ".zip" : ".tex";
  return `.${choices.format}`;
}

/** The page `scope` is written on: its width and height in canvas units. */
export function pageOf(scope: ExportScope): { readonly width: number; readonly height: number } {
  const sheet = page(scope.placed, scope.cut ?? undefined);
  return { width: sheet.width, height: sheet.height };
}

const cutOf = (scope: ExportScope) => (scope.cut === null ? {} : { cut: scope.cut });

/** The SVG text, with `fonts` embedded where given. */
function svgText(scope: ExportScope, fonts?: EmbeddedFonts): string {
  return writeSvg(scope.placed, fonts === undefined ? cutOf(scope) : { ...cutOf(scope), fonts });
}

/** The SVG text with the fonts of `fonts` embedded. */
async function embeddedSvg(scope: ExportScope, fonts: FontSource): Promise<string> {
  return svgText(scope, await fonts.embedded());
}

/**
 * The TikZ text, or the writer's refusal of the font directory, asked of
 * it before writing (`fontDirectoryRefusal`): only a standalone document
 * without the font files writes the directory typed. Every other failure
 * of the writer is thrown.
 */
function tikzText(scope: ExportScope, choices: ExportChoices): string | Refused {
  if (!choices.standalone) return writeTikz(scope.placed, { standalone: false, ...cutOf(scope) });
  const fontDirectory = zipped(choices) ? "." : choices.fontDirectory;
  const refused = fontDirectoryRefusal(fontDirectory);
  if (refused !== null) return { refused };
  return writeTikz(scope.placed, { fontDirectory, ...cutOf(scope) });
}

/** The PNG image of `scope` at the chosen scale and background, fonts always embedded. */
async function pngBlob(
  scope: ExportScope,
  choices: ExportChoices,
  fonts: FontSource,
  raster: Rasterize,
): Promise<Blob> {
  const { width, height } = pageOf(scope);
  const size = pngSize(width, height, choices.scale);
  const svg = await embeddedSvg(scope, fonts);
  return raster(svg, size.width, size.height, choices.background, size.dpi);
}

/** `entries` as a ZIP; the codec is loaded the first time a ZIP is made. */
async function zipOf(entries: { [file: string]: Uint8Array }): Promise<Blob> {
  const { zipSync } = await import("fflate");
  // A fresh copy, so the blob holds a plain ArrayBuffer whatever fflate returns.
  return new Blob([new Uint8Array(zipSync(entries))], { type: ZIP_TYPE });
}

/**
 * The file exporting `scope` as `choices` say writes, or the TikZ writer's
 * refusal of the font directory.
 *
 * @throws {RasterError} (a rejection) where the browser cannot draw the PNG image.
 */
export async function exportFile(
  scope: ExportScope,
  choices: ExportChoices,
  fonts: FontSource,
  raster: Rasterize = rasterize,
): Promise<Exported | Refused> {
  const name = `${stemOf(scope, choices)}${extensionOf(choices)}`;
  switch (choices.format) {
    case "svg": {
      const text = choices.embedFonts ? await embeddedSvg(scope, fonts) : svgText(scope);
      return { name, blob: new Blob([text], { type: SVG_TYPE }) };
    }
    case "png":
      return { name, blob: await pngBlob(scope, choices, fonts, raster) };
    case "tikz": {
      const text = tikzText(scope, choices);
      if (typeof text !== "string") return text;
      if (!zipped(choices)) return { name, blob: new Blob([text], { type: TEX_TYPE }) };
      const entries: { [file: string]: Uint8Array } = {
        [`${stemOf(scope, choices)}.tex`]: new TextEncoder().encode(text),
      };
      for (const file of await fonts.files()) entries[file.name] = file.bytes;
      return { name, blob: await zipOf(entries) };
    }
    default:
      return assertNever(choices.format);
  }
}

/** What a copy did: the words for what was copied, or why nothing was. */
export type Copied = { readonly copied: string } | { readonly failed: string } | Refused;

/** What every failed copy ends with: where else the export goes. */
const EXPORT_INSTEAD = "Export saves it as a file instead.";

const NO_CLIPBOARD = `This browser offers no clipboard here. ${EXPORT_INSTEAD}`;

/** The browser's words for `error` (a `DOMException` is not an `Error` everywhere), without a closing point. */
function wordsOf(error: unknown): string {
  const isException = typeof DOMException !== "undefined" && error instanceof DOMException;
  const words = error instanceof Error || isException ? error.message : String(error);
  return words.replace(/\.$/, "");
}

const refusedCopy = (error: unknown) =>
  `The browser refused to copy: ${wordsOf(error)}. ${EXPORT_INSTEAD}`;

/** Put `text` on the clipboard, written before anything is awaited; `null` once done, else why not. */
async function copyText(text: string): Promise<string | null> {
  const clipboard = globalThis.navigator?.clipboard;
  if (clipboard === undefined) return NO_CLIPBOARD;
  try {
    await clipboard.writeText(text);
    return null;
  } catch (error) {
    return refusedCopy(error);
  }
}

/**
 * Put on the clipboard, as `type`, the blob `make` makes. The clipboard is
 * written at once, before anything is awaited, with a `ClipboardItem`
 * holding the promise of the blob, so that the browser still counts the
 * press that asked for the copy (Safari refuses a write once that press
 * has expired, and making the blob takes longer). `null` once done, else
 * why not; `cannot` where the browser has no `ClipboardItem`.
 *
 * @throws the rejection of `make`'s promise, where making the blob failed.
 */
async function copyLater(
  type: string,
  make: () => Promise<Blob>,
  cannot: string,
): Promise<string | null> {
  const clipboard = globalThis.navigator?.clipboard;
  if (clipboard === undefined) return NO_CLIPBOARD;
  if (typeof ClipboardItem === "undefined") return `${cannot} ${EXPORT_INSTEAD}`;
  const content = make();
  // Read below; without a handler a failure would also be reported as unhandled.
  content.catch(() => {});
  try {
    await clipboard.write([new ClipboardItem({ [type]: content })]);
    return null;
  } catch (error) {
    await content;
    return refusedCopy(error);
  }
}

/**
 * Copy what exporting `scope` as `choices` say writes: the SVG or TikZ text
 * (a ZIP's `.tex`), or the PNG image. The clipboard is written before
 * anything is awaited (`copyText`, `copyLater`), so a press calling this
 * at once still counts as the press asking for the copy.
 *
 * @throws {RasterError} (a rejection) where the browser cannot draw the PNG image.
 */
export async function copyExport(
  scope: ExportScope,
  choices: ExportChoices,
  fonts: FontSource,
  raster: Rasterize = rasterize,
): Promise<Copied> {
  let problem: string | null;
  switch (choices.format) {
    case "svg":
      problem = choices.embedFonts
        ? await copyLater(
            TEXT_TYPE,
            async () => new Blob([await embeddedSvg(scope, fonts)], { type: TEXT_TYPE }),
            "This browser cannot copy the SVG with its fonts.",
          )
        : await copyText(svgText(scope));
      break;
    case "png":
      problem = await copyLater(
        PNG_TYPE,
        () => pngBlob(scope, choices, fonts, raster),
        "This browser cannot copy an image.",
      );
      break;
    case "tikz": {
      const text = tikzText(scope, choices);
      if (typeof text !== "string") return text;
      problem = await copyText(text);
      break;
    }
    default:
      return assertNever(choices.format);
  }
  if (problem !== null) return { failed: problem };
  return { copied: COPIED[choices.format] };
}

/** The words for what a copy put on the clipboard. */
const COPIED: { readonly [format in ExportFormat]: string } = {
  svg: "Copied the SVG.",
  png: "Copied the PNG image.",
  tikz: "Copied the TikZ.",
};
