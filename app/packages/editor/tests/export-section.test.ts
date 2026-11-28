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

vi.mock("../src/inspector/export/raster.ts", () => ({
  rasterize: async () => new Blob(["png"], { type: "image/png" }),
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
  vi.restoreAllMocks();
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

function choose(label: string): void {
  labelled(label).click();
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
    const radios = [...document.querySelectorAll<HTMLInputElement>('[role="radiogroup"] input')];
    expect(
      radios.map((radio) => [radio.parentElement?.textContent?.trim(), radio.checked]),
    ).toEqual([
      ["SVG", true],
      ["PNG", false],
      ["TikZ", false],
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
      "The image would be 50858 × 9938 pixels; browsers draw at most 16384 pixels a side.",
    );
    expect(document.querySelector('[data-testid="export-reason"]')?.getAttribute("role")).toBe(
      "status",
    );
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
    expect([labelled("PNG").checked, labelled("Scale (×)").value]).toEqual([true, "4"]);
  });
});
