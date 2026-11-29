/** Redraw cost: exact operation counts on synthetic manifests, no timing. */

import {
  addressKey,
  type ChildTimeline,
  type ElementAddress,
  isLoadError,
  loadManifest,
  type Manifest,
  type TimelineManifest,
} from "@timetoalign/tilie-core";
import { type ElementKey, manifestElements } from "@timetoalign/tilie-core/drawing";
import {
  type Address,
  canonicalOrder,
  type FontMetrics,
  type Graphical,
  type Selector,
} from "@timetoalign/timetoshare";
import { describe, expect, it, vi } from "vitest";
import { Cascade } from "../src/cascade.ts";
import { Rows } from "../src/fit.ts";
import { DEFAULT_LAYER, DEFAULT_PLACEMENT, draw } from "../src/index.ts";
import { at, load, metrics } from "./support.ts";

const q = (numerator: number, denominator = 1) => [numerator, denominator] as const;

/** Exactly 1,000 drawing element keys: 60 rich children and a 40-segment line. */
function thousandElements(): Manifest {
  const bare = load("bare");
  const template = bare.timelines[0];
  const map = load("map").timelines[0]?.conversion_maps[0];
  const region = load("with_region").timelines[0]?.regions[0];
  const flow = load("flow_control").timelines[0]?.flow_control ?? [];
  const stop = flow.find((item) => item.role === "break");
  const jump = flow.find((item) => item.role === "jump");
  const marker = flow.find((item) => item.role === "jump_target");
  if (
    template === undefined ||
    map === undefined ||
    region === undefined ||
    stop === undefined ||
    jump === undefined ||
    marker === undefined
  ) {
    throw new Error("operation-count fixtures are incomplete");
  }
  // The jump leads to the timeline's start: its one destination names no place, and its arc
  // is labelled with the destination's label.
  const [destination] = jump.targets ?? [];
  if (destination === undefined) throw new Error("operation-count fixtures are incomplete");
  const { to: _, ...placeless } = destination;
  const toStart = { ...jump, targets: [{ ...placeless, label: "jump" }] as const };

  const richChildren: ChildTimeline[] = Array.from({ length: 60 }, (_, index) => ({
    ...template,
    id: `child_${index}`,
    name: "voice",
    offset: q(index * 2),
    length: null,
    locked: true,
    children:
      index === 0
        ? [
            {
              ...template,
              id: "nested_unknown",
              name: null,
              offset: q(0),
              length: null,
              locked: true,
              children: [],
              conversion_maps: [],
              regions: [],
              flow_control: [],
            },
          ]
        : [],
    conversion_maps: [{ ...map, id: `map_${index}`, name: null }],
    regions: [{ ...region, id: `region_${index}`, name: "region", start: q(0), end: q(1) }],
    flow_control: [
      ...(index < 26
        ? [{ ...stop, id: `break_${index}`, coordinate: q(1, 2), label: "stop", name: null }]
        : []),
      ...(index === 26 ? [{ ...toStart, id: `jump_${index}`, coordinate: q(1) }] : []),
      { ...marker, id: `marker_${index}`, coordinate: q(0) },
    ],
  }));
  const segments: ChildTimeline[] = Array.from({ length: 40 }, (_, index) => ({
    ...template,
    id: `segment_${index}`,
    name: null,
    offset: q(index),
    length: q(1),
    locked: true,
    children: [],
    conversion_maps: [],
    regions: [],
    flow_control: [],
  }));
  const segmentLine: ChildTimeline = {
    ...template,
    id: "segments",
    name: null,
    offset: q(120),
    length: q(40),
    locked: true,
    is_segment_line: true,
    children: segments,
    conversion_maps: [],
    regions: [],
    flow_control: [],
  };
  const root: TimelineManifest = {
    ...template,
    id: "root",
    name: null,
    length: q(200),
    children: [...richChildren, segmentLine],
    conversion_maps: [],
    regions: [],
    flow_control: [],
  };
  // The root's named timestamps `origin` and `length`, `bare`'s moved to it: a wedge and a
  // coordinate label each.
  const timestamps = (bare.graphical?.timestamps ?? []).map((timestamp) => ({
    ...timestamp,
    timeline: "root",
    ...(timestamp.name === "length" ? { coordinate: q(200) } : {}),
  }));
  return canonicalOrder({
    ...bare,
    name: null,
    timelines: [root],
    groups: [],
    graphical: { ...bare.graphical, timestamps },
  });
}

/**
 * `select` with every read of its `element` member counted. Core's selector
 * test reads it once per test, and the cascade's ranking a fixed number of
 * times per cascade built, which `new Cascade` over the same layer shows.
 */
function counted(select: Selector): { readonly select: Selector; readonly reads: () => number } {
  let reads = 0;
  const proxy = new Proxy(select, {
    get: (target, member, receiver) => {
      if (member === "element") reads += 1;
      return Reflect.get(target, member, receiver);
    },
  });
  return { select: proxy, reads: () => reads };
}

/** `manifest` with every listing of its own keys counted, which any copy of it makes. */
function listed(manifest: Manifest): {
  readonly manifest: Manifest;
  readonly listings: () => number;
} {
  let listings = 0;
  const proxy = new Proxy(manifest, {
    ownKeys: (target) => {
      listings += 1;
      return Reflect.ownKeys(target);
    },
  });
  return { manifest: proxy, listings: () => listings };
}

/** The font metrics with every read of the advance table recorded, by code point. */
function counting(): { readonly font: FontMetrics; readonly reads: string[] } {
  const reads: string[] = [];
  const advances = new Proxy(metrics.advances, {
    get: (table, point: string) => {
      reads.push(point);
      return table[point];
    },
  });
  return { font: { ...metrics, advances }, reads };
}

/**
 * Every distinct text the drawing measures: the coordinate labels of the root's `origin` and
 * `length`, the region's and the break's labels, the label of the jump's arc (its destination's),
 * the symbols of the jump targets, the breaks and the jump (`repeat_start`, `fine`,
 * `repeat_end`), the root's name, the nested child's, and the names of the rows of children, each
 * row's names joined (the segment line's row ends with its own).
 */
const MEASURED = [
  "0 ♩",
  "200 ♩",
  "region",
  "stop",
  "jump",
  "\u{1D106}",
  "Fine",
  "\u{1D107}",
  "root",
  "nested_unknown",
  // Rows 2 and 3 of 20 children each, then row 1, its 20 children and the segment line.
  Array.from({ length: 20 }, () => "voice").join(", "),
  [...Array.from({ length: 20 }, () => "voice"), "segments"].join(", "),
];

/** An element's address as a selector states it. */
function selected({ id, facet, part }: ElementAddress): Address {
  const [first, ...rest] = part ?? [];
  return {
    ...(id === undefined ? {} : { id }),
    ...(facet === undefined ? {} : { facet }),
    ...(first === undefined ? {} : { part: [first, ...rest] }),
  };
}

/** A text's code points as the advance table is keyed. */
const codePoints = (text: string): string[] =>
  Array.from(text, (character) => String(character.codePointAt(0)));

describe("redraw operation counts", () => {
  const manifest = thousandElements();
  const keys = manifestElements(manifest);
  // The ID labels of the flow-control elements' stacks, which the stacks draw only where their
  // `label-display` lists `id` (section 6.4, Flow labels).
  const unresolved = keys.filter((key) => key.type === "label" && key.address.part?.[0] === "id");
  const general = counted({});
  const discriminating = [
    counted({ addresses: [at("not-in-the-manifest")] }),
    counted({ class: "ChainMap" }),
    counted({ element: "frame" }),
  ];
  // One rule per address the drawing's keys carry, the block's `{}` included: the cascade
  // tests it only on keys there.
  const addresses = [
    ...new Map(keys.map((key) => [addressKey(key.address), selected(key.address)])).values(),
  ];
  const byAddress = addresses.map((address) => ({ address, ...counted({ addresses: [address] }) }));
  const layer: Graphical = {
    rules: [
      { select: general.select, set: { "font-size": 9 } },
      ...discriminating.map(({ select }) => ({ select, set: { stroke: "#111111" } })),
      ...byAddress.map(({ select }) => ({ select, set: {} })),
    ],
  };
  const all = [general, ...discriminating, ...byAddress];
  // What building the cascade alone reads, before any test.
  new Cascade([layer], new Map());
  const ranking = all.map(({ reads }) => reads());
  const drawn = listed(manifest);
  const { font, reads } = counting();
  const resolving = (["resolve", "resolveBand", "resolveUnaddressed"] as const).map((method) =>
    vi.spyOn(Cascade.prototype, method),
  );
  draw(drawn.manifest, DEFAULT_PLACEMENT, [layer], font);
  const resolves = resolving.reduce((sum, spy) => sum + spy.mock.calls.length, 0);
  for (const spy of resolving) spy.mockRestore();
  // The tests each rule saw while drawing: its reads less a second ranking, draw's own cascade.
  const tests = all.map(({ reads: count }, index) => count() - 2 * (ranking[index] ?? 0));

  it("styles 1,119 element keys: 1,115 and those of the root's secondary coordinates", () => {
    // `origin` at 0 crosses `child_0` (its reach 1) and `nested_unknown` (its reach 0), each a
    // secondary coordinate with a wedge and a coordinate label; `length` at 200 crosses no child,
    // each ending at its reach, 1 past its offset, nor the segment line, 120 to 160 (section 2).
    expect(keys.filter((key) => key.coordinates === "secondary")).toHaveLength(4);
    // `nested_unknown` inherits `map_0` from `child_0` (section 6.4): one key more on its line.
    expect(keys).toHaveLength(1119);
  });

  it("resolves each element key and leader once and twice more per line", () => {
    // Each timeline or child line also resolves the wedge and the cross-section line no named
    // timestamp holds, once each; the ID labels of the breaks and the jump, which the
    // `label-display` `name label` leaves out of their stacks, are never resolved.
    const lines = keys.filter((key) => key.type === "timeline" || key.type === "child").length;
    expect(unresolved).toHaveLength(27);
    // The 39 leaders of the region labels beyond their first tier resolve once each too, and the
    // 60 regions and their 60 labels once more each, once their places in their rows are known.
    expect(resolves).toBe(keys.length - unresolved.length + 2 * lines + 39 + 2 * 60);
  });

  it("tests the general rule once per element type resolved", () => {
    // No rule a key may match names a member beyond the key's type and class, and no key has
    // the one class a rule names, so the keys of one type are told apart by nothing: the 15
    // types of core's keys, a segment's `null` among them, and the leader and the cross-section
    // line, which no key lists.
    const types = new Set<string | null>(["leader", "cross_section"]);
    for (const key of keys) if (!unresolved.includes(key)) types.add(key.type);
    expect(types.size).toBe(17);
    expect(tests[0]).toBe(17);
  });

  it("tests a rule with addresses, a class or an element only on keys it can match", () => {
    expect(tests.slice(1, 4)).toEqual([0, 0, 0]);
    const perAddress = new Map<string, number>();
    // A region and its label are resolved again once the region's place in its row is known.
    const regions = new Set(
      keys.filter((key) => key.type === "region").map((key) => key.address.id),
    );
    const times = (key: ElementKey) =>
      unresolved.includes(key)
        ? 0
        : key.type === "region" || (key.type === "label" && regions.has(key.address.id))
          ? 2
          : 1;
    for (const key of keys) {
      const own = addressKey(key.address);
      perAddress.set(own, (perAddress.get(own) ?? 0) + times(key));
    }
    expect(byAddress.map(({ address }, index) => [address, tests[4 + index]])).toEqual(
      addresses.map((address) => [address, perAddress.get(addressKey(address))]),
    );
  });

  it("reads the font once per distinct text measured, one read per code point", () => {
    expect(reads).toHaveLength(332);
    expect([...reads].sort()).toEqual(MEASURED.flatMap(codePoints).sort());
  });

  it("draws the manifest it is given, copying none", () => {
    expect(drawn.listings()).toBe(0);
  });
});

/**
 * `roots` chains of three timelines: the root `r<i>` (4 ♩) holding `c<i>` (2 ♩ at 1 ♩), which
 * holds `g<i>` (1 ♩ at 0); the last root and its child state their band orders.
 */
function chains(roots: number): Manifest {
  const timelines = Array.from({ length: roots }, (_, index) => ({
    id: `#r${index}`,
    unit: "quarters",
    length: [4, 1],
    children: [
      {
        id: `#c${index}`,
        unit: "quarters",
        length: [2, 1],
        offset: [1, 1],
        children: [{ id: `#g${index}`, unit: "quarters", length: [1, 1], offset: [0, 1] }],
      },
    ],
  }));
  const last = roots - 1;
  const order = { [`#r${last}`]: ["markers", "line"], [`#c${last}`]: ["line", "children"] };
  const manifest = loadManifest(
    JSON.stringify({ timetoshare: "0.2.0", timelines, graphical: { order } }),
  );
  if (isLoadError(manifest)) throw new Error(`chains: ${manifest.problems[0]?.message}`);
  return manifest;
}

/** `manifest` with every read of a timeline's `children` counted, by the timeline's ID. */
function walked(manifest: Manifest): {
  readonly manifest: Manifest;
  readonly reads: ReadonlyMap<string, number>;
} {
  const reads = new Map<string, number>();
  const wrap = <T extends TimelineManifest | ChildTimeline>(timeline: T): T =>
    new Proxy(
      { ...timeline, children: timeline.children.map(wrap) },
      {
        get: (target, member, receiver) => {
          if (member === "children") reads.set(target.id, (reads.get(target.id) ?? 0) + 1);
          return Reflect.get(target, member, receiver);
        },
      },
    );
  return { manifest: { ...manifest, timelines: manifest.timelines.map(wrap) }, reads };
}

describe("work per timeline", () => {
  const readsOf = (roots: number): ReadonlyMap<string, number> => {
    const { manifest, reads } = walked(chains(roots));
    draw(manifest, DEFAULT_PLACEMENT, [DEFAULT_LAYER], metrics);
    return reads;
  };
  const small = readsOf(100);
  const large = readsOf(1000);
  const chainOf = (reads: ReadonlyMap<string, number>, index: number) =>
    ["r", "c", "g"].map((prefix) => reads.get(`${prefix}${index}`));

  it("draws 300 and 3,000 timelines, reading every one", () => {
    expect([small.size, large.size]).toEqual([300, 3000]);
  });

  it("reads the first and the last chain as often in the larger manifest as in the smaller", () => {
    expect(chainOf(large, 0)).toEqual(chainOf(small, 0));
    expect(chainOf(large, 999)).toEqual(chainOf(small, 99));
  });

  it("reads no timeline more often in the larger manifest than the most-read of the smaller", () => {
    expect(Math.max(...large.values())).toBe(Math.max(...small.values()));
  });
});

describe("work per placement", () => {
  /**
   * `count` touching extents `[i, i + 1]` placed in order, every end a value whose every
   * conversion to a number (each side of each `<`, `<=`, `>` the row evaluates) is counted.
   */
  const placing = (count: number) => {
    let conversions = 0;
    const value = (number: number) =>
      ({
        valueOf: () => {
          conversions += 1;
          return number;
        },
      }) as unknown as number;
    const rows = new Rows();
    const ends = Array.from({ length: count }, (_, index): readonly [number, number] => [
      value(index),
      value(index + 1),
    ]);
    const placed = ends.map((extent) => rows.place(extent));
    const counted = conversions;
    const [kept = []] = rows.rows;
    // By identity alone: `===` on two objects converts neither.
    const keepsEnds =
      kept.length === count &&
      kept.every(([start, end], index) => start === ends[index]?.[0] && end === ends[index]?.[1]);
    return { conversions: counted, placed, count: rows.count, keepsEnds };
  };
  const small = placing(300);
  const large = placing(3000);

  it("places 300 and 3,000 touching extents all in row 1", () => {
    expect([small.count, large.count]).toEqual([1, 1]);
    expect([
      small.placed.every((row) => row === 1),
      large.placed.every((row) => row === 1),
    ]).toEqual([true, true]);
  });

  it("keeps the values passed in as the ends of row 1, so every comparison of them is counted", () => {
    expect([small.keepsEnds, large.keepsEnds]).toEqual([true, true]);
  });

  it("reads the ends 9,388 times for 300 extents and 133,664 times for 3,000", () => {
    expect([small.conversions, large.conversions]).toEqual([9388, 133664]);
  });
});
