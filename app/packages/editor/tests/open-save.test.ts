/** Open… with a manifest, and Save into the opened file; derived in `README.md` ("Files"). */

import { createHash } from "node:crypto";
import { ServerError } from "@timetoalign/tilie-client";
import {
  createStore,
  DEFAULT_USER,
  emptyWorkspace,
  isLoadError,
  readManifestFile,
  readWorkspace,
  writeWorkspace,
} from "@timetoalign/tilie-core";
import { fontMetrics } from "@timetoalign/timetoshare";
import { flushSync, mount, tick, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App.svelte";
import type { Snapshot } from "../src/autosave.ts";
import type { TableRequest } from "../src/matchClaims.svelte.ts";
import type { SessionFiles } from "../src/workspaceSession.svelte.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { stubEditor } from "./dom.ts";
import { matchTable, TABLE_MANIFEST_TEXT, tableManifest } from "./matches.ts";
import {
  answer,
  fixture,
  fixtureText,
  flushAutosaves,
  hook,
  interceptDownloads,
  openDialog,
  pickFile,
  slotsRead,
  workspaceOf,
} from "./support.ts";

/** What the slot `current` gives instead of IndexedDB's snapshot, while set. */
const recovered = vi.hoisted(() => ({ snapshot: null as Snapshot | null }));

vi.mock("../src/autosave.ts", async (importOriginal) => {
  const recorded = (await import("./support.ts")).recordAutosaves(await importOriginal());
  return {
    ...recorded,
    recoverWorkspace: (key: string) =>
      recovered.snapshot === null
        ? recorded.recoverWorkspace(key)
        : Promise.resolve(recovered.snapshot),
  };
});

let app: ReturnType<typeof mount> | undefined;

function start(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ name: "tilie-server", version: "0.1.0" })),
  );
  app = mount(App, { target: document.body });
  flushSync();
}

beforeEach(() => {
  window.history.replaceState({}, "", "/");
  stubEditor();
});

afterEach(async () => {
  if (app !== undefined) unmount(app);
  app = undefined;
  recovered.snapshot = null;
  await flushAutosaves();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Open the File menu, let it focus its first item as it does before a viewer chooses, and choose `label`. */
async function choose(label: string): Promise<void> {
  document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')?.click();
  await tick();
  const found = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (entry) => entry.querySelector("span")?.textContent === label,
  );
  if (found === undefined) throw new Error(`no menu item ${label}`);
  found.click();
  flushSync();
}

function key(init: KeyboardEventInit): void {
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
  );
  flushSync();
}

/** The file's name as the page's title shows it, "• " first while unsaved. */
function fileName(): string {
  return document.title.replace(/ – TimeLineEditor$/u, "");
}

function blocks(): number {
  return Object.keys(hook().store().view.blocks).length;
}

/** The text Save writes of the open store. */
function written(): string {
  return writeWorkspace(hook().store().snapshot());
}

/** Add `bare` as one more block through the open store. */
function addBlock(id: string): void {
  const refusal = hook()
    .store()
    .dispatch({ type: "add", into: {}, block: { id, manifest: fixture("bare"), x: 0, y: 0 } });
  if (refusal !== null) throw new Error(refusal.message);
  flushSync();
}

/** Open… with the fallback input answered by `bare.yaml`; the input. */
async function openBare(): Promise<HTMLInputElement> {
  await choose("Open…");
  let input: HTMLInputElement | undefined;
  await vi.waitFor(() => {
    input = pickFile("bare.yaml", fixtureText("bare"));
  });
  if (input === undefined) throw new Error("no input");
  return input;
}

/** The messages shown, as [level, text]. */
function shownMessages(): [string | null, string | undefined][] {
  return Array.from(document.querySelectorAll('[data-testid="message"]'), (card) => [
    card.getAttribute("data-level"),
    card.querySelector("p")?.textContent,
  ]);
}

const QUESTION = {
  question: "Add bare.yaml to the open workspace, or open it in a new, empty workspace?",
  answers: ["Add", "New workspace", "Cancel"],
};

describe("Open… with a manifest", () => {
  it("imports it into an empty workspace without a question", async () => {
    start();
    const input = await openBare();
    expect(input.accept).toBe(".tle.json,.json,.yaml,.yml,.parquet");
    await vi.waitFor(() => expect(blocks()).toBe(1));
    expect([hook().store().journal.length, openDialog()]).toEqual([1, null]);
  });

  it("asks whether to add it, or to open it in a new, empty workspace", async () => {
    start();
    hook().load(workspaceOf("nested"));
    const saved = hook().store();
    await openBare();
    await vi.waitFor(() => expect(openDialog()).toEqual(QUESTION));
    expect(document.activeElement?.textContent).toBe("Add");
    answer("Cancel");
    await vi.waitFor(() => expect(openDialog()).toBe(null));
    expect([hook().store() === saved, blocks()]).toEqual([true, 1]);

    await openBare();
    await vi.waitFor(() => expect(openDialog()).toEqual(QUESTION));
    answer("Add");
    await vi.waitFor(() => expect(blocks()).toBe(2));
    const [, added] = Object.keys(hook().store().view.blocks);

    hook().select([]);
    await openBare();
    await vi.waitFor(() => expect(openDialog()).toEqual(QUESTION));
    answer("Add");
    await vi.waitFor(() => expect(hook().selection()).toEqual([{ block: added }]));
    await vi.waitFor(() => expect(shownMessages()).toHaveLength(1));
    expect([blocks(), hook().store().journal.length, shownMessages()]).toEqual([
      2,
      2,
      [["warning", 'bare.yaml is already open as "Anonymous bundle", which is now selected.']],
    ]);

    const downloads = interceptDownloads();
    const unsaved = written();
    await openBare();
    await vi.waitFor(() => expect(openDialog()).toEqual(QUESTION));
    answer("New workspace");
    await vi.waitFor(() => expect(blocks()).toBe(1));
    expect(downloads).toEqual([["untitled.tle.json", unsaved]]);
    expect([hook().store().view.name, hook().store().journal.length, fileName()]).toEqual([
      "untitled",
      1,
      "• untitled.tle.json",
    ]);
  });

  it("refuses a manifest held already without leaving the open editors", async () => {
    start();
    hook().load(workspaceOf("nested"));
    const [nested] = Object.keys(hook().store().view.blocks);
    await openBare();
    await vi.waitFor(() => expect(openDialog()).toEqual(QUESTION));
    answer("Add");
    await vi.waitFor(() => expect(blocks()).toBe(2));
    const [, added] = Object.keys(hook().store().view.blocks);
    if (nested === undefined || added === undefined) throw new Error("two blocks expected");
    const dismiss = () => {
      for (const button of document.querySelectorAll<HTMLButtonElement>(
        '[data-testid="message"] button',
      ))
        button.click();
      flushSync();
    };

    expect(hook().open({ block: added })).toBe(null);
    flushSync();
    hook().select([]);
    await openBare();
    await vi.waitFor(() => expect(openDialog()).toEqual(QUESTION));
    answer("Add");
    await vi.waitFor(() => expect(shownMessages()).toHaveLength(1));
    expect([
      hook()
        .editing()
        .map(({ target, kind }) => ({ target, kind })),
      hook().selection(),
      blocks(),
      hook().store().journal.length,
      shownMessages(),
    ]).toEqual([
      [{ target: { block: added }, kind: "bundle" }],
      [{ block: added }],
      2,
      2,
      [["warning", 'bare.yaml is already open as "Anonymous bundle", which is now selected.']],
    ]);
    dismiss();
    hook().done();
    flushSync();

    expect(hook().open({ block: nested })).toBe(null);
    flushSync();
    await openBare();
    await vi.waitFor(() => expect(openDialog()).toEqual(QUESTION));
    answer("Add");
    await vi.waitFor(() => expect(shownMessages()).toHaveLength(1));
    expect([
      hook()
        .editing()
        .map(({ target, kind }) => ({ target, kind })),
      hook().selection(),
      blocks(),
      hook().store().journal.length,
      shownMessages(),
    ]).toEqual([
      [{ target: { block: nested }, kind: "bundle" }],
      [{ block: nested }],
      2,
      2,
      [["warning", 'bare.yaml is already open as "Anonymous bundle".']],
    ]);
  });

  it("opens it in a new workspace at once from a saved one, and not at all when the save is cancelled", async () => {
    start();
    const downloads = interceptDownloads();
    hook().load(workspaceOf("bare"));
    const saved = hook().store();
    await openBare();
    await vi.waitFor(() => expect(openDialog()).toEqual(QUESTION));
    answer("New workspace");
    await vi.waitFor(() => expect(hook().store()).not.toBe(saved));
    await vi.waitFor(() => expect(blocks()).toBe(1));
    expect([downloads, blocks(), hook().store().journal.length]).toEqual([[], 1, 1]);

    vi.stubGlobal(
      "showSaveFilePicker",
      vi.fn(async () => {
        throw new DOMException("cancelled", "AbortError");
      }),
    );
    const kept = hook().store();
    await openBare();
    await vi.waitFor(() => expect(openDialog()).toEqual(QUESTION));
    answer("New workspace");
    await vi.waitFor(() => expect(openDialog()).toBe(null));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([hook().store() === kept, blocks()]).toEqual([true, 1]);
  });
});

/** A file handle holding `text`, recording what is written into it; its permission calls answer as given. */
function fileHandle(
  name: string,
  text: string,
  permission: { query: PermissionState; request: PermissionState } | null = {
    query: "granted",
    request: "granted",
  },
  refuse = false,
) {
  const writes: string[] = [];
  const handle = {
    kind: "file",
    name,
    getFile: async () => new File([text], name),
    createWritable: async () => {
      if (refuse) throw new DOMException("refused", "NotAllowedError");
      return {
        write: async (data: string) => {
          writes.push(data);
        },
        close: async () => undefined,
      };
    },
    ...(permission === null
      ? {}
      : {
          queryPermission: async () => permission.query,
          requestPermission: async () => permission.request,
        }),
  } as unknown as FileSystemFileHandle;
  return { handle, writes };
}

/** Open the workspace file held by `handle` through the File System Access picker. */
async function openHandle(handle: FileSystemFileHandle): Promise<void> {
  vi.stubGlobal(
    "showOpenFilePicker",
    vi.fn(async () => [handle]),
  );
  await choose("Open…");
  await vi.waitFor(() => expect(fileName()).toBe(handle.name));
}

const EMPTY = writeWorkspace(createStore(emptyWorkspace()).snapshot());

describe("Save into the opened file", () => {
  it("writes into the file's handle where the browser lets it, asking for no file", async () => {
    start();
    const saving = vi.fn();
    vi.stubGlobal("showSaveFilePicker", saving);
    for (const [name, permission] of [
      ["w.tle.json", { query: "granted", request: "denied" }],
      ["v.tle.json", { query: "prompt", request: "granted" }],
    ] as const) {
      const opened = fileHandle(name, EMPTY, permission);
      await openHandle(opened.handle);
      addBlock("000000000a");
      expect(fileName()).toBe(`• ${name}`);
      const text = written();
      key({ key: "s", ctrlKey: true });
      await vi.waitFor(() => expect(opened.writes).toEqual([text]));
      expect(fileName()).toBe(name);
    }
    expect(saving).not.toHaveBeenCalled();
  });

  it("picks a file, as Save as, where the browser refuses writing; Save as always picks", async () => {
    start();
    for (const [permission, refuse] of [
      [{ query: "prompt", request: "denied" }, false],
      [{ query: "granted", request: "granted" }, true],
    ] as const) {
      const opened = fileHandle("w.tle.json", EMPTY, permission, refuse);
      const picked = fileHandle("other.tle.json", "");
      const saving = vi.fn(async () => picked.handle);
      vi.stubGlobal("showSaveFilePicker", saving);
      await openHandle(opened.handle);
      addBlock("000000000a");
      const text = written();
      key({ key: "s", ctrlKey: true });
      await vi.waitFor(() => expect(picked.writes).toEqual([text]));
      expect([opened.writes, saving.mock.calls.length, fileName()]).toEqual([
        [],
        1,
        "other.tle.json",
      ]);
    }

    const opened = fileHandle("w.tle.json", EMPTY);
    const picked = fileHandle("copy.tle.json", "");
    vi.stubGlobal(
      "showSaveFilePicker",
      vi.fn(async () => picked.handle),
    );
    await openHandle(opened.handle);
    key({ key: "s", ctrlKey: true, shiftKey: true });
    await vi.waitFor(() => expect(picked.writes).toEqual([EMPTY]));
    expect([opened.writes, fileName()]).toEqual([[], "copy.tle.json"]);
  });

  it("writes a restored workspace into the handle its autosave kept", async () => {
    const store = createStore(emptyWorkspace());
    expect(
      store.dispatch({
        type: "add",
        into: {},
        block: { id: "000000000a", manifest: fixture("bare"), x: 0, y: 0 },
      }),
    ).toBeNull();
    const text = writeWorkspace(store.snapshot());
    const kept = fileHandle("score.tle.json", EMPTY);
    recovered.snapshot = { text, name: "score.tle.json", handle: kept.handle };
    start();
    await slotsRead();
    await vi.waitFor(() => expect(openDialog()?.answers).toEqual(["Restore", "Discard"]));
    answer("Restore");
    await vi.waitFor(() => expect(fileName()).toBe("• score.tle.json"));
    key({ key: "s", ctrlKey: true });
    await vi.waitFor(() => expect(kept.writes).toEqual([text]));
    expect(fileName()).toBe("score.tle.json");
  });
});

describe("Open… once the server answered", () => {
  const HEALTH = { name: "tilie-server", version: "0.1.0", timetoalign: "1.2.0" };

  /**
   * Mount the page over a server whose health answers `health` and whose
   * folder route answers an empty root, and await the answer; returns every
   * requested address, in order.
   */
  async function startAnswering(health: object): Promise<string[]> {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        asked.push(input);
        return Response.json(input === "api/health" ? health : { path: "", entries: [] });
      }),
    );
    app = mount(App, { target: document.body });
    flushSync();
    await vi.waitFor(() => expect(hook().health()).toEqual(health));
    flushSync();
    expect(document.querySelectorAll("header .offline").length).toBe(0);
    return asked;
  }

  /** The titles of the open dialogs' level-2 headings. */
  function openTitles(): string[] {
    return Array.from(document.querySelectorAll("dialog[open] h2"), (title) => title.textContent);
  }

  it("uses the browser's picker where the server offers no files", async () => {
    const asked = await startAnswering({ ...HEALTH, files: false });
    const input = await openBare();
    expect(input.accept).toBe(".tle.json,.json,.yaml,.yml,.parquet");
    await vi.waitFor(() => expect(blocks()).toBe(1));
    expect([openTitles(), asked]).toEqual([[], ["api/health"]]);
    expect(document.querySelectorAll("header .offline").length).toBe(0);
  });

  it("imports a manifest through the browser's input where the server offers no files", async () => {
    const asked = await startAnswering({ ...HEALTH, files: false });
    await choose("Import manifest…");
    await vi.waitFor(() => pickFile("bare.yaml", fixtureText("bare")));
    await vi.waitFor(() => expect(blocks()).toBe(1));
    expect([openTitles(), asked]).toEqual([[], ["api/health"]]);
  });

  it("saves as through the browser's picker where the server offers no files", async () => {
    const asked = await startAnswering({ ...HEALTH, files: false });
    const picked = fileHandle("copy.tle.json", "");
    const saving = vi.fn(async () => picked.handle);
    vi.stubGlobal("showSaveFilePicker", saving);
    addBlock("000000000a");
    const text = written();
    await choose("Save as…");
    await vi.waitFor(() => expect(picked.writes).toEqual([text]));
    expect([saving.mock.calls.length, fileName(), openTitles(), asked]).toEqual([
      1,
      "copy.tle.json",
      [],
      ["api/health"],
    ]);
  });

  it.each([
    ["true", { ...HEALTH, files: true }],
    ["not named", HEALTH],
  ])("uses the browser's picker where files is %s", async (_case, health) => {
    const asked = await startAnswering(health);
    const input = await openBare();
    expect(input.accept).toBe(".tle.json,.json,.yaml,.yml,.parquet");
    await vi.waitFor(() => expect(blocks()).toBe(1));
    expect([openTitles(), asked]).toEqual([[], ["api/health"]]);
    expect(document.querySelectorAll("header .offline").length).toBe(0);
  });
});

describe("MatchClaim tables through a server that offers no files", () => {
  const HEALTH = { name: "tilie-server", version: "0.1.0", timetoalign: "1.2.0", files: false };
  const PARQUET = "PAR1";
  const REFUSED = "could not be loaded: this server cannot read MatchClaim tables.";

  /**
   * Mount the page over a server whose health says it offers no files and
   * whose table route answers 501, and await the answer; every requested
   * address, in order, and the bodies of the table route's requests.
   */
  async function startWithoutFiles(): Promise<{ asked: string[]; bodies: Blob[] }> {
    const asked: string[] = [];
    const bodies: Blob[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        asked.push(input);
        if (input === "api/health") return Response.json(HEALTH);
        if (input === "api/match-claims" && init?.body instanceof Blob) bodies.push(init.body);
        return new Response("", { status: 501, statusText: "Not Implemented" });
      }),
    );
    app = mount(App, { target: document.body });
    flushSync();
    await vi.waitFor(() => expect(hook().health()).toEqual(HEALTH));
    flushSync();
    return { asked, bodies };
  }

  /** The last four bytes of `body`, as text. */
  async function endOf(body: Blob | undefined): Promise<string> {
    if (body === undefined) throw new Error("no request body");
    return body.slice(-4).text();
  }

  it("asks for the table Show matches needs, picked in the browser, and reads it through the server", async () => {
    const { asked, bodies } = await startWithoutFiles();
    hook().load(workspaceOf(tableManifest()));
    flushSync();
    document.querySelector<HTMLButtonElement>('button[aria-label="Show matches"]')?.click();
    flushSync();
    await vi.waitFor(() =>
      expect(document.querySelector("dialog[open] h2")?.textContent).toBe(
        "Load the MatchClaim table of The manifest",
      ),
    );
    const locate = [...document.querySelectorAll<HTMLButtonElement>("dialog[open] button")].find(
      (each) => each.textContent?.trim() === "Locate…",
    );
    if (locate === undefined) throw new Error("no Locate… button");
    locate.click();
    let input: HTMLInputElement | undefined;
    await vi.waitFor(() => {
      input = pickFile("mine.parquet", PARQUET);
    });
    expect(input?.accept).toBe(".parquet");
    await vi.waitFor(() => expect(shownMessages().length).toBe(2));
    expect(shownMessages()).toEqual([
      ["error", `mine.parquet ${REFUSED}`],
      ["info", "No MatchClaim table loaded."],
    ]);
    expect(asked).toEqual(["api/health", "api/match-claims"]);
    expect([bodies.length, await endOf(bodies[0])]).toEqual([1, PARQUET]);
  });

  it("reads a table picked with its workspace in Open… through the server", async () => {
    const { asked, bodies } = await startWithoutFiles();
    await choose("Open…");
    await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>("input[type=file]");
      if (input === null) throw new Error("no file input is waiting");
      Object.defineProperty(input, "files", {
        value: [
          new File([workspaceOf(tableManifest())], "w.tle.json"),
          new File([PARQUET], "match_claims.parquet"),
        ],
      });
      input.dispatchEvent(new Event("change"));
    });
    await vi.waitFor(() => expect(shownMessages().length).toBe(1));
    expect(shownMessages()).toEqual([["error", `match_claims.parquet ${REFUSED}`]]);
    expect(blocks()).toBe(1);
    expect(asked).toEqual(["api/health", "api/match-claims"]);
    expect([bodies.length, await endOf(bodies[0])]).toEqual([1, PARQUET]);
  });
});

describe("a folder the server was started on", () => {
  const MANIFEST = "story/step1.yaml";
  const TABLE = "story/step1.match_claims.parquet";
  const SAVED = "layerit.tle.json";
  const STEP_TEXT = TABLE_MANIFEST_TEXT.replace(
    "url: match_claims.parquet",
    "url: step1.match_claims.parquet",
  ).replace(/^timelines:/m, "name: LayerIt\ntimelines:");
  const canvas = {
    visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
    focus: () => undefined,
  };

  /**
   * A server whose root, the folder `LayerIt`, holds `story/step1.yaml` and
   * its table, listing folders first, recording every read and write;
   * `refuse` makes the next writes fail.
   */
  function hosting() {
    const held = new Map<string, Blob>([
      [MANIFEST, new Blob([STEP_TEXT])],
      [TABLE, new Blob(["PAR1"])],
    ]);
    const record = { held, reads: [] as string[], writes: [] as [string, string][], refuse: false };
    const server: SessionFiles = {
      async listFolder(path) {
        const inside = path === "" ? "" : `${path}/`;
        const below = [...held.keys()]
          .filter((key) => key.startsWith(inside))
          .map((key) => key.slice(inside.length));
        const folders = [
          ...new Set(
            below.filter((rest) => rest.includes("/")).map((rest) => rest.split("/")[0] ?? ""),
          ),
        ];
        const files = below.filter((rest) => !rest.includes("/"));
        return {
          path,
          entries: [
            ...folders.sort().map((name) => ({ name, kind: "folder" as const })),
            ...files.sort().map((name) => ({ name, kind: "file" as const })),
          ],
        };
      },
      async readFile(path) {
        record.reads.push(path);
        const found = held.get(path);
        if (found === undefined) throw new ServerError("status", 404, "no such file");
        return found;
      },
      async writeFile(path, content) {
        if (record.refuse) throw new ServerError("status", 404, "no such folder");
        const text = typeof content === "string" ? content : await content.text();
        record.writes.push([path, text]);
        held.set(path, new Blob([text]));
        return { path, size: text.length };
      },
    };
    return { server, record };
  }

  /** A session over `server`, its tables read by a stubbed table route, its questions and messages recorded. */
  function session(server: SessionFiles) {
    const said = { info: [] as string[], warning: [] as string[], error: [] as string[] };
    const questions: TableRequest[] = [];
    const opened = new WorkspaceSession({
      post: (level, text) => said[level].push(text),
      author: () => DEFAULT_USER.name,
      matchClaims: {
        matchClaims: async () => matchTable(),
        matchClaimProvenance: async () => [],
        believeMatchClaim: async () => new Blob([]),
        matchClaimEvents: async () => [],
      },
      askTables: async (request) => {
        questions.push(request);
        return null;
      },
      computes: () => true,
      files: () => server,
    });
    return { opened, said, questions };
  }

  /** Move the session's one block to `x` 64: a command, so the workspace holds unsaved changes. */
  function moved(opened: WorkspaceSession): void {
    const [block = ""] = Object.keys(opened.store.view.blocks);
    const values = { x: 64 };
    expect(opened.store.dispatch({ type: "set", changes: [{ target: { block }, values }] })).toBe(
      null,
    );
  }

  /** The SHA-256 digest of `text`'s UTF-8 bytes, as Node computes it. */
  function digest(text: string): string {
    return createHash("sha256").update(text, "utf8").digest("hex");
  }

  /** Import the manifest found in the server's folder and write the workspace to the server as `layerit.tle.json`. */
  async function savedLayerIt() {
    const { server, record } = hosting();
    const { opened } = session(server);
    const opening = await opened.openServerPath("", "LayerIt");
    if (opening.kind !== "folder") throw new Error("not a folder");
    const [candidate] = opening.choice.loose;
    if (candidate === undefined) throw new Error("no candidate");
    const [block = ""] = await opened.importer.importChosen(
      opening.choice,
      new Set([candidate]),
      canvas,
      fontMetrics,
    );
    record.held.set(SAVED, new Blob([opened.text()]));
    return { server, record, opened, block };
  }

  it("offers the manifest it finds, and imports it as a file of the folder", async () => {
    const { server } = hosting();
    const { opened } = session(server);
    const whole = await opened.openServerPath("", "LayerIt");
    const one = await opened.openServerPath(MANIFEST, "LayerIt");
    for (const opening of [whole, one]) {
      if (opening.kind !== "folder") throw new Error("not a folder");
      expect(opening.choice.packages).toEqual([]);
      expect(opening.choice.problems).toEqual([]);
      expect(
        opening.choice.loose.map(({ source, path, label, openAs }) => [
          source?.name,
          path,
          label,
          openAs,
        ]),
      ).toEqual([["LayerIt", MANIFEST, "LayerIt", null]]);
    }
    const { opened: imported, block } = await savedLayerIt();
    const read = readManifestFile(STEP_TEXT);
    if (isLoadError(read)) throw new Error("refused");
    expect(imported.store.view.settings.manifests[block]).toEqual({
      ...read.file,
      folder: "LayerIt",
      path: MANIFEST,
      sha256: digest(STEP_TEXT),
    });
  });

  it("opens a workspace of the folder and loads its tables from it", async () => {
    const { server, record } = await savedLayerIt();
    const { opened, said, questions } = session(server);
    expect(await opened.openServerPath(SAVED, "LayerIt")).toEqual({
      kind: "workspace",
      refusal: null,
    });
    expect([opened.path, opened.fileName, opened.folders.missingFolders()]).toEqual([
      SAVED,
      SAVED,
      [],
    ]);
    record.reads.length = 0;
    await opened.tableLoader.loadNamedTables();
    expect([record.reads, questions]).toEqual([[TABLE], []]);
    expect(said).toEqual({
      info: ["Loaded the MatchClaims of step1.match_claims.parquet."],
      warning: [],
      error: [],
    });
  });

  it("saves back in place, Save as in the browser", async () => {
    const { server, record } = await savedLayerIt();
    const { opened } = session(server);
    await opened.openServerPath(SAVED, "LayerIt");
    record.writes.length = 0;
    moved(opened);
    expect(opened.dirty).toBe(true);
    await opened.save(false);
    expect(record.writes).toEqual([[SAVED, opened.text()]]);
    expect(opened.dirty).toBe(false);

    const picked = vi.fn(async () => {
      throw new DOMException("cancelled", "AbortError");
    });
    vi.stubGlobal("showSaveFilePicker", picked);
    await opened.save(true);
    expect([picked.mock.calls.length, record.writes.length]).toEqual([1, 1]);
  });

  it("asks where to save after a rename, and writes in place once it is undone", async () => {
    const { server, record } = await savedLayerIt();
    const { opened } = session(server);
    await opened.openServerPath(SAVED, "LayerIt");
    record.writes.length = 0;
    const offered: string[] = [];
    vi.stubGlobal(
      "showSaveFilePicker",
      vi.fn(async ({ suggestedName }: { suggestedName: string }) => {
        offered.push(suggestedName);
        throw new DOMException("cancelled", "AbortError");
      }),
    );
    expect(opened.rename("LayerIt")).toBe(null);
    await opened.save(false);
    expect([offered, record.writes]).toEqual([["LayerIt.tle.json"], []]);
    opened.step(true);
    await opened.save(false);
    expect(record.writes.map(([path]) => path)).toEqual([SAVED]);
    expect(offered.length).toBe(1);
  });

  it("saves a restored workspace back to the path its snapshot kept", async () => {
    const { server, record, opened } = await savedLayerIt();
    const restored = session(server).opened;
    const workspace = readWorkspace(opened.text());
    if (isLoadError(workspace)) throw new Error("refused");
    expect(restored.replace(workspace, SAVED, null, false, SAVED)).toBe(null);
    record.writes.length = 0;
    await restored.save(false);
    expect(record.writes.map(([path]) => path)).toEqual([SAVED]);
  });

  it("changes nothing when the write fails", async () => {
    const { server, record } = await savedLayerIt();
    const { opened, said } = session(server);
    await opened.openServerPath(SAVED, "LayerIt");
    moved(opened);
    record.refuse = true;
    await opened.save(false);
    expect(said.error).toEqual(["The workspace could not be saved: no such folder"]);
    expect([opened.path, opened.dirty]).toEqual([SAVED, true]);
  });
});
