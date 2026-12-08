/** Loading MatchClaim tables; the expected values are derived in `README.md` ("MatchClaims and the Matchstamp tab", item 9). */

import type { ClaimEvents, MatchClaimTable } from "@timetoalign/tilie-client";
import { ServerError } from "@timetoalign/tilie-client";
import {
  DEFAULT_USER,
  emptyWorkspace,
  isLoadError,
  loadManifest,
  matchClaimColumns,
  saveManifest,
} from "@timetoalign/tilie-core";
import { fontMetrics } from "@timetoalign/timetoshare";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isMatchClaimTable,
  MANIFEST_FILE,
  MATCH_CLAIM_TABLE,
  openFiles,
  WORKSPACE_FILE,
  withMatchClaimTable,
} from "../src/files.ts";
import { servedSource } from "../src/fixtures.ts";
import type {
  AskTables,
  BlockPlace,
  MatchClaimServer,
  TableChoice,
  TableRequest,
} from "../src/matchClaims.svelte.ts";
import {
  eventsFailure,
  HOW_TO_START_A_SERVER,
  loadFailure,
  MATCHES_NEED_A_SERVER,
  MatchClaimTables,
  NO_MATCHES,
  namedTable,
  notShownMessage,
} from "../src/matchClaims.svelte.ts";
import type { MessageLevel } from "../src/messages.svelte.ts";
import type { FolderSource } from "../src/sources.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import {
  heldFolder,
  matchTable,
  TABLE_MANIFEST_TEXT,
  TABLE_STACKS,
  TIMELINES,
  tableManifest,
  withTableStacks,
} from "./matches.ts";
import { fixtureText, importedAs, workspaceOf } from "./support.ts";

/** The short sentence, written out (README 9e). */
const NEED = "Matches need a running tilie-server.";
/** The sentence with how to start the server, written out (README 9e). */
const NO_SERVER =
  "Matches need a running tilie-server. To start it, run " +
  "uv run tilie --static-dir ../app/packages/editor/dist in the repository's server folder " +
  "(or tilie, once installed with pip install tilie-server), " +
  "then open the editor at the address it prints.";

const canvas = {
  visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
  focus: () => undefined,
};

/**
 * A server answering every table with `table`, recording each request's
 * manifest text and file, and each events request; `events` answers those.
 */
function serving(
  table: MatchClaimTable = matchTable(),
  events: (claims: readonly string[]) => Promise<readonly ClaimEvents[]> = async () => [],
) {
  const requests: [string, readonly Blob[]][] = [];
  const asked: [string, readonly Blob[], string[]][] = [];
  const server: MatchClaimServer = {
    matchClaims: async (manifest, files) => {
      requests.push([manifest, files]);
      return table;
    },
    matchClaimProvenance: async () => {
      throw new Error("loading asks no provenance");
    },
    believeMatchClaim: async () => {
      throw new Error("loading records no belief");
    },
    matchClaimEvents: async (manifest, files, claims) => {
      asked.push([manifest, files, [...claims]]);
      return events(claims);
    },
  };
  return { server, requests, asked };
}

/** Answer the pending fallback file input with `files`. */
function pickFiles(files: readonly File[]): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>("input[type=file]");
  if (input === null) throw new Error("no file input is waiting");
  Object.defineProperty(input, "files", { value: files });
  input.dispatchEvent(new Event("change"));
  return input;
}

/** What a session posted, as [level, text]. */
type Posted = [MessageLevel, string][];

function session(server: MatchClaimServer | null, posted: Posted = []) {
  return new WorkspaceSession({
    post: (level, text) => void posted.push([level, text]),
    author: () => DEFAULT_USER.name,
    matchClaims: server,
  });
}

/** The table fixture's manifest with a name, so a notice names it. */
const NAMED_MANIFEST = TABLE_MANIFEST_TEXT.replace(/^timelines:/m, "name: Tables\ntimelines:");
const PARQUET = new Uint8Array([0x50, 0x41, 0x52, 0x31]);

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("the pickers", () => {
  it("offer the MatchClaim table beside a manifest or a workspace, several at once", async () => {
    expect(withMatchClaimTable(MANIFEST_FILE)).toEqual({
      description: "TimeToShare manifest and MatchClaim table",
      accept: {
        "application/yaml": [".yaml", ".yml"],
        "application/json": [".json"],
        "application/vnd.apache.parquet": [".parquet"],
      },
    });
    expect(withMatchClaimTable(WORKSPACE_FILE).accept).toEqual({
      "application/json": [".tle.json"],
      "application/vnd.apache.parquet": [".parquet"],
    });
    expect(MATCH_CLAIM_TABLE.accept).toEqual({ "application/vnd.apache.parquet": [".parquet"] });
    expect([isMatchClaimTable("match_claims.parquet"), isMatchClaimTable("a.PARQUET")]).toEqual([
      true,
      true,
    ]);
    expect(isMatchClaimTable("score.yaml")).toBe(false);

    const opening = openFiles(withMatchClaimTable(MANIFEST_FILE), true);
    const input = pickFiles([new File(["a"], "a.yaml"), new File([PARQUET], "b.parquet")]);
    expect([input.multiple, input.accept]).toEqual([true, ".yaml,.yml,.json,.parquet"]);
    expect((await opening).map((opened) => [opened.name, opened.handle])).toEqual([
      ["a.yaml", null],
      ["b.parquet", null],
    ]);
  });
});

describe("loading through the session", () => {
  it("reads a table picked with one manifest as that block's, the manifest as its file writes it", async () => {
    const { server, requests } = serving();
    const posted: Posted = [];
    const opened = session(server, posted);
    const importing = opened.importer.importManifest(canvas, fontMetrics);
    await vi.waitFor(() => expect(document.querySelector("input[type=file]")).not.toBe(null));
    const file = new File([PARQUET], "match_claims.parquet");
    pickFiles([new File([NAMED_MANIFEST], "tables.yaml"), file]);
    await importing;
    const [block] = Object.keys(opened.store.view.blocks);
    if (block === undefined) throw new Error("nothing imported");
    expect(opened.tables.of(block)?.name).toBe("match_claims.parquet");
    expect(requests.length).toBe(1);
    expect(requests[0]?.[1]).toEqual([file]);
    expect(requests[0]?.[1][0]).toBe(file);
    expect(requests[0]?.[0]).toContain('"#resource_1"');
    expect(posted).toEqual([]);
    expect(opened.text()).not.toContain("claim_1");
  });

  it("gives a table to the block whose manifest names it, and says nothing of a table not picked", async () => {
    const { server } = serving();
    const posted: Posted = [];
    const opened = session(server, posted);
    const importing = opened.importer.importManifest(canvas, fontMetrics);
    await vi.waitFor(() => expect(document.querySelector("input[type=file]")).not.toBe(null));
    pickFiles([
      new File([fixtureText("bare")], "bare.yaml"),
      new File([NAMED_MANIFEST], "tables.yaml"),
      new File([PARQUET], "match_claims.parquet"),
    ]);
    await importing;
    const blocks = Object.values(opened.store.view.blocks);
    const bare = blocks.find((block) => block.manifest.name !== "Tables")?.id;
    const tables = blocks.find((block) => block.manifest.name === "Tables")?.id;
    if (bare === undefined || tables === undefined) throw new Error("not imported");
    expect([opened.tables.of(bare), opened.tables.of(tables)?.name]).toEqual([
      null,
      "match_claims.parquet",
    ]);
    expect(posted).toEqual([]);

    opened.tables.clear();
    await opened.tableLoader.readTables([], [bare, tables]);
    expect(posted).toEqual([]);
  });

  it("says nothing on import without a server, and drops every table on another workspace", async () => {
    const posted: Posted = [];
    const offline = session(null, posted);
    const importing = offline.importer.importManifest(canvas, fontMetrics);
    await vi.waitFor(() => expect(document.querySelector("input[type=file]")).not.toBe(null));
    pickFiles([new File([NAMED_MANIFEST], "tables.yaml")]);
    await importing;
    expect(posted).toEqual([]);

    const { server } = serving();
    const online = session(server);
    online.tables.hold("0000000000", {
      name: "match_claims.parquet",
      table: matchTable(),
      files: [new Blob([PARQUET])],
      changed: false,
    });
    online.replace(emptyWorkspace(), "w.tle.json", null, true);
    expect(online.tables.blocks).toEqual([]);
  });
});

describe("opening", () => {
  it("opens the workspace picked with a table, the table its only block's", async () => {
    const { server, requests } = serving();
    const opened = session(server);
    const text = workspaceOf(withTableStacks(tableManifest()));
    const file = new File([PARQUET], "match_claims.parquet");
    expect(
      await opened.openPicked([
        { name: "w.tle.json", file: new File([text], "w.tle.json"), handle: null },
        { name: file.name, file, handle: null },
      ]),
    ).toBe(null);
    expect(opened.fileName).toBe("w.tle.json");
    expect(opened.tables.of("0000000000")?.name).toBe("match_claims.parquet");
    expect(requests.map(([, sent]) => sent)).toEqual([[file]]);
    expect(opened.text()).toBe(text);
  });
});

describe("refusals", () => {
  it("words each failure of the server", async () => {
    const refused = new ServerError("status", 422, "row 2 refused", undefined, {
      path: [],
      message: "row 2 refused",
      problems: [
        { code: "claim_events", row: 2, column: ["a"], message: "a NOMATCH side has no name" },
        { code: "schema", row: null, column: [], message: "a column is missing" },
      ],
    });
    expect(loadFailure("t.parquet", refused)).toBe(
      "t.parquet could not be loaded: row 2: a NOMATCH side has no name; a column is missing",
    );
    expect(loadFailure("t.parquet", new ServerError("unreachable", null, "Failed to fetch"))).toBe(
      "t.parquet could not be loaded: the server did not answer (Failed to fetch).",
    );
    expect(loadFailure("t.parquet", new ServerError("status", 501, "501 Not Implemented"))).toBe(
      "t.parquet could not be loaded: this server cannot read MatchClaim tables.",
    );
    expect(loadFailure("t.parquet", new ServerError("status", 500, "500 Internal"))).toBe(
      "t.parquet could not be loaded: 500 Internal",
    );
    const tables = new MatchClaimTables(null);
    expect(await tables.load("b", tableManifest(), [new Blob([])], "t")).toBe(NO_SERVER);
  });
});

describe("every Parquet file picked beside a manifest", () => {
  it("is a MatchClaim table, the one its manifest names for the registry too", async () => {
    const { server, requests } = serving();
    const opened = session(server);
    const importing = opened.importer.importManifest(canvas, fontMetrics);
    await vi.waitFor(() => expect(document.querySelector("input[type=file]")).not.toBe(null));
    const registry = new File([PARQUET], "registry.parquet");
    pickFiles([new File([NAMED_MANIFEST], "tables.yaml"), registry]);
    await importing;
    const [block] = Object.keys(opened.store.view.blocks);
    if (block === undefined) throw new Error("nothing imported");
    expect(requests.map(([, sent]) => sent)).toEqual([[registry]]);
    expect(opened.tables.of(block)?.name).toBe("registry.parquet");
  });
});

describe("the manifest naming the tables", () => {
  it("keeps every resource it names, unchanged, through import and loading", async () => {
    const { server } = serving();
    const opened = session(server);
    const importing = opened.importer.importManifest(canvas, fontMetrics);
    await vi.waitFor(() => expect(document.querySelector("input[type=file]")).not.toBe(null));
    pickFiles([
      new File([TABLE_MANIFEST_TEXT], "tables.tts.yaml"),
      new File([PARQUET], "match_claims.parquet"),
    ]);
    await importing;
    const [block] = Object.values(opened.store.view.blocks);
    if (block === undefined) throw new Error("nothing imported");
    expect(opened.tables.of(block.id)?.name).toBe("match_claims.parquet");
    const read = tableManifest();
    expect(block.manifest.resources).toEqual(read.resources);
    expect(block.manifest.resources?.map(({ type, url }) => [type, url])).toEqual([
      ["MatchClaim", "match_claims.parquet"],
      ["Registry", "registry.parquet"],
    ]);
    // Loading the table recorded the stacks it gives (README, item 14).
    expect(saveManifest(block.manifest)).toBe(
      saveManifest(withTableStacks(importedAs(read, block.manifest))),
    );
  });
});

describe("stacks recorded when a table is loaded", () => {
  const held = (session: WorkspaceSession, table: MatchClaimTable = matchTable()) =>
    session.tables.hold("0000000000", { name: "t.parquet", table, files: [], changed: false });
  const manifestOf = (session: WorkspaceSession) => {
    const block = session.store.view.blocks["0000000000"];
    if (block === undefined) throw new Error("no block");
    return block.manifest;
  };

  it("records the stacks the MatchClaims give by one set, undoable", () => {
    const opened = session(serving().server);
    expect(opened.open(workspaceOf(tableManifest()))).toBe(null);
    const before = opened.store.journal.length;
    expect(opened.dirty).toBe(false);
    held(opened);
    expect(manifestOf(opened).graphical?.stacks).toEqual(TABLE_STACKS);
    expect(opened.store.journal.length).toBe(before + 1);
    expect(opened.store.journal.at(-1)).toMatchObject({
      command: {
        type: "set",
        changes: [{ target: { block: "0000000000" }, values: { stacks: TABLE_STACKS } }],
      },
    });
    expect(opened.dirty).toBe(true);
    held(opened);
    expect(opened.store.journal.length).toBe(before + 1);
    opened.store.undo();
    expect(Object.hasOwn(manifestOf(opened).graphical ?? {}, "stacks")).toBe(false);
  });

  it("keeps stacks the manifest states and records none where no two items are linked", () => {
    for (const stated of [[], [["cpt_1", "dpt_1"]]] as [string, string, ...string[]][][]) {
      const opened = session(serving().server);
      expect(opened.open(workspaceOf(withTableStacks(tableManifest(), stated)))).toBe(null);
      const before = opened.store.journal.length;
      held(opened);
      expect([opened.store.journal.length, manifestOf(opened).graphical?.stacks]).toEqual([
        before,
        stated,
      ]);
    }
    const lone = session(serving().server);
    expect(lone.open(workspaceOf(tableManifest()))).toBe(null);
    const before = lone.store.journal.length;
    held(lone, { ...matchTable([]), columns: matchClaimColumns(TIMELINES, []) });
    expect(lone.store.journal.length).toBe(before);
    expect(Object.hasOwn(manifestOf(lone).graphical ?? {}, "stacks")).toBe(false);
  });
});

const MATCH_CLAIMS = new Blob([PARQUET, "m"]);
const REGISTRY = new Blob([PARQUET, "r"]);

/** The user's answers: `choice` for every question, each question recorded. */
function answering(choice: TableChoice | null) {
  const questions: TableRequest[] = [];
  const ask: AskTables = async (request) => {
    questions.push(request);
    return choice;
  };
  return { ask, questions };
}

const NAMED = loadNamedManifest();

/** The question for the table's file, missing beside no path: what Load MatchClaims… asks. */
const TABLE = { kind: "table", missing: null, locate: expect.any(Function) };

/**
 * Tables read through `server`, answered, the user asked through `ask`,
 * block `b`'s manifest file lying at `place` (`null`: in no folder; every
 * other block's in none).
 */
function answered(
  server: MatchClaimServer | null,
  ask: AskTables | null,
  place: BlockPlace | null = null,
): MatchClaimTables {
  return new MatchClaimTables(server, {
    ask,
    computes: () => true,
    place: (block) => (block === "b" ? place : null),
  });
}

/** The table fixture's manifest at `tables.tts.yaml` in a folder holding `held`, each path read recorded in `read`. */
function inFolder(held: Record<string, Blob>, read: string[] = []): BlockPlace {
  return { source: heldFolder("tables", held, read), path: "tables.tts.yaml" };
}

function loadNamedManifest() {
  const manifest = tableManifest();
  return { ...manifest, name: "Tables" };
}

describe("the table a manifest names", () => {
  it("is its first MatchClaim resource, none where it names none", () => {
    expect(namedTable(tableManifest())).toBe("match_claims.parquet");
    const bare = loadManifest(fixtureText("bare"));
    if (isLoadError(bare)) throw new Error("bare is refused");
    expect(namedTable(bare)).toBe(null);
  });

  it("is the one file read from a folder holding every file, without a question", async () => {
    const { server, requests } = serving();
    const { ask, questions } = answering(null);
    const read: string[] = [];
    const tables = answered(
      server,
      ask,
      inFolder({ "match_claims.parquet": MATCH_CLAIMS, "registry.parquet": REGISTRY }, read),
    );
    expect(await tables.loadNamed("b", NAMED)).toEqual({
      informed: ["Loaded the MatchClaims of match_claims.parquet."],
      failed: [],
    });
    expect(read).toEqual(["match_claims.parquet"]);
    expect(questions).toEqual([]);
    expect(requests.map(([, sent]) => sent)).toEqual([[MATCH_CLAIMS]]);
    expect(requests[0]?.[0]).toContain('"#resource_1"');
    expect(tables.of("b")?.name).toBe("match_claims.parquet");
  });

  it("reports the MatchClaims the server lists as not shown, each with its reason", async () => {
    const notShown = [
      { id: "claim_19", reason: "3 nodes" },
      { id: "claim_20", reason: "two nodes on one timeline" },
    ];
    const { server } = serving({ ...matchTable(), notShown });
    const tables = answered(
      server,
      answering(null).ask,
      inFolder({ "match_claims.parquet": MATCH_CLAIMS }),
    );
    expect(await tables.loadNamed("b", NAMED)).toEqual({
      informed: [
        "Loaded the MatchClaims of match_claims.parquet.",
        "2 MatchClaims of match_claims.parquet not shown: claim_19 (3 nodes), claim_20 (two nodes on one timeline).",
      ],
      failed: [],
    });
    expect(tables.of("b")?.table.columns.rows).toBe(5);
  });

  it("words one MatchClaim not shown in the singular, and none as no message", () => {
    const loaded = { name: "t.parquet", table: matchTable(), files: [], changed: false };
    expect(notShownMessage(loaded)).toBe(null);
    expect(notShownMessage(null)).toBe(null);
    const one = {
      ...loaded,
      table: { ...matchTable(), notShown: [{ id: "c", reason: "3 nodes" }] },
    };
    expect(notShownMessage(one)).toBe("1 MatchClaim of t.parquet not shown: c (3 nodes).");
  });

  it("is asked for once where the folder lacks it, a file picked taken", async () => {
    const { server, requests } = serving();
    const file = new File([PARQUET, "mine"], "mine.parquet");
    const { ask, questions } = answering({ file });
    const tables = answered(server, ask, inFolder({ "registry.parquet": REGISTRY }));
    expect(await tables.loadNamed("b", NAMED)).toEqual({
      informed: ["Loaded the MatchClaims of mine.parquet."],
      failed: [],
    });
    expect(questions).toEqual([
      {
        manifest: "Tables",
        table: { url: "match_claims.parquet" },
        question: { ...TABLE, missing: "tables.tts.yaml" },
      },
    ]);
    expect(requests.map(([, sent]) => sent)).toEqual([[file]]);
  });

  it("is fetched from a URL chosen", async () => {
    const { server, requests } = serving();
    const url = "https://example.org/p/m.parquet";
    const fetched = vi.fn(async (_input: URL) => new Response("served claims"));
    vi.stubGlobal("fetch", fetched);
    const tables = answered(server, answering({ url }).ask);
    expect(await tables.loadNamed("b", NAMED)).toEqual({
      informed: ["Loaded the MatchClaims of m.parquet."],
      failed: [],
    });
    expect(fetched.mock.calls.map(([input]) => String(input))).toEqual([url]);
    expect(await requests[0]?.[1][0]?.text()).toBe("served claims");
    expect(tables.of("b")?.name).toBe("m.parquet");
  });

  it("is not loaded from a URL that cannot be read, saying why", async () => {
    const { server, requests } = serving();
    const url = "https://example.org/p/m.parquet";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 404, statusText: "Not Found" })),
    );
    const tables = answered(server, answering({ url }).ask);
    expect(await tables.loadNamed("b", NAMED)).toEqual({
      informed: [],
      failed: [`The MatchClaim table was not loaded: ${url} could not be read: 404 Not Found`],
    });
    expect([requests, tables.of("b")]).toEqual([[], null]);

    const again = answered(server, answering({ url: "http://" }).ask);
    expect((await again.loadNamed("b", NAMED)).failed).toEqual([
      "The MatchClaim table was not loaded: 'http://' is no URL",
    ]);
  });

  it("is not loaded, and nothing said, when the user cancels", async () => {
    const { server, requests } = serving();
    const tables = answered(server, answering(null).ask);
    expect(await tables.loadNamed("b", NAMED)).toEqual({ informed: [], failed: [] });
    expect([requests, tables.of("b")]).toEqual([[], null]);
  });

  it("is asked for where a failing folder did not give it, saying why", async () => {
    const { server } = serving();
    const { ask, questions } = answering(null);
    const failing: FolderSource = {
      ...heldFolder("tables", {}),
      read: async () => {
        throw new Error("offline");
      },
    };
    const tables = answered(server, ask, { source: failing, path: "tables.tts.yaml" });
    expect(await tables.loadNamed("b", NAMED)).toEqual({
      informed: [],
      failed: ["match_claims.parquet could not be read from the manifest's folder: offline"],
    });
    expect(questions).toEqual([
      {
        manifest: "Tables",
        table: { url: "match_claims.parquet" },
        question: { ...TABLE, missing: "tables.tts.yaml" },
      },
    ]);
  });

  it("is asked for by nothing for a block holding its table, a manifest naming none, or without a server", async () => {
    const { server } = serving();
    const { ask, questions } = answering(null);
    const held = answered(server, ask);
    held.hold("b", { name: "t", table: matchTable(), files: [MATCH_CLAIMS], changed: false });
    const none = { informed: [], failed: [] };
    expect(await held.loadNamed("b", NAMED)).toEqual(none);
    const bare = loadManifest(fixtureText("bare"));
    if (isLoadError(bare)) throw new Error("bare is refused");
    expect(await held.loadNamed("c", bare)).toEqual(none);
    expect(await new MatchClaimTables(null, { ask }).loadNamed("b", NAMED)).toEqual(none);
    expect(questions).toEqual([]);
  });

  it("is asked for by the manual route, always", async () => {
    const { server } = serving();
    const { ask, questions } = answering(null);
    const tables = answered(server, ask);
    tables.hold("b", { name: "t", table: matchTable(), files: [MATCH_CLAIMS], changed: false });
    await tables.choose("b", NAMED);
    const bare = loadManifest(fixtureText("bare"));
    if (isLoadError(bare)) throw new Error("bare is refused");
    await tables.choose("c", bare);
    expect(questions).toEqual([
      { manifest: "Tables", table: { url: "match_claims.parquet" }, question: TABLE },
      { manifest: "The manifest", table: { url: null }, question: TABLE },
    ]);
    expect(await new MatchClaimTables(null, { ask }).choose("b", NAMED)).toEqual({
      informed: [],
      failed: [NO_SERVER],
    });
  });

  it("is loaded for every block by the session, its messages posted", async () => {
    const { server } = serving();
    const posted: Posted = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("served claims")),
    );
    const { ask, questions } = answering({ url: "https://example.org/m.parquet" });
    const opened = new WorkspaceSession({
      post: (level, text) => void posted.push([level, text]),
      author: () => DEFAULT_USER.name,
      matchClaims: server,
      askTables: ask,
      computes: () => true,
    });
    expect(opened.open(workspaceOf(tableManifest()))).toBe(null);
    await opened.tableLoader.loadNamedTables();
    expect(questions.map(({ question }) => question.kind)).toEqual(["table"]);
    expect(opened.tables.of("0000000000")?.name).toBe("m.parquet");
    expect(posted).toEqual([["info", "Loaded the MatchClaims of m.parquet."]]);
  });

  it("is loaded block after block in the canvas's order of blocks, wherever they lie", async () => {
    const { server } = serving();
    const { ask, questions } = answering(null);
    const opened = new WorkspaceSession({
      post: () => undefined,
      author: () => DEFAULT_USER.name,
      matchClaims: server,
      askTables: ask,
      computes: () => true,
    });
    const placed: [string, string, number, number, string][] = [
      ["000000000a", "A", 0, 200, "a2"],
      ["000000000b", "B", 300, 0, "a0"],
      ["000000000c", "C", 0, 0, "a1"],
    ];
    for (const [id, name, x, y, index] of placed) {
      const manifest = { ...tableManifest(), name };
      expect(
        opened.store.dispatchUnknown({
          type: "add",
          into: {},
          block: { id, manifest, x, y, index },
        }),
      ).toBeNull();
    }
    await opened.tableLoader.loadNamedTables();
    expect(questions.map(({ manifest }) => manifest)).toEqual(["B", "C", "A"]);
  });

  it("is served in the Fixture menu's table fixture's folder, the registry not", async () => {
    const served = {
      "/x/@timetoalign/timetoshare/fixtures/tables/0.2.0/match_claims.parquet": async () =>
        "/assets/m.parquet",
    };
    const fetched = vi.fn(async (input: string) => new Response(input));
    vi.stubGlobal("fetch", fetched);
    const read = servedSource(served);
    expect([read.name, await read.files()]).toEqual(["tables", ["match_claims.parquet"]]);
    expect(await (await read.read("match_claims.parquet"))?.text()).toBe("/assets/m.parquet");
    expect(await read.read("registry.parquet")).toBe(null);
    expect(await read.read("other.parquet")).toBe(null);
    expect(fetched.mock.calls.map(([input]) => input)).toEqual(["/assets/m.parquet"]);
  });
});

describe("no server reading a table", () => {
  const FAILURE = "The server did not answer the health check (Failed to fetch).";
  /** Each state in which no server reads a table: given, the check's failure, `unavailable`, `waiting`. */
  const STATES = [
    ["no server given", false, null, NO_SERVER, false],
    ["a server not answered yet", true, null, NO_SERVER, true],
    ["a server whose health check failed", true, FAILURE, `${FAILURE} ${NO_SERVER}`, false],
  ] as const;
  /** The states in which turning Show matches on says that matches need a server. */
  const TOLD = STATES.filter(([, , , , waiting]) => !waiting);
  /** What turning Show matches on says in those states. */
  const NEEDED: [MessageLevel, string] = ["info", NO_SERVER];

  /**
   * A session without blocks, the server given or not, its health check
   * failed with what `failure()` gives (`null`: not, or not yet), answered
   * while `computes()`; its questions and messages.
   */
  function sessionIn(
    given: boolean,
    failure: () => string | null,
    computes: () => boolean = () => false,
  ) {
    const { server, requests } = serving();
    const { ask, questions } = answering(null);
    const posted: Posted = [];
    const opened = new WorkspaceSession({
      post: (level, text) => void posted.push([level, text]),
      author: () => DEFAULT_USER.name,
      matchClaims: given ? server : null,
      askTables: ask,
      computes,
      healthFailure: failure,
    });
    return { opened, questions, requests, posted };
  }

  function addTwoBlocks(opened: WorkspaceSession): void {
    for (const [id, name, index] of [
      ["000000000a", "A", "a0"],
      ["000000000b", "B", "a1"],
    ] as const) {
      const manifest = { ...tableManifest(), name };
      expect(
        opened.store.dispatchUnknown({
          type: "add",
          into: {},
          block: { id, manifest, x: 0, y: 0, index },
        }),
      ).toBeNull();
    }
  }

  /**
   * Turn Show matches on in `opened` over the steps of README 9e: no
   * blocks, a block naming no table, two naming one, again, one of them
   * held, both held. The messages after each step.
   */
  async function postedInSteps(opened: WorkspaceSession, posted: Posted): Promise<Posted[]> {
    const after: Posted[] = [];
    const turnOn = async () => {
      await opened.tableLoader.loadNamedTables();
      after.push([...posted]);
    };
    await turnOn();
    const bare = loadManifest(fixtureText("bare"));
    if (isLoadError(bare)) throw new Error("bare is refused");
    expect(
      opened.store.dispatchUnknown({
        type: "add",
        into: {},
        block: { id: "000000000c", manifest: bare, x: 0, y: 0, index: "a2" },
      }),
    ).toBeNull();
    await turnOn();
    addTwoBlocks(opened);
    await turnOn();
    await turnOn();
    const held = { name: "t", table: matchTable(), files: [MATCH_CLAIMS], changed: false };
    opened.tables.hold("000000000a", held);
    await turnOn();
    opened.tables.hold("000000000b", held);
    await turnOn();
    return after;
  }

  it("says it in two plain sentences, the longer starting with the shorter", () => {
    expect(MATCHES_NEED_A_SERVER).toBe(NEED);
    expect(HOW_TO_START_A_SERVER).toBe(NO_SERVER);
    expect(NO_SERVER.startsWith(`${NEED} `)).toBe(true);
    expect([NEED.includes("`"), NO_SERVER.includes("`")]).toEqual([false, false]);
  });

  it.each(STATES)(
    "asks nothing on Show matches with %s",
    async (_, given, failure, text, waiting) => {
      const { server, requests } = serving();
      const { ask, questions } = answering({ url: "https://example.org/m.parquet" });
      const tables = new MatchClaimTables(given ? server : null, {
        ask,
        failure: () => failure,
        place: () => inFolder({}),
      });
      expect([tables.unavailable, tables.waiting]).toEqual([text, waiting]);
      expect(await tables.loadNamed("b", NAMED)).toEqual({ informed: [], failed: [] });
      expect(questions).toEqual([]);
      expect(requests).toEqual([]);
      expect(tables.of("b")).toBe(null);
    },
  );

  it.each(STATES)(
    "asks nothing on Load MatchClaims… with %s, and warns why",
    async (_, given, failure, text) => {
      const { server, requests } = serving();
      const { ask, questions } = answering({ url: "https://example.org/m.parquet" });
      const tables = new MatchClaimTables(given ? server : null, {
        ask,
        failure: () => failure,
      });
      expect(await tables.choose("b", NAMED)).toEqual({ informed: [], failed: [text] });
      expect(questions).toEqual([]);
      expect(requests).toEqual([]);
    },
  );

  it.each(TOLD)(
    "informs once per turning on with %s, until every table named is held",
    async (_, given, failure) => {
      const { opened, questions, requests, posted } = sessionIn(given, () => failure);
      expect(await postedInSteps(opened, posted)).toEqual([
        [NEEDED],
        [NEEDED, NEEDED],
        [NEEDED, NEEDED, NEEDED],
        [NEEDED, NEEDED, NEEDED, NEEDED],
        [NEEDED, NEEDED, NEEDED, NEEDED, NEEDED],
        [NEEDED, NEEDED, NEEDED, NEEDED, NEEDED],
      ]);
      expect(questions).toEqual([]);
      expect(requests).toEqual([]);
    },
  );

  it("says nothing on Show matches while the health check has not answered yet", async () => {
    const { opened, questions, requests, posted } = sessionIn(true, () => null);
    expect(opened.tables.waiting).toBe(true);
    expect(await postedInSteps(opened, posted)).toEqual([[], [], [], [], [], []]);
    expect(questions).toEqual([]);
    expect(requests).toEqual([]);
  });

  it("follows the health check: a server answering later reads tables", async () => {
    let answeredYet = false;
    const { opened, questions, posted } = sessionIn(
      true,
      () => null,
      () => answeredYet,
    );
    addTwoBlocks(opened);
    await opened.tableLoader.loadNamedTables();
    expect([questions, posted]).toEqual([[], []]);
    expect(await opened.tables.choose("000000000a", NAMED)).toEqual({
      informed: [],
      failed: [NO_SERVER],
    });
    answeredYet = true;
    expect([opened.tables.unavailable, opened.tables.waiting]).toEqual([null, false]);
    await opened.tableLoader.loadNamedTables();
    expect(questions.map(({ manifest, question }) => [manifest, question.kind])).toEqual([
      ["A", "table"],
      ["B", "table"],
    ]);
    // Both questions cancelled: no block holds a table, which is said.
    expect(posted).toEqual([["info", NO_MATCHES]]);
    await opened.tables.choose("000000000a", NAMED);
    expect(questions.at(-1)).toEqual({
      manifest: "Tables",
      table: { url: "match_claims.parquet" },
      question: TABLE,
    });
  });

  it("follows the health check: a check failing later informs once, asking nothing", async () => {
    let failure: string | null = null;
    const { opened, questions, requests, posted } = sessionIn(true, () => failure);
    addTwoBlocks(opened);
    await opened.tableLoader.loadNamedTables();
    expect(posted).toEqual([]);
    failure = FAILURE;
    expect([opened.tables.unavailable, opened.tables.waiting]).toEqual([
      `${FAILURE} ${NO_SERVER}`,
      false,
    ]);
    await opened.tableLoader.loadNamedTables();
    expect(posted).toEqual([NEEDED]);
    expect([questions, requests]).toEqual([[], []]);
  });

  it.each(STATES)(
    "reads no provenance, no events and no belief through the server with %s",
    async (_, given, failure, text) => {
      const { server, requests, asked } = serving();
      const tables = new MatchClaimTables(given ? server : null, { failure: () => failure });
      tables.hold("b", { name: "t", table: matchTable(), files: [MATCH_CLAIMS], changed: false });
      expect(tables.provenance("b", NAMED, ["claim_1"])).toBe(null);
      expect(tables.events("b", NAMED, ["claim_1"])).toBe(null);
      expect(
        await tables.believe("b", NAMED, {
          claim: "claim_1",
          actor: "tag:example.org,2026:me",
          belief: "true",
          date: "2026-11-23",
        }),
      ).toBe(text);
      expect([requests, asked]).toEqual([[], []]);
      expect(tables.of("b")?.changed).toBe(false);
    },
  );
});

describe("a manifest in no folder", () => {
  /** Tables read through `server`, which answered, every block's manifest in no folder; the user asked through `ask`. */
  function filesless(server: MatchClaimServer, ask: AskTables | null) {
    return answered(server, ask);
  }

  /** The file input waiting for the browser's picker. */
  async function waitingInput(): Promise<HTMLInputElement> {
    let input: HTMLInputElement | null = null;
    await vi.waitFor(() => {
      input = document.querySelector<HTMLInputElement>("input[type=file]");
      expect(input).not.toBe(null);
    });
    if (input === null) throw new Error("no file input is waiting");
    return input;
  }

  const MINE = new File([PARQUET], "mine.parquet");

  it("reads tables, asking for a table's file picked in the browser", async () => {
    const { server, requests } = serving();
    const { ask, questions } = answering({ file: MINE });
    const tables = filesless(server, ask);
    expect([tables.unavailable, tables.waiting]).toEqual([null, false]);
    expect(await tables.loadNamed("b", NAMED)).toEqual({
      informed: ["Loaded the MatchClaims of mine.parquet."],
      failed: [],
    });
    expect(questions).toEqual([
      { manifest: "Tables", table: { url: "match_claims.parquet" }, question: TABLE },
    ]);
    expect(requests.map(([, sent]) => sent)).toEqual([[MINE]]);
    expect(tables.of("b")?.name).toBe("mine.parquet");

    const [question] = questions.map((request) => request.question);
    if (question === undefined) throw new Error("nothing asked");
    const picking = question.locate();
    const input = await waitingInput();
    expect([input.accept, input.multiple]).toEqual([".parquet", false]);
    pickFiles([MINE]);
    const located = await picking;
    expect(located).toEqual({ file: MINE });
    expect(located !== null && "file" in located && located.file === MINE).toBe(true);
  });

  it("is cancelled with the picker", async () => {
    const { ask, questions } = answering(null);
    const tables = filesless(serving().server, ask);
    await tables.choose("b", NAMED);
    const [question] = questions.map((request) => request.question);
    if (question === undefined) throw new Error("nothing asked");
    const picking = question.locate();
    (await waitingInput()).dispatchEvent(new Event("cancel"));
    expect(await picking).toBe(null);
  });

  it("loads from a URL without a question, and Load MatchClaims… asks for the file", async () => {
    const { server, requests } = serving();
    const { ask, questions } = answering({ file: MINE });
    const tables = filesless(server, ask);
    const url = "https://example.org/p/m.parquet";
    const fetched = vi.fn(async (_input: URL) => new Response("served claims"));
    vi.stubGlobal("fetch", fetched);
    const named = {
      ...NAMED,
      resources: (NAMED.resources ?? []).map((resource) =>
        resource.type === "MatchClaim" ? { ...resource, url } : resource,
      ),
    };
    expect((await tables.loadNamed("c", named)).informed).toEqual([
      "Loaded the MatchClaims of m.parquet.",
    ]);
    expect(fetched.mock.calls.map(([input]) => String(input))).toEqual([url]);
    expect(questions).toEqual([]);

    expect(await tables.choose("d", NAMED)).toEqual({
      informed: ["Loaded the MatchClaims of mine.parquet."],
      failed: [],
    });
    expect(questions).toEqual([
      { manifest: "Tables", table: { url: "match_claims.parquet" }, question: TABLE },
    ]);
    expect(requests.map(([, [file]]) => file).at(-1)).toBe(MINE);
  });

  it("reads provenance and events and records beliefs", async () => {
    const answeredFile = new Blob([PARQUET, "answered"]);
    const provenance: (readonly Blob[])[] = [];
    const beliefs: (readonly Blob[])[] = [];
    const { server, asked } = serving();
    const tables = filesless(
      {
        ...server,
        matchClaimProvenance: async (_manifest, files) => {
          provenance.push(files);
          return [];
        },
        believeMatchClaim: async (_manifest, files) => {
          beliefs.push(files);
          return answeredFile;
        },
      },
      null,
    );
    tables.hold("b", { name: "t", table: matchTable(), files: [MATCH_CLAIMS], changed: false });
    expect(await tables.provenance("b", NAMED, ["claim_1"])).toEqual([]);
    expect(await tables.events("b", NAMED, ["claim_1"])).toEqual([]);
    expect(
      await tables.believe("b", NAMED, {
        claim: "claim_1",
        actor: "tag:example.org,2026:me",
        belief: "true",
        date: "2026-11-23",
      }),
    ).toBe(null);
    expect([provenance, asked.map(([, files]) => files), beliefs]).toEqual([
      [[MATCH_CLAIMS]],
      [[MATCH_CLAIMS]],
      [[MATCH_CLAIMS]],
    ]);
    expect([tables.of("b")?.files, tables.of("b")?.changed]).toEqual([[answeredFile], true]);
  });

  it("is what Show matches asks through the session, keeping nothing of where the file lies", async () => {
    const { server } = serving();
    const { ask, questions } = answering({ file: MINE });
    const posted: Posted = [];
    const opened = new WorkspaceSession({
      post: (level, text) => void posted.push([level, text]),
      author: () => DEFAULT_USER.name,
      matchClaims: server,
      askTables: ask,
      computes: () => true,
    });
    expect(opened.open(workspaceOf(withTableStacks(tableManifest())))).toBe(null);
    const before = opened.text();
    await opened.tableLoader.loadNamedTables();
    expect(questions.map(({ question }) => question)).toEqual([TABLE]);
    expect(posted).toEqual([["info", "Loaded the MatchClaims of mine.parquet."]]);
    expect(opened.tables.of("0000000000")?.name).toBe("mine.parquet");
    expect(opened.text()).toBe(before);
  });
});

describe("events on demand", () => {
  const CLAIM_1: ClaimEvents = {
    id: "claim_1",
    nodes: [
      { timeline_id: "clt_1", event_id: "note_1", event_name: "C4", parse_id: null },
      { timeline_id: "dpt_1", event_id: "projection_1", event_name: null, parse_id: null },
    ],
    certainty: 1,
    is_synchronous: true,
  };

  it("are asked once per table and claims", async () => {
    const { server, asked } = serving(matchTable(), async () => [CLAIM_1]);
    const tables = answered(server, null);
    tables.hold("b", { name: "t", table: matchTable(), files: [MATCH_CLAIMS], changed: false });
    const first = tables.events("b", NAMED, ["claim_1"]);
    expect(await first).toEqual([CLAIM_1]);
    expect(tables.events("b", NAMED, ["claim_1"])).toBe(first);
    await tables.events("b", NAMED, ["claim_2"]);
    expect(asked.map(([, file, claims]) => [file, claims])).toEqual([
      [[MATCH_CLAIMS], ["claim_1"]],
      [[MATCH_CLAIMS], ["claim_2"]],
    ]);
    expect(asked[0]?.[0]).toContain('"#resource_1"');
    expect(tables.events("c", NAMED, ["claim_1"])).toBe(null);
    expect(new MatchClaimTables(null).events("b", NAMED, [])).toBe(null);
  });

  it("let a refused request go, so the next asks again", async () => {
    let refuse = true;
    const refused = new ServerError("status", 422, "no", undefined, {
      path: ["claims", 0],
      message: "the MatchClaim table has no MatchClaim 'claim_99'",
      problems: [],
    });
    const { server, asked } = serving(matchTable(), async () => {
      if (refuse) throw refused;
      return [];
    });
    const tables = answered(server, null);
    tables.hold("b", { name: "t", table: matchTable(), files: [MATCH_CLAIMS], changed: false });
    await expect(tables.events("b", NAMED, ["claim_99"])).rejects.toBe(refused);
    refuse = false;
    expect(await tables.events("b", NAMED, ["claim_99"])).toEqual([]);
    expect(asked.length).toBe(2);
    expect(eventsFailure(refused)).toBe("The MatchClaims' events could not be read: no");
    expect(eventsFailure(new ServerError("status", 501, "501 Not Implemented"))).toBe(
      "The MatchClaims' events could not be read: this server cannot read MatchClaim tables.",
    );
  });
});

describe("in the manifest's folder", () => {
  const MANIFEST_PATH = "story/step1.yaml";
  const TABLE_PATH = "story/step1.match_claims.parquet";
  const STEP = { ...tableManifest(), name: "LayerIt" };

  /** The LayerIt manifest naming its MatchClaim table by `url`. */
  function naming(url: string) {
    return {
      ...STEP,
      resources: (STEP.resources ?? []).map((resource) =>
        resource.type === "MatchClaim" ? { ...resource, url } : resource,
      ),
    };
  }
  const LAYERIT = naming("step1.match_claims.parquet");

  /** The manifest at `story/step1.yaml` in the granted folder `LayerIt` holding `held`, each read recorded. */
  function granted(held: Record<string, Blob>) {
    const read: string[] = [];
    const place: BlockPlace = { source: heldFolder("LayerIt", held, read), path: MANIFEST_PATH };
    return { place, read };
  }

  it("loads the table beside the manifest's file without a question", async () => {
    const { server, requests } = serving();
    const { ask, questions } = answering(null);
    const { place, read } = granted({ [TABLE_PATH]: MATCH_CLAIMS });
    const tables = answered(server, ask, place);
    expect(await tables.loadNamed("b", LAYERIT)).toEqual({
      informed: ["Loaded the MatchClaims of step1.match_claims.parquet."],
      failed: [],
    });
    expect([read, questions]).toEqual([[TABLE_PATH], []]);
    expect(requests.map(([, sent]) => sent)).toEqual([[MATCH_CLAIMS]]);
  });

  it("asks once for the table where the folder lacks it, and loads the file picked", async () => {
    const { server, requests } = serving();
    const picked = new File([PARQUET, "c"], "claims.parquet");
    const { ask, questions } = answering({ file: picked });
    const { place } = granted({});
    const tables = answered(server, ask, place);
    expect(await tables.loadNamed("b", LAYERIT)).toEqual({
      informed: ["Loaded the MatchClaims of claims.parquet."],
      failed: [],
    });
    expect(questions.map(({ question }) => question)).toEqual([
      { kind: "table", missing: MANIFEST_PATH, locate: expect.any(Function) },
    ]);
    expect(requests.map(([, sent]) => sent)).toEqual([[picked]]);
  });

  it("asks for a folder not granted, grants the folder chosen and reads the table in it", async () => {
    const { server, requests } = serving();
    const read: string[] = [];
    const chosen = heldFolder("other name", { [TABLE_PATH]: MATCH_CLAIMS }, read);
    const { ask, questions } = answering({ folder: chosen });
    const grants: [FolderSource, string][] = [];
    const tables = new MatchClaimTables(server, {
      ask,
      computes: () => true,
      place: () => ({ missing: "LayerIt", path: MANIFEST_PATH }),
      grant: (source, name) => void grants.push([source, name]),
    });
    expect(await tables.loadNamed("b", LAYERIT)).toEqual({
      informed: ["Loaded the MatchClaims of step1.match_claims.parquet."],
      failed: [],
    });
    expect(questions.map(({ question }) => question)).toEqual([
      {
        kind: "folder",
        name: "LayerIt",
        locate: expect.any(Function),
        locateZip: expect.any(Function),
      },
    ]);
    expect(grants).toEqual([[chosen, "LayerIt"]]);
    expect(grants[0]?.[0]).toBe(chosen);
    expect(read).toEqual([TABLE_PATH]);
    expect(requests.map(([, sent]) => sent)).toEqual([[MATCH_CLAIMS]]);

    const empty = new MatchClaimTables(server, {
      ask: answering({ folder: heldFolder("LayerIt", {}) }).ask,
      computes: () => true,
      place: () => ({ missing: "LayerIt", path: MANIFEST_PATH }),
    });
    expect(await empty.loadNamed("b", LAYERIT)).toEqual({
      informed: [],
      failed: ["step1.match_claims.parquet is not beside step1.yaml."],
    });
  });

  it("asks once per missing folder in a round, and loads what waited once it is granted", async () => {
    const { server, requests } = serving();
    const { ask, questions } = answering(null);
    let place: BlockPlace = { missing: "LayerIt", path: MANIFEST_PATH };
    const tables = new MatchClaimTables(server, { ask, computes: () => true, place: () => place });
    const asked = new Set<string>();
    const none = { informed: [], failed: [] };
    expect(await tables.loadNamed("b", LAYERIT, asked)).toEqual(none);
    expect(await tables.loadNamed("c", LAYERIT, asked)).toEqual(none);
    expect(questions.map(({ question }) => question.kind)).toEqual(["folder"]);
    const manifests = { b: LAYERIT, c: LAYERIT };
    const manifestOf = (block: string) => manifests[block as keyof typeof manifests];
    expect(await tables.loadWaiting("Other", manifestOf)).toEqual(none);
    const read: string[] = [];
    place = {
      source: heldFolder("LayerIt", { [TABLE_PATH]: MATCH_CLAIMS }, read),
      path: MANIFEST_PATH,
    };
    expect(await tables.loadWaiting("LayerIt", manifestOf)).toEqual({
      informed: [
        "Loaded the MatchClaims of step1.match_claims.parquet.",
        "Loaded the MatchClaims of step1.match_claims.parquet.",
      ],
      failed: [],
    });
    expect([questions.length, read, requests.length]).toEqual([1, [TABLE_PATH, TABLE_PATH], 2]);
    expect([tables.of("b")?.name, tables.of("c")?.name]).toEqual([
      "step1.match_claims.parquet",
      "step1.match_claims.parquet",
    ]);
  });

  it("reads a folder table from all its Parquet files, in code-point order", async () => {
    // A folder has no size and no integrity.
    const folderTable = {
      ...STEP,
      resources: (STEP.resources ?? []).map(({ size: _, integrity: __, ...resource }) =>
        resource.type === "MatchClaim" ? { ...resource, url: "tables/MatchClaim/" } : resource,
      ),
    };
    const partA = new Blob([PARQUET, "a"]);
    const partB = new Blob([PARQUET, "b"]);
    const { server, requests } = serving();
    const one = granted({
      "story/tables/MatchClaim/part_a.parquet": partA,
      "story/tables/MatchClaim/_meta.parquet": REGISTRY,
      "story/tables/MatchClaim/.hidden.parquet": REGISTRY,
      "story/tables/MatchClaim/sub/z.parquet": REGISTRY,
    });
    expect(await answered(server, null, one.place).loadNamed("b", folderTable)).toEqual({
      informed: ["Loaded the MatchClaims of tables/MatchClaim/."],
      failed: [],
    });
    expect(requests.map(([, sent]) => sent.length)).toEqual([1]);
    expect(requests[0]?.[1][0]).toBe(partA);

    // Given in the other order, the parts are sent by code point of their paths.
    const two = granted({
      "story/tables/MatchClaim/part_b.parquet": partB,
      "story/tables/MatchClaim/part_a.parquet": partA,
    });
    const answeredFile = new Blob([PARQUET, "answered"]);
    const tables = answered(
      { ...server, believeMatchClaim: async () => answeredFile },
      null,
      two.place,
    );
    expect(await tables.loadNamed("b", folderTable)).toEqual({
      informed: ["Loaded the MatchClaims of tables/MatchClaim/."],
      failed: [],
    });
    const [, sent = []] = requests[1] ?? [];
    expect([sent.length, sent[0] === partA, sent[1] === partB]).toEqual([2, true, true]);
    const held = tables.of("b");
    expect([held?.name, held?.files.length, held?.files[0], held?.files[1]]).toEqual([
      "tables/MatchClaim/",
      2,
      partA,
      partB,
    ]);

    // A belief holds the one file the server answers; saving it offers the folder's name.
    const belief = {
      claim: "claim_1",
      actor: "tag:example.org,2026:me",
      belief: "true",
      date: "2026-11-23",
    } as const;
    expect(await tables.believe("b", folderTable, belief)).toBe(null);
    expect([tables.of("b")?.files.length, tables.of("b")?.files[0]]).toEqual([1, answeredFile]);
    expect(tables.of("b")?.files[0]).toBe(answeredFile);
    const downloads: string[] = [];
    URL.createObjectURL = () => "blob:test/0";
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
    expect(await tables.save("b")).toBe("MatchClaim.parquet");
    expect(downloads).toEqual(["MatchClaim.parquet"]);
  });

  const WEB_TABLE = "https://example.org/p/step1.match_claims.parquet";

  it("fetches a table named by an absolute URL, reading nothing in the folder", async () => {
    for (const url of [WEB_TABLE, WEB_TABLE.replace("https:", "http:")]) {
      const { server, requests } = serving();
      const { ask, questions } = answering(null);
      const { place, read } = granted({ [TABLE_PATH]: MATCH_CLAIMS });
      const fetching = vi.fn(async (_input: URL) => new Response("served claims"));
      vi.stubGlobal("fetch", fetching);
      const tables = answered(server, ask, place);
      expect(await tables.loadNamed("b", naming(url))).toEqual({
        informed: ["Loaded the MatchClaims of step1.match_claims.parquet."],
        failed: [],
      });
      expect(fetching.mock.calls.map(([input]) => String(input))).toEqual([url]);
      expect([read, questions]).toEqual([[], []]);
      expect(await requests[0]?.[1][0]?.text()).toBe("served claims");
      expect(tables.of("b")?.name).toBe("step1.match_claims.parquet");
    }
  });

  it("asks as Load MatchClaims… asks where the URL cannot be fetched, saying why", async () => {
    const { server, requests } = serving();
    const { ask, questions } = answering(null);
    const { place, read } = granted({ [TABLE_PATH]: MATCH_CLAIMS });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 404, statusText: "Not Found" })),
    );
    const tables = answered(server, ask, place);
    expect(await tables.loadNamed("b", naming(WEB_TABLE))).toEqual({
      informed: [],
      failed: [`${WEB_TABLE} could not be read: 404 Not Found`],
    });
    expect(
      questions.map(({ manifest, table, question }) => [
        manifest,
        table,
        question.kind,
        question.kind === "table" ? question.missing : undefined,
      ]),
    ).toEqual([["LayerIt", { url: WEB_TABLE }, "table", null]]);
    expect([read, requests, tables.of("b")]).toEqual([[], [], null]);
  });
});

describe("reads under way", () => {
  /**
   * A server whose every table request waits until the test settles it:
   * `requests` records each request's files, `answer(n)` and `refuse(n,
   * error)` settle the `n`th.
   */
  function held(table: MatchClaimTable = matchTable()) {
    const requests: (readonly Blob[])[] = [];
    const settles: {
      resolve: (table: MatchClaimTable) => void;
      reject: (error: unknown) => void;
    }[] = [];
    const server: MatchClaimServer = {
      matchClaims: (_manifest, files) => {
        requests.push(files);
        return new Promise((resolve, reject) => void settles.push({ resolve, reject }));
      },
      matchClaimProvenance: async () => {
        throw new Error("loading asks no provenance");
      },
      believeMatchClaim: async () => {
        throw new Error("loading records no belief");
      },
      matchClaimEvents: async () => {
        throw new Error("loading reads no events");
      },
    };
    const settle = (n: number) => {
      const found = settles[n];
      if (found === undefined) throw new Error(`no request ${n} is waiting`);
      return found;
    };
    return {
      server,
      requests,
      answer: (n: number) => settle(n).resolve(table),
      refuse: (n: number, error: unknown) => settle(n).reject(error),
    };
  }

  /** Wait until `requests` holds `count` requests. */
  async function requested(requests: readonly unknown[], count: number): Promise<void> {
    await vi.waitFor(() => expect(requests.length).toBe(count));
  }

  const IN_FOLDER = () => inFolder({ "match_claims.parquet": MATCH_CLAIMS });

  it("are pending while the server reads, and no longer once it answered", async () => {
    const { server, requests, answer } = held();
    const tables = answered(server, null, IN_FOLDER());
    const loading = tables.loadNamed("b", NAMED);
    await requested(requests, 1);
    expect([tables.pending("b"), tables.pending("c")]).toEqual(["match_claims.parquet", null]);
    answer(0);
    expect(await loading).toEqual({
      informed: ["Loaded the MatchClaims of match_claims.parquet."],
      failed: [],
    });
    expect(tables.pending("b")).toBe(null);
  });

  it("are no longer pending once the server refused", async () => {
    const { server, requests, refuse } = held();
    const tables = answered(server, null, IN_FOLDER());
    const loading = tables.loadNamed("b", NAMED);
    await requested(requests, 1);
    refuse(0, new Error("boom"));
    expect(await loading).toEqual({
      informed: [],
      failed: ["match_claims.parquet could not be loaded: boom"],
    });
    expect(tables.pending("b")).toBe(null);
  });

  it("are not pending while the user is asked, and the file picked is, under its name", async () => {
    const { server, requests, answer } = held();
    const pendingWhenAsked: (string | null)[] = [];
    const mine = new File([PARQUET], "mine.parquet");
    const tables: MatchClaimTables = new MatchClaimTables(server, {
      ask: async () => {
        pendingWhenAsked.push(tables.pending("b"));
        return { file: mine };
      },
      computes: () => true,
      place: () => inFolder({}),
    });
    const loading = tables.loadNamed("b", NAMED);
    await requested(requests, 1);
    expect([pendingWhenAsked, tables.pending("b")]).toEqual([[null], "mine.parquet"]);
    answer(0);
    await loading;
    expect(tables.pending("b")).toBe(null);
  });

  it("let a late automatic result go where the block came to hold a table, changed", async () => {
    const { server, requests, answer } = held();
    const told: [string, string][] = [];
    const tables = new MatchClaimTables(server, {
      computes: () => true,
      place: () => IN_FOLDER(),
      held: (block, loaded) => void told.push([block, loaded.name]),
    });
    const loading = tables.loadNamed("b", NAMED);
    await requested(requests, 1);
    const mine = {
      name: "mine.parquet",
      table: matchTable(),
      files: [new Blob([PARQUET])],
      changed: true,
    };
    tables.hold("b", mine);
    answer(0);
    expect(await loading).toEqual({ informed: [], failed: [] });
    expect(tables.of("b")).toBe(mine);
    expect(tables.of("b")?.changed).toBe(true);
    expect(tables.changed).toEqual([{ block: "b", loaded: mine }]);
    expect(told).toEqual([["b", "mine.parquet"]]);
  });

  it("let a result go once another workspace is opened", async () => {
    const { server, requests, answer } = held();
    const tables = answered(server, null, IN_FOLDER());
    const loading = tables.loadNamed("b", NAMED);
    await requested(requests, 1);
    tables.clear();
    expect(tables.pending("b")).toBe(null);
    answer(0);
    expect(await loading).toEqual({ informed: [], failed: [] });
    expect([tables.of("b"), tables.pending("b"), tables.blocks]).toEqual([null, null, []]);
  });

  /** A session over `server`, each question answered with `mine.parquet`; Show matches on while `shown()`. */
  function showing(server: MatchClaimServer, shown: () => boolean = () => true) {
    const posted: Posted = [];
    const { ask, questions } = answering({ file: new File([PARQUET], "mine.parquet") });
    const opened = new WorkspaceSession({
      post: (level, text) => void posted.push([level, text]),
      author: () => DEFAULT_USER.name,
      matchClaims: server,
      askTables: ask,
      computes: () => true,
      matchesShown: shown,
    });
    return { opened, posted, questions };
  }

  /** Add a block called `name`, holding the table fixture's manifest, at index `index`. */
  function addBlock(opened: WorkspaceSession, id: string, name: string, index: string): void {
    const manifest = { ...tableManifest(), name };
    expect(
      opened.store.dispatchUnknown({
        type: "add",
        into: {},
        block: { id, manifest, x: 0, y: 0, index },
      }),
    ).toBeNull();
  }

  it("run Show matches turned on meanwhile once the load under way settles", async () => {
    const { server, requests, answer } = held();
    const { opened, posted, questions } = showing(server);
    addBlock(opened, "000000000a", "A", "a0");
    const first = opened.tableLoader.loadNamedTables();
    await requested(requests, 1);
    addBlock(opened, "000000000b", "B", "a1");
    await opened.tableLoader.loadNamedTables();
    expect(questions.map(({ manifest }) => manifest)).toEqual(["A"]);
    answer(0);
    await requested(requests, 2);
    answer(1);
    await first;
    expect(questions.map(({ manifest }) => manifest)).toEqual(["A", "B"]);
    expect([opened.tables.of("000000000a")?.name, opened.tables.of("000000000b")?.name]).toEqual([
      "mine.parquet",
      "mine.parquet",
    ]);
    expect(posted).toEqual([
      ["info", "Loaded the MatchClaims of mine.parquet."],
      ["info", "Loaded the MatchClaims of mine.parquet."],
    ]);
  });

  it("drop what was asked meanwhile once Show matches was turned off", async () => {
    const { server, requests, answer } = held();
    let shown = true;
    const { opened, questions } = showing(server, () => shown);
    addBlock(opened, "000000000a", "A", "a0");
    const first = opened.tableLoader.loadNamedTables();
    await requested(requests, 1);
    addBlock(opened, "000000000b", "B", "a1");
    await opened.tableLoader.loadNamedTables();
    shown = false;
    answer(0);
    await first;
    expect([questions.length, requests.length, opened.tables.of("000000000b")]).toEqual([
      1,
      1,
      null,
    ]);
  });

  /** The workspace of blocks A and B, each the table fixture's manifest under its name, in no folder. */
  const A_AND_B = workspaceOf({ ...tableManifest(), name: "A" }, { ...tableManifest(), name: "B" });

  it("stop a load once another workspace is opened, saying nothing about either", async () => {
    const { server, requests, answer } = held();
    const { opened, posted, questions } = showing(server);
    expect(opened.open(A_AND_B)).toBe(null);
    const blocks = Object.keys(opened.store.view.blocks);
    const first = opened.tableLoader.loadNamedTables();
    await requested(requests, 1);
    expect(opened.open(A_AND_B)).toBe(null);
    expect(Object.keys(opened.store.view.blocks)).toEqual(blocks);
    answer(0);
    await first;
    expect(questions.map(({ manifest }) => manifest)).toEqual(["A"]);
    expect(requests.length).toBe(1);
    expect(opened.tables.blocks).toEqual([]);
    expect(blocks.map((block) => opened.tables.pending(block))).toEqual([null, null]);
    expect(posted).toEqual([]);
  });

  it("run Show matches turned on after another workspace was opened for that workspace", async () => {
    const { server, requests, answer } = held();
    const { opened, posted, questions } = showing(server);
    expect(opened.open(A_AND_B)).toBe(null);
    const first = opened.tableLoader.loadNamedTables();
    await requested(requests, 1);
    expect(opened.open(A_AND_B)).toBe(null);
    await opened.tableLoader.loadNamedTables();
    answer(0);
    await requested(requests, 2);
    answer(1);
    await requested(requests, 3);
    answer(2);
    await first;
    expect(questions.map(({ manifest }) => manifest)).toEqual(["A", "A", "B"]);
    expect(
      Object.keys(opened.store.view.blocks).map((block) => opened.tables.of(block)?.name),
    ).toEqual(["mine.parquet", "mine.parquet"]);
    expect(posted).toEqual([
      ["info", "Loaded the MatchClaims of mine.parquet."],
      ["info", "Loaded the MatchClaims of mine.parquet."],
    ]);
  });

  /** A question the test answers by hand (`answer`), each asked recorded in `questions`. */
  function askedOpen() {
    const questions: TableRequest[] = [];
    let settle: ((choice: TableChoice | null) => void) | null = null;
    const ask: AskTables = (request) => {
      questions.push(request);
      return new Promise((resolve) => {
        settle = resolve;
      });
    };
    const answer = (choice: TableChoice | null) => {
      if (settle === null) throw new Error("no question is open");
      settle(choice);
    };
    return { ask, questions, answer };
  }

  it("take nothing from a question answered once another workspace is opened", async () => {
    const TABLE_PATH = "story/step1.match_claims.parquet";
    const LAYERIT = {
      ...tableManifest(),
      name: "LayerIt",
      resources: (tableManifest().resources ?? []).map((resource) =>
        resource.type === "MatchClaim"
          ? { ...resource, url: "step1.match_claims.parquet" }
          : resource,
      ),
    };
    const none = { informed: [], failed: [] };

    const { server, requests } = serving();
    const read: string[] = [];
    const chosen = heldFolder("LayerIt", { [TABLE_PATH]: MATCH_CLAIMS }, read);
    const folderAsked = askedOpen();
    const grants: [FolderSource, string][] = [];
    const tables = new MatchClaimTables(server, {
      ask: folderAsked.ask,
      computes: () => true,
      place: () => ({ missing: "LayerIt", path: "story/step1.yaml" }),
      grant: (source, name) => void grants.push([source, name]),
    });
    const loading = tables.loadNamed("b", LAYERIT);
    await vi.waitFor(() => expect(folderAsked.questions.length).toBe(1));
    expect(folderAsked.questions[0]?.question.kind).toBe("folder");
    tables.clear();
    folderAsked.answer({ folder: chosen });
    expect(await loading).toEqual(none);
    expect([grants, read, requests.length, tables.of("b"), tables.pending("b")]).toEqual([
      [],
      [],
      0,
      null,
      null,
    ]);
    expect(await tables.loadWaiting("LayerIt", () => LAYERIT)).toEqual(none);
    expect([folderAsked.questions.length, requests.length]).toEqual([1, 0]);

    const fileAsked = askedOpen();
    const picked = answered(server, fileAsked.ask, inFolder({}));
    const pickedLoading = picked.loadNamed("b", NAMED);
    await vi.waitFor(() => expect(fileAsked.questions.length).toBe(1));
    picked.clear();
    fileAsked.answer({ file: new File([PARQUET], "mine.parquet") });
    expect(await pickedLoading).toEqual(none);
    expect([requests.length, picked.of("b"), picked.blocks]).toEqual([0, null, []]);
  });
});

describe("a load that throws", () => {
  /** A session over one block "A", its table's file asked through `ask`; what it posted. */
  function throwing(ask: AskTables) {
    const posted: Posted = [];
    const calls: TableRequest[] = [];
    const opened = new WorkspaceSession({
      post: (level, text) => void posted.push([level, text]),
      author: () => DEFAULT_USER.name,
      matchClaims: serving().server,
      askTables: async (request) => {
        calls.push(request);
        return ask(request);
      },
      computes: () => true,
    });
    const manifest = { ...tableManifest(), name: "A" };
    expect(
      opened.store.dispatchUnknown({
        type: "add",
        into: {},
        block: { id: "000000000a", manifest, x: 0, y: 0, index: "a0" },
      }),
    ).toBeNull();
    return { opened, posted, calls };
  }

  it("is posted once as an error, and Show matches never rejects", async () => {
    const { opened, posted, calls } = throwing(async () => {
      throw new Error("the dialog broke");
    });
    await expect(opened.tableLoader.loadNamedTables()).resolves.toBeUndefined();
    expect(posted).toEqual([["error", "The MatchClaim tables were not loaded: the dialog broke"]]);
    expect(opened.tables.pending("000000000a")).toBe(null);
    await opened.tableLoader.loadNamedTables();
    expect(calls.length).toBe(2);
  });

  it("says so for a folder chosen where the question asked for a table", async () => {
    const { opened, posted } = throwing(async () => ({ folder: heldFolder("f", {}, []) }));
    await expect(opened.tableLoader.loadNamedTables()).resolves.toBeUndefined();
    expect(posted).toEqual([
      [
        "error",
        "The MatchClaim tables were not loaded: a folder was chosen where the question asked for a table",
      ],
    ]);
  });
});
