/**
 * The canvas keys that walk the selection (Tab, Shift+Tab, Enter, Shift+Enter), the status
 * region announcing a selection made by key, every block's accessible name, role description
 * and help text, and the four keys in the list of shortcuts. State is read through the test
 * hook and the accessibility attributes, never from pixels.
 */

import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { Address } from "../packages/core/src/index.ts";
import {
  arranger,
  BUNDLES,
  editing,
  GROUPS,
  macUserAgent,
  node,
  open,
  select,
  selectedNodes,
  viewportOf,
} from "./support.ts";

const EDITION = "group_1";
const card = (block: string, id: string): Address => ({ block, id, part: ["card"] });

function selection(page: Page): Promise<Address[]> {
  return page.evaluate(() => window.__tilie.selection());
}

function focusedNode(page: Page): Promise<string | null> {
  return page.evaluate(
    () => document.activeElement?.closest(".svelte-flow__node")?.getAttribute("data-id") ?? null,
  );
}

function focusInCanvas(page: Page): Promise<boolean> {
  return arranger(page).evaluate((root) => root.contains(document.activeElement));
}

/** Select `address` alone through the hook and put the keyboard focus on its block. */
async function selectAndFocus(page: Page, address: Address): Promise<void> {
  const { block } = address;
  if (block === undefined) throw new Error("the address names no block");
  await select(page, [address]);
  await node(page, block).focus();
  expect(await focusedNode(page)).toBe(block);
}

/** Open the editors of `targets` one after the other through the hook. */
async function openEditors(page: Page, ...targets: Address[]): Promise<void> {
  for (const target of targets) {
    expect(await page.evaluate((t) => window.__tilie.open(t), target)).toBeNull();
  }
  expect(await editing(page)).toHaveLength(targets.length);
}

test("Stepping from block to block", async ({ page }) => {
  await open(page, "bundles");
  await selectAndFocus(page, { block: BUNDLES.shared });
  const before = await viewportOf(page);
  await page.keyboard.press("Tab");
  await expect.poll(() => selection(page)).toEqual([{ block: BUNDLES.ungrouped }]);
  expect(await focusedNode(page)).toBe(BUNDLES.ungrouped);
  expect(await viewportOf(page)).toEqual(before);
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => selection(page)).toEqual([{ block: BUNDLES.shared }]);
  expect(await focusedNode(page)).toBe(BUNDLES.shared);
  expect(await viewportOf(page)).toEqual(before);
});

test("Tab on the last block", async ({ page }) => {
  await open(page, "bundles");
  await selectAndFocus(page, { block: BUNDLES.twoGroups });
  for (let press = 0; press < 20 && (await focusInCanvas(page)); press += 1) {
    await page.keyboard.press("Tab");
  }
  expect(await focusInCanvas(page)).toBe(false);
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  expect(await selection(page)).toEqual([{ block: BUNDLES.twoGroups }]);
});

test("Tab with nothing selected", async ({ page }) => {
  await open(page, "bundles");
  await select(page, []);
  await arranger(page).focus();
  await page.keyboard.press("Tab");
  expect(await selection(page)).toEqual([]);
});

/** Enter on Mixed opens its bundle editor and selects its first item, not the block. */
async function intoMixed({ page }: { page: Page }): Promise<void> {
  await open(page, "bundles");
  await selectAndFocus(page, { block: BUNDLES.mixed });
  await page.keyboard.press("Enter");
  await expect
    .poll(() => editing(page))
    .toEqual([{ target: { block: BUNDLES.mixed }, kind: "bundle" }]);
  // Mixed's items in its arrangement's order: the frame of Facsimile first.
  await expect.poll(() => selection(page)).toEqual([{ block: BUNDLES.mixed, id: "group_2" }]);
}

test("Into a block", intoMixed);

test("Selection on opening by Enter", intoMixed);

/** The blocks Tab selects one after the other from `from`, `presses` times. */
async function tabbed(page: Page, from: string, presses: number): Promise<(string | undefined)[]> {
  await selectAndFocus(page, { block: from });
  const reached: (string | undefined)[] = [];
  for (let press = 0; press < presses; press += 1) {
    const before = await selection(page);
    await page.keyboard.press("Tab");
    await expect.poll(() => selection(page)).not.toEqual(before);
    const [selected] = await selection(page);
    reached.push(selected?.block);
  }
  return reached;
}

test("The blocks of a workspace", async ({ page }) => {
  await open(page, "bundles");
  // Mixed (a0), then Sonata (a1), Sketches (a2) and Shared (a3).
  expect(await tabbed(page, BUNDLES.mixed, 3)).toEqual([
    BUNDLES.shared,
    BUNDLES.ungrouped,
    BUNDLES.twoGroups,
  ]);
});

test("A hidden block", async ({ page }) => {
  await open(page, "bundles");
  expect(
    await page.evaluate(
      (block) =>
        window.__tilie
          .store()
          .dispatch({ type: "set", changes: [{ target: { block }, values: { hidden: true } }] }),
      BUNDLES.ungrouped,
    ),
  ).toBeNull();
  expect(await tabbed(page, BUNDLES.mixed, 2)).toEqual([BUNDLES.shared, BUNDLES.twoGroups]);
});

test("Enter on a button in the canvas", async ({ page }) => {
  await open(page, "bundles");
  await select(page, [{ block: BUNDLES.mixed }]);
  const lock = arranger(page).getByRole("button", { name: "Lock the canvas" });
  await expect(lock).toHaveAttribute("aria-pressed", "false");
  await lock.focus();
  await page.keyboard.press("Enter");
  await expect(lock).toHaveAttribute("aria-pressed", "true");
  expect(await editing(page)).toEqual([]);
  expect(await selection(page)).toEqual([{ block: BUNDLES.mixed }]);
});

// Edition stacks its cards Score, Page, Performance (the graphical `order`): Score is the top one.
test("Into a frame", async ({ page }) => {
  await open(page, "groups");
  await openEditors(page, { block: GROUPS.styled });
  await selectAndFocus(page, { block: GROUPS.styled, id: EDITION });
  await page.keyboard.press("Enter");
  await expect
    .poll(() => editing(page))
    .toEqual([
      { target: { block: GROUPS.styled }, kind: "bundle" },
      { target: { block: GROUPS.styled, id: EDITION }, kind: "group" },
    ]);
  await expect.poll(() => selection(page)).toEqual([card(GROUPS.styled, "score")]);
});

test("Stepping among the member cards of a group", async ({ page }) => {
  await open(page, "groups");
  await openEditors(page, { block: GROUPS.styled }, { block: GROUPS.styled, id: EDITION });
  await selectAndFocus(page, card(GROUPS.styled, "page"));
  await page.keyboard.press("Tab");
  await expect.poll(() => selection(page)).toEqual([card(GROUPS.styled, "performance")]);
  expect(await editing(page)).toHaveLength(2);
  expect(await focusedNode(page)).toBe(GROUPS.styled);
});

/** The ID of the region named `name` of the root `timeline` of block `block`. */
async function regionNamed(
  page: Page,
  block: string,
  timeline: string,
  name: string,
): Promise<string> {
  const id = await page.evaluate(
    ({ block, timeline, name }) =>
      window.__tilie
        .store()
        .view.blocks[block]?.manifest.timelines.find((root) => root.id === timeline)
        ?.regions?.find((region) => region.name === name)?.id,
    { block, timeline, name },
  );
  if (id === undefined) throw new Error(`no region ${name} on ${timeline}`);
  return id;
}

test("The regions of a timeline", async ({ page }) => {
  await open(page, "bundles");
  const verse = await regionNamed(page, BUNDLES.mixed, "annotations", "Verse");
  const chorus = await regionNamed(page, BUNDLES.mixed, "annotations", "Chorus");
  await openEditors(page, { block: BUNDLES.mixed }, { block: BUNDLES.mixed, id: "annotations" });
  await selectAndFocus(page, { block: BUNDLES.mixed, id: verse });
  await page.keyboard.press("Tab");
  await expect.poll(() => selection(page)).toEqual([{ block: BUNDLES.mixed, id: chorus }]);
  expect(await editing(page)).toHaveLength(2);
  expect(await focusedNode(page)).toBe(BUNDLES.mixed);
});

test("An element that holds nothing", async ({ page }) => {
  await open(page, "bundles");
  const region = await page.evaluate(
    (block) =>
      window.__tilie
        .store()
        .view.blocks[block]?.manifest.timelines.find((root) => root.id === "annotations")
        ?.regions?.[0]?.id,
    BUNDLES.mixed,
  );
  expect(region).toBeDefined();
  await openEditors(page, { block: BUNDLES.mixed }, { block: BUNDLES.mixed, id: "annotations" });
  const opened = await editing(page);
  await selectAndFocus(page, { block: BUNDLES.mixed, id: region as string });
  await page.keyboard.press("Enter");
  expect(await selection(page)).toEqual([{ block: BUNDLES.mixed, id: region }]);
  expect(await editing(page)).toEqual(opened);
});

test("Out of a group editor", async ({ page }) => {
  await open(page, "groups");
  await openEditors(page, { block: GROUPS.styled }, { block: GROUPS.styled, id: EDITION });
  await selectAndFocus(page, card(GROUPS.styled, "performance"));
  await page.keyboard.press("Shift+Enter");
  await expect
    .poll(() => editing(page))
    .toEqual([{ target: { block: GROUPS.styled }, kind: "bundle" }]);
  await expect.poll(() => selection(page)).toEqual([{ block: GROUPS.styled, id: EDITION }]);
  await page.keyboard.press("Shift+Enter");
  await expect.poll(() => editing(page)).toEqual([]);
  await expect.poll(() => selection(page)).toEqual([{ block: GROUPS.styled }]);
});

test("Escape after Enter", async ({ page }) => {
  await open(page, "bundles");
  await selectAndFocus(page, { block: BUNDLES.mixed });
  await page.keyboard.press("Enter");
  await expect.poll(() => selection(page)).toEqual([{ block: BUNDLES.mixed, id: "group_2" }]);
  await page.keyboard.press("Escape");
  await expect.poll(() => selection(page)).toEqual([]);
  expect(await editing(page)).toHaveLength(1);
  await page.keyboard.press("Escape");
  await expect.poll(() => editing(page)).toEqual([]);
});

test("Stepping to a member card", async ({ page }) => {
  await open(page, "groups");
  await openEditors(page, { block: GROUPS.styled }, { block: GROUPS.styled, id: EDITION });
  await selectAndFocus(page, card(GROUPS.styled, "page"));
  await page.keyboard.press("Tab");
  await expect.poll(() => selection(page)).toEqual([card(GROUPS.styled, "performance")]);
  const status = page.getByTestId("key-selection");
  await expect(status).toHaveAttribute("role", "status");
  // The selection tab titles a card by the word "Timeline" and its timeline's name.
  await expect(status).toHaveText("Timeline Performance");
  await expect(page.getByTestId("message")).toHaveCount(0);
});

test("A repeated announcement", async ({ page }) => {
  await open(page, "groups");
  await openEditors(page, { block: GROUPS.styled }, { block: GROUPS.styled, id: EDITION });
  await selectAndFocus(page, card(GROUPS.styled, "performance"));
  await page.keyboard.press("Escape");
  await expect.poll(() => selection(page)).toEqual([]);
  const status = page.getByTestId("key-selection");
  // Nothing selected in the group editor: the selection tab shows the editor, "Group Edition".
  await expect(status).toHaveText("Group Edition");
  await status.locator("span").evaluate((said) => {
    said.dataset.said = "before";
  });
  await page.keyboard.press("Shift+Enter");
  await expect
    .poll(() => editing(page))
    .toEqual([{ target: { block: GROUPS.styled }, kind: "bundle" }]);
  await expect.poll(() => selection(page)).toEqual([{ block: GROUPS.styled, id: EDITION }]);
  // The frame of Edition selected: the same title, announced again as a new line.
  await expect(status).toHaveText("Group Edition");
  await expect(status.locator("span")).toHaveCount(1);
  await expect(status.locator('span[data-said="before"]')).toHaveCount(0);
});

test("A named bundle", async ({ page }) => {
  await open(page, "bundles");
  const mixed = node(page, BUNDLES.mixed);
  await expect(mixed).toHaveAccessibleName("Mixed");
  await expect(mixed).toHaveAttribute("aria-roledescription", "block");
});

test("An anonymous block of the kind group", async ({ page }) => {
  await open(page, "groups");
  const styled = node(page, GROUPS.styled);
  await expect(styled).toHaveAccessibleName("Edition");
  await expect(styled).toHaveAttribute("aria-roledescription", "block");
  await expect(styled).not.toHaveAccessibleDescription(/node/iu);
});

test("An unlocked canvas", async ({ page }) => {
  await open(page, "bundles");
  await expect(node(page, BUNDLES.mixed)).toHaveAccessibleDescription(
    "Select with Space or Enter, then Enter opens it and the arrow keys move it.",
  );
});

test("A locked canvas", async ({ page }) => {
  await open(page, "bundles");
  await arranger(page).focus();
  await page.keyboard.press("l");
  await expect(node(page, BUNDLES.mixed)).toHaveAccessibleDescription(
    "Select with Space or Enter, then Enter opens it.",
  );
});

test("Another block while a bundle editor is open", async ({ page }) => {
  await open(page, "bundles");
  await openEditors(page, { block: BUNDLES.mixed });
  await expect(node(page, BUNDLES.shared)).toHaveAccessibleDescription(
    "Outside the open editor. Escape leaves the editor.",
  );
  await expect(node(page, BUNDLES.mixed)).toHaveAccessibleDescription(
    "Select with Space or Enter, then Enter opens it.",
  );
});

test("The same block after leaving the editor", async ({ page }) => {
  await open(page, "bundles");
  await openEditors(page, { block: BUNDLES.mixed });
  await page
    .getByRole("group", { name: "Editing" })
    .getByRole("button", { name: "Done", exact: true })
    .click();
  expect(await editing(page)).toEqual([]);
  await expect(node(page, BUNDLES.shared)).toHaveAccessibleDescription(
    "Select with Space or Enter, then Enter opens it and the arrow keys move it.",
  );
});

const SONATA = BUNDLES.shared;
const EXPOSITION: Address = { block: SONATA, id: "exposition" };

/** The timeline editor of Exposition and its children editor, opened through the store. */
async function openChildrenOfExposition(page: Page): Promise<void> {
  for (const kind of ["timeline", "children"] as const) {
    expect(
      await page.evaluate(({ target, kind }) => window.__tilie.store().open(target, kind), {
        target: EXPOSITION,
        kind,
      }),
    ).toBeNull();
  }
  expect(await editing(page)).toEqual([
    { target: EXPOSITION, kind: "timeline" },
    { target: EXPOSITION, kind: "children" },
  ]);
}

test("Tab among the children", async ({ page }) => {
  await open(page, "bundles");
  await openChildrenOfExposition(page);
  await selectAndFocus(page, { block: SONATA, id: "exposition_first" });
  await page.keyboard.press("Tab");
  await expect.poll(() => selection(page)).toEqual([{ block: SONATA, id: "exposition_second" }]);
  expect(await editing(page)).toEqual([
    { target: EXPOSITION, kind: "timeline" },
    { target: EXPOSITION, kind: "children" },
  ]);
});

test("Shift+Enter from a child", async ({ page }) => {
  await open(page, "bundles");
  await openChildrenOfExposition(page);
  await selectAndFocus(page, { block: SONATA, id: "exposition_first" });
  await page.keyboard.press("Shift+Enter");
  await expect.poll(() => editing(page)).toEqual([{ target: EXPOSITION, kind: "timeline" }]);
  await expect.poll(() => selection(page)).toEqual([card(SONATA, "exposition")]);
});

test("Shift+Enter with nothing selected", async ({ page }) => {
  await open(page, "bundles");
  await select(page, []);
  await node(page, SONATA).focus();
  expect(await focusedNode(page)).toBe(SONATA);
  await page.keyboard.press("Shift+Enter");
  expect(await selection(page)).toEqual([]);
  expect(await editing(page)).toEqual([]);
  expect(await focusedNode(page)).toBe(SONATA);
  expect(await selectedNodes(page)).toEqual([]);
});

test("The keys that walk the selection", async ({ page }) => {
  await open(page, "bundles");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: "Keyboard shortcuts…" }).click();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  const row = (description: string) =>
    dialog.getByTestId("shortcut").filter({ hasText: description }).locator("kbd");
  // The list labels keys as the platform names them: on a Mac (WebKit's user agent names one, as
  // the editor tests it) Shift as ⇧ and Enter as ↩.
  const mac = await macUserAgent(page);
  await expect(row("Select the next or previous sibling")).toHaveText(
    mac ? ["Tab", "⇧Tab"] : ["Tab", "Shift+Tab"],
  );
  await expect(row("Go into the selected element")).toHaveText(
    mac ? ["↩", "Space"] : ["Enter", "Space"],
  );
  await expect(row("Go up to the container")).toHaveText(mac ? ["⇧↩"] : ["Shift+Enter"]);
});
