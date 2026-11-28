/** Hand-derived drawings; every number is derived in tests/README.md. */

import { BUNDLE_ADDRESS } from "@timetoalign/tilie-core";
import { Rational } from "@timetoalign/tilie-core/numbers";
import { describe, expect, it } from "vitest";
import type { Drawing } from "../src/index.ts";
import { ARCS_ALONE, at, drawFixture, element, unturned } from "./support.ts";

/** The elements without their styles, for comparison with hand-derived geometry. */
function geometry(drawing: Drawing): unknown[] {
  return drawing.elements.map(({ style: _, ...rest }) => rest);
}

const q = (value: number) => ({ unit: "quarters", value: Rational.of(value) });
/**
 * The wedges of the root's named timestamps `origin` at 0 and `length` at its length, unturned,
 * their tips at `yt` and their bases at `yb`.
 */
const wedges = (x0: number, xe: number, yt: number, yb: number) => [
  { type: "wedge", address: at("timestamp_1"), x: x0, yt, corners: unturned(yb) },
  { type: "wedge", address: at("timestamp_2"), x: xe, yt, corners: unturned(yb) },
];
/** The block and the root's card, `P = 8` from the block's top left, `Hm` high. */
const blockAndCard = (root: string, W: number, H: number, cardWidth: number, Hm: number) => [
  { type: "block", address: BUNDLE_ADDRESS, width: W, height: H },
  {
    type: "card",
    address: at(root, "card"),
    x: 8,
    y: 8,
    width: cardWidth,
    height: Hm,
    shadowOffset: 2,
  },
];
const root = { type: "timeline", start: "circle", end: "arrowhead", cuts: [] } as const;
const child = { type: "child", start: "circle", end: "diamond", cuts: [] } as const;

describe("bare", () => {
  const drawing = drawFixture("bare");
  it("draws the hand-derived geometry", () => {
    const x0 = 49.5771484375;
    const xe = 449.5771484375;
    const tips = wedges(x0, xe, 23.90234375, 36.90234375);
    expect(geometry(drawing)).toEqual([
      ...blockAndCard("bare", 476.5771484375, 67.37890625, 458.5771484375, 49.37890625),
      { ...root, address: at("bare"), xs: x0, xe, y: 22.40234375 },
      ...tips,
      {
        type: "name",
        address: at("bare", "name"),
        x: 16,
        baseline: 26.21044921875,
        anchor: "start",
        text: "Bare",
      },
      {
        type: "label",
        address: at("timestamp_1", "coordinate"),
        x: x0,
        baseline: 47.25634765625,
        anchor: "middle",
        text: "0 ♩",
        coordinate: q(0),
      },
      {
        type: "label",
        address: at("timestamp_2", "coordinate"),
        x: xe,
        baseline: 47.25634765625,
        anchor: "middle",
        text: "8 ♩",
        coordinate: q(8),
      },
    ]);
    expect(drawing.width).toBe(476.5771484375);
    expect(drawing.height).toBe(67.37890625);
    expect(drawing.unmapped).toEqual([]);
  });

  it("styles with the default layer", () => {
    expect(element(drawing, BUNDLE_ADDRESS).style).toMatchObject({ fill: "#F3F4F6", rx: 10 });
    expect(element(drawing, at("bare", "card")).style).toMatchObject({
      fill: "#FFFFFF",
      stroke: "#C4C9D1",
      "stroke-width": 0.75,
      "stroke-dasharray": "none",
      rx: 5,
      shadow: "#B8BEC8",
    });
    expect(element(drawing, at("bare")).style).toMatchObject({
      stroke: "#00CC00",
      fill: "#00CC00",
      "stroke-width": 3,
      "stroke-dasharray": "none",
    });
    expect(element(drawing, at("timestamp_1")).style).toMatchObject({
      fill: "#000000",
      stroke: "#00CC00",
      "stroke-width": 3,
    });
    expect(element(drawing, at("bare", "name")).style).toMatchObject({
      fill: "#000000",
      "font-size": 11,
    });
    expect(element(drawing, at("timestamp_2", "coordinate")).style).toMatchObject({
      fill: "#000000",
      "font-size": 9,
    });
  });
});

describe("nested", () => {
  it("draws the hand-derived geometry", () => {
    const drawing = drawFixture("nested");
    const x0 = 49.91552734375;
    const xe = 449.91552734375;
    expect(geometry(drawing)).toEqual([
      ...blockAndCard("clt_1", 477.194580078125, 95.9765625, 459.194580078125, 77.9765625),
      { ...root, address: at("clt_1"), xs: x0, xe, y: 51 },
      { ...child, address: at("clt_3"), xs: 149.91552734375, xe: 349.91552734375, y: 37 },
      { ...child, address: at("clt_2"), xs: 187.41552734375, xe: 237.41552734375, y: 23 },
      ...wedges(x0, xe, 52.5, 65.5),
      ...(
        [
          ["clt_2", 26.80810546875],
          ["clt_3", 40.80810546875],
          ["clt_1", 54.80810546875],
        ] as const
      ).map(([id, baseline]) => ({
        type: "name",
        address: at(id, "name"),
        x: 16,
        baseline,
        anchor: "start",
        text: id,
      })),
      {
        type: "label",
        address: at("timestamp_1", "coordinate"),
        x: x0,
        baseline: 75.85400390625,
        anchor: "middle",
        text: "0 ♩",
        coordinate: q(0),
      },
      {
        type: "label",
        address: at("timestamp_2", "coordinate"),
        x: xe,
        baseline: 75.85400390625,
        anchor: "middle",
        text: "16 ♩",
        coordinate: q(16),
      },
    ]);
  });
});

describe("flow_control", () => {
  it("draws the hand-derived geometry", () => {
    // Its arcs shown, its symbols hidden: the figure's geometry, derived with the arcs.
    const drawing = drawFixture("flow_control", [ARCS_ALONE]);
    const x0 = 90.9775390625;
    const xe = 490.9775390625;
    const yf = 74.33203125;
    const yc = 84.99869791666667;
    expect(geometry(drawing)).toEqual([
      ...blockAndCard(
        "flow:quarters",
        518.256591796875,
        133.28515625,
        500.256591796875,
        115.28515625,
      ),
      {
        type: "break",
        address: at("break_1"),
        x: 390.9775390625,
        y1: yf,
        y2: 16,
      },
      {
        type: "jump",
        address: at("jump_1"),
        start: [290.9775390625, yf],
        c1: [253.4775390625, yc],
        c2: [178.4775390625, yc],
        tip: [140.9775390625, yf],
        base: [144.82492272779294, 75.42639815923889],
        corners: [
          [144.2777392731735, 77.35008999188535],
          [145.37210618241238, 73.50270632659242],
        ],
      },
      {
        type: "jump",
        address: at("jump_2"),
        start: [490.9775390625, yf],
        c1: [415.9775390625, 112.30078125],
        c2: [265.9775390625, 112.30078125],
        tip: [190.9775390625, yf],
        base: [194.5462814727158, 76.13870709517175],
        corners: [
          [193.64294355012993, 77.92307830027966],
          [195.44961939530168, 74.35433589006385],
        ],
      },
      { ...root, address: at("flow:quarters"), xs: x0, xe, y: 22.40234375 },
      ...wedges(x0, xe, 23.90234375, 36.90234375),
      {
        type: "name",
        address: at("flow:quarters", "name"),
        x: 16,
        baseline: 26.21044921875,
        anchor: "start",
        text: "Flow control",
      },
      {
        type: "label",
        address: at("timestamp_1", "coordinate"),
        x: x0,
        baseline: 47.25634765625,
        anchor: "middle",
        text: "0 ♩",
        coordinate: q(0),
      },
      {
        type: "label",
        address: at("timestamp_2", "coordinate"),
        x: xe,
        baseline: 47.25634765625,
        anchor: "middle",
        text: "16 ♩",
        coordinate: q(16),
      },
      {
        type: "label",
        address: at("jump_1", "label"),
        x: 215.9775390625,
        baseline: 92.68603515625,
        anchor: "middle",
        text: "Repeat",
      },
      {
        type: "label",
        address: at("jump_2", "label"),
        x: 340.9775390625,
        baseline: 113.16259765625,
        anchor: "middle",
        text: "D.S.",
      },
      {
        type: "label",
        address: at("break_1", "name"),
        x: 393.9775390625,
        baseline: 72.20947265625,
        anchor: "start",
        text: "fine",
      },
      {
        type: "label",
        address: at("break_1", "label"),
        x: 393.9775390625,
        baseline: 61.73291015625,
        anchor: "start",
        text: "Fine",
      },
    ]);
    expect(element(drawing, at("jump_1")).style).toMatchObject({
      stroke: "#000000",
      fill: "#000000",
      "stroke-width": 1,
      "stroke-dasharray": "1 1",
    });
  });
});

describe("map", () => {
  it("draws the hand-derived geometry", () => {
    const drawing = drawFixture("map");
    const x0 = 63.53662109375;
    const xe = 463.53662109375;
    expect(geometry(drawing)).toEqual([
      ...blockAndCard("melody", 490.53662109375, 89.9765625, 472.53662109375, 71.9765625),
      { type: "map", address: at("tempo"), xs: x0, xe, yc: 39.5, spacing: 2, cuts: [] },
      {
        type: "map",
        address: at("ticks"),
        xs: 163.53662109375,
        xe: 363.53662109375,
        yc: 17,
        spacing: 2,
        cuts: [],
      },
      // `tempo` inherited on `phrase`'s line, over its whole span, after `phrase`'s own map.
      {
        type: "map",
        address: at("tempo"),
        xs: 163.53662109375,
        xe: 363.53662109375,
        yc: 22,
        spacing: 2,
        cuts: [],
      },
      { ...root, address: at("melody"), xs: x0, xe, y: 45 },
      { ...child, address: at("phrase"), xs: 163.53662109375, xe: 363.53662109375, y: 27.5 },
      ...wedges(x0, xe, 46.5, 59.5),
      {
        type: "name",
        address: at("phrase", "name"),
        x: 16,
        baseline: 31.30810546875,
        anchor: "start",
        text: "Phrase",
      },
      {
        type: "name",
        address: at("melody", "name"),
        x: 16,
        baseline: 48.80810546875,
        anchor: "start",
        text: "Melody",
      },
      {
        type: "label",
        address: at("timestamp_1", "coordinate"),
        x: x0,
        baseline: 69.85400390625,
        anchor: "middle",
        text: "0 ♩",
        coordinate: q(0),
      },
      {
        type: "label",
        address: at("timestamp_2", "coordinate"),
        x: xe,
        baseline: 69.85400390625,
        anchor: "middle",
        text: "8 ♩",
        coordinate: q(8),
      },
    ]);
    for (const index of [0, 1]) {
      expect(element(drawing, at("tempo"), index).style).toMatchObject({
        stroke: "#0050EF",
        "stroke-width": 1,
        "stroke-dasharray": "none",
      });
    }
    expect(element(drawing, at("ticks")).style).toMatchObject({
      stroke: "#00CC00",
      "stroke-width": 1,
      "stroke-dasharray": "1 1",
    });
  });
});

describe("with_region", () => {
  it("draws the hand-derived geometry", () => {
    const drawing = drawFixture("with_region");
    const x0 = 49.91552734375;
    const xe = 449.91552734375;
    const x = (u: number) => x0 + 400 * u;
    expect(geometry(drawing)).toEqual([
      ...blockAndCard("clt_1", 477.194580078125, 118.453125, 459.194580078125, 100.453125),
      {
        type: "region",
        address: at("region_1"),
        x1: x(1 / 6),
        x2: 249.91552734375,
        xm: 183.24886067708331,
        yb: 81.9765625,
        ya: 87.9765625,
        cuts: [],
      },
      { ...root, address: at("clt_1"), xs: x0, xe, y: 51 },
      { ...child, address: at("clt_2"), xs: x(1 / 36), xe: x(13 / 36), y: 37 },
      { ...child, address: at("clt_3"), xs: x(1 / 6), xe: x(5 / 12), y: 23 },
      ...wedges(x0, xe, 52.5, 65.5),
      ...(
        [
          ["clt_3", 26.80810546875],
          ["clt_2", 40.80810546875],
          ["clt_1", 54.80810546875],
        ] as const
      ).map(([id, baseline]) => ({
        type: "name",
        address: at(id, "name"),
        x: 16,
        baseline,
        anchor: "start",
        text: id,
      })),
      {
        type: "label",
        address: at("timestamp_1", "coordinate"),
        x: x0,
        baseline: 75.85400390625,
        anchor: "middle",
        text: "0 ♩",
        coordinate: q(0),
      },
      {
        type: "label",
        address: at("timestamp_2", "coordinate"),
        x: xe,
        baseline: 75.85400390625,
        anchor: "middle",
        text: "12 ♩",
        coordinate: q(12),
      },
      {
        type: "label",
        address: at("region_1", "label"),
        x: 183.24886067708331,
        baseline: 98.33056640625,
        anchor: "middle",
        text: "theme",
      },
    ]);
  });
});
