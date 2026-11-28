import {
  apply,
  BUNDLE_ADDRESS,
  bandAddress,
  createView,
  type ElementAddress,
  type Facet,
  isCommandError,
  type Manifest,
  type PlaceKey,
  sameAddress,
  TITLE_ADDRESS,
  WORKSPACE,
} from "@timetoalign/tilie-core";
import type { Address, ElementType, Graphical } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  type DrawnElement,
  draw,
  manifestLayer,
} from "../src/index.ts";
import {
  ARCS_ALONE,
  at,
  BLOCK,
  boxesOf,
  CHILD_REGIONS_HIDDEN,
  conversionMapOf,
  drawFixture,
  drawWithoutAncestorCards,
  element,
  itemsOf,
  loadFile,
  metrics,
  quarters,
  target,
} from "./support.ts";

const hide = (address: Address): Graphical => ({
  rules: [{ select: { addresses: [address] }, set: { display: "none" } }],
});

/** The rectangle of a frame or card, or the block's size. */
function rect(drawing: Drawing, address: ElementAddress): object {
  const found = element(drawing, address);
  if (found.type !== "frame" && found.type !== "card") throw new Error(`${found.type} is no rect`);
  return { x: found.x, y: found.y, width: found.width, height: found.height };
}

function title(drawing: Drawing, address: ElementAddress): object {
  const found = element(drawing, address);
  if (found.type !== "name") throw new Error(`${found.type} is no title`);
  return { x: found.x, baseline: found.baseline, anchor: found.anchor, text: found.text };
}

/** The start and ordinate of the line of the member `id`. */
function line(drawing: Drawing, id: string): object {
  const found = element(drawing, at(id));
  if (found.type !== "timeline") throw new Error(`${id} is no member line`);
  return { xs: found.xs, y: found.y };
}

const size = (drawing: Drawing) => [drawing.width, drawing.height];
const order = (drawing: Drawing) => drawing.elements.map((item) => item.address);

describe("a manifest of one root: an anonymous block with one ungrouped root", () => {
  const drawing = drawFixture("bare");

  it("lies in its card, from P to R + K, shadow included in the block", () => {
    expect(size(drawing)).toEqual([476.5771484375, 67.37890625]);
    expect(rect(drawing, at("bare", "card"))).toEqual({
      x: 8,
      y: 8,
      width: 458.5771484375,
      height: 49.37890625,
    });
    expect(line(drawing, "bare")).toEqual({ xs: 49.5771484375, y: 22.40234375 });
    expect(element(drawing, at("bare", "name"))).toMatchObject({ x: 16 });
  });

  it("draws the block, the card, then the member drawing, and no title", () => {
    expect(order(drawing)).toEqual([
      BUNDLE_ADDRESS,
      at("bare", "card"),
      at("bare"),
      at("timestamp_1"),
      at("timestamp_2"),
      at("bare", "name"),
      at("timestamp_1", "coordinate"),
      at("timestamp_2", "coordinate"),
    ]);
  });
});

describe("manifests of one group: an anonymous block holding its frame", () => {
  it("group_child_member", () => {
    const drawing = drawWithoutAncestorCards("groups/group_child_member");
    expect(size(drawing)).toEqual([553.61962890625, 173.5625]);
    expect(rect(drawing, at("group_1"))).toEqual({
      x: 8,
      y: 8,
      width: 537.61962890625,
      height: 157.5625,
    });
    expect(title(drawing, at("group_1", "name"))).toEqual({
      x: 16,
      baseline: 26.21044921875,
      anchor: "start",
      text: "Second half",
    });
    expect(rect(drawing, at("second-half", "card"))).toEqual({
      x: 16,
      y: 32.8046875,
      width: 521.61962890625,
      height: 67.37890625,
    });
    expect(rect(drawing, at("recording", "card"))).toEqual({
      x: 16,
      y: 108.18359375,
      width: 521.61962890625,
      height: 49.37890625,
    });
    expect(line(drawing, "second-half")).toEqual({ xs: 120.61962890625, y: 47.20703125 });
    expect(line(drawing, "recording")).toEqual({ xs: 120.61962890625, y: 122.5859375 });
    expect(order(drawing)).toEqual([
      BUNDLE_ADDRESS,
      at("group_1"),
      at("group_1", "name"),
      at("second-half", "card"),
      at("piece"),
      at("second-half"),
      at("timestamp_3"),
      at("timestamp_4"),
      at("piece", "name"),
      at("second-half", "name"),
      at("timestamp_3", "coordinate"),
      at("timestamp_4", "coordinate"),
      at("timestamp_3", "line"),
      at("timestamp_3", "line"),
      at("timestamp_4", "line"),
      at("timestamp_4", "line"),
      at("recording", "card"),
      at("recording"),
      at("timestamp_1"),
      at("timestamp_2"),
      at("recording", "name"),
      at("timestamp_1", "coordinate"),
      at("timestamp_2", "coordinate"),
      // The groupstamps' lines across the frame, after every item (section 8.5).
      at("timestamp_3", "line"),
      at("timestamp_4", "line"),
    ]);
  });

  it("group_parents_mixed", () => {
    const drawing = drawWithoutAncestorCards("groups/group_parents_mixed");
    expect(size(drawing)).toEqual([570.947265625, 324.515625]);
    expect(rect(drawing, at("group_1"))).toEqual({
      x: 8,
      y: 8,
      width: 554.947265625,
      height: 308.515625,
    });
    expect(title(drawing, at("group_1", "name"))).toMatchObject({ x: 16, text: "Exposition" });
    const cards = ["exposition", "take", "system", "audio"].map((id) =>
      rect(drawing, at(id, "card")),
    );
    expect(cards).toEqual([
      { x: 16, y: 32.8046875, width: 538.947265625, height: 67.37890625 },
      { x: 16, y: 108.18359375, width: 538.947265625, height: 67.4765625 },
      { x: 16, y: 183.66015625, width: 538.947265625, height: 67.37890625 },
      { x: 16, y: 259.0390625, width: 538.947265625, height: 49.4765625 },
    ]);
    expect(["exposition", "take", "system", "audio"].map((id) => line(drawing, id))).toEqual([
      { xs: 113.0302734375, y: 47.20703125 },
      { xs: 113.0302734375, y: 122.68359375 },
      { xs: 113.0302734375, y: 198.0625 },
      { xs: 113.0302734375, y: 273.5390625 },
    ]);
  });

  it("group_grandchild", () => {
    const drawing = drawWithoutAncestorCards("groups/group_grandchild");
    expect(size(drawing)).toEqual([559.70361328125, 187.5625]);
    expect(rect(drawing, at("group_1"))).toEqual({
      x: 8,
      y: 8,
      width: 543.70361328125,
      height: 171.5625,
    });
    expect(title(drawing, at("group_1", "name"))).toMatchObject({
      baseline: 26.21044921875,
      text: "Theme",
    });
    expect(rect(drawing, at("theme", "card"))).toEqual({
      x: 16,
      y: 32.8046875,
      width: 527.70361328125,
      height: 81.37890625,
    });
    expect(rect(drawing, at("recording", "card"))).toEqual({
      x: 16,
      y: 122.18359375,
      width: 527.70361328125,
      height: 49.37890625,
    });
    expect(line(drawing, "theme")).toEqual({ xs: 111.70361328125, y: 47.20703125 });
    expect(line(drawing, "recording")).toEqual({ xs: 111.70361328125, y: 136.5859375 });
  });
});

describe("a titled manifest with two frames and an ungrouped root", () => {
  const drawing = drawWithoutAncestorCards("bundles/bundle_mixed", [ARCS_ALONE]);

  it("opens with its title, then the frames and the ungrouped card F apart", () => {
    expect(size(drawing)).toEqual([579.052001953125, 458.65234375]);
    expect(drawing.origin).toEqual({ x: 0, y: 0 });
    expect(title(drawing, TITLE_ADDRESS)).toEqual({
      x: 8,
      baseline: 18.21044921875,
      anchor: "start",
      text: "Mixed",
    });
    // The frames in name order: "Facsimile" (`group_2`) first, 162.7578125 high, then
    // "Performance" (`group_1`) the spacing 8 below it, at 28.8046875 + 162.7578125 + 8.
    expect(rect(drawing, at("group_2"))).toEqual({
      x: 8,
      y: 28.8046875,
      width: 561.052001953125,
      height: 162.7578125,
    });
    expect(rect(drawing, at("group_1"))).toEqual({
      x: 8,
      y: 199.5625,
      width: 561.052001953125,
      height: 169.234375,
    });
    expect([title(drawing, at("group_2", "name")), title(drawing, at("group_1", "name"))]).toEqual([
      { x: 16, baseline: 47.01513671875, anchor: "start", text: "Facsimile" },
      { x: 16, baseline: 217.77294921875, anchor: "start", text: "Performance" },
    ]);
    expect(
      ["page", "excerpt", "score", "performance", "annotations"].map((id) =>
        rect(drawing, at(id, "card")),
      ),
    ).toEqual([
      { x: 16, y: 53.609375, width: 545.052001953125, height: 49.4765625 },
      { x: 16, y: 111.0859375, width: 545.052001953125, height: 72.4765625 },
      { x: 16, y: 224.3671875, width: 545.052001953125, height: 78.953125 },
      { x: 16, y: 311.3203125, width: 545.052001953125, height: 49.4765625 },
      { x: 8, y: 376.796875, width: 561.052001953125, height: 71.85546875 },
    ]);
    expect(
      ["page", "excerpt", "score", "performance", "annotations"].map((id) => line(drawing, id)),
    ).toEqual([
      { xs: 126.29150390625, y: 68.109375 },
      { xs: 126.29150390625, y: 130.5859375 },
      { xs: 126.29150390625, y: 243.8671875 },
      { xs: 126.29150390625, y: 325.8203125 },
      { xs: 126.29150390625, y: 391.19921875 },
    ]);
  });

  it("orders title, frames with their titles and cards, then the ungrouped cards", () => {
    const boxes = drawing.elements
      .filter((item) => ["block", "frame", "card"].includes(item.type) || isTitle(item))
      .map((item) => item.address);
    expect(boxes).toEqual([
      BUNDLE_ADDRESS,
      TITLE_ADDRESS,
      at("group_2"),
      at("group_2", "name"),
      at("page", "card"),
      at("excerpt", "card"),
      at("group_1"),
      at("group_1", "name"),
      at("score", "card"),
      at("performance", "card"),
      at("annotations", "card"),
    ]);
    // Each card comes right before its member drawing, which opens with its maps, regions and
    // jumps, and the drawing before the next card; an ancestor line lies just before its member's.
    const addresses = order(drawing);
    const indexOf = (address: ElementAddress) =>
      addresses.findIndex((item) => sameAddress(item, address));
    const opening: [string, ElementAddress[]][] = [
      ["score", [at("cmap_1"), at("cmap_2"), at("jump_1"), at("score")]],
      ["performance", [at("cmap_3"), at("performance")]],
      ["page", [at("cmap_4"), at("page")]],
      // `excerpt`'s own map, then `recording`'s, which it inherits; the ancestor line draws none.
      ["excerpt", [at("cmap_6"), at("cmap_5"), at("recording"), at("excerpt")]],
      ["annotations", [at("region_1"), at("region_2"), at("annotations")]],
    ];
    for (const [member, first] of opening) {
      const next = indexOf(at(member, "card")) + 1;
      expect(addresses.slice(next, next + first.length), member).toEqual(first);
    }
    // The last member's name lies in its frame's range, 27 up to 48, 18 after the frame opens, as
    // it lay in the range 2 up to 23 when that frame came first.
    expect([indexOf(at("performance", "name")), indexOf(at("group_1"))]).toEqual([45, 27]);
  });

  it("records the block, then each frame and card in drawing order, each with its holder", () => {
    const containers = drawing.boxes.filter((box) => box.kind !== "band");
    expect(
      containers.map(({ kind, key, address, holder, range }) => [
        kind,
        key,
        address,
        holder,
        range,
      ]),
    ).toEqual([
      ["block", null, BUNDLE_ADDRESS, null, { start: 0, end: 61 }],
      ["frame", { item: "group_2" }, at("group_2"), null, { start: 2, end: 27 }],
      [
        "card",
        { item: "group_2", member: "page" },
        at("page", "card"),
        { item: "group_2" },
        { start: 4, end: 12 },
      ],
      [
        "card",
        { item: "group_2", member: "excerpt" },
        at("excerpt", "card"),
        { item: "group_2" },
        { start: 12, end: 27 },
      ],
      ["frame", { item: "group_1" }, at("group_1"), null, { start: 27, end: 48 }],
      [
        "card",
        { item: "group_1", member: "score" },
        at("score", "card"),
        { item: "group_1" },
        { start: 29, end: 40 },
      ],
      [
        "card",
        { item: "group_1", member: "performance" },
        at("performance", "card"),
        { item: "group_1" },
        { start: 40, end: 48 },
      ],
      ["card", { item: "annotations" }, at("annotations", "card"), null, { start: 48, end: 59 }],
    ]);
    expect(drawing.elements.length).toBe(61);
    // The groupstamps of `excerpt` across `group_2`, after every item.
    expect(drawing.elements.slice(59).map((item) => [item.type, item.address])).toEqual([
      ["cross_section", at("timestamp_3", "line")],
      ["cross_section", at("timestamp_4", "line")],
    ]);
    expect(itemsOf(drawing).map((box) => box.key)).toEqual([
      { item: "group_2" },
      { item: "group_1" },
      { item: "annotations" },
    ]);
  });

  it("gives every member's card its size, spacing and request, and its rectangle", () => {
    const sized = (height: number, contentCount: number) => ({
      contentCount,
      size: { width: 545.052001953125, height },
      spacing: 4,
      margin: 0,
      stated: {},
    });
    const members = boxesOf(drawing, "card").filter((box) => box.holder !== null);
    expect(members.map(({ contentCount, card }) => ({ contentCount, ...card }))).toEqual([
      sized(49.4765625, 3),
      sized(72.4765625, 4),
      sized(78.953125, 4),
      sized(49.4765625, 3),
    ]);
    for (const box of members) {
      expect([box.x, box.y, box.width, box.height]).toEqual(
        Object.values(rect(drawing, box.address)),
      );
    }
  });

  it("holds each band in the card whose member drawing draws its line", () => {
    const held = (timeline: string, card: PlaceKey, facets: readonly Facet[]) =>
      facets.map((facet) => [bandAddress(timeline, facet), card]);
    const member = (item: string, member: string): PlaceKey => ({ item, member });
    expect(boxesOf(drawing, "band").map((box) => [box.address, box.holder])).toEqual([
      ...held("page", member("group_2", "page"), ["conversion_maps", "markers"]),
      ...held("excerpt", member("group_2", "excerpt"), ["conversion_maps", "markers"]),
      ...held("score", member("group_1", "score"), ["conversion_maps", "markers", "flow_control"]),
      ...held("performance", member("group_1", "performance"), ["conversion_maps", "markers"]),
      ...held("annotations", { item: "annotations" }, ["markers", "regions"]),
    ]);
    for (const box of boxesOf(drawing, "band")) {
      expect(box.range.start).toBe(box.range.end);
    }
  });
});

/** The manifest's title and its groups' titles, of the bundles drawn here. */
const TITLES = [TITLE_ADDRESS, at("group_1", "name"), at("group_2", "name")];
const isTitle = (item: DrawnElement): boolean =>
  item.type === "name" && TITLES.some((address) => sameAddress(item.address, address));

describe("hidden titles", () => {
  it("a frame without its title slot", () => {
    const drawing = drawWithoutAncestorCards("groups/group_child_member", [
      hide(at("group_1", "name")),
    ]);
    expect(drawing.elements.some((item) => sameAddress(item.address, at("group_1", "name")))).toBe(
      false,
    );
    expect(rect(drawing, at("second-half", "card"))).toMatchObject({ y: 16 });
    expect(rect(drawing, at("recording", "card"))).toMatchObject({ y: 91.37890625 });
    expect(rect(drawing, at("group_1"))).toMatchObject({ y: 8, height: 140.7578125 });
    expect(drawing.height).toBe(156.7578125);
  });

  it("a manifest without its title", () => {
    const drawing = drawWithoutAncestorCards("bundles/bundle_mixed", [
      ARCS_ALONE,
      hide({ part: ["name"] }),
    ]);
    expect(drawing.elements.some((item) => sameAddress(item.address, TITLE_ADDRESS))).toBe(false);
    expect(rect(drawing, at("group_2"))).toMatchObject({ y: 8 });
    expect(rect(drawing, at("annotations", "card"))).toMatchObject({ y: 355.9921875 });
    expect(drawing.height).toBe(437.84765625);
  });
});

describe("the block size", () => {
  const natural = drawFixture("bare");
  const rest = (drawing: Drawing) => drawing.elements.slice(1);

  it("takes a larger request, keeping the content in place", () => {
    const drawing = drawFixture("bare", [], { ...DEFAULT_PLACEMENT, width: 600, height: 100 });
    expect(size(drawing)).toEqual([600, 100]);
    expect(element(drawing, BUNDLE_ADDRESS)).toMatchObject({ width: 600, height: 100 });
    expect(rest(drawing)).toEqual(rest(natural));
  });

  it("never becomes smaller than the content", () => {
    const drawing = drawFixture("bare", [], { ...DEFAULT_PLACEMENT, width: 300, height: 20 });
    expect(size(drawing)).toEqual([476.5771484375, 67.37890625]);
  });

  it("keeps the content's height when only the width is requested", () => {
    const drawing = drawFixture("bare", [], { ...DEFAULT_PLACEMENT, width: 600 });
    expect(size(drawing)).toEqual([600, 67.37890625]);
  });

  it("keeps its padding P whatever the block's and the card's spacing", () => {
    const placement = { ...DEFAULT_PLACEMENT, spacing: 24, places: { bare: { spacing: 0 } } };
    const drawing = drawFixture("bare", [], placement);
    expect(rect(drawing, at("bare", "card"))).toEqual({
      x: 8,
      y: 8,
      width: 458.5771484375,
      height: 49.37890625,
    });
    expect(line(drawing, "bare")).toEqual({ xs: 49.5771484375, y: 22.40234375 });
    expect(size(drawing)).toEqual([476.5771484375, 67.37890625]);
  });
});

describe("addresses by ID", () => {
  it("address a map by its own ID alone", () => {
    const drawing = drawFixture("bundles/corpus_mpm");
    expect(element(drawing, at(conversionMapOf("bundles/corpus_mpm", "TableMap"))).type).toBe(
      "map",
    );
  });

  it("address a member's region by its own ID, its label by that ID and the part label", () => {
    let view = apply(createView(), {
      type: "add",
      into: WORKSPACE,
      block: { id: BLOCK, manifest: loadFile("groups/group_child_member"), x: 0, y: 0 },
    });
    if (!isCommandError(view)) {
      view = apply(view, {
        type: "add",
        into: target("second-half"),
        region: { id: "region_1", name: "Theme", start: quarters(2), end: quarters(6), meta: {} },
      });
    }
    if (isCommandError(view)) throw new Error(`${view.code}: ${view.message}`);
    const manifest = (view.blocks[BLOCK] as { readonly manifest: Manifest }).manifest;
    // Drawn in its member's card alone: a child's regions hidden in `piece`'s ancestor card.
    const drawing = draw(
      manifest,
      DEFAULT_PLACEMENT,
      [DEFAULT_LAYER, CHILD_REGIONS_HIDDEN, manifestLayer(manifest)],
      metrics,
    );
    expect(element(drawing, at("region_1")).type).toBe("region");
    expect(element(drawing, at("region_1", "label")).type).toBe("label");
    expect(
      drawing.elements
        .filter((item) => item.address.id === "region_1")
        .map((item) => [item.type, item.address]),
    ).toEqual([
      ["region", at("region_1")],
      ["label", at("region_1", "label")],
    ]);
  });
});

describe("cards in the tree", () => {
  const manifest = loadFile("groups/group_child_member");

  it("belong to their timeline, with its domain", () => {
    const drawing = drawWithoutAncestorCards("groups/group_child_member", [
      {
        rules: [{ select: { element: "card", domain: "physical" }, set: { fill: "#ABCDEF" } }],
      },
    ]);
    expect(element(drawing, at("recording", "card")).style.fill).toBe("#ABCDEF");
    expect(element(drawing, at("second-half", "card")).style.fill).toBe("#FFFFFF");
  });

  it("hold nothing", () => {
    const drawing = draw(
      manifest,
      DEFAULT_PLACEMENT,
      [{ rules: [{ select: { inside: "card" }, set: { stroke: "#123456" } }] }],
      metrics,
    );
    expect(drawing.elements.filter((item) => item.style.stroke === "#123456")).toEqual([]);
  });
});

describe("hidden cards and frames keep their place", () => {
  const hideAll = (kind: ElementType): Graphical => ({
    rules: [{ select: { element: kind }, set: { display: "none" } }],
  });
  const without = (drawing: Drawing, types: readonly string[]) =>
    drawing.elements.filter((item) => !types.includes(item.type));
  const drawn = (drawing: Drawing, type: string) =>
    drawing.elements.filter((item) => item.type === type);

  it("bare: the card's edges count, its shadow does not", () => {
    const natural = drawFixture("bare");
    const drawing = drawFixture("bare", [hideAll("card")]);
    expect(drawn(drawing, "card")).toEqual([]);
    expect(size(drawing)).toEqual([474.5771484375, 65.37890625]);
    expect(element(drawing, BUNDLE_ADDRESS)).toMatchObject({
      width: 474.5771484375,
      height: 65.37890625,
    });
    expect(without(drawing, ["block"])).toEqual(without(natural, ["block", "card"]));
    expect(itemsOf(drawing)[0]?.range).toEqual({ start: 1, end: 7 });
  });

  it("group_child_member: the frame still sets the block", () => {
    const natural = drawWithoutAncestorCards("groups/group_child_member");
    const drawing = drawWithoutAncestorCards("groups/group_child_member", [hideAll("card")]);
    expect(drawn(drawing, "card")).toEqual([]);
    expect(size(drawing)).toEqual([553.61962890625, 173.5625]);
    expect(without(drawing, [])).toEqual(without(natural, ["card"]));
    expect(boxesOf(drawing, "card").map((card) => card.range)).toEqual([
      { start: 3, end: 15 },
      { start: 15, end: 21 },
    ]);
    expect(itemsOf(drawing)[0]?.range).toEqual({ start: 1, end: 21 });
  });

  it("group_child_member: a hidden frame keeps xn and the block", () => {
    const natural = drawWithoutAncestorCards("groups/group_child_member");
    const drawing = drawWithoutAncestorCards("groups/group_child_member", [hideAll("frame")]);
    expect(drawn(drawing, "frame")).toEqual([]);
    expect(element(drawing, at("piece", "name"))).toMatchObject({ x: 24 });
    expect(rect(drawing, at("second-half", "card"))).toMatchObject({ x: 16 });
    expect(size(drawing)).toEqual([553.61962890625, 173.5625]);
    expect(without(drawing, [])).toEqual(without(natural, ["frame"]));
    expect(boxesOf(drawing, "card").map((card) => card.range)).toEqual([
      { start: 2, end: 15 },
      { start: 15, end: 22 },
    ]);
    expect(itemsOf(drawing)[0]?.range).toEqual({ start: 1, end: 22 });
  });

  it("records whether each container's own rectangle is drawn", () => {
    const displayed = (drawing: Drawing) =>
      drawing.boxes.map((record) => [record.kind, record.address, record.displayed]);
    const natural = displayed(drawWithoutAncestorCards("groups/group_child_member"));
    const flip = (hidden: string) =>
      natural.map(([kind, address, shown]) => [kind, address, kind === hidden ? false : shown]);
    expect(natural.filter(([kind]) => kind !== "band")).toEqual([
      ["block", BUNDLE_ADDRESS, true],
      ["frame", at("group_1"), true],
      ["card", at("second-half", "card"), true],
      ["card", at("recording", "card"), true],
    ]);
    expect(natural.filter(([kind]) => kind === "band").every(([, , shown]) => !shown)).toBe(true);
    for (const [kind, type] of [
      ["frame", "frame"],
      ["card", "card"],
    ] as const) {
      expect(
        displayed(drawWithoutAncestorCards("groups/group_child_member", [hideAll(type)])),
      ).toEqual(flip(kind));
    }
  });
});
