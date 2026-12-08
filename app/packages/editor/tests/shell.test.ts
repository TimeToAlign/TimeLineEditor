/// <reference types="node" />
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { drawingOf } from "@timetoalign/tilie-arranger";
import type { Address, CommandEntry, Store } from "@timetoalign/tilie-core";
import {
  createStore,
  createView,
  DEFAULT_USER,
  emptyWorkspace,
  isLoadError,
  loadManifest,
  manifestFileOf,
  manifestIds,
  readWorkspace,
  saveManifest,
  writeWorkspace,
} from "@timetoalign/tilie-core";
import { Rational } from "@timetoalign/tilie-core/numbers";
import { abscissaOf, lineAxes } from "@timetoalign/tilie-layout";
import { dumps, fontMetrics, loads, SCHEMA_VERSION } from "@timetoalign/timetoshare";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import App from "../src/App.svelte";
import type { Snapshot } from "../src/autosave.ts";
import { createAutosave, recoverWorkspace } from "../src/autosave.ts";
import type { Example } from "../src/examples.ts";
import { EXAMPLES } from "../src/examples.ts";
import { profilesText } from "../src/profiles/profiles.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { stubEditor } from "./dom.ts";
import {
  answer,
  fixture,
  fixtureText,
  flushAutosaves,
  hook,
  importedAs,
  interceptDownloads,
  openDialog,
  pickFile,
  slotsRead,
  workspaceOf,
} from "./support.ts";

const A = "0000000000";
const B = "0000000001";
const health = { name: "tilie-server", version: "0.1.0", timetoalign: "1.2.0" };
const EMPTY_TEXT = writeWorkspace(emptyWorkspace());

/** The text of the workspace example "Timestamps". */
function exampleText(): Promise<string> {
  const example = EXAMPLES.find((item) => item.label === "Timestamps");
  if (example === undefined) throw new Error("no example Timestamps");
  return example.text();
}

let app: ReturnType<typeof mount> | undefined;

vi.mock("../src/autosave.ts", async (importOriginal) =>
  (await import("./support.ts")).recordAutosaves(await importOriginal()),
);

/**
 * No server answering: the editor's files are the browser's (its pickers
 * and downloads), as without a server; tables still go to the server's
 * routes, which the tests stub where they need them.
 */
const OFFLINE = () => new Response(null, { status: 503, statusText: "Service Unavailable" });

function start(response: () => Response = OFFLINE): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response()),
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
  await flushAutosaves();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Add the fixture `name` as block `id` through the open store. */
function addBlock(store: Store, id: string, name = "bare", x = 0): void {
  const refusal = store.dispatch({
    type: "add",
    into: {},
    block: { id, manifest: fixture(name), x, y: 0 },
  });
  if (refusal !== null) throw new Error(refusal.message);
  flushSync();
}

function menuButton(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
  if (button === null) throw new Error("no File menu");
  return button;
}

function item(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (entry) => entry.querySelector("span")?.textContent === label,
  );
  if (found === undefined) throw new Error(`no menu item ${label}`);
  return found;
}

function choose(label: string, menu = menuButton()): void {
  menu.click();
  flushSync();
  item(label).click();
  flushSync();
}

/** The header's menu buttons' labels. */
function menuLabels(): (string | null)[] {
  return Array.from(
    document.querySelectorAll('button[aria-haspopup="menu"]'),
    (button) => button.textContent,
  );
}

function examplesButton(): HTMLButtonElement {
  const button = [
    ...document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]'),
  ].find((entry) => entry.textContent === "Examples");
  if (button === undefined) throw new Error("no Examples menu");
  return button;
}

function key(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  flushSync();
  return event;
}

function focusedLabel(): string | null | undefined {
  return document.activeElement?.querySelector("span")?.textContent;
}

/** The file's name as the page's title shows it, "• " first while unsaved. */
function fileName(): string {
  return document.title.replace(/ – TimeLineEditor$/u, "");
}

/** The header's title: the workspace's name, and its file's where that is not the name's. */
function title(): string {
  return document.querySelector(".workspace-title")?.textContent ?? "";
}

/** Rename the workspace in the header's title: a click, the text, Enter. */
function renameInTitle(name: string): void {
  document.querySelector<HTMLButtonElement>('[data-testid="file-name"]')?.click();
  flushSync();
  const field = document.querySelector<HTMLInputElement>('input[aria-label="Workspace name"]');
  if (field === null) throw new Error("no name field");
  field.value = name;
  field.dispatchEvent(new Event("input"));
  key(field, { key: "Enter" });
}

function messages(): string[] {
  return Array.from(
    document.querySelectorAll('[data-testid="message"]'),
    (message) => message.querySelector("p")?.textContent ?? "",
  );
}

describe("the File menu", () => {
  it("follows the menu button pattern", async () => {
    start();
    const button = menuButton();
    const menu = document.querySelector<HTMLElement>('[role="menu"]');
    expect([button.textContent, button.getAttribute("aria-expanded")]).toEqual(["File", "false"]);
    expect(menu?.hidden).toBe(true);
    expect(
      Array.from(menu?.querySelectorAll('[role="menuitem"]') ?? [], (entry) => [
        entry.querySelector("span")?.textContent,
        entry.querySelector("kbd")?.textContent ?? null,
      ]),
    ).toEqual([
      ["New workspace", null],
      ["Open…", "Ctrl+O"],
      ["Open folder…", null],
      ["Save", "Ctrl+S"],
      ["Save as…", "Ctrl+Shift+S"],
      ["Import manifest…", null],
      ["Export manifest…", null],
      ["Export package…", null],
      ["Your name…", null],
      ["Type profiles…", null],
    ]);
    expect(item("Export manifest…").getAttribute("aria-disabled")).toBe("true");

    key(button, { key: "ArrowDown" });
    await vi.waitFor(() => expect(focusedLabel()).toBe("New workspace"));
    expect([button.getAttribute("aria-expanded"), menu?.hidden]).toEqual(["true", false]);
    key(document.activeElement as Element, { key: "ArrowUp" });
    expect(focusedLabel()).toBe("Type profiles…");
    key(document.activeElement as Element, { key: "ArrowDown" });
    expect(focusedLabel()).toBe("New workspace");
    key(document.activeElement as Element, { key: "End" });
    expect(focusedLabel()).toBe("Type profiles…");
    key(document.activeElement as Element, { key: "Home" });
    expect(focusedLabel()).toBe("New workspace");
    key(document.activeElement as Element, { key: "Escape" });
    expect([button.getAttribute("aria-expanded"), menu?.hidden]).toEqual(["false", true]);
    expect(document.activeElement).toBe(button);

    key(button, { key: "ArrowUp" });
    await vi.waitFor(() => expect(focusedLabel()).toBe("Type profiles…"));
  });
});

describe("opening and saving", () => {
  it("leaves the open workspace when a file is refused", async () => {
    start();
    hook().load(workspaceOf("bare"));
    const open = hook().store();
    choose("Open…");
    await vi.waitFor(() => pickFile("bad.tle.json", "{"));
    await vi.waitFor(() => expect(messages().length).toBe(1));
    const [message] = messages();
    expect(message?.startsWith("bad.tle.json is not a workspace file")).toBe(true);
    expect(document.querySelector('[data-testid="message"]')?.getAttribute("data-level")).toBe(
      "error",
    );
    const problem = document.querySelector('[data-testid="message"] li')?.textContent ?? "";
    expect(problem.startsWith("invalid_json ")).toBe(true);
    expect(problem.endsWith(" at the top level")).toBe(true);
    expect(hook().store()).toBe(open);

    document.querySelector<HTMLButtonElement>('[data-testid="message"] button')?.click();
    flushSync();
    expect(messages()).toEqual([]);
  });

  it("marks unsaved changes and asks before discarding them", async () => {
    start();
    expect(fileName()).toBe("untitled.tle.json");
    expect(document.title).toBe("untitled.tle.json – TimeLineEditor");
    expect(title()).toBe("untitled");
    addBlock(hook().store(), A);
    expect(fileName()).toBe("• untitled.tle.json");
    expect(document.title).toBe("• untitled.tle.json – TimeLineEditor");
    expect(title()).toBe("• untitled");
    key(document.body, { key: "z", ctrlKey: true });
    expect(fileName()).toBe("untitled.tle.json");
    key(document.body, { key: "y", ctrlKey: true });
    expect(fileName()).toBe("• untitled.tle.json");

    const store = hook().store();
    choose("New workspace");
    await vi.waitFor(() =>
      expect(openDialog()).toEqual({
        question: "untitled.tle.json has unsaved changes. Save them?",
        answers: ["Save", "Discard", "Cancel"],
      }),
    );
    expect(document.activeElement?.textContent).toBe("Cancel");
    expect(
      Array.from(
        document.querySelectorAll<HTMLButtonElement>("dialog[open] button"),
        (button) => button.dataset.variant,
      ),
    ).toEqual(["plain", "danger", "plain"]);
    answer("Cancel");
    await vi.waitFor(() => expect(openDialog()).toBe(null));
    expect(hook().store()).toBe(store);

    choose("New workspace");
    await vi.waitFor(() => expect(openDialog()).not.toBe(null));
    answer("Discard");
    await vi.waitFor(() => expect(hook().store()).not.toBe(store));
    expect(hook().store().view).toEqual(createView());
    expect(fileName()).toBe("untitled.tle.json");

    const fresh = hook().store();
    choose("New workspace");
    await vi.waitFor(() => expect(hook().store()).not.toBe(fresh));
    expect(openDialog()).toBe(null);
  });

  it("saves unsaved changes first when Save is the answer, and keeps them when nothing is saved", async () => {
    start();
    const downloads = interceptDownloads();
    addBlock(hook().store(), A);
    const store = hook().store();
    const saved = writeWorkspace(store.snapshot());
    choose("New workspace");
    await vi.waitFor(() => expect(openDialog()).not.toBe(null));
    answer("Save");
    await vi.waitFor(() => expect(hook().store()).not.toBe(store));
    expect([downloads, hook().store().view, fileName()]).toEqual([
      [["untitled.tle.json", saved]],
      createView(),
      "untitled.tle.json",
    ]);

    addBlock(hook().store(), A);
    const kept = hook().store();
    vi.stubGlobal(
      "showSaveFilePicker",
      vi.fn(async () => {
        throw new DOMException("cancelled", "AbortError");
      }),
    );
    choose("New workspace");
    await vi.waitFor(() => expect(openDialog()).not.toBe(null));
    answer("Save");
    await vi.waitFor(() => expect(openDialog()).toBe(null));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([hook().store() === kept, fileName()]).toEqual([true, "• untitled.tle.json"]);
  });

  it("saves writeWorkspace of the store and clears the mark", async () => {
    start();
    const downloads = interceptDownloads();
    addBlock(hook().store(), A);
    const event = key(document.body, { key: "s", ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    const store = hook().store();
    await vi.waitFor(() =>
      expect(downloads).toEqual([
        [
          "untitled.tle.json",
          writeWorkspace({ view: store.view, journal: store.journal, sessions: store.sessions }),
        ],
      ]),
    );
    expect(fileName()).toBe("untitled.tle.json");
  });

  it("offers a new workspace's file under its name, and a renamed one's next Save is Save as", async () => {
    start();
    const downloads = interceptDownloads();
    const informed = () => messages().filter((text) => text.startsWith("Saved as a download"));
    renameInTitle("Eroica sketches");
    expect(title()).toBe("• Eroica sketches — untitled.tle.json");
    key(document.body, { key: "s", ctrlKey: true });
    await vi.waitFor(() =>
      expect(downloads.map(([name]) => name)).toEqual(["Eroica sketches.tle.json"]),
    );
    expect([fileName(), title()]).toEqual(["Eroica sketches.tle.json", "Eroica sketches"]);
    await vi.waitFor(() =>
      expect(informed()).toEqual([
        "Saved as a download: this browser cannot write files where they lie; TiLiE started on your own computer (tilie) saves in place.",
      ]),
    );
    renameInTitle("Variations");
    key(document.body, { key: "s", ctrlKey: true });
    await vi.waitFor(() =>
      expect(downloads.map(([name]) => name)).toEqual([
        "Eroica sketches.tle.json",
        "Variations.tle.json",
      ]),
    );
    expect(informed()).toEqual([
      "Saved as a download: this browser cannot write files where they lie; TiLiE started on your own computer (tilie) saves in place.",
    ]);
  });

  it("asks where to save after a rename, and saves in place once the rename is undone", async () => {
    start();
    const opened = { writes: [] as string[] };
    const handle = {
      kind: "file",
      name: "score.tle.json",
      getFile: async () => new File([EMPTY_TEXT], "score.tle.json"),
      createWritable: async () => ({
        write: async (data: string) => {
          opened.writes.push(data);
        },
        close: async () => undefined,
      }),
    } as unknown as FileSystemFileHandle;
    vi.stubGlobal(
      "showOpenFilePicker",
      vi.fn(async () => [handle]),
    );
    const saving = vi.fn(async (): Promise<FileSystemFileHandle> => {
      throw new DOMException("cancelled", "AbortError");
    });
    vi.stubGlobal("showSaveFilePicker", saving);
    choose("Open…");
    await vi.waitFor(() => expect(fileName()).toBe("score.tle.json"));
    renameInTitle("Variations");
    key(document.body, { key: "s", ctrlKey: true });
    await vi.waitFor(() => expect(saving).toHaveBeenCalledTimes(1));
    expect(saving.mock.calls[0]).toEqual([
      {
        types: [
          {
            description: "TimeLineEditor workspace",
            accept: { "application/json": [".tle.json"] },
          },
        ],
        suggestedName: "Variations.tle.json",
      },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(opened.writes).toEqual([]);
    key(document.body, { key: "z", ctrlKey: true });
    expect(title()).toBe("untitled — score.tle.json");
    addBlock(hook().store(), A);
    const text = writeWorkspace(hook().store().snapshot());
    key(document.body, { key: "s", ctrlKey: true });
    await vi.waitFor(() => expect(opened.writes).toEqual([text]));
    expect(saving).toHaveBeenCalledTimes(1);
  });
});

describe("a workspace's name on opening", () => {
  it("is untitled for a file stating none, whatever the file's name, and the stated one otherwise", async () => {
    start();
    const unnamed = EMPTY_TEXT.replace('  "name": "untitled",\n', "");
    expect(unnamed).not.toBe(EMPTY_TEXT);
    choose("Open…");
    await vi.waitFor(() => pickFile("Op. 35 sketches.tle.json", unnamed));
    await vi.waitFor(() => expect(fileName()).toBe("Op. 35 sketches.tle.json"));
    expect(hook().store().view.name).toBe("untitled");
    const renamed = createStore(emptyWorkspace());
    expect(
      renamed.dispatch({
        type: "set",
        changes: [{ target: {}, values: { name: "Eroica sketches" } }],
      }),
    ).toBeNull();
    const named = writeWorkspace(renamed.snapshot());
    choose("Open…");
    await vi.waitFor(() => pickFile("other.tle.json", named));
    await vi.waitFor(() => expect(fileName()).toBe("other.tle.json"));
    expect(hook().store().view.name).toBe("Eroica sketches");
  });
});

describe("saving twice at once", () => {
  it("ignores a save requested while one is under way", async () => {
    start();
    let finish: (() => void) | undefined;
    const written: string[] = [];
    const handle = {
      name: "w.tle.json",
      createWritable: async () => ({
        write: async (data: string) => {
          written.push(data);
        },
        close: () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      }),
    };
    const showSaveFilePicker = vi.fn(async () => handle);
    vi.stubGlobal("showSaveFilePicker", showSaveFilePicker);
    addBlock(hook().store(), A);
    key(document.body, { key: "s", ctrlKey: true });
    await vi.waitFor(() => expect(finish).toBeDefined());
    key(document.body, { key: "s", ctrlKey: true });
    key(document.body, { key: "S", ctrlKey: true, shiftKey: true });
    finish?.();
    await vi.waitFor(() => expect(fileName()).toBe("w.tle.json"));
    expect([showSaveFilePicker.mock.calls.length, written.length]).toEqual([1, 1]);
  });
});

describe("the message bar", () => {
  it("shows a copy in the Timestamp tab as information", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => {} },
    });
    onTestFinished(() => {
      Reflect.deleteProperty(navigator, "clipboard");
    });
    start();
    hook().load(workspaceOf("bundles/bundle_mixed"));
    hook().select([{ block: A, id: "timestamp_9" }]);
    flushSync();
    // The coordinate's own row: `score`'s maps lie above its line, so their rows come first.
    document
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Copy the value of coordinate of Score"]',
      )
      ?.click();
    await vi.waitFor(() => expect(messages()).toEqual(["Copied 0."]));
    expect(document.querySelector('[data-testid="message"]')?.getAttribute("data-level")).toBe(
      "info",
    );
  });

  it("shows a refusal of the canvas as information, the canvas showing none itself", () => {
    start();
    hook().load(workspaceOf("bundles/bundle_mixed"));
    expect(hook().open({ block: A, id: "group_1" })).toBeNull();
    hook().select([{ block: A, id: "group_1" }]);
    flushSync();
    const arranger = document.querySelector('[aria-label="Arranger"]');
    if (arranger === null) throw new Error("no arranger");
    key(arranger, { key: "Delete" });
    const cards = Array.from(document.querySelectorAll('[data-testid="message"]'), (card) => [
      card.getAttribute("data-level"),
      card.querySelector("p")?.textContent,
    ]);
    expect(cards).toEqual([["info", "Close its editor to delete the edited element."]]);
    expect(arranger.textContent).not.toContain("Close its editor");
  });
});

describe("a pin made on the canvas", () => {
  /** A primary mouse button's pointer event of `type` on the arranger at the client point `at`. */
  function pointer(type: string, at: { clientX: number; clientY: number }): void {
    const arranger = document.querySelector('[aria-label="Arranger"]');
    if (arranger === null) throw new Error("no arranger");
    arranger.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        button: 0,
        buttons: 0,
        bubbles: true,
        cancelable: true,
        ...at,
      }),
    );
  }

  /** The Timestamp tab's Coordinates as `[timeline, [row, value]…]`, top to bottom. */
  function coordinates(): unknown[] {
    const area = [...document.querySelectorAll("section")].find(
      (section) => section.querySelector("h3")?.textContent === "Coordinates",
    );
    return [...(area?.querySelectorAll("tbody") ?? [])].map((body) => [
      body.querySelector('th[scope="colgroup"]')?.textContent,
      [...body.querySelectorAll("tr[data-row]")].map((row) => [
        row.querySelector('th[scope="row"]')?.textContent,
        row.querySelector("input")?.value,
      ]),
    ]);
  }

  it("keeps the rows of the line it was read on in the Timestamp tab", async () => {
    start();
    hook().load(workspaceOf("bundles/bundle_arranged_conflict"));
    flushSync();
    hook().setViewport({ x: 0, y: 0, zoom: 1 });
    document
      .querySelector('[data-testid="coordinates"]')
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();
    // `score` 8 on its ancestor line in `theme_b`'s card, whose frame stands under `theme_a`'s in
    // one column: the second of its places, the first being its ancestor line in `theme_a`'s.
    const { view } = hook().store();
    const block = view.blocks[A];
    if (block === undefined) throw new Error("no block A");
    const drawing = drawingOf(block, view.graphical, fontMetrics);
    const line = lineAxes(drawing).get('["group_2","theme_b"]{"id":"score"}');
    if (line === undefined) throw new Error("no line of score in theme_b's card");
    const at = {
      clientX:
        block.x + (abscissaOf(line, Rational.fromParts(8n, 1n)) - drawing.origin.x) * block.scale,
      clientY: block.y + (line.y - drawing.origin.y) * block.scale,
    };
    pointer("pointerdown", at);
    pointer("pointerup", at);
    const read = [
      ["Theme B", [["coordinate", "0"]]],
      ["Score", [["coordinate", "8"]]],
    ];
    await vi.waitFor(() => expect(coordinates()).toEqual(read));
    // Named, the timestamp is read anew from the view: on the line the pin was read on, which
    // the canvas handed over with it. Read at its first place, the line in `theme_a`'s card, it
    // would list Theme A at 8.
    const name = document.querySelector<HTMLInputElement>(
      '[data-testid="timestamp-name"] input[type="text"]',
    );
    if (name === null) throw new Error("no name field");
    name.value = "Eight";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    key(name, { key: "Enter" });
    const named = hook()
      .store()
      .view.blocks[A]?.manifest.graphical?.timestamps?.find((item) => item.name === "Eight");
    expect([named?.timeline, coordinates()]).toEqual(["score", read]);
  });
});

describe("undo and redo keys", () => {
  it("leave a text input to the browser and drop selected addresses that are gone", () => {
    start();
    addBlock(hook().store(), A);
    const textarea = document.createElement("textarea");
    document.body.append(textarea);
    textarea.focus();
    const ignored = key(textarea, { key: "z", ctrlKey: true });
    expect([hook().store().journal.length, ignored.defaultPrevented]).toEqual([1, false]);

    hook().select([{ block: A }]);
    key(document.body, { key: "z", ctrlKey: true });
    expect([hook().store().journal.length, hook().selection()]).toEqual([0, []]);
    key(document.body, { key: "Z", ctrlKey: true, shiftKey: true });
    expect(hook().store().journal.length).toBe(1);
  });
});

describe("manifests", () => {
  it("imports a manifest as one block at the centre of the view, selected", async () => {
    start();
    choose("Import manifest…");
    await vi.waitFor(() => pickFile("nested.yaml", fixtureText("nested")));
    await vi.waitFor(() => expect(hook().store().journal.length).toBe(1));
    const command = (hook().store().journal[0] as CommandEntry | undefined)?.command as {
      type: string;
      into: Address;
      block: { id: string; x: number; y: number };
    };
    const { id } = command.block;
    expect(/^[0-9a-z]{10}$/.test(id)).toBe(true);
    expect([command.type, command.into, command.block.x, command.block.y]).toEqual([
      "add",
      {},
      0,
      0,
    ]);
    expect(hook().store().view.blocks[id]?.manifest).toEqual(fixture("nested"));
    expect(hook().selection()).toEqual([{ block: id }]);

    choose("Import manifest…");
    await vi.waitFor(() => pickFile("bad.json", '{"meta": {}}'));
    await vi.waitFor(() => expect(messages().length).toBe(1));
    expect(messages()[0]?.startsWith("bad.json is not a manifest")).toBe(true);
    expect(hook().store().journal.length).toBe(1);
  });

  it("gives a manifest without a graphical object its roots' default timestamps", async () => {
    start();
    const { graphical: _, ...plain } = loads(fixtureText("nested")) as {
      [key: string]: unknown;
    };
    const text = dumps(plain, { serialization: "json" });
    choose("Import manifest…");
    await vi.waitFor(() => pickFile("plain.json", text));
    await vi.waitFor(() => expect(hook().store().journal.length).toBe(1));
    const [id] = Object.keys(hook().store().view.blocks);
    const loaded = loadManifest(text);
    if (isLoadError(loaded) || id === undefined) throw new Error("not imported");
    const manifest = hook().store().view.blocks[id]?.manifest;
    if (manifest === undefined) throw new Error("no block");
    // The import mints the timestamps' IDs: refer to them through the imported manifest.
    expect(manifest).toEqual(importedAs(loaded, manifest));
    const stamps = manifest.graphical?.timestamps ?? [];
    expect(stamps.map((item) => [item.timeline, item.name])).toEqual([
      ["clt_1", "origin"],
      ["clt_1", "length"],
    ]);
    const ids = new Set(stamps.map((item) => item.id));
    // Two IDs, neither one the file's.
    expect([ids.size, [...ids].some((item) => manifestIds(loaded).has(item))]).toEqual([2, false]);
  });

  it("offers Import manifest… while an editor is open", () => {
    start();
    addBlock(hook().store(), A);
    expect(hook().open({ block: A })).toBeNull();
    flushSync();
    expect(item("Import manifest…").getAttribute("aria-disabled")).toBe(null);
  });

  it("leaves every open editor before it adds a manifest; a refused one leaves them open", async () => {
    const post = vi.fn();
    const session = new WorkspaceSession({ post, author: () => DEFAULT_USER.name });
    const { store } = session;
    const added = store.dispatch({
      type: "add",
      into: {},
      block: { id: A, manifest: fixture("bare"), x: 0, y: 0 },
    });
    expect([added, store.open({ block: A }), store.open({ block: A, id: "bare" })]).toEqual([
      null,
      null,
      null,
    ]);
    const canvas = {
      visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
      focus: vi.fn(),
    };
    const example = (text: string): Example => ({
      label: "Example",
      kind: "manifest",
      text: async () => text,
    });

    await session.importer.importExample(example('{"meta": {}}'), canvas, fontMetrics);
    expect([
      store.editing.length,
      store.journal.length,
      post.mock.calls.map(([level]) => level),
    ]).toEqual([2, 1, ["error"]]);

    await session.importer.importExample(example(fixtureText("flow_control")), canvas, fontMetrics);
    const last = (store.journal.at(-1) as CommandEntry | undefined)?.command as {
      type: string;
      block: { id: string };
    };
    expect([store.editing.length, last.type, [...session.selection.values()]]).toEqual([
      0,
      "add",
      [{ block: last.block.id }],
    ]);
    expect(store.view.blocks[last.block.id]?.manifest).toEqual(fixture("flow_control"));
    session.dispose();
  });

  it("adds the chosen example as one block at the centre of the view, selected", async () => {
    start();
    expect(menuLabels()).toEqual(["File", "Edit", "Examples"]);
    const menu = document.getElementById(examplesButton().getAttribute("aria-controls") ?? "");
    expect(
      Array.from(
        menu?.querySelectorAll('[role="menuitem"]') ?? [],
        (entry) => entry.querySelector("span")?.textContent,
      ),
    ).toEqual([
      "Score, performance and facsimile",
      "Sonata in two takes",
      "Styled edition",
      "Repeats and jumps",
      "Timestamps",
    ]);
    expect(Array.from(menu?.querySelectorAll('[role="menuitem"][aria-disabled]') ?? [])).toEqual(
      [],
    );

    choose("Styled edition", examplesButton());
    await vi.waitFor(() => expect(hook().store().journal.length).toBe(1));
    const command = (hook().store().journal[0] as CommandEntry | undefined)?.command as {
      type: string;
      into: Address;
      block: { id: string; x: number; y: number };
    };
    const { id } = command.block;
    expect([command.type, command.into, command.block.x, command.block.y]).toEqual([
      "add",
      {},
      0,
      0,
    ]);
    expect(hook().store().view.blocks[id]?.manifest).toEqual(fixture("groups/group_styled"));
    expect(hook().selection()).toEqual([{ block: id }]);
  });

  it("offers every example while an editor is open", () => {
    start();
    addBlock(hook().store(), A);
    expect(hook().open({ block: A })).toBeNull();
    flushSync();
    expect(EXAMPLES.map(({ label }) => item(label).getAttribute("aria-disabled"))).toEqual(
      EXAMPLES.map(() => null),
    );
  });

  it("opens Timestamps as the workspace, asking first on unsaved changes", async () => {
    start();
    const text = await exampleText();
    const workspace = readWorkspace(text);
    if (isLoadError(workspace)) throw new Error("the example is refused");
    addBlock(hook().store(), A);
    const store = hook().store();
    choose("Timestamps", examplesButton());
    await vi.waitFor(() =>
      expect(openDialog()).toEqual({
        question: "untitled.tle.json has unsaved changes. Save them?",
        answers: ["Save", "Discard", "Cancel"],
      }),
    );
    answer("Cancel");
    await vi.waitFor(() => expect(openDialog()).toBe(null));
    expect(hook().store()).toBe(store);

    choose("Timestamps", examplesButton());
    await vi.waitFor(() => expect(openDialog()).not.toBe(null));
    answer("Discard");
    await vi.waitFor(() => expect(hook().store()).not.toBe(store));
    expect([hook().text(), hook().store().view.name, fileName(), hook().store().journal]).toEqual([
      text,
      "Timestamps",
      "untitled.tle.json",
      workspace.journal,
    ]);

    const opened = hook().store();
    choose("Timestamps", examplesButton());
    await vi.waitFor(() => expect(hook().store()).not.toBe(opened));
    expect([openDialog(), hook().text()]).toEqual([null, text]);
  });

  it("exports the manifest of the block the selection lies in as a new manifest", async () => {
    start();
    const downloads = interceptDownloads();
    addBlock(hook().store(), A, "nested");
    addBlock(hook().store(), B, "bare", 800);
    hook().select([{ block: A, id: "clt_3" }, { block: B }]);
    flushSync();
    expect(item("Export manifest…").getAttribute("aria-disabled")).toBe("true");

    hook().select([{ block: A, id: "clt_3" }]);
    flushSync();
    expect(item("Export manifest…").getAttribute("aria-disabled")).toBe(null);
    choose("Export manifest…");
    const manifest = hook().store().view.blocks[A]?.manifest;
    if (manifest === undefined) throw new Error("block A is missing");
    // No file wrote the block: it is written minimal, with its styling, in canonical YAML.
    await vi.waitFor(() =>
      expect(downloads).toEqual([["bundle.tts.yaml", saveManifest(manifest)]]),
    );
    expect(downloads[0]?.[1]).toBe(
      saveManifest(manifest, { minimal: true, styling: true, serialization: "yaml" }),
    );
  });

  it("writes an imported manifest file back as it came", async () => {
    start();
    const downloads = interceptDownloads();
    const { graphical: _, ...plain } = loads(fixtureText("nested")) as {
      [key: string]: unknown;
    };
    const texts = [
      [
        "bundle.tts.yaml",
        fixtureText("bare"),
        { minimal: false, styling: true, serialization: "yaml" },
      ],
      [
        "bundle.tts.yaml",
        fixtureText("map.minimal"),
        { minimal: true, styling: true, serialization: "yaml" },
      ],
      [
        "bundle.tts.json",
        dumps(loads(fixtureText("with_region")), { serialization: "json" }),
        { minimal: false, styling: true, serialization: "json" },
      ],
      [
        "bundle.tts.json",
        dumps(plain, { serialization: "jcs" }),
        { minimal: false, styling: false, serialization: "jcs" },
      ],
    ] as const;
    for (const [index, [name, text, file]] of texts.entries()) {
      choose("Import manifest…");
      await vi.waitFor(() => pickFile(name, text));
      await vi.waitFor(() => expect(hook().store().journal.length).toBe(index + 1));
      const [selected] = hook().selection();
      if (selected?.block === undefined) throw new Error("the imported block is not selected");
      expect(manifestFileOf(hook().store().view.settings, selected.block)).toEqual({
        ...file,
        sha256: createHash("sha256").update(text, "utf8").digest("hex"),
      });
      flushSync();
      choose("Export manifest…");
      await vi.waitFor(() => expect(downloads).toHaveLength(index + 1));
      expect(downloads[index]).toEqual([name, text]);
    }
    const last = hook().store().view.blocks[hook().selection()[0]?.block ?? ""];
    expect(last?.manifest.graphical?.timestamps?.length).toBe(2);
  });
});

describe("autosave and recovery", () => {
  /** A written workspace whose one entry is at 2026-10-12T09:05:07Z. */
  function recoverable(): string {
    const store = createStore(emptyWorkspace(), {
      clock: () => new Date("2026-10-12T09:05:07.000Z"),
    });
    addBlock(store, A);
    return writeWorkspace({ view: store.view, journal: store.journal, sessions: store.sessions });
  }

  async function keep(text: string, name = "untitled.tle.json"): Promise<void> {
    const autosave = createAutosave({ key: "current", delayMs: 0 });
    autosave.schedule({ text, name });
    await autosave.flush();
  }

  /** Mount the editor and wait until it has claimed the slot and looked for a recoverable workspace. */
  async function startSettled(): Promise<void> {
    start();
    await slotsRead();
  }

  /** Unmount the editor, which writes its pending snapshot, and wait for the write. */
  async function leave(): Promise<void> {
    if (app !== undefined) unmount(app);
    app = undefined;
    await flushAutosaves();
  }

  /**
   * Wait until the slot holds `snapshot`, reading it again after each read;
   * a snapshot never written ends in the test's timeout.
   */
  async function slotHolds(snapshot: Snapshot): Promise<void> {
    let held = await recoverWorkspace("current");
    while (!isDeepStrictEqual(held, snapshot)) held = await recoverWorkspace("current");
  }

  function hide(): void {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  }

  function written(): string {
    return writeWorkspace({
      view: hook().store().view,
      journal: hook().store().journal,
      sessions: hook().store().sessions,
    });
  }

  const question = {
    question: "Restore the unsaved workspace from 2026-10-12 09:05?",
    answers: ["Restore", "Discard"],
  };

  it("restores the autosaved workspace as unsaved, under its file's name", async () => {
    vi.stubEnv("TZ", "UTC");
    const text = recoverable();
    await keep(text, "score.tle.json");
    start();
    await vi.waitFor(() => expect(openDialog()).toEqual(question));
    answer("Restore");
    const expected = readWorkspace(text);
    if (isLoadError(expected)) throw new Error("refused");
    await vi.waitFor(() => expect(hook().store().view).toEqual(expected.view));
    expect(hook().store().journal).toEqual(expected.journal);
    expect(fileName()).toBe("• score.tle.json");

    const downloads = interceptDownloads();
    key(document.body, { key: "s", ctrlKey: true });
    await vi.waitFor(() => expect(downloads).toEqual([["score.tle.json", text]]));
  });

  it("discards the autosaved workspace and clears the slot", async () => {
    vi.stubEnv("TZ", "UTC");
    await keep(recoverable());
    start();
    await vi.waitFor(() => expect(openDialog()).toEqual(question));
    expect(
      Array.from(
        document.querySelectorAll<HTMLButtonElement>("dialog[open] button"),
        (button) => button.dataset.variant,
      ),
    ).toEqual(["plain", "danger"]);
    answer("Discard");
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).toBe(null));
    expect(hook().store().view).toEqual(createView());
  });

  it("offers nothing for an empty workspace, and autosaves after a change", async () => {
    await keep(EMPTY_TEXT);
    start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(openDialog()).toBe(null);
    addBlock(hook().store(), A);
    const snapshot = { text: written(), name: "untitled.tle.json" };
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).toEqual(snapshot), {
      timeout: 3000,
    });
  });

  it("offers nothing for a workspace saved, then reopened", async () => {
    await startSettled();
    const downloads = interceptDownloads();
    addBlock(hook().store(), A);
    hide();
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).not.toBe(null));
    key(document.body, { key: "s", ctrlKey: true });
    await vi.waitFor(() => expect(downloads.length).toBe(1));
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).toBe(null));
    await leave();
    expect(await recoverWorkspace("current")).toBe(null);
    await startSettled();
    expect(openDialog()).toBe(null);
  });

  it("offers nothing for a workspace opened, untouched, then reopened", async () => {
    await startSettled();
    addBlock(hook().store(), A);
    hide();
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).not.toBe(null));
    hook().load(workspaceOf("bare"));
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).toBe(null));
    await leave();
    expect(await recoverWorkspace("current")).toBe(null);
    await startSettled();
    expect(openDialog()).toBe(null);
  });

  it("empties the slot when undo returns to the saved view", async () => {
    await startSettled();
    addBlock(hook().store(), A);
    hide();
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).not.toBe(null));
    key(document.body, { key: "z", ctrlKey: true });
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).toBe(null));
  });

  it("empties the slot when undo returns to a saved view the store replays", {
    timeout: 30_000,
  }, async () => {
    await startSettled();
    hook().load(workspaceOf("bare"));
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).toBe(null));
    const store = hook().store();
    for (let n = 1; n <= 70; n += 1) {
      const refusal = store.dispatch({
        type: "set",
        changes: [{ target: { block: A }, values: { x: 8 * n, y: 0 } }],
      });
      expect(refusal).toBeNull();
      flushSync();
    }
    hide();
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).not.toBe(null));
    for (let n = 0; n < 70; n += 1) {
      store.undo();
      flushSync();
    }
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).toBe(null));
  });

  it("leaves autosave to the tab holding the slot's lock", async () => {
    const requests: string[] = [];
    vi.stubGlobal("navigator", {
      ...navigator,
      userAgent: navigator.userAgent,
      locks: {
        request: async (
          name: string,
          _options: object,
          callback: (lock: { name: string } | null) => unknown,
        ) => {
          requests.push(name);
          return callback(null);
        },
      },
    });
    await startSettled();
    expect(requests).toEqual(["tilie-autosave/current"]);
    expect(messages()).toEqual([
      "Autosave of this workspace is active elsewhere, so changes here are not autosaved.",
    ]);
    addBlock(hook().store(), A);
    hide();
    await leave();
    expect(await recoverWorkspace("current")).toBe(null);
  });

  it("autosaves in the tab that holds the slot's lock", async () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      userAgent: navigator.userAgent,
      locks: {
        request: async (
          name: string,
          _options: object,
          callback: (lock: { name: string } | null) => unknown,
        ) => callback({ name }),
      },
    });
    await startSettled();
    addBlock(hook().store(), A);
    hide();
    await vi.waitFor(async () =>
      expect(await recoverWorkspace("current")).toEqual({
        text: written(),
        name: "untitled.tle.json",
      }),
    );
    expect(messages()).toEqual([]);
  });

  it("writes nothing once unmounted during its recovery read", async () => {
    await keep(EMPTY_TEXT);
    const factory = indexedDB;
    const open = factory.open.bind(factory);
    // The editor's first request is its recovery read: leave while it runs.
    vi.spyOn(factory, "open").mockImplementationOnce((name, version) => {
      const request = open(name, version);
      if (app !== undefined) unmount(app);
      app = undefined;
      return request;
    });
    start();
    addBlock(hook().store(), A);
    await new Promise((resolve) => setTimeout(resolve, 1300));
    expect(app).toBe(undefined);
    expect(await recoverWorkspace("current")).toEqual({
      text: EMPTY_TEXT,
      name: "untitled.tle.json",
    });
  });

  it("gives back a lock granted after it was unmounted, and writes nothing", async () => {
    let grant: ((lock: { name: string }) => unknown) | undefined;
    vi.stubGlobal("navigator", {
      ...navigator,
      userAgent: navigator.userAgent,
      locks: {
        request: (
          _name: string,
          _options: object,
          callback: (lock: { name: string } | null) => unknown,
        ) => {
          grant = callback;
          return new Promise(() => {});
        },
      },
    });
    start();
    addBlock(hook().store(), A);
    await leave();
    if (grant === undefined) throw new Error("the lock was not requested");
    let released = false;
    void Promise.resolve(grant({ name: "tilie-autosave/current" })).then(() => {
      released = true;
    });
    await vi.waitFor(() => expect(released).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 1300));
    expect(await recoverWorkspace("current")).toBe(null);
  });

  it("writes the pending snapshot at once when the page is hidden and when the editor goes", async () => {
    await startSettled();
    // The autosave's delay never passes: only a write made at once fills the slot.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    addBlock(hook().store(), A);
    const first = { text: written(), name: "untitled.tle.json" };
    hide();
    await slotHolds(first);

    addBlock(hook().store(), B, "bare", 800);
    const second = { text: written(), name: "untitled.tle.json" };
    if (app !== undefined) unmount(app);
    app = undefined;
    await slotHolds(second);
  });

  it("shows an autosave failure once and keeps editing", async () => {
    vi.stubGlobal("indexedDB", undefined);
    start();
    await vi.waitFor(() => expect(messages().length).toBe(1));
    addBlock(hook().store(), A);
    addBlock(hook().store(), B, "bare", 800);
    await new Promise((resolve) => setTimeout(resolve, 1300));
    expect(messages().length).toBe(1);
    expect(messages()[0]?.startsWith("Autosave is not working")).toBe(true);
    expect(hook().store().journal.length).toBe(2);
  });
});

describe("type profiles", () => {
  const LECTURE = {
    id: "lecture_recording",
    label: "lecture recording",
    is_a: { fallback: [{ pattern: { type: ["schema:AudioObject"] } }] },
    verbs: ["performed_by", "recorded_at_on"],
    lookup: ["wikidata"],
  };

  afterEach(() => {
    localStorage.removeItem("tilie.profiles");
  });

  /** The dialog once its module is loaded (it is loaded when first opened). */
  function profilesDialog(): Promise<HTMLDialogElement> {
    return vi.waitFor(() => {
      const dialog = [...document.querySelectorAll("dialog")].find(
        (candidate) => candidate.querySelector("h2")?.textContent === "Type profiles",
      );
      if (dialog === undefined) throw new Error("no Type profiles dialog");
      return dialog;
    });
  }

  it("reads the profiles stored under tilie.profiles and stores the saved ones there", async () => {
    localStorage.setItem("tilie.profiles", profilesText({ profiles: [LECTURE], services: [] }));
    start();
    choose("Type profiles…");
    const dialog = await profilesDialog();
    expect(dialog.open).toBe(true);
    expect(
      Array.from(dialog.querySelectorAll("[data-profile]"), (entry) => entry.textContent),
    ).toEqual(["lecture recording lecture_recording"]);
    dialog.querySelector<HTMLButtonElement>('[aria-label="Delete lecture recording"]')?.click();
    flushSync();
    const save = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(
      (candidate) => candidate.textContent?.trim() === "Save",
    );
    save?.click();
    flushSync();
    expect(dialog.open).toBe(false);
    expect(localStorage.getItem("tilie.profiles")).toBe(
      profilesText({ profiles: [], services: [] }),
    );
  });
});

describe("the About pane", () => {
  const appVersion = (
    JSON.parse(
      readFileSync(path.join(import.meta.dirname, "..", "..", "..", "package.json"), "utf8"),
    ) as { version: string }
  ).version;
  const timetoshareVersion = (
    JSON.parse(
      readFileSync(
        path.join(
          import.meta.dirname,
          "..",
          "node_modules",
          "@timetoalign",
          "timetoshare",
          "package.json",
        ),
        "utf8",
      ),
    ) as { version: string }
  ).version;

  function shown(id: string): string {
    return document.querySelector(`[data-testid="${id}"]`)?.textContent?.trim() ?? "";
  }

  /** The About dialog once its module is loaded (it is loaded when first opened). */
  function openAbout(): Promise<HTMLDialogElement> {
    const button = [...document.querySelectorAll<HTMLButtonElement>("header button")].find(
      (entry) => entry.textContent === "About",
    );
    button?.click();
    flushSync();
    return vi.waitFor(() => {
      const dialog = document.querySelector<HTMLDialogElement>("dialog.about");
      if (dialog === null) throw new Error("no About dialog");
      return dialog;
    });
  }

  it("shows the versions, the server and the packages", async () => {
    start(() => Response.json(health));
    await vi.waitFor(() => expect(hook().health()).toEqual(health));
    flushSync();
    const dialog = await openAbout();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector("h2")?.textContent).toBe("About TimeLineEditor");
    expect(shown("about-editor")).toBe(`TimeLineEditor ${appVersion}`);
    expect(shown("about-server")).toBe("tilie-server 0.1.0 (timetoalign 1.2.0)");
    expect(shown("about-schema").replace(/\s+/g, " ")).toBe(
      `TimeToShare ${timetoshareVersion}, schema version ${SCHEMA_VERSION}`,
    );
    expect(
      Array.from(
        document.querySelectorAll('[data-testid="about-packages"] li'),
        (entry) => entry.textContent,
      ),
    ).toEqual([
      "@timetoalign/tilie-core",
      "@timetoalign/tilie-layout",
      "@timetoalign/tilie-writers",
      "@timetoalign/tilie-arranger",
      "@timetoalign/tilie-client",
    ]);
    const notices = dialog.querySelector("a");
    expect([
      notices?.getAttribute("href"),
      notices?.getAttribute("target"),
      notices?.textContent,
    ]).toEqual(["THIRD_PARTY_NOTICES.txt", "_blank", "THIRD_PARTY_NOTICES.txt"]);
    [...dialog.querySelectorAll("button")].find((entry) => entry.textContent === "Close")?.click();
    flushSync();
    expect(dialog.open).toBe(false);
  });

  it("shows a server without timetoalign as such", async () => {
    start(() => Response.json({ ...health, timetoalign: null }));
    await vi.waitFor(() => expect(hook().health()).toEqual({ ...health, timetoalign: null }));
    flushSync();
    await openAbout();
    expect(shown("about-server")).toBe("tilie-server 0.1.0 (timetoalign not installed)");
  });

  it("shows the server offline with the reason", async () => {
    start(() => new Response(null, { status: 502, statusText: "Bad Gateway" }));
    await vi.waitFor(() => expect(document.querySelectorAll("header .offline").length).toBe(1));
    await openAbout();
    expect(shown("about-server")).toBe(
      "offline: The server did not answer the health check (502 Bad Gateway).",
    );
  });
});
