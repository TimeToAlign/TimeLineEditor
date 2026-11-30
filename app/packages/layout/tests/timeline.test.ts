/** One timeline's bands, laid out alone; every number is derived in tests/README.md. */

import type { Facet, Manifest } from "@timetoalign/tilie-core";
import {
  BLOCK_KEY,
  type MemberDrawing,
  memberDrawings,
  timelineAncestry,
} from "@timetoalign/tilie-core/drawing";
import type { Address, Declaration, Graphical } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import {
  Cascade,
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  draw,
  manifestLayer,
  TextMeasure,
} from "../src/index.ts";
import { slotsOf } from "../src/slots.ts";
import {
  type LaidChildren,
  type LinePlace,
  layoutTimeline,
  ownStart,
  type PreparedTimeline,
  prepareTimeline,
  reachOf,
  sourcesOf,
  type TimelineDrawing,
  wholeExtent,
} from "../src/timeline.ts";
import { type Entry, type Scope, traverse } from "../src/traversal.ts";
import {
  ARCS_ALONE,
  at,
  bandOrder,
  edit,
  linearMap,
  load,
  loadFile,
  metrics,
  quarters,
  set,
  target,
  ticksOf,
  unturned,
} from "./support.ts";

/**
 * One member drawing traversed with the default layer, `extra` and the manifest's own layer, in a
 * card of the default spacing 4.
 */
function scopeOf(
  manifest: Manifest,
  extra: readonly Graphical[] = [],
  member: MemberDrawing = memberDrawings(manifest).ungrouped[0] as MemberDrawing,
): Scope {
  const cascade = new Cascade(
    [DEFAULT_LAYER, ...extra, manifestLayer(manifest)],
    timelineAncestry(manifest),
  );
  const block = { key: BLOCK_KEY, style: cascade.resolve(BLOCK_KEY, undefined) };
  return traverse(
    {
      manifest,
      placement: DEFAULT_PLACEMENT,
      cascade,
      measure: new TextMeasure(metrics),
      reading: null,
    },
    member,
    block,
    4,
    0,
    null,
  );
}

const entryOf = (scope: Scope, id: string): Entry => {
  const found = scope.entries.find((entry) => entry.manifest.id === id);
  if (found === undefined) throw new Error(`no timeline ${id}`);
  return found;
};

/** The timeline `id` of a member drawing, prepared. */
const prepared = (scope: Scope, id: string): PreparedTimeline =>
  prepareTimeline(scope, entryOf(scope, id));

/** The slots of a timeline's conversion maps band laid out alone, a row of one line. */
const slotsAlone = (timeline: PreparedTimeline) =>
  timeline.maps.length === 0 ? undefined : slotsOf([timeline]);

/** How far a timeline's line reaches, laid out alone. */
const reachAlone = (timeline: PreparedTimeline) => reachOf(timeline, slotsAlone(timeline));

/** The own start of a timeline's children band in a row of pitch `pl`, laid out alone. */
function childrenAlone(timeline: PreparedTimeline, pl: number): number {
  const slots = slotsAlone(timeline);
  const spans =
    slots === undefined
      ? {}
      : {
          conversion_maps: {
            start: ownStart(timeline, slots, "conversion_maps", {}, pl),
            width: slots.width,
          },
        };
  return ownStart(timeline, slots, "children", spans, pl);
}

/**
 * A timeline laid out alone, its children band as `children` says: its conversion maps band at
 * its own start, with the slots of its own maps.
 */
function alone(timeline: PreparedTimeline, children: LaidChildren | undefined): TimelineDrawing {
  const slots = slotsAlone(timeline);
  const spans = children === undefined ? {} : { children };
  const maps =
    slots === undefined
      ? undefined
      : { slots, start: ownStart(timeline, slots, "conversion_maps", spans, 14) };
  return layoutTimeline(timeline, children, maps);
}

/** The laid bands of a timeline, top to bottom, as `[facet, level, start, width, edge, elements]`. */
const laid = (timeline: PreparedTimeline, children?: { start: number; width: number }) =>
  alone(timeline, children === undefined ? undefined : { ...children, children: [] }).bands.map(
    (band) => [band.facet, band.level, band.start, band.width, band.edge, band.elements],
  );

const PLACE: LinePlace = { x0: 0, y: 100, size: 11, top: 0, Hc: 200, bottom: 200 };

const show = (...facets: Facet[]): Graphical => ({
  rules: facets.map((facet) => ({
    select: { element: "band", facet },
    set: { display: "inline" },
  })),
});
const hide = (...addresses: [Address, ...Address[]]): Graphical => ({
  rules: [{ select: { addresses }, set: { display: "none" } }],
});

describe("sides and levels by band order", () => {
  it("draws melody and phrase of map by the default band order", () => {
    const scope = scopeOf(load("map"));
    const melody = prepared(scope, "melody");
    expect(melody.order).toEqual(
      bandOrder(["children", "conversion_maps"], ["markers", "regions", "flow_control"]),
    );
    expect(melody.sides).toEqual({
      children: "above",
      conversion_maps: "above",
      markers: "below",
      regions: "below",
      flow_control: "below",
    });
    expect(melody.levels).toEqual({ above: ["conversion_maps", "children"], below: ["markers"] });
    const phrase = prepared(scope, "phrase");
    expect(phrase.order).toEqual(
      bandOrder(["children", "conversion_maps"], ["markers", "regions", "flow_control"]),
    );
    expect(phrase.levels).toEqual({ above: ["conversion_maps"], below: [] });
  });

  it("lets a child without an entry follow its parent's band order verbatim", () => {
    const scope = scopeOf(load("map_root_band_order"));
    expect(prepared(scope, "melody").levels).toEqual({
      above: ["children"],
      below: ["conversion_maps", "markers"],
    });
    const phrase = prepared(scope, "phrase");
    expect(phrase.order).toEqual(
      bandOrder(["children"], ["conversion_maps", "markers", "regions", "flow_control"]),
    );
    expect(phrase.levels).toEqual({ above: [], below: ["conversion_maps"] });
  });

  it("draws a child with an entry of its own by that entry alone", () => {
    const scope = scopeOf(load("map_child_band_order"));
    expect(prepared(scope, "melody").levels).toEqual({
      above: ["conversion_maps", "children"],
      below: ["markers"],
    });
    expect(prepared(scope, "phrase").levels).toEqual({ above: [], below: ["conversion_maps"] });
  });

  it("lets a member that is a child timeline follow its parent", () => {
    const name = "groups/group_child_member";
    const member = (manifest: Manifest) =>
      memberDrawings(manifest).frames[0]?.members.find(
        (item) => item.timeline.id === "second-half",
      ) as MemberDrawing;
    const own = loadFile(name);
    expect(prepared(scopeOf(own, [], member(own)), "second-half").order).toEqual(
      bandOrder(["children", "conversion_maps"], ["markers", "regions", "flow_control"]),
    );
    const reordered = edit(
      name,
      set("piece", {
        order: bandOrder(["children"], ["conversion_maps", "markers", "regions", "flow_control"]),
      }),
    );
    const followed = prepared(scopeOf(reordered, [], member(reordered)), "second-half");
    expect(followed.order).toEqual(
      bandOrder(["children"], ["conversion_maps", "markers", "regions", "flow_control"]),
    );
    expect(followed.levels).toEqual({ above: [], below: ["markers"] });
  });
});

describe("where a band lies", () => {
  it("lays the markers and conversion maps bands against the line and the children band at c0", () => {
    const scope = scopeOf(load("map"));
    const melody = prepared(scope, "melody");
    expect(reachAlone(melody)).toEqual({ above: 6.5, below: 0 });
    expect(laid(melody, { start: 10.5, width: 14 })).toEqual([
      ["children", 2, 10.5, 14, 24.5, 1],
      ["conversion_maps", 1, 0, 6.5, 6.5, 1],
      ["markers", -1, 0, 26.9765625, 26.9765625, 4],
    ]);
    const phrase = alone(prepared(scope, "phrase"), undefined);
    expect(phrase.bands.map((band) => [band.facet, band.level])).toEqual([["conversion_maps", 1]]);
    // `phrase`'s `ticks` and the `tempo` it inherits from `melody`: two keys, two slots.
    expect(phrase.edges).toEqual({ above: 11.5, below: 0 });
  });

  it("puts two bands B apart on one side", () => {
    const melody = prepared(scopeOf(load("map_root_band_order")), "melody");
    expect(reachAlone(melody)).toEqual({ above: 0, below: 6.5 });
    expect(laid(melody, { start: 7, width: 14 })).toEqual([
      ["children", 1, 7, 14, 21, 1],
      ["conversion_maps", -1, 0, 6.5, 6.5, 1],
      ["markers", -2, 10.5, 26.9765625, 37.4765625, 4],
    ]);
  });

  it("starts any other band at level 1 or −1 B beyond the line's reach or its stroke", () => {
    const movement = prepared(
      scopeOf(load("unknown_length_child"), [
        {
          rules: [
            {
              select: { addresses: [{ id: "movement", facet: "regions" }] },
              set: { display: "inline" },
            },
          ],
        },
      ]),
      "movement",
    );
    expect(reachAlone(movement)).toEqual({ above: 0, below: 0 });
    const drawing = alone(movement, undefined);
    expect(laid(movement)).toEqual([["regions", -1, 5.5, 18.4765625, 23.9765625, 1]]);
    expect(drawing.edges).toEqual({ above: 0, below: 23.9765625 });

    const form = prepared(
      scopeOf(
        edit(
          "unknown_length_segments",
          set("form", {
            order: bandOrder(
              ["children", "conversion_maps", "regions"],
              ["markers", "flow_control"],
            ),
          }),
        ),
        [show("regions")],
      ),
      "form",
    );
    expect(reachAlone(form)).toEqual({ above: 8, below: 8 });
    expect(laid(form)).toEqual([
      ["regions", 1, 12, 18.4765625, 30.4765625, 2],
      ["markers", -1, 0, 26.9765625, 26.9765625, 2],
    ]);
  });

  it("starts each further band B beyond the one before it", () => {
    expect(laid(prepared(scopeOf(load("with_region")), "clt_1"), { start: 7, width: 28 })).toEqual([
      ["children", 1, 7, 28, 35, 2],
      ["markers", -1, 0, 26.9765625, 26.9765625, 4],
      ["regions", -2, 30.9765625, 18.4765625, 49.453125, 1],
    ]);
  });

  it("gives a side without a band the line's reach as its outer edge", () => {
    const b = alone(prepared(scopeOf(load("segment_line")), "b"), undefined);
    expect(b.bands).toEqual([]);
    expect(b.edges).toEqual({ above: 20.4765625, below: 8 });
  });

  it("widens a markers band at level 1 to the line's reach, its segment labels beyond it", () => {
    const pages = prepared(
      scopeOf(
        edit(
          "segment_pages",
          set("pages", {
            order: bandOrder(
              ["children", "conversion_maps", "markers"],
              ["regions", "flow_control"],
            ),
          }),
        ),
      ),
      "pages",
    );
    expect(reachAlone(pages)).toEqual({ above: 39.453125, below: 8 });
    expect(laid(pages)).toEqual([["markers", 1, 0, 26.9765625, 39.453125, 4]]);
    const drawn = alone(pages, undefined).elements(PLACE);
    expect(drawn.segmentLabels.map((item) => item.element.baseline)).toEqual([
      68.90087890625, 68.90087890625, 68.90087890625, 68.90087890625,
    ]);
    expect(drawn.wedges.map((wedge) => [wedge.yt, wedge.corners])).toEqual([
      [98.5, unturned(85.5)],
      [98.5, unturned(85.5)],
    ]);
  });
});

describe("the own start of a children band", () => {
  it("takes the larger of the rule's start and half the row's pitch", () => {
    const melody = prepared(scopeOf(load("map")), "melody");
    expect([childrenAlone(melody, 14), childrenAlone(melody, 30)]).toEqual([10.5, 15]);
    const form = prepared(scopeOf(load("segment_line")), "form");
    expect(childrenAlone(form, 14)).toBe(24.4765625);
    const score = prepared(scopeOf(load("unknown_length_child")), "score");
    expect(childrenAlone(score, 14)).toBe(7);
  });
});

describe("level 0", () => {
  it("counts the conversion maps band as the line's stack at level 1 or −1 only", () => {
    const melody = prepared(
      scopeOf(
        edit(
          "map",
          set("melody", {
            order: bandOrder(
              ["children"],
              ["markers", "conversion_maps", "regions", "flow_control"],
            ),
          }),
        ),
      ),
      "melody",
    );
    expect(reachAlone(melody)).toEqual({ above: 0, below: 0 });
    expect(laid(melody, { start: 7, width: 14 })).toEqual([
      ["children", 1, 7, 14, 21, 1],
      ["markers", -1, 0, 26.9765625, 26.9765625, 4],
      ["conversion_maps", -2, 30.9765625, 6.5, 37.4765625, 1],
    ]);
    const drawn = alone(melody, { start: 7, width: 14, children: [] }).elements(PLACE);
    expect(drawn.maps.map((map) => [map.address, map.xs, map.xe, map.yc])).toEqual([
      [at("tempo"), 0, 400, 136.4765625],
    ]);
  });

  /** `b` of segment_line laid out alone with `rules` on its boundaries: ticks, reach and labels. */
  const ticked = (set: NonNullable<Graphical["rules"]> = []) => {
    const b = prepared(scopeOf(load("segment_line"), [{ rules: set }]), "b");
    const drawn = alone(b, undefined).elements(PLACE);
    return {
      reach: reachAlone(b),
      line: drawn.line.map((line) => [line.type, line.address, line.y, line.end]),
      boundaries: drawn.boundaries.map(({ element }) => [
        element.address,
        element.x,
        ...ticksOf(element),
      ]),
      labels: drawn.segmentLabels.map(({ element }) => [
        element.address,
        element.x,
        element.baseline,
      ]),
    };
  };
  const boundaryRule = (declaration: Declaration) => [
    { select: { element: "boundary" as const }, set: declaration },
  ];

  it("ticks above the line by default and puts segment labels beyond the tick", () => {
    expect(ticked()).toEqual({
      reach: { above: 17.9765625, below: 0 },
      line: [["child", at("b"), 100, "diamond"]],
      boundaries: [[at("b2", "start"), 175, 94.5, 98.5]],
      labels: [
        [at("b1", "label"), 137.5, 90.37744140625],
        [at("b2", "label"), 212.5, 90.37744140625],
      ],
    });
  });

  it("ticks on both sides, off the line, for tick-side both", () => {
    const { reach, boundaries, labels } = ticked(boundaryRule({ "tick-side": "both" }));
    expect(reach).toEqual({ above: 17.9765625, below: 5.5 });
    expect(boundaries).toEqual([[at("b2", "start"), 175, 94.5, 98.5, 101.5, 105.5]]);
    expect(labels.map((label) => label[2])).toEqual([90.37744140625, 90.37744140625]);
  });

  it("ticks below for tick-side below, the labels then against the line", () => {
    const { reach, boundaries, labels } = ticked(boundaryRule({ "tick-side": "below" }));
    expect(reach).toEqual({ above: 12.4765625, below: 5.5 });
    expect(boundaries).toEqual([[at("b2", "start"), 175, 101.5, 105.5]]);
    expect(labels.map((label) => label[2])).toEqual([95.87744140625, 95.87744140625]);
  });

  it("draws a tick of a rule's tick-length, the labels beyond it", () => {
    const { reach, boundaries, labels } = ticked(boundaryRule({ "tick-length": 10 }));
    expect(reach).toEqual({ above: 23.9765625, below: 0 });
    expect(boundaries).toEqual([[at("b2", "start"), 175, 88.5, 98.5]]);
    expect(labels.map((label) => label[2])).toEqual([84.37744140625, 84.37744140625]);
  });

  it("draws three ticks for a segment line of four segments, none over the line", () => {
    const manifest = load("segment_pages_accolades");
    const page = prepared(scopeOf(manifest), "page_1");
    const drawn = alone(page, undefined).elements(PLACE);
    expect(
      drawn.boundaries.map(({ element }) => [element.address, element.x, ...ticksOf(element)]),
    ).toEqual(
      [
        ["page_1_accolade_2", 400],
        ["page_1_accolade_3", 850],
        ["page_1_accolade_4", 1302],
      ].map(([id, start]) => [at(String(id), "start"), 400 * (Number(start) / 7016), 94.5, 98.5]),
    );
  });
});

describe("segments without a line", () => {
  const region = (id: string, start: number, end: number) => ({
    id,
    name: null,
    start: quarters(start),
    end: quarters(end),
    meta: {},
  });
  const manifest = edit(
    "segment_line",
    { type: "add", into: target("b"), region: region("b_region", 0, 2) },
    { type: "add", into: target("b1"), region: region("b1_region", 1, 3) },
    { type: "add", into: target("b2"), region: region("b2_region", 0, 6) },
    linearMap("b1", "b1_map"),
    {
      type: "add",
      into: target("b1"),
      flow_control: {
        id: "b1_break",
        role: "break",
        manifestation: "fine",
        coordinate: quarters(2),
      },
    },
    {
      type: "add",
      into: target("b1"),
      flow_control: {
        id: "b1_start",
        role: "jump_target",
        manifestation: "repeat_start",
        coordinate: quarters(1),
      },
    },
    {
      type: "add",
      into: target("b1"),
      flow_control: {
        id: "b1_jump",
        role: "jump",
        coordinate: quarters(4),
        targets: [{ to: "b1_start", manifestation: "repeat_end", repeat_count: 2 }],
      },
    },
  );
  const elements = (timeline: PreparedTimeline) =>
    Object.fromEntries(Object.values(timeline.bands).map((band) => [band.facet, band.elements]));

  it("joins each segment's displayed bands to its segment line's, after its own", () => {
    const scope = scopeOf(manifest, [show("regions", "flow_control")]);
    const b = entryOf(scope, "b");
    expect(sourcesOf(scope, b).map((entry) => entry.manifest.id)).toEqual(["b", "b1", "b2"]);
    const timeline = prepareTimeline(scope, b);
    // A segment's flow control is drawn by the root's band, never joined to its segment line's.
    expect(elements(timeline)).toEqual({
      children: 0,
      conversion_maps: 1,
      markers: 0,
      regions: 3,
      flow_control: 0,
    });
    const drawn = alone(timeline, undefined).elements(PLACE);
    expect(drawn.regions.map((item) => item.address)).toEqual([
      at("b_region"),
      at("b1_region"),
      at("b2_region"),
    ]);
    expect(drawn.maps.map((map) => [map.address, map.xs, map.xe])).toEqual([
      [at("b1_map"), 100, 175],
    ]);
    expect([drawn.flowLines, drawn.jumps, drawn.symbols]).toEqual([[], [], []]);
    const form = prepareTimeline(scope, entryOf(scope, "form"));
    expect(form.bands.flow_control.elements).toBe(3);
    const root = draw(manifest, DEFAULT_PLACEMENT, [DEFAULT_LAYER], metrics).elements;
    expect(
      root.flatMap((item) =>
        ["break", "jump", "symbol"].includes(item.type) ? [[item.type, item.address]] : [],
      ),
    ).toEqual([
      ["break", at("b1_break")],
      ["symbol", at("b1_start", "symbol")],
      ["symbol", at("b1_break", "symbol")],
      ["symbol", at("b1_jump", "symbol")],
    ]);
  });

  it("joins the maps and the regions by default, and nothing of a hidden segment", () => {
    expect(elements(prepared(scopeOf(manifest), "b"))).toEqual({
      children: 0,
      conversion_maps: 1,
      markers: 0,
      regions: 3,
      flow_control: 0,
    });
    const scope = scopeOf(manifest, [show("regions", "flow_control"), hide(at("b1"))]);
    expect(sourcesOf(scope, entryOf(scope, "b")).map((entry) => entry.manifest.id)).toEqual([
      "b",
      "b2",
    ]);
    expect(elements(prepared(scope, "b"))).toEqual({
      children: 0,
      conversion_maps: 0,
      markers: 0,
      regions: 2,
      flow_control: 0,
    });
  });

  it("keeps a segment line's band present while its own display is none", () => {
    const scope = scopeOf(manifest, [
      show("regions", "flow_control"),
      hide({ id: "b", facet: "regions" }),
    ]);
    const drawn = alone(prepared(scope, "b"), undefined).elements(PLACE);
    expect(drawn.regions.map((item) => item.address)).toEqual([at("b1_region"), at("b2_region")]);
  });

  it("places a segment's content by its segment line's band order, never its own", () => {
    const reordered = edit(
      "segment_line",
      linearMap("b1", "b1_map"),
      set("b1", {
        order: bandOrder(["children"], ["conversion_maps", "markers", "regions", "flow_control"]),
      }),
    );
    const b = prepared(scopeOf(reordered), "b");
    expect(b.levels).toEqual({ above: ["conversion_maps"], below: [] });
  });
});

describe("extents", () => {
  it("runs an open end on 9.5w past its end", () => {
    expect(prepared(scopeOf(load("unknown_length_child")), "movement").extent).toEqual([
      100, 203.5,
    ]);
  });

  it("holds the drawn labels and the points of the breaks", () => {
    const root = prepared(scopeOf(load("flow_control"), [ARCS_ALONE]), "flow:quarters");
    expect(root.extent).toEqual([-7.416015625, 410.279052734375]);
    expect(root.bands.flow_control.extents).toEqual([
      [300, 300],
      [302, 322.91845703125],
      [50, 200],
      [100, 400],
    ]);
  });

  it("is the smallest interval holding its own extent and its children's", () => {
    expect(
      wholeExtent(
        [0, 10],
        [
          [-5, 3],
          [8, 20],
        ],
      ),
    ).toEqual([-5, 20]);
  });
});

describe("breaks, section breaks and barlines", () => {
  it("end at the padding of the opposite side for the root", () => {
    const below = alone(prepared(scopeOf(load("flow_control")), "flow:quarters"), undefined);
    expect(below.elements(PLACE).flowLines.map((item) => [item.y1, item.y2])).toEqual([
      [151.9296875, 8],
    ]);
    const above = alone(
      prepared(
        scopeOf(
          edit(
            "flow_control",
            set("flow:quarters", {
              order: bandOrder(
                ["children", "conversion_maps", "flow_control"],
                ["markers", "regions"],
              ),
            }),
          ),
        ),
        "flow:quarters",
      ),
      undefined,
    );
    expect(above.elements(PLACE).flowLines.map((item) => [item.y1, item.y2])).toEqual([
      [73.546875, 192],
    ]);
  });
});
