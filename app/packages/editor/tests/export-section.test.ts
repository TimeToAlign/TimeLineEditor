/**
 * The export section in jsdom; the expected values are derived in
 * `README.md` ("Graphic export"). jsdom decodes no image and has no canvas,
 * so the rasteriser is a stub, and so are the bundled fonts.
 */

import { liveStore } from "@timetoalign/tilie-arranger";
import type { Store } from "@timetoalign/tilie-core";
import { writeSvg } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import ExportSection from "../src/inspector/export/ExportSection.svelte";
import { pageOf } from "../src/inspector/export/output.ts";
import { exportScope } from "../src/inspector/export/scope.ts";
import { ExportSettings } from "../src/inspector/export/settings.svelte.ts";
import { blockId, interceptDownloads, posting, storeOf } from "./support.ts";

/** The stubbed rasteriser: its calls, and what it answers next (`null`: a blob at once). */
const raster = vi.hoisted(() => ({
  calls: 0,
  next: null as (() => Promise<Blob>) | null,
}));

vi.mock("../src/inspector/export/raster.ts", () => ({
  rasterize: async () => {
    raster.calls += 1;
    return raster.next === null ? new Blob(["png"], { type: "image/png" }) : raster.next();
  },
}));

vi.mock("../src/inspector/export/fonts.ts", () => ({
  BUNDLED_FONTS: {
    embedded: async () => ({ text: "VA==", music: "TQ==" }),
    files: async () => [],
  },
}));

const A = blockId(0);

let app: ReturnType<typeof mount> | undefined;
const posted: { info: string[]; error: string[] } = { info: [], error: [] };

afterEach(() => {
  if (app !== undefined) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
  posted.info.length = 0;
  posted.error.length = 0;
  raster.calls = 0;
  raster.next = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function show(store: Store, settings = new ExportSettings()): ExportSettings {
  app = mount(ExportSection, {
    target: document.body,
    context: posting(posted.info, [], posted.error),
    props: { live: liveStore(store), subjects: [], settings },
  });
  flushSync();
  return settings;
}

/** The control whose accessible label is `label`. */
function labelled(label: string): HTMLInputElement {
  const found = [...document.querySelectorAll("label")].find(
    (element) => element.textContent?.trim().replace(/\s+/g, " ") === label,
  );
  const control =
    found?.control ?? (found?.htmlFor ? document.getElementById(found.htmlFor) : undefined);
  if (!(control instanceof HTMLInputElement)) throw new Error(`no control labelled ${label}`);
  return control;
}

function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === name,
  );
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
}

/** The format segment `label` (SVG, PNG, TikZ); `undefined` where none is. */
function segment(label: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
    (radio) => radio.textContent === label,
  );
}

function choose(label: string): void {
  (segment(label) ?? labelled(label)).click();
  flushSync();
}

function type(label: string, text: string): void {
  const input = labelled(label);
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
}

/** The four linked PNG fields' values. */
function sizes(): string[] {
  return ["Scale (×)", "Width (px)", "Height (px)", "Resolution (dpi)"].map(
    (label) => labelled(label).value,
  );
}

function text(testid: string): string | undefined {
  return document.querySelector(`[data-testid="${testid}"]`)?.textContent?.trim();
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("the export section", () => {
  it("switches between the formats' options", () => {
    show(storeOf("bare"));
    const radios = [...document.querySelectorAll('[role="radiogroup"] [role="radio"]')];
    expect(radios.map((radio) => [radio.textContent, radio.getAttribute("aria-checked")])).toEqual([
      ["SVG", "true"],
      ["PNG", "false"],
      ["TikZ", "false"],
    ]);
    expect(labelled("Embed fonts").checked).toBe(false);
    expect(document.body.textContent).toContain("about 1 MB; looks the same in every viewer");
    expect([labelled("File name").placeholder, text("export")?.includes(".svg")]).toEqual([
      "untitled",
      true,
    ]);
    choose("PNG");
    expect(sizes()).toEqual(["2", "1017", "199", "192"]);
    expect([labelled("Transparent").checked, labelled("White").checked]).toEqual([true, false]);
    expect(["1×", "2×", "4×"].map((name) => button(name).getAttribute("aria-pressed"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    choose("TikZ");
    expect(labelled("Standalone LaTeX document").checked).toBe(true);
    expect(labelled("Include the font files (ZIP)").checked).toBe(true);
    expect(() => labelled("Font directory")).toThrow();
    choose("Include the font files (ZIP)");
    expect(labelled("Font directory").value).toBe(".");
    choose("tikzpicture only");
    expect(() => labelled("Include the font files (ZIP)")).toThrow();
  });

  it("names the extension of the file written", () => {
    const settings = show(storeOf("bare"));
    const extension = () => document.querySelector(".extension")?.textContent;
    const shown: (string | null | undefined)[] = [extension()];
    for (const format of ["png", "tikz"] as const) {
      settings.format = format;
      flushSync();
      shown.push(extension());
    }
    settings.includeFonts = false;
    flushSync();
    shown.push(extension());
    expect(shown).toEqual([".svg", ".png", ".zip", ".tex"]);
  });

  it("links the PNG fields through the scale, keeping the text typed", () => {
    const store = storeOf("bare");
    const scope = exportScope(store.view, [], fontMetrics, undefined);
    if (scope === null) throw new Error("nothing to export");
    expect(pageOf(scope)).toEqual({ width: 508.5771484375, height: 99.37890625 });
    const settings = show(store);
    choose("PNG");
    type("Width (px)", "1000");
    expect(settings.scale).toBe(1000 / 508.5771484375);
    expect(sizes()).toEqual(["1.9663", "1000", "195", "188.76"]);
    button("4×").click();
    flushSync();
    expect(sizes()).toEqual(["4", "2034", "398", "384"]);
  });

  it("downloads the file and posts nothing", async () => {
    const downloads = interceptDownloads();
    const store = storeOf("bare");
    show(store);
    button("Export").click();
    await vi.waitFor(() => expect(downloads).toHaveLength(1));
    const scope = exportScope(store.view, [], fontMetrics, undefined);
    if (scope === null) throw new Error("nothing to export");
    expect(downloads).toEqual([["untitled.svg", writeSvg(scope.placed)]]);
    choose("PNG");
    button("Export").click();
    await vi.waitFor(() => expect(downloads).toHaveLength(2));
    expect(downloads[1]).toEqual(["untitled.png", "png"]);
    expect(posted).toEqual({ info: [], error: [] });
  });

  it("marks a refused font directory and downloads nothing", async () => {
    const downloads = interceptDownloads();
    show(storeOf("bare"));
    choose("TikZ");
    choose("Include the font files (ZIP)");
    type("Font directory", "a%b");
    button("Export").click();
    await vi.waitFor(() =>
      expect(labelled("Font directory").getAttribute("aria-invalid")).toBe("true"),
    );
    const field = labelled("Font directory");
    const described = document.getElementById(field.getAttribute("aria-describedby") ?? "");
    expect(described?.textContent).toBe(
      `the font directory "a%b" holds '%', which a TikZ document cannot carry`,
    );
    await settle();
    expect(downloads).toEqual([]);
    type("Font directory", "fonts");
    expect(field.getAttribute("aria-invalid")).toBe("false");
  });

  it("disables Export and Copy with the reason", () => {
    const store = storeOf("bare");
    const refused = store.dispatch({
      type: "set",
      changes: [{ target: { block: A }, values: { hidden: true } }],
    });
    expect(refused).toBe(null);
    show(store);
    expect([button("Export").disabled, button("Copy").disabled]).toEqual([true, true]);
    expect(text("export-reason")).toBe("Nothing to export: every block is hidden.");
  });

  it("refuses a PNG too large", () => {
    const settings = show(storeOf("bare"));
    choose("PNG");
    settings.scale = 100;
    flushSync();
    expect([button("Export").disabled, button("Copy").disabled]).toEqual([true, true]);
    expect(text("export-reason")).toBe(
      "The image would be 50858 × 9938 pixels; browsers draw at most 32767 pixels a side.",
    );
    expect(document.querySelector('[data-testid="export-reason"]')?.getAttribute("role")).toBe(
      "status",
    );
  });

  it("keeps its two status lines mounted, empty with nothing to say", () => {
    const settings = show(storeOf("bare"));
    const statuses = () =>
      ["export-size", "export-reason"].map((testid) => {
        const found = document.querySelector(`[data-testid="${testid}"]`);
        return [found?.getAttribute("role"), found?.textContent];
      });
    expect(statuses()).toEqual([
      ["status", ""],
      ["status", ""],
    ]);
    choose("PNG");
    settings.scale = 30;
    flushSync();
    expect(sizes().slice(1, 3)).toEqual(["15257", "2981"]);
    expect(statuses()).toEqual([
      ["status", "Warning: Safari on iPhone and iPad cannot draw an image this large."],
      ["status", ""],
    ]);
    settings.scale = 100;
    flushSync();
    expect(statuses()).toEqual([
      ["status", ""],
      [
        "status",
        "The image would be 50858 × 9938 pixels; browsers draw at most 32767 pixels a side.",
      ],
    ]);
  });

  it("takes any scale above 0 in the Scale field", () => {
    show(storeOf("bare"));
    choose("PNG");
    const field = labelled("Scale (×)");
    expect([field.min, field.step]).toEqual(["0", "any"]);
  });

  it("keeps a pressed button enabled and focused while busy, ignoring presses", async () => {
    const downloads = interceptDownloads();
    let finish: (blob: Blob) => void = () => {};
    raster.next = () => new Promise<Blob>((resolve) => (finish = resolve));
    show(storeOf("bare"));
    choose("PNG");
    const exporting = button("Export");
    exporting.focus();
    exporting.click();
    await vi.waitFor(() => expect(raster.calls).toBe(1));
    flushSync();
    const marks = () =>
      ["Export", "Copy"].map((name) => [button(name).disabled, button(name).ariaDisabled]);
    expect(marks()).toEqual([
      [false, "true"],
      [false, "true"],
    ]);
    expect(document.activeElement).toBe(exporting);
    exporting.click();
    button("Copy").click();
    await settle();
    expect(raster.calls).toBe(1);
    finish(new Blob(["png"], { type: "image/png" }));
    await vi.waitFor(() => expect(downloads).toHaveLength(1));
    flushSync();
    expect(marks()).toEqual([
      [false, "false"],
      [false, "false"],
    ]);
    expect(document.activeElement).toBe(exporting);
  });

  it("posts a failure as an error saying what failed, and a refused copy as information", async () => {
    raster.next = async () => {
      throw new Error("the browser could not draw the SVG as an image.");
    };
    show(storeOf("bare"));
    choose("PNG");
    button("Export").click();
    await vi.waitFor(() => expect(posted.error).toHaveLength(1));
    Object.defineProperty(navigator, "clipboard", {
      value: {
        write: async (items: { items: { [type: string]: Promise<Blob> } }[]) => {
          for (const item of items) await Promise.all(Object.values(item.items));
        },
      },
      configurable: true,
    });
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(readonly items: { [type: string]: Promise<Blob> }) {}
      },
    );
    await vi.waitFor(() => expect(button("Copy").ariaDisabled).toBe("false"));
    button("Copy").click();
    await vi.waitFor(() => expect(posted.error).toHaveLength(2));
    expect(posted.error).toEqual([
      "The file was not exported: the browser could not draw the SVG as an image.",
      "Nothing was copied: the browser could not draw the SVG as an image.",
    ]);
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    button("Copy").click();
    await vi.waitFor(() => expect(posted.info).toHaveLength(1));
    expect(posted).toEqual({
      info: ["This browser offers no clipboard here. Export saves it as a file instead."],
      error: [
        "The file was not exported: the browser could not draw the SVG as an image.",
        "Nothing was copied: the browser could not draw the SVG as an image.",
      ],
    });
  });

  it("keeps the choices of a host across a remount", () => {
    const store = storeOf("bare");
    const settings = show(store);
    choose("PNG");
    button("4×").click();
    flushSync();
    if (app !== undefined) unmount(app);
    app = undefined;
    document.body.innerHTML = "";
    show(store, settings);
    expect([segment("PNG")?.getAttribute("aria-checked"), labelled("Scale (×)").value]).toEqual([
      "true",
      "4",
    ]);
  });
});
