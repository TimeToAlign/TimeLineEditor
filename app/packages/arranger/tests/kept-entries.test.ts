/**
 * What a new drawing of a block keeps of the one before (README, "Entries kept across
 * drawings"): descriptors written per element object equal writers' `toDescriptors` of the whole
 * drawing, and a block's entries equal entries made afresh (`freshEntries`, the oracle), keeping
 * the objects of every element a drawing sized around its content shares with its content's;
 * at a new length each entry keeps the owner keys of the entry of its key before, and its
 * attributes object exactly where none of its attribute texts changed.
 */

import type { Block } from "@timetoalign/tilie-core";
import { descriptorsOf, drawingOf, toDescriptors } from "@timetoalign/tilie-writers";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Entry } from "../src/entries.svelte.ts";
import { entriesOf, KEYED_MANIFESTS } from "../src/entries.svelte.ts";
import { freshEntries } from "./freshEntries.ts";
import { A, blockIn, metrics, viewOf } from "./support.ts";

/** Fixtures of every kind of box: frames and cards, ancestor cards, virtual cards, maps. */
const FIXTURES = [
  "bundles/bundle_mixed",
  "groups/group_elided_members",
  "bundles/bundle_arranged_roots",
  "flow/virtual_cards",
  "conversion_maps__maps_seconds",
] as const;

/** Each fixture's block and the placements tried after its own: other lengths, size requests. */
function placementsOf(block: Block, width: number, height: number): Block[] {
  return [
    { ...block, length: block.length + 33 },
    { ...block, width: width + 50 },
    { ...block, width: width + 80, height: height + 20 },
    { ...block, length: block.length - 17, width: width + 5 },
    block,
  ];
}

describe("entries kept across drawings", () => {
  for (const fixture of FIXTURES) {
    it(`${fixture}: equal to entries made afresh, a sized drawing's kept but its own rectangle`, () => {
      const view = viewOf({ id: A, fixture });
      const block = blockIn(view, A);
      const own = drawingOf(block, view.graphical, metrics);
      const first = entriesOf(block.manifest, own, descriptorsOf(own));
      for (const placed of placementsOf(block, own.width, own.height)) {
        const drawing = drawingOf(placed, view.graphical, metrics);
        const descriptors = descriptorsOf(drawing);
        expect(descriptors).toEqual(toDescriptors(drawing));
        const entries = entriesOf(block.manifest, drawing, descriptors);
        expect(entries).toEqual(freshEntries(block.manifest, drawing, descriptors));
        if (placed.length === block.length && placed.width !== block.width) {
          // Sized around the content of the block's own drawing: only the backdrop is new.
          const made = entries.filter((entry, at) => entry !== first[at]);
          expect(made.map((entry) => entry.role)).toEqual(["block"]);
        }
      }
      // The block's own placement again: its own drawing and the very entries it had.
      expect(entriesOf(block.manifest, own, descriptorsOf(own))).toBe(first);
    });
  }
});

describe("entries at a new length", () => {
  const view = viewOf({ id: A, fixture: "bundles/bundle_mixed" });
  const block = blockIn(view, A);

  it("equal entries made afresh along any sequence of lengths, keeping what did not change", () => {
    const lengths = fc.array(fc.integer({ min: -60, max: 120 }), { minLength: 1, maxLength: 6 });
    fc.assert(
      fc.property(lengths, (changes) => {
        let before: readonly Entry[] | null = null;
        let beforeFresh: readonly Entry[] = [];
        for (const change of changes) {
          const drawing = drawingOf(
            { ...block, length: block.length + change },
            view.graphical,
            metrics,
          );
          const descriptors = descriptorsOf(drawing);
          const entries = entriesOf(block.manifest, drawing, descriptors);
          const fresh = freshEntries(block.manifest, drawing, descriptors);
          expect(entries).toEqual(fresh);
          // Entry for entry, key order included.
          entries.forEach((entry, at) => {
            expect(Object.entries(entry.attributes)).toEqual(
              Object.entries(fresh[at]?.attributes ?? {}),
            );
          });
          if (before !== null) {
            const earlier = new Map(before.map((entry) => [entry.key, entry]));
            const earlierFresh = new Map(beforeFresh.map((entry) => [entry.key, entry]));
            for (const entry of entries) {
              const was = earlier.get(entry.key);
              if (was === undefined || was === entry) continue;
              expect(entry.ownerKeys).toBe(was.ownerKeys);
              const unchanged =
                JSON.stringify(Object.entries(earlierFresh.get(entry.key)?.attributes ?? {})) ===
                JSON.stringify(Object.entries(entry.attributes));
              expect(entry.attributes === was.attributes).toBe(unchanged);
            }
          }
          before = entries;
          beforeFresh = fresh;
        }
      }),
      { numRuns: 30 },
    );
  });

  it("keeps the owner keys of every entry and formats only the attributes that change", () => {
    const own = drawingOf(block, view.graphical, metrics);
    const first = entriesOf(block.manifest, own, descriptorsOf(own));
    const longer = drawingOf({ ...block, length: block.length + 33 }, view.graphical, metrics);
    const entries = entriesOf(block.manifest, longer, descriptorsOf(longer));
    const earlier = new Map(first.map((entry) => [entry.key, entry]));
    const kept = entries.filter((entry) => earlier.get(entry.key)?.ownerKeys === entry.ownerKeys);
    expect(kept.length).toBe(entries.filter((entry) => earlier.has(entry.key)).length);
    // The attributes objects kept: exactly the entries none of whose attribute texts changed.
    const same = entries.filter((entry) => earlier.get(entry.key)?.attributes === entry.attributes);
    const unchanged = entries.filter((entry) => {
      const was = earlier.get(entry.key);
      return (
        was !== undefined && JSON.stringify(was.attributes) === JSON.stringify(entry.attributes)
      );
    });
    expect(same).toEqual(unchanged);
    // The block's name, `excerpt`'s and `recording`'s names, and `recording`'s circle (README, 5).
    expect(same.map((entry) => [entry.address, entry.descriptor.tag])).toEqual([
      [{ part: ["name"] }, "text"],
      [{ id: "recording" }, "circle"],
      [{ id: "excerpt", part: ["name"] }, "text"],
      [{ id: "recording", part: ["name"] }, "text"],
    ]);
  });
});

describe("the manifests whose entries are kept", () => {
  const view = viewOf({ id: A, fixture: "bundles/bundle_mixed" });
  const block = blockIn(view, A);

  /**
   * A copy of block A under a manifest object of its own (no entries kept for it yet) keyed at
   * its own length, then `others` more such copies, then the first at +33: how many of its 100
   * entries keep the owner keys and the attributes record of the entry of their key before.
   */
  function keptAfter(others: number) {
    const fresh = () => ({ ...block, manifest: { ...block.manifest } });
    const first = fresh();
    const own = drawingOf(first, view.graphical, metrics);
    const before = new Map(
      entriesOf(first.manifest, own, descriptorsOf(own)).map((entry) => [entry.key, entry]),
    );
    for (let at = 0; at < others; at += 1) {
      const other = fresh();
      const drawing = drawingOf(other, view.graphical, metrics);
      entriesOf(other.manifest, drawing, descriptorsOf(drawing));
    }
    const longer = drawingOf({ ...first, length: first.length + 33 }, view.graphical, metrics);
    const entries = entriesOf(first.manifest, longer, descriptorsOf(longer));
    return {
      entries: entries.length,
      ownerKeys: entries.filter((entry) => before.get(entry.key)?.ownerKeys === entry.ownerKeys)
        .length,
      attributes: entries.filter((entry) => before.get(entry.key)?.attributes === entry.attributes)
        .length,
    };
  }

  it("keeps them for the manifests keyed last, at most KEYED_MANIFESTS", () => {
    expect(KEYED_MANIFESTS).toBe(16);
    expect(keptAfter(0)).toEqual({ entries: 100, ownerKeys: 100, attributes: 4 });
    expect(keptAfter(KEYED_MANIFESTS - 1)).toEqual({ entries: 100, ownerKeys: 100, attributes: 4 });
    expect(keptAfter(KEYED_MANIFESTS)).toEqual({ entries: 100, ownerKeys: 0, attributes: 0 });
  });
});
