/**
 * Find in the header on `bundles`: the field, its key, the entries by
 * block, hidden blocks, and choosing an entry. The expected values are
 * derived in `README.md` ("The specs", `find.spec.ts`).
 */

import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { ElementAddress } from "../packages/core/src/index.ts";
import {
  arranger,
  BUNDLES,
  editing,
  OPENED_JOURNAL,
  open,
  panel,
  part,
  select,
  tab,
} from "./support.ts";

const LABEL = "Find timelines and groups";

function field(page: Page) {
  return page.getByRole("combobox", { name: LABEL });
}

function listbox(page: Page) {
  return page.getByRole("listbox", { name: LABEL });
}

/** The list shown: each block's name and its options' texts. */
async function listed(page: Page): Promise<[string, string[]][]> {
  const groups = await listbox(page).getByRole("group").all();
  return Promise.all(
    groups.map(async (group): Promise<[string, string[]]> => {
      const heading = await group.evaluate(
        (element) =>
          document.getElementById(element.getAttribute("aria-labelledby") ?? "")?.textContent ?? "",
      );
      return [heading, await group.getByRole("option").allTextContents()];
    }),
  );
}

/** The option named `name` under the block named `block`. */
function option(page: Page, block: string, name: string) {
  return listbox(page)
    .getByRole("group", { name: block, exact: true })
    .getByRole("option", { name, exact: true });
}

/** Type `text` into Find, the arranger focused first and / pressed. */
async function find(page: Page, text: string): Promise<void> {
  await arranger(page).focus();
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(text);
}

/**
 * How far the centre of the drawn element `address` of block `block` lies
 * from the centre of the arranger, in screen pixels, along each axis.
 */
async function offCentre(page: Page, block: string, address: ElementAddress) {
  const canvas = await arranger(page).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });
  const drawn = await part(page, block, address).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });
  return { x: Math.abs(drawn.x - canvas.x), y: Math.abs(drawn.y - canvas.y) };
}

test("Reaching Find by its key", async ({ page }) => {
  await open(page, "bundles");
  await page.evaluate(() => {
    window.addEventListener("keydown", (event) => {
      if (event.key === "/")
        (window as unknown as { slash: boolean }).slash = event.defaultPrevented;
    });
  });
  await arranger(page).focus();
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");
  expect(await page.evaluate(() => (window as unknown as { slash: boolean }).slash)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveValue("");
  await expect(arranger(page)).toBeFocused();
});

test("/ on a checkbox of the inspector", async ({ page }) => {
  await open(page, "bundles");
  await page.evaluate(() => {
    window.addEventListener("keydown", (event) => {
      if (event.key === "/")
        (window as unknown as { slash: boolean }).slash = event.defaultPrevented;
    });
  });
  await select(page, [{ block: BUNDLES.mixed, id: "score" }]);
  await page.getByRole("button", { name: "Open inspector" }).click();
  await tab(page, "Properties").click();
  const box = (await panel(page, "Properties")).getByRole("checkbox", { disabled: false }).first();
  await box.focus();
  await expect(box).toBeFocused();
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");
  expect(await page.evaluate(() => (window as unknown as { slash: boolean }).slash)).toBe(true);
});

test("/ in a text field", async ({ page }) => {
  await open(page, "bundles");
  await page.getByRole("button", { name: /^Workspace name / }).click();
  const name = page.getByRole("textbox", { name: "Workspace name" });
  await expect(name).toBeFocused();
  const before = await name.inputValue();
  await page.keyboard.press("End");
  await page.keyboard.type("/");
  await expect(name).toHaveValue(`${before}/`);
  await expect(name).toBeFocused();
});

test("Two blocks with a Performance", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "perf");
  await expect(listbox(page)).toBeVisible();
  expect(await listed(page)).toEqual([
    ["Mixed", ["Performance, group", "Performance, root timeline"]],
    ["Shared", ["Performance, group", "Performance, root timeline"]],
  ]);
});

test("Children of the same name", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "first theme");
  await expect(listbox(page)).toBeVisible();
  expect(await listed(page)).toEqual([
    [
      "Sonata",
      [
        "First theme, child timeline of Exposition",
        "First theme, child timeline of Recapitulation",
        "First theme, child timeline of Take 1",
      ],
    ],
  ]);
});

test("Nothing found", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "xyz");
  await expect(
    page.getByText("No timeline or group matches 'xyz'.", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(`[role="listbox"][aria-label="${LABEL}"] [role="option"]`)).toHaveCount(
    0,
  );
});

test("A hidden block", async ({ page }) => {
  await open(page, "bundles");
  await page.evaluate((block) => {
    window.__tilie
      .store()
      .dispatch({ type: "set", changes: [{ target: { block }, values: { hidden: true } }] });
  }, BUNDLES.ungrouped);
  await expect
    .poll(() =>
      page.evaluate(
        (block) => window.__tilie.store().view.blocks[block]?.hidden,
        BUNDLES.ungrouped,
      ),
    )
    .toBe(true);
  await find(page, "pages");
  await expect(listbox(page)).toBeVisible();
  expect(await listed(page)).toEqual([
    ["Sketches", ["Pages, root timeline. Its block is hidden."]],
  ]);
  await expect(
    option(page, "Sketches", "Pages, root timeline. Its block is hidden."),
  ).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("ArrowDown");
  await expect(field(page)).not.toHaveAttribute("aria-activedescendant");
  await page.keyboard.press("Enter");
  expect(await editing(page)).toEqual([]);
});

test("A member of a group", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "score");
  await option(page, "Mixed", "Score, root timeline").click();
  await expect
    .poll(() => editing(page))
    .toEqual([
      { target: { block: BUNDLES.mixed }, kind: "bundle" },
      { target: { block: BUNDLES.mixed, id: "group_1" }, kind: "group" },
    ]);
});

test("Choosing a group", async ({ page }) => {
  await open(page, "bundles");
  for (const target of [{ block: BUNDLES.shared }, { block: BUNDLES.shared, id: "take_2" }]) {
    expect(await page.evaluate((each) => window.__tilie.open(each), target)).toBeNull();
  }
  const away = await offCentre(page, BUNDLES.mixed, { id: "group_1" });
  expect(away.x > 1 || away.y > 1).toBe(true);
  await find(page, "perf");
  await option(page, "Mixed", "Performance, group").click();
  await expect
    .poll(() => editing(page))
    .toEqual([{ target: { block: BUNDLES.mixed }, kind: "bundle" }]);
  expect(await page.evaluate(() => window.__tilie.store().journal.length)).toBe(
    OPENED_JOURNAL.bundles,
  );
  const group = { block: BUNDLES.mixed, id: "group_1" };
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([group]);
  await expect(arranger(page)).toBeFocused();
  await expect
    .poll(async () => {
      const { x, y } = await offCentre(page, BUNDLES.mixed, { id: "group_1" });
      return x <= 1 && y <= 1;
    })
    .toBe(true);
});

test("Choosing a member by the keyboard", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "score");
  await expect(listbox(page)).toBeVisible();
  const options = await listbox(page).getByRole("option").all();
  const target = option(page, "Mixed", "Score, root timeline");
  const id = await target.getAttribute("id");
  const index = (await Promise.all(options.map((each) => each.getAttribute("id")))).indexOf(id);
  expect(index).toBeGreaterThanOrEqual(0);
  for (let pressed = 0; pressed <= index; pressed += 1) await page.keyboard.press("ArrowDown");
  await expect(field(page)).toHaveAttribute("aria-activedescendant", id ?? "");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => editing(page))
    .toEqual([
      { target: { block: BUNDLES.mixed }, kind: "bundle" },
      { target: { block: BUNDLES.mixed, id: "group_1" }, kind: "group" },
    ]);
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([
    { block: BUNDLES.mixed, id: "score", part: ["card"] },
  ]);
});

test("Choosing an ungrouped root", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "pages");
  await option(page, "Sketches", "Pages, root timeline").click();
  await expect
    .poll(() => editing(page))
    .toEqual([{ target: { block: BUNDLES.ungrouped }, kind: "bundle" }]);
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([
    { block: BUNDLES.ungrouped, id: "pages", part: ["card"] },
  ]);
});

test("Choosing a child, then Shift+Enter", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "first theme");
  await option(page, "Sonata", "First theme, child timeline of Exposition").click();
  const exposition = { block: BUNDLES.shared, id: "exposition" };
  const above = [
    { target: { block: BUNDLES.shared }, kind: "bundle" },
    { target: { block: BUNDLES.shared, id: "group_1" }, kind: "group" },
    { target: exposition, kind: "timeline" },
  ];
  await expect
    .poll(() => editing(page))
    .toEqual([...above, { target: exposition, kind: "children" }]);
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([
    { block: BUNDLES.shared, id: "exposition_first" },
  ]);
  await expect(arranger(page)).toBeFocused();
  await page.keyboard.press("Shift+Enter");
  await expect.poll(() => editing(page)).toEqual(above);
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([exposition]);
});

test("Find is empty after a choice", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "perf");
  await arranger(page).focus();
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");
  await page.keyboard.type("pages");
  await option(page, "Sketches", "Pages, root timeline").click();
  await expect(arranger(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");
});
