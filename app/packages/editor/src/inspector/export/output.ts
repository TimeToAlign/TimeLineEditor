/**
 * The file a graphic export writes, and what it copies: SVG, a PNG image
 * rasterised from the SVG, or TikZ, standalone with its fonts in a ZIP, with
 * a font directory, or as the picture alone.
 */

import { assertNever } from "@timetoalign/tilie-core";
import { page, writeSvg, writeTikz } from "@timetoalign/tilie-writers";
import { zipSync } from "fflate";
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

/** The SVG text, the fonts embedded when `embed` is set. */
async function svgText(scope: ExportScope, embed: boolean, fonts: FontSource): Promise<string> {
  const options = embed ? { ...cutOf(scope), fonts: await fonts.embedded() } : cutOf(scope);
  return writeSvg(scope.placed, options);
}

/** The TikZ text, or the writer's refusal of the font directory. */
function tikzText(scope: ExportScope, choices: ExportChoices): string | Refused {
  const options = choices.standalone
    ? { fontDirectory: zipped(choices) ? "." : choices.fontDirectory }
    : { standalone: false };
  try {
    return writeTikz(scope.placed, { ...options, ...cutOf(scope) });
  } catch (error) {
    if (error instanceof RangeError || !(error instanceof Error)) throw error;
    return { refused: error.message };
  }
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
  return raster(await svgText(scope, true, fonts), size.width, size.height, choices.background);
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
    case "svg":
      return {
        name,
        blob: new Blob([await svgText(scope, choices.embedFonts, fonts)], { type: SVG_TYPE }),
      };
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
      // A fresh copy, so the blob holds a plain ArrayBuffer whatever fflate returns.
      return { name, blob: new Blob([new Uint8Array(zipSync(entries))], { type: ZIP_TYPE }) };
    }
    default:
      return assertNever(choices.format);
  }
}

/** What a copy did: the words for what was copied, or why nothing was. */
export type Copied = { readonly copied: string } | { readonly failed: string } | Refused;

/** Put `text` on the clipboard; `null` once done, else why not. */
export async function copyText(text: string): Promise<string | null> {
  const clipboard = globalThis.navigator?.clipboard;
  if (clipboard === undefined) return "This browser offers no clipboard here.";
  try {
    await clipboard.writeText(text);
    return null;
  } catch (error) {
    return `The browser refused to copy: ${error instanceof Error ? error.message : String(error)}.`;
  }
}

/** Put the PNG image `blob` on the clipboard; `null` once done, else why not. */
export async function copyImage(blob: Blob): Promise<string | null> {
  const clipboard = globalThis.navigator?.clipboard;
  if (clipboard === undefined) return "This browser offers no clipboard here.";
  if (typeof ClipboardItem === "undefined") return "This browser cannot copy an image.";
  try {
    await clipboard.write([new ClipboardItem({ [PNG_TYPE]: blob })]);
    return null;
  } catch (error) {
    return `The browser refused to copy: ${error instanceof Error ? error.message : String(error)}.`;
  }
}

/**
 * Copy what exporting `scope` as `choices` say writes: the SVG or TikZ text
 * (a ZIP's `.tex`), or the PNG image.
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
      problem = await copyText(await svgText(scope, choices.embedFonts, fonts));
      break;
    case "png":
      problem = await copyImage(await pngBlob(scope, choices, fonts, raster));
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
