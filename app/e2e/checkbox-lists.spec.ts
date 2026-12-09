/**
 * The checkbox lists of the inspector: the Timelines of the MatchClaim
 * filter sorted by label, a long list searched and set at once, a short
 * list without search; one test per scenario, named after it. The method
 * is in `README.md` ("checkbox-lists.spec.ts").
 */

import type { Page } from "@playwright/test";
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
