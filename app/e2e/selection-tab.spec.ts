/**
 * The inspector's selection tab: always first, named by what it shows (the
 * selection, else the innermost editor's level, else the workspace), kept
 * shown or not as the viewer chose while editors open and close in view,
 * shown when the drawer opens after an editor was entered out of view, and
 * its panel's title line set in the bundled title face; the Arranger and
 * Bundle tabs hold the arrangement the canvas's Arrange menu shows, and
 * the Bundle tab the switches the Manifest tab's text follows; a click on
 * the canvas changes what it shows. The expected values are derived in
 * `README.md` ("selection-tab.spec.ts"); the screenshots are for review and
 * compared with nothing.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Download, Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { Address } from "../packages/core/src/index.ts";
import { idAddress } from "../packages/core/src/index.ts";
import { manifestFixture, packageDir } from "./schema.ts";
import type { TabName } from "./support.ts";
import {
  BUNDLES,
  done,
  drawer,
  editing,
  element,
  emptyPoint,
  importFixture,
  marginPoint,
  node,
  open,
  panel,
  select,
  setViewport,
  tab,
  tabs,
  titleLine,
} from "./support.ts";

test.use({
  viewport: { width: 1600, height: 1000 },
  reducedMotion: "reduce",
  deviceScaleFactor: 2,
});

const MIXED = BUNDLES.mixed;
/** The bundle, a group in it and a member of that group, each with its level's word and its name. */
const PATH = [
  { target: { block: MIXED }, word: "Bundle", name: "Mixed" },
  { target: { block: MIXED, id: "group_1" }, word: "Group", name: "Performance" },
  { target: { block: MIXED, id: "score" }, word: "Timeline", name: "Score" },
] as const;
const FACE = "TiLiE Plex Mono";

/** Open the editor of `target` through the hook and wait until it is the innermost. */
async function enter(page: Page, target: Address): Promise<void> {
  expect(await page.evaluate((address) => window.__tilie.open(address), target)).toBeNull();
  await expect.poll(async () => (await editing(page)).at(-1)?.target).toEqual(target);
}

/** The drawer from its top down to the bottom of the shown panel, written to `name` for review. */
async function shoot(page: Page, word: TabName, name: string) {
  const outer = await drawer(page).boundingBox();
  const inner = await (await panel(page, word)).boundingBox();
  if (outer === null || inner === null) throw new Error("the drawer is not shown");
  await page.screenshot({
    path: test.info().outputPath(name),
    clip: {
      x: outer.x,
      y: outer.y,
      width: outer.width,
      height: inner.y + inner.height + 16 - outer.y,
    },
  });
}

test.beforeEach(async ({ page }) => {
  await open(page, "bundles");
});

test("entering and leaving editors in view keeps the chosen tab, the selection tab renamed", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Open inspector" }).click();
  await expect(tabs(page).getByRole("tab")).toHaveText([
    "Arranger",
    "Properties",
    "Regions",
    "Metadata",
    "Manifest",
    "Journal",
    "Timestamp",
    "Matchstamp",
    "Elisions",
  ]);
  await expect(tab(page, "Properties")).toHaveAttribute("aria-selected", "true");
  for (const { target, word } of PATH) {
    await enter(page, target);
    await expect(tabs(page).getByRole("tab")).toHaveText([
      word,
      "Properties",
      "Regions",
      "Metadata",
      "Manifest",
      "Journal",
      "Timestamp",
      "Matchstamp",
      "Elisions",
    ]);
    await expect(tab(page, "Properties")).toHaveAttribute("aria-selected", "true");
  }
  // Leaving each editor keeps the card of `score` selected, which the tab then shows.
  for (let left = 0; left < PATH.length; left += 1) {
    await done(page);
    await expect(tabs(page).getByRole("tab").first()).toHaveText("Timeline");
    await expect(tab(page, "Properties")).toHaveAttribute("aria-selected", "true");
  }
  await select(page, []);
  await expect(tabs(page).getByRole("tab").first()).toHaveText("Arranger");
  await expect(tab(page, "Properties")).toHaveAttribute("aria-selected", "true");
});

test("an editor entered out of view shows the selection tab, its title line in the title face", async ({
  page,
}) => {
  const openButton = page.getByRole("button", { name: "Open inspector" });
  const closeButton = page.getByRole("button", { name: "Close inspector" });

  await openButton.click();
  await tab(page, "Arranger").click();
  await expect(await titleLine(page, "Arranger")).toHaveText("Arranger untitled");
  await shoot(page, "Arranger", "selection-arranger.png");
  await tab(page, "Journal").click();
  await closeButton.click();
  await expect(drawer(page)).toBeHidden();

  // The first editor opens the closed drawer, on the selection tab.
  await enter(page, PATH[0].target);
  await expect(drawer(page)).toBeVisible();
  await expect(tab(page, "Bundle")).toHaveAttribute("aria-selected", "true");
  await expect(await titleLine(page, "Bundle")).toHaveText("Bundle Mixed");
  await shoot(page, "Bundle", "selection-bundle.png");

  // An inner editor leaves the drawer closed; the viewer opening it finds the selection tab.
  for (const { target, word, name } of PATH.slice(1)) {
    await tab(page, "Journal").click();
    await closeButton.click();
    await enter(page, target);
    await expect(drawer(page)).toBeHidden();
    await openButton.click();
    await expect(tab(page, word)).toHaveAttribute("aria-selected", "true");
    const line = await titleLine(page, word);
    await expect(line).toHaveText(`${word} ${name}`);
    await expect(line.locator(".word")).toHaveText(word);
    await expect(line.locator(".name")).toHaveText(name);
    await shoot(page, word, `selection-${word.toLowerCase()}.png`);
  }

  const line = await titleLine(page, "Timeline");
  expect(
    await line.evaluate((element) =>
      getComputedStyle(element).fontFamily.split(",")[0]?.trim().replaceAll('"', ""),
    ),
  ).toBe(FACE);
  await expect
    .poll(() =>
      page.evaluate(async (family) => {
        await document.fonts.ready;
        return [...document.fonts]
          .filter((face) => face.family.replaceAll('"', "") === family)
          .map((face) => face.status);
      }, FACE),
    )
    .toEqual(["loaded"]);
});

/** Whether each button of `menu`'s arrangement toolbar is pressed, in order. */
function pressed(menu: Locator): Promise<(string | null)[]> {
  return menu
    .getByRole("toolbar")
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-pressed")));
}

/** The pressed state of `count` buttons with the `at`th pressed. */
const only = (at: number, count: number) =>
  Array.from({ length: count }, (_, index) => String(index === at));

/** The canvas's Arrange menu, opened from the canvas controls. */
async function canvasMenu(page: Page): Promise<Locator> {
  const toggle = page.getByTestId("arrange");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  return page.getByTestId("arrange-menu");
}

/** How many distinct left edges and tops the four blocks' nodes have. */
async function nodeSpread(page: Page): Promise<number[]> {
  const boxes = await Promise.all(Object.values(BUNDLES).map((id) => node(page, id).boundingBox()));
  return [new Set(boxes.map((box) => box?.x)).size, new Set(boxes.map((box) => box?.y)).size];
}

/** How many distinct `x` and `y` the frames of `groups` are drawn at in block `block`. */
async function frameSpread(
  page: Page,
  block: string,
  groups: readonly string[],
): Promise<number[]> {
  const places = await Promise.all(
    groups.map((group) =>
      element(page, block, idAddress(group))
        .last()
        .evaluate((drawn) => [drawn.getAttribute("x"), drawn.getAttribute("y")]),
    ),
  );
  return [new Set(places.map(([x]) => x)).size, new Set(places.map(([, y]) => y)).size];
}

/** The groups of the LayerIt bundle, each drawn as a frame. */
const LAYERIT_GROUPS = ["group_1", "group_2", "group_3", "group_4"] as const;

/** The block's arrangement direction as the store holds it. */
function direction(page: Page, block: string): Promise<string | undefined> {
  return page.evaluate(
    (id) => window.__tilie.store().view.blocks[id]?.arrangement?.direction,
    block,
  );
}

/** How many entries the open editor's session (else the journal) holds. */
function entries(page: Page): Promise<number> {
  return page.evaluate(() => window.__tilie.store().entries.length);
}

function undo(page: Page): Promise<void> {
  return page.evaluate(() => window.__tilie.store().undo());
}

test.describe("the selection tab's settings", () => {
  test.use({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });

  test("the Arranger tab and the canvas's Arrange menu show and set one arrangement", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Open inspector" }).click();
    await tab(page, "Arranger").click();
    const settings = (await panel(page, "Arranger")).getByTestId("selection-arrangement");
    const menu = await canvasMenu(page);
    await expect(settings.getByRole("toolbar").getByRole("button")).toHaveText([
      "Free",
      "Vertical",
      "Horizontal",
      "Matrix",
    ]);
    expect([await pressed(settings), await pressed(menu)]).toEqual([only(0, 4), only(0, 4)]);
    // `bshared000` and `btwogroups`, both stated at x 640, draw from the place origin (0, 0):
    // three left edges, four tops.
    expect(await nodeSpread(page)).toEqual([3, 4]);

    // Chosen in the tab: one journal entry, shown by the canvas's menu, the blocks one under another.
    const before = await entries(page);
    await settings.getByTestId("arrange-vertical").click();
    await expect.poll(() => entries(page)).toBe(before + 1);
    expect(await page.evaluate(() => window.__tilie.store().view.arrangement)).toEqual({
      direction: "vertical",
    });
    await expect.poll(() => pressed(menu)).toEqual(only(1, 4));
    await expect.poll(() => nodeSpread(page)).toEqual([1, 4]);

    // Chosen in the canvas's menu: shown by the tab, the blocks side by side.
    await menu.getByTestId("arrange-horizontal").click();
    await expect.poll(() => pressed(settings)).toEqual(only(2, 4));
    await expect.poll(() => nodeSpread(page)).toEqual([4, 1]);

    // Undone: both show Vertical again, the blocks one under another.
    await undo(page);
    await expect.poll(() => pressed(settings)).toEqual(only(1, 4));
    await expect.poll(() => pressed(menu)).toEqual(only(1, 4));
    await expect.poll(() => nodeSpread(page)).toEqual([1, 4]);
  });

  test("the Bundle tab and the canvas's Arrange menu show and set one arrangement of the items", async ({
    page,
  }) => {
    const block = await importFixture(page, "bundles/bundle_elided_layerit");
    // The first editor opens the closed drawer on the selection tab.
    await enter(page, { block });
    await expect(tab(page, "Bundle")).toHaveAttribute("aria-selected", "true");
    const settings = (await panel(page, "Bundle")).getByTestId("selection-arrangement");
    const menu = await canvasMenu(page);
    // The four groups share the root `clt_1`: stating no arrangement, the items stand side by
    // side, Horizontal pressed, and no Free is offered.
    await expect(settings.getByRole("toolbar").getByRole("button")).toHaveText([
      "Vertical",
      "Horizontal",
    ]);
    expect([await pressed(settings), await pressed(menu)]).toEqual([only(1, 2), only(1, 2)]);
    expect(await direction(page, block)).toBeUndefined();
    expect(await frameSpread(page, block, LAYERIT_GROUPS)).toEqual([4, 1]);

    // Chosen in the tab: one entry of the editor's session, shown by the menu, the frames in one
    // column, each below the one before where its stretch lies on the root.
    const before = await entries(page);
    await settings.getByTestId("arrange-vertical").click();
    await expect.poll(() => entries(page)).toBe(before + 1);
    expect(await direction(page, block)).toBe("vertical");
    await expect.poll(() => pressed(menu)).toEqual(only(0, 2));
    await expect.poll(() => frameSpread(page, block, LAYERIT_GROUPS)).toEqual([4, 4]);

    // Chosen in the canvas's menu: shown by the tab, the frames side by side.
    await menu.getByTestId("arrange-horizontal").click();
    await expect.poll(() => pressed(settings)).toEqual(only(1, 2));
    expect(await direction(page, block)).toBe("horizontal");
    await expect.poll(() => frameSpread(page, block, LAYERIT_GROUPS)).toEqual([4, 1]);

    // Undone: both show Vertical again, the frames in one column.
    await undo(page);
    await expect.poll(() => pressed(settings)).toEqual(only(0, 2));
    await expect.poll(() => pressed(menu)).toEqual(only(0, 2));
    await expect.poll(() => frameSpread(page, block, LAYERIT_GROUPS)).toEqual([4, 4]);
  });

  test("a switch of the Bundle tab is seen in the Manifest tab and its text, and back", async ({
    page,
  }) => {
    const COMPLETE = manifestFixture("bundles/bundle_mixed");
    const MINIMAL = manifestFixture("bundles/bundle_mixed.minimal");
    const minimal = page.getByRole("checkbox", { name: "Minimal", exact: true });
    const text = page.getByRole("textbox", { name: "Manifest (YAML)" });
    await page.getByRole("button", { name: "Open inspector" }).click();
    await enter(page, PATH[0].target);
    await tab(page, "Manifest").click();
    await expect(minimal).toBeChecked();
    await expect(text).toHaveValue(MINIMAL);

    // Unticked in the Bundle tab: unticked in the Manifest tab, its text the complete form.
    await tab(page, "Bundle").click();
    await minimal.uncheck();
    await tab(page, "Manifest").click();
    await expect(minimal).not.toBeChecked();
    await expect(text).toHaveValue(COMPLETE);

    // Ticked in the Manifest tab: the minimal form, ticked in the Bundle tab.
    await minimal.check();
    await expect(text).toHaveValue(MINIMAL);
    await tab(page, "Bundle").click();
    await expect(minimal).toBeChecked();

    // Settings lie outside the journal: an undo leaves the switch as it is.
    const before = await entries(page);
    await minimal.uncheck();
    expect(await entries(page)).toBe(before);
    await undo(page);
    await expect(minimal).not.toBeChecked();
  });

  test("the canvas lock disables the selection tab's arrangement as it does the canvas's menu", async ({
    page,
  }) => {
    const lock = page.getByTestId("lock");
    /** Whether each button of `menu`'s arrangement toolbar is disabled, in order. */
    const disabled = (menu: Locator) =>
      menu
        .getByRole("toolbar")
        .getByRole("button")
        .evaluateAll((buttons) => buttons.map((button) => (button as HTMLButtonElement).disabled));
    await page.getByRole("button", { name: "Open inspector" }).click();
    await tab(page, "Arranger").click();
    const settings = (await panel(page, "Arranger")).getByTestId("selection-arrangement");
    const menu = await canvasMenu(page);

    // Locked: every button of both controls disabled; a forced click stores nothing.
    await lock.click();
    await expect(lock).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => disabled(settings)).toEqual([true, true, true, true]);
    await expect.poll(() => disabled(menu)).toEqual([true, true, true, true]);
    const before = await entries(page);
    await settings.getByTestId("arrange-vertical").click({ force: true });
    expect(await entries(page)).toBe(before);
    expect(await page.evaluate(() => window.__tilie.store().view.arrangement)).toBeUndefined();

    // Unlocked: both enabled, and a choice in the tab is stored.
    await lock.click();
    await expect(lock).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => disabled(settings)).toEqual([false, false, false, false]);
    await expect.poll(() => disabled(menu)).toEqual([false, false, false, false]);
    await settings.getByTestId("arrange-vertical").click();
    await expect.poll(() => entries(page)).toBe(before + 1);

    // In the bundle editor: the Bundle tab's three buttons follow the lock as the menu's do.
    await enter(page, PATH[0].target);
    await expect(tab(page, "Bundle")).toHaveAttribute("aria-selected", "true");
    const bundle = (await panel(page, "Bundle")).getByTestId("selection-arrangement");
    const items = await canvasMenu(page);
    await lock.click();
    await expect.poll(() => disabled(bundle)).toEqual([true, true, true]);
    await expect.poll(() => disabled(items)).toEqual([true, true, true]);
    await lock.click();
    await expect.poll(() => disabled(bundle)).toEqual([false, false, false]);
    await expect.poll(() => disabled(items)).toEqual([false, false, false]);
  });

  test("a block selected on the canvas shows its bundle's arrangement, the empty canvas the canvas's", async ({
    page,
  }) => {
    await setViewport(page, { x: 40, y: 40, zoom: 1 });
    await page.getByRole("button", { name: "Open inspector" }).click();
    await tab(page, "Arranger").click();
    await expect(await titleLine(page, "Arranger")).toHaveText("Arranger untitled");

    // A click on the block's margin selects it: the tab is named Bundle and holds the items' arrangement.
    const margin = await marginPoint(page, MIXED);
    await page.mouse.click(margin.x, margin.y);
    await expect
      .poll(() => page.evaluate(() => window.__tilie.selection()))
      .toEqual([{ block: MIXED }]);
    await expect(tab(page, "Bundle")).toHaveAttribute("aria-selected", "true");
    await expect(await titleLine(page, "Bundle")).toHaveText("Bundle Mixed");
    const items = (await panel(page, "Bundle")).getByTestId("selection-arrangement");
    await expect(items.getByRole("toolbar")).toHaveAccessibleName("Arrange the items");
    await expect(items.getByRole("toolbar").getByRole("button")).toHaveText([
      "Free",
      "Vertical",
      "Horizontal",
    ]);

    // A click on the empty canvas selects nothing: Arranger again, with the canvas's arrangement.
    const empty = await emptyPoint(page, -20, 600);
    await page.mouse.click(empty.x, empty.y);
    await expect.poll(() => page.evaluate(() => window.__tilie.selection())).toEqual([]);
    await expect(tab(page, "Arranger")).toHaveAttribute("aria-selected", "true");
    await expect(await titleLine(page, "Arranger")).toHaveText("Arranger untitled");
    const blocks = (await panel(page, "Arranger")).getByTestId("selection-arrangement");
    await expect(blocks.getByRole("toolbar")).toHaveAccessibleName("Arrange the blocks");
    await expect(blocks.getByRole("toolbar").getByRole("button")).toHaveText([
      "Free",
      "Vertical",
      "Horizontal",
      "Matrix",
    ]);
  });
});

test.describe("the selection tab's export", () => {
  /** fflate, the zip codec the editor writes zips with, from the editor's own dependencies. */
  const { unzipSync } = createRequire(
    path.join(import.meta.dirname, "../packages/editor/package.json"),
  )("fflate") as { unzipSync(zip: Uint8Array): Record<string, Uint8Array> };
  /** The files the ZIP carries beside the document, in its order, as the schema package ships them. */
  const FONT_FILES = [
    "DejaVuSans.ttf",
    "NotoMusic-Regular.ttf",
    "DejaVuSans-LICENSE",
    "NotoMusic-LICENSE",
  ];

  test.use({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });

  type Format = "SVG" | "PNG" | "TikZ";

  /** Select `bmixed0000`, show the Bundle tab and return its export section. */
  async function exportSection(page: Page): Promise<Locator> {
    await select(page, [{ block: MIXED }]);
    await page.getByRole("button", { name: "Open inspector" }).click();
    await tab(page, "Bundle").click();
    await expect(await titleLine(page, "Bundle")).toHaveText("Bundle Mixed");
    return (await panel(page, "Bundle")).getByTestId("export");
  }

  /** In `section`, choose `format` and `options` (checkboxes and radios by name), press Export and return the one download. */
  async function pressExport(
    page: Page,
    section: Locator,
    format: Format,
    options: readonly string[] = [],
  ): Promise<Download> {
    const downloads: Download[] = [];
    const collect = (download: Download) => downloads.push(download);
    page.on("download", collect);
    await section.getByRole("radio", { name: format, exact: true }).check();
    for (const option of options) await section.getByLabel(option, { exact: true }).check();
    await section.getByRole("button", { name: "Export", exact: true }).click();
    // The browser reports the download on its own time: poll for it.
    await expect.poll(() => downloads.length).toBe(1);
    page.off("download", collect);
    return downloads[0] as Download;
  }

  /** Select `bmixed0000`, show the Bundle tab, choose `format`, press Export and return the one download. */
  async function exportAs(page: Page, format: Format): Promise<Download> {
    return pressExport(page, await exportSection(page), format);
  }

  test("a selected block exported as SVG downloads its SVG text", async ({ page }) => {
    const download = await exportAs(page, "SVG");
    expect(download.suggestedFilename()).toBe("Mixed.svg");
    expect(readFileSync(await download.path(), "utf8").startsWith("<svg xmlns=")).toBe(true);
  });

  test("a selected block exported as PNG downloads a PNG image", async ({ page }) => {
    const download = await exportAs(page, "PNG");
    expect(download.suggestedFilename()).toBe("Mixed.png");
    const png = readFileSync(await download.path());
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // Right after IHDR (8 + 25 bytes): pHYs, 9 bytes, 7559 pixels per metre (192 dpi) twice, unit 1.
    expect([...png.subarray(33, 50)]).toEqual([
      0x00, 0x00, 0x00, 0x09, 0x70, 0x48, 0x59, 0x73, 0x00, 0x00, 0x1d, 0x87, 0x00, 0x00, 0x1d,
      0x87, 0x01,
    ]);
  });

  test("a PNG image is drawn in the embedded fonts, not in a family the system has", async ({
    page,
  }) => {
    const section = await exportSection(page);
    const svg = readFileSync(
      await (await pressExport(page, section, "SVG", ["Embed fonts"])).path(),
      "utf8",
    );
    const png = readFileSync(await (await pressExport(page, section, "PNG", ["White"])).path());
    // Only the embedded data can give the probe's families; the fallback names a generic one.
    const probe = svg
      .replaceAll("DejaVu Sans", "TiLiE Probe Text")
      .replaceAll("Noto Music", "TiLiE Probe Music");
    const fallback = svg
      .replace(/<style>.*?<\/style>/s, "")
      .replaceAll("DejaVu Sans, Noto Music", "monospace");
    expect([probe.includes("TiLiE Probe Text"), fallback.includes("<style>")]).toEqual([
      true,
      false,
    ]);
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    const differing = await page.evaluate(
      async ({ png, probe, fallback, width, height }) => {
        /** The pixels of the image at `url` drawn on white, as the export draws its PNG. */
        async function pixels(url: string): Promise<Uint8ClampedArray> {
          const image = new Image(width, height);
          image.src = url;
          await image.decode();
          // As the export does: a fallback font an SVG image loads late is drawn by the next frame.
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext("2d");
          if (context === null) throw new Error("no canvas");
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, width, height);
          context.drawImage(image, 0, 0, width, height);
          return context.getImageData(0, 0, width, height).data;
        }
        const svgUrl = (text: string) =>
          URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
        const exported = await pixels(`data:image/png;base64,${png}`);
        const differ = (other: Uint8ClampedArray) =>
          exported.reduce((count, value, index) => count + (value === other[index] ? 0 : 1), 0);
        return {
          probe: differ(await pixels(svgUrl(probe))),
          fallback: differ(await pixels(svgUrl(fallback))),
        };
      },
      { png: png.toString("base64"), probe, fallback, width, height },
    );
    expect(differing.probe).toBe(0);
    expect(differing.fallback).toBeGreaterThan(0);
  });

  test("a selected block exported as standalone TikZ with its fonts downloads a ZIP", async ({
    page,
  }) => {
    const download = await exportAs(page, "TikZ");
    expect(download.suggestedFilename()).toBe("Mixed.zip");
    const entries = unzipSync(new Uint8Array(readFileSync(await download.path())));
    expect(Object.keys(entries)).toEqual(["Mixed.tex", ...FONT_FILES]);
    for (const file of FONT_FILES) {
      const shipped = readFileSync(path.join(packageDir, "fonts", file));
      expect(Buffer.from(entries[file] as Uint8Array).equals(shipped), file).toBe(true);
    }
  });
});
