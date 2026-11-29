/** The layout's length-independent preparation, found once per manifest and cascade; derived in tests/README.md. */

import { readFileSync } from "node:fs";
import path from "node:path";
import { indexOf, isLoadError, loadManifest, type Manifest } from "@timetoalign/tilie-core";
import { BLOCK_KEY, type ElementKey } from "@timetoalign/tilie-core/drawing";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Item, placeItems } from "../src/block/places.ts";
import { Cascade } from "../src/cascade.ts";
import { P } from "../src/constants.ts";
import { type Extent, labelExtent, oneTierFit, Rows, widen } from "../src/fit.ts";
import { flowSource } from "../src/flow.ts";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  draw,
  manifestLayer,
  TextMeasure,
} from "../src/index.ts";
import { type SegmentLabel, segmentTiers } from "../src/line.ts";
import { mapSources } from "../src/maps.ts";
import { markersSource } from "../src/markers.ts";
import { regionsSource } from "../src/regions.ts";
import { wholeExtent } from "../src/timeline.ts";
import type { Context, Holder } from "../src/traversal.ts";
import { edit, fixturesDir, loadFile, manifestNames, metrics, set } from "./support.ts";

// What each band module finds that no length changes, counted through passthroughs.
vi.mock("../src/markers.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/markers.ts")>();
  return { ...original, markersSource: vi.fn(original.markersSource) };
});
vi.mock("../src/regions.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/regions.ts")>();
  return { ...original, regionsSource: vi.fn(original.regionsSource) };
});
vi.mock("../src/flow.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/flow.ts")>();
  return { ...original, flowSource: vi.fn(original.flowSource) };
});
vi.mock("../src/maps.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/maps.ts")>();
  return { ...original, mapSources: vi.fn(original.mapSources) };
});

/** The cascade `draw` resolves `manifest` with: the default layer and the manifest's own. */
function cascadeOf(manifest: Manifest): Cascade {
  const index = indexOf(manifest);
  return new Cascade([DEFAULT_LAYER, manifestLayer(manifest)], index.ancestry, index.groups);
}

/** The items of `manifest` placed at the length `length` with `cascade`, as `draw` first places them. */
function placedAt(manifest: Manifest, cascade: Cascade, length: number): Item[] {
  const context: Context = {
    manifest,
    placement: { ...DEFAULT_PLACEMENT, length },
    cascade,
    measure: new TextMeasure(metrics),
    reading: null,
  };
  const block: Holder = { key: BLOCK_KEY, style: cascade.resolve(BLOCK_KEY, undefined) };
  return placeItems(context, block, P);
}

/** A traversal entry, which links its parent, written as its timeline and its start. */
const isEntry = (value: object): value is { manifest: { id: string }; start: unknown } =>
  "manifest" in value && "bands" in value && "parent" in value;

/**
 * Every item placed and every card drawn at its place as text: its place and size, its card's
 * layout, and the elements, bands, framed gaps, markers and timestamps of its member drawing.
 */
function placedText(items: readonly Item[]): string {
  const drawn = items.map((item) => ({
    key: item.key,
    place: [item.x, item.y, item.length, item.scale, item.height, item.DG],
    cards: item.cards.map(({ top, height, layout }) => {
      const at = layout.drawAt(P, 0, top, top + height);
      return {
        top,
        height,
        names: layout.names,
        centred: layout.centred,
        chevrons: layout.chevrons,
        layoutHeight: layout.height,
        contentCount: layout.contentCount,
        elements: at.elements,
        bands: at.bands,
        framed: at.framed,
        markers: [...at.markers.values()],
        marks: [...at.marks.values()],
        timestamps: [...at.timestamps.values()],
        ancestorBands: at.ancestorBands,
      };
    }),
  }));
  return JSON.stringify(drawn, (_key, value: unknown) => {
    if (typeof value === "bigint") return `${value}n`;
    if (value !== null && typeof value === "object" && isEntry(value)) {
      return `entry ${value.manifest.id} at ${JSON.stringify(value.start, (_k, v: unknown) => (typeof v === "bigint" ? `${v}n` : v))}`;
    }
    return value;
  });
}

/**
 * The resolutions placements ask of the cascade from now on: of bands, then of keys of each type
 * in `types`, in that order.
 */
function counting(types: readonly (string | null)[]) {
  const band = vi.spyOn(Cascade.prototype, "resolveBand");
  const resolve = vi.spyOn(Cascade.prototype, "resolve");
  const typed = (type: string | null) =>
    resolve.mock.calls.filter(([key]) => (key as ElementKey).type === type).length;
  return {
    counts: () => [band.mock.calls.length, ...types.map(typed)],
    reset: () => {
      band.mockClear();
      resolve.mockClear();
    },
  };
}

/** The preparations of the markers, regions, flow control and conversion maps bands from now on. */
function preparing() {
  const spies = [
    vi.mocked(markersSource),
    vi.mocked(regionsSource),
    vi.mocked(flowSource),
    vi.mocked(mapSources),
  ];
  for (const spy of spies) spy.mockClear();
  return {
    counts: () => spies.map((spy) => spy.mock.calls.length),
    reset: () => {
      for (const spy of spies) spy.mockClear();
    },
  };
}

/**
 * The time drawing every fixture three times may take: about three times the 7 s measured with
 * every package's tests running at once (4 s alone).
 */
const FIXTURES_TIMEOUT = 20_000;

/** A fixture read anew from its file: a manifest no drawing has seen, which shares no memo. */
function readAnew(name: string): Manifest {
  const result = loadManifest(readFileSync(path.join(fixturesDir, `${name}.yaml`), "utf8"));
  if (isLoadError(result)) throw new Error(`${name}: ${result.problems[0]?.message}`);
  return result;
}

/** `manifest` drawn at the length `length` with the layers `layers` and no reading. */
const drawnAt = (manifest: Manifest, layers: Parameters<typeof draw>[2], length: number) =>
  draw(manifest, { ...DEFAULT_PLACEMENT, length }, layers, metrics);

/** A drawing as text, its exact numbers written out. */
const drawingText = (drawing: Drawing): string =>
  JSON.stringify(drawing, (_key, value: unknown) =>
    typeof value === "bigint" ? `${value}n` : value,
  );

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the length-independent preparation", () => {
  it("is found once: a second placement at another length resolves no band, line or boundary", () => {
    const manifest = loadFile("segment_pages_accolades");
    const cascade = cascadeOf(manifest);
    const count = counting(["timeline", "child", null, "boundary"]);
    placedAt(manifest, cascade, 400);
    expect(count.counts()).toEqual([105, 1, 4, 16, 15]);
    count.reset();
    placedAt(manifest, cascade, 250);
    expect(count.counts()).toEqual([0, 0, 0, 0, 0]);
    count.reset();
    // Another cascade is another styling: everything is found again.
    placedAt(manifest, cascadeOf(manifest), 250);
    expect(count.counts()).toEqual([105, 1, 4, 16, 15]);
  });

  it("prepares each line's bands once: a second placement at another length prepares none", () => {
    const manifest = loadFile("segment_pages_accolades");
    const cascade = cascadeOf(manifest);
    const count = preparing();
    placedAt(manifest, cascade, 400);
    expect(count.counts()).toEqual([5, 5, 5, 5]);
    count.reset();
    placedAt(manifest, cascade, 250);
    expect(count.counts()).toEqual([0, 0, 0, 0]);
    count.reset();
    placedAt(manifest, cascadeOf(manifest), 250);
    expect(count.counts()).toEqual([5, 5, 5, 5]);
  });

  it("draws a region at a second length with no band and no key resolved again", () => {
    const manifest = loadFile("with_region");
    const layers = [DEFAULT_LAYER, manifestLayer(manifest)];
    const count = counting(["region", "label"]);
    drawnAt(manifest, layers, 400);
    expect(count.counts()).toEqual([15, 2, 4]);
    count.reset();
    drawnAt(manifest, layers, 250);
    expect(count.counts()).toEqual([0, 0, 0]);
  });

  it("reports the code points a kept text holds that the font does not map, at every length", () => {
    const manifest = edit("with_region", set("region_1", { name: "\u{E000}" }));
    const layers = [DEFAULT_LAYER, manifestLayer(manifest)];
    expect(drawnAt(manifest, layers, 400).unmapped).toEqual([0xe000]);
    expect(drawnAt(manifest, layers, 250).unmapped).toEqual([0xe000]);
  });

  it("draws every fixture at a second length exactly as a manifest drawn anew", {
    timeout: FIXTURES_TIMEOUT,
  }, () => {
    for (const name of manifestNames()) {
      const manifest = loadFile(name);
      const layers = [DEFAULT_LAYER, manifestLayer(manifest)];
      drawnAt(manifest, layers, 400);
      const again = drawingText(drawnAt(manifest, layers, 250));
      const fresh = readAnew(name);
      const anew = drawingText(drawnAt(fresh, [DEFAULT_LAYER, manifestLayer(fresh)], 250));
      expect(again, name).toBe(anew);
    }
  });

  it("places every fixture at a second length exactly as a placement found anew", () => {
    for (const name of manifestNames()) {
      const manifest = loadFile(name);
      const cascade = cascadeOf(manifest);
      placedAt(manifest, cascade, 400);
      const again = placedText(placedAt(manifest, cascade, 250));
      const anew = placedText(placedAt(manifest, cascadeOf(manifest), 250));
      expect(again, name).toBe(anew);
    }
  });
});

/** The segment-label tiers as first written, the oracle of `segmentTiers`. */
function segmentTiersAsWritten(labels: readonly SegmentLabel[]) {
  const rows = new Rows();
  const tier = labels.map((label) =>
    label.oneTier === undefined ? rows.place(labelExtent(label.x, label.width)) : undefined,
  );
  const ranked = labels
    .flatMap((label, index) =>
      label.oneTier === undefined ? [] : [{ index, label, rank: label.oneTier }],
    )
    .sort(
      (left, right) =>
        Number(right.rank.first) - Number(left.rank.first) ||
        left.rank.roundness - right.rank.roundness ||
        left.label.x - right.label.x ||
        left.index - right.index,
    );
  const occupied = labels.flatMap((label, index) =>
    tier[index] === 1 && label.drawnX !== undefined ? [labelExtent(label.drawnX, label.width)] : [],
  );
  const placed = oneTierFit(
    ranked.map(({ label, rank }) => ({
      drawn:
        label.drawnX === undefined ? undefined : labelExtent(label.drawnX, label.width, rank.g),
      first: rank.first,
    })),
    occupied,
  );
  const kept = ranked.filter((_, at) => placed[at] === true);
  if (kept.length >= 2 && new Set(kept.map(({ rank }) => rank.text)).size === 1) {
    return { tier, count: rows.count };
  }
  for (const { index } of kept) tier[index] = 1;
  return { tier, count: kept.length > 0 ? Math.max(rows.count, 1) : rows.count };
}

/** Whether two extents hold the same doubles, `-0` and `NaN` told apart as `Object.is` does. */
const sameExtent = (left: Extent, right: Extent): boolean =>
  Object.is(left[0], right[0]) && Object.is(left[1], right[1]);

describe("the first pass's folds, written as loops", () => {
  const position = fc.oneof(
    fc.integer({ min: -40, max: 40 }).map((value) => value / 4),
    fc.constantFrom(0, -0, Number.NaN),
  );
  const extent = fc.tuple(position, position);

  it("widens a timeline's extent by its children's exactly as the fold of `widen`", () => {
    fc.assert(
      fc.property(extent, fc.array(extent, { maxLength: 6 }), (own, children) => {
        const folded = children.reduce(widen, own);
        expect(sameExtent(wholeExtent(own, children), folded)).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });

  it("tiers segment labels exactly as the fit first written", () => {
    const label = fc.record({
      x: fc.integer({ min: 0, max: 60 }),
      drawnX: fc.option(fc.integer({ min: 0, max: 60 }), { nil: undefined }),
      width: fc.integer({ min: 0, max: 12 }),
      size: fc.constantFrom(7, 9, 11),
      oneTier: fc.option(
        fc.record({
          g: fc.constantFrom(1, 5),
          first: fc.boolean(),
          roundness: fc.integer({ min: 1, max: 7 }),
          text: fc.constantFrom("1", "2", "10"),
        }),
        { nil: undefined },
      ),
    });
    const tiersAlike = (labels: readonly SegmentLabel[]) => {
      expect(segmentTiers(labels)).toEqual(segmentTiersAsWritten(labels));
    };
    // Few labels, sorted as given; and enough to be gathered by rank before they are sorted.
    fc.assert(fc.property(fc.array(label, { maxLength: 12 }), tiersAlike), { numRuns: 3000 });
    fc.assert(fc.property(fc.array(label, { minLength: 64, maxLength: 120 }), tiersAlike), {
      numRuns: 300,
    });
  });
});
