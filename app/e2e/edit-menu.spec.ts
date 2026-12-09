/**
 * The Edit menu's Undo and Redo, and the list of keyboard shortcuts, on
 * `small`. Derivation in `README.md` ("edit-menu.spec.ts").
 */

import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { KEYS, keyLabels } from "../packages/arranger/src/keys.ts";
import { journalLength, macUserAgent, OPENED_JOURNAL, open, placement, SMALL } from "./support.ts";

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
  await expect(row("Edit", "Undo the last change").locator("kbd")).toHaveText(
    (await macUserAgent(page)) ? ["⌘Z"] : ["Ctrl+Z"],
  );
  await expect(row("Canvas", "Lock or unlock the canvas").locator("kbd")).toHaveText(["L"]);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
});

test("Nothing to undo", async ({ page }) => {
  // A fixture's workspace file carries its journal, which Undo steps back through; the workspace
  // TiLiE opens on starting is the one opened and not yet changed.
  await page.goto("/");
  await page.waitForFunction(() => window.__tilie !== undefined);
  expect(await journalLength(page)).toBe(0);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  // The labels are the platform's: on a Mac (WebKit's user agent names one) ⌘Z and ⇧⌘Z.
  const mac = await macUserAgent(page);
  for (const [name, label, keys, reason] of [
    ["Undo", mac ? "⌘Z" : "Ctrl+Z", "Control+Z Meta+Z", "Nothing to undo."],
    ["Redo", mac ? "⇧⌘Z" : "Ctrl+Y", "Control+Shift+Z Meta+Shift+Z Control+Y", "Nothing to redo."],
  ] as const) {
    const item = page.getByRole("menuitem", { name, exact: true });
    await expect(item).toHaveAttribute("aria-disabled", "true");
    await expect(item.locator("kbd")).toHaveText(label);
    await expect(item).toHaveAttribute("aria-keyshortcuts", keys);
    await expect(item).toHaveAccessibleDescription(reason);
  }
});

test("Looking up a shortcut", async ({ page }) => {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: "Keyboard shortcuts…" }).click();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  const rows = await dialog.getByTestId("shortcut").evaluateAll((items) =>
    items.map((item) => ({
      labels: [...item.querySelectorAll("kbd")].map((kbd) => kbd.textContent ?? ""),
      description: item.querySelector("dd")?.textContent ?? "",
    })),
  );
  // The editor's labels and the canvas's are the platform's: a Mac's (WebKit's user agent names
  // one) name the modifiers by symbols.
  const mac = await macUserAgent(page);
  expect(rows).toEqual([
    { labels: [mac ? "⌘O" : "Ctrl+O"], description: "Open a workspace or manifests" },
    { labels: [mac ? "⌘S" : "Ctrl+S"], description: "Save the workspace" },
    {
      labels: [mac ? "⇧⌘S" : "Ctrl+Shift+S"],
      description: "Save the workspace under another name",
    },
    { labels: [mac ? "⌘Z" : "Ctrl+Z"], description: "Undo the last change" },
    { labels: [mac ? "⇧⌘Z" : "Ctrl+Y"], description: "Redo the last change undone" },
    { labels: ["/"], description: "Find timelines and groups" },
    ...KEYS.map(({ keys, description }) => ({ labels: keyLabels(keys, mac), description })),
  ]);
});
