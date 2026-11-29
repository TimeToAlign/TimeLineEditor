/**
 * The budgets of "Show coordinates": a reading per pointer frame on the
 * fixture with the most lines, groups and ancestor cards, and one
 * timestamp read across the whole card of the synthetic edition skeleton
 * (core's `tests/skeleton.ts`, about 5,000 timelines). Derived in
 * `README.md` ("Show coordinates", Budget); run alone
 * (`vitest.budget.config.ts`), never in the default run.
 */

import {
  createView,
  DEFAULT_GRANULARITY,
  isLoadError,
  loadManifest,
  timestampAt,
  WORKSPACE,
} from "@timetoalign/tilie-core";
import { Rational } from "@timetoalign/tilie-core/numbers";
import { describe, expect, it } from "vitest";
import {
  SKELETON_PAGES,
  SKELETON_ROOT,
  SKELETON_TIMELINES,
  skeletonText,
} from "../../core/tests/skeleton.ts";
import { axesOf, crossSectionSpec, flagParts, readingAt } from "../src/coordinates.ts";
import type { Point } from "../src/gesture.ts";
import type { BlockNode } from "../src/node.ts";
import { project } from "../src/project.ts";
import { NOTHING_SELECTED } from "../src/selection.ts";
import { A, changed, metrics, viewOf } from "./support.ts";

/** The points of a sweep along each line: its ends and the points between, evenly spaced. */
const POINTS = 64;

/** The shortest of 5 runs after one warm-up, in milliseconds. */
function fastest(run: () => void): number {
  run();
  let best = Number.POSITIVE_INFINITY;
  for (let n = 0; n < 5; n += 1) {
    const start = performance.now();
    run();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

describe("Show coordinates on bundles/bundle_shared_parent", () => {
  it("reads a pointer frame within 0.15 ms", { timeout: 60_000 }, () => {
    const view = viewOf({ id: A, fixture: "bundles/bundle_shared_parent", x: 40, y: 80 });
    const nodes: BlockNode[] = project(view, NOTHING_SELECTED, [], metrics, null);
    const [node] = nodes;
    if (node === undefined) throw new Error("no node");
    const { drawing } = node.data;
    const points: Point[] = [...axesOf(drawing).values()].flatMap((axis) =>
      Array.from({ length: POINTS }, (_, k) => ({
        x: node.position.x + axis.xStart + ((axis.xEnd - axis.xStart) * k) / (POINTS - 1),
        y: node.position.y + axis.y,
      })),
    );
    const options = { zoom: 1, ratio: 2, granularity: DEFAULT_GRANULARITY };
    let read = 0;
    /** Every point read as a pointer frame reads it: the reading and its flag's rows. */
    const sweep = () => {
      read = 0;
      for (const point of points) {
        const reading = readingAt(nodes, point, options);
        if (reading === null) continue;
        read += flagParts(reading.pin).length > 0 ? 1 : 0;
      }
    };
    const frame = fastest(sweep) / points.length;
    console.info(
      `Show coordinates: ${axesOf(drawing).size} lines read, ${points.length} points, ` +
        `${read} read; a pointer frame ${frame.toFixed(4)} ms`,
    );
    expect(frame).toBeLessThan(0.15);
  });
});

/** The positions a timestamp is read at on the skeleton's root: `158k / 999` (its 158 pages), k from 0 to 999. */
const SKELETON_POSITIONS = 1000;
/** The parts the timestamps at those positions hold, all together. */
const SKELETON_PARTS = 4796;
/** The budget of one timestamp across the skeleton's card, in milliseconds. */
const SKELETON_TIMESTAMP_MS = 0.025;

describe("Show coordinates on the edition skeleton", () => {
  it(`reads a timestamp across the whole card within ${SKELETON_TIMESTAMP_MS} ms`, {
    timeout: 120_000,
  }, () => {
    const manifest = loadManifest(skeletonText());
    if (isLoadError(manifest)) throw new Error("the skeleton is refused");
    const block = { id: A, manifest, x: 40, y: 80 };
    const view = changed(createView(), { type: "add", into: WORKSPACE, block });
    const [node] = project(view, NOTHING_SELECTED, [], metrics, null);
    if (node === undefined) throw new Error("no node");
    const { drawing } = node.data;
    const root = [...axesOf(drawing)].find(([, axis]) => axis.timeline === SKELETON_ROOT);
    if (root === undefined) throw new Error("the root's line is not read");
    // The root's line: its card draws every timeline, so the spec holds all others as members.
    const spec = crossSectionSpec(manifest, A, drawing, root[0], DEFAULT_GRANULARITY);
    expect(spec.members).toHaveLength(SKELETON_TIMELINES - 1);
    const length = BigInt(SKELETON_PAGES);
    const positions = Array.from({ length: SKELETON_POSITIONS }, (_, k) =>
      Rational.fromParts(length * BigInt(k), BigInt(SKELETON_POSITIONS - 1)),
    );
    let parts = 0;
    const read = () => {
      parts = 0;
      for (const position of positions) parts += timestampAt(spec, position).parts.length;
    };
    const each = fastest(read) / SKELETON_POSITIONS;
    // Each timestamp holds the root's part and one per member crossed: a part and a page, and on
    // the pages holding accolades an accolade and a measure; 76 positions lie before page 12, 26
    // from page 154 on: 1,000 + 2 · 102 + 4 · 898.
    expect(parts).toBe(SKELETON_PARTS);
    console.info(
      `skeleton timestamp: ${spec.members.length} members, ${parts} parts over ` +
        `${SKELETON_POSITIONS} positions; one timestamp ${each.toFixed(4)} ms`,
    );
    expect(each).toBeLessThanOrEqual(SKELETON_TIMESTAMP_MS);
  });
});
