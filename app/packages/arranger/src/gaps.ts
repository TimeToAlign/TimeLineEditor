/**
 * The gap the pointer rests on among a canvas's nodes (`docs/drawing.md` in
 * TimeToShare, section 8.9): its block, its piece, and what it says.
 */

import type { BlockId } from "@timetoalign/tilie-core";
import type { DrawingPoint, GapPiece } from "@timetoalign/tilie-layout";
import { gapAt, gapText, raisedRoot, stackingOf } from "@timetoalign/tilie-layout";
import type { BlockNode } from "./node.ts";

/** A gap the pointer rests on: its block, its piece, and where the pointer is on the canvas. */
export interface GapHover {
  readonly block: BlockId;
  readonly piece: GapPiece;
  /** The pointer's abscissa and the gap's top, in canvas units. */
  readonly x: number;
  readonly top: number;
  /** What the gap says (`gapText`). */
  readonly text: string;
}

/**
 * The gap under the canvas point `point` (canvas units) among `nodes`, the
 * last node holding one (`gapAt`, as each node stacks its drawing for its
 * editor); `null` for none.
 */
export function gapHoverAt(nodes: readonly BlockNode[], point: DrawingPoint): GapHover | null {
  for (const node of nodes.toReversed()) {
    const { block, drawing, editing } = node.data;
    const local = {
      x: (point.x - node.position.x) / block.scale,
      y: (point.y - node.position.y) / block.scale,
    };
    const piece = gapAt(drawing, local, stackingOf(drawing, raisedRoot(block, editing)));
    if (piece === null) continue;
    return {
      block: block.id,
      piece,
      x: point.x,
      top: node.position.y + piece.element.yt * block.scale,
      text: gapText(block.manifest, piece),
    };
  }
  return null;
}
