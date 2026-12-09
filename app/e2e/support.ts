/**
 * Shared helpers of the end-to-end suite: open a fixture workspace and an
 * editor through the test hook, read the store's view, journal and open
 * session, convert between canvas units and screen pixels, aim at a band,
 * and drive pointer gestures in steps. Every wait waits on state, never on
 * time.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import type { Download, Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import type { Viewport } from "../packages/arranger/src/focus.ts";
import type {
  Address,
  Command,
  CommandError,
  ElementAddress,
  OpenEditor,
} from "../packages/core/src/index.ts";
import {
  addressKey,
  idAddress,
  isLoadError,
  partAddress,
  readWorkspace,
  TITLE_ADDRESS,
} from "../packages/core/src/index.ts";
import type { HookBand, HookBox, TestHook } from "../packages/editor/src/testHook.ts";
import { drawingOf } from "../packages/writers/src/index.ts";
import { FONT_METRICS, manifestFixture } from "./schema.ts";

export type { HookBand, HookBox } from "../packages/editor/src/testHook.ts";
export type { Handle, ResizeMode } from "../packages/writers/src/index.ts";
export type { Viewport };

declare global {
  /**
   * The editor's test hook. Every page the specs open is the test build, whose
   * hook is installed before `open` returns, so the specs read it as always
   * present: `window` is `Window & typeof globalThis`, and this declaration
   * makes the editor's optional `Window.__tilie` required in that intersection.
   */
  var __tilie: TestHook;
}

/** A band as the specs compare it: what the drawing decides, without where the screen shows it. */
export type BandRecord = Pick<HookBand, "address" | "facet" | "level" | "elements">;

/** A block's placement as the store holds it. */
export interface Placement {
  readonly x: number;
  readonly y: number;
  readonly index: string;
  readonly scale: number;
  readonly length: number;
  readonly spacing: number;
  readonly margin: number;
  readonly width: number | null;
  readonly height: number | null;
}

export type FixtureName = "small" | "groups" | "bundles" | "many-groups" | "grid-300" | "grid-900";

export function fixtureText(name: FixtureName): string {
  return readFileSync(path.join(import.meta.dirname, "fixtures", `${name}.tle.json`), "utf8");
}

/** The ids of `small`'s blocks, in the order they were added (their index order). */
export const SMALL = {
  bare: "bare000000",
  nested: "nested0000",
  map: "map0000000",
  flow: "flow000000",
  styled: "styled0000",
} as const;

/** The ids of `groups`' blocks, one manifest of one group each, in the order they were added. */
export const GROUPS = {
  child: "gchild0000",
  grandchild: "ggrand0000",
  mixed: "gmixed0000",
  styled: "gstyled000",
} as const;

/** The ids of `bundles`' blocks, one named manifest each, in the order they were added. */
export const BUNDLES = {
  mixed: "bmixed0000",
  shared: "bshared000",
  ungrouped: "bungroup00",
  /** `bundle_shared_member`: the timeline `t` is a member of `g1` and of `g2`. */
  twoGroups: "btwogroups",
} as const;

/** The block ids of `small` in index order. */
export const SMALL_ORDER = [SMALL.bare, SMALL.nested, SMALL.map, SMALL.flow, SMALL.styled];

/**
 * The journal length right after a fixture is opened: one `add` per block;
 * `many-groups` journals its block, its two roots and its twelve groups.
 */
export const OPENED_JOURNAL = {
  small: 5,
  groups: 4,
  bundles: 4,
  "many-groups": 15,
  "grid-300": 300,
  "grid-900": 900,
} as const;

/**
 * Open the editor, load a fixture through the hook and wait until the
 * store holds every block of the file.
 */
export async function open(page: Page, name: FixtureName): Promise<void> {
  await page.goto("/");
  await page.waitForFunction(() => window.__tilie !== undefined);
  await page.evaluate((text) => window.__tilie.load(text), fixtureText(name));
  await expect
    .poll(() => page.evaluate(() => window.__tilie.store().journal.length))
    .toBe(OPENED_JOURNAL[name]);
}

/**
 * Take the fallback path for files on every page `page` loads from now on:
 * without the pickers the editor reads a file through a file input and
 * writes one as a download, as every engine allows.
 */
export async function withoutPickers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
}

/** Choose `label` in the File menu. */
export async function chooseItem(page: Page, label: string): Promise<void> {
  await page.getByRole("button", { name: "File" }).click();
  await page.getByRole("menuitem", { name: label }).click();
}

/** Choose `label` in the File menu and answer the file chooser with `name` holding `text`. */
export async function pick(page: Page, label: string, name: string, text: string): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await chooseItem(page, label);
  await (await chooser).setFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) });
}

/** A finished download's suggested file name and its text. */
export async function downloaded(download: Promise<Download>): Promise<[string, string]> {
  const done = await download;
  return [done.suggestedFilename(), readFileSync(await done.path(), "utf8")];
}

/** Set the viewport and wait until the canvas reports it. */
export async function setViewport(page: Page, viewport: Viewport): Promise<void> {
  await page.evaluate((v) => window.__tilie.setViewport(v), viewport);
  await expect.poll(() => viewportOf(page)).toEqual(viewport);
}

/**
 * Whether the page's user agent names a Mac, as Svelte Flow's `isMacOs` tests it (WebKit's
 * does, as Playwright drives it): there Svelte Flow takes a wheel with Ctrl for a trackpad
 * pinch, its zoom ten times a wheel's.
 */
export function macUserAgent(page: Page): Promise<boolean> {
  return page.evaluate(() => navigator.userAgent.indexOf("Mac") >= 0);
}

export function viewportOf(page: Page): Promise<Viewport> {
  return page.evaluate(() => {
    const { x, y, zoom } = window.__tilie.viewport();
    return { x, y, zoom };
  });
}

export function node(page: Page, id: string): Locator {
  return page.locator(`.svelte-flow__node[data-id=${cssString(id)}]`);
}

/** Block `block`'s node transform, as the browser computes it (a `matrix(…)`). */
export function nodeTransform(page: Page, block: string): Promise<string> {
  return node(page, block).evaluate((item) => getComputedStyle(item).transform);
}

/**
 * The transform placing a node at `(x, y)`, as this browser computes it: a
 * probe element given `translate(<x>px, <y>px)`, its computed `matrix(…)`.
 * Each engine prints a length to its own precision (Chromium and Firefox to
 * six significant digits, WebKit to six decimals), so a node's transform is
 * compared with the engine's own spelling of the exact position; and a
 * computed value, since WebKit spells one specified transform two ways
 * (`translate(0px)` where the style attribute was parsed, `translate(0px,
 * 0px)` where the property was set).
 */
export function placedAt(page: Page, x: number, y: number): Promise<string> {
  return page.evaluate(
    ([left, top]) => {
      const probe = document.createElement("div");
      probe.style.position = "absolute";
      probe.style.visibility = "hidden";
      probe.style.transform = `translate(${left}px, ${top}px)`;
      document.body.append(probe);
      const computed = getComputedStyle(probe).transform;
      probe.remove();
      return computed;
    },
    [x, y],
  );
}

/**
 * Open the editor without the file pickers and import the schema package's
 * manifest fixture `name` (a path below its fixtures folder, without
 * `.yaml`) through Import manifest…; the new block's ID.
 */
export async function importFixture(page: Page, name: string): Promise<string> {
  await withoutPickers(page);
  await page.goto("/");
  await page.waitForFunction(() => window.__tilie !== undefined);
  const file = `${name.slice(name.indexOf("/") + 1)}.yaml`;
  await pick(page, "Import manifest…", file, manifestFixture(name));
  await expect.poll(() => journalLength(page)).toBe(1);
  const [block] = await page.evaluate(() => Object.keys(window.__tilie.store().view.blocks));
  if (block === undefined) throw new Error("the import added no block");
  return block;
}

/**
 * A CSS string holding `value` exactly, in double quotes: a backslash and a
 * double quote are escaped. IDs hold no control characters, so nothing else
 * needs escaping.
 */
function cssString(value: string): string {
  return `"${value.replace(/[\\"]/g, (character) => `\\${character}`)}"`;
}

/** The three attributes a drawn element's address is written with, in their order. */
const ADDRESS_ATTRIBUTES = [
  ["data-id", "id"],
  ["data-facet", "facet"],
  ["data-part", "part"],
] as const;

/**
 * Any element of a block's drawing that carries an address. Svelte Flow's
 * node carries a `data-id` of its own, the block's ID, so the selector stays
 * inside the block's drawing.
 */
export const ADDRESSED = ADDRESS_ATTRIBUTES.map(
  ([attribute]) => `.tilie-block svg [${attribute}]`,
).join(", ");

/**
 * The selector of the drawn elements carrying exactly `address`: each of
 * `data-id`, `data-facet` and `data-part` (the part words joined by one
 * space) equal to the address's member when it has one, and absent when it
 * has none, so `{id: "score"}` never matches `{id: "score", part: ["card"]}`.
 * It names no ancestor; a locator below a node scopes it with
 * `.tilie-block svg`.
 */
export function addressSelector(address: ElementAddress): string {
  const values = { id: address.id, facet: address.facet, part: address.part?.join(" ") };
  return ADDRESS_ATTRIBUTES.map(([attribute, member]) => {
    const value = values[member];
    return value === undefined ? `:not([${attribute}])` : `[${attribute}=${cssString(value)}]`;
  }).join("");
}

/** The selector of the marks over the element `address`: `data-marks` its `addressKey`. */
export function marksSelector(address: ElementAddress): string {
  const key = addressKey(address).replace(/[\\']/g, (character) => `\\${character}`);
  return `[data-marks='${key}']`;
}

/**
 * The drawn element `address` inside block `block`: every SVG part carrying
 * its address (a timeline is its line, its start dot and its end marker).
 */
export function element(page: Page, block: string, address: ElementAddress): Locator {
  return node(page, block).locator(`.tilie-block svg ${addressSelector(address)}`);
}

/** The first part of a drawn element, the one a click or a drag aims at. */
export function part(page: Page, block: string, address: ElementAddress): Locator {
  return element(page, block, address).first();
}

/**
 * The screen point at the centre of a drawn element's first part, each
 * coordinate rounded to a whole pixel: Firefox and WebKit receive a
 * fractional pointer position floored, which can miss a one-pixel line. The
 * whole number nearest the centre lies inside the part whenever any does;
 * a part under a pixel wide may hold none, and the point then lies at most
 * half a pixel off its centre. The box is the page's own client rectangle:
 * WebKit reports a selected label's box elsewhere to Playwright's
 * `boundingBox`. A horizontal line has a box of zero height, which
 * Playwright's actionability checks count as invisible, so clicks aim at
 * this point with the mouse.
 */
export async function partCentre(
  page: Page,
  block: string,
  address: ElementAddress,
): Promise<{ x: number; y: number }> {
  const box = await part(page, block, address).evaluate((drawn) => {
    const { x, y, width, height } = drawn.getBoundingClientRect();
    return drawn.getClientRects().length === 0 ? null : { x, y, width, height };
  });
  if (box === null) throw new Error(`${addressKey({ block, ...address })} is not displayed`);
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

/** Click a drawn element, with Shift when `additive`. */
export async function clickPart(
  page: Page,
  block: string,
  address: ElementAddress,
  additive = false,
) {
  const { x, y } = await partCentre(page, block, address);
  if (additive) await page.keyboard.down("Shift");
  await page.mouse.click(x, y);
  if (additive) await page.keyboard.up("Shift");
}

/**
 * What shows a mark, by the mark: the selection glows on a selected part
 * itself (`data-selected`) and, on a selected frame or card, as an overlay
 * copying the box's outline; the hover is an overlay only; a part going
 * with the selection on Delete carries `data-affected`. An overlay names
 * the element it marks in `data-marks` (its `addressKey`), a part carries
 * its own address in `data-id`, `data-facet` and `data-part`. Band marks
 * (`data-box="band"`) are counted by `bandMarks`, not here.
 */
const MARKED = {
  selection: '[data-selected], .tilie-mark[data-mark="selection"]:not([data-box="band"])',
  hover: '.tilie-mark[data-mark="hover"]:not([data-box="band"])',
  affected: "[data-affected]",
} as const;

export type Mark = keyof typeof MARKED;

/** A part or overlay showing a mark: its block and the `addressKey` of the element it shows. */
export interface Marked {
  readonly block: string;
  readonly marks: string;
}

/** What `marked` gives for the element `address` of block `block`. */
export function markOf(block: string, address: ElementAddress): Marked {
  return { block, marks: addressKey(address) };
}

/** A shown part or overlay as read in the page: an overlay's key, or a part's address. */
interface ShownItem {
  readonly block: string | null;
  readonly marks: string | null;
  readonly address: ElementAddress;
}

/** Every part or overlay matching `selector`, in DOM order, as `ShownItem`s. */
function shownItems(page: Page, selector: string): Promise<ShownItem[]> {
  return page.locator(selector).evaluateAll((items) =>
    items.map((item) => {
      const id = item.getAttribute("data-id") ?? undefined;
      const facet = item.getAttribute("data-facet") ?? undefined;
      const part = item.getAttribute("data-part")?.split(" ");
      return {
        block: item.closest(".svelte-flow__node")?.getAttribute("data-id") ?? null,
        marks: item.getAttribute("data-marks"),
        address: { id, facet, part } as ElementAddress,
      };
    }),
  );
}

/** The key of the element a shown item shows. */
function shownKey(item: ShownItem): string {
  return item.marks ?? addressKey(item.address);
}

/** Every part or overlay showing `mark`, in DOM order. */
export async function marked(page: Page, mark: Mark): Promise<Marked[]> {
  return (await shownItems(page, MARKED[mark])).map((item) => ({
    block: item.block ?? "",
    marks: shownKey(item),
  }));
}

/**
 * The distinct keys (`addressKey`) of the element addresses showing the
 * selection's mark, without their block, sorted.
 */
export async function selectedAddresses(page: Page): Promise<string[]> {
  return [...new Set((await shownItems(page, MARKED.selection)).map(shownKey))].sort();
}

/** The distinct keys (`addressKey`) of `addresses`, sorted: what `selectedAddresses` and `bandMarks` compare with. */
export function keysOf(addresses: readonly ElementAddress[]): string[] {
  return [...new Set(addresses.map((address) => addressKey(address)))].sort();
}

/** `addresses` sorted by their keys, as `selection` gives a selection. */
export function byKey<A extends Address>(addresses: readonly A[]): A[] {
  return [...addresses].sort((a, b) => {
    const left = addressKey(a);
    const right = addressKey(b);
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

/** The ids of the nodes Svelte Flow shows as selected (class `selected`), sorted. */
export function selectedNodes(page: Page): Promise<string[]> {
  return page
    .locator(".svelte-flow__node.selected")
    .evaluateAll((items) => items.map((item) => item.getAttribute("data-id") ?? "").sort());
}

export function placement(page: Page, id: string): Promise<Placement> {
  return page.evaluate((block) => {
    const found = window.__tilie.store().view.blocks[block];
    if (found === undefined) throw new Error(`block ${block} is missing`);
    const { x, y, index, scale, length, spacing, margin, width, height } = found;
    return { x, y, index, scale, length, spacing, margin, width, height };
  }, id);
}

/** The ids of every block, in index order (the z-order, back to front). */
export function blockOrder(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Object.values(window.__tilie.store().view.blocks)
      .sort((a, b) => (a.index < b.index ? -1 : a.index > b.index ? 1 : 0))
      .map((block) => block.id),
  );
}

export function journalLength(page: Page): Promise<number> {
  return page.evaluate(() => window.__tilie.store().journal.length);
}

/**
 * The commands journalled from entry `from` on, each of which must be a
 * command entry (a closed editor's session entry throws). Only `set` and
 * `remove` commands are returned whole; an `add` carries a manifest whose
 * numbers do not survive the trip out of the page, so it is reduced to its
 * type.
 */
export function commandsFrom(page: Page, from: number): Promise<Command[]> {
  return page.evaluate(
    (start) =>
      window.__tilie
        .store()
        .journal.slice(start)
        .map((entry, at) => {
          if (!("command" in entry)) throw new Error(`journal entry ${start + at} is a session`);
          const { command } = entry;
          return command.type === "set" || command.type === "remove"
            ? (JSON.parse(JSON.stringify(command)) as Command)
            : ({ type: command.type } as Command);
        }),
    from,
  );
}

/** The open editors, outermost first, each as `{target, kind}`. */
export function editing(page: Page): Promise<Pick<OpenEditor, "target" | "kind">[]> {
  return page.evaluate(() =>
    window.__tilie.editing().map(({ target, kind }) => ({ target, kind })),
  );
}

/**
 * Open the editor of `address` through the hook, wait until the canvas has
 * moved away from the viewport it was opened at, and set the viewport to
 * `view`, so that pointer positions count from a known viewport.
 */
export async function enter(page: Page, address: Address, view: Viewport): Promise<void> {
  const before = await viewportOf(page);
  const open = (await editing(page)).length;
  expect(await page.evaluate((target) => window.__tilie.open(target), address)).toBeNull();
  expect((await editing(page)).length).toBe(open + 1);
  await expect.poll(() => viewportOf(page)).not.toEqual(before);
  await setViewport(page, view);
}

/** The JSON text of a member of the store, read in the page (a `bigint` written as its digits). */
export function storeText(page: Page, member: "view" | "journal" | "sessions"): Promise<string> {
  return page.evaluate(
    (name) =>
      JSON.stringify(window.__tilie.store()[name], (_, value) =>
        typeof value === "bigint" ? value.toString() : value,
      ),
    member,
  );
}

/** How many entries the open editor's session holds; the journal's with no editor open. */
export function entriesLength(page: Page): Promise<number> {
  return page.evaluate(() => window.__tilie.store().entries.length);
}

/**
 * The commands of the open editor's session from entry `from` on, as JSON
 * (a `bigint` written as its digits); a closed session's entry is `null`.
 */
export function entryCommands(page: Page, from: number): Promise<unknown[]> {
  return page.evaluate(
    (start) =>
      window.__tilie
        .store()
        .entries.slice(start)
        .map((entry) =>
          "command" in entry
            ? JSON.parse(
                JSON.stringify(entry.command, (_key, value) =>
                  typeof value === "bigint" ? value.toString() : value,
                ),
              )
            : null,
        ),
    from,
  );
}

/**
 * The command of the newest entry of the open editor's session (of the
 * journal with no editor open), as JSON; `null` when there is none or it is
 * a closed session.
 */
/**
 * The newest command of the innermost level apart from the IDs the store
 * gave what it created (its `ids`, minted in the page, so random): `ids` is
 * `[]` for a command that created nothing. A spec names a minted element by
 * these, never by a literal.
 */
export async function newestMinted(page: Page): Promise<{ command: unknown; ids: string[] }> {
  const newest = (await newestCommand(page)) as { readonly ids?: string[] } | null;
  if (newest === null) throw new Error("no command was journaled");
  const { ids = [], ...command } = newest;
  return { command, ids };
}

export function newestCommand(page: Page): Promise<unknown> {
  return page.evaluate(() => {
    const entry = window.__tilie.store().entries.at(-1);
    return entry === undefined || !("command" in entry)
      ? null
      : JSON.parse(JSON.stringify(entry.command));
  });
}

/** Dispatch `command` through the hook's store; its refusal or `null`. */
export function dispatch(page: Page, command: unknown): Promise<CommandError | null> {
  return page.evaluate((sent) => window.__tilie.store().dispatchUnknown(sent), command);
}

/**
 * The `graphical.order` of block `id`'s stored manifest, as JSON: the
 * groups' display orders and the timelines' band orders, `null` without one.
 */
export function graphicalOrder(page: Page, id: string): Promise<unknown> {
  return page.evaluate((block) => {
    const found = window.__tilie.store().view.blocks[block];
    if (found === undefined) throw new Error(`block ${block} is missing`);
    return JSON.parse(JSON.stringify(found.manifest.graphical?.order ?? null));
  }, id);
}

/**
 * The message bar's cards at `level` (`info`, `warning` or `error`), oldest
 * first: each card's level word, text, details, problems and Dismiss button.
 */
export function messagesAt(page: Page, level: "info" | "warning" | "error"): Locator {
  return page.locator(`[data-testid="message"][data-level="${level}"]`);
}

/** The texts of the message bar's cards at `level`, oldest first (`messagesAt`). */
export function messageTexts(page: Page, level: "info" | "warning" | "error"): Locator {
  return messagesAt(page, level).getByRole("paragraph");
}

/** The arranger, the canvas's root element: focused, it takes the canvas's keys. */
export function arranger(page: Page): Locator {
  return page.locator('[role="application"][aria-label="Arranger"]');
}

/**
 * The pane the canvas's drawings are fitted to: the arranger's size in pixels
 * now. The canvas narrowed or widened by the drawer settles its pane at this
 * size `PANE_SETTLE` later, so a value read from the page waits for the
 * drawing at it.
 */
export async function paneOf(
  page: Page,
): Promise<{ readonly view: { readonly width: number; readonly height: number } }> {
  const view = await arranger(page).evaluate((element) => ({
    width: element.clientWidth,
    height: element.clientHeight,
  }));
  return { view };
}

/**
 * Wait until block `block` is drawn at the canvas's pane as it stands now:
 * its `<svg>`'s `viewBox` is the size the arranger's drawing code gives the
 * stored block at the arranger's size (`paneOf`). The drawer opening or
 * closing changes that size at once, and the pane settles at it
 * `PANE_SETTLE` later; a block whose ancestor cards are elided at the
 * automatic proportion is then drawn again at another width. A box measured
 * after this wait is the settled drawing's, never the one before it.
 */
export async function settledDrawing(page: Page, block: string): Promise<void> {
  const workspace = readWorkspace(await page.evaluate(() => window.__tilie.text()));
  if (isLoadError(workspace)) throw new Error("the workspace is refused");
  const found = workspace.view.blocks[block];
  if (found === undefined) throw new Error(`block ${block} is missing`);
  const drawing = drawingOf(
    found,
    workspace.view.graphical,
    FONT_METRICS,
    undefined,
    await paneOf(page),
  );
  await expect(node(page, block).locator(".tilie-block > svg")).toHaveAttribute(
    "viewBox",
    `0 0 ${drawing.width} ${drawing.height}`,
  );
}

/** Select `addresses` through the hook. */
export function select(page: Page, addresses: readonly Address[]): Promise<void> {
  return page.evaluate((chosen) => window.__tilie.select(chosen), [...addresses]);
}

/**
 * Close the innermost editor through the hook, as Done does, and wait until
 * it is closed; with `view`, also until the canvas is back at that
 * viewport, the one the editor was opened at.
 */
export async function done(page: Page, view?: Viewport): Promise<void> {
  const open = (await editing(page)).length;
  await page.evaluate(() => window.__tilie.done());
  await expect.poll(async () => (await editing(page)).length).toBe(open - 1);
  if (view !== undefined) await expect.poll(() => viewportOf(page)).toEqual(view);
}

/** The inspector's tab list. */
export function tabs(page: Page): Locator {
  return page.getByRole("tablist", { name: "Inspector sections" });
}

/** The inspector's tabs: the selection tab, named for what it shows, then the eight others. */
export type TabName =
  | "Arranger"
  | "Bundle"
  | "Group"
  | "Timeline"
  | "Band"
  | "Element"
  | "Selection"
  | "Properties"
  | "Regions"
  | "Metadata"
  | "Manifest"
  | "Journal"
  | "Timestamp"
  | "Matchstamp"
  | "Elisions";

/** The inspector's tab `name`. */
export function tab(page: Page, name: TabName): Locator {
  return tabs(page).getByRole("tab", { name, exact: true });
}

/**
 * The panel tab `name` controls, found through the tab's `aria-controls`
 * (the ids are the instance's own). Only the shown panel holds content, so
 * an assertion on what a panel holds chooses its tab first.
 */
export async function panel(page: Page, name: TabName): Promise<Locator> {
  const id = await tab(page, name).getAttribute("aria-controls");
  if (id === null) throw new Error(`the ${name} tab controls no panel`);
  return page.locator(`[id="${id}"]`);
}

/** The selection tab's title line, in the panel tab `word` controls: the word of what it shows, then its name. */
export async function titleLine(page: Page, word: TabName): Promise<Locator> {
  return (await panel(page, word)).getByTestId("selection-title");
}

/** The inspector drawer. */
export function drawer(page: Page): Locator {
  return page.getByTestId("inspector");
}

/** The properties form's field `name`, by its exact label. */
export function field(page: Page, name: string): Locator {
  return page.getByLabel(name, { exact: true });
}

/** What the inspector shows, named beside its heading. */
export function subject(page: Page): Locator {
  return page.getByTestId("inspector-subject");
}

/** The selection, sorted by key (`byKey`), so comparisons ignore the order of additions. */
export async function selection(page: Page): Promise<Address[]> {
  return byKey(await page.evaluate(() => window.__tilie.selection()));
}

/** The pane: the element whose top-left corner is the viewport's origin. */
export function pane(page: Page): Locator {
  return page.locator(".svelte-flow");
}

/** The screen point of canvas point `(x, y)` under the current viewport. */
export async function toScreen(
  page: Page,
  x: number,
  y: number,
): Promise<{ x: number; y: number }> {
  const box = await pane(page).boundingBox();
  if (box === null) throw new Error("the canvas is not displayed");
  const view = await viewportOf(page);
  return { x: box.x + view.x + x * view.zoom, y: box.y + view.y + y * view.zoom };
}

/** The canvas point of screen point `(x, y)` under the current viewport, `toScreen` inverted. */
export async function toCanvas(
  page: Page,
  x: number,
  y: number,
): Promise<{ x: number; y: number }> {
  const box = await pane(page).boundingBox();
  if (box === null) throw new Error("the canvas is not displayed");
  const view = await viewportOf(page);
  return { x: (x - box.x - view.x) / view.zoom, y: (y - box.y - view.y) / view.zoom };
}

/**
 * A whole-pixel screen point on block `id`'s card, away from everything
 * drawn on it: the element hit there and at the eight points `clearance` px
 * around it is a card of that block (the hook's `boxes`), found by hit-testing a
 * raster of points across the node (tenths down, twentieths across), and
 * when none of them is clear, every second pixel. A press there selects
 * that card; a drag from there moves the block.
 */
export function cardPoint(
  page: Page,
  id: string,
  clearance = 6,
): Promise<{ x: number; y: number }> {
  return boxPoint(page, id, null, clearance);
}

/**
 * A whole-pixel screen point on the drawn box `address` in block `id` (a
 * group's frame, `{id: G}`, or a card, `{id: T, part: ["card"]}`), away from
 * what lies on it, found as `cardPoint` finds a card: the element hit there
 * and at the eight points `clearance` px around it carries the address
 * `address`. A press there selects that box.
 */
export function framePoint(
  page: Page,
  id: string,
  address: ElementAddress,
  clearance = 6,
): Promise<{ x: number; y: number }> {
  return boxPoint(page, id, address, clearance);
}

/** The containers of block `block`'s drawing, as the hook reads them from the drawing's records. */
export function boxesOf(page: Page, block: string): Promise<HookBox[]> {
  return page.evaluate((id) => window.__tilie.boxes(id), block);
}

/** The addresses of block `block`'s cards, in the drawing's box order (a card per record). */
export async function cardsOf(page: Page, block: string): Promise<ElementAddress[]> {
  return (await boxesOf(page, block)).flatMap(({ kind, address }) =>
    kind === "card" ? [address] : [],
  );
}

/** The selector of any card of block `block`, or `null` when it draws none. */
async function cardsSelector(page: Page, block: string): Promise<string | null> {
  const cards = await cardsOf(page, block);
  return cards.length === 0 ? null : cards.map(addressSelector).join(", ");
}

/** The selector of any frame or card of block `block`, or `null` when it draws none. */
async function framesAndCardsSelector(page: Page, block: string): Promise<string | null> {
  const boxes = (await boxesOf(page, block)).flatMap(({ kind, address }) =>
    kind === "card" || kind === "frame" ? [address] : [],
  );
  return boxes.length === 0 ? null : boxes.map(addressSelector).join(", ");
}

/** A drawn element of a block's node: its address, and whether it lies outside the edited element. */
export interface Drawn {
  readonly address: ElementAddress;
  readonly outside: boolean;
}

/**
 * The drawn elements of block `block`'s node, in DOM order, that show its
 * structure: a frame or a card (the hook's `boxes`), a frame's title
 * (core's `partAddress`), a line (the address `{id: T}` of a timeline of
 * the block's manifest, at any depth) and the manifest's title
 * (`TITLE_ADDRESS`).
 */
export async function structure(page: Page, block: string): Promise<Drawn[]> {
  const [drawn, boxes, timelines] = await Promise.all([
    node(page, block)
      .locator(ADDRESSED)
      .evaluateAll((items) =>
        items.map((item) => ({
          address: {
            id: item.getAttribute("data-id") ?? undefined,
            facet: item.getAttribute("data-facet") ?? undefined,
            part: item.getAttribute("data-part")?.split(" "),
          } as ElementAddress,
          outside: item.hasAttribute("data-outside"),
        })),
      ),
    boxesOf(page, block),
    page.evaluate((id) => {
      const found = window.__tilie.store().view.blocks[id];
      if (found === undefined) throw new Error(`block ${id} is missing`);
      type Line = { readonly id: string; readonly children: readonly Line[] };
      const ids = (lines: readonly Line[]): string[] =>
        lines.flatMap((line) => [line.id, ...ids(line.children)]);
      return ids(found.manifest.timelines);
    }, block),
  ]);
  const shown = new Set([
    addressKey(TITLE_ADDRESS),
    ...timelines.map((id) => addressKey({ id })),
    ...boxes.flatMap(({ kind, address }) => {
      if (kind === "frame" && address.id !== undefined) {
        return [addressKey(address), addressKey(partAddress(idAddress(address.id), "name"))];
      }
      return kind === "card" ? [addressKey(address)] : [];
    }),
  ]);
  return drawn.filter(({ address }) => shown.has(addressKey(address)));
}

/** A point whose hit, there and `clearance` px around, is the box `address`, or any card for `null`. */
async function boxPoint(
  page: Page,
  id: string,
  address: ElementAddress | null,
  clearance: number,
): Promise<{ x: number; y: number }> {
  const box = await node(page, id).boundingBox();
  if (box === null) throw new Error(`block ${id} is not displayed`);
  // Any card is read from the hook; a named box needs none, so a page without the hook can aim at it.
  const wanted = address === null ? await cardsSelector(page, id) : addressSelector(address);
  const found =
    wanted === null
      ? null
      : await page.evaluate(
          ({ block, addressed, wanted, clearance, left, top, width, height }) => {
            // The box at a point and at the points `clearance` px around it, so neither
            // pixel rounding nor a finger's contact area reaches another drawn element.
            const inside = (x: number, y: number) => {
              const hit = document.elementFromPoint(x, y);
              const at = hit?.closest(addressed);
              return (
                hit?.closest(".svelte-flow__node")?.getAttribute("data-id") === block &&
                at != null &&
                at.matches(wanted)
              );
            };
            const around = [-clearance, 0, clearance];
            const clear = (x: number, y: number) =>
              around.every((dx) => around.every((dy) => inside(x + dx, y + dy)));
            for (let fy = 0.1; fy < 1; fy += 0.1) {
              for (let fx = 0.05; fx < 1; fx += 0.05) {
                const x = Math.round(left + width * fx);
                const y = Math.round(top + height * fy);
                if (clear(x, y)) return { x, y };
              }
            }
            // A box clear only in a strip between the raster's rows or columns (a
            // frame's title row): every second pixel, rows from the top.
            for (let y = Math.ceil(top); y <= top + height; y += 2) {
              for (let x = Math.ceil(left); x <= left + width; x += 2) {
                if (clear(x, y)) return { x, y };
              }
            }
            return null;
          },
          {
            block: id,
            addressed: ADDRESSED,
            wanted,
            clearance,
            left: box.x,
            top: box.y,
            width: box.width,
            height: box.height,
          },
        );
  if (found === null) {
    const what = address === null ? "its card" : addressKey(address);
    throw new Error(`block ${id} shows no point on ${what}`);
  }
  return found;
}

/**
 * A whole-pixel screen point on block `id`'s margin, the block's own
 * background outside every card: inside its node, on no drawn element and
 * with none at the eight points 1 px around it. The margin is `P` = 8 canvas
 * units wide, so the points are searched pixel by pixel, rows from the
 * node's vertical centre outwards, each from the left. A click there selects
 * the block.
 */
export async function marginPoint(page: Page, id: string): Promise<{ x: number; y: number }> {
  const box = await node(page, id).boundingBox();
  if (box === null) throw new Error(`block ${id} is not displayed`);
  const found = await page.evaluate(
    ({ block, addressed, left, top, width, height }) => {
      const margin = (x: number, y: number) => {
        const hit = document.elementFromPoint(x, y);
        return (
          hit?.closest(".svelte-flow__node")?.getAttribute("data-id") === block &&
          hit?.closest(addressed) === null
        );
      };
      const around = [-1, 0, 1];
      const x0 = Math.ceil(left) + 1;
      const x1 = Math.floor(left + width) - 2;
      const y0 = Math.ceil(top) + 1;
      const y1 = Math.floor(top + height) - 2;
      const centre = Math.round(top + height / 2);
      for (let step = 0; step <= y1 - y0 + 1; step += 1) {
        for (const y of step === 0 ? [centre] : [centre - step, centre + step]) {
          if (y < y0 || y > y1) continue;
          for (let x = x0; x <= x1; x += 1) {
            if (around.every((dx) => around.every((dy) => margin(x + dx, y + dy)))) {
              return { x, y };
            }
          }
        }
      }
      return null;
    },
    {
      block: id,
      addressed: ADDRESSED,
      left: box.x,
      top: box.y,
      width: box.width,
      height: box.height,
    },
  );
  if (found === null) throw new Error(`block ${id} shows no point on its margin`);
  return found;
}

/** The screen point of canvas point `(x, y)`, which must hit the empty pane itself. */
export async function emptyPoint(
  page: Page,
  x: number,
  y: number,
): Promise<{ x: number; y: number }> {
  const point = await toScreen(page, x, y);
  const empty = await page.evaluate(
    ({ x: px, y: py }) =>
      document.elementFromPoint(px, py)?.classList.contains("svelte-flow__pane") === true,
    point,
  );
  if (!empty) throw new Error(`canvas point (${x}, ${y}) is not on the empty pane`);
  return point;
}

/** Press at `from`, move by `(dx, dy)` in `steps` pointer moves, and keep the button down. */
export async function dragStart(
  page: Page,
  from: { x: number; y: number },
  dx: number,
  dy: number,
  steps = 10,
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps });
}

/**
 * The lead-in of a node drag. Svelte Flow starts moving a node once the
 * pointer has travelled past its drag threshold (1 px) and measures the
 * displacement from the pointer's position at that moment, so the first move
 * of a gesture never moves the node. A node drag therefore first crosses the
 * threshold with a move of `LEAD_IN` px to the right and then travels exactly
 * `(dx, dy)` from there.
 */
export const LEAD_IN = 2;

/** Press on a node at `from`, cross the drag threshold, move by `(dx, dy)`, keep the button down. */
export async function nodeDragStart(
  page: Page,
  from: { x: number; y: number },
  dx: number,
  dy: number,
  steps = 10,
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + LEAD_IN, from.y);
  await page.mouse.move(from.x + LEAD_IN + dx, from.y + dy, { steps });
}

/** A whole mouse drag from `from` by `(dx, dy)` in `steps` moves. */
export async function drag(
  page: Page,
  from: { x: number; y: number },
  dx: number,
  dy: number,
  steps = 10,
): Promise<void> {
  await dragStart(page, from, dx, dy, steps);
  await page.mouse.up();
}

/** Drag block `id` by `(dx, dy)` screen pixels from a point on its card (a drag from anywhere moves the block). */
export async function dragBlock(page: Page, id: string, dx: number, dy: number, steps = 10) {
  await nodeDragStart(page, await cardPoint(page, id), dx, dy, steps);
  await page.mouse.up();
}

/** Resolve after the browser has rendered two more frames. */
export function frames(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
}

/** The bands of `timeline` drawn in block `block`, in the hook's order, as specs compare them. */
export function bandsOf(page: Page, block: string, timeline: string): Promise<BandRecord[]> {
  return page.evaluate(
    ({ id, of }) =>
      window.__tilie
        .bands(id)
        .filter((band) => band.timeline === of)
        .map(({ address, facet, level, elements }) => ({ address, facet, level, elements })),
    { id: block, of: timeline },
  );
}

/** Band `address` of block `block` as the hook reports it, its line and rectangle included. */
export async function bandOf(
  page: Page,
  block: string,
  address: ElementAddress,
): Promise<HookBand> {
  const key = addressKey(address);
  const bands = await page.evaluate((id) => window.__tilie.bands(id), block);
  const found = bands.find((band) => addressKey(band.address) === key);
  if (found === undefined) throw new Error(`block ${block} draws no band ${key}`);
  return found;
}

/** The client ordinate of a band's middle: its position among its timeline's visible entries. */
export function middleOf(band: HookBand): number {
  return band.rect.y + band.rect.height / 2;
}

/** The keys (`data-marks`, compared with `keysOf`) of the band marks in block `id`'s node, sorted. */
export function bandMarks(page: Page, id: string): Promise<string[]> {
  return node(page, id)
    .locator('.tilie-mark[data-box="band"]')
    .evaluateAll((marks) => marks.map((mark) => mark.getAttribute("data-marks") ?? "").sort());
}

/**
 * Centre band `address` of block `block` in the pane at `zoom`, the
 * viewport's offset rounded to whole pixels, and wait until the canvas
 * reports it; the viewport set.
 */
export async function focusBand(
  page: Page,
  block: string,
  address: ElementAddress,
  zoom: number,
): Promise<Viewport> {
  const { rect } = await bandOf(page, block, address);
  const centre = await toCanvas(page, rect.x + rect.width / 2, rect.y + rect.height / 2);
  const box = await pane(page).boundingBox();
  if (box === null) throw new Error("the canvas is not displayed");
  const view = {
    x: Math.round(box.width / 2 - centre.x * zoom),
    y: Math.round(box.height / 2 - centre.y * zoom),
    zoom,
  };
  await setViewport(page, view);
  return view;
}

/**
 * A whole-pixel screen point inside band `address` of block `block`, at
 * least `clearance` px inside its edges and inside the pane, where the
 * element hit there and at the eight points `clearance` px around it lies in
 * the block's node and carries no address but a card's: the block's
 * background, a card, or a part outside the edited element, which takes no
 * pointer; and no element of the node stacked under it carries an address
 * but a frame's or a card's. A press there meets no drawn element in any
 * editor, also where a card covering one lies outside the editor and lets
 * the press through, so in the band's timeline editor it hits the band.
 * Rows are searched from the band's vertical middle outwards, each pixel by
 * pixel from the left.
 */
export async function bandPoint(
  page: Page,
  block: string,
  address: ElementAddress,
  clearance: number,
): Promise<{ x: number; y: number }> {
  const { rect } = await bandOf(page, block, address);
  const box = await pane(page).boundingBox();
  if (box === null) throw new Error("the canvas is not displayed");
  const cards = await cardsSelector(page, block);
  const boxes = await framesAndCardsSelector(page, block);
  const found = await page.evaluate(
    ({ id, addressed, cards, boxes, clearance, left, top, right, bottom }) => {
      const inNode = (element: Element) =>
        element.closest(".svelte-flow__node")?.getAttribute("data-id") === id;
      const empty = (x: number, y: number) => {
        const [hit, ...under] = document.elementsFromPoint(x, y);
        if (hit === undefined || !inNode(hit)) return false;
        const only = (selector: string | null) => (element: Element) => {
          const at = element.closest(addressed);
          return at === null || (selector !== null && at.matches(selector));
        };
        return only(cards)(hit) && under.filter(inNode).every(only(boxes));
      };
      const around = [-clearance, 0, clearance];
      const clear = (x: number, y: number) =>
        around.every((dx) => around.every((dy) => empty(x + dx, y + dy)));
      const x0 = Math.ceil(left + clearance);
      const x1 = Math.floor(right - clearance);
      const y0 = Math.ceil(top + clearance);
      const y1 = Math.floor(bottom - clearance);
      const middle = Math.min(y1, Math.max(y0, Math.round((top + bottom) / 2)));
      for (let step = 0; step <= y1 - y0; step += 1) {
        for (const y of step === 0 ? [middle] : [middle - step, middle + step]) {
          if (y < y0 || y > y1) continue;
          for (let x = x0; x <= x1; x += 1) if (clear(x, y)) return { x, y };
        }
      }
      return null;
    },
    {
      id: block,
      addressed: ADDRESSED,
      cards,
      boxes,
      clearance,
      left: Math.max(rect.x, box.x),
      top: Math.max(rect.y, box.y),
      right: Math.min(rect.x + rect.width, box.x + box.width),
      bottom: Math.min(rect.y + rect.height, box.y + box.height),
    },
  );
  if (found === null) {
    throw new Error(`band ${addressKey(address)} of ${block} shows no empty point`);
  }
  return found;
}

/**
 * The middle of the client ordinates from `above` to `below`, where a drop
 * must land; throws when the interval is empty, so a release is never aimed
 * at nothing.
 */
export function between(above: number, below: number): number {
  if (!(above < below)) throw new Error(`no room between ${above} and ${below}`);
  return (above + below) / 2;
}

/**
 * The families the canvas declares for drawn text, in fallback order: the
 * bundled DejaVu Sans, then the bundled Noto Music for what DejaVu Sans does
 * not map.
 */
export const DRAWING_FACES = ["TiLiE DejaVu Sans", "TiLiE Noto Music"] as const;

/**
 * A text's width as the drawing defines it: the sum of its code points'
 * advances times the font size over the units per em (2048), kerning off.
 * The value is a dyadic fraction and exact as a double. A code point
 * neither bundled face draws throws: the browser would draw it in another
 * font.
 */
export function advanceWidth(text: string, size: number): number {
  let units = 0;
  for (const character of text) {
    const advance = FONT_METRICS.advances[String(character.codePointAt(0))];
    if (advance === undefined) throw new Error(`no bundled face has a glyph for ${character}`);
    units += advance;
  }
  return (units * size) / FONT_METRICS.units_per_em;
}

/**
 * The width an engine reports for a text of exact width `width`, where its
 * rule is known: WebKit stores the exact value (a float32 holds every value
 * the fixtures produce), Chromium rounds a text run's width up to its layout
 * unit, 1/64 px.
 */
const ENGINE_WIDTH: Record<string, (width: number) => number> = {
  webkit: (width) => Math.fround(width),
  chromium: (width) => Math.ceil(width * 64) / 64,
};

/**
 * Whether `text` holds a code point of the Musical Symbols block (U+1D100 to
 * U+1D1FF), which DejaVu Sans does not map and Noto Music draws. The advance
 * table holds Noto Music's advances scaled from its 1000 units per em to 2048
 * and rounded, while an engine lays the glyph out with the font's own
 * advance, so no engine's rule reproduces its width from the table.
 */
function holdsMusicSymbol(text: string): boolean {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code >= 0x1d100 && code <= 0x1d1ff) return true;
  }
  return false;
}

/**
 * The drawn texts whose laid-out width is not their width in the bundled
 * faces. In Chromium and WebKit the expected width is derived by hand from
 * the advance table (`advanceWidth`, then the engine's rule above). Firefox's
 * stored width differs from the exact one by up to 6e-4 px by a rule no
 * rounding grid reproduces, so there the expected width is the same string
 * laid out afresh, after the faces have loaded, in the same `<svg>` with
 * the same font size, and so it is in every engine for a text holding a
 * music symbol (`holdsMusicSymbol`). Either way an empty list proves every
 * text was laid out with the bundled faces, not with a fallback that stood
 * in while they loaded.
 */
export async function textsNotInFace(page: Page, browserName: string): Promise<string[]> {
  const rows = await page.evaluate(async (families) => {
    await Promise.all(families.map((family) => document.fonts.load(`11px "${family}"`)));
    await document.fonts.ready;
    return [...document.querySelectorAll<SVGTextElement>(".svelte-flow__node text")].map((text) => {
      const size = Number.parseFloat(getComputedStyle(text).fontSize);
      const fresh = document.createElementNS("http://www.w3.org/2000/svg", "text");
      fresh.setAttribute("font-size", String(size));
      fresh.setAttribute("visibility", "hidden");
      fresh.textContent = text.textContent;
      text.ownerSVGElement?.append(fresh);
      const relaid = fresh.getComputedTextLength();
      fresh.remove();
      return {
        block: text.closest(".svelte-flow__node")?.getAttribute("data-id") ?? undefined,
        address: {
          id: text.getAttribute("data-id") ?? undefined,
          facet: text.getAttribute("data-facet") ?? undefined,
          part: text.getAttribute("data-part")?.split(" "),
        } as ElementAddress,
        text: text.textContent ?? "",
        size,
        width: text.getComputedTextLength(),
        relaid,
      };
    });
  }, DRAWING_FACES);
  const rule = ENGINE_WIDTH[browserName];
  return rows
    .filter((row) => {
      const expected =
        rule === undefined || holdsMusicSymbol(row.text)
          ? row.relaid
          : rule(advanceWidth(row.text, row.size));
      return row.width !== expected;
    })
    .map(({ block, address, text, width }) => {
      const name = addressKey(block === undefined ? address : { block, ...address });
      return `${name} "${text}" ${width}`;
    });
}
