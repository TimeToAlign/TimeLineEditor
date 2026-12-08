/** The import dialog; the cases are derived in `README.md` ("The import dialog"). */

import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import ImportDialog from "../src/ImportDialog.svelte";
import type { Candidate, ImportChoice } from "../src/importer.svelte.ts";
import { withoutOpen } from "../src/importer.svelte.ts";
import { stubEditor } from "./dom.ts";
import { heldFolder } from "./matches.ts";

const F = heldFolder("F", {});

/** A candidate `label` at `label.tts.yaml` of `F` (of no folder where `alone`), held as `openAs`. */
function candidate(label: string, openAs: string | null = null, alone = false): Candidate {
  return { source: alone ? null : F, path: `${label}.tts.yaml`, label, openAs };
}

const a = candidate("a");
const b = candidate("b", "0000000000");
const c = candidate("c");
const x = candidate("x");
const y = candidate("y");
const z = candidate("z", null, true);

const CHOICE: ImportChoice = {
  packages: [{ source: F, path: "package.yaml", name: "P", manifests: [a, b, c] }],
  loose: [x, y, z],
  problems: ["p is broken."],
};

let dialog: ReturnType<typeof ImportDialog> | undefined;

beforeEach(() => {
  stubEditor();
  const target = document.createElement("div");
  document.body.append(target);
  dialog = mount(ImportDialog, { target });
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

function ask(choice: ImportChoice): Promise<ReadonlySet<Candidate> | null> {
  if (dialog === undefined) throw new Error("not mounted");
  const answer = dialog.ask(choice);
  flushSync();
  return answer;
}

function button(name: string): HTMLButtonElement {
  const found = [...shown().querySelectorAll("button")].find(
    (each) => each.textContent?.trim() === name,
  );
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
}

/** The checkbox of the row labelled `label`. */
function box(label: string): HTMLInputElement {
  const row = [...shown().querySelectorAll("li label")].find(
    (each) => each.querySelector(".label")?.textContent === label,
  );
  const input = row?.querySelector<HTMLInputElement>("input[type=checkbox]");
  if (input === null || input === undefined) throw new Error(`no checkbox ${label}`);
  return input;
}

/** The package's own checkbox. */
function header(): HTMLInputElement {
  const input = shown().querySelector<HTMLInputElement>("legend input[type=checkbox]");
  if (input === null) throw new Error("no package checkbox");
  return input;
}

function click(input: HTMLElement): void {
  input.click();
  flushSync();
}

/** The labels of the candidates in `answer`, in the choice's order. */
function labelsOf(answer: ReadonlySet<Candidate> | null): string[] | null {
  if (answer === null) return null;
  return [a, b, c, x, y, z].filter((each) => answer.has(each)).map(({ label }) => label);
}

describe("the import dialog", () => {
  it("lists the problems, the packages and the loose manifests by folder, all checked", async () => {
    const answer = ask(CHOICE);
    expect([...shown().querySelectorAll(".problems li")].map((item) => item.textContent)).toEqual([
      "p is broken.",
    ]);
    expect(
      [...shown().querySelectorAll("fieldset")].map((fieldset) => [
        fieldset.querySelector("legend")?.textContent?.trim(),
        fieldset.querySelector(".note")?.textContent,
        [...fieldset.querySelectorAll("li")].map((item) => item.textContent?.trim()),
      ]),
    ).toEqual([
      ["P", "Unchecked manifests are imported hidden.", ["a", "b already open", "c"]],
      ["F", "Unchecked manifests are not imported.", ["x", "y"]],
      ["Files", "Unchecked manifests are not imported.", ["z"]],
    ]);
    expect(["a", "b", "c", "x", "y", "z"].map((label) => box(label).checked)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(["a", "b", "c"].map((label) => box(label).disabled)).toEqual([false, true, false]);
    expect(document.activeElement).toBe(header());
    expect([header().checked, header().indeterminate]).toEqual([true, false]);
    click(button("Cancel"));
    expect(await answer).toBe(null);
  });

  it("checks and unchecks a package's manifests through its own checkbox", async () => {
    const answer = ask(CHOICE);
    click(box("a"));
    expect([header().checked, header().indeterminate]).toEqual([false, true]);
    click(header());
    expect([box("a").checked, box("c").checked, header().checked, header().indeterminate]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    click(header());
    expect([box("a").checked, box("b").checked, box("c").checked]).toEqual([false, true, false]);
    expect([header().checked, header().indeterminate]).toEqual([false, false]);
    click(button("Import"));
    expect(labelsOf(await answer)).toEqual(["x", "y", "z"]);
  });

  it("answers the checked candidates on Import and on Enter, null on Escape", async () => {
    let answer = ask(CHOICE);
    click(box("a"));
    click(box("y"));
    click(button("Import"));
    expect(labelsOf(await answer)).toEqual(["c", "x", "z"]);

    answer = ask(CHOICE);
    box("x").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    flushSync();
    expect(labelsOf(await answer)).toEqual(["a", "c", "x", "y", "z"]);

    answer = ask(CHOICE);
    // Escape closes the native dialog.
    shown().close();
    expect(await answer).toBe(null);
  });

  it("imports nothing where every candidate is open already", async () => {
    const answer = ask({ packages: [], loose: [b], problems: [] });
    expect(button("Import").disabled).toBe(true);
    expect(document.activeElement).toBe(button("Cancel"));
    click(button("Cancel"));
    expect(await answer).toBe(null);
    const without = withoutOpen(CHOICE);
    expect([without.packages[0]?.manifests, without.loose]).toEqual([
      [a, c],
      [x, y, z],
    ]);
  });
});
