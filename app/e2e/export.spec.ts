/**
 * Exporting a package unchanged: the schema package's package fixture
 * `shared` opened with Open folder… and both manifests imported, Export
 * package… of the whole workspace posts first the header, the two
 * manifests and the package's six table and listing files, each its
 * file's bytes; answered as the server answers a request lacking the
 * source file of a parse (422, the file `bach/alignment.csv` needed), it
 * posts again exactly the request the server's recording of the package
 * route was made from (the same with `bach/alignment.csv` among the
 * files), so the recorded answer is the server's answer to it; the zip
 * downloaded is that answer, and each of its entries is the source file of
 * its path, byte for byte. Derivation in `README.md` ("export.spec.ts").
 */

import { createHash } from "node:crypto";
import { cpSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { packageDir, SCHEMA_VERSION } from "./schema.ts";
import { chooseItem } from "./support.ts";
import { openPage } from "./tablesServer.ts";

/** fflate, the zip codec the editor reads zips with, from the editor's own dependencies. */
const { unzipSync } = createRequire(
  path.join(import.meta.dirname, "../packages/editor/package.json"),
)("fflate") as { unzipSync(zip: Uint8Array): Record<string, Uint8Array> };

/** The schema package's package fixture `shared`. */
const SHARED = path.join(packageDir, "fixtures", "packages", SCHEMA_VERSION, "shared");

/** The server's recorded answer to the export of `shared` whole. */
const ANSWER = readFileSync(
  path.join(import.meta.dirname, "../packages/client/tests/data/packages.answer.bin"),
);

/** The manifests, then the other files the export of `shared` sends, by path. */
const MANIFESTS = ["bach.tts.yaml", "handel.tts.yaml"];
/** The source file of the fixture's parse, which the server names as needed. */
const PARSE_SOURCE = "bach/alignment.csv";
const FILES = [
  "package.yaml",
  "registry.parquet",
  "tables/MatchClaim/part_a.parquet",
  "tables/Note/part_a.parquet",
  "tables/Note/part_b.parquet",
  "tables/parses.parquet",
];

/** `value` as 4 little-endian bytes. */
function lengthOf(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
}

/**
 * The request posting `files` of `shared` (by code point, as the editor
 * lists them) after its manifests; with the parse's source file, the one
 * the recording was made from, as the server's recording script builds it.
 */
function requestOf(files: readonly string[]): Buffer {
  const header = {
    name: null,
    manifests: MANIFESTS.map((file, at) => ({ file, text: at + 1, source: 0, path: file })),
    sources: [
      { files: Object.fromEntries(files.map((file, at) => [file, MANIFESTS.length + at + 1])) },
    ],
  };
  const parts = [
    Buffer.from(JSON.stringify(header)),
    ...[...MANIFESTS, ...files].map((file) => readFileSync(path.join(SHARED, file))),
  ];
  return Buffer.concat(parts.flatMap((part) => [lengthOf(part.length), part]));
}

/** The server's answer to a request lacking the parse's source file (its tests README, "Packages"). */
const NEEDED = JSON.stringify({
  detail: {
    path: ["sources"],
    message: `the parses name source files the request does not carry: '${PARSE_SOURCE}' of source 0`,
    needed: [{ source: 0, path: PARSE_SOURCE }],
  },
});

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("a package exported unchanged posts its own files and downloads them byte for byte", async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(
    browserName === "webkit",
    "WebKit hands a route no body of a request posted as a Blob, so the request cannot be compared",
  );
  const posted: Buffer[] = [];
  await openPage(page);
  await page.route("**/api/packages", async (route) => {
    posted.push(route.request().postDataBuffer() ?? Buffer.alloc(0));
    if (posted.length === 1) {
      await route.fulfill({ status: 422, contentType: "application/json", body: NEEDED });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/zip",
      headers: { "Tilie-Warnings": "[]" },
      body: ANSWER,
    });
  });
  const folder = testInfo.outputPath("shared");
  cpSync(SHARED, folder, { recursive: true });

  const chooser = page.waitForEvent("filechooser");
  await chooseItem(page, "Open folder…");
  await (await chooser).setFiles(folder);
  const importing = page.getByRole("dialog", { name: "Import manifests" });
  await importing.getByRole("button", { name: "Import" }).click();
  await expect(importing).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => Object.keys(window.__tilie.store().view.blocks).length))
    .toBe(2);

  await chooseItem(page, "Export package…");
  const dialog = page.getByRole("dialog", { name: "Export package" });
  await expect(
    dialog.getByRole("radio", { name: "The whole workspace (2 manifests)" }),
  ).toBeChecked();
  await expect(
    dialog.getByRole("radio", { name: "The selected blocks (2 manifests)" }),
  ).toBeEnabled();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export" }).click();
  const done = await download;

  expect(posted).toHaveLength(2);
  expect(posted[0]?.equals(requestOf(FILES))).toBe(true);
  expect(posted[1]?.equals(requestOf([PARSE_SOURCE, ...FILES]))).toBe(true);
  expect(done.suggestedFilename()).toBe("untitled.zip");
  const zip = readFileSync(await done.path());
  expect(zip.equals(ANSWER)).toBe(true);
  const entries = unzipSync(new Uint8Array(zip));
  expect(Object.keys(entries)).toEqual([
    "package.yaml",
    ...MANIFESTS,
    PARSE_SOURCE,
    ...FILES.filter((file) => file !== "package.yaml"),
  ]);
  for (const [name, bytes] of Object.entries(entries)) {
    expect(sha256(bytes), name).toBe(sha256(readFileSync(path.join(SHARED, name))));
  }
});
