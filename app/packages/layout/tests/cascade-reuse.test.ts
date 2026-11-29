import { indexOf, type Manifest } from "@timetoalign/tilie-core";
import {
  type ElementKey,
  manifestElements,
  selectorMatches,
} from "@timetoalign/tilie-core/drawing";
import type { Address, Graphical, Rule, Selector } from "@timetoalign/timetoshare";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cascade, type Style } from "../src/cascade.ts";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  draw,
  INITIAL_STYLE,
  manifestLayer,
} from "../src/index.ts";
import { edit, loadFile, metrics, target } from "./support.ts";

// Every cascade built, whoever builds it: `draw` takes its class from this module.
const built = vi.hoisted(() => ({ count: 0 }));
vi.mock("../src/cascade.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/cascade.ts")>();
  class Counted extends original.Cascade {
    constructor(...parameters: ConstructorParameters<typeof original.Cascade>) {
      super(...parameters);
      built.count += 1;
    }
  }
  return { ...original, Cascade: Counted };
});

/** The layers an application draws a block with: built anew for every draw, as it does. */
const layersOf = (manifest: Manifest, graphical: Graphical = {}) => [
  DEFAULT_LAYER,
  graphical,
  manifestLayer(manifest),
];

/** The calls `method` of every cascade receives while `run` runs. */
function counting<T>(run: () => T): {
  readonly result: T;
  readonly resolves: number;
  readonly tests: number;
  readonly built: number;
} {
  const spies = (["resolve", "resolveBand", "resolveUnaddressed"] as const).map((method) =>
    vi.spyOn(Cascade.prototype, method),
  );
  const matches = vi.spyOn(Cascade.prototype, "matches");
  const before = built.count;
  const result = run();
  const counts = {
    result,
    resolves: spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0),
    tests: matches.mock.calls.length,
    built: built.count - before,
  };
  for (const spy of [...spies, matches]) spy.mockRestore();
  return counts;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the cascade kept across draws", () => {
  // `bare` is drawn alone here: no other test of this file draws it before.
  const manifest = loadFile("bare");
  const keys = manifestElements(manifest);
  const drawBare = (graphical?: Graphical) =>
    draw(manifest, DEFAULT_PLACEMENT, layersOf(manifest, graphical), metrics);
  const first = counting(() => drawBare());
  const second = counting(() => drawBare());

  it("builds one cascade for the first draw and resolves every key once, the line's two unnamed elements besides", () => {
    // The block, the card, the root's line, its name, its five bands, the wedges and the
    // coordinate labels of `origin` and `length`; the line also resolves the wedge and the
    // cross-section line of a position no named timestamp holds.
    expect(keys.map((key) => key.type)).toEqual([
      "block",
      "card",
      "timeline",
      "name",
      "band",
      "band",
      "band",
      "wedge",
      "label",
      "wedge",
      "label",
      "band",
      "band",
    ]);
    expect(first.built).toBe(1);
    expect(first.resolves).toBe(keys.length + 2);
  });

  it("builds none for a second draw, whose layer list and manifest layer are new objects", () => {
    expect(second.built).toBe(0);
    expect(second.resolves).toBeLessThanOrEqual(first.resolves);
    expect(second.result).toEqual(first.result);
  });

  it("tests no rule in a second draw: every key's rules are known by its signature", () => {
    // The default layer's one rule naming an address names `{part: [name]}`, which no key of
    // `bare` has (it has no title), so no key is tested against it either.
    expect(first.tests).toBeGreaterThan(0);
    expect(second.tests).toBe(0);
  });

  it("builds a new one when a layer's rules change, and keeps that one too", () => {
    const rules: Rule[] = [{ select: { element: "band" }, set: { stroke: "red" } }];
    expect(counting(() => drawBare({ rules })).built).toBe(1);
    expect(counting(() => drawBare({ rules })).built).toBe(0);
  });

  it("builds a new one for another manifest", () => {
    const renamed = edit("bare", {
      type: "set",
      changes: [{ target: target("bare"), values: { name: "Renamed" } }],
    });
    expect(counting(() => draw(renamed, DEFAULT_PLACEMENT, layersOf(renamed), metrics)).built).toBe(
      1,
    );
  });
});

/** The fixtures whose keys the property draws on: regions with classes, groups, windows, stamps. */
const FIXTURES = [
  "groups/group_child_member_stamps",
  "groups/group_styled",
  "flow/virtual_cards",
  "flow/sections",
  "flow/sonata_exposition",
];

/** Every key of `manifest`, each region's also with its place in its row (`alternate`). */
function keysOf(manifest: Manifest): ElementKey[] {
  return manifestElements(manifest).flatMap((key) =>
    key.type === "region" || key.type === "label"
      ? [key, { ...key, alternate: false }, { ...key, alternate: true }]
      : [key],
  );
}

/** The values a selector member could take that `key` holds: what makes a selector match it. */
function valuesOf(key: ElementKey): { readonly [M in keyof Selector]-?: readonly Selector[M][] } {
  const some = <T>(...values: (T | null | undefined)[]) =>
    values.filter((value): value is T => value !== null && value !== undefined);
  const { id, facet, part } = key.address;
  const [first, ...rest] = part ?? [];
  const address: Address = {
    ...(id === undefined ? {} : { id }),
    ...(facet === undefined ? {} : { facet }),
    ...(first === undefined ? {} : { part: [first, ...rest] }),
  };
  return {
    element: some(key.type),
    addresses: [[address]],
    domain: some(key.domain),
    modality: some(key.modality),
    class: some(key.class, ...(key.types ?? [])),
    facet: some(key.facet),
    within: some(key.timeline, key.group, key.window),
    inside: key.inside,
    coordinates: some(key.coordinates),
    alternate: some(key.alternate),
  };
}

const MEMBERS = [
  "element",
  "addresses",
  "domain",
  "modality",
  "class",
  "facet",
  "within",
  "inside",
  "coordinates",
  "alternate",
] as const;

/**
 * Selectors that match one key of `keys` or almost do: each member absent, or taken from that
 * key, or from another key, so that a rule both matches and fails on keys of one signature.
 */
function selectors(keys: readonly ElementKey[]): fc.Arbitrary<Selector> {
  return fc
    .record({
      own: fc.nat({ max: keys.length - 1 }),
      other: fc.nat({ max: keys.length - 1 }),
      sources: fc.array(fc.constantFrom("none", "none", "none", "own", "own", "other"), {
        minLength: MEMBERS.length,
        maxLength: MEMBERS.length,
      }),
      choice: fc.nat(),
    })
    .map(({ own, other, sources, choice }) => {
      const values = {
        own: valuesOf(keys[own] as ElementKey),
        other: valuesOf(keys[other] as ElementKey),
      };
      const select: Selector = {};
      MEMBERS.forEach((name, index) => {
        const source = sources[index] ?? "none";
        if (source === "none") return;
        const held: readonly unknown[] = values[source][name];
        if (held.length > 0) Object.assign(select, { [name]: held[choice % held.length] });
      });
      return select;
    });
}

/**
 * The `stroke` the highest-ranked rule matching `key` sets, by section 2.5's ranks (layer,
 * `addresses`, `within` depth, `class`, `facet`, `coordinates` or `alternate`, `element`,
 * `inside`, the count of `domain` and `modality`, position), read with core's `selectorMatches`
 * alone; `inherited` where none sets one. Without the rules naming `addresses` unless
 * `addressed`.
 */
function topStroke(
  layers: readonly Graphical[],
  key: ElementKey,
  index: {
    readonly ancestry: ReadonlyMap<string, readonly string[]>;
    readonly groups: ReadonlySet<string>;
  },
  addressed: boolean,
  inherited: string,
): string {
  let best: { readonly rank: readonly number[]; readonly stroke: string } | undefined;
  const above = (left: readonly number[], right: readonly number[]) => {
    for (const [at, value] of left.entries()) {
      if (value !== right[at]) return value > (right[at] ?? 0);
    }
    return false;
  };
  layers.forEach((layer, level) => {
    (layer.rules ?? []).forEach(({ select, set }, position) => {
      if (typeof set === "string" || set.stroke === undefined) return;
      if (!addressed && select.addresses !== undefined) return;
      if (!selectorMatches(select, key, index.ancestry)) return;
      const within =
        select.within === undefined
          ? 0
          : index.groups.has(select.within)
            ? 1
            : (index.ancestry.get(select.within)?.length ?? -1) + 1;
      const named = (...members: (keyof Selector)[]) =>
        members.filter((name) => select[name] !== undefined).length;
      const rank = [
        level,
        named("addresses"),
        within,
        Math.min(1, named("class", "facet", "coordinates", "alternate")),
        named("element"),
        named("inside"),
        named("domain", "modality"),
        position,
      ];
      if (best === undefined || above(rank, best.rank)) best = { rank, stroke: set.stroke };
    });
  });
  return best?.stroke ?? inherited;
}

describe("a cascade answering many keys", () => {
  const parents: readonly (Style | undefined)[] = [
    undefined,
    INITIAL_STYLE,
    { ...INITIAL_STYLE, stroke: "#123456", "font-size": 13, display: "none" },
  ];

  it("matches a class a region names alone, and an address only with its other members", () => {
    const manifest = loadFile("flow/virtual_cards");
    const index = indexOf(manifest);
    const keys = manifestElements(manifest);
    const region = keys.find((key) => key.types?.includes("tts:AtomicSection"));
    const line = keys.find((key) => key.type === "timeline");
    if (region === undefined || line === undefined) throw new Error("no region with a class");
    const at = (key: ElementKey): Address => ({ id: key.address.id ?? "" });
    const cascade = new Cascade(
      [
        {
          rules: [
            { select: { class: "tts:AtomicSection" }, set: { stroke: "atomic" } },
            { select: { addresses: [at(line)], element: "band" }, set: { stroke: "band there" } },
          ],
        },
      ],
      index.ancestry,
      index.groups,
    );
    // The other keys of the region's signature first, so that a kept answer would be read.
    for (const key of keys) cascade.resolve(key, undefined);
    expect(cascade.resolve(region, undefined).stroke).toBe("atomic");
    expect(cascade.resolve({ ...region, types: [] }, undefined).stroke).toBe("none");
    expect(cascade.resolve(line, undefined).stroke).toBe("none");
  });

  it.each(FIXTURES)(
    "answers every key of %s as a cascade built for that key alone, the top rule by rank",
    (name) => {
      const manifest = loadFile(name);
      const index = indexOf(manifest);
      const keys = keysOf(manifest);
      const layer = fc.array(selectors(keys), { maxLength: 8 });
      const ask = fc.record({
        key: fc.nat({ max: keys.length - 1 }),
        parent: fc.nat({ max: parents.length - 1 }),
        how: fc.constantFrom("resolve", "resolveBand", "resolveUnaddressed"),
      });
      fc.assert(
        fc.property(
          fc.array(layer, { minLength: 1, maxLength: 3 }),
          fc.array(ask, { minLength: 1, maxLength: 60 }),
          (selected, asks) => {
            // Every rule sets its own stroke, and some a display and a font size.
            const layers: Graphical[] = selected.map((selects, level) => ({
              rules: selects.map((select, position) => ({
                select,
                set: {
                  stroke: `rule ${level} ${position}`,
                  ...(position % 3 === 0
                    ? { display: position % 2 === 0 ? "none" : "inline" }
                    : {}),
                  ...(position % 4 === 0 ? { "font-size": position + 1 } : {}),
                },
              })),
            }));
            const shared = new Cascade(layers, index.ancestry, index.groups);
            for (const { key, parent, how } of asks) {
              const element = keys[key] as ElementKey;
              const holder = parents[parent];
              const alone = new Cascade(layers, index.ancestry, index.groups);
              const answer = shared[how](element, holder);
              expect(answer).toEqual(alone[how](element, holder));
              const style = "style" in answer ? answer.style : answer;
              expect(style.stroke).toBe(
                topStroke(
                  layers,
                  element,
                  index,
                  how !== "resolveUnaddressed",
                  holder?.stroke ?? "none",
                ),
              );
            }
          },
        ),
        { numRuns: 200 },
      );
    },
  );
});
