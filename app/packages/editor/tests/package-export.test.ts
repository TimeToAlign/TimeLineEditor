/** Exporting a package; the cases are derived in `README.md` ("Exporting a package"). */

import { readFileSync } from "node:fs";
import path from "node:path";
import { selectionOf } from "@timetoalign/tilie-arranger";
import type { PackageHeader } from "@timetoalign/tilie-client";
import { ServerError } from "@timetoalign/tilie-client";
import type { Manifest } from "@timetoalign/tilie-core";
import {
  DEFAULT_USER,
  isLoadError,
  loadManifest,
  manifestFileOf,
  saveManifest,
} from "@timetoalign/tilie-core";
import { fontMetrics, isJsonObject } from "@timetoalign/timetoshare";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App.svelte";
import ExportDialog from "../src/ExportDialog.svelte";
import type { MessageLevel } from "../src/messages.svelte.ts";
import {
  fileStem,
  loneRoot,
  numberedFileNames,
  packageFileNames,
  wantedFileName,
} from "../src/packageExport.ts";
import type { PackageServer } from "../src/packageExporter.svelte.ts";
import type { FolderSource } from "../src/sources.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { stubEditor } from "./dom.ts";
import { heldFolder, matchTable, SHARED, sharedFolder, TABLE_MANIFEST_TEXT } from "./matches.ts";
import { fixtureText, flushAutosaves, hook, workspaceOf } from "./support.ts";

/** The posted messages, as [level, text]. */
type Posted = [MessageLevel, string][];

/** What the package route was asked: each request's header and parts. */
interface Asked {
  readonly header: PackageHeader;
  readonly parts: readonly Blob[];
}

/** The zip the stubbed route answers. */
const ZIP = new Uint8Array([0x50, 0x4b]);

/** What the stubbed save picker was asked and written. */
interface Saved {
  readonly offered: string[];
  readonly written: Blob[];
}

let saved: Saved;

beforeEach(() => {
  saved = { offered: [], written: [] };
  vi.stubGlobal(
    "showSaveFilePicker",
    vi.fn(async (options: { suggestedName: string }) => {
      saved.offered.push(options.suggestedName);
      return {
        name: options.suggestedName,
        createWritable: async () => ({
          write: async (data: Blob) => void saved.written.push(data),
          close: async () => undefined,
        }),
      };
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const canvas = {
  visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
  focus: () => undefined,
};

/** A session posting into `posted`, its package route recording into `asked` and answered by `answer`. */
function sessionOf(
  posted: Posted,
  asked: Asked[],
  answer: () => Promise<Blob> = async () => new Blob([ZIP]),
  selected: (readonly unknown[])[] = [],
): WorkspaceSession {
  const server: PackageServer = {
    exportPackage: async (header, parts) => {
      asked.push({ header, parts });
      return answer();
    },
  };
  return new WorkspaceSession({
    post: (level, text) => void posted.push([level, text]),
    author: () => DEFAULT_USER.name,
    packages: () => server,
    selected: (selection) => void selected.push(selection),
  });
}

/** Scan `sources` and `files` and import every manifest, those at `hidden` paths hidden; the new blocks. */
async function imported(
  session: WorkspaceSession,
  sources: readonly FolderSource[],
  files: readonly File[] = [],
  hidden: readonly string[] = [],
): Promise<readonly string[]> {
  const choice = await session.importer.scan(sources, files);
  const all = [...choice.packages.flatMap(({ manifests }) => manifests), ...choice.loose];
  const checked = new Set(all.filter((candidate) => !hidden.includes(candidate.path)));
  return session.importer.importChosen(choice, checked, canvas, fontMetrics);
}

/** The bytes of `blob` as text. */
const textOf = (blob: Blob | undefined) => blob?.text();

/** The fixture `shared`'s file `relative`, as text. */
const sharedText = (relative: string) => readFileSync(path.join(SHARED, relative), "utf8");

/** The bytes of `blob`. */
async function bytesOf(blob: Blob | undefined): Promise<Uint8Array> {
  if (blob === undefined) throw new Error("no part");
  return new Uint8Array(await blob.arrayBuffer());
}

/** The seven files of `shared` its package sends, by the part each is in, from `first`. */
function sharedFiles(first: number): Record<string, number> {
  return Object.fromEntries(
    [
      "package.yaml",
      "registry.parquet",
      "tables/MatchClaim/part_a.parquet",
      "tables/MidiNote/part_a.parquet",
      "tables/ScoreNote/part_a.parquet",
      "tables/ScoreNote/part_b.parquet",
      "tables/parses.parquet",
    ].map((file, at) => [file, first + at]),
  );
}

/** Expect each source file of `asked` to be the part holding the bytes `read` gives for its path. */
async function expectFiles(
  asked: Asked,
  source: number,
  read: (path: string) => Uint8Array,
): Promise<void> {
  const files = asked.header.sources[source]?.files ?? {};
  for (const [file, part] of Object.entries(files)) {
    expect(await bytesOf(asked.parts[part - 1]), file).toEqual(new Uint8Array(read(file)));
  }
}

/** The manifest of block `block` of `session`. */
function manifestOf(session: WorkspaceSession, block: string): Manifest {
  const found = session.store.view.blocks[block]?.manifest;
  if (found === undefined) throw new Error(`no block ${block}`);
  return found;
}

/** `text` with its `name: null` named `name`. */
function named(text: string, name: string): string {
  const renamed = text.replace(/^name: null$/m, `name: ${name}`);
  if (renamed === text) throw new Error("the text states no name: null");
  return renamed;
}

describe("a whole package", () => {
  it("posts the package's own files, the hidden manifest included", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked);
    const blocks = await imported(session, [sharedFolder()], [], ["handel.tts.yaml"]);
    expect(blocks).toHaveLength(2);
    await session.exporter.exportPackage("workspace");
    expect(posted).toEqual([]);
    const [request] = asked;
    if (request === undefined) throw new Error("nothing posted");
    expect(request.header).toEqual({
      name: null,
      manifests: [
        { file: "bach.tts.yaml", text: 1, source: 0, path: "bach.tts.yaml" },
        { file: "handel.tts.yaml", text: 2, source: 0, path: "handel.tts.yaml" },
      ],
      sources: [{ files: sharedFiles(3) }],
    });
    expect(request.parts).toHaveLength(9);
    expect(await textOf(request.parts[0])).toBe(sharedText("bach.tts.yaml"));
    expect(await textOf(request.parts[1])).toBe(sharedText("handel.tts.yaml"));
    await expectFiles(request, 0, (file) => readFileSync(path.join(SHARED, file)));
    expect(saved.offered).toEqual(["untitled.zip"]);
    expect(await bytesOf(saved.written[0])).toEqual(ZIP);
  });

  it("is called by the workspace's name", async () => {
    const asked: Asked[] = [];
    const session = sessionOf([], asked);
    await imported(session, [sharedFolder()]);
    expect(session.rename("My pieces")).toBeNull();
    await session.exporter.exportPackage("workspace");
    expect(asked[0]?.header.name).toBe("My pieces");
    expect(saved.offered).toEqual(["My pieces.zip"]);
  });

  it("sends an edited manifest differing from its file in the edited line alone", async () => {
    const asked: Asked[] = [];
    const session = sessionOf([], asked);
    const [bach = ""] = await imported(session, [sharedFolder()]);
    session.store.dispatch({
      type: "set",
      changes: [{ target: { block: bach }, values: { name: "Bach edited" } }],
    });
    await session.exporter.exportPackage("workspace");
    const original = sharedText("bach.tts.yaml");
    const sent = (await textOf(asked[0]?.parts[0])) ?? "";
    expect(original.length).toBe(483);
    const [line, ...others] = original.split("\n");
    const [edited, ...kept] = sent.split("\n");
    expect([line, edited]).toEqual(["name: Bach", 'name: "Bach edited"']);
    expect(kept).toEqual(others);
    expect(sent.length).toBe(492);
    expect(sent).not.toContain("@context");
    expect(await textOf(asked[0]?.parts[1])).toBe(sharedText("handel.tts.yaml"));
  });

  it("sends a table holding unsaved beliefs in the folder table's place", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked);
    const [bach = "", handel = ""] = await imported(session, [sharedFolder()]);
    const beliefs = new Blob(["beliefs"]);
    const table = matchTable();
    const name = "tables/MatchClaim/";
    session.tables.hold(bach, { name, table, files: [beliefs], changed: true });
    const part = new Blob([readFileSync(path.join(SHARED, name, "part_a.parquet"))]);
    session.tables.hold(handel, { name, table, files: [part], changed: false });
    await session.exporter.exportPackage("workspace");
    const [request] = asked;
    if (request === undefined) throw new Error("nothing posted");
    expect(request.header.sources).toEqual([{ files: sharedFiles(3) }]);
    expect(await textOf(request.parts[4])).toBe("beliefs");
    await expectFiles(request, 0, (file) =>
      file === "tables/MatchClaim/part_a.parquet"
        ? new TextEncoder().encode("beliefs")
        : readFileSync(path.join(SHARED, file)),
    );

    session.tables.hold(handel, { name, table, files: [new Blob(["other"])], changed: true });
    await session.exporter.exportPackage("workspace");
    expect(asked).toHaveLength(1);
    expect(posted).toEqual([
      [
        "error",
        "The package was not exported: Bach and Handel hold different beliefs not saved yet " +
          "in the MatchClaim table tables/MatchClaim/. Save one of them first.",
      ],
    ]);
  });

  it.each([
    ["first", "bach"],
    ["second", "handel"],
  ] as const)(
    "replaces every part of a shared folder table, the changed block %s",
    async (_, changed) => {
      const posted: Posted = [];
      const asked: Asked[] = [];
      const session = sessionOf(posted, asked);
      const files: Record<string, Blob> = {};
      for (const relative of [
        "package.yaml",
        "bach.tts.yaml",
        "handel.tts.yaml",
        "bach/alignment.csv",
        "registry.parquet",
        "tables/parses.parquet",
        "tables/MidiNote/part_a.parquet",
        "tables/ScoreNote/part_a.parquet",
        "tables/ScoreNote/part_b.parquet",
      ]) {
        files[relative] = new Blob([readFileSync(path.join(SHARED, relative))]);
      }
      const part = readFileSync(path.join(SHARED, "tables/MatchClaim/part_a.parquet"));
      for (const name of ["part_a", "part_b", "part_c"]) {
        files[`tables/MatchClaim/${name}.parquet`] = new Blob([part]);
      }
      const [bach = "", handel = ""] = await imported(session, [heldFolder("shared", files)]);
      const name = "tables/MatchClaim/";
      const table = matchTable();
      const beliefs = new Blob(["beliefs"]);
      const unchanged = new Blob([part]);
      session.tables.hold(bach, {
        name,
        table,
        files: [changed === "bach" ? beliefs : unchanged],
        changed: changed === "bach",
      });
      session.tables.hold(handel, {
        name,
        table,
        files: [changed === "handel" ? beliefs : unchanged],
        changed: changed === "handel",
      });
      await session.exporter.exportPackage("workspace");
      expect(posted).toEqual([]);
      const [request] = asked;
      if (request === undefined) throw new Error("nothing posted");
      expect(request.header.sources).toEqual([{ files: sharedFiles(3) }]);
      expect(request.parts).toHaveLength(9);
      expect(await textOf(request.parts[4])).toBe("beliefs");
      await expectFiles(request, 0, (file) =>
        file === "tables/MatchClaim/part_a.parquet"
          ? new TextEncoder().encode("beliefs")
          : readFileSync(path.join(SHARED, file)),
      );
    },
  );
});

/** Every file of `shared` but `expected.yaml`, by path. */
const SHARED_FILES = [
  "package.yaml",
  "bach.tts.yaml",
  "handel.tts.yaml",
  "bach/alignment.csv",
  "registry.parquet",
  "tables/MatchClaim/part_a.parquet",
  "tables/MidiNote/part_a.parquet",
  "tables/ScoreNote/part_a.parquet",
  "tables/ScoreNote/part_b.parquet",
  "tables/parses.parquet",
];

/** The resource of the recording `take.flac`, of the timeline `timeline`, in canonical YAML. */
function recording(url: string, timeline: string): string {
  return (
    '  -\n    id: "#resource_3"\n    media_type: audio/flac\n' +
    `    timelines: ["#${timeline}"]\n    type: Audio\n    url: ${url}\n`
  );
}

/** `shared` held in memory, Bach's file given the recording at `url`, with the files `extra`. */
function sharedWithRecording(url: string, extra: Record<string, Blob> = {}): FolderSource {
  const files: Record<string, Blob> = {};
  for (const relative of SHARED_FILES) {
    files[relative] = new Blob([readFileSync(path.join(SHARED, relative))]);
  }
  const bach = sharedText("bach.tts.yaml").replace(
    "\ntimelines:\n",
    `\n${recording(url, "dpt_1")}timelines:\n`,
  );
  files["bach.tts.yaml"] = new Blob([bach]);
  return heldFolder("shared", { ...files, ...extra });
}

/** The route's refusal naming the files `needed`, as the server answers it. */
function neededRefusal(needed: readonly { source: number; path: string }[]): ServerError {
  return new ServerError("status", 422, "m", undefined, {
    path: ["sources"],
    message: "m",
    problems: [],
    needed,
  });
}

describe("the files the server needs", () => {
  const needed = [
    { source: 0, path: "bach/alignment.csv" },
    { source: 0, path: "bach/gone.csv" },
  ];

  it("are sent with a second request, those the folder lacks stated absent", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    let calls = 0;
    const session = sessionOf(posted, asked, async () => {
      calls += 1;
      if (calls === 1) throw neededRefusal(needed);
      return new Blob([ZIP]);
    });
    await imported(session, [sharedFolder()]);
    await session.exporter.exportPackage("workspace");
    expect(posted).toEqual([]);
    expect(asked).toHaveLength(2);
    const [first, second] = asked;
    if (first === undefined || second === undefined) throw new Error("not asked twice");
    expect(first.header.sources).toEqual([{ files: sharedFiles(3) }]);
    expect(second.header).toEqual({
      name: null,
      manifests: [
        { file: "bach.tts.yaml", text: 1, source: 0, path: "bach.tts.yaml" },
        { file: "handel.tts.yaml", text: 2, source: 0, path: "handel.tts.yaml" },
      ],
      sources: [
        {
          files: { "bach/alignment.csv": 3, ...sharedFiles(4) },
          absent: ["bach/gone.csv"],
        },
      ],
    });
    expect(second.parts).toHaveLength(10);
    await expectFiles(second, 0, (file) => readFileSync(path.join(SHARED, file)));
    expect(saved.written).toHaveLength(1);
  });

  it("refuses the export where a needed file the folder lists cannot be read", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked, async () => {
      throw neededRefusal([{ source: 0, path: "bach/alignment.csv" }]);
    });
    const shared = sharedFolder();
    const failing: FolderSource = {
      name: shared.name,
      files: () => shared.files(),
      read: async (file) => (file === "bach/alignment.csv" ? null : shared.read(file)),
    };
    await imported(session, [failing]);
    await session.exporter.exportPackage("workspace");
    expect(asked).toHaveLength(1);
    expect(posted).toEqual([
      [
        "error",
        "The package was not exported: bach/alignment.csv could not be read from the folder shared.",
      ],
    ]);
    expect(saved.written).toEqual([]);
  });

  it("posts the refusal of a second request naming files needed again", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked, async () => {
      throw neededRefusal(needed);
    });
    await imported(session, [sharedFolder()]);
    await session.exporter.exportPackage("workspace");
    expect(asked).toHaveLength(2);
    expect(posted).toEqual([["error", "The package was not exported: m"]]);
    expect(saved.written).toEqual([]);
  });
});

/**
 * `nested`: the fixture's files but `package.yaml`, the registry in
 * `tables/`, Bach at the top and Handel in `manifests/`, each naming the
 * tables from its place; Handel given the recording at `url` where one is
 * given, with the files `extra`.
 */
function nestedFolder(url?: string, extra: Record<string, Blob> = {}): FolderSource {
  const files: Record<string, Blob> = {};
  for (const relative of SHARED_FILES) {
    files[relative] = new Blob([readFileSync(path.join(SHARED, relative))]);
  }
  delete files["package.yaml"];
  files["tables/registry.parquet"] = files["registry.parquet"] ?? new Blob();
  delete files["registry.parquet"];
  files["bach.tts.yaml"] = new Blob([
    sharedText("bach.tts.yaml").replace(
      "url: registry.parquet\n",
      "url: tables/registry.parquet\n",
    ),
  ]);
  delete files["handel.tts.yaml"];
  files["manifests/handel.tts.yaml"] = new Blob([
    sharedText("handel.tts.yaml")
      .replace("url: registry.parquet\n", "url: ../tables/registry.parquet\n")
      .replace("url: tables/MatchClaim/\n", "url: ../tables/MatchClaim/\n")
      .replace(
        "\ntimelines:\n",
        `\n${url === undefined ? "" : recording(url, "dpt_2")}timelines:\n`,
      ),
  ]);
  return heldFolder("nested", { ...files, ...extra });
}

describe("a folder without package.yaml", () => {
  it("sends the tables its registry locates once the server needs them", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    let calls = 0;
    const session = sessionOf(posted, asked, async () => {
      calls += 1;
      if (calls === 1) {
        throw neededRefusal(
          ["tables/ScoreNote/", "tables/MidiNote/", "tables/parses.parquet", "tables/Gone/"].map(
            (table) => ({ source: 0, path: table }),
          ),
        );
      }
      if (calls === 2) throw neededRefusal([{ source: 0, path: "bach/alignment.csv" }]);
      return new Blob([ZIP]);
    });
    const folder = nestedFolder();
    await imported(session, [folder]);
    await session.exporter.exportPackage("workspace");
    expect(posted).toEqual([]);
    expect(asked).toHaveLength(3);
    const manifests = [
      { file: "bach.tts.yaml", text: 1, source: 0, path: "bach.tts.yaml" },
      { file: "handel.tts.yaml", text: 2, source: 0, path: "manifests/handel.tts.yaml" },
    ];
    const tables = (first: number) =>
      Object.fromEntries(
        [
          "tables/MatchClaim/part_a.parquet",
          "tables/MidiNote/part_a.parquet",
          "tables/ScoreNote/part_a.parquet",
          "tables/ScoreNote/part_b.parquet",
          "tables/parses.parquet",
          "tables/registry.parquet",
        ].map((file, at) => [file, first + at]),
      );
    expect(asked.map(({ header }) => header)).toEqual([
      {
        name: null,
        manifests,
        sources: [
          { files: { "tables/MatchClaim/part_a.parquet": 3, "tables/registry.parquet": 4 } },
        ],
      },
      { name: null, manifests, sources: [{ files: tables(3), absent: ["tables/Gone/"] }] },
      {
        name: null,
        manifests,
        sources: [{ files: { "bach/alignment.csv": 3, ...tables(4) }, absent: ["tables/Gone/"] }],
      },
    ]);
    const bytes = new Map<string, Uint8Array>();
    for (const file of await folder.files())
      bytes.set(file, await bytesOf((await folder.read(file)) ?? undefined));
    for (const request of asked) {
      expect(await bytesOf(request.parts[0])).toEqual(bytes.get("bach.tts.yaml"));
      expect(await bytesOf(request.parts[1])).toEqual(bytes.get("manifests/handel.tts.yaml"));
      expect(request.parts).toHaveLength(
        2 + Object.keys(request.header.sources[0]?.files ?? {}).length,
      );
      await expectFiles(request, 0, (file) => bytes.get(file) ?? new Uint8Array());
    }
    expect(saved.written).toHaveLength(1);
  });

  it("sends a file a manifest in a subfolder names beside the tables' folder", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked);
    await imported(session, [
      nestedFolder("../take.flac", { "take.flac": new Blob(["fLaC take"]) }),
    ]);
    await session.exporter.exportPackage("workspace");
    expect(posted).toEqual([]);
    expect(asked[0]?.header.sources).toEqual([
      {
        files: {
          "tables/MatchClaim/part_a.parquet": 3,
          "tables/registry.parquet": 4,
          "take.flac": 5,
        },
      },
    ]);
    expect(await textOf(asked[0]?.parts[4])).toBe("fLaC take");
  });
});

describe("the root of a manifest alone", () => {
  it.each([
    ["/data/t.parquet", "Parse", "top/sub"],
    ["https://example.org/t.parquet", "Parse", "top/sub"],
    ["../t.parquet?v=2", "Parse", "top/sub"],
    ["../../../t.parquet", "Parse", "top/sub"],
    ["./", "Parse", "top/sub"],
    ["../", "Parse", "top"],
    ["../t.parquet#part", "Parse", "top"],
    ["../../t.parquet", "Parse", ""],
    ["../../take.flac", "Audio", "top/sub"],
  ])("named by %s (%s) is %j", (url, type, root) => {
    expect(loneRoot("top/sub/m.tts.yaml", [{ type, url }])).toBe(root);
  });
});

describe("the files a manifest names", () => {
  const take = () => new Blob(["fLaC take"]);

  it("are sent from the folder", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked);
    const folder = sharedWithRecording("take.flac", { "take.flac": take() });
    await imported(session, [folder]);
    await session.exporter.exportPackage("workspace");
    expect(posted).toEqual([]);
    const [request] = asked;
    if (request === undefined) throw new Error("nothing posted");
    expect(request.header.sources).toEqual([{ files: { ...sharedFiles(3), "take.flac": 10 } }]);
    expect(request.parts).toHaveLength(10);
    expect(await textOf(request.parts[9])).toBe("fLaC take");
    expect(await textOf(request.parts[0])).toBe(await (await folder.read("bach.tts.yaml"))?.text());
  });

  it.each([
    ["take.flac", {}, "take.flac, which the folder shared does not hold"],
    ["../take.flac", {}, "../take.flac, which leads outside its package"],
    [
      ".hidden/take.flac",
      { ".hidden/take.flac": take() },
      ".hidden/take.flac, a hidden file no package holds",
    ],
  ])("refuse the export where Bach names %s", async (url, extra, sentence) => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked);
    await imported(session, [sharedWithRecording(url, extra)]);
    await session.exporter.exportPackage("workspace");
    expect(asked).toEqual([]);
    expect(posted).toEqual([["error", `The package was not exported: Bach names ${sentence}.`]]);
  });

  it("refuse the export where a file the folder holds lies outside the package", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked);
    const solo = named(fixtureText("bare"), "Solo").replace(
      /^resources: \[\]$/m,
      `resources:\n${recording("../audio/take.flac", "bare")}`,
    );
    const loose = heldFolder("loose", {
      "audio/take.flac": take(),
      "pieces/solo.tts.yaml": new Blob([solo]),
    });
    await imported(session, [loose]);
    await session.exporter.exportPackage("workspace");
    expect(asked).toEqual([]);
    expect(posted).toEqual([
      [
        "error",
        "The package was not exported: Solo names ../audio/take.flac, which leads outside its package.",
      ],
    ]);
  });

  it("leave a remote file out", async () => {
    const asked: Asked[] = [];
    const session = sessionOf([], asked);
    await imported(session, [sharedWithRecording("https://example.org/take.flac")]);
    await session.exporter.exportPackage("workspace");
    expect(asked[0]?.header.sources).toEqual([{ files: sharedFiles(3) }]);
    expect(asked[0]?.parts).toHaveLength(9);
  });
});

/** The format's prefix the JSON file states besides the whole context, which nothing uses. */
const UNUSED_PREFIX = { ex: "https://example.org/terms/" };

/** `shared` held in memory with Bach as `bach.tts.json`, in pretty JSON, stating the whole `@context` and `ex`. */
function sharedInJson(): { readonly folder: FolderSource; readonly text: string } {
  const files: Record<string, Blob> = {};
  for (const relative of SHARED_FILES) {
    files[relative] = new Blob([readFileSync(path.join(SHARED, relative))]);
  }
  delete files["bach.tts.yaml"];
  const manifest = loadManifest(sharedText("bach.tts.yaml"));
  if (isLoadError(manifest)) throw new Error("bach refused");
  const value: unknown = JSON.parse(saveManifest(manifest, { serialization: "json" }));
  if (!isJsonObject(value) || !isJsonObject(value["@context"])) throw new Error("no context");
  const text = `${JSON.stringify(
    { ...value, "@context": { ...value["@context"], ...UNUSED_PREFIX } },
    null,
    2,
  )}\n`;
  files["bach.tts.json"] = new Blob([text]);
  files["package.yaml"] = new Blob([
    sharedText("package.yaml").replace(
      "    media_type: application/yaml\n    url: bach.tts.yaml\n",
      "    media_type: application/json\n    url: bach.tts.json\n",
    ),
  ]);
  return { folder: heldFolder("shared", files), text };
}

describe("a JSON manifest", () => {
  it("is sent unchanged as its file's bytes under its own name", async () => {
    const asked: Asked[] = [];
    const session = sessionOf([], asked);
    const { folder, text } = sharedInJson();
    await imported(session, [folder]);
    await session.exporter.exportPackage("workspace");
    expect(asked[0]?.header.manifests[0]).toEqual({
      file: "bach.tts.json",
      text: 1,
      source: 0,
      path: "bach.tts.json",
    });
    expect(await textOf(asked[0]?.parts[0])).toBe(text);
  });

  it("is sent edited as JSON with the @context its file states, less the unused prefix", async () => {
    const asked: Asked[] = [];
    const session = sessionOf([], asked);
    const { folder, text } = sharedInJson();
    const [bach = ""] = await imported(session, [folder]);
    session.store.dispatch({
      type: "set",
      changes: [{ target: { block: bach }, values: { name: "Bach edited" } }],
    });
    await session.exporter.exportPackage("workspace");
    expect(asked[0]?.header.manifests[0]?.file).toBe("bach.tts.json");
    const sent = (await textOf(asked[0]?.parts[0])) ?? "";
    expect(sent.startsWith("{")).toBe(true);
    const stated: unknown = JSON.parse(text);
    if (!isJsonObject(stated) || !isJsonObject(stated["@context"])) throw new Error("no context");
    const { ex: _, ...used } = stated["@context"];
    expect(JSON.parse(sent)).toEqual({ ...stated, "@context": used, name: "Bach edited" });
  });
});

describe("a selection from two folders", () => {
  it("posts the selected blocks' manifests and each folder's files", async () => {
    const asked: Asked[] = [];
    const selected: (readonly unknown[])[] = [];
    const session = sessionOf([], asked, undefined, selected);
    const tables = path.join(path.dirname(SHARED), "..", "..", "tables", "0.2.0");
    const storyFiles: Record<string, Uint8Array<ArrayBuffer>> = {
      "tables.tts.yaml": new TextEncoder().encode(TABLE_MANIFEST_TEXT),
      "match_claims.parquet": new Uint8Array(
        readFileSync(path.join(tables, "match_claims.parquet")),
      ),
      "registry.parquet": new Uint8Array(readFileSync(path.join(tables, "registry.parquet"))),
    };
    const story = heldFolder(
      "story",
      Object.fromEntries(
        Object.entries(storyFiles).map(([file, bytes]) => [file, new Blob([bytes])]),
      ),
    );
    const [bach = "", handel = ""] = await imported(
      session,
      [sharedFolder()],
      [],
      ["handel.tts.yaml"],
    );
    const [layer = ""] = await imported(session, [story]);
    session.selection = selectionOf([{ block: bach }, { block: layer }]);
    await session.exporter.exportPackage("selection");
    const [request] = asked;
    if (request === undefined) throw new Error("nothing posted");
    expect(request.header).toEqual({
      name: null,
      manifests: [
        { file: "bach.tts.yaml", text: 1, source: 0, path: "bach.tts.yaml" },
        { file: "tables.tts.yaml", text: 2, source: 1, path: "tables.tts.yaml" },
      ],
      sources: [
        { files: sharedFiles(3) },
        { files: { "match_claims.parquet": 10, "registry.parquet": 11 } },
      ],
    });
    expect(await textOf(request.parts[0])).toBe(sharedText("bach.tts.yaml"));
    expect(await textOf(request.parts[1])).toBe(TABLE_MANIFEST_TEXT);
    await expectFiles(request, 0, (file) => readFileSync(path.join(SHARED, file)));
    await expectFiles(request, 1, (file) => storyFiles[file] ?? new Uint8Array());
    expect(saved.offered).toEqual(["bach.zip"]);

    selected.length = 0;
    session.selection = selectionOf([{ block: handel }, { block: bach }]);
    expect([...session.selection.values()]).toEqual([{ block: bach }]);
    expect(selected).toEqual([[{ block: bach }]]);
  });
});

describe("a manifest of no folder", () => {
  it("is sent from its text alone where it names no table", async () => {
    const asked: Asked[] = [];
    const session = sessionOf([], asked);
    const [bare = ""] = await imported(session, [], [new File([fixtureText("bare")], "bare.yaml")]);
    await session.exporter.exportPackage("workspace");
    expect(asked[0]?.header).toEqual({
      name: null,
      manifests: [{ file: "bundle.tts.yaml", text: 1, source: null, path: null }],
      sources: [],
    });
    const file = manifestFileOf(session.store.view.settings, bare);
    const form = { minimal: file.minimal, styling: file.styling, serialization: "yaml" as const };
    expect(await textOf(asked[0]?.parts[0])).toBe(saveManifest(manifestOf(session, bare), form));
  });

  it("refuses the export where it names a table", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked);
    const layerIt = TABLE_MANIFEST_TEXT.replace(/^timelines:/m, "name: LayerIt\ntimelines:");
    await imported(session, [], [new File([layerIt], "layerit.yaml")]);
    await session.exporter.exportPackage("workspace");
    const other = TABLE_MANIFEST_TEXT.replace(/^timelines:/m, "name: Other\ntimelines:");
    await imported(session, [], [new File([other], "other.yaml")]);
    await session.exporter.exportPackage("workspace");
    expect(asked).toEqual([]);
    expect(posted).toEqual([
      [
        "error",
        "The package was not exported: no open folder holds the manifest LayerIt, " +
          "so the files it names cannot be sent.",
      ],
      [
        "error",
        "The package was not exported: no open folder holds the manifests LayerIt, Other, " +
          "so the files they name cannot be sent.",
      ],
    ]);
  });

  it("refuses the export where it names a local file", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked);
    const solo = named(fixtureText("bare"), "Solo").replace(
      /^resources: \[\]$/m,
      `resources:\n${recording("take.flac", "bare")}`,
    );
    await imported(session, [], [new File([solo], "solo.yaml")]);
    await session.exporter.exportPackage("workspace");
    expect(asked).toEqual([]);
    expect(posted).toEqual([
      [
        "error",
        "The package was not exported: no open folder holds the manifest Solo, " +
          "so the files it names cannot be sent.",
      ],
    ]);
  });
});

/** `bare`, `with_region` and `contiguous`, each named "Piece", as files picked alone. */
function pieces(): File[] {
  return ["bare", "with_region", "contiguous"].map(
    (name) => new File([named(fixtureText(name), "Piece")], `${name}.yaml`),
  );
}

describe("equal file names", () => {
  it("are numbered", async () => {
    const asked: Asked[] = [];
    const session = sessionOf([], asked);
    const blocks = await imported(session, [], pieces());
    await session.exporter.exportPackage("workspace");
    expect(asked[0]?.header.manifests.map(({ file }) => file)).toEqual([
      "Piece.tts.yaml",
      "Piece_2.tts.yaml",
      "Piece_3.tts.yaml",
    ]);
    expect(numberedFileNames(session.exporter.wantedFileNames(blocks))).toEqual([
      "Piece_2.tts.yaml",
      "Piece_3.tts.yaml",
    ]);
  });
});

describe("file names by serialization", () => {
  it("take the manifest's serialization", () => {
    const manifest = loadManifest(fixtureText("bare"));
    if (isLoadError(manifest)) throw new Error("bare refused");
    const file = (serialization: "yaml" | "json" | "jcs") => ({
      minimal: true,
      styling: true,
      serialization,
      path: "pieces/y.json",
    });
    expect(wantedFileName(manifest, file("json"))).toBe("y.tts.json");
    expect(wantedFileName(manifest, file("jcs"))).toBe("y.tts.json");
    expect(wantedFileName(manifest, file("yaml"))).toBe("y.tts.yaml");
    expect(packageFileNames(["a.tts.json", "a.tts.json", "a.tts.yaml"])).toEqual([
      "a.tts.json",
      "a_2.tts.json",
      "a.tts.yaml",
    ]);
    expect([fileStem("a.tts.json"), fileStem("a.tts.yaml"), fileStem("a.json")]).toEqual([
      "a",
      "a",
      "a.json",
    ]);
  });
});

describe("the export dialog", () => {
  let dialog: ReturnType<typeof ExportDialog> | undefined;
  /** Three manifests wanting one file name. */
  const wanted = ["Piece.tts.yaml", "Piece.tts.yaml", "Piece.tts.yaml"];

  beforeEach(() => {
    stubEditor();
    const target = document.createElement("div");
    document.body.append(target);
    dialog = mount(ExportDialog, { target });
  });

  afterEach(() => {
    if (dialog !== undefined) unmount(dialog);
    document.body.innerHTML = "";
  });

  function shown(): HTMLDialogElement {
    const found = document.querySelector("dialog");
    if (found === null) throw new Error("no dialog");
    return found;
  }

  function option(value: string): HTMLInputElement {
    const found = shown().querySelector<HTMLInputElement>(`input[value="${value}"]`);
    if (found === null) throw new Error(`no option ${value}`);
    return found;
  }

  const labelOf = (value: string) =>
    option(value).closest("label")?.textContent?.replace(/\s+/g, " ").trim();

  function button(name: string): HTMLButtonElement {
    const found = [...shown().querySelectorAll("button")].find(
      (each) => each.textContent?.trim() === name,
    );
    if (found === undefined) throw new Error(`no button ${name}`);
    return found;
  }

  function ask(selection: readonly string[], hidden = 0) {
    if (dialog === undefined) throw new Error("not mounted");
    const answer = dialog.ask({ workspace: wanted, hidden, selection });
    flushSync();
    return answer;
  }

  it("says which names are numbered, and offers no selection while none is made", async () => {
    const answer = ask([]);
    expect(shown().querySelector('[data-testid="numbered"]')?.textContent?.trim()).toBe(
      "Manifests whose file names are equal are numbered: Piece_2.tts.yaml, Piece_3.tts.yaml.",
    );
    expect(labelOf("workspace")).toBe("The whole workspace (3 manifests)");
    expect(option("workspace").checked).toBe(true);
    expect(document.activeElement).toBe(option("workspace"));
    const selection = option("selection");
    expect([labelOf("selection"), selection.disabled]).toEqual(["The selected blocks", true]);
    const hint = document.getElementById(selection.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe("Select blocks on the canvas to export only them.");
    button("Export").click();
    expect(await answer).toBe("workspace");
    const again = ask([]);
    button("Cancel").click();
    expect(await again).toBeNull();
  });

  it("answers the selection when chosen, and counts the hidden blocks", async () => {
    const answer = ask(wanted.slice(0, 1), 1);
    expect(labelOf("workspace")).toBe("The whole workspace (3 manifests, 1 hidden)");
    expect(labelOf("selection")).toBe("The selected blocks (1 manifest)");
    option("selection").click();
    flushSync();
    expect(shown().querySelector('[data-testid="numbered"]')).toBeNull();
    button("Export").click();
    expect(await answer).toBe("selection");
  });
});

describe("the server's refusal", () => {
  async function refusedWith(error: unknown): Promise<Posted> {
    const posted: Posted = [];
    const session = sessionOf(posted, [], async () => {
      throw error;
    });
    await imported(session, [sharedFolder()]);
    await session.exporter.exportPackage("workspace");
    expect(saved.offered).toEqual([]);
    return posted;
  }

  it("posts every problem of the package check with its file", async () => {
    const refusal = {
      path: [],
      message: "registry.parquet: duplicate ID",
      problems: [
        {
          code: "duplicate_id",
          file: "registry.parquet",
          row: 3,
          column: ["id"],
          message: "duplicate ID",
        },
        { code: "x", file: "bach.tts.yaml", row: null, column: [], message: "broken" },
      ],
    };
    const error = new ServerError("status", 422, "422 Unprocessable", undefined, refusal);
    expect(await refusedWith(error)).toEqual([
      [
        "error",
        "The package was not exported: registry.parquet, row 3: duplicate ID; bach.tts.yaml: broken",
      ],
    ]);
  });

  it("posts a refusal's message, and an unreachable server", async () => {
    const refusal = {
      path: ["manifests", 0, "file"],
      message: "the file name is given twice",
      problems: [],
    };
    const error = new ServerError("status", 422, "422 Unprocessable", undefined, refusal);
    expect(await refusedWith(error)).toEqual([
      ["error", "The package was not exported: the file name is given twice"],
    ]);
    const away = new ServerError("unreachable", null, "Failed to fetch");
    expect(await refusedWith(away)).toEqual([
      ["error", "The package was not exported: the server did not answer (Failed to fetch)."],
    ]);
  });
});

describe("the File menu", () => {
  let app: ReturnType<typeof mount> | undefined;

  beforeEach(() => {
    sessionStorage.clear();
    stubEditor();
  });

  afterEach(async () => {
    if (app !== undefined) unmount(app);
    app = undefined;
    await flushAutosaves();
    document.body.innerHTML = "";
  });

  /** The File menu's item `label`. */
  function item(label: string): HTMLButtonElement {
    const found = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
      (each) => each.querySelector("span")?.textContent === label,
    );
    if (found === undefined) throw new Error(`no item ${label}`);
    return found;
  }

  it("disables Export package… without a server, saying why", () => {
    window.history.replaceState({}, "", "/");
    app = mount(App, { target: document.body });
    flushSync();
    const exporting = item("Export package…");
    expect(exporting.getAttribute("aria-disabled")).toBe("true");
    const hint = document.getElementById(exporting.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe("Exporting a package needs a running tilie-server.");
  });

  it("enables it once a server answered and a block is open", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ name: "tilie-server", version: "0.1.0", timetoalign: "1.2.0" }),
      ),
    );
    window.history.replaceState({}, "", "/#token=t");
    app = mount(App, { target: document.body });
    flushSync();
    await vi.waitFor(() =>
      expect(item("Export package…").hasAttribute("aria-describedby")).toBe(false),
    );
    expect(item("Export package…").getAttribute("aria-disabled")).toBe("true");
    hook().load(workspaceOf("bare"));
    flushSync();
    expect(item("Export package…").getAttribute("aria-disabled")).toBeNull();
  });
});
