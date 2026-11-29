/**
 * The reads of a drawing's lines by key, through the index kept per
 * drawing, equal the definitions they replaced; the strategy is
 * `README.md`'s ("Reading a line by its key").
 */

import type { ElementAddress, PlaceKey } from "@timetoalign/tilie-core";
import { addressKey, idAddress, placeKeyText } from "@timetoalign/tilie-core";
import { describe, expect, it } from "vitest";
import type { LineAxis } from "../src/axes.ts";
import {
  crossedLines,
  crossSection,
  crossSectionSegment,
  groupCrossSections,
  lineAxes,
  wedgeAt,
} from "../src/axes.ts";
import type { DrawnAxis } from "../src/boxes.ts";
import type { Drawing } from "../src/elements.ts";
import { wedgePoints } from "../src/geometry.ts";
import { groupLinePieces } from "../src/groupstamps.ts";
import { add, negate } from "../src/numbers.ts";
import { cut } from "../src/stacks.ts";
import { AUTO_ELISIONS, drawFixture, HIDDEN_ANCESTOR_CARDS, manifestNames } from "./support.ts";

// The definitions the index replaced, kept as the oracle: every read finds its line by
// computing the key of every axis of the drawing anew.

const oldAxisKey = (card: PlaceKey, address: ElementAddress, run?: number): string =>
  placeKeyText(card) + addressKey(address) + (run === undefined ? "" : `#${run}`);

const oldKeyOf = (axis: DrawnAxis): string => oldAxisKey(axis.card, axis.address, axis.run);

function oldLineAxes(drawing: Drawing): ReadonlyMap<string, LineAxis> {
  return new Map(
    drawing.axes.flatMap((axis) => {
      const { id } = axis.address;
      if (id === undefined) return [];
      const line: LineAxis = {
        timeline: id,
        card: axis.card,
        y: axis.line,
        xStart: axis.xStart,
        xEnd: axis.xEnd,
        start: axis.start,
        length: axis.end === null ? null : add(axis.end, negate(axis.start)),
        drawnLength: add(axis.drawnEnd, negate(axis.start)),
        numberType: axis.numberType,
        unit: axis.unit,
        segments: axis.segments,
        maps: axis.maps,
        ...(axis.ancestor === undefined ? {} : { ancestor: axis.ancestor }),
      };
      return [[oldKeyOf(axis), line]];
    }),
  );
}

function oldMarkedLine(drawing: Drawing, lineKey: string) {
  const axis = drawing.axes.find((each) => oldKeyOf(each) === lineKey);
  return axis === undefined || axis.marker === null ? null : { axis, marker: axis.marker };
}

function oldCrossSection(drawing: Drawing, lineKey: string, x: number) {
  const crossing = oldMarkedLine(drawing, lineKey)?.marker.crossSection;
  if (crossing === undefined) return [];
  const { span, gap, style } = crossing;
  return cut([span.y1, span.y2], gap === null ? null : [gap.y1, gap.y2]).map(([y1, y2]) => ({
    x,
    y1,
    y2,
    style,
  }));
}

function oldGroupCrossSections(drawing: Drawing, lineKey: string, x: number) {
  const marked = oldMarkedLine(drawing, lineKey);
  if (marked === null) return [];
  return groupLinePieces(
    drawing.axes,
    drawing.boxes,
    marked.axis,
    marked.marker.crossSection.style,
  ).map(({ y1, y2, style }) => ({ x, y1, y2, style }));
}

function oldCrossSectionSegment(drawing: Drawing, lineKey: string, x: number) {
  const span = oldMarkedLine(drawing, lineKey)?.marker.crossSection.span;
  return span === undefined ? null : { x, y1: span.y1, y2: span.y2 };
}

function oldCrossedLines(drawing: Drawing, lineKey: string): readonly string[] {
  const marked = oldMarkedLine(drawing, lineKey);
  if (marked === null) return [];
  const { axis, marker } = marked;
  const runs = new Map<string, string[]>();
  for (const each of drawing.axes) {
    const first = oldAxisKey(each.card, each.address);
    const keys = runs.get(first);
    if (keys === undefined) runs.set(first, [oldKeyOf(each)]);
    else keys.push(oldKeyOf(each));
  }
  return [
    lineKey,
    ...marker.descendants.flatMap((id) => {
      const first = oldAxisKey(axis.card, idAddress(id));
      return runs.get(first) ?? [first];
    }),
  ];
}

function oldWedgeAt(drawing: Drawing, lineKey: string, x: number) {
  const axis = drawing.axes.find((each) => oldKeyOf(each) === lineKey);
  const wedge = axis?.marker?.wedge ?? axis?.mark;
  if (wedge === undefined || wedge === null) return null;
  const { style, ...geometry } = wedge;
  return { points: wedgePoints({ x, ...geometry }), style };
}

/** Every fixture drawn with the defaults (ancestor cards shown), without ancestor cards, and with elisions in runs. */
const DRAWINGS = manifestNames().flatMap((name) =>
  (
    [
      ["shown", []],
      ["hidden", [HIDDEN_ANCESTOR_CARDS]],
      ["elided", [AUTO_ELISIONS]],
    ] as const
  ).map(([cards, layers]) => ({ name, cards, layers })),
);

/**
 * The time drawing every fixture three times may take: about three times the worst measured, 3 s
 * on a loaded machine and above vitest's default 5 s under heavier load.
 */
const FIXTURES_TIMEOUT = 20_000;

describe("a drawing's lines read by key", () => {
  it("cover every fixture three times, lines drawn in runs between gaps among them", {
    timeout: FIXTURES_TIMEOUT,
  }, () => {
    expect(DRAWINGS).toHaveLength(3 * manifestNames().length);
    const runs = DRAWINGS.flatMap(({ name, layers }) =>
      drawFixture(name, layers).axes.filter((axis) => axis.run !== undefined),
    );
    expect(runs.length).toBe(192);
  });

  it.each(DRAWINGS)("equal the definitions in $name, ancestor cards $cards", ({ name, layers }) => {
    const drawing = drawFixture(name, layers);
    expect([...lineAxes(drawing)]).toEqual([...oldLineAxes(drawing)]);
    // Every key a line or an axis without an ID has, and one no line has.
    const keys = [...new Set([...drawing.axes.map(oldKeyOf), "no line"])];
    for (const key of keys) {
      const x = drawing.axes.find((axis) => oldKeyOf(axis) === key)?.xStart ?? 0;
      expect(crossSection(drawing, key, x)).toEqual(oldCrossSection(drawing, key, x));
      expect(groupCrossSections(drawing, key, x)).toEqual(oldGroupCrossSections(drawing, key, x));
      expect(crossSectionSegment(drawing, key, x)).toEqual(oldCrossSectionSegment(drawing, key, x));
      expect(crossedLines(drawing, key)).toEqual(oldCrossedLines(drawing, key));
      expect(wedgeAt(drawing, key, x)).toEqual(oldWedgeAt(drawing, key, x));
    }
  });
});
