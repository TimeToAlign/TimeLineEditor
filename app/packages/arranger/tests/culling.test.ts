/**
 * In-block culling (README, "In-block culling"): the visible region of a
 * node's drawing, the rendered region kept while the view moves within half
 * its margin, and the index of the entries' bounds, equal to the brute-force
 * filter over every entry.
 */

import type { View } from "@timetoalign/tilie-core";
import type { Drawing } from "@timetoalign/tilie-layout";
import { boundsOf, TextMeasure } from "@timetoalign/tilie-layout";
import { descriptorsOf, drawingOf } from "@timetoalign/tilie-writers";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Region } from "../src/culling.ts";
import { CullWindow, cullIndexOf, SLACK, visibleRegion } from "../src/culling.ts";
import type { Entry } from "../src/entries.svelte.ts";
import { entriesOf, isBoxShape, splitBelow } from "../src/entries.svelte.ts";
import { A, blockIn, MIXED, metrics, skeletonView, viewOf } from "./support.ts";

const measure = new TextMeasure(metrics);

/** The drawing of block A of `view` and its entries below the raised cards, as the node keys them. */
function drawnIn(view: View): { drawing: Drawing; below: readonly Entry[] } {
  const block = blockIn(view, A);
  const drawing = drawingOf(block, view.graphical, metrics);
  const entries = entriesOf(block.manifest, drawing, descriptorsOf(drawing));
  return { drawing, below: splitBelow(entries).rest };
}

/** The entries of `below` a region meets, by brute force, in their order. */
function bruteForce(drawing: Drawing, below: readonly Entry[], region: Region): Entry[] {
  return below.filter((entry) => {
    if (isBoxShape(entry.role)) return true;
    const element = drawing.elements[entry.descriptor.source.element];
    if (element === undefined) return true;
    const bounds = boundsOf(element, measure);
    return (
      bounds.left - SLACK <= region.right &&
      bounds.right + SLACK >= region.left &&
      bounds.top - SLACK <= region.bottom &&
      bounds.bottom + SLACK >= region.top
    );
  });
}

const edges = ({ left, top, right, bottom }: Region): number[] => [left, top, right, bottom];

describe("the visible region", () => {
  it("is the pane's view in drawing units", () => {
    const region = visibleRegion(
      { x: -100, y: -50, zoom: 2 },
      { width: 800, height: 600 },
      { x: 10, y: 20 },
      0.5,
    );
    expect(region === null ? null : edges(region)).toEqual([80, 10, 880, 610]);
  });

  it("is none before the pane has a size or the node a place", () => {
    const view = { x: 0, y: 0, zoom: 1 };
    expect([
      visibleRegion(view, { width: 0, height: 600 }, { x: 0, y: 0 }, 1),
      visibleRegion(view, { width: 800, height: 0 }, { x: 0, y: 0 }, 1),
      visibleRegion(view, { width: 800, height: 600 }, { x: undefined, y: 0 }, 1),
      visibleRegion(view, { width: 800, height: 600 }, { x: 0, y: undefined }, 1),
    ]).toEqual([null, null, null, null]);
  });
});

describe("the rendered region", () => {
  const at = (left: number, top: number, right: number, bottom: number): Region => ({
    left,
    top,
    right,
    bottom,
  });

  it("is kept while the view moves by less than half its margin", () => {
    const window = new CullWindow();
    const first = window.regionFor(at(0, 0, 100, 50));
    expect(edges(first)).toEqual([-100, -50, 200, 100]);
    expect(window.regionFor(at(49, 24, 149, 74))).toBe(first);
    const moved = window.regionFor(at(51, 0, 151, 50));
    expect(moved).not.toBe(first);
    expect(edges(moved)).toEqual([-49, -50, 251, 100]);
  });

  it("is made again zoomed out beyond half its margin and zoomed in by more than 1.5", () => {
    const window = new CullWindow();
    const first = window.regionFor(at(0, 0, 100, 50));
    expect(window.regionFor(at(-25, -12.5, 125, 62.5))).toBe(first);
    expect(edges(window.regionFor(at(-26, -12.5, 126, 62.5)))).toEqual([-178, -87.5, 278, 137.5]);
    const second = new CullWindow();
    const held = second.regionFor(at(0, 0, 100, 50));
    expect(second.regionFor(at(15, 7.5, 85, 42.5))).toBe(held);
    expect(edges(second.regionFor(at(17, 8.5, 83, 41.5)))).toEqual([-49, -24.5, 149, 74.5]);
  });
});

describe("the index of a drawing's entries", () => {
  const drawings = [
    drawnIn(viewOf({ id: A, fixture: MIXED })),
    drawnIn(viewOf({ id: A, fixture: "segment_line" })),
    drawnIn(skeletonView()),
  ];

  it("finds exactly what the brute force finds, in the entries' order", () => {
    for (const { drawing, below } of drawings) {
      const index = cullIndexOf(below, drawing, measure);
      const { width, height } = drawing;
      const x = fc.double({ min: -width, max: 2 * width, noNaN: true });
      const y = fc.double({ min: -height, max: 2 * height, noNaN: true });
      fc.assert(
        fc.property(x, x, y, y, (x1, x2, y1, y2) => {
          const region = at(Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2));
          expect(index.within(region)).toEqual(bruteForce(drawing, below, region));
        }),
        { numRuns: 200 },
      );
    }
  });

  it("gives the same array for an equal result", () => {
    const [{ drawing, below }] = drawings as [(typeof drawings)[0]];
    const index = cullIndexOf(below, drawing, measure);
    const whole = index.within(at(0, 0, drawing.width, drawing.height));
    expect(index.within(at(-1, -1, drawing.width + 1, drawing.height + 1))).toBe(whole);
  });

  it("renders every entry over the whole drawing, the boxes alone beyond it", () => {
    const [{ drawing, below }] = drawings as [(typeof drawings)[0]];
    const index = cullIndexOf(below, drawing, measure);
    const boxes = below.filter((entry) => isBoxShape(entry.role));
    const boxElements = drawing.elements.filter(
      ({ type }) => type === "frame" || type === "card" || type === "ancestor_card",
    );
    expect(boxes.length).toBe(boxElements.length);
    expect(index.within(at(0, 0, drawing.width, drawing.height))).toEqual(below);
    const beyond = drawing.width + SLACK + 1;
    expect(index.within(at(beyond, 0, beyond + 100, drawing.height))).toEqual(boxes);
    const left = at(0, 0, drawing.width / 2, drawing.height);
    const half = index.within(left);
    expect(half).toEqual(bruteForce(drawing, below, left));
  });

  it("is made once per entries and drawing", () => {
    const [mixed, segments] = drawings as [(typeof drawings)[0], (typeof drawings)[0]];
    const index = cullIndexOf(mixed.below, mixed.drawing, measure);
    expect(cullIndexOf(mixed.below, mixed.drawing, measure)).toBe(index);
    expect(cullIndexOf(mixed.below, segments.drawing, measure)).not.toBe(index);
  });

  it("is kept for a new list of the same entries drawing the same elements", () => {
    const view = viewOf({ id: A, fixture: MIXED });
    const block = blockIn(view, A);
    const own = drawingOf(block, view.graphical, metrics);
    const below = splitBelow(entriesOf(block.manifest, own, descriptorsOf(own))).rest;
    const index = cullIndexOf(below, own, measure);
    // Sized around its content: the same entries below the block's rectangle, in a new list.
    const sized = drawingOf({ ...block, width: own.width + 40 }, view.graphical, metrics);
    const kept = splitBelow(entriesOf(block.manifest, sized, descriptorsOf(sized))).rest;
    expect(kept).not.toBe(below);
    expect(kept).toEqual(below);
    expect(cullIndexOf(kept, sized, measure)).toBe(index);
    // At another length every element is drawn again: a new index.
    const longer = drawingOf({ ...block, length: block.length + 40 }, view.graphical, metrics);
    const redrawn = splitBelow(entriesOf(block.manifest, longer, descriptorsOf(longer))).rest;
    expect(cullIndexOf(redrawn, longer, measure)).not.toBe(index);
  });

  function at(left: number, top: number, right: number, bottom: number): Region {
    return { left, top, right, bottom };
  }
});
