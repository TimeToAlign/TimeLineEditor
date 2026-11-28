/** What a graphic export writes and copies; the expected values are derived in `README.md` ("Graphic export"). */

import { resolveSelection, selectionOf } from "@timetoalign/tilie-arranger";
import { writeSvg, writeTikz } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { base64Of, bundledFonts, type FontSource } from "../src/inspector/export/fonts.ts";
import {
  copyExport,
  type ExportChoices,
  exportFile,
  pageOf,
  type Rasterize,
} from "../src/inspector/export/output.ts";
import { type ExportScope, exportScope } from "../src/inspector/export/scope.ts";
import { pngSize } from "../src/inspector/export/size.ts";
import { blockId, storeOf } from "./support.ts";

const A = blockId(0);
const FONTS_EMBEDDED = { text: "VA==", music: "TQ==" };
const FILE_NAMES = [
  "DejaVuSans.ttf",
  "NotoMusic-Regular.ttf",
  "DejaVuSans-LICENSE",
  "NotoMusic-LICENSE",
] as const;
const encode = (text: string) => new TextEncoder().encode(text);

const FONTS: FontSource = {
  embedded: async () => FONTS_EMBEDDED,
  files: async () => FILE_NAMES.map((name) => ({ name, bytes: encode(name) })),
};

const CHOICES: ExportChoices = {
  format: "svg",
  stem: null,
  scale: 2,
  background: "transparent",
  embedFonts: false,
  standalone: true,
  includeFonts: true,
  fontDirectory: ".",
};

/** `bare` alone with its card selected. */
function cardScope(): ExportScope {
  const store = storeOf("bare");
  const subjects = resolveSelection(
    store.view,
    selectionOf([{ block: A, id: "bare", part: ["card"] }]),
    null,
    fontMetrics,
    undefined,
  );
  const scope = exportScope(store.view, subjects, fontMetrics, undefined);
  if (scope === null || scope.cut === null) throw new Error("nothing to export");
  return scope;
}

function cutOf(scope: ExportScope) {
  if (scope.cut === null) throw new Error("no cut");
  return scope.cut;
}

/** A rasteriser recording its calls and answering a blob. */
function recordingRaster(): { calls: unknown[][]; raster: Rasterize; blob: Blob } {
  const calls: unknown[][] = [];
  const blob = new Blob(["png"], { type: "image/png" });
  return {
    calls,
    blob,
    raster: async (...args) => {
      calls.push(args);
      return blob;
    },
  };
}

async function written(scope: ExportScope, choices: Partial<ExportChoices>, raster?: Rasterize) {
  const result = await exportFile(scope, { ...CHOICES, ...choices }, FONTS, raster);
  if ("refused" in result) throw new Error(result.refused);
  return result;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the file written", () => {
  it("writes the SVG, with and without the fonts, under the stem derived or typed", async () => {
    const scope = cardScope();
    const cut = cutOf(scope);
    expect(scope.stem).toBe("Bare");
    const plain = await written(scope, {});
    expect([plain.name, plain.blob.type, await plain.blob.text()]).toEqual([
      "Bare.svg",
      "image/svg+xml",
      writeSvg(scope.placed, { cut }),
    ]);
    const embedded = await written(scope, { embedFonts: true });
    expect([embedded.name, await embedded.blob.text()]).toEqual([
      "Bare.svg",
      writeSvg(scope.placed, { cut, fonts: FONTS_EMBEDDED }),
    ]);
    expect((await written(scope, { stem: "My figure" })).name).toBe("My-figure.svg");
    expect((await written(scope, { stem: "  " })).name).toBe("Bare.svg");
  });

  it("writes a standalone TikZ document in a ZIP beside the font files", async () => {
    const scope = cardScope();
    const cut = cutOf(scope);
    const zip = await written(scope, { format: "tikz" });
    expect([zip.name, zip.blob.type]).toEqual(["Bare.zip", "application/zip"]);
    const entries = unzipSync(new Uint8Array(await zip.blob.arrayBuffer()));
    expect(Object.keys(entries)).toEqual(["Bare.tex", ...FILE_NAMES]);
    expect(new TextDecoder().decode(entries["Bare.tex"])).toBe(
      writeTikz(scope.placed, { cut, fontDirectory: "." }),
    );
    for (const name of FILE_NAMES) {
      expect([name, new TextDecoder().decode(entries[name])]).toEqual([name, name]);
    }
  });

  it("writes TikZ with a font directory, or the picture alone", async () => {
    const scope = cardScope();
    const cut = cutOf(scope);
    const document = await written(scope, {
      format: "tikz",
      includeFonts: false,
      fontDirectory: "/usr/share/fonts",
    });
    expect([document.name, await document.blob.text()]).toEqual([
      "Bare.tex",
      writeTikz(scope.placed, { cut, fontDirectory: "/usr/share/fonts" }),
    ]);
    const picture = await written(scope, { format: "tikz", standalone: false });
    expect([picture.name, await picture.blob.text()]).toEqual([
      "Bare.tex",
      writeTikz(scope.placed, { cut, standalone: false }),
    ]);
  });

  it("answers an unwritable font directory with the writer's refusal", async () => {
    const result = await exportFile(
      cardScope(),
      { ...CHOICES, format: "tikz", includeFonts: false, fontDirectory: "a%b" },
      FONTS,
    );
    expect(result).toEqual({
      refused: `the font directory "a%b" holds '%', which a TikZ document cannot carry`,
    });
  });

  it("rasterises the SVG with the fonts at the chosen size and background", async () => {
    const scope = cardScope();
    const { calls, raster, blob } = recordingRaster();
    const png = await written(scope, { format: "png", background: "white" }, raster);
    const { width, height } = pageOf(scope);
    const size = pngSize(width, height, 2);
    expect([png.name, png.blob]).toEqual(["Bare.png", blob]);
    expect(calls).toEqual([
      [
        writeSvg(scope.placed, { cut: cutOf(scope), fonts: FONTS_EMBEDDED }),
        size.width,
        size.height,
        "white",
      ],
    ]);
  });
});

describe("copying", () => {
  function stubClipboard(clipboard: object | undefined): void {
    Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  }

  it("copies the SVG and the TikZ as text, the ZIP's .tex for TikZ", async () => {
    const scope = cardScope();
    const texts: string[] = [];
    stubClipboard({ writeText: async (text: string) => texts.push(text) });
    expect(await copyExport(scope, CHOICES, FONTS)).toEqual({ copied: "Copied the SVG." });
    expect(await copyExport(scope, { ...CHOICES, format: "tikz" }, FONTS)).toEqual({
      copied: "Copied the TikZ.",
    });
    expect(texts).toEqual([
      writeSvg(scope.placed, { cut: cutOf(scope) }),
      writeTikz(scope.placed, { cut: cutOf(scope), fontDirectory: "." }),
    ]);
  });

  it("copies the PNG image as a ClipboardItem", async () => {
    const items: unknown[] = [];
    stubClipboard({ write: async (written: unknown[]) => items.push(...written) });
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(readonly items: { [type: string]: Blob }) {}
      },
    );
    const { raster, blob } = recordingRaster();
    expect(await copyExport(cardScope(), { ...CHOICES, format: "png" }, FONTS, raster)).toEqual({
      copied: "Copied the PNG image.",
    });
    expect(items).toEqual([{ items: { "image/png": blob } }]);
  });

  it("says why nothing was copied", async () => {
    const scope = cardScope();
    stubClipboard(undefined);
    expect(await copyExport(scope, CHOICES, FONTS)).toEqual({
      failed: "This browser offers no clipboard here.",
    });
    stubClipboard({
      writeText: async () => {
        throw new Error("Document is not focused");
      },
    });
    expect(await copyExport(scope, CHOICES, FONTS)).toEqual({
      failed: "The browser refused to copy: Document is not focused.",
    });
    stubClipboard({ write: async () => {} });
    vi.stubGlobal("ClipboardItem", undefined);
    const { raster } = recordingRaster();
    expect(await copyExport(scope, { ...CHOICES, format: "png" }, FONTS, raster)).toEqual({
      failed: "This browser cannot copy an image.",
    });
  });
});

describe("the fonts", () => {
  it("are written as standard padded base64", () => {
    expect(["", "M", "Ma", "Man"].map((text) => base64Of(encode(text)))).toEqual([
      "",
      "TQ==",
      "TWE=",
      "TWFu",
    ]);
    expect(base64Of(new Uint8Array(100_000).fill(255))).toBe(`${"/".repeat(133_332)}/w==`);
  });

  it("are fetched once however often they are asked for", async () => {
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(url);
      return new Response(encode("M"));
    });
    const fonts = bundledFonts();
    expect(await fonts.embedded()).toEqual({ text: "TQ==", music: "TQ==" });
    const files = await fonts.files();
    expect(await fonts.embedded()).toEqual({ text: "TQ==", music: "TQ==" });
    expect(files.map((file) => file.name)).toEqual([...FILE_NAMES]);
    expect([fetched.length, new Set(fetched).size]).toEqual([4, 4]);
  });
});
