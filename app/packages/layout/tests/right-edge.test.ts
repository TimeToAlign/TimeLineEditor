/** The right edges and bounds taken in one pass, against the spreads first written; derived in tests/README.md. */

import { isLoadError, loadManifest, type Manifest } from "@timetoalign/tilie-core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { skeletonText } from "../../core/tests/skeleton.ts";
import type { DrawnElement, Point } from "../src/elements.ts";
import {
  type Bounds,
  boundsOf,
  boundsOfPoints,
  largestRightEdge,
  rightEdge,
} from "../src/geometry.ts";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  draw,
  manifestLayer,
  TextMeasure,
} from "../src/index.ts";
import { loadFile, manifestNames, metrics } from "./support.ts";

const measure = new TextMeasure(metrics);

/** The bounds of some points as first written: two arrays spread into `Math.min` and `Math.max`. */
function boundsOfPointsAsWritten(points: readonly Point[]): Bounds {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

/** The largest right edge as first written: every element's bounds, their rights spread into `Math.max`. */
function largestRightEdgeAsWritten(elements: readonly DrawnElement[]): number | undefined {
  const containers = new Set(["block", "frame", "card", "ancestor_card"]);
  const edges = elements
    .filter((element) => !containers.has(element.type))
    .map((element) => boundsOf(element, measure).right);
  return edges.length === 0 ? undefined : Math.max(...edges);
}

/** Whether two bounds hold the same doubles, `-0` and `NaN` told apart as `Object.is` does. */
const sameBounds = (left: Bounds, right: Bounds): boolean =>
  Object.is(left.left, right.left) &&
  Object.is(left.top, right.top) &&
  Object.is(left.right, right.right) &&
  Object.is(left.bottom, right.bottom);

/** The skeleton of core's tests, about 5,000 timelines, drawn at the default length. */
function skeletonElements(): readonly DrawnElement[] {
  const manifest = loadManifest(skeletonText());
  if (isLoadError(manifest)) throw new Error("the skeleton is refused");
  return drawn(manifest);
}

/** The elements of `manifest` drawn with the default layer and its own at the default placement. */
const drawn = (manifest: Manifest): readonly DrawnElement[] =>
  draw(manifest, DEFAULT_PLACEMENT, [DEFAULT_LAYER, manifestLayer(manifest)], metrics).elements;

/** Every element's right edge equals its bounds' right; the largest equals the spread's. */
function expectEdgesAlike(name: string, elements: readonly DrawnElement[]): void {
  for (const element of elements) {
    const bounds = boundsOf(element, measure);
    const edge = rightEdge(element, measure);
    const container = ["block", "frame", "card", "ancestor_card"].includes(element.type);
    expect(container ? edge === undefined : Object.is(edge, bounds.right), name).toBe(true);
  }
  expect(
    Object.is(largestRightEdge(elements, measure), largestRightEdgeAsWritten(elements)),
    name,
  ).toBe(true);
}

describe("the bounds of some points, in one pass", () => {
  it("are the spreads' over any points, none, -0 and NaN included", () => {
    const coordinate = fc.oneof(
      fc.double(),
      fc.constantFrom(0, -0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
    );
    const points = fc.array(fc.tuple(coordinate, coordinate), { maxLength: 8 });
    fc.assert(
      fc.property(points, (some) => {
        expect(sameBounds(boundsOfPoints(some), boundsOfPointsAsWritten(some))).toBe(true);
      }),
      { numRuns: 5000 },
    );
  });
});

describe("the right edges, in one pass", () => {
  it("equal every element's bounds and the spread's largest over every fixture", () => {
    for (const name of manifestNames()) expectEdgesAlike(name, drawn(loadFile(name)));
  });

  it("equal them over the skeleton's 5,708 elements of 10 types", { timeout: 60_000 }, () => {
    const elements = skeletonElements();
    const types = new Map<string, number>();
    for (const { type } of elements) types.set(type, (types.get(type) ?? 0) + 1);
    expect(Object.fromEntries([...types].sort())).toEqual(SKELETON_TYPES);
    expectEdgesAlike("skeleton", elements);
  });

  it("is none for no element or only containers", () => {
    expect(largestRightEdge([], measure)).toBeUndefined();
    const block: DrawnElement = { type: "block", width: 10, height: 5 } as DrawnElement;
    expect(largestRightEdge([block], measure)).toBeUndefined();
  });
});

/** The skeleton's drawn elements by type (README, "Right edges in one pass"). */
const SKELETON_TYPES = {
  block: 1,
  boundary: 4253,
  card: 1,
  child: 705,
  label: 19,
  name: 2,
  region: 242,
  section_break: 242,
  symbol: 242,
  timeline: 1,
};
