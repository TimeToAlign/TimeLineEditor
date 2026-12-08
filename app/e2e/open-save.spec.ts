/**
 * Open… with a manifest, Save into the file a workspace was opened from, a
 * renamed workspace's Save, and the server's folder the page is opened on
 * (`tilie PATH`): a manifest imported by path, a workspace opened by path
 * reading its tables there and saved back in place, and the accessibility
 * of the tables dialog and of the workspace's title. Derivation in
 * `README.md` ("open-save.spec.ts").
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { createStore, emptyWorkspace, writeWorkspace } from "../packages/core/src/index.ts";
import { manifestFixture, packageDir, SCHEMA_VERSION } from "./schema.ts";
import {
  chooseItem,
  dispatch,
  downloaded,
  journalLength,
  pick,
  withoutPickers,
} from "./support.ts";

const QUESTION = "Add bare.yaml to the open workspace, or open it in a new, empty workspace?";

function blockCount(page: Page): Promise<number> {
  return page.evaluate(() => Object.keys(window.__tilie.store().view.blocks).length);
}

test.describe("Open… with a manifest, without pickers", () => {
  test.beforeEach(async ({ page }) => {
    await withoutPickers(page);
    await page.goto("/");
    await page.waitForFunction(() => window.__tilie !== undefined);
  });

  test("imports into an empty workspace, then asks to add or to open anew", async ({ page }) => {
    await pick(page, "Open…", "nested.yaml", manifestFixture("nested"));
    await expect.poll(() => blockCount(page)).toBe(1);
    expect(await journalLength(page)).toBe(1);

    const bare = manifestFixture("bare");

    await pick(page, "Open…", "bare.yaml", bare);
    const dialog = page.getByRole("dialog", { name: QUESTION });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect.poll(() => blockCount(page)).toBe(2);

    const unsaved = await page.evaluate(() => window.__tilie.text());
    const download = downloaded(page.waitForEvent("download"));
    await pick(page, "Open…", "bare.yaml", bare);
    await dialog.getByRole("button", { name: "New workspace" }).click();
    expect(await download).toEqual(["untitled.tle.json", unsaved]);
    await expect.poll(() => blockCount(page)).toBe(1);
    expect(await journalLength(page)).toBe(1);
  });
});

/**
 * Pickers in the page: the open picker hands over one in-page file handle
 * holding `text` (its writes recorded in `window.writes`), whose write
 * permission is `permission`; the save picker records its calls in
 * `window.saves` and hands over a handle recording into `window.picked`.
 */
async function withPickers(page: Page, text: string, permission: PermissionState): Promise<void> {
  await page.addInitScript(
    ([held, state]) => {
      const record = window as unknown as {
        writes: string[];
        picked: string[];
        saves: number;
      };
      record.writes = [];
      record.picked = [];
      record.saves = 0;
      const handle = (name: string, writes: string[], content: string) => ({
        kind: "file",
        name,
        getFile: async () => new File([content], name),
        queryPermission: async () => state,
        requestPermission: async () => state,
        createWritable: async () => ({
          write: async (data: string) => {
            writes.push(data);
          },
          close: async () => undefined,
        }),
      });
      Object.assign(window, {
        showOpenFilePicker: async () => [handle("w.tle.json", record.writes, held)],
        showSaveFilePicker: async () => {
          record.saves += 1;
          return { ...handle("other.tle.json", record.picked, ""), queryPermission: undefined };
        },
      });
    },
    [text, permission] as const,
  );
}

/** What the in-page pickers recorded: writes into the opened file, save picker calls, writes into the picked one. */
function recorded(page: Page): Promise<[string[], number, string[]]> {
  return page.evaluate(() => {
    const record = window as unknown as { writes: string[]; picked: string[]; saves: number };
    return [record.writes, record.saves, record.picked];
  });
}

/** The text of a new, empty workspace, the opened file's. */
const EMPTY = writeWorkspace(createStore(emptyWorkspace()).snapshot());

/** The workspace's rules: one rule, a change that is no rename. */
const STYLED = { rules: [{ select: { element: "timeline" }, set: { stroke: "#0000FF" } }] };

/**
 * A new page whose pickers are in-page, the workspace opened from the
 * opened file and given rules of its own (one command), so it holds
 * unsaved changes.
 */
async function openFromHandle(page: Page, permission: PermissionState): Promise<void> {
  await withPickers(page, EMPTY, permission);
  await page.goto("/");
  await page.waitForFunction(() => window.__tilie !== undefined);
  await chooseItem(page, "Open…");
  await expect(page).toHaveTitle("w.tle.json – TimeLineEditor");
  const refusal = await page.evaluate(
    (graphical) =>
      window.__tilie
        .store()
        .dispatchUnknown({ type: "set", changes: [{ target: {}, values: { graphical } }] }),
    STYLED,
  );
  expect(refusal).toBe(null);
  await expect(page).toHaveTitle("• w.tle.json – TimeLineEditor");
}

test.describe("Save into the opened file", () => {
  test("Ctrl+S writes into the file it was opened from", async ({ page }) => {
    await openFromHandle(page, "granted");
    const text = await page.evaluate(() => window.__tilie.text());
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => recorded(page)).toEqual([[text], 0, []]);
    await expect(page).toHaveTitle("w.tle.json – TimeLineEditor");
  });

  test("Ctrl+S picks a file where the browser refuses writing", async ({ page }) => {
    await openFromHandle(page, "denied");
    const text = await page.evaluate(() => window.__tilie.text());
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => recorded(page)).toEqual([[], 1, [text]]);
    await expect(page).toHaveTitle("other.tle.json – TimeLineEditor");
  });

  test("Ctrl+S after a rename in the header picks a file", async ({ page }) => {
    await openFromHandle(page, "granted");
    await page.getByTestId("file-name").click();
    const field = page.getByRole("textbox", { name: "Workspace name" });
    await expect(field).toBeFocused();
    await field.fill("Variations");
    await field.press("Enter");
    await expect(page.getByTestId("file-name")).toHaveText("• Variations");
    await page.keyboard.press("ControlOrMeta+s");
    await expect
      .poll(() => recorded(page))
      .toEqual([[], 1, [await page.evaluate(() => window.__tilie.text())]]);
    await expect(page).toHaveTitle("other.tle.json – TimeLineEditor");
  });
});

/** The table fixture's manifest named LayerIt, naming its table as the story's steps do. */
const TABLES = path.join(packageDir, "fixtures", "tables", SCHEMA_VERSION);
const PARQUET = readFileSync(path.join(TABLES, "match_claims.parquet"));
const ANSWER = readFileSync(
  path.join(import.meta.dirname, "../packages/client/tests/data/match-claims.answer.bin"),
);
const STEP = manifestFixtureText().replace(
  "url: match_claims.parquet",
  "url: step1.match_claims.parquet",
);

function manifestFixtureText(): string {
  return readFileSync(
    path.join(packageDir, "fixtures", "tables", SCHEMA_VERSION, "tables.tts.yaml"),
    "utf8",
  ).replace(/^timelines:/m, "name: LayerIt\ntimelines:");
}

/**
 * A server answering its health and serving files from memory, its folder
 * called `LayerIt`: the folders `story` and `work`, `story` holding
 * `step1.yaml` and its MatchClaim table; every read and write recorded.
 */
async function withServerFiles(page: Page): Promise<{
  files: Map<string, string | Buffer>;
  writes: [string, string][];
  reads: string[];
  tables: number[];
}> {
  const files = new Map<string, string | Buffer>([
    ["story/step1.yaml", STEP],
    ["story/step1.match_claims.parquet", PARQUET],
  ]);
  const reads: string[] = [];
  const tables: number[] = [];
  await page.route("**/api/match-claims", (route) => {
    tables.push(route.request().postDataBuffer()?.length ?? 0);
    return route.fulfill({ body: ANSWER, contentType: "application/octet-stream" });
  });
  const folders: { [path: string]: string[] } = { "": ["story", "work"], story: [], work: [] };
  const writes: [string, string][] = [];
  await page.route("**/api/health", (route) =>
    route.fulfill({ json: { name: "tilie-server", version: "0.1.0", timetoalign: "1.2.0" } }),
  );
  await page.route("**/api/folders?*", (route) => {
    const at = new URL(route.request().url()).searchParams.get("path") ?? "";
    const names = folders[at];
    if (names === undefined) {
      return route.fulfill({ status: 404, json: { detail: "no such folder" } });
    }
    const prefix = at === "" ? "" : `${at}/`;
    const held = [...files.keys()].filter(
      (file) => file.startsWith(prefix) && !file.slice(prefix.length).includes("/"),
    );
    const entries = [
      ...names.map((name) => ({ name, kind: "folder" })),
      ...held.map((file) => ({ name: file.slice(prefix.length), kind: "file" })),
    ];
    return route.fulfill({ json: { path: at, entries } });
  });
  await page.route("**/api/files?*", (route) => {
    const at = new URL(route.request().url()).searchParams.get("path") ?? "";
    if (route.request().method() === "PUT") {
      const text = route.request().postData() ?? "";
      writes.push([at, text]);
      files.set(at, text);
      return route.fulfill({ json: { path: at, size: Buffer.byteLength(text) } });
    }
    reads.push(at);
    const found = files.get(at);
    return found === undefined
      ? route.fulfill({ status: 404, json: { detail: "no such file" } })
      : route.fulfill({ body: found, contentType: "application/octet-stream" });
  });
  return { files, writes, reads, tables };
}

/** Open the page as `tilie LayerIt/<open>` opens it, once more, and wait for the server's answer. */
async function openAt(page: Page, open: string): Promise<void> {
  await page.goto("about:blank");
  await page.goto(`/#token=e2e&folder=LayerIt&open=${encodeURIComponent(open)}`);
  await page.waitForFunction(() => window.__tilie?.health() !== null);
}

test.describe("Through the server's folder", () => {
  test.beforeEach(async ({ page }) => {
    await withoutPickers(page);
  });

  test("imports a manifest given by path, and a workspace given by path reads its tables and saves in place", async ({
    page,
  }) => {
    const { files, writes, reads, tables } = await withServerFiles(page);
    await openAt(page, "story/step1.yaml");
    await expect.poll(() => blockCount(page)).toBe(1);
    expect(new URL(page.url()).hash).toBe("");
    const [block = ""] = await page.evaluate(() => Object.keys(window.__tilie.store().view.blocks));
    const text = await page.evaluate(() => window.__tilie.text());
    const { folder, path: at } = JSON.parse(text).settings.manifests[block];
    expect([folder, at]).toEqual(["LayerIt", "story/step1.yaml"]);

    // The workspace lies in the server's folder, as a download moved there would.
    files.set("story/layerit.tle.json", text);
    await openAt(page, "story/layerit.tle.json");
    await expect(page).toHaveTitle("layerit.tle.json – TimeLineEditor");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    reads.length = 0;
    await page.getByTestId("matches").click();
    await expect.poll(() => tables.length).toBe(1);
    expect(reads).toEqual(["story/step1.match_claims.parquet"]);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const rules = [{ select: { element: "timeline" }, set: { stroke: "#0000FF" } }];
    expect(
      await dispatch(page, {
        type: "set",
        changes: [{ target: {}, values: { graphical: { rules } } }],
      }),
    ).toBeNull();
    await expect(page).toHaveTitle("• layerit.tle.json – TimeLineEditor");
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toEqual([
      "story/layerit.tle.json",
      await page.evaluate(() => window.__tilie.text()),
    ]);
    await expect(page).toHaveTitle("layerit.tle.json – TimeLineEditor");

    // Renamed, Save asks the browser where: a download, nothing written on the server.
    await page.getByTestId("file-name").click();
    const field = page.getByRole("textbox", { name: "Workspace name" });
    await field.fill("LayerIt");
    await field.press("Enter");
    const download = downloaded(page.waitForEvent("download"));
    await page.keyboard.press("ControlOrMeta+s");
    expect(await download).toEqual([
      "LayerIt.tle.json",
      await page.evaluate(() => window.__tilie.text()),
    ]);
    expect(writes.length).toBe(1);
  });

  test("axe-core reports no violation in the tables dialog asking where a missing table lies", async ({
    page,
  }) => {
    await withServerFiles(page);
    await page.route("**/api/files?*", (route) =>
      new URL(route.request().url()).searchParams.get("path") === "story/step1.match_claims.parquet"
        ? route.fulfill({ status: 404, json: { detail: "no such file" } })
        : route.fallback(),
    );
    await openAt(page, "story/step1.yaml");
    await expect.poll(() => blockCount(page)).toBe(1);
    await page.getByTestId("matches").click();
    const dialog = page.getByRole("dialog", {
      name: /^step1\.match_claims\.parquet is not beside/u,
    });
    await expect(dialog.getByRole("button", { name: "Locate…" })).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });

  test("axe-core reports no violation on the workspace's title, renamed and refusing a name", async ({
    page,
  }) => {
    const { files } = await withServerFiles(page);
    files.set("work/first.tle.json", EMPTY);
    await openAt(page, "work/first.tle.json");
    await expect(page).toHaveTitle("first.tle.json – TimeLineEditor");
    await page.getByTestId("file-name").click();
    const field = page.getByRole("textbox", { name: "Workspace name" });
    await field.fill("Second");
    await field.press("Enter");
    await expect(page.getByTestId("file-name")).toHaveText("• Second");
    await expect(page.getByText("— first.tle.json", { exact: true })).toBeVisible();
    expect(await violations(page)).toEqual([]);

    await page.getByTestId("file-name").click();
    await field.fill("");
    await field.press("Enter");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    expect(await violations(page)).toEqual([]);
  });
});

/** axe-core's violations on the whole page. */
async function violations(page: Page): Promise<unknown[]> {
  return (await new AxeBuilder({ page }).analyze()).violations;
}
