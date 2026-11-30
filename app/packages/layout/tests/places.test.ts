import { BUNDLE_ADDRESS, type ElementAddress, TITLE_ADDRESS } from "@timetoalign/tilie-core";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  draw,
  manifestLayer,
  type Placement,
} from "../src/index.ts";
import {
  ARCS_ALONE,
  at,
  drawFixture,
  drawWithoutAncestorCards,
  element,
  itemsOf,
  loadFile,
  metrics,
  withItemOrder,
} from "./support.ts";

const placedAt = (changes: Partial<Placement>): Placement => ({ ...DEFAULT_PLACEMENT, ...changes });
const block = {
  kind: "block",
  key: null,
  address: BUNDLE_ADDRESS,
  holder: null,
  x: 0,
  y: 0,
  displayed: true,
};

/** The rectangle of a frame or card. */
function rect(drawing: Drawing, address: ElementAddress): object {
  const found = element(drawing, address);
  if (found.type !== "frame" && found.type !== "card") throw new Error(`${found.type} is no rect`);
  return { x: found.x, y: found.y, width: found.width, height: found.height };
}

/** The start and end of the line of the member `id`, and its ordinate. */
function line(drawing: Drawing, id: string): object {
  const found = element(drawing, at(id));
  if (found.type !== "timeline") throw new Error(`${id} is no member line`);
  return { xs: found.xs, xe: found.xe, y: found.y };
}

describe("default places reproduce the stacked block", () => {
  it("bare: one card at (8, 8), the place origin at (+0, +0)", () => {
    const drawing = drawFixture("bare");
    expect(Object.is(drawing.origin.x, 0)).toBe(true);
    expect(Object.is(drawing.origin.y, 0)).toBe(true);
    const size = { width: 458.5771484375, height: 49.37890625 };
    expect(drawing.boxes.filter((record) => record.kind !== "band")).toEqual([
      {
        ...block,
        width: 476.5771484375,
        height: 67.37890625,
        range: { start: 0, end: 8 },
        contentCount: 1,
      },
      {
        kind: "card",
        key: { item: "bare" },
        address: at("bare", "card"),
        holder: null,
        x: 8,
        y: 8,
        ...size,
        range: { start: 1, end: 8 },
        displayed: true,
        contentCount: 2,
        item: {
          place: { x: 8, y: 8, length: 400, scale: 1, spacing: 4, margin: 0, ...size },
          stated: {},
        },
        card: { size, spacing: 4, margin: 0, stated: {} },
      },
    ]);
  });

  it("group_child_member: one frame at (8, 8)", () => {
    const drawing = drawWithoutAncestorCards("groups/group_child_member");
    expect(drawing.origin).toEqual({ x: 0, y: 0 });
    const size = { width: 537.61962890625, height: 157.5625 };
    expect(itemsOf(drawing)).toEqual([
      {
        kind: "frame",
        key: { item: "group_1" },
        address: at("group_1"),
        holder: null,
        x: 8,
        y: 8,
        ...size,
        range: { start: 1, end: 23 },
        displayed: true,
        contentCount: 2,
        item: {
          place: { x: 8, y: 8, length: 400, scale: 1, spacing: 8, margin: 0, ...size },
          stated: {},
        },
      },
    ]);
  });

  it("stating the defaults draws the same", () => {
    const natural = drawFixture("bare");
    const stated = { x: 8, y: 8, length: 400 };
    const drawing = drawFixture("bare", [], placedAt({ places: { bare: stated } }));
    expect([drawing.width, drawing.height, drawing.origin]).toEqual([
      natural.width,
      natural.height,
      natural.origin,
    ]);
    expect(drawing.elements).toEqual(natural.elements);
    const [card] = itemsOf(natural);
    expect(itemsOf(drawing)).toEqual([{ ...card, item: { ...card?.item, stated } }]);
  });
});

describe("the default top", () => {
  const tops = (drawing: Drawing) => itemsOf(drawing).map((item) => [item.key, item.item?.place.y]);

  it("lies F below the bottom edge of the items before it, no shadow counted", () => {
    expect(tops(drawFixture("bundles/bundle_ungrouped", [ARCS_ALONE]))).toEqual([
      [{ item: "pages" }, 28.8046875],
      [{ item: "recording" }, 100.2578125],
      [{ item: "score" }, 157.734375],
    ]);
  });

  it("follows the manifest's item order", () => {
    const natural = drawFixture("bundles/bundle_ungrouped", [ARCS_ALONE]);
    const score = itemsOf(natural)[2];
    if (score === undefined) throw new Error("no third item");
    expect(score.key).toEqual({ item: "score" });
    const manifest = withItemOrder(loadFile("bundles/bundle_ungrouped"), "sketches", ["score"]);
    const drawing = draw(
      manifest,
      DEFAULT_PLACEMENT,
      [DEFAULT_LAYER, ARCS_ALONE, manifestLayer(manifest)],
      metrics,
    );
    const second = 28.8046875 + score.height + 8;
    expect(tops(drawing)).toEqual([
      [{ item: "score" }, 28.8046875],
      [{ item: "pages" }, second],
      [{ item: "recording" }, second + 63.453125 + 8],
    ]);
  });

  it("follows an item's requested height", () => {
    const drawing = drawFixture(
      "bundles/bundle_ungrouped",
      [ARCS_ALONE],
      placedAt({ places: { pages: { height: 100 } } }),
    );
    expect(tops(drawing)).toEqual([
      [{ item: "pages" }, 28.8046875],
      [{ item: "recording" }, 136.8046875],
      [{ item: "score" }, 194.28125],
    ]);
  });
});

describe("an item left of the padding, a width request and a length of its own", () => {
  const places = {
    group_2: { x: 40, y: 200, width: 700 },
    annotations: { x: -30, length: 300 },
  };
  const drawing = drawWithoutAncestorCards(
    "bundles/bundle_mixed",
    [ARCS_ALONE],
    placedAt({ places }),
  );

  it("lists the items in drawing order with their places as stated", () => {
    // In name order: "Facsimile" (`group_2`), then "Performance" (`group_1`).
    expect(
      itemsOf(drawing).map(({ key, kind, address, item }) => [key, kind, address, item?.stated]),
    ).toEqual([
      [{ item: "group_2" }, "frame", at("group_2"), places.group_2],
      [{ item: "group_1" }, "frame", at("group_1"), {}],
      [{ item: "annotations" }, "card", at("annotations", "card"), places.annotations],
    ]);
  });

  it("reports each place from the place origin, with the drawn size", () => {
    // `group_1` lies the spacing 8 below `group_2`'s stated bottom 200 + 162.7578125, and
    // `annotations` 8 below `group_1`'s bottom 370.7578125 + 169.234375.
    expect(itemsOf(drawing).map((box) => box.item?.place)).toEqual([
      {
        x: 40,
        y: 200,
        length: 400,
        scale: 1,
        spacing: 8,
        margin: 0,
        width: 700,
        height: 162.7578125,
      },
      {
        x: 8,
        y: 370.7578125,
        length: 400,
        scale: 1,
        spacing: 8,
        margin: 0,
        width: 561.052001953125,
        height: 169.234375,
      },
      {
        x: -30,
        y: 547.9921875,
        length: 300,
        scale: 1,
        spacing: 4,
        margin: 0,
        width: 461.052001953125,
        height: 71.85546875,
      },
    ]);
  });

  it("grows the block to the left and moves the place origin", () => {
    expect([drawing.width, drawing.height]).toEqual([786, 629.84765625]);
    expect(drawing.origin).toEqual({ x: 38, y: 0 });
  });

  it("draws everything shifted by the place origin", () => {
    expect(element(drawing, TITLE_ADDRESS)).toMatchObject({ x: 8, baseline: 18.21044921875 });
    expect(rect(drawing, at("group_1"))).toEqual({
      x: 46,
      y: 370.7578125,
      width: 561.052001953125,
      height: 169.234375,
    });
    expect(rect(drawing, at("group_2"))).toEqual({
      x: 78,
      y: 200,
      width: 700,
      height: 162.7578125,
    });
    expect(rect(drawing, at("page", "card"))).toEqual({
      x: 86,
      y: 224.8046875,
      width: 684,
      height: 49.4765625,
    });
    expect(rect(drawing, at("annotations", "card"))).toEqual({
      x: 8,
      y: 547.9921875,
      width: 461.052001953125,
      height: 71.85546875,
    });
  });

  it("starts every item's lines at the block's one start, each at its own graphical length", () => {
    expect(line(drawing, "score")).toEqual({
      xs: 164.29150390625,
      xe: 564.29150390625,
      y: 415.0625,
    });
    expect(line(drawing, "page")).toEqual({
      xs: 196.29150390625,
      xe: 596.29150390625,
      y: 239.3046875,
    });
    expect(line(drawing, "annotations")).toEqual({
      xs: 126.29150390625,
      xe: 426.29150390625,
      y: 562.39453125,
    });
  });
});

describe("an item left of and above the padding and a height request", () => {
  const drawing = drawFixture(
    "bundles/bundle_ungrouped",
    [ARCS_ALONE],
    placedAt({ places: { score: { x: -60, y: -150, height: 120 } } }),
  );

  it("grows the block left and up and moves the place origin", () => {
    expect([drawing.width, drawing.height]).toEqual([595.3271484375, 338.5390625]);
    expect(drawing.origin).toEqual({ x: 68, y: 178.8046875 });
  });

  it("stacks the other items by default, whatever lies above them", () => {
    expect(itemsOf(drawing).map((box) => box.item?.place)).toEqual([
      {
        x: 8,
        y: 28.8046875,
        length: 400,
        scale: 1,
        spacing: 4,
        margin: 0,
        width: 509.3271484375,
        height: 63.453125,
      },
      {
        x: 8,
        y: 100.2578125,
        length: 400,
        scale: 1,
        spacing: 4,
        margin: 0,
        width: 509.3271484375,
        height: 49.4765625,
      },
      {
        x: -60,
        y: -150,
        length: 400,
        scale: 1,
        spacing: 4,
        margin: 0,
        width: 509.3271484375,
        height: 120,
      },
    ]);
  });

  it("draws the card as high as requested, its drawing keeping its top", () => {
    expect(rect(drawing, at("score", "card"))).toEqual({
      x: 8,
      y: 28.8046875,
      width: 509.3271484375,
      height: 120,
    });
    expect(line(drawing, "score")).toMatchObject({ xs: 79.70361328125, y: 43.3046875 });
  });

  it("draws every position from the place origin plus the origin", () => {
    expect(rect(drawing, at("pages", "card"))).toEqual({
      x: 76,
      y: 207.609375,
      width: 509.3271484375,
      height: 63.453125,
    });
    expect(line(drawing, "pages")).toMatchObject({ xs: 147.70361328125 });
    expect(rect(drawing, at("recording", "card"))).toEqual({
      x: 76,
      y: 279.0625,
      width: 509.3271484375,
      height: 49.4765625,
    });
    expect(line(drawing, "recording")).toMatchObject({ xs: 147.70361328125, y: 293.5625 });
  });

  it("keeps the manifest's title at the block's top left, F above the highest item", () => {
    expect(element(drawing, TITLE_ADDRESS)).toMatchObject({ x: 8, baseline: 18.21044921875 });
  });
});

describe("a frame's own length and height request, a card's width request", () => {
  const drawing = drawWithoutAncestorCards(
    "bundles/bundle_mixed",
    [ARCS_ALONE],
    placedAt({ places: { group_1: { length: 300, height: 200 }, annotations: { width: 600 } } }),
  );

  // In name order "Facsimile" (`group_2`) lies first, at 28.8046875, and "Performance"
  // (`group_1`) the spacing 8 below its bottom, at 28.8046875 + 162.7578125 + 8 = 199.5625.
  it("draws the frame's lines at its own length, its frame as high as requested", () => {
    expect(line(drawing, "score")).toEqual({
      xs: 126.29150390625,
      xe: 426.29150390625,
      y: 243.8671875,
    });
    expect(line(drawing, "performance")).toEqual({
      xs: 126.29150390625,
      xe: 426.29150390625,
      y: 325.8203125,
    });
    expect(rect(drawing, at("group_1"))).toEqual({
      x: 8,
      y: 199.5625,
      width: 461.052001953125,
      height: 200,
    });
    expect(rect(drawing, at("score", "card"))).toEqual({
      x: 16,
      y: 224.3671875,
      width: 445.052001953125,
      height: 78.953125,
    });
    expect(rect(drawing, at("performance", "card"))).toMatchObject({ y: 311.3203125 });
  });

  it("puts the next item's default top the spacing below the requested bottom", () => {
    expect(rect(drawing, at("group_2"))).toEqual({
      x: 8,
      y: 28.8046875,
      width: 561.052001953125,
      height: 162.7578125,
    });
    expect(rect(drawing, at("page", "card"))).toMatchObject({ y: 53.609375 });
    // `annotations` lies 8 below `group_1`'s requested bottom 199.5625 + 200.
    expect(rect(drawing, at("annotations", "card"))).toMatchObject({ y: 199.5625 + 200 + 8 });
  });

  it("widens the card to the requested width, its inset in a block of frames included", () => {
    expect(rect(drawing, at("annotations", "card"))).toEqual({
      x: 8,
      y: 407.5625,
      width: 600,
      height: 71.85546875,
    });
    expect(line(drawing, "annotations")).toEqual({
      xs: 126.29150390625,
      xe: 526.29150390625,
      y: 421.96484375,
    });
  });

  it("sizes the block and reports the places", () => {
    expect([drawing.width, drawing.height, drawing.origin]).toEqual([
      618,
      489.41796875,
      { x: 0, y: 0 },
    ]);
    expect(itemsOf(drawing).map((box) => box.item?.place)).toEqual([
      {
        x: 8,
        y: 28.8046875,
        length: 400,
        scale: 1,
        spacing: 8,
        margin: 0,
        width: 561.052001953125,
        height: 162.7578125,
      },
      {
        x: 8,
        y: 199.5625,
        length: 300,
        scale: 1,
        spacing: 8,
        margin: 0,
        width: 461.052001953125,
        height: 200,
      },
      {
        x: 8,
        y: 407.5625,
        length: 400,
        scale: 1,
        spacing: 4,
        margin: 0,
        width: 600,
        height: 71.85546875,
      },
    ]);
  });
});

describe("a fractional place origin: the shift is added last", () => {
  const drawing = drawFixture(
    "bundles/bundle_ungrouped",
    [ARCS_ALONE],
    placedAt({ places: { score: { x: -60.33, y: -150.33, height: 120 } } }),
  );

  it("takes the origin as 0 minus the content's left and top", () => {
    expect(drawing.origin).toEqual({ x: 68.33, y: 179.1346875 });
  });

  it("keeps the sizes summed in place coordinates", () => {
    expect(rect(drawing, at("pages", "card"))).toEqual({
      x: 76.33,
      y: 207.939375,
      width: 509.3271484375,
      height: 63.453125,
    });
    expect(rect(drawing, at("recording", "card"))).toMatchObject({ width: 509.3271484375 });
    expect(line(drawing, "recording")).toMatchObject({ y: 293.89250000000004 });
    expect(itemsOf(drawing).map((box) => box.item?.place)).toEqual([
      {
        x: 8,
        y: 28.8046875,
        length: 400,
        scale: 1,
        spacing: 4,
        margin: 0,
        width: 509.3271484375,
        height: 63.453125,
      },
      {
        x: 8,
        y: 100.2578125,
        length: 400,
        scale: 1,
        spacing: 4,
        margin: 0,
        width: 509.3271484375,
        height: 49.4765625,
      },
      {
        x: -60.33,
        y: -150.33,
        length: 400,
        scale: 1,
        spacing: 4,
        margin: 0,
        width: 509.3271484375,
        height: 120,
      },
    ]);
  });

  it("measures the block in place coordinates, less its left and top", () => {
    expect([drawing.width, drawing.height]).toEqual([595.6571484375, 338.86906250000004]);
  });

  it("sums a default top in place coordinates", () => {
    // "Facsimile" (`group_2`) comes first, at 10.11; "Performance" (`group_1`) the spacing below
    // its bottom, `(10.11 + 162.7578125) + 8`, and drawn shifted by the place origin.
    const mixed = drawWithoutAncestorCards(
      "bundles/bundle_mixed",
      [ARCS_ALONE],
      placedAt({ places: { group_2: { y: 10.11 }, annotations: { x: 560, y: -40.1 } } }),
    );
    expect(mixed.origin.y).toBe(68.9046875);
    expect(itemsOf(mixed)[1]?.item?.place.y).toBe(180.8678125);
    expect(rect(mixed, at("group_1"))).toMatchObject({ y: 249.7725 });
  });
});
