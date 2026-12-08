/** Folders, drops and the import dialog on the page; derived in `README.md` ("Folders on the page"). */

import { DEFAULT_USER } from "@timetoalign/tilie-core";
import { fontMetrics } from "@timetoalign/timetoshare";
import { strToU8, zipSync } from "fflate";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App.svelte";
import { createAutosave, recoverWorkspace } from "../src/autosave.ts";
import type { SessionFiles } from "../src/workspaceSession.svelte.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { stubEditor } from "./dom.ts";
import { heldFolder, TABLE_MANIFEST_TEXT } from "./matches.ts";
import {
  answer,
  fixture,
  fixtureText,
  flushAutosaves,
  hook,
  openDialog,
  pickFile,
} from "./support.ts";

const HEALTH = { name: "tilie-server", version: "0.1.0", timetoalign: "1.2.0" };
const STEP = "story/step1.tts.yaml";
const STEP_TEXT = TABLE_MANIFEST_TEXT.replace(/^timelines:/m, "name: LayerIt\ntimelines:");
const PACKAGE = `manifests:
  -
    media_type: application/yaml
    url: one.tts.yaml
  -
    media_type: application/yaml
    url: two.tts.yaml
name: Pack
tables: []
timetoshare: "0.2.0"
`;
const SAVED = "layerit.tle.json";

/** How long a wait for the page may take: a scan and an import read and digest every file. */
const SETTLED = { timeout: 10_000 };

/** The files of the server's root `LayerIt`, by path. */
function rootFiles(): Map<string, Blob> {
  return new Map([
    ["pkg/package.yaml", new Blob([PACKAGE])],
    ["pkg/one.tts.yaml", new Blob([fixtureText("bare")])],
    ["pkg/two.tts.yaml", new Blob([fixtureText("with_region")])],
    [STEP, new Blob([STEP_TEXT])],
  ]);
}

/** The listing of the folder `path` of `held`: folders first, then files, each by code point. */
function listing(held: ReadonlyMap<string, Blob>, path: string) {
  const inside = path === "" ? "" : `${path}/`;
  const below = [...held.keys()]
    .filter((key) => key.startsWith(inside))
    .map((key) => key.slice(inside.length));
  const folders = [
    ...new Set(below.filter((rest) => rest.includes("/")).map((rest) => rest.split("/")[0] ?? "")),
  ].sort();
  const files = below.filter((rest) => !rest.includes("/")).sort();
  return {
    path,
    entries: [
      ...folders.map((name) => ({ name, kind: "folder" as const })),
      ...files.map((name) => ({ name, kind: "file" as const })),
    ],
  };
}

/** The server's file routes over `held`, as the session takes them. */
function filesOf(held: Map<string, Blob>): SessionFiles {
  return {
    listFolder: async (path) => listing(held, path),
    readFile: async (path) => {
      const found = held.get(path);
      if (found === undefined) throw new Error(`no ${path}`);
      return found;
    },
    writeFile: async (path, content) => {
      held.set(path, new Blob([content]));
      return { path, size: 0 };
    },
  };
}

/** Answer the health check, the folder route and the file route over `held`; every other request 404. */
function serve(held: ReadonlyMap<string, Blob>): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(input, "http://127.0.0.1/");
      const path = url.searchParams.get("path") ?? "";
      if (url.pathname === "/api/health") return Response.json(HEALTH);
      if (url.pathname === "/api/folders") return Response.json(listing(held, path));
      const found = url.pathname === "/api/files" ? held.get(path) : undefined;
      return found === undefined
        ? Response.json({ detail: "no such file" }, { status: 404 })
        : new Response(await found.text());
    }),
  );
}

let app: ReturnType<typeof mount> | undefined;

/** Mount the page at `address`, its server serving `held`. */
function start(address = "/", held: ReadonlyMap<string, Blob> = new Map()): void {
  window.history.replaceState({}, "", address);
  serve(held);
  app = mount(App, { target: document.body });
  flushSync();
}

beforeEach(() => {
  sessionStorage.clear();
  stubEditor();
});

afterEach(async () => {
  if (app !== undefined) unmount(app);
  app = undefined;
  await flushAutosaves();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The open import dialog; throws while none is open. */
function importDialog(): HTMLDialogElement {
  const found = [...document.querySelectorAll("dialog")].find(
    (dialog) => dialog.open && dialog.querySelector("h2")?.textContent === "Import manifests",
  );
  if (found === undefined) throw new Error("the import dialog is not open");
  return found;
}

/** The import dialog's groups: legend and rows. */
function groups(): [string | undefined, (string | undefined)[]][] {
  return [...importDialog().querySelectorAll("fieldset")].map((fieldset) => [
    fieldset.querySelector("legend")?.textContent?.trim(),
    [...fieldset.querySelectorAll("li")].map((item) => item.textContent?.trim()),
  ]);
}

/** The import dialog's row checkbox of `label`. */
function row(label: string): HTMLInputElement {
  const found = [...importDialog().querySelectorAll("li label")]
    .find((each) => each.querySelector(".label")?.textContent === label)
    ?.querySelector<HTMLInputElement>("input");
  if (found === null || found === undefined) throw new Error(`no row ${label}`);
  return found;
}

function press(label: string): void {
  const found = [...importDialog().querySelectorAll("button")].find(
    (button) => button.textContent === label,
  );
  if (found === undefined) throw new Error(`no button ${label}`);
  found.click();
  flushSync();
}

/** The open store's blocks as [hidden, folder, path], in their order. */
function blocks(): [boolean, string | undefined, string | undefined][] {
  const { view } = hook().store();
  return Object.values(view.blocks)
    .sort((left, right) => (left.index < right.index ? -1 : 1))
    .map((block) => {
      const file = view.settings.manifests[block.id];
      return [block.hidden === true, file?.folder, file?.path];
    });
}

function choose(label: string): void {
  document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')?.click();
  flushSync();
  const found = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (entry) => entry.querySelector("span")?.textContent === label,
  );
  if (found === undefined) throw new Error(`no menu item ${label}`);
  found.click();
  flushSync();
}

/** Answer the pending folder input with `files`, each at its relative path. */
function pickFolder(files: Readonly<Record<string, string>>): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>("input[type=file]");
  if (input === null) throw new Error("no file input is waiting");
  const chosen = Object.entries(files).map(([at, text]) => {
    const file = new File([text], at.split("/").at(-1) ?? at);
    Object.defineProperty(file, "webkitRelativePath", { value: at });
    return file;
  });
  Object.defineProperty(input, "files", { value: chosen });
  input.dispatchEvent(new Event("change"));
  return input;
}

/** The messages shown, as [level, text]. */
function shownMessages(): [string | null, string | undefined][] {
  return Array.from(document.querySelectorAll('[data-testid="message"]'), (card) => [
    card.getAttribute("data-level"),
    card.querySelector("p")?.textContent,
  ]);
}

describe("tilie PATH", () => {
  it("offers the server's folder in the import dialog, a package's unchecked manifests hidden", async () => {
    start("/#token=t&folder=LayerIt", rootFiles());
    await vi.waitFor(() => importDialog(), SETTLED);
    expect(location.hash).toBe("");
    expect(groups()).toEqual([
      ["Pack", ["one.tts.yaml", "two.tts.yaml"]],
      ["LayerIt", ["LayerIt"]],
    ]);
    row("two.tts.yaml").click();
    flushSync();
    press("Import");
    await vi.waitFor(() => expect(blocks().length).toBe(3), SETTLED);
    expect(blocks()).toEqual([
      [false, "LayerIt", "pkg/one.tts.yaml"],
      [true, "LayerIt", "pkg/two.tts.yaml"],
      [false, "LayerIt", STEP],
    ]);
  });

  it("imports a manifest at once, and offers a package alone", async () => {
    start(`/#token=t&folder=LayerIt&open=${STEP}`, rootFiles());
    await vi.waitFor(() => expect(blocks()).toEqual([[false, "LayerIt", STEP]]), SETTLED);
    expect(openDialog()).toBe(null);
    if (app !== undefined) unmount(app);
    app = undefined;
    document.body.innerHTML = "";
    // The unmounted page autosaved its unsaved import: the next page asks to
    // restore it before it opens anything.
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).not.toBe(null), SETTLED);
    start("/#token=t&folder=LayerIt&open=pkg/package.yaml", rootFiles());
    await vi.waitFor(
      () => expect(openDialog()?.question.startsWith("Restore the unsaved workspace")).toBe(true),
      SETTLED,
    );
    answer("Discard");
    await vi.waitFor(() => importDialog(), SETTLED);
    expect(groups()).toEqual([["Pack", ["one.tts.yaml", "two.tts.yaml"]]]);
  });

  it("opens a workspace of the folder as saved, asking nothing", async () => {
    const held = rootFiles();
    const session = new WorkspaceSession({
      post: () => undefined,
      author: () => DEFAULT_USER.name,
      files: () => filesOf(held),
    });
    const opening = await session.openServerPath(STEP, "LayerIt");
    if (opening.kind !== "folder") throw new Error("not a folder");
    const canvas = {
      visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
      focus: () => undefined,
    };
    await session.importer.importChosen(
      opening.choice,
      new Set(opening.choice.loose),
      canvas,
      fontMetrics,
    );
    held.set(SAVED, new Blob([session.text()]));
    start(`/#token=t&folder=LayerIt&open=${SAVED}`, held);
    await vi.waitFor(() => expect(blocks()).toEqual([[false, "LayerIt", STEP]]), SETTLED);
    expect(document.title).toBe(`${SAVED} – TimeLineEditor`);
    expect(openDialog()).toBe(null);
  });
});

describe("tilie PATH after a restore", () => {
  /** Keep a workspace of the one block `bare` in the slot `current`, unsaved. */
  async function keepRecoverable(): Promise<void> {
    const source = new WorkspaceSession({ post: () => undefined, author: () => DEFAULT_USER.name });
    const refusal = source.store.dispatch({
      type: "add",
      into: {},
      block: { id: "0000000000", manifest: fixture("bare"), x: 0, y: 0 },
    });
    if (refusal !== null) throw new Error(refusal.message);
    const autosave = createAutosave({ key: "current", delayMs: 0 });
    autosave.schedule({ text: source.text(), name: "untitled.tle.json" });
    await autosave.flush();
    source.dispose();
  }

  /** The open dialog's question, once one is open. */
  async function asked(): Promise<{ question: string; answers: string[] }> {
    return vi.waitFor(() => {
      const shown = openDialog();
      if (shown === null) throw new Error("no question is open");
      return shown;
    }, SETTLED);
  }

  it("asks the restore question first, then adds the manifest as Open… adds one", async () => {
    await keepRecoverable();
    start(`/#token=t&folder=LayerIt&open=${STEP}`, rootFiles());
    expect((await asked()).question.startsWith("Restore the unsaved workspace")).toBe(true);
    // The health check answered meanwhile: the opening waits for the question.
    await vi.waitFor(() => expect(hook().health()).not.toBe(null), SETTLED);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(blocks()).toEqual([]);
    answer("Restore");
    await vi.waitFor(() => expect(blocks()).toEqual([[false, undefined, undefined]]), SETTLED);
    expect(await asked()).toEqual({
      question: "Add step1.tts.yaml to the open workspace, or open it in a new, empty workspace?",
      answers: ["Add", "New workspace", "Cancel"],
    });
    answer("Add");
    await vi.waitFor(
      () =>
        expect(blocks()).toEqual([
          [false, undefined, undefined],
          [false, "LayerIt", STEP],
        ]),
      SETTLED,
    );
  });

  it("asks about the restored workspace's changes before a workspace replaces it", async () => {
    await keepRecoverable();
    const held = rootFiles();
    held.set(
      SAVED,
      new Blob([
        new WorkspaceSession({ post: () => undefined, author: () => DEFAULT_USER.name }).text(),
      ]),
    );
    start(`/#token=t&folder=LayerIt&open=${SAVED}`, held);
    expect((await asked()).question.startsWith("Restore the unsaved workspace")).toBe(true);
    answer("Restore");
    expect(await asked()).toEqual({
      question: "untitled.tle.json has unsaved changes. Save them?",
      answers: ["Save", "Discard", "Cancel"],
    });
    answer("Cancel");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(blocks()).toEqual([[false, undefined, undefined]]);
  });

  it("opens nothing when unmounted while the restore question is open", async () => {
    await keepRecoverable();
    start("/#token=t&folder=LayerIt", rootFiles());
    expect((await asked()).question.startsWith("Restore the unsaved workspace")).toBe(true);
    await vi.waitFor(() => expect(hook().health()).not.toBe(null), SETTLED);
    const requests = vi.mocked(fetch);
    const before = requests.mock.calls.length;
    if (app !== undefined) unmount(app);
    app = undefined;
    await new Promise((resolve) => setTimeout(resolve, 50));
    const paths = requests.mock.calls
      .slice(before)
      .map(([input]) => new URL(String(input), "http://127.0.0.1/").pathname)
      .filter((path) => path === "/api/folders" || path === "/api/files");
    expect(paths).toEqual([]);
  });

  it("opens the manifest into the empty workspace when the restore is discarded", async () => {
    await keepRecoverable();
    start(`/#token=t&folder=LayerIt&open=${STEP}`, rootFiles());
    expect((await asked()).question.startsWith("Restore the unsaved workspace")).toBe(true);
    answer("Discard");
    await vi.waitFor(() => expect(blocks()).toEqual([[false, "LayerIt", STEP]]), SETTLED);
    expect(openDialog()).toBe(null);
  });
});

describe("Open folder…", () => {
  it("follows Open… in the File menu and offers the chosen folder's manifests", async () => {
    start();
    document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')?.click();
    flushSync();
    const labels = Array.from(
      document.querySelectorAll('[role="menuitem"] span:first-child'),
      (span) => span.textContent,
    );
    expect(labels.slice(0, 3)).toEqual(["New workspace", "Open…", "Open folder…"]);
    document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')?.click();
    flushSync();

    const folder = { "LayerIt/story/step1.yaml": STEP_TEXT, "LayerIt/notes.txt": "notes" };
    choose("Open folder…");
    await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>("input[type=file]");
      expect(input?.webkitdirectory).toBe(true);
    }, SETTLED);
    pickFolder(folder);
    await vi.waitFor(() => importDialog(), SETTLED);
    expect(groups()).toEqual([["LayerIt", ["LayerIt"]]]);
    press("Import");
    await vi.waitFor(
      () => expect(blocks()).toEqual([[false, "LayerIt", "story/step1.yaml"]]),
      SETTLED,
    );

    const journal = hook().store().journal.length;
    choose("Open folder…");
    await vi.waitFor(
      () => expect(document.querySelector("input[type=file]")).not.toBe(null),
      SETTLED,
    );
    pickFolder(folder);
    await vi.waitFor(() => importDialog(), SETTLED);
    expect(groups()).toEqual([["LayerIt", ["LayerIt already open"]]]);
    expect([row("LayerIt").checked, row("LayerIt").disabled]).toEqual([true, true]);
    const importButton = [...importDialog().querySelectorAll("button")].find(
      (button) => button.textContent === "Import",
    );
    expect(importButton?.disabled).toBe(true);
    press("Cancel");
    expect(hook().store().journal.length).toBe(journal);
  });

  it("refuses a manifest picked again in Open…, by its bytes", async () => {
    start();
    choose("Open…");
    await vi.waitFor(() => pickFile("bare.yaml", fixtureText("bare")), SETTLED);
    await vi.waitFor(() => expect(blocks().length).toBe(1), SETTLED);
    choose("Open…");
    await vi.waitFor(() => pickFile("bare.yaml", fixtureText("bare")), SETTLED);
    await vi.waitFor(
      () => expect(openDialog()?.answers).toEqual(["Add", "New workspace", "Cancel"]),
      SETTLED,
    );
    answer("Add");
    await vi.waitFor(
      () =>
        expect(shownMessages()).toEqual([
          ["warning", 'bare.yaml is already open as "Anonymous bundle", which is now selected.'],
        ]),
      SETTLED,
    );
    expect(blocks().length).toBe(1);
  });
});

/** A drag event `type` carrying `types`, the files `files` dropped as items without entries. */
function dragEvent(type: string, types: readonly string[], files: readonly File[] = []): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const items = files.map((file) => ({
    kind: "file",
    webkitGetAsEntry: () => null,
    getAsFile: () => file,
  }));
  Object.defineProperty(event, "dataTransfer", {
    value: { types, items, dropEffect: "none" },
  });
  return event;
}

function editorRoot(): HTMLElement {
  const root = document.querySelector<HTMLElement>(".editor");
  if (root === null) throw new Error("no editor");
  return root;
}

function dropTarget(): string | null | undefined {
  return document.querySelector('[data-testid="drop-target"]')?.textContent?.trim();
}

describe("dropping", () => {
  it("shows the drop target while files are dragged, and imports what is dropped", async () => {
    start();
    const text = dragEvent("dragenter", ["text/plain"]);
    editorRoot().dispatchEvent(text);
    flushSync();
    expect([text.defaultPrevented, dropTarget()]).toEqual([false, undefined]);

    const enter = dragEvent("dragenter", ["Files"]);
    editorRoot().dispatchEvent(enter);
    flushSync();
    expect([enter.defaultPrevented, dropTarget()]).toEqual([
      true,
      "Drop folders, zip files, manifests or a workspace file to open them.",
    ]);
    const over = dragEvent("dragover", ["Files"]);
    editorRoot().dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    editorRoot().dispatchEvent(dragEvent("dragleave", ["Files"]));
    flushSync();
    expect(dropTarget()).toBe(undefined);

    editorRoot().dispatchEvent(dragEvent("dragenter", ["Files"]));
    const files = [
      new File([fixtureText("bare")], "bare.yaml"),
      new File([fixtureText("with_region")], "notes.yaml"),
    ];
    const drop = dragEvent("drop", ["Files"], files);
    editorRoot().dispatchEvent(drop);
    flushSync();
    expect([drop.defaultPrevented, dropTarget()]).toEqual([true, undefined]);
    await vi.waitFor(() => importDialog(), SETTLED);
    expect(groups()).toEqual([["Files", ["bare.yaml", "notes.yaml"]]]);
    press("Import");
    await vi.waitFor(
      () =>
        expect(blocks()).toEqual([
          [false, undefined, undefined],
          [false, undefined, undefined],
        ]),
      SETTLED,
    );
  });

  it("opens a dropped workspace file as Open… opens it", async () => {
    start();
    const session = new WorkspaceSession({
      post: () => undefined,
      author: () => DEFAULT_USER.name,
    });
    const canvas = {
      visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
      focus: () => undefined,
    };
    const choice = await session.importer.scan([], [new File([fixtureText("bare")], "bare.yaml")]);
    await session.importer.importChosen(choice, new Set(choice.loose), canvas, fontMetrics);
    const dropped = new File([session.text()], "dropped.tle.json");
    editorRoot().dispatchEvent(dragEvent("drop", ["Files"], [dropped]));
    await vi.waitFor(
      () => expect(document.title).toBe("dropped.tle.json – TimeLineEditor"),
      SETTLED,
    );
    expect(blocks().length).toBe(1);
  });
});

describe("the missing folder", () => {
  /** A workspace whose one block's manifest file names the folder `shared` (none where `folderless`). */
  async function sharedWorkspace(folderless = false): Promise<string> {
    const session = new WorkspaceSession({
      post: () => undefined,
      author: () => DEFAULT_USER.name,
    });
    const canvas = {
      visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
      focus: () => undefined,
    };
    const shared = heldFolder("shared", { "a.tts.yaml": new Blob([fixtureText("bare")]) });
    const choice = await session.importer.scan([shared], []);
    const [block = ""] = await session.importer.importChosen(
      choice,
      new Set(choice.loose),
      canvas,
      fontMetrics,
    );
    if (folderless) {
      const file = session.store.view.settings.manifests[block];
      if (file === undefined) throw new Error("no manifest file");
      const { folder: _, ...rest } = file;
      expect(session.store.configure({ manifests: { [block]: rest } })).toBe(null);
    }
    return session.text();
  }

  async function openWorkspace(text: string): Promise<void> {
    choose("Open…");
    await vi.waitFor(() => pickFile("shared.tle.json", text), SETTLED);
  }

  it("is asked for once on opening, and granted under its name whatever the folder's own", async () => {
    const text = await sharedWorkspace();
    start();
    await openWorkspace(text);
    await vi.waitFor(
      () =>
        expect(openDialog()).toEqual({
          question: "The manifests of this workspace lie in the folder shared. Choose it.",
          answers: ["Choose folder…", "Choose zip file…", "Not now"],
        }),
      SETTLED,
    );
    answer("Choose folder…");
    await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>("input[type=file]");
      expect(input?.webkitdirectory).toBe(true);
    }, SETTLED);
    pickFolder({ "other/a.tts.yaml": fixtureText("bare") });
    await vi.waitFor(() => expect(document.querySelector("input[type=file]")).toBe(null), SETTLED);
    expect(openDialog()).toBe(null);

    // A new workspace grants nothing it does not name anew: the same one asks again.
    await openWorkspace(text);
    await vi.waitFor(
      () =>
        expect(openDialog()?.question).toBe(
          "The manifests of this workspace lie in the folder shared. Choose it.",
        ),
      SETTLED,
    );
    answer("Choose zip file…");
    let input: HTMLInputElement | null = null;
    await vi.waitFor(() => {
      input = document.querySelector<HTMLInputElement>("input[type=file]");
      expect([input?.webkitdirectory === true, input?.accept]).toEqual([false, ".zip"]);
    }, SETTLED);
    const zip = new File([zipSync({ "x.yaml": strToU8(fixtureText("bare")) })], "other.zip");
    Object.defineProperty(input, "files", { value: [zip] });
    (input as HTMLInputElement | null)?.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(document.querySelector("input[type=file]")).toBe(null), SETTLED);
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
    expect([openDialog(), shownMessages()]).toEqual([null, []]);
  }, 20_000);

  it("asks for the workspace's own folder, and nothing more after Not now", async () => {
    const text = await sharedWorkspace(true);
    start();
    await openWorkspace(text);
    await vi.waitFor(
      () => expect(openDialog()?.question).toBe("Choose the folder this workspace was saved in."),
      SETTLED,
    );
    answer("Not now");
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
    expect([openDialog(), document.querySelector("input[type=file]")]).toEqual([null, null]);
  });
});
