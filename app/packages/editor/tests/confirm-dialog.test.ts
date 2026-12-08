/**
 * The question dialog: the destructive answer is the one its caller names,
 * never one guessed from its word. The method is in `README.md` ("The
 * question dialog").
 */

import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import ConfirmDialog from "../src/ConfirmDialog.svelte";
import { stubEditor } from "./dom.ts";
import { answer } from "./support.ts";

let dialog: ReturnType<typeof ConfirmDialog>;
let target: HTMLElement;

beforeEach(() => {
  stubEditor();
  target = document.createElement("div");
  document.body.append(target);
  dialog = mount(ConfirmDialog, { target });
  flushSync();
});

afterEach(() => {
  unmount(dialog);
  target.remove();
});

/** The variants of the open dialog's buttons, in order. */
function variants(): (string | undefined)[] {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>("dialog[open] button"),
    (button) => button.dataset.variant,
  );
}

describe("ConfirmDialog", () => {
  it("draws no answer as destructive unless its caller names one", async () => {
    const asked = dialog.ask("Keep the edit?", ["Keep", "Discard"], "Keep");
    flushSync();
    expect(variants()).toEqual(["plain", "plain"]);
    answer("Discard");
    expect(await asked).toBe("Discard");
  });

  it("draws the answer its caller names destructive as the danger button", async () => {
    const asked = dialog.ask("Keep the edit?", ["Keep", "Discard"], "Keep", {
      destructive: "Discard",
    });
    flushSync();
    expect(variants()).toEqual(["plain", "danger"]);
    document.querySelector<HTMLDialogElement>("dialog[open]")?.close();
    expect(await asked).toBeNull();
  });
});
