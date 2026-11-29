// @vitest-environment jsdom
/**
 * The canvas zoom on the marks alone (README, "The canvas zoom on the marks
 * alone"): no element carries `--tilie-zoom` in its own style, one rule per
 * canvas declares it, holding the canvas's zoom, and that rule selects the
 * canvas's marks and nothing of a drawing.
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

/** The elements of the page `rule` selects. */
function selectedBy(rule: CSSStyleRule): Element[] {
  return [...document.querySelectorAll(rule.selectorText)];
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

describe("the canvas zoom", () => {
  it("is declared by one rule holding the zoom, on no element's own style", async () => {
    const harness = await canvas();
    harness.select(selectionOf([inBlock(A, idAddress("score"))]));
    await settle();
    const own = [...document.querySelectorAll("*")].filter(
      (element) =>
        (element instanceof HTMLElement || element instanceof SVGElement) &&
        element.style.getPropertyValue(ZOOM) !== "",
    );
    expect(own).toEqual([]);
    const mountedAt = String(harness.current().viewport.zoom);
    expect(zoomRules().map((rule) => rule.style.getPropertyValue(ZOOM).trim())).toEqual([
      mountedAt,
    ]);
    harness.showAt({ x: 0, y: 0, zoom: 2.5 });
    await settle();
    expect(harness.current().viewport.zoom).toBe(2.5);
    expect(zoomRules().map((rule) => rule.style.getPropertyValue(ZOOM).trim())).toEqual(["2.5"]);
  });

  it("selects the canvas's marks and no element of the drawing", async () => {
    const harness = await canvas();
    harness.select(selectionOf([inBlock(A, idAddress("score"))]));
    await settle();
    const [rule] = zoomRules();
    if (rule === undefined) throw new Error("no rule declares the zoom");
    const selected = selectedBy(rule);
    expect(marksOf(selected)).toEqual(HOLDING);
    expect(selected.every((element) => element.closest(".tilie-block") !== null)).toBe(true);
  });

  it("is a rule of each canvas's own, gone with its canvas", async () => {
    const first = await canvas();
    await canvas();
    first.select(selectionOf([inBlock(A, idAddress("score"))]));
    await settle();
    const rules = zoomRules();
    expect(rules.map((rule) => marksOf(selectedBy(rule)))).toEqual([HOLDING, []]);
    const [canvasOne, canvasTwo] = document.querySelectorAll(".tilie-canvas");
    expect(selectedBy(rules[0] as CSSStyleRule).every((mark) => canvasOne?.contains(mark))).toBe(
      true,
    );
    expect(canvasTwo).toBeDefined();
    const styles = document.querySelectorAll("style").length;
    for (const each of mounted) unmount(each);
    mounted = [];
    expect([zoomRules(), document.querySelectorAll("style").length]).toEqual([[], styles - 2]);
  });
});
