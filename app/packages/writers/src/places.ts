/**
 * Where the blocks of a view lie on the canvas: at each block's stated place
 * (`nodePosition`), or packed in the workspace's arrangement.
 */

import type { Block, View } from "@timetoalign/tilie-core";
import { shownBlocksInOrder } from "@timetoalign/tilie-core";
import type { Arranged, Drawing, PackedSize, PaneSource } from "@timetoalign/tilie-layout";
import { arrangedOf, packed } from "@timetoalign/tilie-layout";
import type { FontMetrics } from "@timetoalign/timetoshare";
import { drawingOf, nodePosition } from "./drawing.ts";

/** The gap, in canvas units, between two blocks of an arranged canvas, and between two rows or columns. */
export const ARRANGEMENT_GAP = 32;

/** A block's node rectangle on the canvas: its top left corner and its size. */
export interface NodeRect extends PackedSize {
  readonly x: number;
  readonly y: number;
}

/**
 * Where an arranged canvas packs its blocks from: the top left of every
 * block's stated place (`nodePosition`), the least `x` and the least `y`,
 * so the arrangement stays where it is whichever block comes first;
 * `undefined` without a block.
 */
export function packingOrigin(
  places: readonly { readonly x: number; readonly y: number }[],
): { x: number; y: number } | undefined {
  if (places.length === 0) return undefined;
  return {
    x: Math.min(...places.map(({ x }) => x)),
    y: Math.min(...places.map(({ y }) => y)),
  };
}

/**
 * Where the blocks lie on a canvas arranged `arranged` (`arrangedOf` on the
 * arranger), by block id: their nodes, given in the order they are packed
 * in with their rectangles, packed in that order by layout's `packed`
 * (`docs/drawing.md` in TimeToShare, section 8.6) from `start` (the
 * `packingOrigin` of the blocks' stated places), `ARRANGEMENT_GAP` apart,
 * in a matrix of `arranged.columns` columns. Each block's stated `x` and
 * `y` are kept and not used; a free canvas uses them again.
 */
export function arrangedPlaces(
  nodes: readonly (NodeRect & { readonly id: string })[],
  arranged: Arranged,
  start: { readonly x: number; readonly y: number } | undefined,
): Map<string, { x: number; y: number }> {
  if (start === undefined) return new Map();
  const offsets = packed(nodes, {
    direction: arranged.direction,
    gap: ARRANGEMENT_GAP,
    start: { x: start.x, y: start.y },
    columns: arranged.columns,
  });
  return new Map(nodes.map((node, index) => [node.id, offsets[index] ?? { x: node.x, y: node.y }]));
}

/**
 * The node rectangles of every shown block of `view` at their places, in
 * index order: each at `nodePosition`, sized as its drawing times its scale.
 */
function placedRects(
  view: View,
  draw: (block: Block) => Drawing,
): (NodeRect & { readonly id: string })[] {
  return shownBlocksInOrder(view).map((block) => {
    const drawing = draw(block);
    return {
      id: block.id,
      ...nodePosition(block, drawing),
      width: drawing.width * block.scale,
      height: drawing.height * block.scale,
    };
  });
}

/**
 * Where every shown block of `view` lies on the canvas, by id: packed in
 * index order where the workspace arranges its blocks (`arrangedPlaces`,
 * from the `packingOrigin` of their places; a hidden block takes no place),
 * at `nodePosition` otherwise.
 */
export function blockPlaces(
  view: View,
  metrics: FontMetrics,
  pane?: PaneSource,
): Map<string, { x: number; y: number }> {
  const rects = placedRects(view, (block) =>
    drawingOf(block, view.graphical, metrics, undefined, pane),
  );
  const arranged = arrangedOf(view, null);
  return arranged === null
    ? new Map(rects.map(({ id, x, y }) => [id, { x, y }]))
    : arrangedPlaces(rects, arranged, packingOrigin(rects));
}
