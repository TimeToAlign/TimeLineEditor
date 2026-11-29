/** The layout's length-independent preparation, found once per manifest and cascade; derived in tests/README.md. */

import { indexOf, type Manifest } from "@timetoalign/tilie-core";
import { BLOCK_KEY, type ElementKey } from "@timetoalign/tilie-core/drawing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Item, placeItems } from "../src/block/places.ts";
import { Cascade } from "../src/cascade.ts";
import { P } from "../src/constants.ts";
import { DEFAULT_LAYER, DEFAULT_PLACEMENT, manifestLayer, TextMeasure } from "../src/index.ts";
import type { Context, Holder } from "../src/traversal.ts";
import { loadFile, manifestNames, metrics } from "./support.ts";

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
