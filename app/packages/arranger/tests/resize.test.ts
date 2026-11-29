import type { Block, View } from "@timetoalign/tilie-core";
import {
  createView,
  idAddress,
  importedManifest,
  inBlock,
  WORKSPACE,
} from "@timetoalign/tilie-core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { keyedBox } from "../src/boxes.ts";
import { drawingOf } from "../src/drawing.ts";
import { GRID_FREE } from "../src/numbers.ts";
import { project } from "../src/project.ts";
import type { Handle, ResizeMode } from "../src/resize.ts";
import {
  blockStretchPlaces,
  Extents,
  handlesFor,
  kept,
  resize,
  resizeCommand,
  solve,
} from "../src/resize.ts";
import { NOTHING_SELECTED } from "../src/selection.ts";
import {
  A,
  blockIn,
  CHILD_MEMBER,
  changed,
  load,
  metrics,
  mixedPlain,
  placed as placedItem,
  splitSharedParent,
  viewOf,
  withGrid,
  withoutAncestorCards,
} from "./support.ts";

type Row = readonly [string, Handle, number, number, Partial<Block>];

function check(view: View, mode: ResizeMode, handle: Handle, dx: number, dy: number) {
  const block = blockIn(view, A);
  const { values } = resize(block, view.graphical, metrics, mode, handle, { dx, dy });
  const command = resizeCommand(block, values);
  // A resize that changes no stored value is no command: the block carries its values already.
  const after = command === null ? block : blockIn(changed(view, command), A);
  for (const [member, value] of Object.entries(values)) {
    expect(after[member as keyof Block]).toBe(value);
  }
  return values;
}

const bare = viewOf({ id: A, fixture: "bare", x: 40, y: 80 });
const nested = viewOf({ id: A, fixture: "nested", x: 40, y: 80 });
/** Three items at their default `y`, two gaps of the block's spacing between them. */
const ungrouped = viewOf({ id: A, fixture: "bundles/bundle_ungrouped", x: 40, y: 80 });
/** The view with block A's placement changed. */
function placed(view: View, values: Partial<Block>): View {
  return changed(view, { type: "set", changes: [{ target: { block: A }, values }] });
}

/**
 * corpus_audio_audio as the editor imports it (core's `importedManifest`: a manifest without
 * `graphical` gets its root's named timestamps `origin` and `length`, each drawing its
 * coordinate label), with every name hidden, so its wide end label `10 188 800 smp` sets the
 * block's width while its line is short.
 */
const audio = changed(
  changed(createView(), {
    type: "add",
    into: WORKSPACE,
    block: { id: A, manifest: importedManifest(load("corpus_audio_audio")), x: 40, y: 80 },
  }),
  {
    type: "set",
    changes: [
      {
        target: WORKSPACE,
        values: {
          graphical: { rules: [{ select: { element: "name" }, set: { display: "none" } }] },
        },
      },
    ],
  },
);

const views: { readonly [name: string]: View } = {
  bare,
  "bare, grid off": withGrid(bare, 8, false),
  "bare, scale 2": viewOf({ id: A, fixture: "bare", x: 40, y: 80, scale: 2 }),
  "bare, margin 15": placed(bare, { margin: 15 }),
  nested,
  ungrouped,
  "ungrouped, score at y 200": placedItem(ungrouped, A, "score", { y: 200 }),
  "ungrouped, height 499.31": placed(ungrouped, { height: 499.3125 }),
  "ungrouped, both requests": placed(ungrouped, { width: 1054.654296875, height: 499.3125 }),
  "audio, no names": audio,
  "audio, no names, length 8": placed(audio, { length: 8 }),
  "audio, no names, at the knee": placed(audio, { length: 22.90185546875 }),
  "bare, width 953.15": placed(bare, { width: 953.154296875 }),
  "bare, length 500, width 496.58": placed(bare, { length: 500, width: 496.5771484375 }),
  // Without `piece`'s ancestor card, as every view of a group below: the README derives the
  // block's width without it.
  "child member, width 600": placed(
    withoutAncestorCards(viewOf({ id: A, fixture: CHILD_MEMBER, x: 40, y: 80 })),
    { width: 600 },
  ),
};

describe("handlesFor", () => {
  it("offers the corners to scale and all eight otherwise", () => {
    expect(handlesFor("scale")).toEqual(["top-left", "top-right", "bottom-right", "bottom-left"]);
    const all = [
      "top-left",
      "top",
      "top-right",
      "right",
      "bottom-right",
      "bottom",
      "bottom-left",
      "left",
    ];
    expect(handlesFor("box")).toEqual(all);
    expect(handlesFor("stretch")).toEqual(all);
  });
});

describe("resize: box", () => {
  it.each<Row>([
    ["bare", "right", 20, 0, { width: 496.5771484375 }],
    ["bare", "right", -20, 0, { width: null }],
    ["bare", "left", -21, 0, { width: 497.5771484375, x: 19 }],
    ["bare", "left", 100, 0, { width: null, x: 40 }],
    ["bare", "bottom", 0, 10.5, { height: 77.87890625 }],
    ["bare", "top", 0, -16, { height: 83.37890625, y: 64 }],
    ["bare", "bottom-right", 20, 10.5, { width: 496.5771484375, height: 77.87890625 }],
    ["bare, grid off", "left", -21, 0, { width: 497.5771484375, x: 19 }],
  ])("%s %s by (%d, %d)", (name, handle, dx, dy, expected) => {
    expect(check(views[name] as View, "box", handle, dx, dy)).toStrictEqual(expected);
  });
});

describe("resize: scale", () => {
  it.each<Row>([
    ["bare", "bottom-right", 238.28857421875, 0, { scale: 1.5 }],
    ["bare", "top-left", -238.28857421875, 0, { scale: 1.5, x: -198.28857421875, y: 46.310546875 }],
    ["bare", "bottom-right", -440, -60, { scale: 0.125 }],
  ])("%s %s by (%d, %d)", (name, handle, dx, dy, expected) => {
    expect(check(views[name] as View, "scale", handle, dx, dy)).toStrictEqual(expected);
  });

  it("refuses an edge handle", () => {
    const block = blockIn(bare, A);
    expect(() =>
      resize(block, bare.graphical, metrics, "scale", "right", { dx: 1, dy: 0 }),
    ).toThrow(RangeError);
  });
});

describe("resize: stretch", () => {
  it.each<Row>([
    ["bare", "right", 20, 0, { length: 420 }],
    ["bare, scale 2", "right", 20, 0, { length: 410 }],
    ["bare", "left", -21, 0, { length: 421, x: 19 }],
    ["bare", "right", -500, 0, { length: 8 }],
    ["bare", "bottom", 0, 30, { margin: 15 }],
    ["bare", "top", 0, -30, { margin: 15, y: 50 }],
    ["bare, margin 15", "bottom", 0, -40, { margin: 0 }],
    ["bare", "bottom", 0, -40, { margin: 0 }],
    ["nested", "top", 0, -51, { margin: 25.5, y: 29 }],
    ["nested", "bottom-right", 400, 51, { length: 800, margin: 25.5 }],
    ["ungrouped", "bottom", 0, 32, { spacing: 24 }],
    ["ungrouped", "bottom", 0, 5, { spacing: 10.5 }],
    ["ungrouped", "top", 0, -32, { spacing: 24, y: 48 }],
    ["ungrouped", "bottom", 0, -16, { spacing: 0 }],
    ["ungrouped", "bottom", 0, -40, { spacing: 0 }],
    ["ungrouped", "bottom-right", 40, 32, { length: 440, spacing: 24 }],
    ["ungrouped, score at y 200", "bottom", 0, 50, { spacing: 190.1875 }],
    ["audio, no names", "right", -500, 0, { length: 22.90185546875 }],
    ["audio, no names, length 8", "right", 50, 0, { length: 72.90185546875 }],
    ["audio, no names, at the knee", "right", 100, 0, { length: 122.90185546875 }],
    ["bare, width 953.15", "right", 40, 0, { length: 420, width: 993.154296875 }],
    ["bare, width 953.15", "left", -42, 0, { length: 421, width: 995.154296875, x: -2 }],
    ["ungrouped, height 499.31", "bottom", 0, 32, { spacing: 16, height: 531.3125 }],
    ["ungrouped, height 499.31", "top", 0, -32, { spacing: 16, height: 531.3125, y: 48 }],
    [
      "ungrouped, both requests",
      "bottom-right",
      40,
      32,
      { length: 420, spacing: 16, width: 1094.654296875, height: 531.3125 },
    ],
    ["bare, length 500, width 496.58", "right", 20, 0, { length: 520, width: null }],
    ["child member, width 600", "right", 50, 0, { length: 446.134765625, width: 650 }],
  ])("%s %s by (%d, %d)", (name, handle, dx, dy, expected) => {
    expect(check(views[name] as View, "stretch", handle, dx, dy)).toStrictEqual(expected);
  });
});

describe("resize: stretch of a block of one item", () => {
  it("sets its margin, never its spacing, and nothing where the margin stays", () => {
    const block = blockIn(bare, A);
    const grown = resize(block, bare.graphical, metrics, "stretch", "bottom", { dx: 0, dy: 30 });
    expect(blockIn(changed(bare, resizeCommand(block, grown.values)), A)).toMatchObject({
      margin: 15,
      spacing: 8,
    });
    const floor = resize(block, bare.graphical, metrics, "stretch", "bottom", { dx: 0, dy: -40 });
    expect(resizeCommand(block, floor.values)).toBeNull();
  });
});

describe("kept", () => {
  it.each([
    [700, 553, 691.25, 875],
    [700, 553, 600, 759.49365234375],
    [700, 553, 553, 700],
    [553, 553, 600, null],
    [500, 553, 600, null],
    [null, 553, 600, null],
  ] as const)("keeps %s over %d in proportion at %d", (request, content, stretched, expected) => {
    expect(kept(request, content, stretched)).toBe(expected);
  });
});

describe("the shortening lock, through the block", () => {
  it("keeps a box request in proportion and shrinks the box again", () => {
    // `score` split into two roots (`splitSharedParent`), each hung on by one group: no root is
    // shared, so the items lie one under another, as before a shared root was drawn once.
    const shared = withoutAncestorCards(
      splitSharedParent(viewOf({ id: A, fixture: "bundles/bundle_shared_parent", x: 40, y: 80 })),
    );
    expect(check(shared, "box", "right", 585.39013671875, 0)).toStrictEqual({
      width: 1170.7802734375,
    });
    const boxed = placed(shared, { width: 1170.7802734375 });
    expect(check(boxed, "stretch", "right", 100, 0)).toStrictEqual({
      length: 450,
      width: 1270.7802734375,
    });
    const longer = placed(boxed, { length: 450, width: 1270.7802734375 });
    expect(check(longer, "stretch", "right", -200, 0)).toStrictEqual({
      length: 350,
      width: 1070.7802734375,
    });
  });
});

describe("resizeCommand", () => {
  it("sets the values on the block", () => {
    expect(resizeCommand(blockIn(bare, A), { width: 500 })).toEqual({
      type: "set",
      changes: [{ target: { block: A }, values: { width: 500 } }],
    });
  });

  it("is null when every value is the block's own", () => {
    const block = blockIn(bare, A);
    expect([
      resizeCommand(block, { width: null }),
      resizeCommand(block, { width: null, x: 40 }),
      resizeCommand(block, { length: 400, places: block.places }),
    ]).toEqual([null, null, null]);
  });
});

describe("resizing a block whose place origin lies inside it", () => {
  it("keeps the node's opposite edge, storing the place origin", () => {
    const wide = placedItem(withoutAncestorCards(mixedPlain()), A, "group_2", { width: 600 });
    const view = placedItem(wide, A, "annotations", { x: -30 });
    const [before] = project(view, NOTHING_SELECTED, [], metrics, null);
    expect(before?.data.drawing.origin).toEqual({ x: 38, y: 0 });
    expect([before?.position.x, before?.width]).toEqual([2, 654]);
    const block = blockIn(view, A);
    const { values } = resize(block, view.graphical, metrics, "box", "left", { dx: -21, dy: 0 });
    expect(values).toStrictEqual({ width: 675, x: 19 });
    const after = changed(view, resizeCommand(block, values));
    const [node] = project(after, NOTHING_SELECTED, [], metrics, null);
    expect(node?.position.x).toBe(-19);
    expect((node?.position.x ?? 0) + (node?.width ?? 0)).toBe(656);
  });
});

describe("blockStretchPlaces", () => {
  const places = {
    group_2: { x: 40, y: 200, width: 700 },
    annotations: { x: -30, length: 300 },
  };
  const block = { length: 400, places };

  it("scales the horizontal members by the lengths and keeps every other", () => {
    expect(blockStretchPlaces(block, 500)).toStrictEqual({
      group_2: { x: 50, y: 200, width: 875 },
      annotations: { x: -37.5, length: 375 },
    });
    expect(
      blockStretchPlaces(
        { ...block, places: { annotations: { x: 1, y: 1, height: 90, spacing: 2 } } },
        401,
      ),
    ).toStrictEqual({ annotations: { x: 1.00244140625, y: 1, height: 90, spacing: 2 } });
  });

  it("scales a member's card place like an item's", () => {
    const cards = { group_1: { x: 4, cards: { score: { width: 700, spacing: 2 } } } };
    expect(blockStretchPlaces({ length: 400, places: cards }, 500)).toStrictEqual({
      group_1: { x: 5, cards: { score: { width: 875, spacing: 2 } } },
    });
  });

  it("returns the block's own places when nothing changes", () => {
    expect(blockStretchPlaces(block, 400)).toBe(places);
    const none = {};
    expect(blockStretchPlaces({ ...block, places: none }, 800)).toBe(none);
  });
});

describe("stretching a block with placed items", () => {
  const view = placedItem(withoutAncestorCards(mixedPlain()), A, "group_2", {
    x: 40,
    y: 200,
    width: 700,
  });
  const block = blockIn(view, A);

  it("stretches the places with the content and keeps the margin's edge under the pointer", () => {
    expect(drawingOf(block, view.graphical, metrics).width).toBe(748);
    const { values } = resize(block, view.graphical, metrics, "stretch", "right", {
      dx: 74,
      dy: 0,
    });
    expect(values).toStrictEqual({
      length: 440,
      places: { group_2: { x: 44, y: 200, width: 770 } },
    });
    const command = resizeCommand(block, values);
    expect(command).toEqual({
      type: "set",
      changes: [
        { target: { block: A }, values: { length: 440 } },
        {
          target: inBlock(A, idAddress("group_2")),
          values: { place: { x: 44, y: 200, width: 770 } },
        },
      ],
    });
    const after = changed(view, command);
    const drawing = drawingOf(blockIn(after, A), after.graphical, metrics);
    expect(blockIn(after, A).x + drawing.width).toBe(862);
    expect(keyedBox(drawing, { item: "group_2" })?.item?.place).toMatchObject({
      x: 44,
      width: 770,
    });
  });
});

describe("solve", () => {
  /** The extent `max(10, 2x)`, recording every value it is evaluated at. */
  function counted() {
    const seen: number[] = [];
    const f = (x: number) => {
      seen.push(x);
      return { extent: Math.max(10, 2 * x) };
    };
    return { seen, f, extent: (result: { extent: number }) => result.extent };
  }

  it("finds the largest lattice value whose extent fits, with its result, each value once", () => {
    const { seen, f, extent } = counted();
    expect(solve(f, extent, 8, 30, 1)).toEqual({ value: 15, result: { extent: 30 } });
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("stops a shrink at the knee of a flat piece, never at the floor", () => {
    const { seen, f, extent } = counted();
    expect(solve(f, extent, 8, 4, 1)).toEqual({ value: 5, result: { extent: 10 } });
    expect(new Set(seen).size).toBe(seen.length);
  });

  /**
   * The search as it was before the secant steps: Newton from the start,
   * then `REACH` and bisection. The oracle the property compares with.
   */
  function bisecting<R>(
    f: (x: number) => R,
    extent: (result: R) => number,
    start: number,
    target: number,
    floor: number,
  ): { value: number; result: R } {
    const NOISE = 2 ** -30;
    const REACH = 2 ** 20;
    const results = new Map<number, R>();
    const evaluate = (x: number): R => {
      const found = results.get(x);
      if (found !== undefined) return found;
      const result = f(x);
      results.set(x, result);
      return result;
    };
    const at = (k: number) => extent(evaluate(k * GRID_FREE));
    const first = Math.ceil(floor / GRID_FREE);
    const goal = Math.max(target, at(first)) + NOISE;
    let lo = first;
    let hi = Number.POSITIVE_INFINITY;
    const probe = (k: number) => {
      if (k <= lo || k >= hi) return;
      if (at(k) <= goal) lo = k;
      else hi = k;
    };
    const begin = Math.max(first, Math.round(start / GRID_FREE));
    probe(begin);
    const slope = at(begin + 1) - at(begin);
    if (slope > 0) {
      const guess = Math.max(first, begin + Math.floor((goal - at(begin)) / slope));
      probe(guess);
      probe(guess + 1);
    }
    if (hi === Number.POSITIVE_INFINITY) {
      const far = lo + REACH / GRID_FREE;
      if (at(far) <= goal) return { value: start, result: evaluate(start) };
      hi = far;
    }
    while (hi - lo > 1) probe(Math.floor((lo + hi) / 2));
    return { value: lo * GRID_FREE, result: evaluate(lo * GRID_FREE) };
  }

  /**
   * A non-decreasing extent: at least `level`, growing from `base` by each
   * slope past its knee and by each jump at its place, as a stretched
   * block's width grows piece by piece.
   */
  const extents = fc
    .record({
      level: fc.integer({ min: 0, max: 500 }),
      base: fc.integer({ min: 0, max: 300 }),
      slopes: fc.array(
        fc.record({
          knee: fc.integer({ min: 0, max: 1000 }),
          slope: fc.integer({ min: 0, max: 40 }),
        }),
        { maxLength: 3 },
      ),
      jumps: fc.array(
        fc.record({ at: fc.integer({ min: 0, max: 1000 }), rise: fc.integer({ min: 0, max: 60 }) }),
        { maxLength: 3 },
      ),
    })
    .map(
      ({ level, base, slopes, jumps }) =>
        (x: number) =>
          Math.max(
            level,
            base +
              slopes.reduce(
                (sum, { knee, slope }) => sum + (Math.max(0, x - knee) * slope) / 8,
                0,
              ) +
              jumps.reduce((sum, { at, rise }) => sum + (x >= at ? rise : 0), 0),
          ),
    );

  it("finds what the bisecting search found on every non-decreasing extent, past a knee in far fewer evaluations", () => {
    fc.assert(
      fc.property(
        extents,
        fc.integer({ min: 1, max: 1000 }),
        fc.integer({ min: 0, max: 4000 }),
        fc.integer({ min: 0, max: 50 }),
        (width, start, target, floor) => {
          const f = (x: number) => ({ extent: width(x) });
          const extent = (result: { extent: number }) => result.extent;
          expect(solve(f, extent, start, target, floor)).toEqual(
            bisecting(f, extent, start, target, floor),
          );
        },
      ),
      { numRuns: 1000 },
    );
    // A concave start (slope 4 up to 410, then 1): the Newton guess falls short of the target,
    // where bisection then probes `REACH` and halves its way back over 2^31 lattice values.
    const counts = (search: typeof solve) => {
      let evaluations = 0;
      const f = (x: number) => {
        evaluations += 1;
        return x <= 410 ? 4 * x : 1640 + (x - 410);
      };
      const found = search(f, (value) => value, 400, 1700, 8);
      return { value: found.value, evaluations };
    };
    expect(counts(solve)).toEqual({ value: 470, evaluations: 6 });
    expect(counts(bisecting)).toEqual({ value: 470, evaluations: 37 });
  });

  it("finds what the bisecting search finds for every target of a gesture, the extents kept", () => {
    fc.assert(
      fc.property(
        extents,
        fc.integer({ min: 1, max: 1000 }),
        fc.array(fc.integer({ min: 0, max: 4000 }), { minLength: 1, maxLength: 5 }),
        fc.integer({ min: 0, max: 50 }),
        (width, start, targets, floor) => {
          const f = (x: number) => ({ extent: width(x) });
          const extent = (result: { extent: number }) => result.extent;
          const known = new Extents();
          for (const target of targets) {
            expect(solve(f, extent, start, target, floor, known)).toEqual(
              bisecting(f, extent, start, target, floor),
            );
          }
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("settles a later target on the piece of an earlier one in two evaluations", () => {
    // The concave start above: the first target settles 470 on the slope-1 piece; the next, 50
    // further, is the Newton step from 470 and its neighbour, which proves it.
    let evaluations = 0;
    const f = (x: number) => {
      evaluations += 1;
      return x <= 410 ? 4 * x : 1640 + (x - 410);
    };
    const known = new Extents();
    expect(solve(f, (value) => value, 400, 1700, 8, known).value).toBe(470);
    evaluations = 0;
    expect(solve(f, (value) => value, 400, 1750, 8, known).value).toBe(520);
    expect(evaluations).toBe(2);
    expect(known.size).toBe(8);
  });

  it("finds what the bisecting search finds for every later target once the kept extents shrink", () => {
    const saw = (x: number) => x - 200 * Math.floor(x / 300);
    const known = new Extents();
    const search = (target: number) =>
      solve(
        (x) => saw(x),
        (extent) => extent,
        50,
        target,
        8,
        known,
      );
    expect(search(500)).toEqual({ value: 1300, result: 500 });
    expect(known.monotone).toBe(false);
    for (const target of [90, 250, 420]) {
      expect(search(target)).toEqual(traced(bisecting, saw, 50, target, 8).found);
    }
  });

  /** Whether `pairs` of a value and its extent show a larger value with a smaller extent. */
  const shrinks = (pairs: readonly (readonly [number, number])[]) => {
    const sorted = [...pairs].sort(([a], [b]) => a - b);
    return sorted.some(([, extent], at) => at > 0 && (sorted[at - 1]?.[1] ?? extent) > extent);
  };

  /** `search` run on `width`, with every value it evaluated and the extent there. */
  const traced = (
    search: typeof solve,
    width: (x: number) => number,
    start: number,
    target: number,
    floor: number,
  ) => {
    const pairs: [number, number][] = [];
    const found = search(
      (x) => {
        pairs.push([x, width(x)]);
        return width(x);
      },
      (extent) => extent,
      start,
      target,
      floor,
    );
    return { found, pairs };
  };

  it("finds what the bisecting search finds once an evaluation shows the extent shrinking", () => {
    // Growing by 1 and falling by 200 at every multiple of 300: 500 is reached at 1,100 and again
    // at 1,300; the secant steps alone settle on 1,100, the bisecting search on 1,300.
    const saw = (x: number) => x - 200 * Math.floor(x / 300);
    const fast = traced(solve, saw, 50, 500, 8);
    expect(shrinks(fast.pairs)).toBe(true);
    expect(fast.found).toEqual({ value: 1300, result: 500 });
    expect(traced(bisecting, saw, 50, 500, 8).found).toEqual({ value: 1300, result: 500 });
    expect(new Set(fast.pairs.map(([x]) => x)).size).toBe(fast.pairs.length);
  });

  /** An extent that may shrink: as `extents`, with slopes and jumps of either sign. */
  const wavering = fc
    .record({
      base: fc.integer({ min: 0, max: 300 }),
      slopes: fc.array(
        fc.record({
          knee: fc.integer({ min: 0, max: 1000 }),
          slope: fc.integer({ min: -20, max: 40 }),
        }),
        { maxLength: 3 },
      ),
      jumps: fc.array(
        fc.record({
          at: fc.integer({ min: 0, max: 1000 }),
          rise: fc.integer({ min: -300, max: 60 }),
        }),
        { maxLength: 3 },
      ),
    })
    .map(
      ({ base, slopes, jumps }) =>
        (x: number) =>
          base +
          slopes.reduce((sum, { knee, slope }) => sum + (Math.max(0, x - knee) * slope) / 8, 0) +
          jumps.reduce((sum, { at, rise }) => sum + (x >= at ? rise : 0), 0),
    );

  it("finds what the bisecting search finds on every extent its evaluations show shrinking", () => {
    fc.assert(
      fc.property(
        wavering,
        fc.integer({ min: 1, max: 1000 }),
        fc.integer({ min: 0, max: 4000 }),
        fc.integer({ min: 0, max: 50 }),
        (width, start, target, floor) => {
          const { found, pairs } = traced(solve, width, start, target, floor);
          expect(new Set(pairs.map(([x]) => x)).size).toBe(pairs.length);
          if (shrinks(pairs)) {
            expect(found).toEqual(traced(bisecting, width, start, target, floor).found);
          }
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("leaves the start where the extent never grows past the target", () => {
    expect(
      solve(
        () => 5,
        (extent) => extent,
        7.3,
        100,
        1,
      ),
    ).toEqual({ value: 7.3, result: 5 });
  });
});
