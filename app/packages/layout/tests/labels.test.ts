import { type AxisValue, type ElementAddress, sameAddress } from "@timetoalign/tilie-core";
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
import { at, build, child, edit, edited, load, metrics, quarters, set, target } from "./support.ts";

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
    const boundary = drawing.elements.find(
      (element) => element.type === "boundary" && sameAddress(element.address, at("b2", "start")),
    );
    expect([leader.x1, leader.x2]).toEqual([second.x, second.x]);
    expect(boundary?.type === "boundary" && boundary.y1).toBe(leader.y1);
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

describe("labels in one tier", () => {
  const skeleton = load("skeleton_ordinals");
  const x0 = 16 + (8929 * 11) / 2048 + 8;
  const [measureLine, regionLine] = [24.35400390625, 148.76025390625];
  const atLength = (manifest: Parameters<typeof draw>[0], length: number): Drawing =>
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
  /** `u` of the centre of `measure_n`: page 1's accolades of 6 and 5, page 2's of 12. */
  const centre = (n: number): number =>
    n <= 6 ? (2 * n - 1) / 48 : n <= 11 ? (2 * (n - 6) + 9) / 40 : (2 * (n - 11) + 23) / 48;
  const measures = (length: number, numbers: readonly number[]) =>
    numbers.map((n) => [`measure_${n}`, x0 + length * centre(n), measureLine]);
  const shortDrawn = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 18, 20, 22];

  it("draws every segment label at the default length and leaves out one region label", () => {
    const drawing = atLength(skeleton, 400);
    expect(labelsOf(drawing, "measure_")).toEqual(
      measures(
        400,
        Array.from({ length: 23 }, (_, index) => index + 1),
      ),
    );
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
    expect(labelsOf(drawing, "measure_")).toEqual(
      measures(
        200,
        shortDrawn.filter((n) => n !== 6),
      ),
    );
  });

  it("takes labels of one rank from left to right", () => {
    const drawing = atLength(edited(skeleton, set("measure_17", { name: "24" })), 200);
    expect(labelsOf(drawing, "measure_")).toEqual(
      measures(200, [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 17, 20, 22]),
    );
  });

  it("takes the longer region first, and regions of one length from left to right", () => {
    const drawing = atLength(edited(skeleton, set("region_3", { end: quarters(7, 6) })), 400);
    expect(labelsOf(drawing, "region_")).toEqual([
      ["region_1", x0 + 100, regionLine],
      ["region_2", x0 + 400 * (25 / 48), regionLine],
    ]);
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
