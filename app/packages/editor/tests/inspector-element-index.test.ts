/// <reference types="node" />
/**
 * The index of a manifest's element keys the Properties tab reads (README,
 * "The element index of the Properties tab"): each of its lists equals the
 * filter of every key by that list's condition, in the manifest's order, and
 * the facets held below each timeline equal the definition's pass over
 * every key; on every manifest fixture and on core's edition skeleton.
 */

import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { resolveSelection } from "@timetoalign/tilie-arranger";
import type { Facet, Manifest, Store } from "@timetoalign/tilie-core";
import {
  addressKey,
  indexOf,
  isLoadError,
  loadManifest,
  selectionOf,
} from "@timetoalign/tilie-core";
import type { ElementKey } from "@timetoalign/tilie-core/drawing";
import { selectorMatches } from "@timetoalign/tilie-core/drawing";
import { drawingOf } from "@timetoalign/tilie-writers";
import { fontMetrics, SCHEMA_VERSION } from "@timetoalign/timetoshare";
import { describe, expect, it, vi } from "vitest";
import { SKELETON_ROOT, skeletonText } from "../../core/tests/skeleton.ts";
import { bandList } from "../src/inspector/display.ts";
import { elementIndexOf, facetsBelow } from "../src/inspector/elementIndex.ts";
import { blockId, fixture, storeOf } from "./support.ts";

vi.mock("@timetoalign/tilie-writers", async (original) => {
  const module = await original<typeof import("@timetoalign/tilie-writers")>();
  return { ...module, drawingOf: vi.fn(module.drawingOf) };
});

const draws = vi.mocked(drawingOf);

/** `items` grouped by `keyOf`, each group in their order. */
function groupBy<K>(
  items: readonly ElementKey[],
  keyOf: (item: ElementKey) => K,
): Map<K, ElementKey[]> {
  const groups = new Map<K, ElementKey[]>();
  for (const item of items) {
    const at = keyOf(item);
    const group = groups.get(at);
    if (group === undefined) groups.set(at, [item]);
    else group.push(item);
  }
  return groups;
}

const directory = path.join(
  path.dirname(createRequire(import.meta.url).resolve("@timetoalign/timetoshare/package.json")),
  "fixtures",
  SCHEMA_VERSION,
);

/** Every manifest fixture, without `.yaml` and without the minimal twins. */
const FIXTURES = ["", "groups/", "bundles/", "flow/"].flatMap((prefix) =>
  readdirSync(path.join(directory, prefix))
    .filter((name) => name.endsWith(".yaml") && !name.endsWith(".minimal.yaml"))
    .map((name) => `${prefix}${name.slice(0, -5)}`)
    .sort(),
);

/** A facet for some keys, as the band list's own one does: regions, maps and wedges. */
function heldOf(_manifest: Manifest, key: ElementKey): Facet | undefined {
  if (key.type === "region") return "regions";
  if (key.type === "map") return "conversion_maps";
  return key.type === "wedge" ? "markers" : undefined;
}

/**
 * The index of `manifest` read against the definitions: a filter of every key for each list,
 * for every address and type, and for the timelines `chosen` picks (all by default).
 */
function expectIndexAsDefined(
  manifest: Manifest,
  chosen: (timelines: readonly string[]) => readonly string[] = (timelines) => timelines,
): void {
  const { elements, ancestry } = indexOf(manifest);
  const index = elementIndexOf(manifest);
  expect(elementIndexOf(manifest)).toBe(index);
  expect(index.elements).toBe(elements);
  const ancestryOf = (timeline: string) => ancestry.get(timeline) ?? [timeline];
  const types = [...new Set(elements.map((key) => key.type))];
  /** The keys of each type a selector `within: id` matches: core's `selectorMatches` itself. */
  const expectWithin = (id: string): void => {
    for (const type of types) {
      expect(index.within(id, type)).toEqual(
        elements.filter(
          (key) => key.type === type && selectorMatches({ within: id }, key, ancestry),
        ),
      );
    }
  };
  // The keys of each address and of each type, grouped in one pass over every key in its order.
  const byAddress = groupBy(elements, (key) => addressKey(key.address));
  for (const text of [...byAddress.keys(), addressKey({ id: "no_such_id" })]) {
    expect(index.at(text)).toEqual(byAddress.get(text) ?? []);
  }
  for (const key of elements) expect(index.textOf(key)).toBe(addressKey(key.address));
  const byType = groupBy(elements, (key) => key.type);
  for (const type of [...byType.keys(), "jump" as const]) {
    expect(index.ofType(type)).toEqual(byType.get(type) ?? []);
  }
  const timelines = new Set(
    elements.flatMap((key) => (key.timeline === null ? [] : [key.timeline])),
  );
  for (const timeline of [...chosen([...timelines]), "no_such_id"]) {
    expect(index.ancestry(timeline)).toEqual(ancestryOf(timeline));
    expect(index.on(timeline)).toEqual(elements.filter((key) => key.timeline === timeline));
    expect(index.belowParent(timeline)).toEqual(
      elements.filter((key) => {
        if (key.timeline === null) return false;
        const ids = ancestryOf(key.timeline);
        return ids.length > 1 && ids.at(-2) === timeline;
      }),
    );
    expectWithin(timeline);
    expect(index.inTree(timeline)).toEqual(
      elements.filter((key) => key.timeline !== null && ancestryOf(key.timeline)[0] === timeline),
    );
    const below = facetsBelow(manifest, heldOf).get(timeline) ?? new Set();
    for (const facet of ["regions", "conversion_maps", "markers", "children"] as const) {
      const defined = elements.some(
        (key) =>
          key.timeline !== null &&
          key.timeline !== timeline &&
          heldOf(manifest, key) === facet &&
          ancestryOf(key.timeline).includes(timeline),
      );
      expect(below.has(facet)).toBe(defined);
    }
  }
  // A group's frame and a virtual timeline's windows, named `within`.
  for (const id of new Set(elements.flatMap(({ group, window }) => [group, window]))) {
    if (id === undefined) continue;
    expectWithin(id);
  }
  // The keys at several addresses, some named twice: each place in the manifest's order once.
  const texts = [...byAddress.keys()];
  const some = texts.filter((_, at) => at % 2 === 0);
  expect(index.atAny([...some, ...some].reverse())).toEqual(
    elements.filter((key) => some.includes(addressKey(key.address))),
  );
}

describe("the element index of the Properties tab", () => {
  it.each(FIXTURES)("equals its definitions in %s", (name) => {
    expectIndexAsDefined(fixture(name));
  });

  it("equals its definitions on the edition skeleton", { timeout: 60_000 }, () => {
    const manifest = loadManifest(skeletonText());
    if (isLoadError(manifest)) throw new Error("the skeleton is refused");
    // The root, its parts, and the first page, accolade and measure of the second part.
    const page = `${SKELETON_ROOT}_2_p13`;
    expectIndexAsDefined(manifest, (timelines) => [
      SKELETON_ROOT,
      `${SKELETON_ROOT}_1`,
      `${SKELETON_ROOT}_2`,
      `${SKELETON_ROOT}_3`,
      ...timelines.filter((id) => id.startsWith(page)).slice(0, 3),
    ]);
  });
});

describe("the band list's reading of a block", () => {
  const A = blockId(0);
  /** The band list of the timeline `id` of block A in the store's view; the drawings it asked for. */
  function listed(store: Store, id: string): { rows: number; drawn: number } {
    const subjects = resolveSelection(
      store.view,
      selectionOf([{ block: A, id }]),
      null,
      fontMetrics,
    );
    // Counted from here: the selection's resolution draws too, and only the band list's drawings are asked about.
    draws.mockClear();
    const rows = bandList(store.view, subjects)?.length ?? 0;
    return { rows, drawn: draws.mock.calls.length };
  }

  it("is made once per view and block: another selection in the same view draws nothing", () => {
    const store = storeOf("bundles/bundle_mixed");
    const first = listed(store, "score");
    expect(first.drawn).toBe(1);
    // Another timeline, then the first again: the reading of the view is kept.
    expect(listed(store, "performance").drawn).toBe(0);
    expect(listed(store, "score")).toEqual({ rows: first.rows, drawn: 0 });
    // A command gives a new view and block: a new reading draws the block again.
    expect(
      store.dispatch({
        type: "set",
        changes: [{ target: { block: A }, values: { x: 16 } }],
      }),
    ).toBeNull();
    expect(listed(store, "score")).toEqual({ rows: first.rows, drawn: 1 });
  });
});
