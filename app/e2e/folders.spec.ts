/**
 * Opening a folder and dropping a zip: Open folder… with a package of three
 * manifests, one of them unchecked in the import dialog, gives three
 * blocks, that one hidden, which the Arranger tab shows unchecked and
 * draws once checked; the same folder again offers every manifest as
 * already open and imports nothing; the same package dropped as a zip
 * shows the same dialog. A folder of manifests in subfolders without a
 * `package.yaml` offers and imports every one. Derivation in `README.md`
 * ("folders.spec.ts").
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { manifestFixture } from "./schema.ts";
import { chooseItem, journalLength, node, panel, select, tab } from "./support.ts";

/** fflate, the zip codec the editor reads zips with, from the editor's own dependencies. */
const { zipSync } = createRequire(
  path.join(import.meta.dirname, "../packages/editor/package.json"),
)("fflate") as { zipSync(files: Record<string, Uint8Array>): Uint8Array };

const PACKAGE = `manifests:
  -
    media_type: application/yaml
    url: a.tts.yaml
  -
    media_type: application/yaml
    url: b.tts.yaml
  -
    media_type: application/yaml
    url: c.tts.yaml
name: "Three manifests"
tables: []
timetoshare: "0.2.0"
`;

/** The package's files by path below its folder `Three`. */
const FILES: Readonly<Record<string, string>> = {
  "package.yaml": PACKAGE,
  "a.tts.yaml": manifestFixture("bare"),
  "b.tts.yaml": manifestFixture("flow/virtual_cards"),
  "c.tts.yaml": manifestFixture("statements/op106_work"),
};

/** Three manifests in subfolders of the folder `Loose`, with no `package.yaml`, by path. */
const LOOSE: Readonly<Record<string, string>> = {
  "manifests/a.tts.yaml": manifestFixture("bare"),
  "manifests/b.tts.yaml": manifestFixture("flow/virtual_cards"),
  "pieces/c.tts.yaml": manifestFixture("statements/op106_work"),
};

const OP106 = "Beethoven, Piano Sonata No. 29, Op. 106";

/** Write `files` into the folder `name` below `root`; the folder's path. */
function writeFolder(
  root: string,
  name = "Three",
  files: Readonly<Record<string, string>> = FILES,
): string {
  const folder = path.join(root, name);
  for (const [at, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(folder, at)), { recursive: true });
    writeFileSync(path.join(folder, at), text);
  }
  return folder;
}

/** `files` zipped as GitHub zips the folder `name`: every entry below `name/`. */
function zipped(name = "Three", files: Readonly<Record<string, string>> = FILES): Uint8Array {
  const encoder = new TextEncoder();
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([at, text]) => [`${name}/${at}`, encoder.encode(text)]),
    ),
  );
}

/** Drop the zip `bytes` named `file` on the editor and wait for the drop target to go. */
async function dropZip(page: Page, bytes: Uint8Array, file: string): Promise<void> {
  const transfer = await page.evaluateHandle(
    ([data, name]) => {
      const dropped = new DataTransfer();
      dropped.items.add(new File([new Uint8Array(data)], name, { type: "application/zip" }));
      return dropped;
    },
    [[...bytes], file] as const,
  );
  const editor = page.locator(".editor");
  await editor.dispatchEvent("dragenter", { dataTransfer: transfer });
  await expect(page.getByTestId("drop-target")).toHaveText(
    "Drop folders, zip files, manifests or a workspace file to open them.",
  );
  await editor.dispatchEvent("drop", { dataTransfer: transfer });
  await expect(page.getByTestId("drop-target")).toHaveCount(0);
}

/** The import dialog. */
function importDialog(page: Page) {
  return page.getByRole("dialog", { name: "Import manifests" });
}

/** Choose `folder` through Open folder…, the system's folder dialog answered with it. */
async function openFolder(page: Page, folder: string): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await chooseItem(page, "Open folder…");
  await (await chooser).setFiles(folder);
  await expect(importDialog(page)).toBeVisible();
}

/** The blocks by manifest name (else ID), each as [name, hidden]. */
function blocksShown(page: Page): Promise<[string, boolean][]> {
  return page.evaluate(() =>
    Object.values(window.__tilie.store().view.blocks)
      .sort((left, right) => (left.index < right.index ? -1 : 1))
      .map((block): [string, boolean] => [block.manifest.name ?? block.id, block.hidden === true]),
  );
}

/** The ID of the block whose manifest is named `name`. */
async function blockNamed(page: Page, name: string): Promise<string> {
  const id = await page.evaluate(
    (wanted) =>
      Object.values(window.__tilie.store().view.blocks).find(
        (block) => block.manifest.name === wanted,
      )?.id,
    name,
  );
  if (id === undefined) throw new Error(`no block ${name}`);
  return id;
}

/** The dialog's rows of the list `name` (a package's title, a folder's name), as the screen reader names them. */
function rows(page: Page, name = "Three manifests") {
  return importDialog(page).getByRole("list", { name }).getByRole("listitem");
}

test("a package's unchecked manifest is imported hidden, shown from the Arranger tab, and never twice", async ({
  page,
}, testInfo) => {
  const folder = writeFolder(testInfo.outputPath("folders"));
  await page.goto("/");
  await page.waitForFunction(() => window.__tilie !== undefined);

  await openFolder(page, folder);
  const dialog = importDialog(page);
  await expect(dialog.getByRole("group")).toHaveCount(1);
  await expect(dialog.getByRole("group", { name: "Three manifests" })).toBeVisible();
  await expect(dialog.getByText("Unchecked manifests are imported hidden.")).toBeVisible();
  await expect(rows(page)).toHaveText(["a.tts.yaml", "Virtual cards", OP106]);
  const all = dialog.getByRole("checkbox", { name: "All manifests of Three manifests" });
  await expect(all).toBeFocused();
  await dialog.getByRole("checkbox", { name: "Virtual cards" }).uncheck();
  expect(await all.evaluate((input: HTMLInputElement) => input.indeterminate)).toBe(true);
  expect((await new AxeBuilder({ page }).include("dialog[open]").analyze()).violations).toEqual([]);
  await dialog.getByRole("button", { name: "Import" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => blocksShown(page)).toHaveLength(3);
  const ids = await page.evaluate(() => Object.keys(window.__tilie.store().view.blocks));
  expect(await blocksShown(page)).toEqual([
    [ids[0], false],
    ["Virtual cards", true],
    [OP106, false],
  ]);
  const hidden = await blockNamed(page, "Virtual cards");
  await expect(node(page, hidden)).toHaveCount(0);
  await expect(node(page, await blockNamed(page, OP106))).toHaveCount(1);
  expect(await page.evaluate(() => window.__tilie.selection())).toEqual([
    { block: ids[0] },
    { block: await blockNamed(page, OP106) },
  ]);

  // With nothing selected the Arranger tab lists every block; checking the hidden one draws it.
  await select(page, []);
  await page.getByRole("button", { name: "Open inspector" }).click();
  await tab(page, "Arranger").click();
  const shown = (await panel(page, "Arranger")).getByRole("checkbox", {
    name: "Virtual cards shown",
  });
  await expect(shown).not.toBeChecked();
  await shown.check();
  await expect
    .poll(() => page.evaluate((block) => window.__tilie.store().view.blocks[block]?.hidden, hidden))
    .toBeUndefined();
  await expect(node(page, hidden)).toHaveCount(1);

  // The same folder again: every manifest already open, nothing imported.
  const journal = await journalLength(page);
  await openFolder(page, folder);
  await expect(rows(page)).toHaveText([
    "a.tts.yaml already open",
    "Virtual cards already open",
    `${OP106} already open`,
  ]);
  await expect(dialog.getByRole("button", { name: "Import" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect([await journalLength(page), (await blocksShown(page)).length]).toEqual([journal, 3]);

  // The same package dropped as a zip: the same dialog.
  await dropZip(page, zipped(), "Three.zip");
  await expect(dialog).toBeVisible();
  await expect(rows(page)).toHaveText([
    "a.tts.yaml already open",
    "Virtual cards already open",
    `${OP106} already open`,
  ]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(await journalLength(page)).toBe(journal);
});

test("a folder without a package.yaml offers and imports every manifest in its subfolders", async ({
  page,
}, testInfo) => {
  const folder = writeFolder(testInfo.outputPath("folders"), "Loose", LOOSE);
  await page.goto("/");
  await page.waitForFunction(() => window.__tilie !== undefined);

  await openFolder(page, folder);
  const dialog = importDialog(page);
  await expect(dialog.getByRole("group")).toHaveCount(1);
  await expect(dialog.getByRole("group", { name: "Loose" })).toBeVisible();
  await expect(dialog.getByText("Unchecked manifests are not imported.")).toBeVisible();
  await expect(rows(page, "Loose")).toHaveText(["a.tts.yaml", "Virtual cards", OP106]);
  for (const name of ["a.tts.yaml", "Virtual cards", OP106])
    await expect(dialog.getByRole("checkbox", { name })).toBeChecked();
  await dialog.getByRole("button", { name: "Import" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => blocksShown(page)).toHaveLength(3);
  const ids = await page.evaluate(() => Object.keys(window.__tilie.store().view.blocks));
  expect(await blocksShown(page)).toEqual([
    [ids[0], false],
    ["Virtual cards", false],
    [OP106, false],
  ]);
  expect(
    await page.evaluate(() => {
      const { blocks, settings } = window.__tilie.store().view;
      return Object.values(blocks)
        .sort((left, right) => (left.index < right.index ? -1 : 1))
        .map((block) => {
          const file = settings.manifests[block.id];
          return [file?.folder, file?.path];
        });
    }),
  ).toEqual([
    ["Loose", "manifests/a.tts.yaml"],
    ["Loose", "manifests/b.tts.yaml"],
    ["Loose", "pieces/c.tts.yaml"],
  ]);

  // The same folder zipped and dropped: every manifest already open.
  await dropZip(page, zipped("Loose", LOOSE), "Loose.zip");
  await expect(dialog).toBeVisible();
  await expect(rows(page, "Loose")).toHaveText([
    "a.tts.yaml already open",
    "Virtual cards already open",
    `${OP106} already open`,
  ]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
});
