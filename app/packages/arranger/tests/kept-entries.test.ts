/**
 * What a new drawing of a block keeps of the one before (README, "Entries kept across
 * drawings"): descriptors written per element object equal writers' `toDescriptors` of the whole
 * drawing, and a block's entries equal entries made afresh, keeping the objects of every element
 * a drawing sized around its content shares with its content's.
 */

import type { Block } from "@timetoalign/tilie-core";
import { toDescriptors } from "@timetoalign/tilie-writers";
import { describe, expect, it } from "vitest";
import { descriptorsOf, drawingOf } from "../src/drawing.ts";
import { entriesOf } from "../src/entries.svelte.ts";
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
        // Copies of the descriptors: no entry was made for them, so these are made afresh.
        const fresh = entriesOf(
          block.manifest,
          drawing,
          descriptors.map((descriptor) => ({ ...descriptor })),
        );
        expect(entries).toEqual(fresh);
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
