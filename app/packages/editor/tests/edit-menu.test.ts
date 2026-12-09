/**
 * The Edit menu on the page: Undo and Redo by availability, with their
 * reasons, and the list of keyboard shortcuts. Derived in `README.md`
 * ("The Edit menu and the keyboard shortcuts").
 */

import { KEYS, keyLabels } from "@timetoalign/tilie-arranger";
import type { Address, Command } from "@timetoalign/tilie-core";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App.svelte";
import { addStylesOf, fadingsOf, stubEditor } from "./dom.ts";
import { fixture, flushAutosaves, hook, workspaceOf } from "./support.ts";

const A = "0000000000";
const GROUP: Address = { block: A, id: "group_1" };
const SCORE: Address = { block: A, id: "score" };

let app: ReturnType<typeof mount> | undefined;

vi.mock("../src/autosave.ts", async (importOriginal) =>
  (await import("./support.ts")).recordAutosaves(await importOriginal()),
);

beforeEach(() => {
  window.history.replaceState({}, "", "/");
  stubEditor();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 503 })),
  );
  app = mount(App, { target: document.body });
  flushSync();
});

afterEach(async () => {
  if (app !== undefined) unmount(app);
  app = undefined;
  await flushAutosaves();
  document.body.innerHTML = "";
  document.head.querySelectorAll("style").forEach((style) => {
    style.remove();
  });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The header's menu button `label`. */
function menuButton(label: string): HTMLButtonElement {
  const found = [
    ...document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]'),
  ].find((button) => button.textContent === label);
  if (found === undefined) throw new Error(`no ${label} menu`);
  return found;
}

/** The Edit menu's item `label`. */
function item(label: string): HTMLButtonElement {
  const menu = document.getElementById(menuButton("Edit").getAttribute("aria-controls") ?? "");
  const found = [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])].find(
    (entry) => entry.querySelector("span")?.textContent === label,
  );
  if (found === undefined) throw new Error(`no Edit item ${label}`);
  return found;
}

/** Choose `label` in the Edit menu, once the menu has put the focus on its first item. */
async function choose(label: string): Promise<void> {
  menuButton("Edit").click();
  flushSync();
  await vi.waitFor(() => expect(document.activeElement).toBe(item("Undo")));
  item(label).click();
  flushSync();
}

/** Undo's and Redo's state: whether disabled and the reason describing them. */
function availability(): (string | null)[][] {
  return ["Undo", "Redo"].map((label) => {
    const entry = item(label);
    const described = entry.getAttribute("aria-describedby");
    return [
      label,
      entry.getAttribute("aria-disabled"),
      described === null ? null : (document.getElementById(described)?.textContent ?? ""),
    ];
  });
}

/** Dispatch `command` on the open store, failing on a refusal. */
function dispatchOk(command: Command): void {
  const refusal = hook().store().dispatch(command);
  if (refusal !== null) throw new Error(refusal.message);
  flushSync();
}

describe("the Edit menu", () => {
  it("follows File in the header and holds Undo, Redo and the list of shortcuts", async () => {
    expect(
      Array.from(document.querySelectorAll('button[aria-haspopup="menu"]'), (b) => b.textContent),
    ).toEqual(["File", "Edit", "Examples"]);
    const menu = document.getElementById(menuButton("Edit").getAttribute("aria-controls") ?? "");
    expect(
      Array.from(menu?.querySelectorAll('[role="menuitem"]') ?? [], (entry) => [
        entry.querySelector("span")?.textContent,
        entry.querySelector("kbd")?.textContent ?? null,
        entry.getAttribute("aria-keyshortcuts"),
      ]),
    ).toEqual([
      ["Undo", "Ctrl+Z", "Control+Z Meta+Z"],
      ["Redo", "Ctrl+Y", "Control+Shift+Z Meta+Shift+Z Control+Y"],
      ["Keyboard shortcuts…", null, null],
    ]);
  });

  it("disables Undo and Redo on an empty workspace, saying why, in readable grey", async () => {
    expect(availability()).toEqual([
      ["Undo", "true", "Nothing to undo."],
      ["Redo", "true", "Nothing to redo."],
    ]);
    const style = addStylesOf("FileMenu.svelte");
    const label = item("Undo").querySelector("span");
    if (label === null) throw new Error("no label");
    expect([getComputedStyle(label).color, fadingsOf(label)]).toEqual(["rgb(107, 107, 107)", []]);
    style.remove();

    await choose("Undo");
    expect(hook().store().journal.length).toBe(0);
  });

  it("follows the store: undo and redo through the menu", async () => {
    dispatchOk({ type: "add", into: {}, block: { id: A, manifest: fixture("bare"), x: 0, y: 0 } });
    expect(availability()).toEqual([
      ["Undo", null, null],
      ["Redo", "true", "Nothing to redo."],
    ]);

    await choose("Undo");
    expect(hook().store().journal.length).toBe(0);
    expect(availability()).toEqual([
      ["Undo", "true", "Nothing to undo."],
      ["Redo", null, null],
    ]);

    await choose("Redo");
    expect(hook().store().journal.length).toBe(1);
    expect(availability()).toEqual([
      ["Undo", null, null],
      ["Redo", "true", "Nothing to redo."],
    ]);
  });

  it("reads the open editor's session and is never disabled because the editor is open", async () => {
    hook().load(workspaceOf("bundles/bundle_mixed"));
    flushSync();
    expect(hook().open(GROUP)).toBeNull();
    flushSync();
    expect(availability()).toEqual([
      ["Undo", "true", "Nothing to undo in the open editor."],
      ["Redo", "true", "Nothing to redo in the open editor."],
    ]);

    dispatchOk({ type: "set", changes: [{ target: SCORE, values: { name: "one" } }] });
    dispatchOk({ type: "set", changes: [{ target: SCORE, values: { name: "two" } }] });
    await choose("Undo");
    expect(availability()).toEqual([
      ["Undo", null, null],
      ["Redo", null, null],
    ]);
    expect([hook().editing().length, hook().store().entries.length]).toEqual([1, 1]);
  });

  it("reads the new store when a workspace is opened", async () => {
    dispatchOk({ type: "add", into: {}, block: { id: A, manifest: fixture("bare"), x: 0, y: 0 } });
    await choose("Undo");
    expect(availability()[1]).toEqual(["Redo", null, null]);

    hook().load(workspaceOf("bundles/bundle_mixed"));
    flushSync();
    expect(availability()).toEqual([
      ["Undo", null, null],
      ["Redo", "true", "Nothing to redo."],
    ]);
  });
});

describe("the list of keyboard shortcuts", () => {
  /** The open dialog. */
  function shown(): HTMLDialogElement {
    const dialog = [...document.querySelectorAll("dialog")].find((element) => element.open);
    if (dialog === undefined) throw new Error("no dialog open");
    return dialog;
  }

  /** The dialog's groups: each title and its rows' labels and descriptions. */
  function groups(dialog: HTMLDialogElement) {
    return Array.from(dialog.querySelectorAll("section"), (section) => [
      section.querySelector("h3")?.textContent,
      Array.from(section.querySelectorAll('[data-testid="shortcut"]'), (row) => [
        Array.from(row.querySelectorAll("kbd"), (key) => key.textContent),
        row.querySelector("dd")?.textContent,
      ]),
    ]);
  }

  it("lists the editor's shortcuts and the canvas's keys, and gives the focus back on closing", async () => {
    await choose("Keyboard shortcuts…");
    const dialog = await vi.waitFor(shown);
    const heading = document.getElementById(dialog.getAttribute("aria-labelledby") ?? "");
    expect(heading?.textContent).toBe("Keyboard shortcuts");
    expect(groups(dialog)).toEqual([
      [
        "File",
        [
          [["Ctrl+O"], "Open a workspace or manifests"],
          [["Ctrl+S"], "Save the workspace"],
          [["Ctrl+Shift+S"], "Save the workspace under another name"],
        ],
      ],
      [
        "Edit",
        [
          [["Ctrl+Z"], "Undo the last change"],
          [["Ctrl+Y"], "Redo the last change undone"],
          [["/"], "Find timelines and groups"],
        ],
      ],
      ["Canvas", KEYS.map((row) => [keyLabels(row.keys, false), row.description])],
    ]);
    expect(document.activeElement?.textContent).toBe("Close");

    const button = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Close");
    button?.click();
    await vi.waitFor(() => expect(document.activeElement).toBe(menuButton("Edit")));
    expect(dialog.open).toBe(false);

    await choose("Keyboard shortcuts…");
    // Loaded once, the dialog opens before the next task.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement?.textContent).toBe("Close");
    shown().close();
    await vi.waitFor(() => expect(document.activeElement).toBe(menuButton("Edit")));
  });
});
