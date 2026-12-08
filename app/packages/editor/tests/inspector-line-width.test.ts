/**
 * A selected timeline's line thickness in the Properties tab: which
 * selection shows the field, what it reads, the one `style` a change, an
 * emptied field and Default journal, the drawn widths of that line and of
 * the others, undo and refused input; the expected values are derived in
 * `README.md` ("A timeline's line thickness").
 */

import { liveStore, resolveSelection } from "@timetoalign/tilie-arranger";
import type { CommandEntry, ElementAddress, Store } from "@timetoalign/tilie-core";
import { sameAddress, selectionOf } from "@timetoalign/tilie-core";
import { drawingOf } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import PropertiesPanel from "../src/inspector/PropertiesPanel.svelte";
import { PropertyDrafts } from "../src/inspector/propertyDrafts.svelte.ts";
import { selectedBlock } from "../src/inspector/selection.ts";
import { blockId, posting, providing, storeOf } from "./support.ts";

const A = blockId(0);

/** The `stroke-width` the block's drawing draws the line `{id}` of type `type` with. */
function drawnWidth(store: Store, id: string, type: "timeline" | "child" = "timeline"): number {
  const block = store.view.blocks[A];
  if (block === undefined) throw new Error("no block");
  const line = drawingOf(block, store.view.graphical, fontMetrics).elements.find(
    (element) => element.type === type && sameAddress(element.address, { id }),
  );
  if (line === undefined) throw new Error(`no ${type} line of ${id}`);
  return line.style["stroke-width"];
}

/** The `style` of block `A` writing `stroke-width` in the rule addressed to the line of `id`. */
const lineStyle = (id: string, width: number | null) => ({
  type: "style",
  select: { addresses: [{ id }] },
  set: { "stroke-width": width },
  blocks: [A],
});

const lastCommand = (store: Store) => (store.journal.at(-1) as CommandEntry | undefined)?.command;

describe("the Line thickness field", () => {
  let app: ReturnType<typeof mount> | undefined;

  function hide(): void {
    if (app !== undefined) unmount(app);
    app = undefined;
    document.body.innerHTML = "";
  }

  afterEach(hide);

  function show(store: Store, ...elements: ElementAddress[]): void {
    const live = liveStore(store);
    const subjects = () =>
      resolveSelection(
        live.view,
        selectionOf(elements.map((element) => ({ block: A, ...element }))),
        null,
        fontMetrics,
      );
    app = mount(providing(PropertiesPanel), {
      target: document.body,
      context: posting(),
      props: {
        get view() {
          return live.view;
        },
        store,
        get block() {
          return selectedBlock(live.view, subjects());
        },
        get subjects() {
          return subjects();
        },
        editing: null,
        placement: null,
        drafts: new PropertyDrafts(),
      },
    });
    flushSync();
  }

  const field = () => document.querySelector<HTMLInputElement>('input[name="stroke-width"]');
  const reset = () =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Default",
    );

  function change(value: string): void {
    const input = field();
    if (input === null) throw new Error("no field");
    input.value = value;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    flushSync();
  }

  it("reads 3 for a timeline's line, card and band, and a child's line, as the defaults draw them", () => {
    const store = storeOf("bundles/bundle_ungrouped");
    for (const element of [
      { id: "score" },
      { id: "score", part: ["card"] },
      { id: "score", facet: "markers" },
    ] as ElementAddress[]) {
      show(store, element);
      const input = field();
      expect(input?.value).toBe("3");
      expect(input?.step).toBe("0.5");
      expect(input?.min).toBe("0");
      expect(input?.labels?.[0]?.textContent).toBe("Line thickness");
      expect(reset()).toBeUndefined();
      hide();
    }
    const nested = storeOf("nested");
    show(nested, { id: "clt_2" });
    expect(field()?.value).toBe("3");
    expect(drawnWidth(nested, "clt_2", "child")).toBe(3);
  });

  it("is not shown for two timelines, the bundle or nothing", () => {
    const store = storeOf("bundles/bundle_ungrouped");
    show(store, { id: "score" }, { id: "recording" });
    expect(field()).toBeNull();
    hide();
    show(store, {});
    expect(field()).toBeNull();
    hide();
    show(store);
    expect(field()).toBeNull();
  });

  it("writes one style addressed to that line alone, which no other line follows", () => {
    const store = storeOf("bundles/bundle_ungrouped");
    show(store, { id: "score" });
    const before = store.journal.length;
    change("5");
    expect(store.journal.length).toBe(before + 1);
    expect(lastCommand(store)).toEqual(lineStyle("score", 5));
    expect(drawnWidth(store, "score")).toBe(5);
    expect(drawnWidth(store, "recording")).toBe(3);
    expect(drawnWidth(store, "pages")).toBe(3);
    expect(field()?.value).toBe("5");
    expect(reset()).toBeDefined();
    change("2.5");
    expect(lastCommand(store)).toEqual(lineStyle("score", 2.5));
    expect(drawnWidth(store, "score")).toBe(2.5);
    expect(field()?.value).toBe("2.5");
  });

  it("writes a child's line alone, its sibling and parent unchanged", () => {
    const store = storeOf("nested");
    show(store, { id: "clt_2" });
    change("5");
    expect(lastCommand(store)).toEqual(lineStyle("clt_2", 5));
    expect(drawnWidth(store, "clt_2", "child")).toBe(5);
    expect(drawnWidth(store, "clt_3", "child")).toBe(3);
    expect(drawnWidth(store, "clt_1")).toBe(3);
  });

  it("removes the width with Default and with an emptied field", () => {
    const store = storeOf("bundles/bundle_ungrouped");
    show(store, { id: "score" });
    change("5");
    reset()?.click();
    flushSync();
    expect(lastCommand(store)).toEqual(lineStyle("score", null));
    expect(store.view.blocks[A]?.manifest.graphical?.rules ?? []).toEqual([]);
    expect(drawnWidth(store, "score")).toBe(3);
    expect(field()?.value).toBe("3");
    expect(reset()).toBeUndefined();
    change("4");
    change("");
    expect(lastCommand(store)).toEqual(lineStyle("score", null));
    expect(drawnWidth(store, "score")).toBe(3);
  });

  it("follows undo and redo", () => {
    const store = storeOf("bundles/bundle_ungrouped");
    show(store, { id: "score" });
    change("5");
    store.undo();
    flushSync();
    expect(drawnWidth(store, "score")).toBe(3);
    expect(field()?.value).toBe("3");
    store.redo();
    flushSync();
    expect(drawnWidth(store, "score")).toBe(5);
    expect(field()?.value).toBe("5");
  });

  it("journals nothing for a negative width or the drawn one", () => {
    const store = storeOf("bundles/bundle_ungrouped");
    show(store, { id: "score" });
    const before = store.journal.length;
    change("-1");
    expect(field()?.value).toBe("3");
    change("3");
    expect(store.journal.length).toBe(before);
    expect(drawnWidth(store, "score")).toBe(3);
  });
});
