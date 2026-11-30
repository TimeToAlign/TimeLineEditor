/**
 * Arrangements (`docs/drawing.md` in TimeToShare, sections 1, 8.5, 8.6 and
 * 8.8, Drawn once): packing, a block one under another in its item order,
 * side by side with every root drawn once behind the row, and the fallback.
 */

import {
  type ItemArrangement,
  isLoadError,
  loadManifest,
  type Manifest,
} from "@timetoalign/tilie-core";
import { dumps, withFileIds } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import { packed } from "../src/arrangement.ts";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  type DrawnBox,
  draw,
  manifestLayer,
  type Placement,
} from "../src/index.ts";
import { nth } from "../src/traversal.ts";
import { edit, loadFile, metrics, set, withItemOrder, withStacks } from "./support.ts";

/** A bundle fixture drawn under the defaults with `placement`'s members over the default ones. */
function drawn(name: string, placement: Partial<Placement> = {}): Drawing {
  return drawnManifest(loadFile(`bundles/${name}`), placement);
}

/** A manifest drawn under the defaults with `placement`'s members over the default ones. */
function drawnManifest(manifest: Manifest, placement: Partial<Placement> = {}): Drawing {
  return draw(
    manifest,
    { ...DEFAULT_PLACEMENT, ...placement },
    [DEFAULT_LAYER, manifestLayer(manifest)],
    metrics,
  );
}

const STORED = ["page", "group_3", "group_1", "group_2"];
const arranged = (direction: ItemArrangement["direction"]) => ({
  arrangement: { direction, order: STORED },
});

/** The item records (frames and block-held cards) in record order. */
const itemBoxes = (drawing: Drawing): DrawnBox[] =>
  drawing.boxes.filter((box) => box.item !== undefined);

/**
 * The one card of the root `id` drawn behind its groups: where two or more hang on it, its box
 * contains every frame of the groups it names after the first, from its top to its bottom, and
 * reaches the first one's bottom (it starts at the first frame's top, or at its own top where the
 * card of another root drawn once behind those groups lies higher); one group's card lies behind
 * its frame as it would without an arrangement.
 */
const spansItsGroups = (drawing: Drawing, id: string): DrawnBox => {
  const cards = drawing.boxes.filter((box) => box.ancestor !== undefined && box.key?.member === id);
  expect(cards).toHaveLength(1);
  const card = nth(cards, 0);
  const groups = card.ancestor?.groups ?? [];
  (groups.length < 2 ? [] : groups).forEach((group, index) => {
    const frame = drawing.boxes.find((box) => box.item !== undefined && box.key?.item === group);
    if (frame === undefined) throw new Error(`no frame ${group}`);
    if (index > 0) expect(card.y).toBeLessThanOrEqual(frame.y);
    expect(card.y + card.height).toBeGreaterThanOrEqual(frame.y + frame.height);
  });
  return card;
};

/** The top of the record of the item `id`. */
const itemTop = (drawing: Drawing, id: string): number => {
  const frame = drawing.boxes.find((box) => box.item !== undefined && box.key?.item === id);
  if (frame === undefined) throw new Error(`no frame ${id}`);
  return frame.y;
};

describe("packing", () => {
  const sizes = [
    { width: 10, height: 5 },
    { width: 20, height: 15 },
    { width: 5, height: 8 },
    { width: 7, height: 3 },
    { width: 12, height: 9 },
  ];
  const start = { x: 1, y: 1 };
  it("one under another", () => {
    expect(packed(sizes, { direction: "vertical", gap: 2, start })).toEqual([
      { x: 1, y: 1 },
      { x: 1, y: 8 },
      { x: 1, y: 25 },
      { x: 1, y: 35 },
      { x: 1, y: 40 },
    ]);
  });
  it("side by side", () => {
    expect(packed(sizes, { direction: "horizontal", gap: 2, start })).toEqual([
      { x: 1, y: 1 },
      { x: 13, y: 1 },
      { x: 35, y: 1 },
      { x: 42, y: 1 },
      { x: 51, y: 1 },
    ]);
  });
  it("five contents in a matrix of two columns", () => {
    expect(packed(sizes, { direction: "matrix", gap: 2, start, columns: 2 })).toEqual([
      { x: 1, y: 1 },
      { x: 15, y: 1 },
      { x: 1, y: 18 },
      { x: 15, y: 18 },
      { x: 1, y: 28 },
    ]);
  });
  it("refuses a matrix without a positive whole number of columns, packs nothing to nothing", () => {
    expect(() => packed(sizes, { direction: "matrix", gap: 2, start, columns: 0 })).toThrow(
      RangeError,
    );
    expect(() => packed(sizes, { direction: "matrix", gap: 2, start, columns: 1.5 })).toThrow(
      RangeError,
    );
    expect(packed([], { direction: "horizontal", gap: 2, start })).toEqual([]);
  });
});

describe("vertical, in columns", () => {
  const drawing = drawn("bundle_arranged_roots", {
    ...arranged("vertical"),
    places: { group_1: { x: 500, y: 300 } },
  });
  /** The `x` at which the drawn line of `id` in the card behind `group` starts, and where it ends. */
  const lineOf = (id: string, group: string) => {
    const axis = drawing.axes.find(
      (each) => each.address.id === id && each.ancestor?.group === group,
    );
    if (axis === undefined) throw new Error(`no line of ${id} behind ${group}`);
    return axis;
  };
  /** Where the line of the member `id` starts in its frame. */
  const memberStart = (id: string) =>
    drawing.axes.find((each) => each.address.id === id && each.ancestor === undefined)?.xStart;
  it("stands page alone at its default place and the groups in one column below it", () => {
    const items = itemBoxes(drawing);
    expect(items.map((box) => box.key?.item)).toEqual(STORED);
    // A card of `score` reaches left of `P` and the block grows to the left (section 8.8, No room):
    // page at `P` in place coordinates, the leftmost card or item at the block's `P`.
    expect(nth(items, 0).x).toBe(8 + drawing.origin.x);
    const lefts = drawing.boxes
      .filter((box) => box.item !== undefined || box.ancestor !== undefined)
      .map((box) => box.x);
    expect(Math.min(...lefts)).toBe(8);
    expect(nth(items, 0).y).toBe(28.8046875);
    expect(items[2]?.item?.stated).toEqual({ x: 500, y: 300 });
    expect(drawing.origin.y).toBe(0);
  });
  it("states the columns and draws score once, session once behind the frames hanging on it", () => {
    expect(drawing.arrangement).toEqual({
      direction: "vertical",
      columns: [["page"], ["group_3", "group_1", "group_2"]],
      roots: ["score"],
    });
    const cards = drawing.boxes.filter((box) => box.ancestor !== undefined);
    expect(
      cards.map((box) => [box.key?.member, box.ancestor?.group, box.ancestor?.groups]),
    ).toEqual([
      ["score", "group_3", ["group_3", "group_1", "group_2"]],
      ["session", "group_3", ["group_3", "group_1"]],
    ]);
    // `score`'s card, whose line lies higher, starts at Recapitulation's top; `session`'s at its own
    // top, below `score`'s line, so that it hides none of it.
    const score = spansItsGroups(drawing, "score");
    const session = spansItsGroups(drawing, "session");
    expect(score.y).toBe(itemTop(drawing, "group_3"));
    expect(session.y).toBeGreaterThan(score.y);
  });
  it("draws session and the takes at one scale, 400 / 60 a second, from one start", () => {
    // `session` is the one root of seconds; its frames cover 0.0–30.0 and 100.0–130.0, 60 seconds.
    // Its one card, behind Recapitulation and Exposition, draws it whole from `X0`.
    const X0 = lineOf("session", "group_3").xStart;
    expect([lineOf("session", "group_3").xStart, lineOf("session", "group_3").xEnd]).toEqual([
      X0,
      X0 + 400 * (130 / 60),
    ]);
    // Each group where its first anchor on `session`, its take, starts: its take 200 long.
    expect(memberStart("take_a")).toBe(X0);
    expect(memberStart("take_b")).toBe(X0 + 400 * (100 / 60));
    for (const take of ["take_a", "take_b"]) {
      const line = drawing.axes.find(
        (each) => each.address.id === take && each.ancestor === undefined,
      );
      expect(line?.xEnd).toBe((line?.xStart ?? Number.NaN) + 200);
    }
    // Development hangs on no root of seconds but on `score`, drawn once at `L` from `X0`: its
    // development, 16 quarters into the 48 of `score`, starts where it lies on that card.
    expect(lineOf("score", "group_3").xStart).toBe(X0);
    expect(memberStart("development")).toBe(X0 + 400 * (16 / 48));
  });
  it("lays the one card of session behind both its frames, on the first one's line of it", () => {
    const cardLines = new Set(
      drawing.axes
        .filter((each) => each.address.id === "session" && each.ancestor !== undefined)
        .map((each) => each.line),
    );
    const ancestorLines = new Set(
      drawing.elements
        .filter((each) => each.type === "ancestor" && each.address.id === "session")
        .map((each) => ("y" in each ? each.y : Number.NaN)),
    );
    // Each frame keeps its faded line of `session`; the one card lies on the first frame's.
    expect(ancestorLines.size).toBe(2);
    expect(cardLines).toEqual(new Set([Math.min(...ancestorLines)]));
  });
});

describe("vertical, one scale for the roots", () => {
  // Four roots of seconds: A (100) holds `a1` 0–10 and `a2` 40–50, B (25) `b1` 2–7, C (80) `c1`
  // 10–20 and `c2` 50–60, D (60) `d1` 5–15 and `d2` 30–40, each excerpt the one member of a group:
  // A, C and D are shared, B has one group hanging on it.
  const tracks = (mode?: string) =>
    builtManifest(
      [
        seconds("A", 100, { children: [seconds("a1", 10, at(0)), seconds("a2", 10, at(40))] }),
        seconds("B", 25, { children: [seconds("b1", 5, at(2))] }),
        seconds("C", 80, { children: [seconds("c1", 10, at(10)), seconds("c2", 10, at(50))] }),
        seconds("D", 60, { children: [seconds("d1", 10, at(5)), seconds("d2", 10, at(30))] }),
      ],
      { GA1: ["a1"], GA2: ["a2"], GB: ["b1"], GC1: ["c1"], GC2: ["c2"], GD1: ["d1"], GD2: ["d2"] },
      mode === undefined
        ? []
        : [{ select: { element: "ancestor_card" }, set: { "elision-mode": mode } }],
    );
  const vertical = { arrangement: { direction: "vertical" as const, order: [] } };
  const whole = drawnManifest(tracks(), vertical);
  const cut = drawnManifest(tracks("auto"), vertical);
  const linesOf = (drawing: Drawing, id: string) =>
    drawing.axes.filter((each) => each.address.id === id && each.ancestor !== undefined);
  const memberLine = (drawing: Drawing, id: string) => {
    const found = drawing.axes.find(
      (each) => each.address.id === id && each.ancestor === undefined,
    );
    if (found === undefined) throw new Error(`no line of ${id}`);
    return found;
  };
  const excerpts = { a1: [0, 10], a2: [40, 10], b1: [2, 5], c1: [10, 10], c2: [50, 10] } as const;
  const more = { d1: [5, 10], d2: [30, 10] } as const;
  const all = { ...excerpts, ...more };

  it("states one column for each root and draws no root once", () => {
    for (const drawing of [whole, cut]) {
      expect(drawing.arrangement).toEqual({
        direction: "vertical",
        columns: [["GA1", "GA2"], ["GB"], ["GC1", "GC2"], ["GD1", "GD2"]],
        roots: [],
      });
    }
  });
  it("custom: draws every root whole at 20 canvas units a second, every line from one start", () => {
    // Each of A, C and D has 20 seconds covered, B 5: 400 / 20 = 20 a second.
    const X0 = nth(linesOf(whole, "A"), 0).xStart;
    const lengths = { A: 100, B: 25, C: 80, D: 60 };
    for (const [id, length] of Object.entries(lengths)) {
      const lines = linesOf(whole, id);
      // Every root one card, behind both groups of A, C and D, behind B's one group.
      expect(lines).toHaveLength(1);
      for (const line of lines) expect([line.xStart, line.xEnd]).toEqual([X0, X0 + 20 * length]);
    }
    // `X0` is the least start at which no card and no frame lies left of `P`.
    const lefts = whole.boxes
      .filter((box) => box.item !== undefined || box.ancestor !== undefined)
      .map((box) => box.x);
    expect(Math.min(...lefts)).toBe(8);
  });
  it("custom: stands every frame over its stretch, its excerpt at the one scale", () => {
    const X0 = nth(linesOf(whole, "A"), 0).xStart;
    for (const [id, [offset, length]] of Object.entries(all)) {
      const line = memberLine(whole, id);
      expect([line.xStart, line.xEnd]).toEqual([X0 + 20 * offset, X0 + 20 * offset + 20 * length]);
    }
  });
  it("lays every root's one card behind all its frames, on the first one's line of it", () => {
    for (const drawing of [whole, cut]) {
      for (const id of ["A", "B", "C", "D"]) {
        // One card behind every frame of the root, its line at the first frame's faded line of it.
        const cardLines = new Set(linesOf(drawing, id).map((each) => each.line));
        const ancestorLines = new Set(
          drawing.elements
            .filter((each) => each.type === "ancestor" && each.address.id === id)
            .map((each) => ("y" in each ? each.y : Number.NaN)),
        );
        expect(ancestorLines.size).toBe(id === "B" ? 1 : 2);
        expect(cardLines).toEqual(new Set([Math.min(...ancestorLines)]));
        expect(spansItsGroups(drawing, id).ancestor?.groups).toHaveLength(id === "B" ? 1 : 2);
      }
    }
  });
  it("auto: cuts each root between and beyond its stretches, at the same scale", () => {
    // Every free stretch of a root is cut whole (8 canvas units hold no whole unit beyond a span's
    // end at 20 a second), each gap 32 wide: the root's visible pieces, from its start `X0`.
    const X0 = nth(linesOf(cut, "A"), 0).xStart;
    const pieces: Record<string, readonly (readonly [number, number])[]> = {
      // A: 0–10, gap 10–40, 40–50, gap 50–100.
      A: [
        [0, 200],
        [232, 432],
      ],
      // B: gap 0–2, 2–7, gap 7–25.
      B: [[32, 132]],
      // C: gap 0–10, 10–20, gap 20–50, 50–60, gap 60–80.
      C: [
        [32, 232],
        [264, 464],
      ],
      // D: gap 0–5, 5–15, gap 15–30, 30–40, gap 40–60.
      D: [
        [32, 232],
        [264, 464],
      ],
    };
    for (const [id, expected] of Object.entries(pieces)) {
      const lines = linesOf(cut, id);
      const groups = [...new Set(lines.map((each) => each.ancestor?.group))];
      expect(groups).toHaveLength(1);
      for (const group of groups) {
        expect(
          lines
            .filter((each) => each.ancestor?.group === group)
            .map((each) => [each.xStart, each.xEnd]),
        ).toEqual(expected.map(([from, to]) => [X0 + from, X0 + to]));
      }
    }
    // Every excerpt keeps its 20 a second and lies over its visible stretch.
    const startsAt = { a1: 0, a2: 232, b1: 32, c1: 32, c2: 264, d1: 32, d2: 264 };
    for (const [id, [, length]] of Object.entries(all)) {
      const line = memberLine(cut, id);
      const start = X0 + startsAt[id as keyof typeof startsAt];
      expect([line.xStart, line.xEnd]).toEqual([start, start + 20 * length]);
    }
  });
  /** `manifest` with the stored card elisions `[timeline, start, end]`, in seconds. */
  const withElisions = (
    manifest: Manifest,
    elisions: readonly (readonly [string, number, number])[],
  ): Manifest =>
    ({
      ...manifest,
      graphical: {
        ...manifest.graphical,
        elisions: elisions.map(([timeline, start, end], index) => ({
          id: `stored_${index}`,
          timeline,
          start: [start, 1],
          end: [end, 1],
          display: ["ellipsis"],
        })),
      },
    }) as Manifest;
  const piecesOf = (drawing: Drawing, id: string) =>
    linesOf(drawing, id).map((each) => [each.ancestor?.group, each.xStart, each.xEnd]);

  it("lays a frame hanging on no root of seconds at the one scale too", () => {
    const value = tracks();
    const S = { id: "S", unit: "seconds", number_type: "fraction", length: [30, 1] };
    const built = builtManifest([...value.timelines, S], {
      GA1: ["a1"],
      GA2: ["a2"],
      GB: ["b1"],
      GC1: ["c1"],
      GC2: ["c2"],
      GD1: ["d1"],
      GD2: ["d2"],
      GS: ["S"],
    });
    const drawing = drawnManifest(withStacks(built, [["GA1", "GS"]]), vertical);
    const line = memberLine(drawing, "S");
    expect(line.xEnd - line.xStart).toBe(20 * 30);
    for (const id of ["A", "B", "C", "D"])
      expect(piecesOf(drawing, id)).toEqual(piecesOf(whole, id));
  });
  it("custom and auto: cut a root exactly at its stored card elision, the rest as before", () => {
    const stored = [["A", 60, 90]] as const;
    const custom = drawnManifest(withElisions(tracks(), stored), vertical);
    const auto = drawnManifest(withElisions(tracks("auto"), stored), vertical);
    for (const drawing of [custom, auto]) {
      const X0 = nth(linesOf(drawing, "A"), 0).xStart;
      for (const group of ["GA1"]) {
        expect(
          piecesOf(drawing, "A")
            .filter(([each]) => each === group)
            .map(([, from, to]) => [from, to]),
        ).toEqual([
          [X0, X0 + 1200],
          [X0 + 1232, X0 + 1432],
        ]);
      }
      expect(memberLine(drawing, "a1").xStart).toBe(X0);
      expect(memberLine(drawing, "a2").xStart).toBe(X0 + 800);
    }
    for (const id of ["B", "C", "D"]) {
      expect(piecesOf(custom, id)).toEqual(piecesOf(whole, id));
      expect(piecesOf(auto, id)).toEqual(piecesOf(cut, id));
    }
  });
  it("custom over the derived cuts stored draws what auto derives", () => {
    const derived = [
      ["A", 10, 40],
      ["A", 50, 100],
      ["B", 0, 2],
      ["B", 7, 25],
      ["C", 0, 10],
      ["C", 20, 50],
      ["C", 60, 80],
      ["D", 0, 5],
      ["D", 15, 30],
      ["D", 40, 60],
    ] as const;
    const kept = drawnManifest(withElisions(tracks("custom"), derived), vertical);
    for (const id of ["A", "B", "C", "D"]) expect(piecesOf(kept, id)).toEqual(piecesOf(cut, id));
    for (const id of Object.keys(all)) {
      const [a, b] = [memberLine(kept, id), memberLine(cut, id)];
      expect([a.xStart, a.xEnd]).toEqual([b.xStart, b.xEnd]);
    }
  });
});

describe("horizontal, the worked example of section 8.8", () => {
  const drawing = drawn("bundle_arranged_roots", arranged("horizontal"));
  it("states the row and the roots", () => {
    expect(drawing.arrangement).toEqual({
      direction: "horizontal",
      columns: [["page"], ["group_1"], ["group_2"], ["group_3"]],
      roots: ["score", "session"],
    });
  });
  it("packs the row and pads the cards", () => {
    const items = itemBoxes(drawing);
    expect(items.map((box) => [box.key?.item, box.x, box.y, box.height])).toEqual([
      ["page", 8, 28.8046875, 49.37890625],
      ["group_1", 623.39013671875, 28.8046875, 232.94140625],
      ["group_2", 1238.7802734375, 28.8046875, 157.5625],
      ["group_3", 1854.17041015625, 28.8046875, 232.94140625],
    ]);
    const card = (item: string, member: string) =>
      drawing.boxes.find((box) => box.key?.item === item && box.key.member === member)?.y;
    expect(card("group_1", "take_a")).toBe(186.3671875);
    expect(card("group_3", "take_b")).toBe(186.3671875);
    expect([drawing.width, drawing.height]).toEqual([2429.560546875, 283.72265625]);
    expect(drawing.origin).toEqual({ x: 0, y: 0 });
  });
  it("draws each root once, behind the first group hanging on it", () => {
    const cards = drawing.boxes.filter((box) => box.ancestor !== undefined);
    expect(cards.map((box) => [box.x, box.y, box.width, box.height, box.ancestor])).toEqual([
      [
        451.322265625,
        46.53515625,
        1947.517333984375,
        73.85546875,
        { group: "group_1", member: "exposition", groups: ["group_1", "group_2", "group_3"] },
      ],
      [
        525.13720703125,
        189.76953125,
        1873.42333984375,
        83.953125,
        { group: "group_1", member: "take_a", groups: ["group_1", "group_3"] },
      ],
    ]);
    expect(drawing.elements.filter((element) => element.type === "ancestor_card")).toHaveLength(2);
  });
  it("draws the root in runs, with seams and a gap between the anchors", () => {
    const runs = (id: string) =>
      drawing.axes
        .filter((axis) => axis.ancestor !== undefined && axis.address.id === id)
        .map((axis) => [axis.line, axis.xStart, axis.xEnd, String(axis.start), String(axis.end)]);
    expect(runs("score")).toEqual([
      [105.98828125, 750.7802734375, 1150.7802734375, "0", "16"],
      [105.98828125, 1366.17041015625, 1766.17041015625, "16", "32"],
      [105.98828125, 1981.560546875, 2381.560546875, "32", "48"],
    ]);
    expect(runs("exposition").map((run) => run[2])).toEqual([1150.7802734375]);
    expect(runs("development").map((run) => run[1])).toEqual([1366.17041015625]);
    expect(runs("session")).toEqual([
      [238.74609375, 750.7802734375, 1190.7802734375, "0", "33"],
      [238.74609375, 1234.8938802083335, 2381.560546875, "44", "130"],
    ]);
    const gaps = drawing.elisions
      .filter((exposure) => exposure.kind === "ancestor_card")
      .map((exposure) =>
        exposure.gaps.map((gap) => [gap.origin, gap.start, gap.end, gap.x1, gap.x2]),
      );
    expect(gaps).toEqual([[], [["arrangement", 33, 44, 1190.7802734375, 1234.8938802083335]]]);
    // A seam draws nothing, and `score`'s line runs whole across both.
    expect(
      drawing.elements.filter(
        (element) => element.type === "elision" && element.address.id === "score",
      ),
    ).toEqual([]);
    const lines = drawing.elements.flatMap((element) =>
      element.type === "timeline" && element.address.id === "score"
        ? [[element.xs, element.xe, element.cuts]]
        : [],
    );
    expect(lines).toEqual([[750.7802734375, 2381.560546875, []]]);
    const ellipses = drawing.elements.filter((element) => element.type === "ellipsis");
    expect(ellipses.map((each) => (each.type === "ellipsis" ? [each.x, each.y] : []))).toEqual([
      [1212.8370768229167, 231.74609375],
    ]);
    // Its name label, centred just below it (section 6.6).
    const label = drawing.elements.find(
      (element) => element.type === "label" && element.address.id === "session",
    );
    expect(label?.type === "label" && [label.x, label.baseline, label.text]).toEqual([
      1212.8370768229167,
      244.10009765625,
      "Session",
    ]);
  });
});

describe("a column (section 8.8, Columns)", () => {
  const byDefault = drawn("bundle_arranged_conflict");
  it("draws bundle_arranged_conflict alike with the arrangement null and horizontal", () => {
    expect(byDefault).toEqual(
      drawn("bundle_arranged_conflict", { arrangement: { direction: "horizontal", order: [] } }),
    );
    expect(byDefault.arrangement).toEqual({
      direction: "horizontal",
      columns: [["group_1", "group_2"]],
      roots: ["score"],
    });
  });
  it("stands Theme B where Theme A's run puts 8, the spacing below it", () => {
    const [a, b] = itemBoxes(byDefault) as [DrawnBox, DrawnBox];
    expect([a.key?.item, b.key?.item]).toEqual(["group_1", "group_2"]);
    expect(b.x).toBe(a.x + 200);
    expect(b.width).toBe(a.width);
    const [card, kept] = byDefault.boxes.filter((box) => box.ancestor !== undefined);
    expect(card?.ancestor).toEqual({
      group: "group_1",
      member: "theme_a",
      groups: ["group_1", "group_2"],
    });
    // Theme B stands below the column's anchor and keeps its own card of `score` behind its frame,
    // aligned to `theme_b`; that card rises above Theme B's frame, so Theme B lies lower than the
    // spacing below Theme A: the card's top lies the spacing below Theme A's bottom.
    expect(kept?.ancestor).toEqual({ group: "group_2", member: "theme_b", groups: ["group_2"] });
    expect(kept?.y).toBe(a.y + a.height + 8);
    // Both cards are `score` laid out alike behind frames of one length, scale and `x0`: each rises
    // as far above its frame.
    expect(b.y - (kept?.y ?? Number.NaN)).toBe(a.y - (card?.y ?? Number.NaN));
    // `score`'s line runs on Theme A's run to `xr`, Theme B's right edge, and an end gap leaves
    // out 24 to 32 from `xr` to `xr + 32`.
    const xr = b.x + b.width;
    const gaps = byDefault.elements.flatMap((element) =>
      element.type === "elision" && element.address.id === "score"
        ? [[element.x1, element.x2]]
        : [],
    );
    expect(gaps).toEqual([[xr, xr + 32]]);
  });
});

describe("a refused horizontal arrangement", () => {
  // The stretches order the groups in a cycle: on `R` "G1" comes first, on `S` "G2".
  const value = {
    timetoshare: "0.2.0",
    name: "Cycle",
    timelines: ["R", "S"].map((root) => ({
      id: root,
      unit: "quarters",
      number_type: "fraction",
      length: [40, 1],
      children: [`${root.toLowerCase()}1`, `${root.toLowerCase()}2`].map((id, index) => ({
        id,
        unit: "quarters",
        number_type: "fraction",
        length: [10, 1],
        offset: [(root === "R") === (index === 0) ? 0 : 20, 1],
      })),
    })),
    groups: [
      { id: "G1", members: ["r1", "s1"] },
      { id: "G2", members: ["r2", "s2"] },
    ],
  };
  const cycle = loadManifest(dumps(withFileIds(value)));
  if (isLoadError(cycle)) throw new Error(JSON.stringify(cycle.problems));
  it("is drawn one under another in columns and states the conflict", () => {
    const refused = drawnManifest(cycle);
    expect(refused.arrangement).toEqual({
      direction: "horizontal",
      columns: [["G1", "G2"]],
      roots: ["R", "S"],
      refused: {
        groups: ["G1", "G2"],
        roots: ["R", "S"],
        reason: 'on "R" "G1" comes first, on "S" "G2"',
      },
    });
    // Asked side by side and refused, it is drawn as asked one under another, at one scale; the
    // arrangement `null` draws its refused structure one under another at its frames' scales.
    const { arrangement, ...rest } = drawnManifest(cycle, {
      arrangement: { direction: "horizontal", order: [] },
    });
    expect(arrangement).toEqual({ ...refused.arrangement, columns: [["G1", "G2"]] });
    const { arrangement: stacked, ...vertical } = drawnManifest(cycle, {
      arrangement: { direction: "vertical", order: [] },
    });
    expect(stacked).toEqual({ direction: "vertical", columns: [["G1", "G2"]], roots: ["R", "S"] });
    expect(rest).toEqual(vertical);
  });
});

describe("horizontal, nothing hanging on a root", () => {
  it("stands the items side by side at the first item's default top", () => {
    const row = drawn("bundle_ungrouped", {
      arrangement: { direction: "horizontal", order: ["score", "pages"] },
    });
    expect(row.arrangement).toEqual({
      direction: "horizontal",
      columns: [["score"], ["pages"], ["recording"]],
      roots: [],
    });
    expect(itemBoxes(row).map((box) => [box.key, box.x, box.y, box.width])).toEqual([
      [{ item: "score" }, 8, 28.8046875, 509.3271484375],
      [{ item: "pages" }, 565.3271484375, 28.8046875, 509.3271484375],
      [{ item: "recording" }, 1122.654296875, 28.8046875, 509.3271484375],
    ]);
    expect(row.boxes.filter((box) => box.ancestor !== undefined)).toEqual([]);
    expect([row.width, row.height]).toEqual([1641.9814453125, 120.7265625]);
  });
});

describe("horizontal, the manifest's item order behind a stored order", () => {
  it("lets the stored order lead, the item left out following the manifest's order", () => {
    const manifest = withItemOrder(loadFile("bundles/bundle_ungrouped"), "sketches", ["recording"]);
    const row = drawnManifest(manifest, {
      arrangement: { direction: "horizontal", order: ["score"] },
    });
    expect(row.arrangement).toEqual({
      direction: "horizontal",
      columns: [["score"], ["recording"], ["pages"]],
      roots: [],
    });
    expect(itemBoxes(row).map((box) => [box.key, box.x, box.y, box.width])).toEqual([
      [{ item: "score" }, 8, 28.8046875, 509.3271484375],
      [{ item: "recording" }, 565.3271484375, 28.8046875, 509.3271484375],
      [{ item: "pages" }, 1122.654296875, 28.8046875, 509.3271484375],
    ]);
    expect([row.width, row.height]).toEqual([1641.9814453125, 120.7265625]);
  });
});

describe("horizontal, a shared root running on past its last frame (section 8.8)", () => {
  // The worked example's variant: `session` 160.0 seconds long runs on 30.0 past the end 130.0 of
  // `take_b`, the last stretch. Right of Recapitulation's frame, whose right edge `xr` is
  // 2421.560546875, `XO(t)` = `xr + (t − 130.0) × 400 / 30.0`: `s` = 130.0, since 131.0 lies more
  // than 8 right of `xr`, and `XO(160.0) − XO(130.0)` = 400 > 32, so an end gap leaves out 130.0
  // to 160.0, 32 wide from `xr`.
  const manifest = edit("bundles/bundle_arranged_roots", set("session", { length: 160.0 }));
  const drawing = drawnManifest(manifest, arranged("horizontal"));
  const xr = 2421.560546875;

  it("cuts an end gap 32 wide at the frame's right edge, its ellipsis at its middle", () => {
    const gaps = drawing.elisions
      .filter((exposure) => exposure.kind === "ancestor_card")
      .map((exposure) =>
        exposure.gaps.map((gap) => [gap.origin, gap.start, gap.end, gap.x1, gap.x2, gap.drawn]),
      );
    expect(gaps).toEqual([
      [],
      [
        ["arrangement", 33, 44, 1190.7802734375, 1234.8938802083335, 44.113606770833485],
        ["arrangement", 130, 160, xr, xr + 32, 32],
      ],
    ]);
    const ellipses = drawing.elements.filter((element) => element.type === "ellipsis");
    expect(ellipses.map((each) => (each.type === "ellipsis" ? each.x : null))).toEqual([
      1212.8370768229167, 2437.560546875,
    ]);
    const labels = drawing.elements.flatMap((element) =>
      element.type === "label" && element.address.id === "session"
        ? [[element.x, element.text]]
        : [],
    );
    expect(labels).toEqual([
      [1212.8370768229167, "Session"],
      [2437.560546875, "Session"],
    ]);
  });

  it("ends the root's line at the gap's right edge, at most 40 right of the frame", () => {
    const lines = drawing.elements.flatMap((element) =>
      element.type === "timeline" && element.address.id === "session"
        ? [[element.xs, element.xe, element.y]]
        : [],
    );
    expect(lines).toEqual([[750.7802734375, 2453.560546875, 238.74609375]]);
    expect(2453.560546875 - xr).toBe(32);
    // Its arrowhead's tip at 2462.560546875 and `K` beyond: the card's right edge.
    const card = drawing.boxes.find((box) => box.ancestor?.member === "take_a");
    expect(card === undefined ? null : [card.x, card.x + card.width]).toEqual([
      525.13720703125, 2470.560546875,
    ]);
    expect([drawing.width, drawing.height]).toEqual([2480.560546875, 283.72265625]);
  });
});

/** A child `[id, offset, length]` of a root, in quarters. */
type Child = readonly [string, number, number];

/**
 * A bundle of the shape of op. 2 no. 1 (fractions of quarters): `track_1` (100) holds three
 * excerpts, each the one member of a group of its own ("A 1" to "A 3"), and `track_2` (100) two,
 * the first starting 30 in ("D 1", "D 2"); `piece` (40) holds the member of "C" alone, a root that
 * one group hangs on; "B" holds a root and hangs on nothing. In name order the row is "A 1", "A 2",
 * "A 3", "B", "C", "D 1", "D 2".
 */
function opusShaped(): Manifest {
  const pair = (value: number) => [value, 1];
  const timeline = (id: string, name: string, length: number, extra: object = {}) => ({
    id,
    name,
    unit: "quarters",
    number_type: "fraction",
    length: pair(length),
    ...extra,
  });
  const root = (id: string, name: string, length: number, children: readonly Child[]) =>
    timeline(id, name, length, {
      children: children.map(([child, offset, span]) =>
        timeline(child, child, span, { offset: pair(offset) }),
      ),
    });
  const groups: [string, string, string][] = [
    ["g_d2", "D 2", "t2_b"],
    ["g_a2", "A 2", "t1_b"],
    ["g_c", "C", "p_a"],
    ["g_a1", "A 1", "t1_a"],
    ["g_b", "B", "loose"],
    ["g_d1", "D 1", "t2_a"],
    ["g_a3", "A 3", "t1_c"],
  ];
  const value = {
    timetoshare: "0.2.0",
    name: "Bundle",
    timelines: [
      root("track_1", "Track 1", 100, [
        ["t1_a", 0, 10],
        ["t1_b", 20, 10],
        ["t1_c", 40, 10],
      ]),
      root("track_2", "Track 2", 100, [
        ["t2_a", 30, 10],
        ["t2_b", 60, 10],
      ]),
      root("piece", "Piece", 40, [["p_a", 10, 10]]),
      timeline("loose", "Loose", 10),
    ],
    groups: groups.map(([id, name, member]) => ({ id, name, members: [member] })),
  };
  const manifest = loadManifest(dumps(withFileIds(value)));
  if (isLoadError(manifest)) throw new Error(JSON.stringify(manifest.problems));
  return manifest;
}

describe("horizontal, shared roots on one line, a root of one group behind its frame", () => {
  const manifest = opusShaped();
  const ROW = ["g_a1", "g_a2", "g_a3", "g_b", "g_c", "g_d1", "g_d2"];
  const drawing = drawnManifest(manifest, { arrangement: { direction: "horizontal", order: [] } });
  const items = itemBoxes(drawing);
  const itemOf = (id: string) => {
    const found = items.find((box) => box.key?.item === id);
    if (found === undefined) throw new Error(`no item ${id}`);
    return found;
  };
  const cards = drawing.boxes.filter((box) => box.ancestor !== undefined);

  it("takes the row in name order and draws the two shared roots once", () => {
    expect(drawing.arrangement).toEqual({
      direction: "horizontal",
      columns: ROW.map((id) => [id]),
      roots: ["track_1", "track_2"],
    });
    expect(items.map((box) => box.key?.item)).toEqual(ROW);
    expect(cards.map((box) => [box.key?.member, box.ancestor])).toEqual([
      ["track_1", { group: "g_a1", member: "t1_a", groups: ["g_a1", "g_a2", "g_a3"] }],
      ["track_2", { group: "g_d1", member: "t2_a", groups: ["g_d1", "g_d2"] }],
      ["piece", { group: "g_c", member: "p_a", groups: ["g_c"] }],
    ]);
  });

  it("packs the row by the row extents, a root of one group widening its frame's", () => {
    // Each item's row extent: its frame, and the ancestor card of `piece` behind "C" where it lies
    // beyond the frame; each extent starts the row gap 48 right of where the previous one ends.
    const extent = (id: string) => {
      const frame = itemOf(id);
      const own = cards.filter(
        (box) => box.ancestor?.groups.length === 1 && box.ancestor.group === id,
      );
      return [
        Math.min(frame.x, ...own.map((box) => box.x)),
        Math.max(frame.x + frame.width, ...own.map((box) => box.x + box.width)),
      ] as const;
    };
    for (const [index, id] of ROW.slice(1).entries()) {
      const [, previousEnd] = extent(nth(ROW, index));
      expect(extent(id)[0], id).toBe(previousEnd + 48);
    }
    const piece = cards.find((box) => box.key?.member === "piece");
    expect(extent("g_c")).toEqual([piece?.x, (piece?.x ?? 0) + (piece?.width ?? 0)]);
    // The once card of `track_1` reaches left of the first frame, so the row is packed again from
    // the right of `P` by as much: its left edge lies at `P`.
    expect(cards.find((box) => box.key?.member === "track_1")?.x).toBe(8);
    expect(items.map((box) => box.x)).toEqual([
      108.19189453125, 677.65185546875, 1247.11181640625, 1816.57177734375, 2831.30419921875,
      4217.76416015625, 4787.22412109375,
    ]);
  });

  it("keeps the ancestor card of a root one group hangs on where it lies unarranged", () => {
    const plain = drawnManifest(manifest);
    const relative = (of: Drawing) => {
      const frame = itemBoxes(of).find((box) => box.key?.item === "g_c");
      const card = of.boxes.find((box) => box.key?.item === "g_c" && box.key.member === "piece");
      if (frame === undefined || card === undefined) throw new Error("no card behind C");
      return [card.x - frame.x, card.y - frame.y, card.width, card.height];
    };
    expect(relative(drawing)).toEqual(relative(plain));
    expect(relative(drawing)).toEqual([-445.2724609375, 24.20703125, 1783.732421875, 43.40234375]);
  });

  it("puts both shared roots on the highest line, each group hanging from it", () => {
    const rootLines = drawing.elements.flatMap((element) =>
      element.type === "timeline" && ["track_1", "track_2"].includes(element.address.id ?? "")
        ? [[element.address.id, element.y]]
        : [],
    );
    expect(rootLines).toEqual([
      ["track_1", 82.01171875],
      ["track_2", 82.01171875],
    ]);
    // In every frame hanging on a shared root, its ancestor line lies on the root's line.
    const ancestorLines = drawing.elements.flatMap((element) =>
      element.type === "ancestor" && element.address.id?.startsWith("track_") === true
        ? [element.y]
        : [],
    );
    expect(ancestorLines).toEqual(Array(5).fill(82.01171875));
    // Every item at the first item's default top: those hanging on a shared root as high as those
    // hanging on none.
    expect(new Set(items.map((box) => box.y))).toEqual(new Set([28.8046875]));
  });

  it("cuts each shared root at most 40 beyond its outer frames", () => {
    const outer = drawing.elisions
      .filter((exposure) => exposure.kind === "ancestor_card" && exposure.drawn === "once")
      .map((exposure) =>
        exposure.gaps
          .filter((gap) => gap.origin === "arrangement")
          .map((gap) => [String(gap.start), String(gap.end), gap.x1, gap.x2]),
      );
    const left = (id: string) => itemOf(id).x;
    const right = (id: string) => itemOf(id).x + itemOf(id).width;
    expect(outer).toEqual([
      [
        ["11", "18", 629.65185546875, 679.11181640625],
        ["31", "38", 1199.11181640625, 1248.57177734375],
        // `t1_c` ends at 50: 51 lies 40 right of A 3's frame, more than 8, so the gap starts at 50.
        ["50", "100", right("g_a3"), right("g_a3") + 32],
      ],
      [
        // `t2_a` starts at 30: 29 lies 40 left of D 1's frame, so the gap ends at 30.
        ["0", "30", left("g_d1") - 32, left("g_d1")],
        ["41", "58", 4739.22412109375, 4788.68408203125],
        ["70", "100", right("g_d2"), right("g_d2") + 32],
      ],
    ]);
  });
});

/**
 * The shape of the RWC manifest of BWV 846 (two recordings, their MIDI files aligned and
 * original): its timelines, names, lengths, offsets, regions, groups and display orders, without
 * its conversion maps, statements and provenance.
 */
function bwv846Shaped(): Manifest {
  const BWV = "Bach, The Well-Tempered Clavier, Book 1, No.1 in C major, BWV 846";
  const timeline = (id: string, name: string, unit: string, length: number | null, extra = {}) => ({
    id,
    name,
    unit,
    length,
    ...extra,
  });
  const region = (id: string, name: string, start: number, end: number) => ({
    id,
    name,
    start,
    end,
  });
  const value = {
    timetoshare: "0.2.0",
    name: `${BWV}, RWC_C025A and RWC_C025B`,
    timelines: [
      timeline("original", `${BWV}, original MIDI files`, "ticks", 124800, {
        is_segment_line: true,
        children: [
          timeline("midi_a", "RWC_C025A, MIDI", "ticks", 69120, { offset: 0 }),
          timeline("midi_b", "RWC_C025B, MIDI", "ticks", 55680, { offset: 69120 }),
        ],
      }),
      timeline("aligned", `${BWV}, aligned MIDI files`, "ticks", 122862, {
        is_segment_line: true,
        children: [
          timeline("aligned_a", "RWC_C025A, aligned MIDI", "ticks", 69101, { offset: 0 }),
          timeline("aligned_b", "RWC_C025B, aligned MIDI", "ticks", 53761, { offset: 69101 }),
        ],
      }),
      timeline("structure_b", "RWC_C025B, structure", "frames", null),
      timeline("recordings", `${BWV}, recordings`, "samples", 11091833, {
        is_segment_line: true,
        children: [
          timeline("recording_a", "RWC_C025A, recording", "samples", 5369311, {
            offset: 0,
            regions: [region("music_a", "music, 0.029 s to 116.5584 s", 1279, 5140225)],
            children: [
              timeline(
                "span_a",
                "RWC_C025A, recording, span of the aligned MIDI",
                "samples",
                5320862,
                { offset: 0, locked: true },
              ),
            ],
          }),
          timeline("recording_b", "RWC_C025B, recording", "samples", 5722522, {
            offset: 5369311,
            regions: [region("music_b", "music, 0.0059 s to 124.1165 s", 260, 5473538)],
            children: [
              timeline(
                "span_b",
                "RWC_C025B, recording, span of the aligned MIDI",
                "samples",
                5663150,
                { offset: 0, locked: true },
              ),
            ],
          }),
        ],
      }),
      timeline("structure_a", "RWC_C025A, structure", "frames", null),
    ],
    groups: [
      {
        id: "notes_b",
        name: "RWC_C025B, recording and its annotations",
        members: ["recording_b", "structure_b"],
      },
      {
        id: "midi_a_group",
        name: "RWC_C025A, recording and aligned MIDI",
        members: ["aligned_a", "span_a"],
      },
      {
        id: "midi_b_group",
        name: "RWC_C025B, recording and aligned MIDI",
        members: ["aligned_b", "span_b"],
      },
      {
        id: "notes_a",
        name: "RWC_C025A, recording and its annotations",
        members: ["recording_a", "structure_a"],
      },
    ],
    graphical: {
      order: {
        notes_b: ["recording_b", "structure_b"],
        midi_a_group: ["span_a", "aligned_a"],
        midi_b_group: ["span_b", "aligned_b"],
        notes_a: ["recording_a", "structure_a"],
      },
    },
  };
  const manifest = loadManifest(dumps(withFileIds(value)));
  if (isLoadError(manifest)) throw new Error(JSON.stringify(manifest.problems));
  return manifest;
}

describe("two columns side by side by default, an unconnected item under them: the shape of BWV 846", () => {
  const drawing = drawnManifest(bwv846Shaped());
  const items = itemBoxes(drawing);
  const itemOf = (id: string) => {
    const found = items.find((box) => box.key?.item === id);
    if (found === undefined) throw new Error(`no item ${id}`);
    return found;
  };
  it("stands each recording's two groups in one column, the original MIDI files under them", () => {
    expect(drawing.arrangement).toEqual({
      direction: "horizontal",
      columns: [["midi_a_group", "notes_a"], ["midi_b_group", "notes_b"], ["original"]],
      roots: ["recordings", "aligned"],
    });
    const [c1, c2, original] = [itemOf("midi_a_group"), itemOf("midi_b_group"), itemOf("original")];
    // The original MIDI files hang on no root the groups share: a structure of their own, under
    // the recordings' at `P`, the block's spacing below the lowest bottom edge above them.
    expect([c1.x, original.x]).toEqual([182.18408203125, 8]);
    expect(itemOf("notes_a").x).toBe(c1.x);
    expect(itemOf("notes_b").x).toBe(c2.x);
    // Each recording's annotations stand below the column's anchor on `recordings` and keep their
    // own card of it behind their frame; that card reaches beyond the frames, so the second
    // column's row extent, starting at the left edge of its annotations' card, starts the row gap
    // right of where the first's ends, at the right edge of its annotations' card (shadows not
    // counted).
    const kept = (group: string) => {
      const found = drawing.boxes.find(
        (box) => box.ancestor?.group === group && box.key?.member === "recordings",
      );
      if (found === undefined) throw new Error(`no card behind ${group}`);
      return found;
    };
    expect(kept("notes_b").x).toBe(kept("notes_a").x + kept("notes_a").width + 48);
    expect(kept("notes_a").x).toBe(8);
    expect(c2.x).toBe(1875.0665188433818);
    for (const [upper, lower] of [
      ["midi_a_group", "notes_a"],
      ["midi_b_group", "notes_b"],
    ] as const) {
      expect(itemOf(upper).height).toBe(182.13671875);
      expect(itemOf(lower).y).toBe(218.94140625);
      expect(itemOf(lower).y).toBe(itemOf(upper).y + itemOf(upper).height + 8);
    }
    expect([c1.y, c2.y]).toEqual([28.8046875, 28.8046875]);
    expect(original.y).toBe(itemOf("notes_a").y + itemOf("notes_a").height + 8);
    expect(original.y).toBe(375.52734375);
  });
  it("draws each shared root once, behind the first column's aligned-MIDI group", () => {
    const cards = drawing.boxes.filter((box) => box.ancestor !== undefined);
    expect(cards.map((box) => [box.key?.member, box.ancestor])).toEqual([
      [
        "recordings",
        {
          group: "midi_a_group",
          member: "span_a",
          groups: ["midi_a_group", "notes_a", "midi_b_group", "notes_b"],
        },
      ],
      [
        "aligned",
        { group: "midi_a_group", member: "aligned_a", groups: ["midi_a_group", "midi_b_group"] },
      ],
      ["recordings", { group: "notes_a", member: "recording_a", groups: ["notes_a"] }],
      ["recordings", { group: "notes_b", member: "recording_b", groups: ["notes_b"] }],
    ]);
    // Each root's line lies on its ancestor line in the first frame written, Aligned A's, in the
    // card of its anchor there.
    const first = (type: string, id: string) =>
      drawing.elements.find(
        (element) => element.type === type && "address" in element && element.address.id === id,
      );
    for (const [root, y] of [
      ["recordings", 112.98828125],
      ["aligned", 187.94140625],
    ] as const) {
      const line = first("timeline", root);
      const ancestor = first("ancestor", root);
      expect(line !== undefined && "y" in line && line.y).toBe(y);
      expect(ancestor !== undefined && "y" in ancestor && ancestor.y).toBe(y);
    }
    // Each once card's left edge `xG − s0'` (README): the recordings' at exactly `P`.
    expect(cards.slice(0, 2).map((box) => box.x)).toEqual([8, 9.482421875]);
  });
});

// ---------------------------------------------------------------- stacks and connected structures

/** A manifest of quarter timelines read from `timelines` and `groups`, display orders as listed. */
function builtManifest(
  timelines: readonly object[],
  groups: { readonly [id: string]: readonly string[] },
  rules: readonly object[] = [],
): Manifest {
  const value = {
    timetoshare: "0.2.0",
    timelines,
    groups: Object.entries(groups).map(([id, members]) => ({ id, members })),
    graphical: rules.length === 0 ? { order: groups } : { order: groups, rules },
  };
  const manifest = loadManifest(dumps(withFileIds(value)));
  if (isLoadError(manifest)) throw new Error(JSON.stringify(manifest.problems));
  return manifest;
}

/** A quarter timeline `id` of `length` quarters with `extra` members. */
const quarters = (id: string, length: number, extra: object = {}) => ({
  id,
  unit: "quarters",
  number_type: "fraction",
  length: [length, 1],
  ...extra,
});

/** A timeline `id` of `length` seconds, exact fractions, with `extra` members. */
const seconds = (id: string, length: number, extra: object = {}) => ({
  ...quarters(id, length, extra),
  unit: "seconds",
});

/** The member `offset` of a child at `quarters` quarters. */
const at = (quarters: number) => ({ offset: [quarters, 1] });

/** A root `id` of 100 quarters holding the children `[id, offset, length]`. */
const track = (
  id: string,
  children: readonly (readonly [string, number, number])[],
  unit = "quarters",
) => ({
  ...quarters(id, 100, {
    children: children.map(([child, offset, length]) => ({
      ...quarters(child, length, { offset: [offset, 1] }),
      unit,
    })),
  }),
  unit,
});

describe("stacks and connected structures", () => {
  const boxOf = (drawing: Drawing, id: string) => {
    const found = itemBoxes(drawing).find((box) => box.key?.item === id);
    if (found === undefined) throw new Error(`no item ${id}`);
    return found;
  };

  const TRACK_TIMELINES = [
    track("T", [["E", 10, 20]]),
    quarters("ab", 50),
    quarters("b", 50),
    quarters("c", 50),
  ];
  const TRACK_GROUPS = { A: ["E"], AB: ["ab"], B: ["b"], C: ["c"] };
  /** Each item's `x`, `y` and height, in record order. */
  const placesOf = (drawing: Drawing) =>
    itemBoxes(drawing).map((box) => [box.key?.item, box.x, box.y, box.height]);

  it("gathers a stack at its earliest item, one column, each item the spacing below the last", () => {
    const plain = drawnManifest(builtManifest(TRACK_TIMELINES, TRACK_GROUPS));
    const drawing = drawnManifest(
      withStacks(builtManifest(TRACK_TIMELINES, TRACK_GROUPS), [["A", "B", "C"]]),
    );
    expect(drawing.arrangement).toEqual({
      direction: "horizontal",
      columns: [["A", "B", "C"], ["AB"]],
      roots: [],
    });
    const x = 230.9501953125;
    expect(placesOf(plain).map(([id]) => id)).toEqual(["A", "AB", "B", "C"]);
    expect(placesOf(drawing)).toEqual([
      ["A", x, 8, 76.20703125],
      ["B", x, 92.20703125, 61.609375],
      ["C", x, 161.81640625, 61.609375],
      ["AB", x, 231.42578125, 61.609375],
    ]);
    for (const [upper, lower] of [
      ["A", "B"],
      ["B", "C"],
      ["C", "AB"],
    ] as const) {
      expect(boxOf(drawing, lower).y).toBe(
        boxOf(drawing, upper).y + boxOf(drawing, upper).height + 8,
      );
    }
  });

  it("stands unconnected tracks one under another, never in one row", () => {
    const tracks = drawnManifest(
      withStacks(
        builtManifest(
          [
            track("R1", [["r1", 0, 20]]),
            track("R2", [["r2", 0, 20]]),
            quarters("h1", 50),
            quarters("h2", 50),
          ],
          { G1: ["r1"], G2: ["r2"], H1: ["h1"], H2: ["h2"] },
        ),
        [
          ["G1", "H1"],
          ["G2", "H2"],
        ],
      ),
    );
    expect(tracks.arrangement).toEqual({
      direction: "horizontal",
      columns: [
        ["G1", "H1"],
        ["G2", "H2"],
      ],
      roots: [],
    });
    const x = 38.6416015625;
    expect(placesOf(tracks)).toEqual([
      ["G1", x, 8, 76.20703125],
      ["H1", x, 92.20703125, 61.609375],
      ["G2", x, 161.81640625, 76.20703125],
      ["H2", x, 246.0234375, 61.609375],
    ]);
    // Without stacks, two structures with a shared root each: one row each, the second the
    // block's spacing below the lowest bottom edge of the first.
    const shared = drawnManifest(
      builtManifest(
        [
          track("S1", [
            ["s1a", 0, 20],
            ["s1b", 10, 20],
          ]),
          track("S2", [
            ["s2a", 0, 20],
            ["s2b", 10, 20],
          ]),
        ],
        { P1: ["s1a"], Q1: ["s1b"], P2: ["s2a"], Q2: ["s2b"] },
      ),
    );
    expect(shared.arrangement).toEqual({
      direction: "horizontal",
      columns: [
        ["P1", "Q1"],
        ["P2", "Q2"],
      ],
      roots: ["S1", "S2"],
    });
    expect(placesOf(shared)).toEqual([
      ["P1", 43.7119140625, 8, 76.20703125],
      ["Q1", 243.7119140625, 92.20703125, 76.20703125],
      ["P2", 43.7119140625, 176.4140625, 76.20703125],
      ["Q2", 243.7119140625, 260.62109375, 76.20703125],
    ]);
    expect(boxOf(shared, "P2").y).toBe(boxOf(shared, "Q1").y + boxOf(shared, "Q1").height + 8);
  });

  it("stands a stack's loose item directly under its hanging item, side by side along the root", () => {
    const drawing = drawnManifest(
      withStacks(
        builtManifest(
          [
            track("S", [
              ["a1", 0, 10],
              ["a2", 20, 10],
            ]),
            quarters("x", 50),
          ],
          { A1: ["a1"], A2: ["a2"], X: ["x"] },
        ),
        [["A1", "X"]],
      ),
    );
    expect(drawing.arrangement).toEqual({
      direction: "horizontal",
      columns: [["A1", "X"], ["A2"]],
      roots: ["S"],
    });
    const [a1, x, a2] = [boxOf(drawing, "A1"), boxOf(drawing, "X"), boxOf(drawing, "A2")];
    expect([a1.x, x.x, a2.x]).toEqual([58.4716796875, 58.4716796875, 608.2109375]);
    expect([a1.y, x.y, a2.y]).toEqual([8, 92.20703125, 8]);
    expect(x.y).toBe(a1.y + a1.height + 8);
    expect(a2.x).toBe(a1.x + a1.width + 48);
  });
});

describe("every group over its track, every stack in its group's column", () => {
  // `T` holds three excerpts, two of them close in time (`e1` 0–10, `e2` 4–14) and one later (`e3`
  // 60–70), each the one member of a group; each such group stacked with a group of its own root.
  const manifest = (unit = "quarters") =>
    withStacks(
      builtManifest(
        [
          track(
            "T",
            [
              ["e1", 0, 10],
              ["e2", 4, 10],
              ["e3", 60, 10],
            ],
            unit,
          ),
          quarters("sa", 50),
          quarters("sb", 50),
          quarters("sc", 50),
        ],
        { A: ["e1"], B: ["e2"], C: ["e3"], SA: ["sa"], SB: ["sb"], SC: ["sc"] },
      ),
      [
        ["A", "SA"],
        ["B", "SB"],
        ["C", "SC"],
      ],
    );
  const boxOf = (drawing: Drawing, id: string) => {
    const found = itemBoxes(drawing).find((box) => box.key?.item === id);
    if (found === undefined) throw new Error(`no item ${id}`);
    return found;
  };
  const cardsOf = (drawing: Drawing) =>
    drawing.boxes.filter((box) => box.ancestor !== undefined && box.key?.member === "T");
  const byDefault = drawnManifest(manifest());

  it("null: B, below its column's anchor, keeps its card of T; each stack at its group's x", () => {
    expect(byDefault.arrangement).toEqual({
      direction: "horizontal",
      columns: [
        ["A", "SA", "B", "SB"],
        ["C", "SC"],
      ],
      roots: ["T"],
    });
    const [once, kept, ...rest] = cardsOf(byDefault);
    expect(rest).toEqual([]);
    expect(once?.ancestor).toEqual({ group: "A", member: "e1", groups: ["A", "B", "C"] });
    expect(kept?.ancestor).toEqual({ group: "B", member: "e2", groups: ["B"] });
    const [a, sa, b, sb, c, sc] = ["A", "SA", "B", "SB", "C", "SC"].map((id) =>
      boxOf(byDefault, id),
    ) as [DrawnBox, DrawnBox, DrawnBox, DrawnBox, DrawnBox, DrawnBox];
    // A's run places 40 a quarter: B where it puts 4; B's card puts `T`'s start where the once card does.
    expect(b.x).toBe(a.x + 40 * 4);
    expect(kept?.x).toBe(once?.x);
    expect([sa.x, sb.x, sc.x]).toEqual([a.x, b.x, c.x]);
    expect(sa.y).toBe(a.y + a.height + 8);
    // Each card of `T` lies within its frame's height, as far below its frame's top as the once card
    // below A's: B lies the spacing below SA.
    expect(b.y).toBe(sa.y + sa.height + 8);
    expect((kept?.y ?? Number.NaN) - b.y).toBe((once?.y ?? Number.NaN) - a.y);
    expect(sb.y).toBe(b.y + b.height + 8);
    expect(sc.y).toBe(c.y + c.height + 8);
  });

  it("horizontal: the same drawing as null", () => {
    expect(
      drawnManifest(manifest(), { arrangement: { direction: "horizontal", order: [] } }),
    ).toEqual(byDefault);
  });

  it("vertical, T in seconds: one column, A, B and C over one card of T at one scale", () => {
    const drawing = drawnManifest(manifest("seconds"), {
      arrangement: { direction: "vertical", order: [] },
    });
    expect(drawing.arrangement).toEqual({
      direction: "vertical",
      columns: [["A", "SA", "B", "SB", "C", "SC"]],
      roots: [],
    });
    const cards = cardsOf(drawing);
    expect(cards.map((box) => box.ancestor)).toEqual([
      { group: "A", member: "e1", groups: ["A", "B", "C"] },
    ]);
    const [card] = cards as [DrawnBox];
    expect(spansItsGroups(drawing, "T")).toEqual(card);
    // The one card of `T` draws its line once, on A's ancestor line of `T`; every frame keeps its own.
    const lines = drawing.axes.filter((each) => each.address.id === "T" && each.ancestor);
    expect(lines).toHaveLength(1);
    const ancestorLines = drawing.elements
      .filter((each) => each.type === "ancestor" && each.address.id === "T")
      .map((each) => ("y" in each ? each.y : Number.NaN));
    expect(ancestorLines).toHaveLength(3);
    expect(nth(lines, 0).line).toBe(Math.min(...ancestorLines));
    const [a, sa, b, sb, c, sc] = ["A", "SA", "B", "SB", "C", "SC"].map((id) =>
      boxOf(drawing, id),
    ) as [DrawnBox, DrawnBox, DrawnBox, DrawnBox, DrawnBox, DrawnBox];
    // The frames cover 0–14 and 60–70 of `T`, 24 seconds at 400: 400 / 24 a second.
    const X0 = nth(lines, 0).xStart;
    const startOf = (id: string) =>
      drawing.axes.find((each) => each.address.id === id && each.ancestor === undefined)?.xStart;
    expect([startOf("e1"), startOf("e2"), startOf("e3")]).toEqual([
      X0 + 400 * (0 / 24),
      X0 + 400 * (4 / 24),
      X0 + 400 * (60 / 24),
    ]);
    expect([sa.x, sb.x, sc.x]).toEqual([a.x, b.x, c.x]);
    // Each stacked item the spacing below its group, each group the spacing below the item above:
    // B and C carry no card of their own; A's card is laid out behind A before it spans the rest.
    expect(sa.y).toBe(a.y + a.height + 8);
    expect(sb.y).toBe(b.y + b.height + 8);
    expect(sc.y).toBe(c.y + c.height + 8);
    expect(b.y).toBe(sa.y + sa.height + 8);
    expect(c.y).toBe(sb.y + sb.height + 8);
  });
});
