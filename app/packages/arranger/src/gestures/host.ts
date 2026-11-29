/**
 * What the strategies of a block node's gestures read from the node, and
 * the one way every gesture previews: the command it would store, applied.
 */

import type { BlockId, Command, IdMinter, PlaceKey, View } from "@timetoalign/tilie-core";
import { isCommandError, preview } from "@timetoalign/tilie-core";
import type { DrawnBox } from "@timetoalign/tilie-layout";
import type { Descriptor } from "@timetoalign/tilie-writers";
import type { Point } from "../gesture.ts";
import type { Rect } from "../marquee.ts";
import type { BlockNodeData } from "../node.ts";
import type { NodeActions } from "../nodeActions.ts";

/** A copy of a held card's drawing that follows the pointer while the card is reordered. */
export interface Ghost {
  /** The card's place key: its drawing is hidden where the preview drops it. */
  readonly card: PlaceKey;
  /** The descriptors of the card and everything drawn on it, as the press found them. */
  readonly descriptors: readonly Descriptor[];
  /**
   * Where the copy lies: the pointer's travel since the press, in the
   * drawing's units; once the gesture has ended, the travel at the drop.
   */
  readonly offset: Point;
  /**
   * While the copy settles after the gesture has ended, the travel it moves
   * to from `offset`, its card's place, and is then removed; `null` while
   * it follows the pointer.
   */
  readonly to: Point | null;
}

/** A block node's side of a gesture inside its drawing. */
export interface NodeHost {
  readonly actions: NodeActions;
  /** The node's data now: its block as shown, drawing, descriptors, selection and editor. */
  data(): BlockNodeData;
  /** Whether the next redraws slide the drawing's elements to their new places (a reorder). */
  slide(on: boolean): void;
  /** Show a held card's copy at the pointer; `null` removes it. */
  ghost(ghost: Ghost | null): void;
}

/**
 * Show block `block` as `command` would leave `view`, through core's
 * `preview` with a copy of the store's minter (`actions.minter()`): the
 * reducer without the schema check and the invariants, so a preview never
 * differs from what the release stores, the IDs of what it creates
 * included. No command (the
 * pointer back where it started) and a command the reducer refuses show the
 * block as `view` holds it; the release of a refused command shows the
 * refusal. The view shown is returned.
 */
export function previewCommand(
  actions: NodeActions,
  block: BlockId,
  view: View,
  command: Command | null,
): View {
  const shown = command === null ? view : previewed(view, command, actions.minter());
  actions.preview(block, { view: shown });
  return shown;
}

/**
 * A resize shown while the pointer moves, before its command is computed:
 * the block as an earlier preview drew it (`from`) and its resized box at
 * the pointer (`bounds`). The canvas shows the node of `from` unchanged,
 * so nothing is laid out or rendered again, and the box's handles at
 * `bounds`; the strategy moves, sizes or scales the node's element to them.
 * The exact drawing follows once the pointer rests.
 */
export interface Motion {
  /** The view whose drawing of the block is shown: the last exact preview's, or the view at the press. */
  readonly from: View;
  /** The box resized. */
  readonly box: DrawnBox;
  /** Where the pointer puts the resized box, on the canvas. */
  readonly bounds: Rect;
}

/** The motion each motion preview's view stands for (`previewMotion`). */
const motions = new WeakMap<View, Motion>();

/**
 * Show block `block` moving as `motion` says. The preview's view is a copy
 * of `motion.from` that stands for the motion (`motionOf`), so the canvas
 * draws nothing for it and replaces only the block's node.
 */
export function previewMotion(actions: NodeActions, block: BlockId, motion: Motion): void {
  const view: View = { ...motion.from };
  motions.set(view, motion);
  actions.preview(block, { view });
}

/** The motion a preview's view stands for (`previewMotion`); `undefined` for every other view. */
export function motionOf(view: View): Motion | undefined {
  return motions.get(view);
}

/**
 * `view` as `command` would leave it, through core's `preview`, what it
 * creates given the IDs `minter` mints; `view` itself where the reducer
 * refuses the command.
 */
export function previewed(view: View, command: Command, minter: IdMinter): View {
  const shown = preview(view, command, minter);
  return isCommandError(shown) ? view : shown;
}
