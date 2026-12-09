/**
 * The tree the drawing nests, as the keyboard walks it: the siblings of a
 * selected element in drawing order, the first element an element holds and
 * the container holding it. The levels are the shown blocks on the
 * arranger, a bundle's frames and ungrouped cards, a frame's member cards
 * and a card's bands. Nothing here reads the DOM.
 */

import type { Address, BlockId, Editing, View } from "@timetoalign/tilie-core";
import {
  addressParts,
  cardAddress,
  editedSelection,
  idAddress,
  inBlock,
  sameAddress,
  samePlaceKey,
  shownBlocksInOrder,
} from "@timetoalign/tilie-core";
import type { Drawing, DrawnBox } from "./elements.ts";
import { isAncestorCard, isBand, workedBox } from "./hits.ts";
import { shownItemOrder } from "./reorder.ts";

/** The drawing of a shown block; `undefined` for a block the view does not show. */
export type DrawingOf = (block: BlockId) => Drawing | undefined;

/** Whether `box` is a placed card (never an ancestor card). */
function placedCard(box: DrawnBox): boolean {
  return box.kind === "card" && !isAncestorCard(box);
}

/** The items of block `block`: its frames and ungrouped cards in its arrangement's order. */
function itemsOf(view: View, block: BlockId, drawing: Drawing): readonly Address[] {
  const shown = view.blocks[block];
  if (shown === undefined) return [];
  const order = shownItemOrder(shown);
  const items = drawing.boxes.filter(
    (box) =>
      (box.kind === "frame" || placedCard(box)) &&
      box.holder === null &&
      box.key !== null &&
      box.key.member === undefined,
  );
  const rank = (box: DrawnBox) => order.indexOf(box.key?.item ?? "");
  return [...items]
    .sort((left, right) => rank(left) - rank(right))
    .map((box) => inBlock(block, box.address));
}

/** The member cards of the frame of group `group`, top to bottom. */
function membersOf(block: BlockId, drawing: Drawing, group: string): readonly Address[] {
  const cards = drawing.boxes.filter(
    (box) => placedCard(box) && box.holder !== null && samePlaceKey(box.holder, { item: group }),
  );
  return [...cards]
    .sort((left, right) => left.y - right.y)
    .map((box) => inBlock(block, box.address));
}

/** The bands of timeline `timeline`'s card, top to bottom, each address once. */
function bandsOf(block: BlockId, drawing: Drawing, timeline: string): readonly Address[] {
  const seen = new Set<string>();
  const bands: DrawnBox[] = [];
  for (const box of drawing.boxes) {
    if (!isBand(box) || box.band.timeline !== timeline || seen.has(box.band.facet)) continue;
    seen.add(box.band.facet);
    bands.push(box);
  }
  return bands.sort((left, right) => left.y - right.y).map((box) => inBlock(block, box.address));
}

/** The box `address` names in its block's drawing, the one of the frame worked in for a shared card. */
function boxNamed(address: Address, drawing: Drawing, editing: Editing | null) {
  const { block, element } = addressParts(address);
  return element === null ? undefined : workedBox(drawing, block, element, editing);
}

/**
 * The element holding `address` (a block's item its block, a member card its
 * group's frame, a band its timeline's card); `null` for a block, for an
 * element the walk does not reach and for an element of a block not drawn.
 */
export function containerOf(
  view: View,
  address: Address,
  drawingOf: DrawingOf,
  editing: Editing | null,
): Address | null {
  const { block, element } = addressParts(address);
  const drawing = drawingOf(block);
  if (element === null || drawing === undefined || view.blocks[block] === undefined) return null;
  const box = boxNamed(address, drawing, editing);
  if (box === undefined) return null;
  if (box.kind === "band") {
    return box.band === undefined ? null : inBlock(block, cardAddress(box.band.timeline));
  }
  if (box.kind !== "frame" && box.kind !== "card") return null;
  if (box.holder === null) return { block };
  return box.kind === "card" ? inBlock(block, idAddress(box.holder.item)) : null;
}

/**
 * The elements `address` holds, in drawing order: a block's items, a
 * frame's member cards, a card's bands; empty for anything else.
 */
export function heldBy(
  view: View,
  address: Address,
  drawingOf: DrawingOf,
  editing: Editing | null,
): readonly Address[] {
  const { block, element } = addressParts(address);
  const drawing = drawingOf(block);
  if (drawing === undefined || view.blocks[block] === undefined) return [];
  if (element === null) return itemsOf(view, block, drawing);
  const box = boxNamed(address, drawing, editing);
  if (box?.kind === "frame" && element.id !== undefined) {
    return membersOf(block, drawing, element.id);
  }
  if (box?.kind === "card" && element.id !== undefined) return bandsOf(block, drawing, element.id);
  return [];
}

/**
 * The siblings of `address` in drawing order, itself among them: the shown
 * blocks by their `index` on the arranger, the items of its block, the
 * member cards of its frame or the bands of its card (`heldBy` of its
 * container). `null` where it has none: the edited element of the
 * innermost open editor `editing`, a block while an editor is open, an
 * element the walk does not reach.
 */
export function siblingsOf(
  view: View,
  address: Address,
  drawingOf: DrawingOf,
  editing: Editing | null,
): readonly Address[] | null {
  if (editing !== null) {
    const [edited] = editedSelection(view, editing).values();
    if (edited !== undefined && sameAddress(edited, address)) return null;
  }
  const { block, element } = addressParts(address);
  if (element === null) {
    if (editing !== null || view.blocks[block]?.hidden === true) return null;
    return shownBlocksInOrder(view).map((shown) => ({ block: shown.id }));
  }
  const container = containerOf(view, address, drawingOf, editing);
  if (container === null) return null;
  const siblings = heldBy(view, container, drawingOf, editing);
  return siblings.some((sibling) => sameAddress(sibling, address)) ? siblings : null;
}
