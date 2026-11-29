// @vitest-environment jsdom
/**
 * The canvas zoom on the marks alone (README, "The canvas zoom on the marks
 * alone"): only a block's layer of marks carries `--tilie-zoom` in its own
 * style, holding its canvas's zoom; no rule declares it, and that layer holds
 * every mark and ribbon and nothing of the drawing.
 */

import { idAddress, inBlock } from "@timetoalign/tilie-core";
import type { Viewport } from "@xyflow/svelte";
import { mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Selection, selectionOf } from "../src/selection.ts";
import Harness from "./CanvasHarness.svelte";
import { settle, stubCanvasGlobals } from "./dom.ts";
import { A, metrics, mixedView, storeOf } from "./support.ts";

interface Mounted {
  current(): { viewport: Viewport };
  select(next: Selection): void;
  showAt(next: Viewport): void;
}

const ZOOM = "--tilie-zoom";

let mounted: ReturnType<typeof mount>[] = [];

beforeEach(() => {
  stubCanvasGlobals(() => true);
});

afterEach(() => {
  for (const each of mounted) unmount(each);
  mounted = [];
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

/** Mount `bundle_mixed` (block A) on a canvas of its own, in a new element of the page. */
async function canvas(): Promise<Mounted> {
  const target = document.createElement("div");
  document.body.append(target);
  const instance = mount(Harness, { target, props: { store: storeOf(mixedView()), metrics } });
  mounted.push(instance);
  await settle();
  // `tsc` reads the harness through Svelte's generic module declaration, which leaves its exports untyped.
  return instance as Mounted;
}

/** Every rule of the page's style sheets that declares the zoom. */
function zoomRules(): CSSStyleRule[] {
  return [...document.styleSheets].flatMap((sheet) =>
    [...sheet.cssRules].filter(
      (rule): rule is CSSStyleRule =>
        rule instanceof CSSStyleRule && rule.style.getPropertyValue(ZOOM) !== "",
    ),
  );
}

/** Every element of `root` carrying the zoom in its own style. */
function carriers(root: ParentNode): Element[] {
  return [...root.querySelectorAll("*")].filter(
    (element) =>
      (element instanceof HTMLElement || element instanceof SVGElement) &&
      element.style.getPropertyValue(ZOOM) !== "",
  );
}

/** The zoom an element carries in its own style. */
function zoomOf(element: Element): string {
  if (!(element instanceof SVGElement)) throw new Error("the zoom is carried by an SVG element");
  return element.style.getPropertyValue(ZOOM).trim();
}

/** What each mark is: its kind and its box. */
function marksOf(elements: readonly Element[]): (string | null)[][] {
  return elements.map((element) => [
    element.getAttribute("class"),
    element.getAttribute("data-mark"),
    element.getAttribute("data-box"),
  ]);
}

const HOLDING = [
  ["tilie-mark", "holding", "block"],
  ["tilie-mark", "holding", "frame"],
  ["tilie-mark", "holding", "card"],
];

const ZOOMED = ".tilie-mark, .tilie-ribbon, .tilie-lit";

describe("the canvas zoom", () => {
  it("is carried by the block's marks layer alone, holding the zoom, declared by no rule", async () => {
    const harness = await canvas();
    harness.select(selectionOf([inBlock(A, idAddress("score"))]));
    await settle();
    const own = carriers(document);
    expect(own.map((element) => [element.tagName, element.getAttribute("class")])).toEqual([
      ["g", "tilie-marks"],
    ]);
    expect(own.every((element) => element.closest(".tilie-block svg") !== null)).toBe(true);
    expect(zoomRules()).toEqual([]);
    const mountedAt = String(harness.current().viewport.zoom);
    expect(own.map(zoomOf)).toEqual([mountedAt]);
    harness.showAt({ x: 0, y: 0, zoom: 2.5 });
    await settle();
    expect(harness.current().viewport.zoom).toBe(2.5);
    expect(carriers(document).map(zoomOf)).toEqual(["2.5"]);
  });

  it("has no layer while nothing is marked", async () => {
    await canvas();
    expect([carriers(document), document.querySelectorAll(".tilie-marks").length]).toEqual([[], 0]);
  });

  it("reaches the marks and no element of the drawing", async () => {
    const harness = await canvas();
    harness.select(selectionOf([inBlock(A, idAddress("score"))]));
    await settle();
    const [layer] = carriers(document);
    if (layer === undefined) throw new Error("no element carries the zoom");
    expect(marksOf([...layer.querySelectorAll(".tilie-mark")])).toEqual(HOLDING);
    expect([...document.querySelectorAll(ZOOMED)].every((each) => layer.contains(each))).toBe(true);
    expect(layer.querySelectorAll("[data-source]").length).toBe(0);
  });

  it("is each canvas's own, gone with its canvas", async () => {
    const first = await canvas();
    const second = await canvas();
    first.select(selectionOf([inBlock(A, idAddress("score"))]));
    second.select(selectionOf([inBlock(A, idAddress("score"))]));
    await settle();
    second.showAt({ x: 0, y: 0, zoom: 2.5 });
    await settle();
    expect([first.current().viewport.zoom, second.current().viewport.zoom]).toEqual([0.05, 2.5]);
    const [canvasOne, canvasTwo] = document.querySelectorAll(".tilie-canvas");
    if (canvasOne === undefined || canvasTwo === undefined) throw new Error("two canvases");
    expect([carriers(canvasOne).map(zoomOf), carriers(canvasTwo).map(zoomOf)]).toEqual([
      [String(first.current().viewport.zoom)],
      ["2.5"],
    ]);
    for (const each of [canvasOne, canvasTwo]) {
      expect(marksOf([...(carriers(each)[0]?.querySelectorAll(".tilie-mark") ?? [])])).toEqual(
        HOLDING,
      );
    }
    for (const each of mounted) unmount(each);
    mounted = [];
    expect([carriers(document), zoomRules()]).toEqual([[], []]);
  });
});
