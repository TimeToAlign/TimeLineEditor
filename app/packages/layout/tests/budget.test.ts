/**
 * The layout's timing budgets on the synthetic edition skeleton (core's
 * `tests/skeleton.ts`, about 5,000 timelines): a first `draw` and a redraw
 * at another length; and 400 groups on one root of 4,238 children (`shared-root.ts`), in
 * `vertical` and in the default arrangement. Derived in `README.md` ("Budgets"); run alone
 * (`vitest.budget.config.ts`), never in the default run.
 */

import { isLoadError, loadManifest, type Manifest } from "@timetoalign/tilie-core";
import { describe, expect, it } from "vitest";
import { SKELETON_TIMELINES, skeletonText } from "../../core/tests/skeleton.ts";
import { DEFAULT_LAYER, DEFAULT_PLACEMENT, draw, manifestLayer } from "../src/index.ts";
import { sharedRoot } from "./shared-root.ts";
import { metrics } from "./support.ts";

/** How many runs each figure takes the shortest of, after one warm-up run. */
const RUNS = 5;

/** The skeleton read as the editor reads a file: a new manifest object on each call. */
function skeleton(): Manifest {
  const loaded = loadManifest(skeletonText());
  if (isLoadError(loaded)) throw new Error(`the skeleton is refused: ${JSON.stringify(loaded)}`);
  return loaded;
}

/** `manifest` drawn at `length` with the default layer and its own, as a block of it is drawn. */
function drawAt(manifest: Manifest, length: number) {
  return draw(
    manifest,
    { ...DEFAULT_PLACEMENT, length },
    [DEFAULT_LAYER, manifestLayer(manifest)],
    metrics,
  );
}

/** The shortest of `RUNS` runs of `run(n)` after a warm-up run `run(0)`, in milliseconds. */
function fastest(run: (n: number) => void): number {
  run(0);
  let best = Number.POSITIVE_INFINITY;
  for (let n = 1; n <= RUNS; n += 1) {
    const start = performance.now();
    run(n);
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

/** The elements the skeleton's drawing holds at the default length. */
const SKELETON_ELEMENTS = 5708;

/** The budgets, in milliseconds. */
const DRAW_MS = 750;
const REDRAW_MS = 150;

describe("budgets on the edition skeleton", () => {
  it(`draws the skeleton within ${DRAW_MS} ms and again at another length within ${REDRAW_MS} ms`, {
    timeout: 120_000,
  }, () => {
    // A first draw: a manifest never drawn before, so nothing kept for it is read.
    const manifests = Array.from({ length: RUNS + 1 }, skeleton);
    expect(manifests[0]?.timelines[0]?.children?.length).toBe(3);
    let elements = 0;
    const first = fastest((n) => {
      elements = drawAt(manifests[n] as Manifest, DEFAULT_PLACEMENT.length).elements.length;
    });
    // A redraw: the manifest drawn already, each run at a length not drawn before.
    const held = manifests[0] as Manifest;
    const redraw = fastest((n) => {
      drawAt(held, DEFAULT_PLACEMENT.length + 37 * (n + 1));
    });
    // The subject is the drawing the README derives: 5,708 drawn elements.
    expect(elements).toBe(SKELETON_ELEMENTS);
    console.info(
      `skeleton of ${SKELETON_TIMELINES} timelines, ${elements} drawn elements: ` +
        `draw ${first.toFixed(1)} ms, redraw at another length ${redraw.toFixed(1)} ms`,
    );
    expect.soft(first, `draw took ${first} ms`).toBeLessThanOrEqual(DRAW_MS);
    expect.soft(redraw, `a redraw took ${redraw} ms`).toBeLessThanOrEqual(REDRAW_MS);
  });
});

/** The budget of each drawing of 400 groups on one root, in milliseconds. */
const SHARED_ROOT_MS = 2_000;

describe("budgets on a root shared by 400 groups", () => {
  it(`draws 400 groups on a root of 4,238 children within ${SHARED_ROOT_MS} ms, vertical and by default`, {
    timeout: 300_000,
  }, () => {
    // One run each: on code drawing the root behind every group, one vertical draw took a minute.
    const manifest = sharedRoot(400, 4238, "ordinals");
    const layers = [DEFAULT_LAYER, manifestLayer(manifest)];
    const timed = (placement: typeof DEFAULT_PLACEMENT): number => {
      const start = performance.now();
      draw(manifest, placement, layers, metrics);
      return performance.now() - start;
    };
    const vertical = timed({
      ...DEFAULT_PLACEMENT,
      arrangement: { direction: "vertical", order: [] },
    });
    const arranged = timed(DEFAULT_PLACEMENT);
    console.info(
      `400 groups on a root of 4,238 children: vertical ${vertical.toFixed(1)} ms, ` +
        `default arrangement ${arranged.toFixed(1)} ms`,
    );
    expect.soft(vertical, `vertical took ${vertical} ms`).toBeLessThanOrEqual(SHARED_ROOT_MS);
    expect
      .soft(arranged, `the default arrangement took ${arranged} ms`)
      .toBeLessThanOrEqual(SHARED_ROOT_MS);
  });
});
