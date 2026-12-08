/** What a graphic export writes and copies; the expected values are derived in `README.md` ("Graphic export"). */

/// <reference types="node" />
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolveSelection } from "@timetoalign/tilie-arranger";
import { selectionOf } from "@timetoalign/tilie-core";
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
import { RasterError, withResolution } from "../src/inspector/export/raster.ts";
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
        192,
      ],
    ]);
  });
});

describe("copying", () => {
  const INSTEAD = "Export saves it as a file instead.";

  function stubClipboard(clipboard: object | undefined): void {
    Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  }

  /** A `ClipboardItem` keeping what it was made of. */
  class Item {
    constructor(readonly items: { [type: string]: Promise<Blob> }) {}
  }

  /** A clipboard recording the items written, at once, answering as a browser would once each is read. */
  function itemClipboard(refusal?: Error): Item[] {
    const items: Item[] = [];
    vi.stubGlobal("ClipboardItem", Item);
    stubClipboard({
      write: async (written: Item[]) => {
        items.push(...written);
        for (const item of written) await Promise.all(Object.values(item.items));
        if (refusal !== undefined) throw refusal;
      },
    });
    return items;
  }

  it("copies the SVG and the TikZ as text, the ZIP's .tex for TikZ, written at once", async () => {
    const scope = cardScope();
    const texts: string[] = [];
    stubClipboard({ writeText: async (text: string) => texts.push(text) });
    const svg = copyExport(scope, CHOICES, FONTS);
    expect(texts).toHaveLength(1);
    expect(await svg).toEqual({ copied: "Copied the SVG." });
    const tikz = copyExport(scope, { ...CHOICES, format: "tikz" }, FONTS);
    expect(texts).toHaveLength(2);
    expect(await tikz).toEqual({ copied: "Copied the TikZ." });
    expect(texts).toEqual([
      writeSvg(scope.placed, { cut: cutOf(scope) }),
      writeTikz(scope.placed, { cut: cutOf(scope), fontDirectory: "." }),
    ]);
  });

  it("writes the PNG image as a ClipboardItem at once, holding the promise of the image", async () => {
    const items = itemClipboard();
    const { raster, blob } = recordingRaster();
    const copied = copyExport(cardScope(), { ...CHOICES, format: "png" }, FONTS, raster);
    expect(items.map((item) => Object.keys(item.items))).toEqual([["image/png"]]);
    expect(await items[0]?.items["image/png"]).toBe(blob);
    expect(await copied).toEqual({ copied: "Copied the PNG image." });
  });

  it("writes the SVG with its fonts as a ClipboardItem of text at once", async () => {
    const scope = cardScope();
    const items = itemClipboard();
    const copied = copyExport(scope, { ...CHOICES, embedFonts: true }, FONTS);
    expect(items.map((item) => Object.keys(item.items))).toEqual([["text/plain"]]);
    const text = await items[0]?.items["text/plain"];
    expect([text?.type, await text?.text()]).toEqual([
      "text/plain",
      writeSvg(scope.placed, { cut: cutOf(scope), fonts: FONTS_EMBEDDED }),
    ]);
    expect(await copied).toEqual({ copied: "Copied the SVG." });
  });

  it("says why nothing was copied, pointing to Export", async () => {
    const scope = cardScope();
    stubClipboard(undefined);
    expect(await copyExport(scope, CHOICES, FONTS)).toEqual({
      failed: `This browser offers no clipboard here. ${INSTEAD}`,
    });
    stubClipboard({
      writeText: async () => {
        throw new Error("Document is not focused");
      },
    });
    expect(await copyExport(scope, CHOICES, FONTS)).toEqual({
      failed: `The browser refused to copy: Document is not focused. ${INSTEAD}`,
    });
    const { raster } = recordingRaster();
    itemClipboard(new DOMException("Write permission denied.", "NotAllowedError"));
    expect(await copyExport(scope, { ...CHOICES, format: "png" }, FONTS, raster)).toEqual({
      failed: `The browser refused to copy: Write permission denied. ${INSTEAD}`,
    });
    stubClipboard({ write: async () => {} });
    vi.stubGlobal("ClipboardItem", undefined);
    expect(await copyExport(scope, { ...CHOICES, format: "png" }, FONTS, raster)).toEqual({
      failed: `This browser cannot copy an image. ${INSTEAD}`,
    });
    expect(await copyExport(scope, { ...CHOICES, embedFonts: true }, FONTS)).toEqual({
      failed: `This browser cannot copy the SVG with its fonts. ${INSTEAD}`,
    });
  });

  it("throws what made the image fail, not the clipboard's refusal", async () => {
    itemClipboard();
    const failing: Rasterize = async () => {
      throw new RasterError("decode", "the browser could not draw the SVG as an image.");
    };
    await expect(
      copyExport(cardScope(), { ...CHOICES, format: "png" }, FONTS, failing),
    ).rejects.toThrow(new RasterError("decode", "the browser could not draw the SVG as an image."));
  });
});

describe("the PNG's resolution", () => {
  const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  /** IHDR of a 1 × 1 RGBA image, its CRC zlib's. */
  const IHDR = [
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
  ];
  const IEND = [0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
  /** pHYs of 7559 pixels per metre (192 dpi) on both axes, unit 1, its CRC zlib's. */
  const PHYS_192 = [
    0x00, 0x00, 0x00, 0x09, 0x70, 0x48, 0x59, 0x73, 0x00, 0x00, 0x1d, 0x87, 0x00, 0x00, 0x1d, 0x87,
    0x01, 0x8f, 0xe5, 0xf1, 0x65,
  ];
  /** pHYs of 3780 pixels per metre (96 dpi). */
  const PHYS_96 = [
    0x00, 0x00, 0x00, 0x09, 0x70, 0x48, 0x59, 0x73, 0x00, 0x00, 0x0e, 0xc4, 0x00, 0x00, 0x0e, 0xc4,
    0x01, 0x95, 0x2b, 0x0e, 0x1b,
  ];
  /** pHYs of 2835 pixels per metre (72 dpi), as an encoder may have written it. */
  const PHYS_72 = [
    0x00, 0x00, 0x00, 0x09, 0x70, 0x48, 0x59, 0x73, 0x00, 0x00, 0x0b, 0x13, 0x00, 0x00, 0x0b, 0x13,
    0x01, 0x00, 0x9a, 0x9c, 0x18,
  ];
  const png = (...parts: number[][]) => new Uint8Array(parts.flat());

  it("is written in a pHYs chunk right after IHDR", () => {
    expect([...withResolution(png(SIGNATURE, IHDR, IEND), 192)]).toEqual([
      ...png(SIGNATURE, IHDR, PHYS_192, IEND),
    ]);
  });

  it("replaces a pHYs chunk the image held", () => {
    expect([...withResolution(png(SIGNATURE, IHDR, PHYS_72, IEND), 96)]).toEqual([
      ...png(SIGNATURE, IHDR, PHYS_96, IEND),
    ]);
  });

  it("refuses what is no PNG file", () => {
    expect(() => withResolution(png(IHDR, IEND), 96)).toThrow(
      new RasterError("encode", "the browser wrote no PNG image."),
    );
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

  it("are loaded once however often they are asked for, the licences as the schema package's files", async () => {
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(url);
      return new Response(encode("M"));
    });
    const fonts = bundledFonts();
    expect(await fonts.embedded()).toEqual({ text: "TQ==", music: "TQ==" });
    const files = await fonts.files();
    expect(await fonts.embedded()).toEqual({ text: "TQ==", music: "TQ==" });
    expect(await fonts.files()).toBe(files);
    expect(files.map((file) => file.name)).toEqual([...FILE_NAMES]);
    expect([fetched.length, new Set(fetched).size]).toEqual([2, 2]);
    // As plain arrays: the encoder's bytes and the file's come from different realms in jsdom.
    const shipped = (name: string) => [
      ...readFileSync(
        createRequire(import.meta.url).resolve(`@timetoalign/timetoshare/fonts/${name}`),
      ),
    ];
    expect(files.slice(2).map(({ name, bytes }) => ({ name, bytes: [...bytes] }))).toEqual(
      ["DejaVuSans-LICENSE", "NotoMusic-LICENSE"].map((name) => ({ name, bytes: shipped(name) })),
    );
  });
});
