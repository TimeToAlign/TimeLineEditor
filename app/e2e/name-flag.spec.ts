/**
 * A cut name's flag is hoverable, dismissible and shown on focus (WCAG
 * 1.4.13), on TimeToShare's `flow/virtual_cards` with `allegro_default`
 * placed and `allegro` given a long name, so `allegro_default`'s name is cut.
 * The expected values are derived in `README.md` ("name-flag.spec.ts").
 */

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  arranger,
  bandPoint,
  dispatch,
  editing,
  element,
  importFixture,
  select,
  selection,
  settledDrawing,
  setViewport,
} from "./support.ts";

test.use({ viewport: { width: 1600, height: 1000 }, reducedMotion: "reduce" });

const LONG_ROOT = "Allegro con brio, the first movement of the sonata in full";
const LONG_ROW = "Practice: the opening four times, a breath, then the coda";
const WHOLE = `Allegro, default · unfolded from ${LONG_ROOT}`;

type Rect = { x: number; y: number; width: number; height: number };

/** The page's own client rectangle of `locator`'s first match. */
function rectOf(locator: Locator): Promise<Rect> {
  return locator.first().evaluate((found) => {
    const { x, y, width, height } = found.getBoundingClientRect();
    return { x, y, width, height };
  });
}

/** `flow/virtual_cards` imported, `allegro_default` placed at (0, 200), `allegro` named `LONG_ROOT`; the block. */
async function start(page: Page): Promise<string> {
  const block = await importFixture(page, "flow/virtual_cards");
  expect(
    await dispatch(page, {
      type: "set",
      changes: [
        { target: { block, id: "allegro_default" }, values: { place: { x: 0, y: 200 } } },
        { target: { block, id: "allegro" }, values: { name: LONG_ROOT } },
        { target: { block, id: "by_hand" }, values: { name: LONG_ROW } },
      ],
    }),
  ).toBeNull();
  await settledDrawing(page, block);
  return block;
}

test("a cut name's flag stays under the pointer and hides on Escape", async ({ page }) => {
  const block = await start(page);
  const flag = page.getByTestId("name-flag");
  const name = element(page, block, { id: "allegro_default", part: ["name"] });
  const drawn = await rectOf(name);
  const y = Math.round(drawn.y + drawn.height / 2);
  await arranger(page).focus();
  await page.mouse.move(Math.round(drawn.x + 20), y);
  await expect(flag).toHaveCount(1);

  // Onto the flag's box right of the cut name, over the card's line: the flag stays.
  const box = await rectOf(flag.locator("rect"));
  await page.mouse.move(Math.round(box.x + box.width - 10), y, { steps: 5 });
  await expect(flag).toHaveCount(1);
  await expect(flag.locator("text")).toHaveText(WHOLE);

  // Escape hides it; the pointer moving on the same name keeps it hidden.
  await page.keyboard.press("Escape");
  await expect(flag).toHaveCount(0);
  await page.mouse.move(Math.round(drawn.x + 22), y);
  await expect(flag).toHaveCount(0);

  // Off the name and back on: shown again.
  await page.mouse.move(5, 500);
  await page.mouse.move(Math.round(drawn.x + 20), y);
  await expect(flag).toHaveCount(1);
});

test("a cut name's flag shows while its element is selected and the canvas has the focus", async ({
  page,
}) => {
  const block = await start(page);
  const flag = page.getByTestId("name-flag");
  await page.mouse.move(5, 500);
  await arranger(page).evaluate((root) => {
    if (root instanceof HTMLElement) root.blur();
  });
  await select(page, [{ block, id: "allegro_default" }]);
  await expect(flag).toHaveCount(0);

  // The canvas focused by script, as a click focuses it: no flag. A key pressed there makes the
  // focus the keyboard's, and the selected element's name shows whole.
  await arranger(page).focus();
  await expect(flag).toHaveCount(0);
  await page.keyboard.press("Shift");
  await expect(flag).toHaveCount(1);
  await expect(flag.locator("text")).toHaveText(WHOLE);

  // The name part selected shows it as well; another element selected shows its own cut name.
  await select(page, [{ block, id: "allegro_default", part: ["name"] }]);
  await expect(flag).toHaveCount(1);
  await select(page, [{ block, id: "allegro" }]);
  await expect(flag).toHaveCount(1);
  await expect(flag.locator("text")).toHaveText(LONG_ROOT);
  await select(page, [{ block, id: "allegro_default" }]);
  await expect(flag.locator("text")).toHaveText(WHOLE);

  // Escape hides the flag and clears the selection as before.
  await page.keyboard.press("Escape");
  await expect(flag).toHaveCount(0);
  expect(await selection(page)).toEqual([]);

  // Selected again: shown; the focus out of the canvas hides it.
  await select(page, [{ block, id: "allegro_default" }]);
  await expect(flag).toHaveCount(1);
  await arranger(page).evaluate((root) => {
    if (root instanceof HTMLElement) root.blur();
  });
  await expect(flag).toHaveCount(0);
});

test("a click on a card with a cut name shows no flag once the pointer has left it", async ({
  page,
}) => {
  const block = await start(page);
  const flag = page.getByTestId("name-flag");
  const name = await rectOf(element(page, block, { id: "allegro_default", part: ["name"] }));
  // A click on the cut name selects it and focuses the canvas; the flag shows on hover.
  await page.mouse.click(Math.round(name.x + 20), Math.round(name.y + name.height / 2));
  await expect
    .poll(() => selection(page))
    .toEqual([{ block, id: "allegro_default", part: ["name"] }]);
  await expect(flag).toHaveCount(1);
  // The pointer gone, a mouse user's focus shows no flag.
  await page.mouse.move(5, 500);
  await expect(flag).toHaveCount(0);
});

test("a flow row's cut name shows whole while it has the keyboard focus", async ({ page }) => {
  const block = await start(page);
  const place = await page.evaluate((id) => {
    const found = window.__tilie.store().view.blocks[id];
    return found === undefined ? null : { x: found.x, y: found.y };
  }, block);
  if (place === null) throw new Error(`block ${block} is missing`);
  const view = { x: 300 - place.x, y: 40 - place.y, zoom: 1 };
  await setViewport(page, view);
  await settledDrawing(page, block);
  const inBand = await bandPoint(page, block, { id: "allegro", facet: "flow_control" }, 2);
  await page.mouse.dblclick(inBand.x, inBand.y);
  await expect
    .poll(() => editing(page))
    .toEqual([{ target: { block, id: "allegro" }, kind: "flow" }]);
  await page.mouse.move(5, 990);
  const row = page
    .getByTestId("flow-pane")
    .locator('[data-testid="flow-row"][data-flow-map="by_hand"]');
  await expect(row).toHaveAttribute("aria-label", LONG_ROW);
  const name = row.getByTestId("flow-row-name");
  const after = () => name.evaluate((found) => getComputedStyle(found, "::after").content);
  const whole = JSON.stringify(LONG_ROW);
  expect(await after()).toBe("none");
  // The focus on the row's button or chunk, which the whole name would cover: still cut.
  const placeButton = row.getByRole("button", { name: "Place as card" });
  await placeButton.focus();
  expect(await after()).toBe("none");
  await row.getByTestId("flow-entry").first().focus();
  expect(await after()).toBe("none");
  // The name, the tab stop after the row's buttons, focused by the keyboard: shown whole.
  await placeButton.focus();
  await page.keyboard.press("Tab");
  await expect(name).toBeFocused();
  await expect.poll(after).toBe(whole);
  await expect(name).toBeInViewport({ ratio: 1 });
  // Escape hides it, the focus staying on the name; the focus coming back shows it again.
  await page.keyboard.press("Escape");
  await expect.poll(after).toBe("none");
  await expect(name).toBeFocused();
  await placeButton.focus();
  await page.keyboard.press("Tab");
  await expect(name).toBeFocused();
  await expect.poll(after).toBe(whole);
  await arranger(page).focus();
  await expect.poll(after).toBe("none");
});
