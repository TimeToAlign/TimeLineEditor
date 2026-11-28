/** Opening folders and packages; the cases are derived in `README.md` ("Opening folders and packages"). */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { MatchClaimTable } from "@timetoalign/tilie-client";
import { DEFAULT_USER, isLoadError, readManifestFile } from "@timetoalign/tilie-core";
import { fontMetrics } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import type { TableChoice, TableRequest } from "../src/matchClaims.svelte.ts";
import type { MessageLevel } from "../src/messages.svelte.ts";
import type { FolderSource } from "../src/sources.ts";
import { fromFileList } from "../src/sources.ts";
import type { Candidate, ImportChoice } from "../src/workspaceSession.svelte.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { heldFolder, matchTable } from "./matches.ts";
import { fixtureText } from "./support.ts";

/** The schema package's package fixture `shared`, on disk. */
const SHARED = path.join(
  path.dirname(createRequire(import.meta.url).resolve("@timetoalign/timetoshare/package.json")),
  "fixtures",
  "packages",
  "0.2.0",
  "shared",
);

/** Every file below `root`, by its path relative to it. */
function filesBelow(root: string, prefix = ""): string[] {
  return readdirSync(path.join(root, prefix)).flatMap((name) => {
    const relative = prefix === "" ? name : `${prefix}/${name}`;
    return statSync(path.join(root, relative)).isDirectory()
      ? filesBelow(root, relative)
      : [relative];
  });
}

/** The fixture `shared` as the folder dialog gives it: every file, below the folder `shared`. */
function sharedFolder(): FolderSource {
  return fromFileList(
    filesBelow(SHARED).map((relative) => {
      const file = new File([readFileSync(path.join(SHARED, relative))], path.basename(relative));
      Object.defineProperty(file, "webkitRelativePath", { value: `shared/${relative}` });
      return file;
    }),
  );
}

/** The SHA-256 digest of `bytes` (a text as UTF-8), as Node computes it. */
function digestOf(bytes: string | Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const canvas = {
  visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
  focus: () => undefined,
};

/** The posted messages, as [level, text]. */
type Posted = [MessageLevel, string][];

/** A session posting into `posted`, reading tables through `server` (answered), asking through `ask`. */
function sessionOf(
  posted: Posted,
  options: {
    server?: { files: (readonly Blob[])[]; table: MatchClaimTable } | null;
    ask?: (request: TableRequest) => Promise<TableChoice | null>;
  } = {},
): WorkspaceSession {
  const { server = null, ask } = options;
  return new WorkspaceSession({
    post: (level, text) => void posted.push([level, text]),
    author: () => DEFAULT_USER.name,
    matchClaims:
      server === null
        ? null
        : {
            matchClaims: async (_manifest, files) => {
              server.files.push(files);
              return server.table;
            },
            matchClaimProvenance: async () => [],
            believeMatchClaim: async () => new Blob([]),
            matchClaimEvents: async () => [],
          },
    askTables: ask ?? null,
    computes: () => true,
  });
}

/** What a candidate shows: its folder's name, path, label and the block holding it. */
const shown = ({ source, path: at, label, openAs }: Candidate) => [
  source?.name ?? null,
  at,
  label,
  openAs,
];

/** Import every manifest of `choice`, those named `checked` checked. */
function importing(session: WorkspaceSession, choice: ImportChoice, checked: readonly string[]) {
  const all = [...choice.packages.flatMap(({ manifests }) => manifests), ...choice.loose];
  const ticked = new Set(all.filter((candidate) => checked.includes(candidate.path)));
  return session.importChosen(choice, ticked, canvas, fontMetrics);
}

const PACKAGE_NAME = "Two manifests sharing their registry and tables";

describe("a package", () => {
  it("is offered with its manifests in its order", async () => {
    const choice = await sessionOf([]).scan([sharedFolder()], []);
    expect(
      choice.packages.map(({ source, path: at, name, manifests }) => [
        source.name,
        at,
        name,
        manifests.map(shown),
      ]),
    ).toEqual([
      [
        "shared",
        "package.yaml",
        PACKAGE_NAME,
        [
          ["shared", "bach.tts.yaml", "Bach", null],
          ["shared", "handel.tts.yaml", "Handel", null],
        ],
      ],
    ]);
    expect([choice.loose, choice.problems]).toEqual([[], []]);
  });

  it("says what it lists that is not in the folder, and a package it cannot read", async () => {
    const bach = new Blob([readFileSync(path.join(SHARED, "bach.tts.yaml"))]);
    const listing = [
      "manifests:",
      ...["bach.tts.yaml", "gone.tts.yaml", "../out.tts.yaml"].flatMap((url) => [
        "  -",
        "    media_type: application/yaml",
        `    url: ${url}`,
      ]),
      "tables:",
      "  -",
      "    media_type: application/vnd.apache.parquet",
      "    type: Registry",
      "    url: registry.parquet",
      'timetoshare: "0.2.0"',
      "",
    ].join("\n");
    const listed = heldFolder("p", { "package.yaml": new Blob([listing]), "bach.tts.yaml": bach });
    const choice = await sessionOf([]).scan([listed], []);
    expect(choice.packages.map(({ manifests }) => manifests.map(shown))).toEqual([
      [["p", "bach.tts.yaml", "Bach", null]],
    ]);
    expect(choice.problems).toEqual([
      "gone.tts.yaml, listed by p/package.yaml, is not in the folder p.",
      "../out.tts.yaml, listed by p/package.yaml, is not in the folder p.",
    ]);

    const unversioned = heldFolder("p", { "package.yaml": new Blob(["manifests: []\n"]) });
    expect((await sessionOf([]).scan([unversioned], [])).problems).toEqual([
      "p/package.yaml is not a package TimeLineEditor can read: #: not a TimeToShare package",
    ]);
  });
});

describe("importing what was chosen", () => {
  it("imports every manifest of a package, the unchecked ones hidden", async () => {
    const posted: Posted = [];
    const session = sessionOf(posted);
    const choice = await session.scan([sharedFolder()], []);
    const blocks = await importing(session, choice, ["bach.tts.yaml"]);
    expect(blocks).toHaveLength(2);
    const [bach = "", handel = ""] = blocks;
    const { view } = session.store;
    expect([view.blocks[bach]?.manifest.name, view.blocks[bach]?.hidden]).toEqual([
      "Bach",
      undefined,
    ]);
    expect([view.blocks[handel]?.manifest.name, view.blocks[handel]?.hidden]).toEqual([
      "Handel",
      true,
    ]);
    expect(session.store.journal).toHaveLength(2);
    for (const [block, file] of [
      [bach, "bach.tts.yaml"],
      [handel, "handel.tts.yaml"],
    ] as const) {
      const bytes = readFileSync(path.join(SHARED, file));
      const read = readManifestFile(bytes.toString("utf8"));
      if (isLoadError(read)) throw new Error(`${file} is refused`);
      expect(view.settings.manifests[block]).toEqual({
        ...read.file,
        folder: "shared",
        path: file,
        sha256: digestOf(bytes),
      });
    }
    expect([...session.selection.values()]).toEqual([{ block: bach }]);
    expect([session.missingFolders(), posted]).toEqual([[], []]);
  });

  it("imports no manifest twice", async () => {
    const posted: Posted = [];
    const session = sessionOf(posted);
    const folder = sharedFolder();
    const [bach, handel] = await importing(session, await session.scan([folder], []), [
      "bach.tts.yaml",
    ]);
    const again = await session.scan([folder], []);
    expect(again.packages.map(({ manifests }) => manifests.map(({ openAs }) => openAs))).toEqual([
      [bach, handel],
    ]);
    expect(await importing(session, again, ["bach.tts.yaml", "handel.tts.yaml"])).toEqual([]);
    expect(posted).toEqual([
      ["warning", 'Bach is already open as "Bach", which is now selected.'],
      ["warning", 'Handel is already open as "Handel".'],
    ]);
    expect([...session.selection.values()]).toEqual([{ block: bach }]);
  });

  it("offers manifests outside packages, and refuses the same bytes given alone", async () => {
    const bare = fixtureText("bare");
    const posted: Posted = [];
    const session = sessionOf(posted);
    const loose = heldFolder("loose", {
      "a.tts.yaml": new Blob([bare]),
      "b.yaml": new Blob([bare]),
      "notes.txt": new Blob(["notes"]),
    });
    const plain = heldFolder("plain", {
      "x.yaml": new Blob([bare]),
      "y.json": new Blob(['{"timetoshare": "0.2.0"}']),
      "big.yaml": new Blob([`${bare}# ${"x".repeat(1024 * 1024)}\n`]),
    });
    const alone = new File([bare], "bare.yaml");
    const choice = await session.scan([loose, plain], [alone]);
    expect([choice.packages, choice.problems]).toEqual([[], []]);
    expect(choice.loose.map(shown)).toEqual([
      ["loose", "a.tts.yaml", "a.tts.yaml", null],
      ["plain", "x.yaml", "x.yaml", null],
      [null, "bare.yaml", "bare.yaml", null],
    ]);
    expect(await importing(session, choice, [])).toEqual([]);
    const blocks = await importing(session, choice, ["a.tts.yaml", "x.yaml", "bare.yaml"]);
    expect(blocks).toHaveLength(2);
    expect(
      blocks.map((block) => {
        const { folder, path: at } = session.store.view.settings.manifests[block] ?? {};
        return [folder, at];
      }),
    ).toEqual([
      ["loose", "a.tts.yaml"],
      ["plain", "x.yaml"],
    ]);
    expect(posted).toEqual([
      ["warning", 'bare.yaml is already open as "Anonymous bundle", which is now selected.'],
    ]);
  });

  it("imports files picked alone by their bytes, whatever their names", async () => {
    const posted: Posted = [];
    const session = sessionOf(posted);
    const picked = (text: string) => ({
      name: "m.yaml",
      file: new File([text], "m.yaml"),
      handle: null,
    });
    const blocks = await session.importPicked(
      [picked(fixtureText("bare")), picked(fixtureText("with_region"))],
      canvas,
      fontMetrics,
    );
    expect(blocks).toHaveLength(2);
    expect(blocks.map((block) => session.store.view.settings.manifests[block]?.sha256)).toEqual([
      digestOf(fixtureText("bare")),
      digestOf(fixtureText("with_region")),
    ]);
    expect(posted).toEqual([]);
    expect(await session.importPicked([picked(fixtureText("bare"))], canvas, fontMetrics)).toEqual(
      [],
    );
    expect(posted).toEqual([
      ["warning", 'm.yaml is already open as "Anonymous bundle", which is now selected.'],
    ]);
  });
});

/** The workspace of a session that imported the package `shared`, Bach checked, as Save writes it. */
async function sharedWorkspace(): Promise<string> {
  const session = sessionOf([]);
  await importing(session, await session.scan([sharedFolder()], []), ["bach.tts.yaml"]);
  return session.text();
}

describe("folders a workspace names", () => {
  it("are missing until granted, under any name", async () => {
    const session = sessionOf([]);
    expect(session.open(await sharedWorkspace())).toBe(null);
    expect(session.missingFolders()).toEqual(["shared"]);
    const [block = ""] = Object.keys(session.store.view.blocks);
    const file = session.store.view.settings.manifests[block];
    if (file === undefined) throw new Error("no manifest file");
    const { folder: _, ...unfoldered } = file;
    expect(session.store.configure({ manifests: { [block]: unfoldered } })).toBe(null);
    expect(session.missingFolders()).toEqual(["", "shared"]);
    session.grant(sharedFolder());
    expect(session.missingFolders()).toEqual([""]);
    session.grant(heldFolder("other", {}), "");
    expect(session.missingFolders()).toEqual([]);
  });

  it("hold the tables back until they are granted, then read them silently", async () => {
    const posted: Posted = [];
    const files: (readonly Blob[])[] = [];
    const questions: TableRequest[] = [];
    const session = sessionOf(posted, {
      server: { files, table: matchTable() },
      ask: async (request) => {
        questions.push(request);
        return null;
      },
    });
    expect(session.open(await sharedWorkspace())).toBe(null);
    await session.loadNamedTables();
    expect(questions.map(({ manifest, question }) => [manifest, question])).toEqual([
      ["Bach", { kind: "folder", name: "shared", locate: expect.any(Function) }],
    ]);
    expect([files, posted]).toEqual([[], [["info", "No MatchClaim table loaded."]]]);
    posted.length = 0;
    session.grant(sharedFolder());
    const part = readFileSync(path.join(SHARED, "tables", "MatchClaim", "part_a.parquet"));
    await expect.poll(() => posted.length).toBe(2);
    expect(posted).toEqual([
      ["info", "Loaded the MatchClaims of tables/MatchClaim/."],
      ["info", "Loaded the MatchClaims of tables/MatchClaim/."],
    ]);
    expect(
      await Promise.all(
        files.map((sent) =>
          Promise.all(sent.map(async (file) => Buffer.from(await file.arrayBuffer()))),
        ),
      ),
    ).toEqual([[part], [part]]);
  });

  it("are granted when chosen in answer to the question", async () => {
    const posted: Posted = [];
    const files: (readonly Blob[])[] = [];
    const folder = sharedFolder();
    const session = sessionOf(posted, {
      server: { files, table: matchTable() },
      ask: async () => ({ folder }),
    });
    expect(session.open(await sharedWorkspace())).toBe(null);
    await session.loadNamedTables();
    await expect.poll(() => posted.length).toBe(2);
    expect(session.missingFolders()).toEqual([]);
    expect(posted).toEqual([
      ["info", "Loaded the MatchClaims of tables/MatchClaim/."],
      ["info", "Loaded the MatchClaims of tables/MatchClaim/."],
    ]);
    expect(files).toHaveLength(2);
  });
});
