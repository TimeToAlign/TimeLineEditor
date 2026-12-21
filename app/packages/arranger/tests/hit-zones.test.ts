// @vitest-environment jsdom

/**
 * Where a boundary is hit (README, "Boundary zones found by calculation"): the
 * zone `BoundaryZones` finds under a point equals the zone the browser hit when
 * every boundary had an element of its own (the oracle: each zone's attributes
 * as that element carried them, its stroke outline as a polygon, the last in
 * drawing order on top), on every fixture and on the edition skeleton, at rest
 * and moved; and a pointer target resolves to that zone exactly where the zone
 * lay above it.
 */

import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { createView, isLoadError, loadManifest, WORKSPACE } from "@timetoalign/tilie-core";
import type { CanvasSource } from "@timetoalign/tilie-writers";
import { attributeText, descriptorsOf, drawingOf } from "@timetoalign/tilie-writers";
import { SCHEMA_VERSION } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import { SKELETON_TIMELINES, skeletonText } from "../../core/tests/skeleton.ts";
import { affineOf, BoundaryZones } from "../src/blockShapes.ts";
import type { Entry } from "../src/entries.svelte.ts";
import { entriesOf } from "../src/entries.svelte.ts";
import { drawn, SOURCE_ATTRIBUTE, sourceAt, zoneOver } from "../src/gesture.ts";
import { A, blockIn, changed, metrics, viewOf } from "./support.ts";

const fixturesDir = path.join(
  path.dirname(createRequire(import.meta.url).resolve("@timetoalign/timetoshare/package.json")),
  "fixtures",
  SCHEMA_VERSION,
);

/** Every manifest fixture by its path below the fixtures directory, without the minimal twins. */
const FIXTURES = ["", "groups/", "bundles/", "flow/"].flatMap((prefix) =>
  readdirSync(path.join(fixturesDir, prefix))
    .filter((name) => name.endsWith(".yaml") && !name.endsWith(".minimal.yaml"))
    .map((name) => `${prefix}${name.slice(0, -5)}`)
    .sort(),
);

// The oracle: the zone element each boundary had, and the browser's hit test of it.

/** The attributes of a boundary's zone element as it was rendered: a copy of the tick, unpainted, 4 wider. */
function oldZone(entry: Entry): Record<string, string> {
  const zone: Record<string, string> = {};
  for (const [name, value] of Object.entries(entry.attributes)) {
    if (!["data-id", "data-facet", "data-part", "stroke"].includes(name)) zone[name] = value;
  }
  zone.stroke = "transparent";
  zone["stroke-width"] = attributeText(Number(entry.attributes["stroke-width"] ?? 1) + 4);
  zone["pointer-events"] = "stroke";
  zone[SOURCE_ATTRIBUTE] = String(entry.index);
  return zone;
}

type Pt = readonly [number, number];

/** Whether `p` lies in the convex polygon `corners` (either winding), its edges included. */
function inConvex(corners: readonly Pt[], p: Pt): boolean {
  let sign = 0;
  for (let i = 0; i < corners.length; i += 1) {
    const [ax, ay] = corners[i] as Pt;
    const [bx, by] = corners[(i + 1) % corners.length] as Pt;
    const cross = (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax);
    if (cross === 0) continue;
    const side = Math.sign(cross);
    if (sign === 0) sign = side;
    else if (side !== sign) return false;
  }
  return true;
}

/**
 * The outline a butt-capped stroke of width `width` draws along `from`→`to`:
 * one rectangle per dash (the whole segment for a solid stroke), each mapped
 * through `matrix`.
 */
function strokeOutlines(
  zone: Record<string, string>,
  matrix: readonly number[],
): readonly (readonly Pt[])[] {
  const x1 = Number(zone.x1);
  const y1 = Number(zone.y1);
  const x2 = Number(zone.x2);
  const y2 = Number(zone.y2);
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length === 0) return [];
  const half = Number(zone["stroke-width"]) / 2;
  const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
  const [nx, ny] = [-uy * half, ux * half];
  const pieces: [number, number][] = [];
  const dashes = (zone["stroke-dasharray"] ?? "none")
    .split(/[\s,]+/)
    .filter((part) => part !== "" && part !== "none")
    .map(Number);
  const pattern = dashes.length % 2 === 0 ? dashes : [...dashes, ...dashes];
  const period = pattern.reduce((sum, value) => sum + value, 0);
  if (pattern.length === 0 || period === 0 || pattern.some((value) => value < 0)) {
    pieces.push([0, length]);
  } else {
    for (let start = 0, at = 0; start <= length; at += 1) {
      const dash = pattern[at % pattern.length] as number;
      if (at % 2 === 0) pieces.push([start, Math.min(start + dash, length)]);
      start += dash;
    }
  }
  const [a, b, c, d, e, f] = matrix as [number, number, number, number, number, number];
  const map = ([x, y]: Pt): Pt => [a * x + c * y + e, b * x + d * y + f];
  return pieces.map(([s, t]) =>
    [
      [x1 + ux * s + nx, y1 + uy * s + ny],
      [x1 + ux * t + nx, y1 + uy * t + ny],
      [x1 + ux * t - nx, y1 + uy * t - ny],
      [x1 + ux * s - nx, y1 + uy * s - ny],
    ].map((corner) => map(corner as unknown as Pt)),
  );
}

const IDENTITY = [1, 0, 0, 1, 0, 0] as const;

/** The source index the topmost zone element holding `p` named: zones scanned from the last drawn. */
function oracleAt(
  zones: readonly Record<string, string>[],
  p: Pt,
  matrixOf: (at: number) => readonly number[] = () => IDENTITY,
): number | null {
  for (let at = zones.length - 1; at >= 0; at -= 1) {
    const zone = zones[at] as Record<string, string>;
    if (strokeOutlines(zone, matrixOf(at)).some((outline) => inConvex(outline, p))) {
      return Number(zone[SOURCE_ATTRIBUTE]);
    }
  }
  return null;
}

/**
 * The points tried around a tick: across it inside, on and just outside the
 * widened stroke's edges and the tick's own, along it at and just past both
 * ends and midway, and at the midpoints between neighbouring ticks.
 */
function pointsAround(zone: Record<string, string>): Pt[] {
  const x = Number(zone.x1);
  const y1 = Number(zone.y1);
  const y2 = Number(zone.y2);
  const half = Number(zone["stroke-width"]) / 2;
  const own = Number(zone["stroke-width"]) / 2 - 2;
  const d = 1e-3;
  const xs = [
    -half - d,
    -half,
    -half + d,
    -own - d,
    -own,
    0,
    own,
    own + d,
    half - d,
    half,
    half + d,
  ];
  const ys = [y1 - d, y1, y1 + d, (y1 + y2) / 2, y2 - d, y2, y2 + d, (3 * y1 + y2) / 4];
  return xs.flatMap((dx) => ys.map((y): Pt => [x + dx, y]));
}

/** A block's boundary entries, in drawing order, as `BlockNode` hands them to `BoundaryZones`. */
function boundariesOf(entries: readonly Entry[]): Entry[] {
  return entries.filter((entry) => entry.role === "boundary");
}

function zonesAtRest(boundaries: readonly Entry[]): BoundaryZones {
  return new BoundaryZones(
    boundaries,
    () => false,
    () => false,
    () => undefined,
  );
}

/** Compare the calculation with the oracle at every point tried; the number of points that hit a zone. */
function compare(boundaries: readonly Entry[], every = 1): { points: number; hits: number } {
  const zones = boundaries.map(oldZone);
  // The oracle's geometry needs straight, butt-capped ticks; a cap would widen the zone's ends.
  for (const zone of zones) expect(zone["stroke-linecap"]).toBeUndefined();
  const found = zonesAtRest(boundaries);
  let points = 0;
  let hits = 0;
  const mismatches: string[] = [];
  zones.forEach((zone, at) => {
    if (at % every !== 0) return;
    for (const p of pointsAround(zone)) {
      points += 1;
      const expected = oracleAt(zones, p);
      if (expected !== null) hits += 1;
      const actual = found.at({ x: p[0], y: p[1] });
      if (actual !== expected) mismatches.push(`${p}: ${actual} != ${expected}`);
    }
  });
  expect(mismatches.slice(0, 5)).toEqual([]);
  return { points, hits };
}

/**
 * The zones reaching outside the drawing's own rectangle: there a zone element lay over whatever
 * the page drew beside the block (the `<svg>` lets its content overflow), which the calculation,
 * asked only for targets inside the `<svg>`, would not find.
 */
function outside(boundaries: readonly Entry[], width: number, height: number): string[] {
  return boundaries.map(oldZone).flatMap((zone) => {
    const half = Number(zone["stroke-width"]) / 2;
    const xs = [Number(zone.x1), Number(zone.x2)];
    const ys = [Number(zone.y1), Number(zone.y2)];
    const inside =
      Math.min(...xs) - half >= 0 &&
      Math.max(...xs) + half <= width &&
      Math.min(...ys) >= 0 &&
      Math.max(...ys) <= height;
    return inside ? [] : [`${zone[SOURCE_ATTRIBUTE]} ${xs} ${ys}`];
  });
}

describe("boundary zones found by calculation", () => {
  it.each(FIXTURES)("equal the zone elements' hits around every boundary of %s", (fixture) => {
    const view = viewOf({ id: A, fixture });
    const block = blockIn(view, A);
    const drawing = drawingOf(block, view.graphical, metrics);
    const entries = entriesOf(block.manifest, drawing, descriptorsOf(drawing));
    const boundaries = boundariesOf(entries);
    expect(outside(boundaries, drawing.width, drawing.height)).toEqual([]);
    const { points, hits } = compare(boundaries);
    expect(points).toBe(boundaries.length * 88);
    if (boundaries.length > 0) expect(hits).toBeGreaterThan(0);
  });

  it("equal the zone elements' hits on the edition skeleton", { timeout: 300_000 }, () => {
    const manifest = loadManifest(skeletonText());
    if (isLoadError(manifest)) throw new Error("the skeleton is refused");
    const view = changed(createView(), {
      type: "add",
      into: WORKSPACE,
      block: { id: A, manifest, x: 40, y: 80 },
    });
    const block = blockIn(view, A);
    const drawing = drawingOf(block, view.graphical, metrics);
    const entries = entriesOf(block.manifest, drawing, descriptorsOf(drawing));
    const boundaries = boundariesOf(entries);
    expect(SKELETON_TIMELINES).toBeGreaterThan(0);
    expect(boundaries.length).toBe(4253);
    expect(outside(boundaries, drawing.width, drawing.height)).toEqual([]);
    // Every 13th tick's points against every zone: the oracle scans all 4,253 zones per point.
    const { points } = compare(boundaries, 13);
    expect(points).toBe(Math.ceil(4253 / 13) * 88);
  });

  it("equal the zone elements' hits while a motion moves them", () => {
    const view = viewOf({ id: A, fixture: "segment_line" });
    const block = blockIn(view, A);
    const drawing = drawingOf(block, view.graphical, metrics);
    const boundaries = boundariesOf(entriesOf(block.manifest, drawing, descriptorsOf(drawing)));
    expect(boundaries.length).toBe(3);
    const transforms = ["matrix(1.5 0 0 1 -40 0)", "translate(12.5 3)", undefined];
    const zones = boundaries.map(oldZone);
    const found = new BoundaryZones(
      boundaries,
      () => false,
      () => true,
      (entry) => transforms[boundaries.indexOf(entry)],
    );
    const matrixOf = (at: number) => {
      const transform = transforms[at];
      return transform === undefined ? IDENTITY : (affineOf(transform) as readonly number[]);
    };
    expect(matrixOf(0)).toEqual([1.5, 0, 0, 1, -40, 0]);
    expect(matrixOf(1)).toEqual([1, 0, 0, 1, 12.5, 3]);
    let hits = 0;
    for (const [at, zone] of zones.entries()) {
      const m = matrixOf(at);
      for (const [x, y] of pointsAround(zone)) {
        const p: Pt = [(m[0] as number) * x + (m[4] as number), y + (m[5] as number)];
        const expected = oracleAt(zones, p, matrixOf);
        if (expected !== null) hits += 1;
        expect(found.at({ x: p[0], y: p[1] })).toBe(expected);
      }
    }
    expect(hits).toBeGreaterThan(0);
  });
});

describe("a pointer target resolved with the zones", () => {
  const SVG = "http://www.w3.org/2000/svg";
  const sources = ["below", "boundary", "raised"].map(
    (name) => ({ type: "element", address: { id: name } }) as unknown as CanvasSource,
  );

  /** A holder drawing a below element (0) and a raised one (2), a zone of source 1 over x ∈ [10, 20]. */
  function holder() {
    const svg = document.createElementNS(SVG, "svg");
    const below = document.createElementNS(SVG, "rect");
    below.setAttribute(SOURCE_ATTRIBUTE, "0");
    const raised = document.createElementNS(SVG, "rect");
    raised.setAttribute(SOURCE_ATTRIBUTE, "2");
    const mark = document.createElementNS(SVG, "rect");
    svg.append(below, raised, mark);
    const zones = {
      above: (index: number) => index >= 2,
      at: (point: { x: number }) => (point.x >= 10 && point.x <= 20 ? 1 : null),
    };
    drawn(sources, zones)(svg);
    return { svg, below, raised, mark };
  }

  it("is the zone over the holder itself and over an element drawn before it", () => {
    const { svg, below } = holder();
    expect(sourceAt(svg, { x: 15, y: 0 })).toBe(sources[1]);
    expect(sourceAt(below, { x: 15, y: 0 })).toBe(sources[1]);
    expect(zoneOver(below, { x: 15, y: 0 })).toBe(true);
  });

  it("is the element itself outside the zones, above them, and without a point", () => {
    const { svg, below, raised, mark } = holder();
    expect(sourceAt(svg, { x: 25, y: 0 })).toBeNull();
    expect(sourceAt(below, { x: 25, y: 0 })).toBe(sources[0]);
    expect(sourceAt(raised, { x: 15, y: 0 })).toBe(sources[2]);
    expect(sourceAt(below)).toBe(sources[0]);
    expect(sourceAt(svg)).toBeNull();
    // An element naming no source (a mark) is nothing, zone or not; so is the holder's own gesture element.
    expect(sourceAt(mark, { x: 15, y: 0 })).toBeNull();
    expect(zoneOver(svg, { x: 15, y: 0 })).toBe(false);
    expect(zoneOver(raised, { x: 15, y: 0 })).toBe(false);
    expect(zoneOver(below, { x: 25, y: 0 })).toBe(false);
  });
});
