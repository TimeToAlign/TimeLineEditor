/**
 * The page's start with an autosaved workspace and an opening in the
 * fragment (`tilie PATH`): the restore question comes first, and the
 * opening then runs on the workspace as it stands, through the question
 * Open… asks for a manifest beside open blocks. Derivation in `README.md`
 * ("startup.spec.ts").
 */

import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { manifestFixture } from "./schema.ts";
import { pick, withoutPickers } from "./support.ts";

const HEALTH = { name: "tilie-server", version: "0.1.0", timetoalign: "1.2.0" };
const OPENED = "bare.tts.yaml";

/** Answer the health check, the folder route and the file route of a root holding `OPENED`. */
async function serveRoot(page: Page): Promise<void> {
  await page.route("**/api/health", (route) => route.fulfill({ json: HEALTH }));
  await page.route("**/api/folders?**", (route) =>
    route.fulfill({ json: { path: "", entries: [{ name: OPENED, kind: "file" }] } }),
  );
  await page.route("**/api/files?**", (route) =>
    new URL(route.request().url()).searchParams.get("path") === OPENED
      ? route.fulfill({ body: manifestFixture("bare") })
      : route.fulfill({ status: 404, json: { detail: "no such file" } }),
  );
}

/** Whether the page's autosave slot holds a workspace. */
function autosaved(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      new Promise<boolean>((resolve, reject) => {
        const request = indexedDB.open("tilie-autosave");
        let absent = false;
        // A database not made yet is not made here: the editor makes it with its store.
        request.onupgradeneeded = () => {
          absent = true;
          request.transaction?.abort();
        };
        request.onerror = () => (absent ? resolve(false) : reject(request.error));
        request.onsuccess = () => {
          const database = request.result;
          const read = database.transaction("workspaces", "readonly").objectStore("workspaces");
          const counted = read.count("current");
          counted.onerror = () => reject(counted.error);
          counted.onsuccess = () => {
            database.close();
            resolve(counted.result === 1);
          };
        };
      }),
  );
}

/** The blocks in their order, each as [id, manifest as JSON, file folder, file path]. */
function blocks(page: Page): Promise<[string, string, string | null, string | null][]> {
  return page.evaluate(() => {
    const { view } = window.__tilie.store();
    return Object.values(view.blocks)
      .sort((left, right) => (left.index < right.index ? -1 : 1))
      .map((block): [string, string, string | null, string | null] => {
        const file = view.settings.manifests[block.id];
        return [block.id, JSON.stringify(block.manifest), file?.folder ?? null, file?.path ?? null];
      });
  });
}

test("the restore question comes before the opening, which then adds to the restored workspace", async ({
  page,
}) => {
  await withoutPickers(page);
  await serveRoot(page);
  await page.goto("/");
  await page.waitForFunction(() => window.__tilie !== undefined);
  await pick(page, "Import manifest…", "nested.yaml", manifestFixture("nested"));
  await expect.poll(async () => (await blocks(page)).length).toBe(1);
  const [kept] = await blocks(page);
  if (kept === undefined) throw new Error("no block was imported");
  await expect.poll(() => autosaved(page)).toBe(true);

  await page.goto("about:blank");
  await page.goto(`/#token=e2e-token&folder=Root&open=${OPENED}`);
  await page.waitForFunction(
    () => window.__tilie !== undefined && window.__tilie.health() !== null,
  );
  const restore = page.getByRole("dialog", { name: /^Restore the unsaved workspace/u });
  await expect(restore).toBeVisible();
  // The server answered, and the opening waits for the question.
  expect(await blocks(page)).toEqual([]);
  await restore.getByRole("button", { name: "Restore" }).click();

  const add = page.getByRole("dialog", {
    name: `Add ${OPENED} to the open workspace, or open it in a new, empty workspace?`,
  });
  await expect(add).toBeVisible();
  expect(await blocks(page)).toEqual([kept]);
  await add.getByRole("button", { name: "Add" }).click();
  await expect.poll(async () => (await blocks(page)).length).toBe(2);
  const [first, second] = await blocks(page);
  expect(first).toEqual(kept);
  // The block the opening adds: its manifest file lies in the server's folder.
  expect([second?.[2], second?.[3]]).toEqual(["Root", OPENED]);
});
