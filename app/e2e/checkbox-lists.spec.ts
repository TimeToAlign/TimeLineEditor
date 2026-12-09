/**
 * The checkbox lists of the inspector: the Timelines of the MatchClaim
 * filter sorted by label, a long list searched and set at once, a short
 * list without search; one test per scenario, named after it. The method
 * is in `README.md` ("checkbox-lists.spec.ts").
 */

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  BUNDLES,
  commandsFrom,
  journalLength,
  OPENED_JOURNAL,
  open,
  select,
  setViewport,
  tab,
} from "./support.ts";

const SONATA = BUNDLES.shared;
const MANY = "manygroups";

/** The journal length right after `many-groups` is opened. */
const MANY_OPENED = OPENED_JOURNAL["many-groups"];

/** The inspector opened on its tab `name`. */
async function showTab(page: Page, name: "Matchstamp" | "Properties"): Promise<void> {
  const opener = page.getByRole("button", { name: "Open inspector" });
  if (await opener.isVisible()) await opener.click();
  await tab(page, name).click();
  await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
}

/** The labels of the checkboxes of the fieldset `legend`. */
function labels(page: Page, legend: string): Promise<string[]> {
  return page
    .getByRole("group", { name: legend })
    .locator("label")
    .evaluateAll((items) => items.map((item) => item.textContent?.trim() ?? ""));
}

/** The Sonata block's Matchstamp tab. */
async function sonataFilter(page: Page): Promise<void> {
  await open(page, "bundles");
  await setViewport(page, { x: 40, y: 40, zoom: 1 });
  await select(page, [{ block: SONATA }]);
  await showTab(page, "Matchstamp");
}

test("The Timelines of the MatchClaim filter", async ({ page }) => {
  await sonataFilter(page);
  await expect(page.getByRole("group", { name: "Timelines" }).getByRole("checkbox")).toHaveCount(
    16,
  );
  expect(await labels(page, "Timelines")).toEqual([
    "Exposition",
    "First theme",
    "First theme",
    "First theme",
    "Page",
    "Phrase 1",
    "Phrase 1",
    "Phrase 2",
    "Phrase 2",
    "Recapitulation",
    "Score",
    "Second theme",
    "Second theme",
    "Second theme",
    "Take 1",
    "Take 2",
  ]);
});

test("Clearing the themes from the MatchClaim filter", async ({ page }) => {
  await sonataFilter(page);
  const timelines = page.getByRole("group", { name: "Timelines" });
  const boxes = timelines.getByRole("checkbox");
  await expect(boxes).toHaveCount(16);
  for (const box of await boxes.all()) await expect(box).toBeChecked();
  const journal = await journalLength(page);
  await timelines.getByRole("searchbox", { name: "Search Timelines" }).fill("theme");
  await expect(boxes).toHaveCount(6);
  expect(await labels(page, "Timelines")).toEqual([
    "First theme",
    "First theme",
    "First theme",
    "Second theme",
    "Second theme",
    "Second theme",
  ]);
  await timelines.getByRole("button", { name: "Select none" }).click();
  for (const box of await boxes.all()) await expect(box).not.toBeChecked();
  await expect
    .poll(() =>
      page.evaluate(
        (block) => window.__tilie.store().view.settings.matchClaimFilters[block]?.timelines,
        SONATA,
      ),
    )
    .toEqual([
      "exposition",
      "page",
      "recapitulation",
      "recapitulation_first_1",
      "recapitulation_first_2",
      "recapitulation_second_1",
      "recapitulation_second_2",
      "score",
      "take_1",
      "take_2",
    ]);
  expect(await journalLength(page)).toBe(journal);
  await timelines.getByRole("searchbox", { name: "Search Timelines" }).fill("");
  await expect(boxes).toHaveCount(16);
  await expect(timelines.getByRole("checkbox", { checked: true })).toHaveCount(10);
});

test("Joining every group found", async ({ page }) => {
  await open(page, "many-groups");
  await setViewport(page, { x: 40, y: 40, zoom: 1 });
  await select(page, [{ block: MANY, id: "score", part: ["card"] }]);
  await showTab(page, "Properties");
  const groups = page.getByRole("group", { name: "Groups" });
  await expect(groups.getByRole("checkbox")).toHaveCount(12);
  await groups.getByRole("searchbox", { name: "Search Groups" }).fill("take");
  await expect(groups.getByRole("checkbox")).toHaveCount(3);
  expect(await labels(page, "Groups")).toEqual(["Take 1", "Take 2", "Take 3"]);
  await groups.getByRole("button", { name: "Select all" }).click();
  await expect.poll(() => journalLength(page)).toBe(MANY_OPENED + 1);
  expect(await commandsFrom(page, MANY_OPENED)).toEqual([
    {
      type: "set",
      changes: [
        {
          target: { block: MANY, id: "score" },
          values: { groups: ["group_04", "group_02", "group_07"] },
        },
      ],
    },
  ]);
  const holding = await page.evaluate(
    (block) =>
      window.__tilie
        .store()
        .view.blocks[block]?.manifest.groups.filter((group) => group.members.includes("score"))
        .map((group) => group.id),
    MANY,
  );
  expect(holding).toEqual(["group_02", "group_04", "group_07"]);
});

test("A short list", async ({ page }) => {
  await open(page, "bundles");
  await setViewport(page, { x: 40, y: 40, zoom: 1 });
  await select(page, [{ block: BUNDLES.mixed, id: "score" }]);
  await showTab(page, "Properties");
  const groups = page.getByRole("group", { name: "Groups" });
  await expect(groups.getByRole("checkbox")).toHaveCount(2);
  expect(await labels(page, "Groups")).toEqual(["Facsimile", "Performance"]);
  await expect(groups.getByRole("searchbox")).toHaveCount(0);
  await expect(groups.getByRole("button", { name: "Select all" })).toHaveCount(0);
  await expect(groups.getByRole("button", { name: "Select none" })).toHaveCount(0);
});

test("Another block's filter", async ({ page }) => {
  await sonataFilter(page);
  const timelines = page.getByRole("group", { name: "Timelines" });
  const field = timelines.getByRole("searchbox", { name: "Search Timelines" });
  await field.fill("theme");
  await expect(timelines.getByRole("checkbox")).toHaveCount(6);
  await select(page, [{ block: BUNDLES.mixed }]);
  await expect(timelines.getByRole("checkbox")).toHaveCount(6);
  await expect(timelines.getByRole("searchbox")).toHaveCount(0);
  await select(page, [{ block: SONATA }]);
  await expect(field).toHaveValue("");
  await expect(timelines.getByRole("checkbox")).toHaveCount(16);
});

test("Another group's Members", async ({ page }) => {
  await open(page, "bundles");
  await setViewport(page, { x: 40, y: 40, zoom: 1 });
  await select(page, [{ block: SONATA, id: "group_1" }]);
  await showTab(page, "Properties");
  const members = page.getByRole("group", { name: "Members" });
  const field = members.getByRole("searchbox", { name: "Search Members" });
  await expect(members.getByRole("checkbox")).toHaveCount(16);
  await field.fill("recap");
  await expect(members.getByRole("checkbox")).toHaveCount(7);
  await select(page, [{ block: SONATA, id: "group_2" }]);
  await expect(field).toHaveValue("");
  await expect(members.getByRole("checkbox")).toHaveCount(16);
});

/** The buttons Select all and Select none above the list `legend`. */
function buttons(page: Page, legend: string) {
  const list = page.getByRole("group", { name: legend });
  return {
    all: list.getByRole("button", { name: "Select all" }),
    none: list.getByRole("button", { name: "Select none" }),
  };
}

/** `button` disabled, its title and its accessible description `reason`. */
async function disabledFor(button: Locator, reason: string): Promise<void> {
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("title", reason);
  await expect(button).toHaveAccessibleDescription(reason);
}

/** `button` enabled, with no title and no description. */
async function enabled(button: Locator): Promise<void> {
  await expect(button).toBeEnabled();
  await expect(button).not.toHaveAttribute("title");
  await expect(button).toHaveAccessibleDescription("");
}

/** The frame of Sonata's group Exposition selected and the Properties tab shown. */
async function expositionMembers(page: Page): Promise<Locator> {
  await open(page, "bundles");
  await setViewport(page, { x: 40, y: 40, zoom: 1 });
  await select(page, [{ block: SONATA, id: "group_1" }]);
  await showTab(page, "Properties");
  return page.getByRole("group", { name: "Members" });
}

test("Every timeline of the filter checked", async ({ page }) => {
  await sonataFilter(page);
  const timelines = page.getByRole("group", { name: "Timelines" });
  await expect(timelines.getByRole("checkbox", { checked: true })).toHaveCount(16);
  const { all, none } = buttons(page, "Timelines");
  await disabledFor(all, "Every entry shown is checked.");
  await enabled(none);
});

test("Nothing shown", async ({ page }) => {
  await sonataFilter(page);
  const timelines = page.getByRole("group", { name: "Timelines" });
  await timelines.getByRole("searchbox", { name: "Search Timelines" }).fill("xyz");
  await expect(timelines.getByRole("checkbox")).toHaveCount(0);
  const { all, none } = buttons(page, "Timelines");
  await disabledFor(all, "No entry is shown.");
  await disabledFor(none, "No entry is shown.");
});

test("After Select none", async ({ page }) => {
  await sonataFilter(page);
  const timelines = page.getByRole("group", { name: "Timelines" });
  await timelines.getByRole("searchbox", { name: "Search Timelines" }).fill("theme");
  await expect(timelines.getByRole("checkbox")).toHaveCount(6);
  const { all, none } = buttons(page, "Timelines");
  await none.click();
  await expect(timelines.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await disabledFor(none, "No entry shown is checked.");
  await enabled(all);
});

test("Only refused entries shown", async ({ page }) => {
  const members = await expositionMembers(page);
  await expect(members.getByRole("checkbox")).toHaveCount(16);
  expect(
    await members
      .locator("label", { has: page.getByRole("checkbox", { checked: true }) })
      .evaluateAll((items) => items.map((item) => item.textContent?.trim() ?? "")),
  ).toEqual(["Exposition", "Take 1"]);
  await members.getByRole("searchbox", { name: "Search Members" }).fill("take_1");
  expect(await labels(page, "Members")).toEqual([
    "First theme (take_1_first)",
    "Second theme (take_1_second)",
  ]);
  const boxes = members.getByRole("checkbox");
  await expect(boxes).toHaveCount(2);
  for (const box of await boxes.all()) await expect(box).toBeDisabled();
  const { all, none } = buttons(page, "Members");
  await disabledFor(all, "No entry shown can be changed.");
  await disabledFor(none, "No entry shown can be changed.");
});

test("A change core refuses", async ({ page }) => {
  const members = await expositionMembers(page);
  await expect(members.getByRole("searchbox", { name: "Search Members" })).toHaveValue("");
  const { all } = buttons(page, "Members");
  // Core's refusal names the first pair it finds of a timeline and a member that would hold one
  // another.
  await disabledFor(
    all,
    "'recapitulation_first_1' and 'recapitulation_first', a member of group 'group_1', would hold one another",
  );
});

test("The Members of a group of Sonata", async ({ page }) => {
  const members = await expositionMembers(page);
  expect(await labels(page, "Members")).toEqual([
    "Exposition",
    "First theme (exposition_first)",
    "First theme (recapitulation_first)",
    "First theme (take_1_first)",
    "Page",
    "Phrase 1 (recapitulation_first_1)",
    "Phrase 1 (recapitulation_second_1)",
    "Phrase 2 (recapitulation_first_2)",
    "Phrase 2 (recapitulation_second_2)",
    "Recapitulation",
    "Score",
    "Second theme (exposition_second)",
    "Second theme (recapitulation_second)",
    "Second theme (take_1_second)",
    "Take 1",
    "Take 2",
  ]);
  // One indentation: every entry's checkbox starts at the same left edge.
  const lefts = await members
    .getByRole("checkbox")
    .evaluateAll((boxes) => boxes.map((box) => box.getBoundingClientRect().left));
  expect(lefts).toHaveLength(16);
  expect(new Set(lefts).size).toBe(1);
});
