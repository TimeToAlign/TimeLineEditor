/**
 * The Edit menu's Undo and Redo, and the list of keyboard shortcuts, on
 * `small`. Derivation in `README.md` ("edit-menu.spec.ts").
 */

import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { journalLength, OPENED_JOURNAL, open, placement, SMALL } from "./support.ts";

test.beforeEach(async ({ page }) => {
  await open(page, "small");
});

test("undoes through the Edit menu and lists the shortcuts", async ({ page }) => {
  const before = await placement(page, SMALL.bare);
  await page.evaluate((id) => {
    window.__tilie
      .store()
      .dispatch({ type: "set", changes: [{ target: { block: id }, values: { x: 8 } }] });
  }, SMALL.bare);
  expect(await journalLength(page)).toBe(OPENED_JOURNAL.small + 1);

  const edit = page.getByRole("button", { name: "Edit", exact: true });
  await edit.click();
  const undo = page.getByRole("menuitem", { name: "Undo" });
  const redo = page.getByRole("menuitem", { name: "Redo" });
  await expect(undo).not.toHaveAttribute("aria-disabled");
  await expect(redo).toHaveAttribute("aria-disabled", "true");
  await expect(redo).toHaveAccessibleDescription("Nothing to redo.");

  await undo.click();
  await expect.poll(() => journalLength(page)).toBe(OPENED_JOURNAL.small);
  expect(await placement(page, SMALL.bare)).toEqual(before);
  await edit.click();
  await expect(redo).not.toHaveAttribute("aria-disabled");

  await page.getByRole("menuitem", { name: "Keyboard shortcuts…" }).click();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  const row = (group: string, description: string) =>
    dialog
      .getByRole("region", { name: group })
      .getByTestId("shortcut")
      .filter({ hasText: description });
  await expect(row("Edit", "Undo the last change").locator("kbd")).toHaveText(["Ctrl+Z"]);
  await expect(row("Canvas", "Lock or unlock the canvas").locator("kbd")).toHaveText(["L"]);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
});
