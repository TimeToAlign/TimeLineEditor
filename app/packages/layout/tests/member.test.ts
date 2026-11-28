/** The arithmetic of one member drawing; every number is derived in tests/README.md. */

import type { ElementAddress } from "@timetoalign/tilie-core";
import { Rational } from "@timetoalign/tilie-core/numbers";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  draw,
  type Placement,
  type RectElement,
} from "../src/index.ts";
import { ARCS_ALONE, at, build, drawFixture, element, metrics, unturned } from "./support.ts";

/** The member drawing's elements in descriptor order: no block, no card, no styles. */
function member(drawing: Drawing): unknown[] {
  return drawing.elements
    .filter((item) => item.type !== "block" && item.type !== "card")
    .map(({ style: _, ...rest }) => rest);
}

/** The member drawing's height `Hm`: its card's height. */
const height = (drawing: Drawing, root: string) =>
  (element(drawing, at(root, "card")) as RectElement).height;

/** The default placement at `length` with `places`. */
const placedAt = (length: number, places: Placement["places"] = {}): Placement => ({
  ...DEFAULT_PLACEMENT,
  length,
  places,
});
const q = (value: number) => ({ unit: "quarters", value: Rational.of(value) });
const root = { type: "timeline", start: "circle", end: "arrowhead", cuts: [] } as const;
const child = { type: "child", start: "circle", end: "diamond", cuts: [] } as const;
const name = (address: ElementAddress, baseline: number, text: string) => ({
  type: "name",
  address,
  x: 16,
  baseline,
  anchor: "start",
  text,
});
const label = (address: ElementAddress, x: number, baseline: number, text: string) => ({
  type: "label",
  address,
  x,
  baseline,
  anchor: "middle",
  text,
});

describe("styled__score", () => {
  const x0 = 98.080078125;
  const xe = 498.080078125;
  type Ordinates = Record<
    | "map"
    | "inherited"
    | "arms"
    | "tip"
    | "flow"
    | "root"
    | "b"
    | "tipW"
    | "baseW"
    | "bName"
    | "scoreName"
    | "wedgeLabel"
    | "regionLabel"
    | "jumpLabel",
    number
  >;
  type JumpPoints = Record<"c1" | "c2" | "base" | "left" | "right", [number, number]>;
  /** The member drawing at card spacing `S`, its ordinates given (README). */
  const expected = (y: Ordinates, jump: JumpPoints) => [
    { type: "map", address: at("ticks"), xs: x0, xe, yc: y.map, spacing: 2, cuts: [] },
    // `ticks` inherited on `b`'s line, over `b`'s whole span, in slot 1 below it.
    {
      type: "map",
      address: at("ticks"),
      xs: 298.080078125,
      xe,
      yc: y.inherited,
      spacing: 2,
      cuts: [],
    },
    {
      type: "region",
      address: at("intro"),
      x1: x0,
      x2: 198.080078125,
      xm: 148.080078125,
      yb: y.arms,
      ya: y.tip,
      cuts: [],
    },
    {
      type: "jump",
      address: at("da-capo"),
      start: [xe, y.flow],
      c1: jump.c1,
      c2: jump.c2,
      tip: [x0, y.flow],
      base: jump.base,
      corners: [jump.left, jump.right],
    },
    { ...root, address: at("score"), xs: x0, xe, y: y.root },
    { ...child, address: at("b"), xs: 298.080078125, xe, y: y.b },
    { type: "wedge", address: at("timestamp_1"), x: x0, yt: y.tipW, corners: unturned(y.baseW) },
    { type: "wedge", address: at("timestamp_2"), x: xe, yt: y.tipW, corners: unturned(y.baseW) },
    name(at("b", "name"), y.bName, "b"),
    name(at("score", "name"), y.scoreName, "Styled score"),
    { ...label(at("timestamp_1", "coordinate"), x0, y.wedgeLabel, "0 ♩"), coordinate: q(0) },
    { ...label(at("timestamp_2", "coordinate"), xe, y.wedgeLabel, "8 ♩"), coordinate: q(8) },
    label(at("intro", "label"), 148.080078125, y.regionLabel, "intro"),
    label(at("da-capo", "label"), 298.080078125, y.jumpLabel, "D.C."),
  ];

  it("draws the hand-derived member drawing", () => {
    const drawing = drawFixture("styled__score", [ARCS_ALONE]);
    expect(member(drawing)).toEqual(
      expected(
        {
          map: 68.640625,
          inherited: 28.5,
          arms: 73.640625,
          tip: 79.640625,
          flow: 97.28125,
          root: 62.640625,
          b: 23,
          tipW: 60.640625,
          baseW: 47.640625,
          bName: 26.80810546875,
          scoreName: 66.794921875,
          wedgeLabel: 43.2822265625,
          regionLabel: 90.9228515625,
          jumpLabel: 116.5634765625,
        },
        {
          c1: [398.080078125, 107.94791666666667],
          c2: [198.080078125, 107.94791666666667],
          base: [106.03495172941543, 98.12976985113765],
          left: [105.6106918038466, 102.10720665334537],
          right: [106.45921165498424, 94.15233304892993],
        },
      ),
    );
    expect(height(drawing, "score")).toBe(118.921875);
  });

  it("sums each distance outwards whole before it becomes an ordinate (card spacing 2.63)", () => {
    const drawing = drawFixture(
      "styled__score",
      [ARCS_ALONE],
      placedAt(400, { score: { spacing: 2.63 } }),
    );
    expect(member(drawing)).toEqual(
      expected(
        {
          map: 66.17296875,
          inherited: 27.90234375,
          arms: 69.80296874999999,
          tip: 75.80296874999999,
          flow: 92.07359374999999,
          root: 60.172968749999995,
          b: 22.40234375,
          tipW: 58.172968749999995,
          baseW: 45.172968749999995,
          bName: 26.21044921875,
          scoreName: 64.327265625,
          wedgeLabel: 40.814570312499995,
          regionLabel: 87.08519531249999,
          jumpLabel: 109.9858203125,
        },
        {
          c1: [398.080078125, 100.91359375],
          c2: [198.080078125, 100.91359375],
          base: [106.04900190210854, 92.77804661189639],
          left: [105.69677547116035, 96.76250850045066],
          right: [106.40122833305674, 88.79358472334211],
        },
      ),
    );
    expect(height(drawing, "score")).toBe(112.34421875);
  });

  it("sums each band's width before adding its start (card spacing 0.7)", () => {
    const drawing = drawFixture(
      "styled__score",
      [ARCS_ALONE],
      placedAt(400, { score: { spacing: 0.7 } }),
    );
    expect(member(drawing)).toEqual(
      expected(
        {
          map: 64.24296875,
          inherited: 27.90234375,
          arms: 65.94296875,
          tip: 71.94296875,
          flow: 86.28359375,
          root: 58.24296875,
          b: 22.40234375,
          tipW: 56.24296875,
          baseW: 43.24296875,
          bName: 26.21044921875,
          scoreName: 62.397265625,
          wedgeLabel: 38.8845703125,
          regionLabel: 83.2251953125,
          jumpLabel: 102.26582031250001,
        },
        {
          c1: [398.080078125, 92.55026041666669],
          c2: [198.080078125, 92.55026041666669],
          base: [106.0644157962673, 86.78394557739941],
          left: [105.81423988256759, 90.77611441303306],
          right: [106.314591709967, 82.79177674176576],
        },
      ),
    );
    expect(height(drawing, "score")).toBe(104.62421875);
  });
});

describe("nested at length 800 and card spacing 8", () => {
  it("draws the hand-derived member drawing", () => {
    const drawing = drawFixture("nested", [], placedAt(800, { clt_1: { spacing: 8 } }));
    const x0 = 49.91552734375;
    const xe = 849.91552734375;
    expect(member(drawing)).toEqual([
      { ...root, address: at("clt_1"), xs: x0, xe, y: 62 },
      { ...child, address: at("clt_3"), xs: 249.91552734375, xe: 649.91552734375, y: 43.5 },
      { ...child, address: at("clt_2"), xs: 324.91552734375, xe: 424.91552734375, y: 25 },
      { type: "wedge", address: at("timestamp_1"), x: x0, yt: 63.5, corners: unturned(76.5) },
      { type: "wedge", address: at("timestamp_2"), x: xe, yt: 63.5, corners: unturned(76.5) },
      name(at("clt_2", "name"), 28.80810546875, "clt_2"),
      name(at("clt_3", "name"), 47.30810546875, "clt_3"),
      name(at("clt_1", "name"), 65.80810546875, "clt_1"),
      { ...label(at("timestamp_1", "coordinate"), x0, 86.85400390625, "0 ♩"), coordinate: q(0) },
      { ...label(at("timestamp_2", "coordinate"), xe, 86.85400390625, "16 ♩"), coordinate: q(16) },
    ]);
    expect(height(drawing, "clt_1")).toBe(88.9765625);
  });
});

describe("tiers of the stacks of origin and length", () => {
  const labels = (drawing: Drawing) =>
    [at("timestamp_1", "coordinate"), at("timestamp_2", "coordinate")].map((address) => {
      const item = element(drawing, address) as { x: number; baseline: number };
      return [item.x, item.baseline];
    });

  it("shares tier 1 when the length stack's extent starts where the origin stack's ends", () => {
    const drawing = drawFixture("bare", [], placedAt(14.83203125));
    expect(labels(drawing)).toEqual([
      [49.5771484375, 47.25634765625],
      [64.4091796875, 47.25634765625],
    ]);
    expect(height(drawing, "bare")).toBe(49.37890625);
  });

  it("puts the length stack in tier 2 when the extents overlap, placing origin first", () => {
    const drawing = drawFixture("bare", [], placedAt(10));
    expect(labels(drawing)).toEqual([
      [49.5771484375, 47.25634765625],
      [59.5771484375, 57.73291015625],
    ]);
    expect(height(drawing, "bare")).toBe(59.85546875);
  });
});

describe("names", () => {
  it("names a timeline whose name is null by its whole id", () => {
    const drawing = draw(build("piece:score", 8), DEFAULT_PLACEMENT, [DEFAULT_LAYER], metrics);
    expect(element(drawing, at("piece:score", "name"))).toMatchObject({
      x: 16,
      text: "piece:score",
    });
    expect(element(drawing, at("piece:score"))).toMatchObject({ xs: 87.12646484375 });
  });
});
