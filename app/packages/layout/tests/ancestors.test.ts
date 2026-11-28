import { readFileSync } from "node:fs";
import path from "node:path";
import {
  type ElementAddress,
  isLoadError,
  loadManifest,
  type Manifest,
  type PlaceKey,
  sameAddress,
  samePlaceKey,
} from "@timetoalign/tilie-core";
import { manifestElements } from "@timetoalign/tilie-core/drawing";
import { Rational } from "@timetoalign/tilie-core/numbers";
import type { Graphical } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  type DrawnElement,
  draw,
  manifestLayer,
  type Placement,
  type TextElement,
  TextMeasure,
  timestampSegments,
} from "../src/index.ts";
import {
  at,
  bandOrder,
  baseOf,
  child,
  drawFixture,
  edit,
  element,
  HIDDEN_ANCESTOR_CARDS,
  linearMap,
  loadFile,
  metrics,
  quarters,
  set,
  target,
  unturned,
} from "./support.ts";

const only = (select: object, set: object): Graphical[] => [{ rules: [{ select, set }] }];
/**
 * A group fixture drawn without its ancestor cards (section 8.8), the subject here being the
 * ancestor lines in the member's own card; `ancestor-cards.test.ts` draws the cards.
 */
const drawGroup = (name: string, extra: Graphical[] = [], placement?: Placement) =>
  drawFixture(`groups/${name}`, [HIDDEN_ANCESTOR_CARDS, ...extra], placement);

/** Every drawing of an address, in descriptor order. */
const all = (drawing: Drawing, address: ElementAddress): DrawnElement[] =>
  drawing.elements.filter((item) => sameAddress(item.address, address));
/** The card of `member`, in the frame of `group_1`, the one group of these manifests. */
const card = (drawing: Drawing, member: string) =>
  element(drawing, at(member, "card")) as DrawnElement & { height: number };
const xOf = (drawing: Drawing, member: string) =>
  (element(drawing, at(member)) as { xs: number }).xs;

/** Every drawing of an address in the card of `member` in `group_1`, in descriptor order. */
function inCard(drawing: Drawing, member: string, address: ElementAddress): DrawnElement[] {
  const range = drawing.boxes.find(
    (box) =>
      box.kind === "card" && box.key !== null && samePlaceKey(box.key, { item: "group_1", member }),
  )?.range;
  if (range === undefined) throw new Error(`no card of ${member}`);
  return drawing.elements
    .slice(range.start, range.end)
    .filter((item) => sameAddress(item.address, address));
}

/** The top and bottom of the card keyed `key` in `drawing`, as `{y1, y2}`. */
function cardSpan(drawing: Drawing, key: PlaceKey): { readonly y1: number; readonly y2: number } {
  const card = drawing.boxes.find(
    (box) => box.kind === "card" && box.key !== null && samePlaceKey(box.key, key),
  );
  if (card === undefined) throw new Error("no such card");
  return { y1: card.y, y2: card.y + card.height };
}

describe("group_child_member: one ancestor", () => {
  const drawing = drawGroup("group_child_member");

  it("runs the ancestor line on to the left and ends it with its own arrowhead", () => {
    expect(element(drawing, at("piece"))).toMatchObject({
      type: "ancestor",
      xs: 108.61962890625,
      xe: 520.61962890625,
      y: 85.18359375,
      start: "chevrons",
      end: "arrowhead",
    });
    expect(element(drawing, at("piece")).style).toMatchObject({
      stroke: "#00CC00",
      fill: "#00CC00",
      "stroke-width": 3,
      "stroke-dasharray": "none",
      opacity: 0.35,
    });
    expect(xOf(drawing, "second-half")).toBe(120.61962890625);
    expect(element(drawing, at("second-half"))).toMatchObject({
      y: 47.20703125,
      end: "diamond",
    });
    expect(card(drawing, "second-half").height).toBe(67.37890625);
  });

  it("draws no mark of the member's start or end, its origin and length hidden there", () => {
    expect(all(drawing, at("second-half", "start"))).toEqual([]);
    expect(all(drawing, at("second-half", "end"))).toEqual([]);
    // The member's own start and end are its named timestamps `origin` and `length`, drawn once
    // each, on its own line: their secondary coordinates on `piece` are hidden by the defaults.
    expect(all(drawing, at("timestamp_3"))).toMatchObject([
      { x: 120.61962890625, yt: 48.70703125, corners: unturned(61.70703125) },
    ]);
    expect(all(drawing, at("timestamp_4"))).toMatchObject([
      { x: 520.61962890625, yt: 48.70703125, corners: unturned(61.70703125) },
    ]);
    expect(all(drawing, at("timestamp_3", "coordinate"))).toMatchObject([
      { text: "0 ♩", baseline: 72.06103515625 },
    ]);
    expect(all(drawing, at("timestamp_4", "coordinate"))).toMatchObject([
      { text: "8 ♩", baseline: 72.06103515625 },
    ]);
    expect(all(drawing, at("timestamp_3")).map((item) => item.style.opacity)).toEqual([1]);
  });

  it("draws the member's origin and length on the ancestor line where a rule shows them", () => {
    const shown = drawGroup("group_child_member", [
      { rules: [{ select: { coordinates: "secondary" }, set: { display: "inline" } }] },
    ]);
    const wedges = (id: string) =>
      inCard(shown, "second-half", at(id)).flatMap((item) =>
        item.type === "wedge" ? [[item.x, item.yt, item.style.opacity, item.style.rotation]] : [],
      );
    // In the member's card: on `piece`'s line first (section 8.5), faded with it and turned by
    // the defaults, then on the member's own line.
    expect(wedges("timestamp_3")).toEqual([
      [120.61962890625, 86.68359375, 0.35, -45],
      [120.61962890625, 48.70703125, 1, 0],
    ]);
    expect(wedges("timestamp_4")).toEqual([
      [520.61962890625, 86.68359375, 0.35, -45],
      [520.61962890625, 48.70703125, 1, 0],
    ]);
    const labels = (id: string) =>
      inCard(shown, "second-half", at(id, "coordinate")).flatMap((item) =>
        item.type === "label" ? [[item.text, item.coordinate, item.style.opacity]] : [],
      );
    expect(labels("timestamp_3")).toEqual([
      ["8 ♩", { unit: "quarters", value: Rational.of(8n) }, 0.35],
      ["0 ♩", { unit: "quarters", value: Rational.of(0n) }, 1],
    ]);
    expect(labels("timestamp_4")).toEqual([
      ["16 ♩", { unit: "quarters", value: Rational.of(16n) }, 0.35],
      ["8 ♩", { unit: "quarters", value: Rational.of(8n) }, 1],
    ]);
  });

  it("names the ancestor in the name column, small and grey", () => {
    expect(element(drawing, at("piece", "name"))).toMatchObject({
      type: "name",
      x: 24,
      baseline: 88.29931640625,
      text: "Piece",
    });
    expect(element(drawing, at("piece", "name")).style).toMatchObject({
      fill: "#6B7280",
      "font-size": 9,
      opacity: 1,
    });
  });
});

describe("group_grandchild: every ancestor shown", () => {
  const drawing = drawGroup("group_grandchild");

  it("draws one row per ancestor, the parent nearest", () => {
    expect(element(drawing, at("score"))).toMatchObject({
      type: "ancestor",
      xs: 99.70361328125,
      xe: 523.70361328125,
      y: 99.18359375,
      start: "chevrons",
      end: "chevrons",
    });
    expect(element(drawing, at("movement"))).toMatchObject({
      type: "ancestor",
      xs: 99.70361328125,
      xe: 511.70361328125,
      y: 85.18359375,
      start: "chevrons",
      end: "diamond",
    });
    expect(xOf(drawing, "theme")).toBe(111.70361328125);
    expect(element(drawing, at("theme"))).toMatchObject({ y: 47.20703125 });
    expect(card(drawing, "theme").height).toBe(81.37890625);
  });

  it("draws nothing on either ancestor line and names each in its row", () => {
    expect(all(drawing, at("theme", "start"))).toEqual([]);
    expect(all(drawing, at("theme", "end"))).toEqual([]);
    // The member's own `origin` and `length`, below its line, nearer it than the ancestor band.
    expect(all(drawing, at("timestamp_3"))).toMatchObject([
      { yt: 48.70703125, corners: unturned(61.70703125) },
    ]);
    expect(all(drawing, at("timestamp_4"))).toMatchObject([
      { yt: 48.70703125, corners: unturned(61.70703125) },
    ]);
    expect(element(drawing, at("timestamp_3", "coordinate"))).toMatchObject({
      text: "0 ♩",
      baseline: 72.06103515625,
    });
    expect(element(drawing, at("timestamp_4", "coordinate"))).toMatchObject({
      text: "8 ♩",
      baseline: 72.06103515625,
    });
    expect(element(drawing, at("score", "name"))).toMatchObject({
      baseline: 102.29931640625,
      text: "Score",
    });
    expect(element(drawing, at("movement", "name"))).toMatchObject({
      baseline: 88.29931640625,
      text: "Movement",
    });
  });

  it("counts the outer chevron tip in the right edge", () => {
    expect(drawing.width).toBe(559.70361328125);
  });

  it("orders the ancestors' elements first within each group (section 8.5)", () => {
    const start = drawing.elements.findIndex((item) =>
      sameAddress(item.address, at("theme", "card")),
    );
    const end = drawing.elements.findIndex((item) =>
      sameAddress(item.address, at("recording", "card")),
    );
    expect(drawing.elements.slice(start + 1, end).map((item) => [item.type, item.address])).toEqual(
      [
        ["ancestor", at("score")],
        ["ancestor", at("movement")],
        ["timeline", at("theme")],
        ["wedge", at("timestamp_3")],
        ["wedge", at("timestamp_4")],
        ["name", at("score", "name")],
        ["name", at("movement", "name")],
        ["name", at("theme", "name")],
        ["label", at("timestamp_3", "coordinate")],
        ["label", at("timestamp_4", "coordinate")],
        ["cross_section", at("timestamp_3", "line")],
        ["cross_section", at("timestamp_3", "line")],
        ["cross_section", at("timestamp_4", "line")],
        ["cross_section", at("timestamp_4", "line")],
      ],
    );
    const texts = drawing.elements
      .slice(start + 1, end)
      .filter((item) => item.type === "label")
      .map((item) => (item as { text: string }).text);
    expect(texts).toEqual(["0 ♩", "8 ♩"]);
  });
});

describe("group_grandchild_parent_on_top: an ancestor line on each side", () => {
  const drawing = drawGroup("group_grandchild_parent_on_top");
  const recordOf = (member: string) =>
    drawing.boxes.find(
      (item) =>
        item.kind === "card" &&
        item.key !== null &&
        samePlaceKey(item.key, { item: "group_1", member }),
    );

  it("lays movement above the member and score below, each by its own band order", () => {
    expect(element(drawing, at("movement"))).toMatchObject({
      type: "ancestor",
      xs: 99.70361328125,
      xe: 511.70361328125,
      y: 47.8046875,
      start: "chevrons",
      end: "diamond",
    });
    expect(element(drawing, at("score"))).toMatchObject({
      type: "ancestor",
      xs: 99.70361328125,
      xe: 523.70361328125,
      y: 99.78125,
      start: "chevrons",
      end: "chevrons",
    });
    expect(element(drawing, at("theme"))).toMatchObject({ y: 61.8046875 });
    expect(recordOf("theme")).toMatchObject({ y: 32.8046875, height: 81.9765625 });
    // Its root's row, its markers band and the two ancestor bands.
    expect(recordOf("theme")?.contentCount).toBe(4);
  });

  it("draws the member's own wedges below its line and names each ancestor in its row", () => {
    expect(all(drawing, at("theme", "start"))).toEqual([]);
    expect(all(drawing, at("theme", "end"))).toEqual([]);
    expect(all(drawing, at("timestamp_3"))).toMatchObject([
      { yt: 63.3046875, corners: unturned(76.3046875) },
    ]);
    expect(element(drawing, at("timestamp_3", "coordinate"))).toMatchObject({
      baseline: 86.65869140625,
    });
    expect(
      ["score", "movement"].map(
        (id) => (element(drawing, at(id, "name")) as { baseline: number }).baseline,
      ),
    ).toEqual([102.89697265625, 50.92041015625]);
  });

  it("crosses the ancestor lines on both sides with the member's cross-section lines", () => {
    const theme = drawing.axes.find((axis) => axis.address.id === "theme" && axis.marker !== null);
    if (theme === undefined) throw new Error("no line of theme");
    const card = cardSpan(drawing, theme.card);
    expect(theme.marker?.crossSection.span).toEqual(card);
    const manifest = edit("groups/group_grandchild_parent_on_top", {
      type: "add",
      into: target("theme"),
      timestamp: { name: "Here", coordinate: [2, 1], display: ["cross_section"] },
      ids: ["here"],
    });
    const edited = draw(
      manifest,
      DEFAULT_PLACEMENT,
      [DEFAULT_LAYER, HIDDEN_ANCESTOR_CARDS, manifestLayer(manifest)],
      metrics,
    );
    const crossing = element(edited, at("here", "line")) as DrawnElement & {
      x: number;
      y1: number;
      y2: number;
    };
    expect([crossing.x, crossing.y1, crossing.y2]).toEqual([
      111.70361328125 + 100,
      card.y1,
      card.y2,
    ]);
  });
});

describe("group_parents_mixed: ancestors of three number types", () => {
  const drawing = drawGroup("group_parents_mixed");

  it("starts and ends each ancestor line as its offsets and length say", () => {
    expect(element(drawing, at("sonata"))).toMatchObject({
      xs: 101.0302734375,
      xe: 513.0302734375,
      y: 85.18359375,
      start: "chevrons",
      end: "circle",
    });
    expect(element(drawing, at("session"))).toMatchObject({
      xs: 101.0302734375,
      xe: 525.0302734375,
      y: 160.66015625,
      start: "chevrons",
      end: "chevrons",
    });
    // take's map stack lies above its line, its markers band below, before its ancestor band:
    // session lies 30.9765625 + 7 below take.
    expect(element(drawing, at("take"))).toMatchObject({ y: 122.68359375 });
    expect(element(drawing, at("page"))).toMatchObject({
      xs: 113.0302734375,
      xe: 525.0302734375,
      y: 236.0390625,
      start: "circle",
      end: "chevrons",
    });
    expect(element(drawing, at("page")).style["stroke-dasharray"]).toBe("3 3");
    expect(xOf(drawing, "exposition")).toBe(113.0302734375);
  });

  it("names each ancestor in its row", () => {
    expect(
      ["sonata", "session", "page"].map(
        (id) => (element(drawing, at(id, "name")) as { baseline: number }).baseline,
      ),
    ).toEqual([88.29931640625, 163.77587890625, 239.15478515625]);
  });

  it("labels the members' origin and length in each ancestor's number type where shown", () => {
    const shown = drawGroup("group_parents_mixed", [
      { rules: [{ select: { coordinates: "secondary" }, set: { display: "inline" } }] },
    ]);
    /** The coordinate labels of `id` drawn in the card of `member`, in descriptor order. */
    const texts = (member: string, id: string) =>
      inCard(shown, member, at(id, "coordinate")).map((item) => (item as { text: string }).text);
    expect([texts("exposition", "timestamp_3"), texts("exposition", "timestamp_4")]).toEqual([
      ["16 ♩", "0 ♩"],
      ["48 ♩", "32 ♩"],
    ]);
    expect([texts("take", "timestamp_7"), texts("take", "timestamp_8")]).toEqual([
      ["30″", "0″"],
      ["55.5″", "25.5″"],
    ]);
    expect([texts("system", "timestamp_5"), texts("system", "timestamp_6")]).toEqual([
      ["0 px", "0 px"],
      ["600 px", "600 px"],
    ]);
  });
});

describe("single changes to group_child_member", () => {
  const member = (drawing: Drawing) => ({
    x0: xOf(drawing, "second-half"),
    y: (element(drawing, at("second-half")) as { y: number }).y,
    ya: (element(drawing, at("piece")) as { y: number }).y,
    height: card(drawing, "second-half").height,
  });

  it("keeps the ancestor line on the side its own band order gives, whatever the member's", () => {
    const order = bandOrder(
      ["children", "conversion_maps", "markers"],
      ["regions", "flow_control"],
    );
    const manifest = edit("groups/group_child_member", set("second-half", { order }));
    const drawing = draw(
      manifest,
      DEFAULT_PLACEMENT,
      [DEFAULT_LAYER, HIDDEN_ANCESTOR_CARDS, manifestLayer(manifest)],
      metrics,
    );
    // The member's markers band lies above its line; `piece`'s own order keeps it below.
    expect(member(drawing)).toEqual({
      x0: 120.61962890625,
      y: 67.78125,
      ya: 81.78125,
      height: 63.9765625,
    });
    expect(element(drawing, at("timestamp_3"))).toMatchObject({
      yt: 66.28125,
      corners: unturned(53.28125),
    });
    expect(element(drawing, at("timestamp_3", "coordinate"))).toMatchObject({
      baseline: 49.15869140625,
    });
  });

  it("takes an ancestor row's pitch from its name's font size", () => {
    const drawing = drawGroup(
      "group_child_member",
      only({ element: "name", inside: "ancestor" }, { "font-size": 20 }),
    );
    expect(member(drawing)).toEqual({
      x0: 120.61962890625,
      y: 47.20703125,
      ya: 89.82421875,
      height: 76.66015625,
    });
    expect(element(drawing, at("piece", "name"))).toMatchObject({ baseline: 96.748046875 });
  });

  it("moves x0 by eight stroke widths of a line running on to the left", () => {
    const drawing = drawGroup(
      "group_child_member",
      only({ element: "ancestor" }, { "stroke-width": 5 }),
    );
    expect(member(drawing)).toEqual({
      x0: 136.61962890625,
      y: 47.20703125,
      ya: 85.18359375,
      height: 67.37890625,
    });
    expect(element(drawing, at("piece"))).toMatchObject({ xs: 116.61962890625 });
  });

  it("lets a wedge of the ancestor's own timestamp without a label reach w / 2 + 13", () => {
    const manifest = edit("groups/group_child_member", {
      type: "add",
      into: target("piece"),
      timestamp: { name: "Wedge", coordinate: [12, 1], display: ["wedge"] },
      ids: ["wedge"],
    });
    const drawing = draw(
      manifest,
      DEFAULT_PLACEMENT,
      [DEFAULT_LAYER, HIDDEN_ANCESTOR_CARDS, manifestLayer(manifest)],
      metrics,
    );
    expect(member(drawing)).toEqual({
      x0: 120.61962890625,
      y: 47.20703125,
      ya: 85.18359375,
      height: 74.87890625,
    });
    expect(element(drawing, at("wedge"))).toMatchObject({
      x: 320.61962890625,
      yt: 86.68359375,
      corners: unturned(99.68359375),
    });
  });

  it("counts the coordinate label of the ancestor's own timestamp as a centred label for x0", () => {
    const manifest = edit("groups/group_child_member", {
      type: "add",
      into: target("piece"),
      timestamp: { name: "Start", coordinate: [8, 1], display: ["wedge", "coordinate"] },
      ids: ["start"],
    });
    const drawing = draw(
      manifest,
      DEFAULT_PLACEMENT,
      [
        DEFAULT_LAYER,
        HIDDEN_ANCESTOR_CARDS,
        ...only({ element: "label", inside: "ancestor" }, { "font-size": 150 }),
        manifestLayer(manifest),
      ],
      metrics,
    );
    expect(member(drawing)).toEqual({
      x0: 130.93359375,
      y: 47.20703125,
      ya: 85.18359375,
      height: 251.48828125,
    });
    expect(element(drawing, at("start", "coordinate"))).toMatchObject({
      text: "8 ♩",
      x: 130.93359375,
      baseline: 240.9169921875,
    });
  });

  it("gives a hidden ancestor no room", () => {
    const drawing = drawGroup(
      "group_child_member",
      only({ addresses: [at("piece")] }, { display: "none" }),
    );
    expect(drawing.elements.filter((item) => item.type === "ancestor")).toEqual([]);
    expect(all(drawing, at("piece", "name"))).toEqual([]);
    expect(all(drawing, at("timestamp_3"))).toHaveLength(1);
    expect(xOf(drawing, "second-half")).toBe(96.61962890625);
    expect((element(drawing, at("second-half")) as { y: number }).y).toBe(47.20703125);
    expect(card(drawing, "second-half").height).toBe(49.37890625);
  });

  it("keeps the ancestor band of a member whose line is hidden, and nothing else", () => {
    const drawing = drawGroup(
      "group_child_member",
      only({ addresses: [at("second-half")] }, { display: "none" }),
    );
    const range = drawing.boxes.find(
      (item) =>
        item.kind === "card" &&
        item.key !== null &&
        samePlaceKey(item.key, { item: "group_1", member: "second-half" }),
    )?.range;
    expect(
      drawing.elements.slice(range?.start, range?.end).map((item) => [item.type, item.address]),
    ).toEqual([
      ["card", at("second-half", "card")],
      ["ancestor", at("piece")],
      ["name", at("piece", "name")],
    ]);
    expect(all(drawing, at("second-half"))).toEqual([]);
    expect(drawing.boxes.filter((box) => box.band?.timeline === "second-half")).toEqual([]);
    expect(card(drawing, "second-half")).toMatchObject({ y: 32.8046875, height: 43.40234375 });
    expect(element(drawing, at("piece"))).toMatchObject({
      type: "ancestor",
      xs: 99.70361328125,
      xe: 511.70361328125,
      y: 61.20703125,
    });
  });

  it("keeps the ancestor band B beyond a wide member line's stroke", () => {
    // `piece` lays its children below its line, so its line lies above the member's, whose
    // markers band (following `piece`'s order) stays below: nothing but the stroke lies between.
    const order = bandOrder(
      [],
      ["children", "conversion_maps", "markers", "regions", "flow_control"],
    );
    const manifest = edit("groups/group_child_member", set("piece", { order }));
    const drawing = draw(
      manifest,
      DEFAULT_PLACEMENT,
      [
        DEFAULT_LAYER,
        HIDDEN_ANCESTOR_CARDS,
        ...only({ addresses: [at("second-half")] }, { "stroke-width": 16 }),
        manifestLayer(manifest),
      ],
      metrics,
    );
    expect(member(drawing)).toEqual({
      x0: 120.61962890625,
      y: 66.8046875,
      ya: 47.8046875,
      height: 75.4765625,
    });
  });
});

describe("the cascade on each drawing of an address", () => {
  const manifest = loadFile("groups/group_child_member");
  const styleOf = (drawing: Drawing, address: ElementAddress) =>
    all(drawing, address).map((item) => item.style.fill);

  it("passes an ancestor line's style to its name and the coordinates drawn on it", () => {
    // Without the default layer the secondary coordinates are shown (section 2).
    const drawing = draw(
      manifest,
      DEFAULT_PLACEMENT,
      [HIDDEN_ANCESTOR_CARDS, ...only({ addresses: [at("piece")] }, { fill: "#112233" })],
      metrics,
    );
    // `timestamp_3` on `piece`'s line in the member's card, on the member's own line, then, a
    // groupstamp, on `recording`'s line in its card.
    expect(styleOf(drawing, at("timestamp_3"))).toEqual(["#112233", "none", "none"]);
    expect(styleOf(drawing, at("timestamp_4", "coordinate"))).toEqual(["#112233", "none", "none"]);
    expect(styleOf(drawing, at("piece", "name"))).toEqual(["#112233"]);
  });

  it("matches inside: ancestor on the coordinates of the ancestor line alone", () => {
    const layers = (extra: Graphical[]) => [
      DEFAULT_LAYER,
      HIDDEN_ANCESTOR_CARDS,
      ...only({ coordinates: "secondary" }, { display: "inline" }),
      ...extra,
      manifestLayer(manifest),
    ];
    const inside = draw(
      manifest,
      DEFAULT_PLACEMENT,
      layers(only({ element: "wedge", inside: "ancestor" }, { fill: "#123456" })),
      metrics,
    );
    expect(styleOf(inside, at("timestamp_3"))).toEqual(["#123456", "#000000", "#000000"]);
    const byId = draw(
      manifest,
      DEFAULT_PLACEMENT,
      layers(only({ addresses: [at("timestamp_3")] }, { fill: "#654321" })),
      metrics,
    );
    expect(styleOf(byId, at("timestamp_3"))).toEqual(["#654321", "#654321", "#654321"]);
  });
});

describe("a member's cross-section lines cross its whole card", () => {
  const here = {
    type: "add",
    into: target("middle"),
    timestamp: { name: "Here", coordinate: [2, 1], display: ["cross_section"] },
    ids: ["here"],
  };
  const drawEdited = (manifest: Manifest, extra: Graphical[] = []) =>
    draw(
      manifest,
      DEFAULT_PLACEMENT,
      [DEFAULT_LAYER, HIDDEN_ANCESTOR_CARDS, ...extra, manifestLayer(manifest)],
      metrics,
    );
  const yOf = (drawing: Drawing, id: string) => (element(drawing, at(id)) as { y: number }).y;
  /** The pieces of the cross-section line of the timestamp `id`, as `[x, y1, y2]`. */
  const piecesOf = (drawing: Drawing, id: string) =>
    all(drawing, at(id, "line")).flatMap((item) =>
      item.type === "cross_section" ? [[item.x, item.y1, item.y2]] : [],
    );
  /** Whether every drawn line's marker spans the card that draws it, top to bottom. */
  const spansCards = (drawing: Drawing) =>
    drawing.axes
      .filter((axis) => axis.marker !== null)
      .every((axis) => {
        const card = cardSpan(drawing, axis.card);
        const span = axis.marker?.crossSection.span;
        return span?.y1 === card.y1 && span?.y2 === card.y2;
      });

  it("runs across the member's card, its ancestor line below the member included", () => {
    const drawing = drawEdited(edit("groups/group_parent_both", here));
    expect([yOf(drawing, "middle"), yOf(drawing, "piece")]).toEqual([47.20703125, 85.18359375]);
    const { y1, y2 } = cardSpan(drawing, { item: "group_1", member: "middle" });
    expect(piecesOf(drawing, "here")).toEqual([[xOf(drawing, "middle") + 100, y1, y2]]);
    expect(spansCards(drawing)).toBe(true);
  });

  it("runs across the member's card from a descendant of the member", () => {
    const manifest = edit("groups/group_parent_both", here, child("middle", "inner", 1, 2), {
      type: "add",
      into: target("inner"),
      timestamp: { name: "In", coordinate: [1, 1], display: ["cross_section"] },
      ids: ["in"],
    });
    const drawing = drawEdited(manifest);
    const { y1, y2 } = cardSpan(drawing, { item: "group_1", member: "middle" });
    expect(piecesOf(drawing, "in")).toEqual([[xOf(drawing, "middle") + 100, y1, y2]]);
    expect(spansCards(drawing)).toBe(true);
  });

  it("runs across the member's card where its ancestor line is not displayed", () => {
    const drawing = drawEdited(edit("groups/group_parent_both", here), [
      { rules: [{ select: { addresses: [at("piece")] }, set: { display: "none" } }] },
    ]);
    expect(all(drawing, at("piece"))).toEqual([]);
    const { y1, y2 } = cardSpan(drawing, { item: "group_1", member: "middle" });
    expect(piecesOf(drawing, "here")).toEqual([[xOf(drawing, "middle") + 100, y1, y2]]);
  });

  it("spans every card of a recorded session", () => {
    const text = readFileSync(
      path.join(import.meta.dirname, "data", "clair-de-lune-session.yaml"),
      "utf8",
    );
    const manifest = loadManifest(text);
    if (isLoadError(manifest)) throw new Error(manifest.problems[0]?.message);
    expect(spansCards(drawEdited(manifest))).toBe(true);
  });
});

describe("named timestamps of an ancestor, on its line in the member's card", () => {
  // `piece` (16 quarters) holds `second-half` at 8 for 8: the window on `piece`'s axis is 8 to 16,
  // its ends included. Four timestamps of `piece`, each given its name in lower case: `before` at 4
  // (outside), `b` at 8 (the start: wedge and name), `c` at 12 (wedge, name,
  // line), `d` at 16 (the end: wedge alone).
  const stamp = (name: string, coordinate: number, display: readonly string[]) => ({
    type: "add",
    into: target("piece"),
    timestamp: { name, coordinate: [coordinate, 1], display },
    ids: [name.toLowerCase()],
  });
  const manifest = edit(
    "groups/group_child_member",
    stamp("Before", 4, ["wedge", "name", "cross_section"]),
    stamp("B", 8, ["wedge", "name"]),
    stamp("C", 12, ["wedge", "name", "cross_section"]),
    stamp("D", 16, ["wedge"]),
  );
  const layers = (extra: Graphical[]) => [DEFAULT_LAYER, ...extra, manifestLayer(manifest)];
  const drawing = draw(manifest, DEFAULT_PLACEMENT, layers([HIDDEN_ANCESTOR_CARDS]), metrics);
  const measure = new TextMeasure(metrics);
  const h = measure.lineHeight(9);
  const a = measure.ascent(9);
  // The member's line at 47.20703125, `piece`'s line one ancestor row below at 85.18359375, the
  // member drawn from x0 = 120.61962890625 to x0 + 400 (the fixture's quantities above).
  const x0 = 120.61962890625;
  const ya = 85.18359375;

  it("draws those whose position lies within the member's span, its ends included", () => {
    expect(all(drawing, at("before"))).toEqual([]);
    expect(all(drawing, at("before", "line"))).toEqual([]);
    expect(
      ["b", "c", "d"].map((id) => {
        const wedge = element(drawing, at(id));
        return wedge.type === "wedge" ? [wedge.x, wedge.yt, baseOf(wedge)] : [];
      }),
    ).toEqual([
      [x0, ya + 1.5, ya + 14.5],
      [x0 + 200, ya + 1.5, ya + 14.5],
      [x0 + 400, ya + 1.5, ya + 14.5],
    ]);
  });

  it("stacks their labels in one first fit, tiers counted in lines", () => {
    // `B` at x0 and `C` at x0 + 200 meet nothing: both take tier 1. The secondary coordinates of
    // the member's `origin` and `length` on `piece` are hidden and take no room.
    expect(
      ["b", "c"].map((id) => {
        const label = element(drawing, at(id, "name"));
        return label.type === "label" ? [label.text, label.x, label.baseline] : [];
      }),
    ).toEqual([
      ["B", x0, ya + (1.5 + 13 + 2) + a],
      ["C", x0 + 200, ya + (1.5 + 13 + 2) + a],
    ]);
    // One line of labels on the row's outer side: its outer half is 1.5 + 13 + 2 + h(9) in the
    // place of 7 (67.37890625 as `group_child_member` draws it).
    expect(card(drawing, "second-half").height).toBe(67.37890625 - 7 + (1.5 + 13 + 2 + h));
  });

  it("draws the line, the primary wedge and the labels at full opacity", () => {
    const opacities = [
      at("b"),
      at("b", "name"),
      at("c"),
      at("c", "name"),
      at("c", "line"),
      at("d"),
    ].map((address) => element(drawing, address).style.opacity);
    expect(opacities).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it("runs the line across the member's card, its gap measured out from the ancestor line", () => {
    // `C` draws its wedge (tip 1.5 below `piece`'s line) and its name in tier 1, which ends
    // `1.5 + 13 + 2 + h(9)` below it.
    const { y1, y2 } = cardSpan(drawing, { item: "group_1", member: "second-half" });
    expect(
      all(drawing, at("c", "line")).map((item) =>
        item.type === "cross_section" ? [item.x, item.y1, item.y2] : [],
      ),
    ).toEqual([
      [x0 + 200, y1, ya + 1.5],
      [x0 + 200, ya + (1.5 + 13 + 2 + h), y2],
    ]);
  });

  it("gives the anchors a segment in the member's card, never in the ancestor card", () => {
    const shown = draw(manifest, DEFAULT_PLACEMENT, layers([]), metrics);
    const { y1, y2 } = cardSpan(shown, { item: "group_1", member: "second-half" });
    // The ancestor card of `piece` draws `C` as `piece`'s own timestamp, its line across that
    // card in two pieces too; its segment is the member card's alone (sections 8.7, 8.8). The
    // ancestor card is aligned to the member, so its row `second-half` starts at the member's x0.
    expect(all(shown, at("c", "line")).length).toBe(4);
    expect(timestampSegments(shown.axes, "c")).toEqual([
      { x: xOf(shown, "second-half") + 200, y1, y2 },
    ]);
  });
});

describe("the labels of a stack on an ancestor line", () => {
  const manifest = edit("groups/group_child_member", {
    type: "add",
    into: target("piece"),
    timestamp: {
      name: "Start",
      coordinate: [8, 1],
      display: ["wedge", "name", "id", "coordinate"],
    },
    ids: ["start"],
  });
  const labels = (layers: Parameters<typeof draw>[2]) =>
    draw(manifest, DEFAULT_PLACEMENT, layers, metrics)
      .elements.filter((item) => item.type === "label" && item.address.id === "start")
      .map((item) => [(item as TextElement).text, (item as TextElement).coordinate]);
  const shown = [
    ["Start", undefined],
    ["start", undefined],
    ["8 ♩", { unit: "quarters", value: Rational.of(8n) }],
  ];

  it("carry a coordinate on the coordinate label only, as a markers band's do", () => {
    expect(labels([DEFAULT_LAYER, HIDDEN_ANCESTOR_CARDS, manifestLayer(manifest)])).toEqual(shown);
    expect(labels([DEFAULT_LAYER, manifestLayer(manifest)])).toEqual([...shown, ...shown]);
  });
});

/** The `add` command for a region of `timeline` over `[start, end]` quarters. */
const regionOf = (timeline: string, id: string, name: string, start: number, end: number) => ({
  type: "add",
  into: target(timeline),
  region: { id, name, start: quarters(start), end: quarters(end), meta: {} },
});

/**
 * `group_child_member` with the regions `before` [0, 8], `out` [0, 4], `cross` [4, 10] and `in`
 * [10, 14] and the LinearMap `tempo` on `piece`, or the subset `commands` names.
 */
const piecesBands = (...ids: readonly string[]) => {
  const all = {
    tempo: linearMap("piece", "tempo"),
    before: regionOf("piece", "before", "Before", 0, 8),
    out: regionOf("piece", "out", "Out", 0, 4),
    cross: regionOf("piece", "cross", "Cross", 4, 10),
    in: regionOf("piece", "in", "In", 10, 14),
  };
  return edit("groups/group_child_member", ...ids.map((id) => all[id as keyof typeof all]));
};

describe("an ancestor line's bands", () => {
  const manifest = piecesBands("tempo", "before", "out", "cross", "in");
  const layers = (extra: Graphical[] = []) => [
    DEFAULT_LAYER,
    HIDDEN_ANCESTOR_CARDS,
    ...extra,
    manifestLayer(manifest),
  ];
  const drawing = draw(manifest, DEFAULT_PLACEMENT, layers(), metrics);
  const x0 = 120.61962890625;
  const ya = 85.28125;
  const braces = (shown: Drawing) =>
    inCard(shown, "second-half", at("cross"))
      .concat(inCard(shown, "second-half", at("in")))
      .flatMap((item) =>
        item.type === "region"
          ? [[item.address.id, item.x1, item.x2, item.xm, item.yb, item.ya]]
          : [],
      );

  it("draws no map on the line: the member's own line inherits it", () => {
    expect((element(drawing, at("piece")) as { y: number }).y).toBe(ya);
    expect((element(drawing, at("second-half")) as { y: number }).y).toBe(47.3046875);
    expect(inCard(drawing, "second-half", at("tempo"))).toMatchObject([
      { type: "map", xs: x0, xe: x0 + 400, yc: 41.8046875, spacing: 2 },
    ]);
  });

  it("draws the regions meeting the stretch, clipped to it, below the line", () => {
    expect(braces(drawing)).toEqual([
      ["cross", x0, x0 + 100, x0 + 50, 90.78125, 96.78125],
      ["in", x0 + 100, x0 + 300, x0 + 200, 90.78125, 96.78125],
    ]);
    const labels = ["cross", "in"].map((id) => element(drawing, at(id, "label")));
    expect(labels).toMatchObject([
      { text: "Cross", x: x0 + 50, baseline: 107.13525390625, anchor: "middle" },
      { text: "In", x: x0 + 200, baseline: 107.13525390625, anchor: "middle" },
    ]);
    for (const id of ["before", "out"]) {
      expect(all(drawing, at(id))).toEqual([]);
      expect(all(drawing, at(id, "label"))).toEqual([]);
    }
    expect(card(drawing, "second-half").height).toBe(84.453125);
  });

  it("fades what the band draws with the line, each element at its own address", () => {
    const drawn = ["cross", "in"].map((id) => element(drawing, at(id)));
    expect(drawn.map((item) => item.style.opacity)).toEqual([0.35, 0.35]);
    expect(element(drawing, at("tempo")).style.opacity).not.toBe(0.35);
    expect(["cross", "in"].map((id) => element(drawing, at(id, "label")).style.opacity)).toEqual([
      0.35, 0.35,
    ]);
    const reached = draw(
      manifest,
      DEFAULT_PLACEMENT,
      layers(only({ element: "region", inside: "ancestor" }, { stroke: "#ABCDEF" })),
      metrics,
    ).elements.filter((item) => item.type === "region" && item.style.stroke === "#ABCDEF");
    expect(reached.map((item) => item.address)).toEqual([at("cross"), at("in")]);
  });

  it("writes the member's map, then the braces first in the member's card, before the ancestor line", () => {
    const range = drawing.boxes.find(
      (box) =>
        box.kind === "card" &&
        box.key !== null &&
        samePlaceKey(box.key, { item: "group_1", member: "second-half" }),
    )?.range;
    if (range === undefined) throw new Error("no card of second-half");
    const drawn = drawing.elements.slice(range.start + 1, range.start + 5);
    expect(drawn.map((item) => [item.type, item.address])).toEqual([
      ["map", at("tempo")],
      ["region", at("cross")],
      ["region", at("in")],
      ["ancestor", at("piece")],
    ]);
  });

  it("hides the regions with their band, and gives their room back", () => {
    const hidden = draw(
      manifest,
      DEFAULT_PLACEMENT,
      layers(only({ addresses: [{ id: "piece", facet: "regions" }] }, { display: "none" })),
      metrics,
    );
    expect(braces(hidden)).toEqual([]);
    expect(all(hidden, at("cross", "label"))).toEqual([]);
    expect(inCard(hidden, "second-half", at("tempo"))).toHaveLength(1);
    expect(card(hidden, "second-half").height).toBe(67.4765625);
  });

  it("draws no band and takes no room where nothing meets the stretch", () => {
    const outside = piecesBands("before", "out");
    const shown = draw(
      outside,
      DEFAULT_PLACEMENT,
      [DEFAULT_LAYER, HIDDEN_ANCESTOR_CARDS, manifestLayer(outside)],
      metrics,
    );
    expect(card(shown, "second-half").height).toBe(67.37890625);
    expect((element(shown, at("piece")) as { y: number }).y).toBe(85.18359375);
    expect(inCard(shown, "second-half", at("before"))).toEqual([]);
    expect(inCard(shown, "second-half", at("out"))).toEqual([]);
  });

  it("is listed by core under the ancestor line, with what meets the stretch", () => {
    // `piece`'s keys in the member's card (held by the frame), but its name and the secondary
    // coordinates on it, which carry `coordinates`.
    const listed = manifestElements(manifest).filter(
      (key) =>
        key.inside.includes("frame") &&
        key.timeline === "piece" &&
        key.type !== "name" &&
        key.coordinates === undefined,
    );
    expect(listed.map((key) => [key.type, key.address])).toEqual([
      ["ancestor", at("piece")],
      ["band", { id: "piece", facet: "regions" }],
      ["region", at("cross")],
      ["label", at("cross", "label")],
      ["region", at("in")],
      ["label", at("in", "label")],
    ]);
    const inherited = manifestElements(manifest).filter(
      (key) => key.inside.includes("frame") && key.type === "map",
    );
    expect(inherited.map((key) => [key.timeline, key.address])).toEqual([
      ["second-half", at("tempo")],
    ]);
  });
});

describe("an ancestor line's bands and the ancestor card", () => {
  const manifest = edit(
    "groups/group_grandchild",
    linearMap("score", "tempo"),
    regionOf("movement", "dev", "Development", 8, 16),
  );
  const drawing = draw(
    manifest,
    DEFAULT_PLACEMENT,
    [DEFAULT_LAYER, manifestLayer(manifest)],
    metrics,
  );
  /**
   * The ordinates in the card keyed `key`: each ancestor or root line, the first map drawn (the
   * root's), the brace's arms.
   */
  const ordinates = (key: PlaceKey) => {
    const range = drawing.boxes.find(
      (box) => box.kind !== "band" && box.key !== null && samePlaceKey(box.key, key),
    )?.range;
    if (range === undefined) throw new Error("no such card");
    const within = drawing.elements.slice(range.start, range.end);
    const y = (id: string, types: readonly string[]) => {
      const found = within.find(
        (item) => sameAddress(item.address, at(id)) && types.includes(item.type),
      );
      if (found === undefined) throw new Error(`no ${id}`);
      return found.type === "map"
        ? found.yc
        : found.type === "region"
          ? found.yb
          : (found as { y: number }).y;
    };
    return {
      theme: y("theme", ["timeline", "child"]),
      movement: y("movement", ["ancestor", "child"]),
      score: y("score", ["ancestor", "timeline"]),
      tempo: y("tempo", ["map"]),
      dev: y("dev", ["region"]),
    };
  };

  it("lies on the card behind: each line and band at its height there", () => {
    const member = ordinates({ item: "group_1", member: "theme" });
    const behind = ordinates({ item: "group_1", member: "score" });
    expect(member.score - member.movement).toBe(34.4765625);
    expect(behind.score - behind.movement).toBe(34.4765625);
    expect([member.theme - member.tempo, member.dev - member.movement]).toEqual([5.5, 5.5]);
    expect([behind.score - behind.tempo, behind.dev - behind.movement]).toEqual([5.5, 5.5]);
    expect(card(drawing, "theme").height).toBe(101.953125);
  });
});
