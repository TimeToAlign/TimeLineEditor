/** Opening folders and packages; the cases are derived in `README.md` ("Opening folders and packages"). */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { FolderListing, MatchClaimTable } from "@timetoalign/tilie-client";
import { ServerError } from "@timetoalign/tilie-client";
import type { Address, Problem } from "@timetoalign/tilie-core";
import { DEFAULT_USER, isLoadError, readManifestFile } from "@timetoalign/tilie-core";
import { fontMetrics } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import type { Candidate, ImportChoice } from "../src/importer.svelte.ts";
import type { TableChoice, TableRequest } from "../src/matchClaims.svelte.ts";
import type { MessageLevel } from "../src/messages.svelte.ts";
import type { FolderSource } from "../src/sources.ts";
import { fromFileList } from "../src/sources.ts";
import type { SessionFiles } from "../src/workspaceSession.svelte.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { heldFolder, matchTable, SHARED, sharedFolder } from "./matches.ts";
import { fixtureText } from "./support.ts";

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
    matchesShown?: () => boolean;
    files?: SessionFiles;
    /** Where the details of each message posted go, in the order posted. */
    details?: (readonly string[])[];
  } = {},
): WorkspaceSession {
  const { server = null, ask, matchesShown, files, details } = options;
  return new WorkspaceSession({
    post: (level, text, _problems, listed = []) => {
      posted.push([level, text]);
      details?.push(listed);
    },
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
    ...(matchesShown === undefined ? {} : { matchesShown }),
    ...(files === undefined ? {} : { files: () => files }),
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
  return session.importer.importChosen(choice, ticked, canvas, fontMetrics);
}

const PACKAGE_NAME = "Two manifests sharing their registry and tables";

describe("a package", () => {
  it("is offered with its manifests in its order", async () => {
    const choice = await sessionOf([]).importer.scan([sharedFolder()], []);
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
    const choice = await sessionOf([]).importer.scan([listed], []);
    expect(choice.packages.map(({ manifests }) => manifests.map(shown))).toEqual([
      [["p", "bach.tts.yaml", "Bach", null]],
    ]);
    expect(choice.problems).toEqual([
      "gone.tts.yaml, listed by p/package.yaml, is not in the folder p.",
      "../out.tts.yaml, listed by p/package.yaml, is not in the folder p.",
    ]);

    const unversioned = heldFolder("p", { "package.yaml": new Blob(["manifests: []\n"]) });
    expect((await sessionOf([]).importer.scan([unversioned], [])).problems).toEqual([
      "p/package.yaml is not a package TimeLineEditor can read: #: not a TimeToShare package",
    ]);
  });
});

describe("importing what was chosen", () => {
  it("imports every manifest of a package, the unchecked ones hidden", async () => {
    const posted: Posted = [];
    const session = sessionOf(posted);
    const choice = await session.importer.scan([sharedFolder()], []);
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
    expect([session.folders.missingFolders(), posted]).toEqual([[], []]);
  });

  it("imports no manifest twice", async () => {
    const posted: Posted = [];
    const details: (readonly string[])[] = [];
    const session = sessionOf(posted, { details });
    const folder = sharedFolder();
    const [bach, handel] = await importing(session, await session.importer.scan([folder], []), [
      "bach.tts.yaml",
    ]);
    const again = await session.importer.scan([folder], []);
    expect(again.packages.map(({ manifests }) => manifests.map(({ openAs }) => openAs))).toEqual([
      [bach, handel],
    ]);
    expect(await importing(session, again, ["bach.tts.yaml", "handel.tts.yaml"])).toEqual([]);
    expect(posted).toEqual([
      ["warning", "2 manifests are already open; the shown blocks holding them are now selected."],
    ]);
    expect(details).toEqual([
      ['Bach is already open as "Bach"', 'Handel is already open as "Handel"'],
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
    const choice = await session.importer.scan([loose, plain], [alone]);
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
    expect(posted).toEqual([["warning", 'bare.yaml is already open as "Anonymous bundle".']]);
  });

  it("imports files picked alone by their bytes, whatever their names", async () => {
    const posted: Posted = [];
    const session = sessionOf(posted);
    const pickAlone = async (texts: readonly string[]) => {
      const choice = await session.importer.scan(
        [],
        texts.map((text) => new File([text], "m.yaml")),
      );
      return session.importer.importChosen(choice, new Set(choice.loose), canvas, fontMetrics);
    };
    const blocks = await pickAlone([fixtureText("bare"), fixtureText("with_region")]);
    expect(blocks).toHaveLength(2);
    expect(
      blocks.map((block) => {
        const { folder, path: at, sha256 } = session.store.view.settings.manifests[block] ?? {};
        return [folder, at, sha256];
      }),
    ).toEqual([
      [undefined, undefined, digestOf(fixtureText("bare"))],
      [undefined, undefined, digestOf(fixtureText("with_region"))],
    ]);
    expect(posted).toEqual([]);
    expect(await pickAlone([fixtureText("bare")])).toEqual([]);
    expect(posted).toEqual([
      ["warning", 'm.yaml is already open as "Anonymous bundle", which is now selected.'],
    ]);
  });
});

/** The workspace of a session that imported the package `shared`, Bach checked, as Save writes it. */
async function sharedWorkspace(): Promise<string> {
  const session = sessionOf([]);
  await importing(session, await session.importer.scan([sharedFolder()], []), ["bach.tts.yaml"]);
  return session.text();
}

describe("folders a workspace names", () => {
  it("are missing until granted, under any name", async () => {
    const session = sessionOf([]);
    expect(session.open(await sharedWorkspace())).toBe(null);
    expect(session.folders.missingFolders()).toEqual(["shared"]);
    const [block = ""] = Object.keys(session.store.view.blocks);
    const file = session.store.view.settings.manifests[block];
    if (file === undefined) throw new Error("no manifest file");
    const { folder: _, ...unfoldered } = file;
    expect(session.store.configure({ manifests: { [block]: unfoldered } })).toBe(null);
    expect(session.folders.missingFolders()).toEqual(["", "shared"]);
    session.folders.grant(sharedFolder(), "shared");
    expect(session.folders.missingFolders()).toEqual([""]);
    session.folders.grant(heldFolder("other", {}), "");
    expect(session.folders.missingFolders()).toEqual([]);
    expect(session.open(await sharedWorkspace())).toBe(null);
    expect(session.folders.missingFolders()).toEqual(["shared"]);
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
    await session.tableLoader.loadNamedTables();
    expect(questions.map(({ manifest, question }) => [manifest, question])).toEqual([
      [
        "Bach",
        {
          kind: "folder",
          name: "shared",
          locate: expect.any(Function),
          locateZip: expect.any(Function),
        },
      ],
    ]);
    expect([files, posted]).toEqual([[], [["info", "No MatchClaim table loaded."]]]);
    posted.length = 0;
    session.folders.grant(sharedFolder(), "shared");
    const part = readFileSync(path.join(SHARED, "tables", "MatchClaim", "part_a.parquet"));
    await expect.poll(() => posted.length).toBe(1);
    expect(posted).toEqual([["info", "Loaded the MatchClaims of tables/MatchClaim/."]]);
    expect(
      await Promise.all(
        files.map((sent) =>
          Promise.all(sent.map(async (file) => Buffer.from(await file.arrayBuffer()))),
        ),
      ),
    ).toEqual([[part]]);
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
    await session.tableLoader.loadNamedTables();
    await expect.poll(() => posted.length).toBe(1);
    expect(session.folders.missingFolders()).toEqual([]);
    expect(posted).toEqual([["info", "Loaded the MatchClaims of tables/MatchClaim/."]]);
    expect(files).toHaveLength(1);
  });
});

describe("granting what was handed over", () => {
  it("posts a failure of the tables waiting for a folder granted", async () => {
    const posted: Posted = [];
    let answer: TableChoice | null = null;
    const session = sessionOf(posted, {
      server: { files: [], table: matchTable() },
      ask: async () => answer,
    });
    expect(session.open(await sharedWorkspace())).toBe(null);
    await session.tableLoader.loadNamedTables();
    posted.length = 0;
    const held = (file: string) => new Blob([readFileSync(path.join(SHARED, file))]);
    const tableless = heldFolder("shared", {
      "bach.tts.yaml": held("bach.tts.yaml"),
      "handel.tts.yaml": held("handel.tts.yaml"),
    });
    answer = { folder: tableless };
    session.folders.grant(tableless, "shared");
    await expect.poll(() => posted.length).toBe(1);
    expect(posted).toEqual([
      [
        "error",
        "The MatchClaim tables waiting for the folder shared were not loaded: a folder was chosen where the question asked for a table",
      ],
    ]);
  });

  /** The folder dialog's file list of a folder named `name` holding `held` (path → text). */
  function listed(name: string, held: Readonly<Record<string, string>>): FolderSource {
    return fromFileList(
      Object.entries(held).map(([at, text]) => {
        const file = new File([text], path.basename(at));
        Object.defineProperty(file, "webkitRelativePath", { value: `${name}/${at}` });
        return file;
      }),
    );
  }

  /** The block of `session` whose manifest is called `name`. */
  function blockNamed(session: WorkspaceSession, name: string): string {
    const found = Object.entries(session.store.view.blocks).find(
      ([, block]) => block.manifest.name === name,
    );
    if (found === undefined) throw new Error(`no block holds ${name}`);
    return found[0];
  }

  it("tells two folders of one name apart", async () => {
    const posted: Posted = [];
    const session = sessionOf(posted);
    const first = listed("data", { "m.tts.yaml": fixtureText("bare"), "t.parquet": "one" });
    const second = listed("data", { "m.tts.yaml": fixtureText("with_region"), "t.parquet": "two" });
    const [a = ""] = await importing(session, await session.importer.scan([first], []), [
      "m.tts.yaml",
    ]);
    const choice = await session.importer.scan([second], []);
    expect(choice.loose.map(shown)).toEqual([["data", "m.tts.yaml", "m.tts.yaml", null]]);
    const [b = ""] = await importing(session, choice, ["m.tts.yaml"]);
    const { manifests } = session.store.view.settings;
    expect([manifests[a]?.folder, manifests[b]?.folder]).toEqual(["data", "data (2)"]);
    expect([session.folders.missingFolders(), posted]).toEqual([[], []]);
    // Each block's place is its own folder, whose files are its own.
    const texts = await Promise.all(
      [a, b].map(async (block) => {
        const file = manifests[block];
        const source = file?.folder === "data" ? first : second;
        return (await source.read("t.parquet"))?.text();
      }),
    );
    expect(texts).toEqual(["one", "two"]);
    const again = await session.importer.scan(
      [listed("data", { "m.tts.yaml": fixtureText("bare"), "t.parquet": "one" })],
      [],
    );
    expect(again.loose.map(({ openAs }) => openAs)).toEqual([a]);

    const both = sessionOf([]);
    const together = await both.importer.scan(
      [
        listed("data", { "m.tts.yaml": fixtureText("bare") }),
        listed("data", { "m.tts.yaml": fixtureText("with_region") }),
      ],
      [],
    );
    const blocks = await importing(both, together, ["m.tts.yaml"]);
    expect(blocks.map((block) => both.store.view.settings.manifests[block]?.folder)).toEqual([
      "data",
      "data (2)",
    ]);
  });

  it("reads a block's tables from its own folder of two of one name", async () => {
    const files: (readonly Blob[])[] = [];
    const session = sessionOf([], { server: { files, table: matchTable() } });
    const manifest = readFileSync(path.join(SHARED, "bach.tts.yaml"), "utf8");
    const part = (text: string) => ({
      "m.tts.yaml": `${manifest}# ${text}\n`,
      "tables/MatchClaim/part_a.parquet": text,
    });
    const first = listed("data", part("one"));
    const second = listed("data", part("two"));
    await importing(session, await session.importer.scan([first], []), ["m.tts.yaml"]);
    await importing(session, await session.importer.scan([second], []), ["m.tts.yaml"]);
    await session.tableLoader.loadNamedTables();
    expect(await Promise.all(files.map(([file]) => file?.text()))).toEqual(["one", "two"]);
  });

  it("refuses the same bytes alone and in a folder, either way round", async () => {
    const bare = fixtureText("bare");
    const posted: Posted = [];
    const session = sessionOf(posted);
    const alone = await session.importer.scan([], [new File([bare], "m.yaml")]);
    const [picked] = await session.importer.importChosen(
      alone,
      new Set(alone.loose),
      canvas,
      fontMetrics,
    );
    const folder = await session.importer.scan(
      [heldFolder("f", { "m.tts.yaml": new Blob([bare]) })],
      [],
    );
    expect(folder.loose.map(({ openAs }) => openAs)).toEqual([picked]);
    expect(
      await session.importer.importChosen(folder, new Set(folder.loose), canvas, fontMetrics),
    ).toEqual([]);
    expect(posted).toEqual([
      ["warning", 'm.tts.yaml is already open as "Anonymous bundle", which is now selected.'],
    ]);

    const other = sessionOf([]);
    const inFolder = await other.importer.scan(
      [heldFolder("f", { "m.tts.yaml": new Blob([bare]) })],
      [],
    );
    const [held] = await other.importer.importChosen(
      inFolder,
      new Set(inFolder.loose),
      canvas,
      fontMetrics,
    );
    const again = await other.importer.scan([], [new File([bare], "m.yaml")]);
    expect(again.loose.map(({ openAs }) => openAs)).toEqual([held]);

    const two = sessionOf([]);
    const choice = await two.importer.scan(
      [
        heldFolder("f", { "m.tts.yaml": new Blob([bare]) }),
        heldFolder("g", { "m.tts.yaml": new Blob([bare]) }),
      ],
      [],
    );
    expect(
      await two.importer.importChosen(choice, new Set(choice.loose), canvas, fontMetrics),
    ).toHaveLength(2);
  });

  it("grants a folder handed over under the name of a missing one, importing nothing", async () => {
    const posted: Posted = [];
    const files: (readonly Blob[])[] = [];
    const session = sessionOf(posted, {
      server: { files, table: matchTable() },
      ask: async () => null,
    });
    expect(session.open(await sharedWorkspace())).toBe(null);
    await session.tableLoader.loadNamedTables();
    posted.length = 0;
    const choice = await session.importer.scan([sharedFolder()], []);
    expect(session.folders.missingFolders()).toEqual([]);
    expect(choice.packages.map(({ manifests }) => manifests.map(({ openAs }) => openAs))).toEqual([
      [blockNamed(session, "Bach"), blockNamed(session, "Handel")],
    ]);
    await expect.poll(() => posted.length).toBe(1);
    expect(files).toHaveLength(1);
  });

  it("loads the tables of shown blocks, and of a block shown again", async () => {
    for (const shownNow of [true, false]) {
      const posted: Posted = [];
      const files: (readonly Blob[])[] = [];
      const session = sessionOf(posted, {
        server: { files, table: matchTable() },
        matchesShown: () => shownNow,
      });
      expect(session.open(await sharedWorkspace())).toBe(null);
      session.folders.grant(sharedFolder(), "shared");
      await session.tableLoader.loadNamedTables();
      expect([files.length, posted]).toEqual([
        1,
        [["info", "Loaded the MatchClaims of tables/MatchClaim/."]],
      ]);
      const handel = blockNamed(session, "Handel");
      expect(session.tables.of(handel)).toBe(null);
      expect(
        session.store.dispatch({
          type: "set",
          changes: [{ target: { block: handel }, values: { hidden: false } }],
        }),
      ).toBe(null);
      if (shownNow) {
        await expect.poll(() => files.length).toBe(2);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(files).toHaveLength(1);
        await session.tableLoader.loadNamedTables();
        expect(files).toHaveLength(2);
      }
      expect(session.tables.of(handel)).not.toBe(null);
    }
  });
});

describe("the server's folder by path", () => {
  const TREE: Record<string, FolderListing["entries"]> = {
    "": [
      { name: "pkg", kind: "folder" },
      { name: "loose", kind: "folder" },
      { name: "story", kind: "folder" },
    ],
  };
  const PACKAGE = [
    "manifests:",
    "  -",
    "    media_type: application/yaml",
    "    url: one.tts.yaml",
    "tables:",
    "  -",
    "    media_type: application/vnd.apache.parquet",
    "    type: Registry",
    "    url: registry.parquet",
    'timetoshare: "0.2.0"',
    "",
  ].join("\n");
  const FILES: Readonly<Record<string, string>> = {
    "pkg/package.yaml": PACKAGE,
    "pkg/one.tts.yaml": fixtureText("bare"),
    "loose/two.tts.yaml": fixtureText("with_region"),
    "story/step1.tts.yaml": fixtureText("bare"),
  };

  function served() {
    const asked: string[] = [];
    const files: SessionFiles = {
      listFolder: async (at) => {
        asked.push(`list ${at}`);
        return { path: at, entries: TREE[at] ?? [] };
      },
      readFile: async (at) => {
        asked.push(`read ${at}`);
        const text = FILES[at];
        if (text === undefined) throw new ServerError("status", 404, "no such file");
        return new Blob([text]);
      },
      writeFile: async () => ({ path: "", size: 0 }),
    };
    return { files, asked };
  }

  it("reads only the file it opens, or the package and what it lists", async () => {
    const one = served();
    const manifest = await sessionOf([], { files: one.files }).openServerPath(
      "story/step1.tts.yaml",
      "LayerIt",
    );
    expect(
      manifest.kind === "folder" && [manifest.choice.packages, manifest.choice.loose.map(shown)],
    ).toEqual([[], [["LayerIt", "story/step1.tts.yaml", "step1.tts.yaml", null]]]);
    expect(one.asked).toEqual(["read story/step1.tts.yaml"]);

    const two = served();
    const opened = await sessionOf([], { files: two.files }).openServerPath(
      "pkg/package.yaml",
      "LayerIt",
    );
    expect(
      opened.kind === "folder" && [
        opened.choice.packages.map(({ path: at, manifests }) => [at, manifests.map(shown)]),
        opened.choice.loose,
      ],
    ).toEqual([
      [["pkg/package.yaml", [["LayerIt", "pkg/one.tts.yaml", "one.tts.yaml", null]]]],
      [],
    ]);
    expect(two.asked).toEqual(["read pkg/package.yaml", "read pkg/one.tts.yaml"]);

    const gone = await sessionOf([], { files: served().files }).openServerPath(
      "gone.tts.yaml",
      "LayerIt",
    );
    expect(gone.kind === "folder" && [gone.choice.packages, gone.choice.loose]).toEqual([[], []]);
  });

  it("keeps the run's folder granted in the next workspace, and no other", async () => {
    const session = sessionOf([], { files: served().files });
    await session.openServerPath("story/step1.tts.yaml", "LayerIt");
    session.folders.grant(heldFolder("other", {}), "other");
    const workspace = await sharedWorkspace();
    expect(session.open(workspace.replace(/"shared"/gu, '"LayerIt"'))).toBe(null);
    expect(session.folders.missingFolders()).toEqual([]);
    expect(session.open(await sharedWorkspace())).toBe(null);
    expect(session.folders.missingFolders()).toEqual(["shared"]);
  });
});

describe("old locations", () => {
  it("say once that a file outside the workspace's folder cannot be found", async () => {
    const text = await sharedWorkspace();
    const value = JSON.parse(text) as {
      settings: { manifests: { [block: string]: Record<string, unknown> } };
      blocks: { [block: string]: { manifest: { name: string | null } } };
    };
    // Bach's block by its manifest's name: the file writes the blocks in the order of their random IDs.
    const [block = ""] = Object.keys(value.blocks).filter(
      (id) => value.blocks[id]?.manifest.name === "Bach",
    );
    const { folder: _, path: __, ...form } = value.settings.manifests[block] ?? {};
    const located = (location: string) => {
      value.settings.manifests = { [block]: { ...form, location } };
      return JSON.stringify(value, null, 2);
    };
    const posted: Posted = [];
    const session = sessionOf(posted);
    expect(session.open(located("../story/step1.yaml"))).toBe(null);
    expect(posted).toEqual([
      [
        "warning",
        'The file of the manifest "Bach" (../story/step1.yaml) cannot be found in a granted folder: its location leads outside the workspace\'s folder.',
      ],
    ]);
    expect(session.folders.missingFolders()).toEqual([]);
    posted.length = 0;
    expect(session.open(located("story/step1.yaml"))).toBe(null);
    expect([posted, session.folders.missingFolders()]).toEqual([[], [""]]);
  });
});

describe("many manifests at once", () => {
  /** What one message posted holds. */
  type Said = [MessageLevel, string, readonly Problem[], readonly string[]];

  /** A session counting its selections and focus, posting into `said`. */
  function counting(said: Said[]) {
    const selections: (readonly Address[])[] = [];
    let focused = 0;
    const session = new WorkspaceSession({
      post: (level, text, problems = [], details = []) =>
        void said.push([level, text, problems, details]),
      author: () => DEFAULT_USER.name,
      selected: (selection) => void selections.push(selection),
    });
    const target = {
      visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
      focus: () => {
        focused += 1;
      },
    };
    const importAll = async (choice: ImportChoice) =>
      session.importer.importChosen(choice, new Set(choice.loose), target, fontMetrics);
    return { session, selections, focused: () => focused, importAll };
  }

  const BAD = "timetoshare: nope\n";

  /** The problems core's reader finds in `text`, each led by `label`. */
  function problemsOf(label: string, text: string): readonly Problem[] {
    const read = readManifestFile(text);
    if (!isLoadError(read)) throw new Error("the text is read as a manifest");
    return read.problems.map((problem) => ({
      ...problem,
      message: `${label}: ${problem.message}`,
    }));
  }

  it("selects the imported blocks once, and focuses the canvas once", async () => {
    const bare = new Blob([fixtureText("bare")]);
    const { session, selections, focused, importAll } = counting([]);
    const choice = await session.importer.scan(
      [heldFolder("three", { "a.tts.yaml": bare, "b.tts.yaml": bare, "c.tts.yaml": bare })],
      [],
    );
    const blocks = await importAll(choice);
    expect(blocks).toHaveLength(3);
    expect(selections).toEqual([blocks.map((block) => ({ block }))]);
    expect(focused()).toBe(1);
  });

  it("says what it left out once for each kind, a single file in its own words", async () => {
    const bare = new Blob([fixtureText("bare")]);
    const said: Said[] = [];
    const { session, selections, importAll } = counting(said);
    const held = await importAll(
      await session.importer.scan(
        [heldFolder("f", { "a.tts.yaml": bare, "b.tts.yaml": bare })],
        [],
      ),
    );
    const again = heldFolder("f", {
      "a.tts.yaml": bare,
      "b.tts.yaml": bare,
      "bad.tts.yaml": new Blob([BAD]),
    });
    expect(await importAll(await session.importer.scan([again], []))).toEqual([]);
    // The holders were selected already, so the selection did not change.
    expect([selections, [...session.selection.values()]]).toEqual([
      [held.map((block) => ({ block }))],
      held.map((block) => ({ block })),
    ]);
    const single = readManifestFile(BAD);
    if (!isLoadError(single)) throw new Error("the text is read as a manifest");
    expect(said).toEqual([
      [
        "warning",
        "2 manifests are already open; the shown blocks holding them are now selected.",
        [],
        [
          'a.tts.yaml is already open as "Anonymous bundle"',
          'b.tts.yaml is already open as "Anonymous bundle"',
        ],
      ],
      ["error", "bad.tts.yaml is not a manifest TimeLineEditor can import.", single.problems, []],
    ]);
  });

  it("counts several files that are no manifests, each problem led by its file", async () => {
    const said: Said[] = [];
    const { session, importAll } = counting(said);
    const folder = heldFolder("g", {
      "bad.tts.yaml": new Blob([BAD]),
      "worse.tts.yaml": new Blob([BAD]),
    });
    expect(await importAll(await session.importer.scan([folder], []))).toEqual([]);
    expect(said).toEqual([
      [
        "error",
        "2 files are not manifests TimeLineEditor can import.",
        [...problemsOf("bad.tts.yaml", BAD), ...problemsOf("worse.tts.yaml", BAD)],
        ["bad.tts.yaml", "worse.tts.yaml"],
      ],
    ]);
  });

  it("says which files a folder did not give, one alone, several counted", async () => {
    const said: Said[] = [];
    const { selections, focused, importAll } = counting(said);
    const empty = heldFolder("h", {});
    const unscanned = (path: string): Candidate => ({
      source: empty,
      path,
      label: path,
      openAs: null,
    });
    const loose = (paths: readonly string[]): ImportChoice => ({
      packages: [],
      loose: paths.map(unscanned),
      problems: [],
    });
    expect(await importAll(loose(["x.tts.yaml"]))).toEqual([]);
    expect(await importAll(loose(["x.tts.yaml", "y.tts.yaml"]))).toEqual([]);
    expect(said).toEqual([
      ["error", "x.tts.yaml could not be read from the folder h.", [], []],
      [
        "error",
        "2 files could not be read from their folders.",
        [],
        ["x.tts.yaml, in the folder h", "y.tts.yaml, in the folder h"],
      ],
    ]);
    expect([selections, focused()]).toEqual([[], 0]);
  });
});

/**
 * The fixture `shared` as a folder `loose` without `package.yaml`, every table in `tables/`:
 * Bach moved to `manifests/`, each manifest's table URLs naming the tables from its own file.
 */
async function looseFolder(): Promise<FolderSource> {
  const shared = sharedFolder();
  const held: Record<string, Blob> = {};
  for (const at of await shared.files()) {
    const bytes = await shared.read(at);
    if (bytes === null) throw new Error(`shared holds no ${at}`);
    if (at === "package.yaml") continue;
    if (at === "registry.parquet") held["tables/registry.parquet"] = bytes;
    else if (at === "handel.tts.yaml")
      held[at] = new Blob([
        (await bytes.text()).replace("url: registry.parquet", "url: tables/registry.parquet"),
      ]);
    else if (at === "bach.tts.yaml")
      held["manifests/bach.tts.yaml"] = new Blob([
        (await bytes.text())
          .replace("url: tables/MatchClaim/", "url: ../tables/MatchClaim/")
          .replace("url: registry.parquet", "url: ../tables/registry.parquet"),
      ]);
    else held[at] = bytes;
  }
  return heldFolder("loose", held);
}

describe("a folder without package.yaml", () => {
  it("offers every manifest in any subfolder, each reading its tables from its own file", async () => {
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
    const choice = await session.importer.scan([await looseFolder()], []);
    expect([choice.packages, choice.problems]).toEqual([[], []]);
    expect(choice.loose.map(shown)).toEqual([
      ["loose", "handel.tts.yaml", "Handel", null],
      ["loose", "manifests/bach.tts.yaml", "Bach", null],
    ]);
    const blocks = await importing(session, choice, ["handel.tts.yaml", "manifests/bach.tts.yaml"]);
    const { view } = session.store;
    expect(
      blocks.map((block) => {
        const { folder, path: at } = view.settings.manifests[block] ?? {};
        return [view.blocks[block]?.manifest.name, view.blocks[block]?.hidden, folder, at];
      }),
    ).toEqual([
      ["Handel", undefined, "loose", "handel.tts.yaml"],
      ["Bach", undefined, "loose", "manifests/bach.tts.yaml"],
    ]);
    expect(posted).toEqual([]);

    await session.tableLoader.loadNamedTables();
    const part = readFileSync(path.join(SHARED, "tables", "MatchClaim", "part_a.parquet"));
    expect(
      await Promise.all(
        files.map((sent) =>
          Promise.all(sent.map(async (file) => Buffer.from(await file.arrayBuffer()))),
        ),
      ),
    ).toEqual([[part], [part]]);
    expect([questions, posted]).toEqual([
      [],
      [
        ["info", "Loaded the MatchClaims of tables/MatchClaim/."],
        ["info", "Loaded the MatchClaims of ../tables/MatchClaim/."],
      ],
    ]);
  });
});
