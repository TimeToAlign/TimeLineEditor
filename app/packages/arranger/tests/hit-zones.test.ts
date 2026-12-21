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
import { skeletonText } from "../../core/tests/skeleton.ts";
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
 * ends, a quarter along and midway.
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

/** What the points tried around a tick hit in the oracle: its own zone, a later zone over it, nothing. */
interface Tally {
  readonly points: number;
  readonly own: number;
  readonly other: number;
}

/**
 * Compare the calculation with the oracle at every point tried around every
 * `every`th tick; the points tried, those the oracle gives to the tick's own
 * zone and those it gives to another (where zones overlap). A tick whose
 * zone's bounds meet no other zone's has 54 of its 88 points in its own zone
 * (9 of the 11 offsets across, 6 of the 8 along) and none in another.
 */
function compare(boundaries: readonly Entry[], every = 1): Tally {
  const zones = boundaries.map(oldZone);
  // The oracle's geometry needs straight, butt-capped ticks; a cap would widen the zone's ends.
  for (const zone of zones) expect(zone["stroke-linecap"]).toBeUndefined();
  // The points tried lie across a vertical tick.
  for (const zone of zones) expect(zone.x1).toBe(zone.x2);
  const bounds = zones.map(boundsOf);
  const found = zonesAtRest(boundaries);
  let points = 0;
  let own = 0;
  let other = 0;
  const mismatches: string[] = [];
  const unexpected: string[] = [];
  zones.forEach((zone, at) => {
    if (at % every !== 0) return;
    const index = Number(zone[SOURCE_ATTRIBUTE]);
    let mine = 0;
    let theirs = 0;
    for (const p of pointsAround(zone)) {
      points += 1;
      const expected = oracleAt(zones, p);
      if (expected === index) mine += 1;
      else if (expected !== null) theirs += 1;
      const actual = found.at({ x: p[0], y: p[1] });
      if (actual !== expected) mismatches.push(`${p}: ${actual} != ${expected}`);
    }
    const alone = bounds.every((other, at2) => at2 === at || !meet(bounds[at] as Bounds, other));
    if (alone && (mine !== 54 || theirs !== 0)) unexpected.push(`${index}: ${mine} ${theirs}`);
    own += mine;
    other += theirs;
  });
  expect(mismatches.slice(0, 5)).toEqual([]);
  expect(unexpected.slice(0, 5)).toEqual([]);
  return { points, own, other };
}

type Bounds = readonly [left: number, top: number, right: number, bottom: number];

/** A zone's bounds: the tick's ends, half the widened stroke left and right (ticks are vertical). */
function boundsOf(zone: Record<string, string>): Bounds {
  const half = Number(zone["stroke-width"]) / 2;
  const [x1, x2] = [Number(zone.x1), Number(zone.x2)];
  const [y1, y2] = [Number(zone.y1), Number(zone.y2)];
  return [Math.min(x1, x2) - half, Math.min(y1, y2), Math.max(x1, x2) + half, Math.max(y1, y2)];
}

/** Whether two bounds meet, the tried points' 0.001 beyond either included. */
function meet(a: Bounds, b: Bounds): boolean {
  const d = 1e-3;
  return a[0] - d <= b[2] && b[0] - d <= a[2] && a[1] - d <= b[3] && b[1] - d <= a[3];
}

/**
 * The points each fixture's overlapping zones move from their own tick to
 * another (README, "Boundary zones found by calculation", item 2): `own` the
 * points fewer than 54 per tick in its own zone, `other` those in a zone not
 * the tick's. Every other fixture's ticks lie apart.
 */
const SHARED: Readonly<Record<string, { own: number; other: number }>> = {
  // 32 and 130 on one abscissa, 130 from 0.5 above to 0.5 short of 32's end.
  "bundles/bundle_shared_parent": { own: 36, other: 54 },
  // The first two ticks 4.4329 apart, their zones overlapping by 0.5671.
  "flow/switched_card": { own: 12, other: 24 },
  "groups/switched_frame": { own: 12, other: 24 },
  "groups/virtual_member": { own: 12, other: 24 },
};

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
    const tally = compare(boundaries);
    const shared = SHARED[fixture] ?? { own: 0, other: 0 };
    expect(tally).toEqual({
      points: boundaries.length * 88,
      own: boundaries.length * 54 - shared.own,
      other: shared.other,
    });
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
    expect(boundaries.length).toBe(4253);
    expect(outside(boundaries, drawing.width, drawing.height)).toEqual([]);
    // Every 13th tick's points against every zone: the oracle scans all 4,253 zones per point.
    // Ticks of the four levels meet at one abscissa, so most points lie in several zones.
    expect(compare(boundaries, 13)).toEqual({
      points: Math.ceil(4253 / 13) * 88,
      own: 3972,
      other: 17670,
    });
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
    let own = 0;
    let other = 0;
    for (const [at, zone] of zones.entries()) {
      const m = matrixOf(at);
      for (const [x, y] of pointsAround(zone)) {
        const p: Pt = [(m[0] as number) * x + (m[4] as number), y + (m[5] as number)];
        const expected = oracleAt(zones, p, matrixOf);
        if (expected === Number(zone[SOURCE_ATTRIBUTE])) own += 1;
        else if (expected !== null) other += 1;
        expect(found.at({ x: p[0], y: p[1] })).toBe(expected);
      }
    }
    // The points scale with the motion's matrix: 54 of each tick's 88 in its zone, no zone over another.
    expect({ own, other }).toEqual({ own: 3 * 54, other: 0 });
  });

  // Points along the tick at its start, 0.001 before and after each dash's end and the tick's
  // end, and inside each gap. A point exactly on a dash's end lies on a line without area, where
  // float rounding decides in the browser as here, so none is tried there.
  it.each([
    // A dash of 3 from the tick's start, the gap from 3 to its end at 4.
    {
      dashes: "3 3",
      on: () => [0, 1e-3, 3 - 1e-3],
      off: (end: number) => [-1e-3, 3 + 1e-3, 3.5, end - 1e-3, end + 1e-3],
    },
    // An odd count, repeated to 1 2 1 1 2 1: dashes over [0, 1] and [3, 4], a gap between.
    {
      dashes: "1 2 1",
      on: (end: number) => [0, 1e-3, 1 - 1e-3, 3 + 1e-3, 3.5, end - 1e-3],
      off: (end: number) => [-1e-3, 1 + 1e-3, 2, 3 - 1e-3, end + 1e-3],
    },
  ])("equal the zone elements' hits along a tick dashed $dashes", ({ dashes, on, off }) => {
    const view = changed(viewOf({ id: A, fixture: "segment_line" }), {
      type: "set",
      changes: [
        {
          target: WORKSPACE,
          values: {
            graphical: {
              rules: [{ select: { element: "boundary" }, set: { "stroke-dasharray": dashes } }],
            },
          },
        },
      ],
    });
    const block = blockIn(view, A);
    const drawing = drawingOf(block, view.graphical, metrics);
    const boundaries = boundariesOf(entriesOf(block.manifest, drawing, descriptorsOf(drawing)));
    const zones = boundaries.map(oldZone);
    expect(zones.map((zone) => zone["stroke-dasharray"])).toEqual([dashes, dashes, dashes]);
    const found = zonesAtRest(boundaries);
    const answers: [number, number, number | null, number | null][] = [];
    let own = 0;
    for (const zone of zones) {
      const [x, y1, y2] = [Number(zone.x1), Number(zone.y1), Number(zone.y2)];
      // The tick is 4 long: its ends are written to 4 decimals, so their difference to 4 decimals.
      const end = Math.abs(y2 - y1);
      expect(Math.round(end * 1e4) / 1e4).toBe(4);
      const half = Number(zone["stroke-width"]) / 2;
      // Across: just outside, on and just inside either edge of the zone, and the tick's middle.
      const across = [-half - 1e-3, -half, -half + 1e-3, 0, half - 1e-3, half, half + 1e-3];
      for (const s of [...on(end), ...off(end)]) {
        for (const dx of across) {
          const p: Pt = [x + dx, y1 + Math.sign(y2 - y1) * s];
          const expected = oracleAt(zones, p);
          if (expected === Number(zone[SOURCE_ATTRIBUTE])) own += 1;
          answers.push([s, dx, found.at({ x: p[0], y: p[1] }), expected]);
        }
      }
    }
    expect(answers.filter(([, , actual, expected]) => actual !== expected)).toEqual([]);
    // Each point on a dash and inside the zone across it (5 of the 7 offsets) hits; none other.
    expect(own).toBe(3 * on(4).length * 5);
    expect(answers.filter(([, , , expected]) => expected !== null).length).toBe(own);
  });

  it("give the later of two overlapping zones the points they share", () => {
    const view = viewOf({ id: A, fixture: "flow/switched_card" });
    const block = blockIn(view, A);
    const drawing = drawingOf(block, view.graphical, metrics);
    const boundaries = boundariesOf(entriesOf(block.manifest, drawing, descriptorsOf(drawing)));
    const zones = boundaries.map(oldZone);
    // Two ticks 4.4329 apart, zones 5 wide: they overlap over x ∈ [203.6509, 204.218].
    expect(zones.map((zone) => [zone[SOURCE_ATTRIBUTE], zone.x1, zone["stroke-width"]])).toEqual([
      ["23", "201.718", "5"],
      ["24", "206.1509", "5"],
      ["25", "296.0353", "5"],
    ]);
    const found = zonesAtRest(boundaries);
    const y = 53.7812;
    for (const [x, index] of [
      [203.6, 23],
      [203.66, 24],
      [203.93, 24],
      [204.218, 24],
      [204.3, 24],
      [199.22, 23],
      [199.2, null],
    ] as const) {
      expect([x, oracleAt(zones, [x, y])]).toEqual([x, index]);
      expect([x, found.at({ x, y })]).toEqual([x, index]);
    }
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
