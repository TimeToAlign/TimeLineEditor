/**
 * Arrangements (TimeToShare's drawing specification, sections 1, 8.5, 8.6
 * and 8.8) in the browser: a bundle whose groups share a root stands side by
 * side by default, the root drawn once, and the Arrange menu switches it one
 * under another, in one column, and back; groups overlapping on a shared
 * root stand in one column without a message, and a drag and a key reorder
 * them within it; a group's member anchoring it on a shared root moves, and
 * only a drop ordering the roots in a cycle is refused; the canvas's blocks
 * are packed in a matrix of three and
 * then two columns, and placed freely again. The expected values are
 * derived in `README.md` ("arrangement.spec.ts").
 */

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { cardAddress, idAddress } from "../packages/core/src/index.ts";
import { attributeText } from "../packages/writers/src/svg.ts";
import {
  arranger,
  boxesOf,
  dispatch,
  drag,
  element,
  enter,
  entriesLength,
  framePoint,
  graphicalOrder,
  importFixture,
  messagesAt,
  messageTexts,
  newestCommand,
  nodeTransform,
  open,
  placedAt,
  placement,
  SMALL,
  selection,
  setViewport,
  viewportOf,
} from "./support.ts";

/** Reduced motion: nothing a press aims at moves; a wide page: four frames one under another fit. */
test.use({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
  reducedMotion: "reduce",
});

/** The groups in core's row, their stretches' order on the root (README). */
const GROUPS = ["group_1", "group_2", "group_3", "group_4"] as const;

/** The root every group of the LayerIt bundle hangs on: its card is the ancestor card. */
const ROOT = "clt_1";

/**
 * Import `bundle_elided_layerit`, give its ancestor cards the mode `auto` as
 * the schema package's drawing of it does (one `style`; the initial
 * `custom` derives no elision), and open its block's bundle editor; the
 * block's ID.
 */
async function elidedLayerIt(page: Page): Promise<string> {
  const block = await importFixture(page, "bundles/bundle_elided_layerit");
  expect(
    await dispatch(page, {
      type: "style",
      select: { element: "ancestor_card" },
      set: { "elision-mode": "auto" },
      blocks: [block],
    }),
  ).toBeNull();
  await enter(page, { block }, await viewportOf(page));
  return block;
}

/** Open the Arrange menu from the canvas controls; the menu's panel. */
async function arrangeMenu(page: Page): Promise<Locator> {
  const toggle = page.getByTestId("arrange");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return page.getByTestId("arrange-menu");
}

/**
 * The canvas menu's button of the arrangement `choice` (the inspector's
 * selection tab draws the same menu, its buttons under the same test IDs).
 */
function choice(page: Page, choice: "free" | "vertical" | "horizontal" | "matrix"): Locator {
  return page.getByTestId("arrange-menu").getByTestId(`arrange-${choice}`);
}

/** Choose `which` in the open menu: one command more, which is returned. */
async function choose(
  page: Page,
  which: "free" | "vertical" | "horizontal" | "matrix",
): Promise<unknown> {
  const before = await entriesLength(page);
  await choice(page, which).click();
  await expect.poll(() => entriesLength(page)).toBe(before + 1);
  await expect(choice(page, which)).toHaveAttribute("aria-pressed", "true");
  return newestCommand(page);
}

/** The block's arrangement as the store holds it; `null` without one. */
function storedArrangement(page: Page, block: string): Promise<unknown> {
  return page.evaluate((id) => {
    const found = window.__tilie.store().view.blocks[id];
    if (found === undefined) throw new Error(`block ${id} is missing`);
    return found.arrangement === undefined ? null : JSON.parse(JSON.stringify(found.arrangement));
  }, block);
}

/** The `set` of block `block`'s arrangement. */
function arrangementSet(block: string, arrangement: unknown) {
  return { type: "set", changes: [{ target: { block }, values: { arrangement } }] };
}

/** The frame `group`'s drawn `x` and `y`, as the writer prints them (its rectangle after its shadow). */
function frameAt(page: Page, block: string, group: string): Promise<(string | null)[]> {
  return element(page, block, idAddress(group))
    .last()
    .evaluate((drawn) => ["x", "y"].map((name) => drawn.getAttribute(name)));
}

/** The drawn `x` and `y` of each of `groups`' frames, in that order. */
function framesAt(page: Page, block: string, groups: readonly string[]): Promise<unknown> {
  return Promise.all(groups.map((group) => frameAt(page, block, group)));
}

/** The groups behind which the root's ancestor cards are recorded, in record order. */
async function cardsBehind(page: Page, block: string): Promise<string[]> {
  return (await boxesOf(page, block)).flatMap(({ kind, key }) =>
    kind === "card" && key?.member === ROOT ? [key.item] : [],
  );
}

/** The frames side by side, in row order (README): `x`, `y` as the writer prints them. */
const SIDE_BY_SIDE = [183.8974609375, 854.701171875, 1525.5048828125, 2196.30859375].map((x) => [
  attributeText(x),
  attributeText(28.8046875),
]);

/**
 * Expect block `block`'s frames in one column, `groups` from the top, each
 * below and right of the one before (its stretch later on the root), and
 * `clt_1` drawn once, behind the first: the column's abscissas follow the
 * once card's runs, which read the pane (README), so only their order is
 * compared.
 */
async function expectOneColumn(
  page: Page,
  block: string,
  groups: readonly string[],
): Promise<void> {
  const increasing = (values: number[]) =>
    values.every((value, at) => at === 0 || value > (values[at - 1] ?? 0));
  await expect
    .poll(async () => {
      const boxes = await Promise.all(groups.map((group) => frameBox(page, block, group)));
      return [increasing(boxes.map(([x]) => x)), increasing(boxes.map(([, y]) => y))];
    })
    .toEqual([true, true]);
  expect(await cardsBehind(page, block)).toEqual(["group_1"]);
  await expect(element(page, block, cardAddress(ROOT))).toHaveCount(2);
}

/** Expect block `block`'s frames side by side in the row, `clt_1` drawn once behind them. */
async function expectSideBySide(page: Page, block: string): Promise<void> {
  await expect.poll(() => framesAt(page, block, GROUPS)).toEqual(SIDE_BY_SIDE);
  expect(await cardsBehind(page, block)).toEqual(["group_1"]);
  await expect(element(page, block, cardAddress(ROOT))).toHaveCount(2);
}

/** The stated `x` and `y` of every block of `blocks`. */
function places(page: Page, blocks: readonly string[]): Promise<number[][]> {
  return Promise.all(
    blocks.map(async (block) => {
      const { x, y } = await placement(page, block);
      return [x, y];
    }),
  );
}

test("a bundle whose groups share a root stands side by side by default, one under another and back", async ({
  page,
}) => {
  const block = await elidedLayerIt(page);
  const { x, y } = await placement(page, block);
  const menu = await arrangeMenu(page);
  // A shared root: stating nothing, the items stand side by side, and no Free is offered.
  await expect(menu.getByRole("toolbar").getByRole("button")).toHaveText([
    "Vertical",
    "Horizontal",
  ]);
  await expect(choice(page, "matrix")).toHaveCount(0);
  await expect(choice(page, "horizontal")).toHaveAttribute("aria-pressed", "true");
  await expect(menu.getByTestId("arrange-refused")).toHaveCount(0);
  expect(await storedArrangement(page, block)).toBeNull();
  await expectSideBySide(page, block);
  expect(await nodeTransform(page, block)).toBe(await placedAt(page, x, y));

  // The items as shown, core's row, are sent; one under another they stand in one column.
  expect(await choose(page, "vertical")).toEqual(
    arrangementSet(block, { direction: "vertical", order: [...GROUPS] }),
  );
  await expect(choice(page, "horizontal")).toHaveAttribute("aria-pressed", "false");
  await expectOneColumn(page, block, GROUPS);

  expect(await choose(page, "horizontal")).toEqual(
    arrangementSet(block, { direction: "horizontal", order: [...GROUPS] }),
  );
  expect(await storedArrangement(page, block)).toEqual({
    direction: "horizontal",
    order: [...GROUPS],
  });
  await expectSideBySide(page, block);
  expect(await places(page, [block])).toEqual([[x, y]]);
});

/** The drawn `x`, `y` and height of frame `group`'s rectangle, as numbers of the printed text. */
async function frameBox(
  page: Page,
  block: string,
  group: string,
): Promise<readonly [number, number, number]> {
  const [x, y, height] = await element(page, block, idAddress(group))
    .last()
    .evaluate((drawn) => ["x", "y", "height"].map((name) => Number(drawn.getAttribute(name))));
  return [x ?? Number.NaN, y ?? Number.NaN, height ?? Number.NaN];
}

/**
 * Expect `upper`'s frame on top of block `block`'s one column and `lower`'s
 * under it (README): `lower` the block's spacing 8 below, 200 to the right
 * where `upper` is Theme A (Theme B's stretch starts 8 quarters later, at 25
 * canvas units a quarter), 200 to the left where it is Theme B.
 */
async function expectThemes(page: Page, block: string, upper: string, lower: string) {
  const dx = upper === "group_1" ? 200 : -200;
  await expect
    .poll(async () => {
      const [ux, uy, uh] = await frameBox(page, block, upper);
      const [lx, ly] = await frameBox(page, block, lower);
      return [attributeText(lx - ux), attributeText(ly - (uy + uh))];
    })
    .toEqual([attributeText(dx), attributeText(8)]);
}

test("groups overlapping on a shared root stand in one column, side by side, without a message", async ({
  page,
}) => {
  const block = await importFixture(page, "bundles/bundle_arranged_conflict");
  await expect(messagesAt(page, "warning")).toHaveCount(0);
  await expect(messagesAt(page, "error")).toHaveCount(0);
  await expectThemes(page, block, "group_1", "group_2");
  await enter(page, { block }, await viewportOf(page));
  const menu = await arrangeMenu(page);
  await expect(menu.getByRole("toolbar").getByRole("button")).toHaveText([
    "Vertical",
    "Horizontal",
  ]);
  await expect(choice(page, "horizontal")).toHaveAttribute("aria-pressed", "true");
  await expect(choice(page, "horizontal")).toBeEnabled();
  await expect(menu.getByTestId("arrange-refused")).toHaveCount(0);
  expect(await storedArrangement(page, block)).toBeNull();
  await expect(messagesAt(page, "warning")).toHaveCount(0);
  await expect(messagesAt(page, "error")).toHaveCount(0);

  // Theme B dragged above Theme A's middle: it moves within its column, never out of it.
  const from = await framePoint(page, block, idAddress("group_2"));
  const above = await element(page, block, idAddress("group_1")).last().boundingBox();
  if (above === null) throw new Error("Theme A is not displayed");
  const before = await entriesLength(page);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, above.y + 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => entriesLength(page)).toBe(before + 1);
  expect(await newestCommand(page)).toEqual(
    arrangementSet(block, { direction: "horizontal", order: ["group_2", "group_1"] }),
  );
  expect(await selection(page)).toEqual([{ block, id: "group_2" }]);
  await expectThemes(page, block, "group_2", "group_1");

  // Down steps it back within its column; Left, across the row, moves nothing.
  await arranger(page).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => entriesLength(page)).toBe(before + 2);
  expect(await newestCommand(page)).toEqual(
    arrangementSet(block, { direction: "horizontal", order: ["group_1", "group_2"] }),
  );
  await expectThemes(page, block, "group_1", "group_2");
  await expect(messagesAt(page, "warning")).toHaveCount(0);
});

/** The screen middle `y` of `member`'s card in block `block`'s drawing. */
async function cardMiddle(page: Page, block: string, member: string): Promise<number> {
  const box = await element(page, block, cardAddress(member)).last().boundingBox();
  if (box === null) throw new Error(`${member}'s card is not displayed`);
  return box.y + box.height / 2;
}

test("a member anchoring its group on a shared root moves, and only a cycle refuses", async ({
  page,
}) => {
  const block = await importFixture(page, "bundles/bundle_arranged_roots");
  const { x, y } = await placement(page, block);
  const group = { block, id: "group_3" };
  await enter(page, group, { x: 20 - x / 2, y: 20 - y / 2, zoom: 0.5 });
  const before = await entriesLength(page);

  // Recapitulation's anchor on Score dropped between Annotations and Take B: the members' order.
  const from = await framePoint(page, block, cardAddress("recapitulation"));
  const between =
    ((await cardMiddle(page, block, "annotations")) + (await cardMiddle(page, block, "take_b"))) /
    2;
  await drag(page, from, 0, between - from.y);
  await expect.poll(() => entriesLength(page)).toBe(before + 1);
  expect(await newestCommand(page)).toEqual({
    type: "set",
    changes: [{ target: group, values: { order: null } }],
  });
  expect(Object.keys((await graphicalOrder(page, block)) ?? {})).toEqual(["group_1", "group_2"]);

  // Take B's anchor on Session dropped at the top: the roots in a cycle, refused with the reason.
  const take = await framePoint(page, block, cardAddress("take_b"));
  const top = await element(page, block, cardAddress("annotations")).last().boundingBox();
  if (top === null) throw new Error("Annotations' card is not displayed");
  await drag(page, take, 0, top.y + 2 - take.y);
  await expect(messageTexts(page, "info")).toHaveText([
    '"Exposition" holds "Score" above "Session", "Recapitulation" holds "Session" above "Score"',
  ]);
  expect(await entriesLength(page)).toBe(before + 1);
  expect(Object.keys((await graphicalOrder(page, block)) ?? {})).toEqual(["group_1", "group_2"]);
});

/** `small`'s blocks in index order. */
const BLOCKS = [SMALL.bare, SMALL.nested, SMALL.map, SMALL.flow, SMALL.styled];

/** Expect every block of `BLOCKS` to lie at its node position of `at`, in that order. */
async function expectNodesAt(page: Page, at: readonly (readonly [number, number])[]) {
  const expected = await Promise.all(at.map(([x, y]) => placedAt(page, x, y)));
  await expect
    .poll(() => Promise.all(BLOCKS.map((block) => nodeTransform(page, block))))
    .toEqual(expected);
}

/** The stated places of `small`'s blocks (the fixture's table). */
const STATED: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 160],
  [0, 320],
  [640, 0],
  [640, 160],
];

test("the canvas's blocks are packed in a matrix and placed freely again", async ({ page }) => {
  await open(page, "small");
  await setViewport(page, { x: 40, y: 40, zoom: 1 });
  const menu = await arrangeMenu(page);
  await expect(menu.getByRole("toolbar").getByRole("button")).toHaveText([
    "Free",
    "Vertical",
    "Horizontal",
    "Matrix",
  ]);
  await expect(choice(page, "free")).toHaveAttribute("aria-pressed", "true");
  await expectNodesAt(page, STATED);

  const workspace = (arrangement: unknown) => ({
    type: "set",
    changes: [{ target: {}, values: { arrangement } }],
  });
  expect(await choose(page, "matrix")).toEqual(workspace({ direction: "matrix", columns: 3 }));
  await expect(menu.getByTestId("arrange-columns")).toHaveText("Columns 3");
  await expectNodesAt(page, [
    [0, 0],
    [550.256591796875, 0],
    [1110.336669921875, 0],
    [0, 127.9765625],
    [550.256591796875, 127.9765625],
  ]);

  const before = await entriesLength(page);
  await menu.getByTestId("arrange-columns-fewer").click();
  await expect.poll(() => entriesLength(page)).toBe(before + 1);
  expect(await newestCommand(page)).toEqual(workspace({ direction: "matrix", columns: 2 }));
  await expect(menu.getByTestId("arrange-columns")).toHaveText("Columns 2");
  await expectNodesAt(page, [
    [0, 0],
    [560.080078125, 0],
    [0, 127.9765625],
    [560.080078125, 127.9765625],
    [0, 270.27734375],
  ]);
  expect(await places(page, BLOCKS)).toEqual(STATED);

  expect(await choose(page, "free")).toEqual(workspace(null));
  await expectNodesAt(page, STATED);
  expect(await places(page, BLOCKS)).toEqual(STATED);
});
