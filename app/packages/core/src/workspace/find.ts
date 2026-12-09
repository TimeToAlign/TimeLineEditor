/**
 * Find: the timelines and groups of a workspace whose shown name holds a
 * text, by block, and the level that shows each, the editor whose edited
 * element holds it directly, with the editors that lead there from its
 * block.
 */

import { compareCodePoints } from "../json.ts";
import type { Facet, OwnerAddress } from "../manifest/address.ts";
import { BUNDLE_ADDRESS, bandAddress, cardAddress, idAddress } from "../manifest/address.ts";
import { holdingOf, placedCards } from "../manifest/containers.ts";
import { locateTimeline, timelinesInOrder } from "../manifest/tree.ts";
import type { Manifest } from "../manifest/types.ts";
import type { Address } from "./address.ts";
import { inBlock } from "./address.ts";
import type { EditorKind } from "./sessions.ts";
import type { View } from "./view.ts";
import { blocksInOrder } from "./view.ts";

/** Something listed under a label it shows, told apart from its namesakes by its ID. */
export interface Labelled {
  readonly label: string;
  readonly id: string;
}

/**
 * The one order of every list of timelines or groups: by the label shown,
 * by code points, then by ID.
 */
export function compareLabelled(left: Labelled, right: Labelled): number {
  return compareCodePoints(left.label, right.label) || compareCodePoints(left.id, right.id);
}

/** What Find lists: a group, a root timeline, a child timeline or a virtual timeline. */
export type FoundKind = "group" | "root" | "child" | "virtual";

/** One entry of Find. */
export interface FoundEntry extends Labelled {
  readonly kind: FoundKind;
  /** The group's or the timeline's address `{block, id}`. */
  readonly address: Address;
  /** A child's parent's shown name; `null` for every other kind. */
  readonly parent: string | null;
}

/** The entries of one block, which Find lists disabled where the block is hidden. */
export interface FoundBlock {
  readonly block: string;
  /** The block's shown name: its manifest's name, else its ID. */
  readonly label: string;
  readonly hidden: boolean;
  readonly entries: readonly FoundEntry[];
}

/**
 * Every timeline (root, child, virtual) and every group of `view`'s blocks
 * whose shown name (its name, else its ID) contains `text`, ignoring case:
 * by block in the blocks' drawing order (`blocksInOrder`), hidden ones
 * included, each block's entries by `compareLabelled`; a block with none is
 * left out. An empty text finds nothing.
 */
export function findEntries(view: View, text: string): FoundBlock[] {
  const wanted = text.toLowerCase();
  if (wanted === "") return [];
  const found: FoundBlock[] = [];
  for (const block of blocksInOrder(view)) {
    const entries = entriesOf(block.id, block.manifest).filter((entry) =>
      entry.label.toLowerCase().includes(wanted),
    );
    if (entries.length === 0) continue;
    found.push({
      block: block.id,
      label: block.manifest.name ?? block.id,
      hidden: block.hidden === true,
      entries: entries.sort(compareLabelled),
    });
  }
  return found;
}

/** Every group and timeline of the block `block`, unsorted. */
function entriesOf(block: string, manifest: Manifest): FoundEntry[] {
  const entry = (
    id: string,
    label: string,
    kind: FoundKind,
    parent: string | null = null,
  ): FoundEntry => ({ id, label, kind, parent, address: inBlock(block, idAddress(id)) });
  return [
    ...manifest.groups.map((group) => entry(group.id, group.name ?? group.id, "group")),
    ...timelinesInOrder(manifest).map(({ timeline, parent }) =>
      parent === undefined
        ? entry(timeline.id, timeline.name ?? timeline.id, "root")
        : entry(
            timeline.id,
            timeline.name ?? timeline.id,
            "child",
            parent.timeline.name ?? parent.timeline.id,
          ),
    ),
    ...(manifest.virtual_timelines ?? []).map((virtual) =>
      entry(virtual.id, virtual.name ?? virtual.id, "virtual"),
    ),
  ];
}

/** One editor on the way to a level: the address a double-click opens it on, and the editor it opens. */
export interface EditorStep {
  /** What is double-clicked: the block, a frame, a timeline, or a timeline's children band. */
  readonly pressed: Address;
  readonly target: Address;
  readonly kind: EditorKind;
}

/**
 * The editors that lead from the block of `address` (a group's or a
 * timeline's `{block, id}`) down to the level that shows it, outermost
 * first, the last being that level: for a group's frame, and for the card
 * of a root or virtual timeline that no group lists, the bundle editor of
 * its block; for a member's card, the group editor of the first group
 * listing it (its first frame in drawing order), inside the bundle editor;
 * for a child that no group lists, the children editor of its parent,
 * entered through the parent's timeline editor at the level that shows the
 * parent. `null` for an address naming no group or timeline of a block.
 */
export function editorsDownTo(view: View, address: Address): readonly EditorStep[] | null {
  const { block, id } = address;
  const manifest = block === undefined ? undefined : view.blocks[block]?.manifest;
  if (block === undefined || id === undefined || manifest === undefined) return null;
  const step = (element: OwnerAddress, kind: EditorKind): EditorStep => {
    const pressed = inBlock(block, element);
    return { pressed, target: pressed, kind };
  };
  const bundle = step(BUNDLE_ADDRESS, "bundle");
  if (manifest.groups.some((group) => group.id === id)) return [bundle];
  const frame = placedCards(manifest, id).find((card) => holdingOf(card) === "frame");
  const group = frame?.holder?.address.id;
  if (group !== undefined) return [bundle, step(idAddress(group), "group")];
  if ((manifest.virtual_timelines ?? []).some((virtual) => virtual.id === id)) return [bundle];
  const located = locateTimeline(manifest, id);
  if (located === undefined) return null;
  if (located.parent === undefined) return [bundle];
  const parent = located.parent.timeline.id;
  const above = editorsDownTo(view, inBlock(block, idAddress(parent)));
  if (above === null) return null;
  const children: Facet = "children";
  const timeline = step(idAddress(parent), "timeline");
  return [
    ...above,
    timeline,
    {
      pressed: inBlock(block, bandAddress(parent, children)),
      target: timeline.target,
      kind: "children",
    },
  ];
}

/**
 * What choosing `address` selects at the level that shows it: a group's
 * frame `{block, id: G}`, a timeline's card `{block, id: T, part: ["card"]}`
 * where it has one at that level (a member's or an ungrouped root's or
 * virtual timeline's), else the timeline itself (a child drawn in its
 * parent's card).
 */
export function foundSelection(view: View, address: Address): Address {
  const { block, id } = address;
  const manifest = block === undefined ? undefined : view.blocks[block]?.manifest;
  if (block === undefined || id === undefined || manifest === undefined) return address;
  return placedCards(manifest, id).length > 0 ? inBlock(block, cardAddress(id)) : address;
}
