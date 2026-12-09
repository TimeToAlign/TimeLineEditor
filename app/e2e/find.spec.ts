/**
 * Find in the header on `bundles`: the field, its key, the entries by
 * block, hidden blocks, and choosing an entry. The expected values are
 * derived in `README.md` ("The specs", `find.spec.ts`).
 */

import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { ElementAddress } from "../packages/core/src/index.ts";
import { arranger, BUNDLES, editing, OPENED_JOURNAL, open, part, select, tab } from "./support.ts";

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
  await watchSlash(page);
  await arranger(page).focus();
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");
  expect(await page.evaluate(() => (window as unknown as { slash: boolean }).slash)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveValue("");
  await expect(arranger(page)).toBeFocused();
});

/** Sonata selected and its Matchstamp tab shown, the fieldset "Timelines" of its MatchClaim filter. */
async function sonataFilter(page: Page) {
  await open(page, "bundles");
  await select(page, [{ block: BUNDLES.shared }]);
  await page.getByRole("button", { name: "Open inspector" }).click();
  await tab(page, "Matchstamp").click();
  return page.getByRole("group", { name: "Timelines" });
}

/** Record on the window whether the next keydown of / had its default prevented. */
async function watchSlash(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.addEventListener("keydown", (event) => {
      if (event.key === "/")
        (window as unknown as { slash: boolean }).slash = event.defaultPrevented;
    });
  });
}

/** Hide the block Sketches by one `set`. */
async function hideSketches(page: Page): Promise<void> {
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
}

/** The status region of Find. */
function status(page: Page) {
  return page.locator(".find > [role=status]");
}

test("/ on a checkbox", async ({ page }) => {
  const timelines = await sonataFilter(page);
  await watchSlash(page);
  const box = timelines.getByRole("checkbox", { name: "Exposition", exact: true });
  await expect(box).toBeChecked();
  await box.focus();
  await expect(box).toBeFocused();
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");
  expect(await page.evaluate(() => (window as unknown as { slash: boolean }).slash)).toBe(true);
  await expect(box).toBeChecked();
});

test("/ in a list's search field", async ({ page }) => {
  const timelines = await sonataFilter(page);
  const search = timelines.getByRole("searchbox", { name: "Search Timelines" });
  await search.focus();
  await page.keyboard.type("/");
  await expect(search).toHaveValue("/");
  await expect(search).toBeFocused();
});

test("A layout that types / with Shift", async ({ page }) => {
  await open(page, "bundles");
  await arranger(page).focus();
  // Playwright types with a US layout; the press of Shift+7 that types / on a German or Swiss
  // layout is dispatched as such a layout reports it.
  await arranger(page).evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "/",
        code: "Digit7",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(field(page)).toBeFocused();
});

test("/ with Ctrl held", async ({ page }) => {
  await open(page, "bundles");
  await arranger(page).focus();
  await page.keyboard.press("Control+/");
  await expect(arranger(page)).toBeFocused();
  await expect(field(page)).not.toBeFocused();
});

test("An empty field", async ({ page }) => {
  await open(page, "bundles");
  await expect(field(page)).toHaveValue("");
  await expect(field(page)).toHaveAttribute("placeholder", "Find…");
});

test("Counting the entries", async ({ page }) => {
  await open(page, "bundles");
  await hideSketches(page);
  await find(page, "perf");
  await expect(status(page)).toHaveText("4 results");
  await expect(page.getByTestId("message")).toHaveCount(0);
  await field(page).fill("pages");
  await expect(status(page)).toHaveText("1 result");
  await field(page).fill("xyz");
  await expect(status(page)).toHaveText("No results");
  await field(page).fill("");
  await expect(status(page)).toHaveText("");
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

/** "perf" lists the group and the timeline Performance under Mixed and under Shared. */
async function performances({ page }: { page: Page }): Promise<void> {
  await open(page, "bundles");
  await find(page, "perf");
  await expect(listbox(page)).toBeVisible();
  expect(await listed(page)).toEqual([
    ["Mixed", ["Performance, group", "Performance, root timeline"]],
    ["Shared", ["Performance, group", "Performance, root timeline"]],
  ]);
}

test("Two blocks with a Performance", performances);

test("A group and a root timeline", performances);

/** "first theme" lists Sonata's three children First theme, each naming its parent. */
async function firstThemes({ page }: { page: Page }): Promise<void> {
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
}

test("Children of the same name", firstThemes);

test("A child timeline", firstThemes);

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

test("An entry of a hidden block", async ({ page }) => {
  await open(page, "bundles");
  await hideSketches(page);
  await find(page, "pages");
  await expect(listbox(page)).toBeVisible();
  expect(await listed(page)).toEqual([
    ["Sketches", ["Pages, root timeline. Its block is hidden."]],
  ]);
});

test("A hidden block", async ({ page }) => {
  await open(page, "bundles");
  await hideSketches(page);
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

test("A child of a member of a group", async ({ page }) => {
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
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([
    { ...exposition, part: ["card"] },
  ]);
});

test("Find after a choice", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "perf");
  await option(page, "Mixed", "Performance, group").click();
  await expect(arranger(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");
  await expect(field(page)).toHaveAttribute("placeholder", "Find…");
  await expect(field(page)).toHaveAttribute("aria-expanded", "false");
  await expect(listbox(page).getByRole("option")).toHaveCount(0);
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");
  await expect(field(page)).toHaveAttribute("aria-expanded", "false");
  await expect(listbox(page).getByRole("option")).toHaveCount(0);
});

test("Stepping over a hidden block", async ({ page }) => {
  await open(page, "bundles");
  await hideSketches(page);
  await find(page, "score");
  await expect(listbox(page)).toBeVisible();
  expect(await listed(page)).toEqual([
    ["Mixed", ["Score, root timeline"]],
    ["Sonata", ["Score, root timeline"]],
    ["Sketches", ["Score, root timeline. Its block is hidden."]],
    ["Shared", ["Score, root timeline"]],
  ]);
  const idOf = (block: string, name: string) => option(page, block, name).getAttribute("id");
  const mixed = await idOf("Mixed", "Score, root timeline");
  const sonata = await idOf("Sonata", "Score, root timeline");
  const shared = await idOf("Shared", "Score, root timeline");
  for (const expected of [mixed, sonata, shared, mixed]) {
    await page.keyboard.press("ArrowDown");
    await expect(field(page)).toHaveAttribute("aria-activedescendant", expected ?? "");
    await expect(field(page)).toBeFocused();
  }
  await page.keyboard.press("ArrowUp");
  await expect(field(page)).toHaveAttribute("aria-activedescendant", shared ?? "");
  await expect(field(page)).toBeFocused();
});

test("Choosing a group with the pointer", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "perf");
  const box = await option(page, "Mixed", "Performance, group").boundingBox();
  if (box === null) throw new Error("the entry is not shown");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  expect(await editing(page)).toEqual([]);
  await expect(field(page)).toBeFocused();
  await page.mouse.up();
  await expect
    .poll(() => editing(page))
    .toEqual([{ target: { block: BUNDLES.mixed }, kind: "bundle" }]);
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([
    { block: BUNDLES.mixed, id: "group_1" },
  ]);
  await expect(arranger(page)).toBeFocused();
});

test("A child of an ungrouped root", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "page 1");
  await option(page, "Sketches", "Page 1, child timeline of Pages").click();
  const pages = { block: BUNDLES.ungrouped, id: "pages" };
  await expect
    .poll(() => editing(page))
    .toEqual([
      { target: { block: BUNDLES.ungrouped }, kind: "bundle" },
      { target: pages, kind: "timeline" },
      { target: pages, kind: "children" },
    ]);
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([
    { block: BUNDLES.ungrouped, id: "page_1" },
  ]);
});

test("Choosing Page 1, then Shift+Enter twice", async ({ page }) => {
  await open(page, "bundles");
  await find(page, "page 1");
  await option(page, "Sketches", "Page 1, child timeline of Pages").click();
  const sketches = { target: { block: BUNDLES.ungrouped }, kind: "bundle" };
  const pages = { block: BUNDLES.ungrouped, id: "pages" };
  const timeline = { target: pages, kind: "timeline" };
  await expect
    .poll(() => editing(page))
    .toEqual([sketches, timeline, { target: pages, kind: "children" }]);
  await expect(arranger(page)).toBeFocused();
  const card = { ...pages, part: ["card"] };
  await page.keyboard.press("Shift+Enter");
  await expect.poll(() => editing(page)).toEqual([sketches, timeline]);
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([card]);
  await page.keyboard.press("Tab");
  expect(await editing(page)).toEqual([sketches, timeline]);
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([card]);
  await arranger(page).focus();
  await page.keyboard.press("Shift+Enter");
  await expect.poll(() => editing(page)).toEqual([sketches]);
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([card]);
});
