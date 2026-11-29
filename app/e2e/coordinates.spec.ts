/**
 * Show coordinates on `small`: the flag, the wedge and the cross-section
 * line follow the pointer along a line and stay over its maps; a click
 * pins the reading in the Timestamp tab, its marks staying, and a click
 * elsewhere clears it; a named timestamp lets the pointer through while
 * Show coordinates is on and is selected by its parts while it is off.
 *
 * The block `map0000000` holds the fixture `map`, its place origin at
 * canvas (0, 320); its node lies where the arranger puts it for the
 * fixture's drawing (`nodePosition`). The viewport is zoom 1 at (40, 40),
 * its abscissa moved right by less than a pixel so that `melody`'s start
 * lies on a whole screen pixel: Playwright hands Firefox and WebKit whole
 * pixels only (it floors a fractional pointer position), so every pointer
 * position below lies a whole number of pixels from that start and every
 * engine reads the same coordinate; an ordinate is rounded to a whole
 * pixel, which decides only the line nearest. In its drawing (layout's record)
 * `melody` (8 quarters, fraction) runs at
 * y 45 from 63.53662109375 to 463.53662109375, 50 canvas units a
 * quarter, its map `tempo` (×1/2 to seconds) at y 39.5 over the same span;
 * its child `phrase` (4 quarters at offset 2) at y 27.5 from
 * 163.53662109375, its conversion maps band holding its own `ticks` (×480
 * to ticks) and the `tempo` it inherits over its whole span (drawing.md
 * section 6.4, Conversion maps), slots by name: Tempo slot 1 at y 22, Ticks
 * slot 2 at y 17, the band `1.5 + 2 × 5 = 11.5` wide, so the children
 * band's row is 4.5 wider than its minimum half 7 and both lines lie 4.5
 * lower than with `ticks` alone. At zoom 1 and one device pixel per
 * CSS pixel a quarter covers 50 device pixels, so half a device pixel is
 * 0.01 quarters, and the default granularity (denominator 2520, 3
 * decimals) picks the simplest fraction within it.
 *
 * - `xStart + 123` on `melody`: 2.46 quarters; divisors 1 to 14 miss,
 *   15 gives 37/15, shown `2 7/15 ♩`; `tempo` 37/30 s, the float
 *   1.2333333333333334 rounded to 3 places and shown `1.233″`. Each value
 *   is its pretty text: the number, a space and the unit's symbol
 *   (`♩`, `ticks`), seconds written with `″` and no unit after, their
 *   decimals only where they are not zero. A map's row reads its name, a
 *   space and its value (`Tempo 1.233″`).
 * - `xStart + 200`: 4 quarters, shown `4 ♩`; `tempo` the float 2.0, shown
 *   `2″`.
 * - The same abscissa on `tempo`'s drawing (y 35): still `melody` at 4,
 *   `tempo`'s row highlighted.
 * - 30 below the line nothing lies within 8 pixels: no flag, no marks.
 * - `phrase` at 263.53662109375: 2 quarters (`2 ♩`), `ticks` 960
 *   (`960 ticks`), its inherited `tempo` read at 2 + 2 quarters, `2″`.
 * - `melody` holds its default timestamps `origin` and `length`
 *   (`timestamp_1`, `timestamp_2`); a timestamp added at 4 on `melody`
 *   (given the ID `four`, or named in the tab, the store minting its ID)
 *   draws with the default display its wedge, its name label and its
 *   cross-section line at `xStart + 200`.
 * - The Timestamp tab edits the pin: its Coordinates show the exact
 *   values (`37/15`, never rounded); `4` typed as `melody`'s coordinate
 *   moves the pin there (`tempo` `2.0`), nothing journalled; while it is
 *   unnamed its Display toggles and Delete are disabled. The name `Four`
 *   then adds `{name: "Four", coordinate: [4, 1]}` into `melody`, the
 *   toggles and Delete are enabled (Wedge, Name, Line pressed),
 *   and the named timestamp is drawn as an element, no longer as marks.
 * - The settings line (the drawer, closed on load, opened): denominator 4
 *   makes 2.46 quarters `2 1/2 ♩` (divisors 1, 2 and 4 miss by 0.46,
 *   0.04, 0.04; the nearest multiple of 1/4 is 5/2), outside the
 *   journal.
 */

import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { axesOf } from "../packages/arranger/src/coordinates.ts";
import { drawingOf, nodePosition } from "../packages/arranger/src/drawing.ts";
import { idAddress, isLoadError, partAddress, readWorkspace } from "../packages/core/src/index.ts";
import { Rational } from "../packages/core/src/numbers.ts";
import { abscissaOf } from "../packages/layout/src/axes.ts";
import { FONT_METRICS } from "./schema.ts";
import {
  arranger,
  clickPart,
  dispatch,
  element,
  emptyPoint,
  fixtureText,
  importFixture,
  journalLength,
  newestMinted,
  OPENED_JOURNAL,
  open,
  panel,
  paneOf,
  part,
  SMALL,
  selection,
  settledDrawing,
  setViewport,
  storeText,
  tabs,
  toScreen,
} from "./support.ts";

const VIEW = { x: 40, y: 40, zoom: 1 };
/** The node of block `map` on the canvas, as the arranger places it for the fixture's drawing. */
const NODE = (() => {
  const workspace = readWorkspace(fixtureText("small"));
  if (isLoadError(workspace)) throw new Error("small.tle.json is refused");
  const block = workspace.view.blocks[SMALL.map];
  if (block === undefined) throw new Error(`block ${SMALL.map} is missing`);
  return nodePosition(block, drawingOf(block, workspace.view.graphical, FONT_METRICS));
})();
const MELODY = { y: 45, start: 63.53662109375 };
const TEMPO_Y = 39.5;
const PHRASE_Y = 27.5;

/**
 * The screen point of block `map`'s drawing point `(x, y)`, the ordinate
 * rounded to a whole pixel; an abscissa off a whole pixel is refused, since
 * Firefox and WebKit would receive it floored.
 */
async function onMap(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const point = await toScreen(page, NODE.x + x, NODE.y + y);
  if (!Number.isInteger(point.x)) throw new Error(`${x} lies at ${point.x}, off a whole pixel`);
  return { x: point.x, y: Math.round(point.y) };
}

async function hover(page: Page, x: number, y: number): Promise<void> {
  const point = await onMap(page, x, y);
  await page.mouse.move(point.x, point.y);
}

const flag = (page: Page) => page.getByTestId("coordinate-flag");
/**
 * The coordinate row of `timeline`'s part of the flag. The flag lists its parts top to bottom
 * as their lines lie, so a part is read by its timeline, never by its place in the flag.
 */
const coordinate = (page: Page, timeline = "melody") =>
  flag(page).locator(`[data-timeline="${timeline}"]`).getByTestId("coordinate");
/** The row of the map `map` in `timeline`'s part of the flag (a map inherited is listed under each line drawing it). */
const row = (page: Page, map: string, timeline = "melody") =>
  flag(page).locator(`[data-timeline="${timeline}"] [data-map="${map}"]`);
const footer = (page: Page) => flag(page).getByTestId("coordinate-footer");
/** The marks of the hovered (`hover`) or the pinned (`pin`) position. */
const marks = (page: Page, kind: "hover" | "pin") =>
  page.locator(`.tilie-coordinate-marks[data-mark="${kind}"]`);
const wedge = (page: Page, kind: "hover" | "pin") =>
  marks(page, kind).getByTestId("coordinate-wedge");
const crossSectionLine = (page: Page, kind: "hover" | "pin") =>
  marks(page, kind).getByTestId("coordinate-line");
/** The timestamp added at 4 on `melody` of block `map`, after its default `origin` and `length`. */
const TIMESTAMP = { block: SMALL.map, id: "four" };
const timestampTab = (page: Page) =>
  tabs(page).getByRole("tab", { name: "Timestamp", exact: true });

test.use({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });

test.beforeEach(async ({ page }) => {
  await open(page, "small");
  await setViewport(page, VIEW);
  const start = await toScreen(page, NODE.x + MELODY.start, NODE.y + MELODY.y);
  await setViewport(page, { ...VIEW, x: VIEW.x + Math.ceil(start.x) - start.x });
  await page.getByRole("button", { name: "Show coordinates" }).click();
  await expect(page.getByTestId("coordinates")).toHaveAttribute("aria-pressed", "true");
});

test("the flag and the marks follow the pointer along a line and stay over its maps", async ({
  page,
}) => {
  await hover(page, MELODY.start + 123, MELODY.y);
  await expect(coordinate(page)).toHaveText("2 7/15 ♩");
  // `melody`'s line crosses its child `phrase`, drawn above it: the flag lists `phrase` first.
  expect(
    await flag(page)
      .locator("[data-timeline]")
      .evaluateAll((parts) => parts.map((part) => part.getAttribute("data-timeline"))),
  ).toEqual(["phrase", "melody"]);
  await expect(row(page, "tempo")).toHaveText("Tempo 1.233″");
  await expect(footer(page)).toHaveText("click to pin");
  await expect(wedge(page, "hover")).toHaveCount(1);
  // The line crosses `melody`'s whole card, cut where the wedge stands: two pieces.
  await expect(crossSectionLine(page, "hover")).toHaveCount(2);

  await hover(page, MELODY.start + 200, MELODY.y);
  await expect(coordinate(page)).toHaveText("4 ♩");
  await expect(row(page, "tempo")).toHaveText("Tempo 2″");
  await expect(row(page, "tempo")).toHaveAttribute("data-hovered", "false");

  await hover(page, MELODY.start + 200, TEMPO_Y);
  await expect(coordinate(page)).toHaveText("4 ♩");
  await expect(row(page, "tempo")).toHaveAttribute("data-hovered", "true");

  await hover(page, MELODY.start + 200, MELODY.y + 30);
  await expect(flag(page)).toHaveCount(0);
  await expect(marks(page, "hover")).toHaveCount(0);
});

test("a map drawn above its line comes before the line's coordinate, in the flag and the tab", async ({
  page,
}) => {
  /** The rows of `timeline`'s part of the flag, top to bottom: a map's ID, `null` for the coordinate. */
  const flagRows = (timeline: string) =>
    flag(page)
      .locator(`[data-timeline="${timeline}"] .tilie-coordinates-row`)
      .evaluateAll((rows) => rows.map((found) => found.getAttribute("data-map")));
  const point = await onMap(page, MELODY.start + 123, MELODY.y);
  await page.mouse.move(point.x, point.y);
  await expect(coordinate(page)).toHaveText("2 7/15 ♩");
  // `phrase` draws its own `ticks` and the `tempo` it inherits, Ticks in the outer slot.
  expect(await flagRows("phrase")).toEqual(["ticks", "tempo", null]);
  expect(await flagRows("melody")).toEqual(["tempo", null]);

  await page.mouse.click(point.x, point.y);
  const shown = await panel(page, "Timestamp");
  /** The row labels of `timeline`'s group in the tab's Coordinates, top to bottom. */
  const tabRows = (timeline: string) =>
    shown
      .locator(`tbody[data-timeline="${timeline}"] tr[data-row] th[scope="row"]`)
      .allTextContents();
  await expect.poll(() => tabRows("melody")).toEqual(["Tempo", "coordinate"]);
  expect(await tabRows("phrase")).toEqual(["Ticks", "Tempo", "coordinate"]);
});

test("a child's flag lists what its line crosses in the card, the child's coordinate primary", async ({
  page,
}) => {
  await hover(page, 263.53662109375, PHRASE_Y);
  await expect(coordinate(page, "phrase")).toHaveText("2 ♩");
  await expect(row(page, "ticks", "phrase")).toHaveText("Ticks 960 ticks");
  // Its inherited `tempo` at 2 + its offset 2 quarters.
  await expect(row(page, "tempo", "phrase")).toHaveText("Tempo 2″");
  // The root `melody` and its map, drawn in the same card, are crossed too.
  await expect(coordinate(page, "melody")).toHaveText("4 ♩");
  await expect(row(page, "tempo")).toHaveText("Tempo 2″");
  const primary = flag(page).locator('.tilie-coordinates-row[data-primary="true"]');
  await expect(primary).toHaveCount(1);
  await expect(primary).toHaveText("coordinate 2 ♩");
});

test("a skeleton's flag heads each part by its level and counts pages, below them its own items", async ({
  page,
}) => {
  const block = await importFixture(page, "skeleton_ordinals");
  const levels = { skeleton: ["page", "accolade", "measure"] };
  expect(
    await dispatch(page, {
      type: "set",
      changes: [{ target: { block, id: "skeleton" }, values: { meta: levels } }],
    }),
  ).toBeNull();
  await setViewport(page, VIEW);
  await settledDrawing(page, block);
  const workspace = readWorkspace(await page.evaluate(() => window.__tilie.text()));
  if (isLoadError(workspace)) throw new Error("the workspace is refused");
  const found = workspace.view.blocks[block];
  if (found === undefined) throw new Error(`block ${block} is missing`);
  const pane = await paneOf(page);
  const drawing = drawingOf(found, workspace.view.graphical, FONT_METRICS, undefined, pane);
  const origin = nodePosition(found, drawing);
  const [, line] = [...axesOf(drawing)].find(([, axis]) => axis.timeline === "page_1") ?? [];
  if (line === undefined) throw new Error("page 1 has no line");
  const x = abscissaOf(line, Rational.fromParts(5n, 8n));
  const at = await toScreen(page, origin.x + x, origin.y + line.y);
  await setViewport(page, { ...VIEW, x: VIEW.x + Math.ceil(at.x) - at.x });
  const point = await toScreen(page, origin.x + x, origin.y + line.y);
  await page.getByRole("button", { name: "Show coordinates" }).click();
  await page.mouse.move(point.x, Math.round(point.y));
  const parts = () =>
    flag(page)
      .locator("[data-timeline]")
      .evaluateAll((items) =>
        items.map((item) => [
          item.querySelector(".tilie-coordinates-head")?.textContent,
          [...item.querySelectorAll(".tilie-coordinates-row")].map((row) =>
            row.textContent?.replace(/\s+/g, " ").trim(),
          ),
        ]),
      );
  await expect.poll(parts).toEqual([
    ["accolade 2", ["ordinal 1/4 accolades"]],
    ["measure 8", ["ordinal 1/4 measures"]],
    ["page 1", ["ordinal 5/8 pages"]],
    ["Skeleton", ["ordinal 5/8 pages"]],
  ]);
  await page.mouse.click(point.x, Math.round(point.y));
  const shown = await panel(page, "Timestamp");
  const field = (name: string) => shown.getByLabel(`ordinal of ${name}`, { exact: true });
  await expect(field("accolade 2")).toHaveValue("1/4");
  await expect(field("measure 8")).toHaveValue("1/4");
  await expect(field("page 1")).toHaveValue("5/8");
});

test("C toggles the flag", async ({ page }) => {
  await arranger(page).focus();
  await page.keyboard.press("c");
  await expect(page.getByTestId("coordinates")).toHaveAttribute("aria-pressed", "false");
  await hover(page, MELODY.start + 200, MELODY.y);
  await expect(flag(page)).toHaveCount(0);
  await expect(marks(page, "hover")).toHaveCount(0);
  await page.keyboard.press("c");
  await hover(page, MELODY.start + 201, MELODY.y);
  await expect(flag(page)).toHaveCount(1);
});

test("a click pins and selects Timestamp; a click elsewhere clears it and restores the tab", async ({
  page,
}) => {
  const point = await onMap(page, MELODY.start + 123, MELODY.y);
  await page.mouse.move(point.x, point.y);
  await expect(coordinate(page)).toHaveText("2 7/15 ♩");
  await page.mouse.click(point.x, point.y);
  await expect(timestampTab(page)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("timestamp-properties")).toHaveCount(1);
  expect(await journalLength(page)).toBe(OPENED_JOURNAL.small);
  await hover(page, MELODY.start + 200, MELODY.y + 30);
  await expect(wedge(page, "pin")).toHaveCount(1);
  await expect(crossSectionLine(page, "pin")).toHaveCount(2);

  const empty = await emptyPoint(page, 560, 120);
  await page.mouse.click(empty.x, empty.y);
  await expect(page.getByTestId("timestamp-properties")).toHaveCount(0);
  await expect(marks(page, "pin")).toHaveCount(0);
  await expect(timestampTab(page)).toHaveAttribute("aria-selected", "false");
  await expect(tabs(page).getByRole("tab", { name: "Properties", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("the Timestamp tab moves the pin, then names it into the manifest", async ({ page }) => {
  const point = await onMap(page, MELODY.start + 123, MELODY.y);
  await page.mouse.move(point.x, point.y);
  await expect(coordinate(page)).toHaveText("2 7/15 ♩");
  await page.mouse.click(point.x, point.y);
  const shown = await panel(page, "Timestamp");
  const own = shown.getByLabel("coordinate of Melody", { exact: true });
  await expect(own).toHaveValue("37/15");
  await expect(shown.getByLabel("Tempo of Melody", { exact: true })).toHaveValue(
    "1.2333333333333334",
  );
  const display = shown.getByRole("group", { name: "Display", exact: true });
  const toggle = (label: string) => display.getByRole("button", { name: label, exact: true });
  const remove = shown.getByRole("button", { name: "Delete", exact: true });
  await expect(toggle("Line")).toBeDisabled();
  await expect(remove).toBeDisabled();
  await own.fill("4");
  await own.press("Enter");
  await expect(own).toHaveValue("4");
  await expect(shown.getByLabel("Tempo of Melody", { exact: true })).toHaveValue("2.0");
  await expect(wedge(page, "pin")).toHaveCount(1);
  expect(await journalLength(page)).toBe(OPENED_JOURNAL.small);

  const name = shown.getByLabel("Name", { exact: true });
  await name.fill("Four");
  await name.press("Enter");
  // The store gives the named timestamp its one ID.
  const { command, ids } = await newestMinted(page);
  expect([command, ids.length]).toEqual([
    {
      type: "add",
      into: { block: SMALL.map, id: "melody" },
      timestamp: { name: "Four", coordinate: [4, 1] },
    },
    1,
  ]);
  const [four] = ids;
  if (four === undefined) throw new Error("the named timestamp was given no ID");
  await expect(remove).toBeEnabled();
  for (const [label, pressed] of [
    ["Wedge", "true"],
    ["Name", "true"],
    ["ID", "false"],
    ["Coordinate", "false"],
    ["Line", "true"],
  ] as const) {
    await expect(toggle(label)).toBeEnabled();
    await expect(toggle(label)).toHaveAttribute("aria-pressed", pressed);
  }
  await expect(marks(page, "pin")).toHaveCount(0);
  await expect(part(page, SMALL.map, { id: four })).toHaveCount(1);

  // The inspector's top stays put: only the panels scroll, the name header sticking under the tabs.
  const header = shown.getByTestId("timestamp-name");
  await expect(header).toHaveCSS("position", "sticky");
  await expect(header).toHaveCSS("top", "0px");
  await expect(header.getByText("Name", { exact: true })).toHaveCSS("font-weight", "700");
  const scroller = shown.locator("xpath=..");
  await expect(scroller).toHaveClass(/\bpanels\b/);
  expect(
    await scroller.evaluate((element) =>
      element.contains(document.querySelector('[role="tablist"]')),
    ),
  ).toBe(false);
  await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect(tabs(page)).toBeInViewport();
  await expect(name).toBeInViewport();
});

test("Coordinate granularity sets the granularity outside the journal", async ({ page }) => {
  await page.getByRole("button", { name: "Open inspector" }).click();
  await timestampTab(page).click();
  const shown = await panel(page, "Timestamp");
  const denominator = shown.getByLabel("Denominator", { exact: true });
  await expect(denominator).toHaveValue("2520");
  await expect(shown.getByLabel("Decimals", { exact: true })).toHaveValue("3");
  await denominator.fill("4");
  const granularity = async () => JSON.parse(await storeText(page, "view")).settings.granularity;
  expect(await granularity()).toEqual({ denominator: 4, decimals: 3 });
  expect(await journalLength(page)).toBe(OPENED_JOURNAL.small);
  await hover(page, MELODY.start + 123, MELODY.y);
  await expect(coordinate(page)).toHaveText("2 1/2 ♩");
  await denominator.fill("0");
  await expect(denominator).toHaveAttribute("aria-invalid", "true");
  expect(await granularity()).toEqual({ denominator: 4, decimals: 3 });
});

test("a named timestamp passes the pointer on while coordinates show, else is selected by its parts", async ({
  page,
}) => {
  const added = await dispatch(page, {
    type: "add",
    into: { block: SMALL.map, id: "melody" },
    timestamp: { name: "Four", coordinate: [4, 1] },
    ids: [TIMESTAMP.id],
  });
  expect(added).toBeNull();

  await clickPart(page, SMALL.map, { id: TIMESTAMP.id });
  expect(await selection(page)).not.toContainEqual(TIMESTAMP);

  await page.getByRole("button", { name: "Show coordinates" }).click();
  await expect(page.getByTestId("coordinates")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("timestamp-properties")).toHaveCount(0);
  const own = idAddress(TIMESTAMP.id);
  for (const address of [own, partAddress(own, "name")]) {
    await clickPart(page, SMALL.map, address);
    expect(await selection(page)).toEqual([TIMESTAMP]);
  }
  // The line's lower piece, below the name label (its upper piece runs past `phrase`'s line),
  // 1.5 into its first dash: the line is dashed 3 3 from its top, and a gap takes no click.
  const lower = element(page, SMALL.map, partAddress(own, "line")).last();
  const box = await lower.boundingBox();
  if (box === null) throw new Error("the line's lower piece is not displayed");
  await page.mouse.click(Math.round(box.x + box.width / 2), Math.round(box.y + 1.5));
  expect(await selection(page)).toEqual([TIMESTAMP]);
  await expect(timestampTab(page)).toHaveAttribute("aria-selected", "true");
  const shown = await panel(page, "Timestamp");
  await expect(shown.getByLabel("Name", { exact: true })).toHaveValue("Four");
  await expect(shown.getByLabel("coordinate of Melody", { exact: true })).toHaveValue("4");
  await expect(shown.getByRole("button", { name: "Delete", exact: true })).toBeEnabled();
  await hover(page, MELODY.start + 200, MELODY.y);
  await expect(flag(page)).toHaveCount(0);
  await expect(marks(page, "hover")).toHaveCount(0);
});
