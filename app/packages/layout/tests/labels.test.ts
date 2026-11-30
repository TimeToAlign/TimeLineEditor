import {
  type AxisValue,
  type ElementAddress,
  type Manifest,
  sameAddress,
} from "@timetoalign/tilie-core";
import type { Graphical } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  type DrawnElement,
  draw,
  type LeaderElement,
  type LineElement,
  manifestLayer,
  type RegionElement,
  type TextElement,
} from "../src/index.ts";
import { roundness } from "../src/line.ts";
import {
  at,
  build,
  child,
  edit,
  edited,
  load,
  loadFile,
  metrics,
  ordinatesOf,
  quarters,
  set,
  target,
} from "./support.ts";

/** `h(9)`, `a(9)` and `d(9)` of the bundled font metrics (section 5.1): 1901 and 483 of 2048. */
const H9 = ((1901 + 483) * 9) / 2048;
const A9 = (1901 * 9) / 2048;
const D9 = (483 * 9) / 2048;

/**
 * The rules of section 4 that hide the atomic sections, show every band and stroke the
 * leaders, as an application layer until the default layer holds them.
 */
const SECTION_4: Graphical = {
  rules: [
    { select: { element: "band", facet: "regions", inside: "band" }, set: { display: "inline" } },
    {
      select: { element: "band", facet: "flow_control", inside: "band" },
      set: { display: "inline" },
    },
    { select: { element: "region", class: "tts:AtomicSection" }, set: { display: "none" } },
    {
      select: { element: "leader" },
      set: { stroke: "#9CA3AF", "stroke-width": 0.5, "stroke-dasharray": "none" },
    },
  ],
};

const ATOMIC = "https://timetoalign.github.io/timetoshare/ns#AtomicSection";

/** The `add` command of a region named `name` on `timeline`, from `start` to `end`. */
const region = (
  timeline: string,
  id: string,
  name: string,
  start: AxisValue,
  end: AxisValue,
): object => ({ type: "add", into: target(timeline), region: { id, name, start, end, meta: {} } });

const drawn = (manifest: Parameters<typeof draw>[0], ...extra: Graphical[]): Drawing =>
  draw(
    manifest,
    DEFAULT_PLACEMENT,
    [DEFAULT_LAYER, SECTION_4, ...extra, manifestLayer(manifest)],
    metrics,
  );

const ofType = <T extends DrawnElement>(drawing: Drawing, type: T["type"]): T[] =>
  drawing.elements.filter((element): element is T => element.type === type);

const labelAt = (drawing: Drawing, address: ElementAddress): TextElement => {
  const found = ofType<TextElement>(drawing, "label").find((label) =>
    sameAddress(label.address, address),
  );
  if (found === undefined) throw new Error("no label");
  return found;
};

describe("two adjacent regions whose labels conflict", () => {
  const manifest = build(
    "score",
    16,
    region("score", "region_1", "development", quarters(0), quarters(2)),
    region("score", "region_2", "recapitulation", quarters(2), quarters(3)),
  );
  const x0 = 53.798828125;
  const [Yb, Ya] = [53.37890625, 59.37890625];

  it("keeps both braces in row 1", () => {
    const braces = ofType<RegionElement>(drawn(manifest), "region");
    expect(
      braces.map((brace) => [brace.address, brace.x1, brace.x2, brace.xm, brace.yb, brace.ya]),
    ).toEqual([
      [at("region_1"), x0, x0 + 50, x0 + 25, Yb, Ya],
      [at("region_2"), x0 + 50, x0 + 75, x0 + 62.5, Yb, Ya],
    ]);
  });

  it("moves the second label to tier 2 and joins it by a leader", () => {
    const drawing = drawn(manifest);
    expect(labelAt(drawing, at("region_1", "label")).baseline).toBe(69.73291015625);
    expect(labelAt(drawing, at("region_2", "label")).baseline).toBe(80.20947265625);
    expect(61.37890625 + A9).toBe(69.73291015625);
    expect(61.37890625 + H9 + A9).toBe(80.20947265625);
    const leaders = ofType<LeaderElement>(drawing, "leader");
    expect(leaders.map(({ address, x1, y1, x2, y2 }) => [address, x1, y1, x2, y2])).toEqual([
      [at("region_2", "leader"), x0 + 62.5, Ya, x0 + 62.5, 71.85546875],
    ]);
    const [leader] = leaders;
    expect([
      leader?.style.stroke,
      leader?.style["stroke-width"],
      leader?.style["stroke-dasharray"],
    ]).toEqual(["#9CA3AF", 0.5, "none"]);
  });

  it("draws the leaders after the marker labels and before the region labels", () => {
    const order = drawn(manifest).elements.map((element) =>
      element.type === "label" ? element.address.part?.[0] : element.type,
    );
    const leader = order.indexOf("leader");
    expect(order.lastIndexOf("coordinate")).toBeLessThan(leader);
    expect(order.indexOf("label")).toBe(leader + 1);
  });

  it("hides the leader with its label, and the leader alone by its own rule", () => {
    const hiddenLabel = drawn(manifest, {
      rules: [
        {
          select: { addresses: [{ id: "region_2", part: ["label"] }] },
          set: { display: "none" },
        },
      ],
    });
    expect(ofType(hiddenLabel, "leader")).toEqual([]);
    expect(ofType<RegionElement>(hiddenLabel, "region").map((brace) => brace.yb)).toEqual([Yb, Yb]);
    const hiddenLeader = drawn(manifest, {
      rules: [{ select: { element: "leader" }, set: { display: "none" } }],
    });
    expect(ofType(hiddenLeader, "leader")).toEqual([]);
    expect(labelAt(hiddenLeader, at("region_2", "label")).baseline).toBe(80.20947265625);
  });
});

describe("a segment label in tier 2", () => {
  const manifest = edit(
    "segment_line",
    set("b1", { name: "development section" }),
    set("b2", { name: "recapitulation" }),
  );

  it("joins the label to its segment line by a leader", () => {
    const drawing = drawn(manifest);
    const first = labelAt(drawing, at("b1", "label"));
    const second = labelAt(drawing, at("b2", "label"));
    expect(second.baseline).toBe(first.baseline - H9);
    const leaders = ofType<LeaderElement>(drawing, "leader");
    expect(leaders.map((leader) => leader.address)).toEqual([at("b2", "leader")]);
    const [leader] = leaders;
    if (leader === undefined) throw new Error("no leader");
    const line = drawing.elements.find(
      (element) => element.type === "child" && sameAddress(element.address, at("b")),
    );
    expect([leader.x1, leader.x2]).toEqual([second.x, second.x]);
    // The leader starts at the boundary's reserved half-height k = 8 above the line.
    expect(line?.type === "child" && line.y - 8).toBe(leader.y1);
    expect(leader.y1 - leader.y2).toBe(2 + H9);
    expect(leader.y2).toBe(second.baseline + D9);
  });
});

describe("Op. 106's regions and movements", () => {
  const typed = (timeline: string, id: string, name: string, start: AxisValue, end: AxisValue) => [
    region(timeline, id, name, start, end),
    set(id, { statements: { type: [ATOMIC] } }),
  ];
  const movement = (id: string, name: string, offset: number, length: AxisValue) => {
    const added = child("op106", id, offset, 1) as { readonly child: object };
    return [{ ...added, child: { ...added.child, length } }, set(id, { name })];
  };
  const manifest = build(
    "op106",
    1,
    set("op106", { length: quarters(15833, 4) }),
    ...movement("clt_2", "Allegro", 0, quarters(1644)),
    ...movement("clt_3", "Scherzo. Assai vivace", 1644, quarters(516)),
    ...movement("clt_4", "Adagio sostenuto", 2160, quarters(561)),
    ...movement("clt_5", "Introduzione. Largo – Allegro risoluto", 2721, quarters(4949, 4)),
    ...typed("clt_2", "region_1", "A", quarters(0), quarters(953, 2)),
    ...typed("clt_2", "region_2", "B", quarters(953, 2), quarters(500)),
    ...typed("clt_2", "region_3", "C", quarters(500), quarters(1644)),
    ...typed("clt_3", "region_4", "A", quarters(0), quarters(516)),
    ...typed("clt_4", "region_5", "A", quarters(0), quarters(561)),
    ...typed("clt_5", "region_6", "A", quarters(0), quarters(4949, 4)),
  );
  const shown: Graphical = {
    rules: [
      { select: { element: "region", class: "tts:AtomicSection" }, set: { display: "inline" } },
    ],
  };
  const movements = (drawing: Drawing) =>
    ofType<LineElement>(drawing, "child").map((line) => [line.address, line.y]);

  it("draws no atomic section by default, and the movements in one row", () => {
    const drawing = drawn(manifest);
    expect(ofType(drawing, "region")).toEqual([]);
    expect(ofType(drawing, "leader")).toEqual([]);
    expect(
      ofType<TextElement>(drawing, "label").filter((label) => label.address.part?.[0] === "label"),
    ).toEqual([]);
    const lines = movements(drawing);
    expect(lines.map(([address]) => address)).toEqual(
      ["clt_2", "clt_3", "clt_4", "clt_5"].map((id) => at(id)),
    );
    expect(new Set(lines.map(([, y]) => y)).size).toBe(1);
  });

  it("letters every atomic section in row 1, tier 1, without a leader, when shown", () => {
    const drawing = drawn(manifest, shown);
    const lines = movements(drawing);
    expect(new Set(lines.map(([, y]) => y)).size).toBe(1);
    const y = lines[0]?.[1] as number;
    const braces = ofType<RegionElement>(drawing, "region");
    expect(braces.map((brace) => [brace.address, brace.yb, brace.ya])).toEqual(
      [1, 2, 3, 4, 5, 6].map((n) => [at(`region_${n}`), y + 5.5, y + 5.5 + 6]),
    );
    const labels = ofType<TextElement>(drawing, "label").filter(
      (label) => label.address.part?.[0] === "label",
    );
    expect(labels.map((label) => [label.text, label.x, label.baseline])).toEqual(
      braces.map((brace, index) => ["ABCAAA".charAt(index), brace.xm, y + 5.5 + 6 + 2 + A9]),
    );
    expect(ofType(drawing, "leader")).toEqual([]);
  });

  it("names the movements' row once, cut at 160, and starts the root after it", () => {
    const drawing = drawn(manifest, shown);
    const names = ofType<TextElement>(drawing, "name");
    expect(names.map((name) => [name.address, name.text])).toEqual([
      [at("clt_2", "name"), "Allegro, Scherzo. Assai viv…"],
      [at("op106", "name"), "op106"],
    ]);
    expect(ofType<LineElement>(drawing, "timeline")[0]?.xs).toBe(16 + (29003 * 11) / 2048 + 8);
  });
});

describe("a row of one band order", () => {
  // `piece` 16 long, `x(t) = x0 + 25 t`; `a` [0, 8] and `b` [8, 16] share a row.
  const rowOfTwo = (...more: object[]) =>
    build(
      "piece",
      16,
      child("piece", "a", 0, 8),
      child("piece", "b", 8, 8),
      region("a", "ra", "Development section", quarters(6), quarters(8)),
      region("b", "rb", "Coda", quarters(0), quarters(2)),
      ...more,
    );
  const lineOf = (drawing: Drawing, type: "timeline" | "child", id?: string): LineElement => {
    const found = drawing.elements.find(
      (item): item is LineElement =>
        item.type === type && (id === undefined || item.address.id === id),
    );
    if (found === undefined) throw new Error(`no ${type} line`);
    return found;
  };
  const lineY = (drawing: Drawing, id: string) => lineOf(drawing, "child", id).y;
  const labelOf = (drawing: Drawing, id: string) =>
    find(drawing, (item) => sameAddress(item.address, at(id, "label")));
  const leaders = (drawing: Drawing) =>
    drawing.elements.filter((item): item is LeaderElement => item.type === "leader");

  it("places the region labels of its lines by one first fit, a later tier with a leader", () => {
    const drawing = drawn(rowOfTwo());
    const [ya, yb] = [lineY(drawing, "a"), lineY(drawing, "b")];
    expect(ya).toBe(yb);
    const x0 = lineOf(drawing, "timeline").xs;
    expect([labelOf(drawing, "ra").x, labelOf(drawing, "ra").baseline]).toEqual([
      x0 + 175,
      ya + 21.85400390625,
    ]);
    expect([labelOf(drawing, "rb").x, labelOf(drawing, "rb").baseline]).toEqual([
      x0 + 225,
      yb + 32.33056640625,
    ]);
    expect(leaders(drawing).map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2])).toEqual([
      [x0 + 225, yb + 11.5, x0 + 225, yb + 23.9765625],
    ]);
    const heights = drawing.boxes
      .filter((box) => box.kind === "band" && box.address.facet === "regions")
      .map((box) => [box.address.id, box.height]);
    expect(heights).toEqual([
      ["a", 28.953125],
      ["b", 28.953125],
    ]);
  });

  it("is not formed where the children follow two band orders: each line places its own", () => {
    const drawing = drawn(rowOfTwo(set("a", { order: ["regions", "line"] })));
    const yb = lineY(drawing, "b");
    expect(lineY(drawing, "a")).not.toBe(yb);
    expect(labelOf(drawing, "rb").baseline).toBe(yb + 21.85400390625);
    expect(leaders(drawing)).toEqual([]);
  });
});

type Child = Manifest["timelines"][number]["children"][number];
type Unit = Child["unit"];

describe("labels in one tier", () => {
  const skeleton = load("skeleton_ordinals");
  const x0 = 16 + (8929 * 11) / 2048 + 8;
  const [measureLine, regionLine] = [24.35400390625, 148.76025390625];
  const atLength = (manifest: Manifest, length: number): Drawing =>
    draw(
      manifest,
      { ...DEFAULT_PLACEMENT, length },
      [DEFAULT_LAYER, SECTION_4, manifestLayer(manifest)],
      metrics,
    );
  /** Each segment or region label of `prefix`'s elements: its ID, x and baseline. */
  const labelsOf = (drawing: Drawing, prefix: string) =>
    ofType<TextElement>(drawing, "label")
      .filter((label) => label.address.part?.[0] === "label")
      .filter((label) => label.address.id?.startsWith(prefix) === true)
      .map((label) => [label.address.id, label.x, label.baseline]);
  /** The IDs of the drawn measure labels, in drawing order. */
  const measureIds = (drawing: Drawing) => labelsOf(drawing, "measure_").map(([id]) => id);
  /** `u` of the centre of `measure_n`: page 1's accolades of 6 and 5, page 2's of 12. */
  const centre = (n: number): number =>
    n <= 6 ? (2 * n - 1) / 48 : n <= 11 ? (2 * (n - 6) + 9) / 40 : (2 * (n - 11) + 23) / 48;
  const measures = (length: number, numbers: readonly number[]) =>
    numbers.map((n) => [`measure_${n}`, x0 + length * centre(n), measureLine]);
  const named = (numbers: readonly number[]) => numbers.map((n) => `measure_${n}`);
  const atDefault = [1, 3, 5, 7, 8, 10, 12, 15, 18, 20, 22];
  const shortDrawn = [1, 5, 7, 9, 12, 15, 20, 23];
  /** `manifest` with the timelines `ids` (every one when empty) in the unit `unit`. */
  const inUnit = (manifest: Manifest, unit: Unit, ids: readonly string[] = []): Manifest => {
    const pick = (id: string) => (ids.length === 0 || ids.includes(id) ? { unit } : {});
    const changed = (timeline: Child): Child => ({
      ...timeline,
      ...pick(timeline.id),
      children: timeline.children.map(changed),
    });
    return {
      ...manifest,
      timelines: manifest.timelines.map((root) => ({
        ...root,
        ...pick(root.id),
        children: root.children.map(changed),
      })),
    };
  };
  /** A stored elision on `skeleton` from `start` to `end`, drawn 4 wide. */
  const elision = (id: string, start: AxisValue, end: AxisValue): object => ({
    type: "add",
    into: target("skeleton"),
    elision: { start, end, width: { canvas: 4 } },
    ids: [id],
  });

  it("draws the labels that keep `g` apart at the default length, one region label left out", () => {
    const drawing = atLength(skeleton, 400);
    expect(labelsOf(drawing, "measure_")).toEqual(measures(400, atDefault));
    expect(labelsOf(drawing, "page_").map(([id]) => id)).toEqual([
      "page_1",
      "page_1_accolade_1",
      "page_1_accolade_2",
      "page_2",
      "page_2_accolade_1",
    ]);
    expect(labelsOf(drawing, "region_")).toEqual([
      ["region_1", x0 + 100, regionLine],
      ["region_3", x0 + 400 * (29 / 48), regionLine],
    ]);
    expect(ofType<RegionElement>(drawing, "region").map((brace) => brace.address)).toEqual([
      at("region_1"),
      at("region_2"),
      at("region_3"),
    ]);
    expect(ofType(drawing, "leader")).toEqual([]);
    const regions = drawing.boxes.filter(
      (box) => box.kind === "band" && box.address.facet === "regions",
    );
    expect(regions.map((box) => [box.address.id, box.height])).toEqual([["skeleton", 18.4765625]]);
  });

  it("leaves out the labels that conflict with labels taken before them", () => {
    const drawing = atLength(skeleton, 200);
    expect(labelsOf(drawing, "measure_")).toEqual(measures(200, shortDrawn));
    expect(labelsOf(drawing, "region_").map(([id]) => id)).toEqual(["region_1", "region_3"]);
    expect(ofType(drawing, "leader")).toEqual([]);
  });

  it("takes the first segment of a segment line before a rounder label", () => {
    const drawing = atLength(edited(skeleton, set("measure_6", { name: "100" })), 200);
    expect(labelsOf(drawing, "measure_")).toEqual(measures(200, shortDrawn));
  });

  it("takes labels of one rank from left to right", () => {
    const drawing = atLength(edited(skeleton, set("measure_19", { name: "30" })), 200);
    expect(labelsOf(drawing, "measure_")).toEqual(measures(200, [1, 5, 7, 9, 12, 15, 19, 22]));
    expect(find(drawing, (label) => label.address.id === "measure_19").text).toBe("30");
  });

  it("takes a multiple of 50 before a multiple of 10", () => {
    const drawing = atLength(edited(skeleton, set("measure_21", { name: "50" })), 200);
    expect(labelsOf(drawing, "measure_")).toEqual(measures(200, [1, 5, 7, 9, 12, 15, 18, 21]));
  });

  it("takes a text that starts with a digit before one that does not", () => {
    const drawing = atLength(edited(skeleton, set("measure_18", { name: "Fine" })), 400);
    expect(measureIds(drawing)).toEqual(named([1, 3, 5, 7, 8, 10, 12, 15, 17, 20, 22]));
  });

  it("ranks an anacrusis 0 as no round number", () => {
    const drawing = atLength(edited(skeleton, set("measure_4", { name: "0" })), 200);
    expect(labelsOf(drawing, "measure_")).toEqual(measures(200, shortDrawn));
  });

  it("draws no label of a row whose first rank does not fit, and the row takes no tier", () => {
    const drawing = atLength(skeleton, 60);
    expect(labelsOf(drawing, "measure_")).toEqual([]);
    expect(ordinatesOf(drawing).page_1_accolade_1).toBe(24);
  });

  it("draws no label of a row whose fit keeps only one text, and the row takes no tier", () => {
    const drawing = atLength(skeleton, 60);
    expect(labelsOf(drawing, "page_").map(([id, x]) => [id, x])).toEqual([
      ["page_1", x0 + 15],
      ["page_2", x0 + 45],
    ]);
    expect(ordinatesOf(drawing)).toEqual({
      skeleton: 76.4765625,
      page_1: 44,
      page_1_accolade_1: 24,
      page_1_accolade_2: 24,
      page_2: 44,
      page_2_accolade_1: 24,
    });
    expect([24 + 8 + 4 + 8, 44 + 8 + 4 + 20.4765625]).toEqual([44, 76.4765625]);
  });

  it("draws a row whose fit keeps two texts", () => {
    const drawing = atLength(edited(skeleton, set("page_2_accolade_1", { name: "5" })), 60);
    expect(labelsOf(drawing, "page_").map(([id, x]) => [id, x])).toEqual([
      ["page_1", x0 + 15],
      ["page_1_accolade_1", x0 + 7.5],
      ["page_2", x0 + 45],
      ["page_2_accolade_1", x0 + 45],
    ]);
    expect(find(drawing, (label) => label.address.id === "page_2_accolade_1").text).toBe("5");
    const ordinates = ordinatesOf(drawing);
    expect([ordinates.page_1, ordinates.page_2, ordinates.skeleton]).toEqual([
      56.4765625, 56.4765625, 88.953125,
    ]);
  });

  it("draws a single label in one tier", () => {
    const drawing = atLength(skeleton, 10);
    expect(labelsOf(drawing, "measure_")).toEqual([]);
    expect(labelsOf(drawing, "page_").map(([id, x]) => [id, x])).toEqual([["page_1", x0 + 2.5]]);
    expect(find(drawing, (label) => label.address.id === "page_1").text).toBe("1");
    expect(ordinatesOf(drawing)).toEqual({
      skeleton: 76.4765625,
      page_1: 44,
      page_1_accolade_1: 24,
      page_1_accolade_2: 24,
      page_2: 44,
      page_2_accolade_1: 24,
    });
  });

  it("gives a left-out label no room in its timeline's extent", () => {
    const drawing = atLength(
      edited(skeleton, set("page_1_accolade_1", { order: ["regions", "line"] })),
      400,
    );
    const ordinates = ordinatesOf(drawing);
    expect([ordinates.page_1_accolade_1, ordinates.page_1_accolade_2]).toEqual([
      36.4765625, 36.4765625,
    ]);
    expect(measureIds(drawing)).toEqual(named(atDefault));
  });

  it("fits the labels at their drawn positions, those in a gap taking no part", () => {
    const drawing = atLength(
      edited(
        skeleton,
        elision("gap_1", quarters(3, 4), quarters(9, 10)),
        elision("gap_2", quarters(37, 24), quarters(41, 24)),
      ),
      400,
    );
    // `x = x0 + (L × u − D)`, each shrink `(L × ub − L × ua) − 4` formed first (section 3.2).
    const shrink1 = 400 * (9 / 20) - 400 * (3 / 8) - 4;
    const shrink2 = 400 * (41 / 48) - 400 * (37 / 48) - 4;
    const drawnAt = (u: number, D: number) => x0 + (400 * u - D);
    const shrinks = (n: number) => (n < 10 ? 0 : n < 20 ? shrink1 : shrink1 + shrink2);
    expect(labelsOf(drawing, "measure_")).toEqual(
      [1, 3, 5, 7, 8, 9, 12, 15, 20, 22].map((n) => [
        `measure_${n}`,
        drawnAt(centre(n), shrinks(n)),
        measureLine,
      ]),
    );
    expect(labelsOf(drawing, "region_")).toEqual([
      ["region_1", x0 + 100, regionLine],
      ["region_3", drawnAt(29 / 48, shrink1), regionLine],
    ]);
  });

  it("places the labels of another unit first, against their drawn tier 1", () => {
    const drawing = atLength(inUnit(skeleton, "pixels", ["page_2_accolade_1"]), 200);
    const [tier1, tier2] = [measureLine + H9, measureLine];
    expect(labelsOf(drawing, "measure_")).toEqual(
      [1, 5, 7, 10, ...Array.from({ length: 12 }, (_, index) => index + 12)].map((n) => [
        `measure_${n}`,
        x0 + 200 * centre(n),
        n >= 12 && n % 2 === 1 ? tier2 : tier1,
      ]),
    );
    expect(ofType(drawing, "leader")).toHaveLength(6);
    expect(ordinatesOf(drawing).page_2_accolade_1).toBe(36.4765625 + H9);
  });

  it("takes the chunk of the FlowMap's first entry first", () => {
    const switched = loadFile("flow/switched_card");
    const b = switched.timelines[0]?.regions.find((each) => each.name === "B");
    if (b === undefined) throw new Error("no region B");
    const drawing = atLength(inUnit(edited(switched, set(b.id, { name: "10" })), "ordinals"), 100);
    const chunks = ofType<TextElement>(drawing, "label").filter(
      (label) => typeof label.address.part?.[0] === "number",
    );
    const line = drawing.elements.find((item) => item.type === "timeline");
    if (line?.type !== "timeline") throw new Error("no line");
    const x = (t: number) => line.xs + 100 * (t / (4241 / 2));
    expect(chunks.map((label) => [label.address.part, label.text, label.x])).toEqual([
      [[0, "label"], "A", x(953 / 4)],
      [[2, "label"], "A", x(738.25)],
      [[3, "label"], "C", x(1548.5)],
    ]);
  });

  it("reads the unit of each region's own timeline", () => {
    const tune = (measure: string, id: string): object => ({
      type: "add",
      into: target(measure),
      region: { id, name: "Tune", start: quarters(0), end: quarters(1, 12), meta: {} },
    });
    const manifest = edited(skeleton, tune("measure_13", "tune_1"), tune("measure_14", "tune_2"));
    const drawing = atLength(inUnit(manifest, "pixels", ["page_2_accolade_1"]), 400);
    expect(labelsOf(drawing, "tune_").map(([id, x]) => [id, x])).toEqual([
      ["tune_1", x0 + 400 * centre(13)],
    ]);
    expect(ofType(drawing, "leader")).toEqual([]);
  });

  it("ranks a text by the roundness of the integer it starts with", () => {
    const ranks = [
      ["100", "1200"],
      ["50", "150"],
      ["10", "90"],
      ["5", "105"],
      ["2", "8a"],
      ["1", "9.1", "0", "00"],
      ["A", "IV", ""],
    ];
    expect(ranks.map((texts) => texts.map(roundness))).toEqual(
      ranks.map((texts, index) => texts.map(() => index + 1)),
    );
  });

  it("keeps the tiers of every other unit", () => {
    const drawing = atLength(load("segment_pages_accolades"), 100);
    const labels = ofType<TextElement>(drawing, "label").filter(
      (label) => label.address.part?.[0] === "label",
    );
    expect(labels).toHaveLength(20);
    expect(ofType(drawing, "leader")).toHaveLength(10);
  });
});

/** The first text element of a drawing that `test` holds for. */
function find(drawing: Drawing, test: (item: TextElement) => boolean): TextElement {
  const found = drawing.elements.find(
    (item): item is TextElement => item.type === "label" && test(item),
  );
  if (found === undefined) throw new Error("no such element");
  return found;
}
