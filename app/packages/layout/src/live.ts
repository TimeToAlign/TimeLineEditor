/**
 * What the canvas hands a drawing while it shows it: a block's placement
 * during a gesture, before anything is stored, and the pane drawings are
 * fitted to. Pure types; the canvas keeps the state they describe.
 */

import type { Block, FlowReading } from "@timetoalign/tilie-core";
import type { Drawing, View } from "./elements.ts";

/**
 * A block's placement as the canvas shows it during a gesture, before
 * anything is stored, and the drawing its node shows then, its items and
 * cards where the gesture puts them.
 */
export type LivePlacement = Pick<
  Block,
  "id" | "x" | "y" | "scale" | "length" | "spacing" | "margin" | "width" | "height"
> & { readonly drawing: Drawing };

/**
 * Where a drawing reads its pane: read only for a manifest drawing an
 * ancestor card, so a reaction drawing any other manifest never waits on it.
 */
export interface PaneSource {
  /** The size drawings are fitted to; `undefined` for layout's default view. */
  readonly view: View | undefined;
  /**
   * The reading in force of flow control for `block`'s drawing, which fades
   * what it does not read (`docs/drawing.md` in TimeToShare, section 1);
   * none (`null`, or no such member) fades what some actor believes `false`.
   */
  readingOf?(block: Block): FlowReading | null;
}

/**
 * The placement of `block` as a gesture shows it: the previewed `values`
 * over the stored ones, `drawing` the drawing its node shows, and `x`, `y`
 * the place origin of the node where the canvas has it, `position`, the
 * drawing placing its origin at `drawing.origin` in the block (`nodePosition`
 * inverted).
 */
export function livePlacement(
  block: Block,
  position: { readonly x: number; readonly y: number },
  values: Partial<Block>,
  drawing: Drawing,
): LivePlacement {
  const shown = { ...block, ...values };
  const { origin } = drawing;
  return {
    id: block.id,
    x: position.x + origin.x * shown.scale,
    y: position.y + origin.y * shown.scale,
    scale: shown.scale,
    length: shown.length,
    spacing: shown.spacing,
    margin: shown.margin,
    width: shown.width,
    height: shown.height,
    drawing,
  };
}
