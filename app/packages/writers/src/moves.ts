/** Moving and adding blocks as commands: a block's node position on the canvas stored as its place origin. */

import type {
  AddCommand,
  Block,
  BlockId,
  Change,
  Manifest,
  SetCommand,
  View,
} from "@timetoalign/tilie-core";
import {
  GRID_FREE,
  isCommandError,
  positionStep,
  preview,
  quantize,
  WORKSPACE,
} from "@timetoalign/tilie-core";
import type { Drawing, PaneSource } from "@timetoalign/tilie-layout";
import type { FontMetrics } from "@timetoalign/timetoshare";
import { drawingOf, nodePosition } from "./drawing.ts";

/** A block's node position after a gesture, before quantization. */
export interface Move {
  readonly id: BlockId;
  readonly x: number;
  readonly y: number;
}

const NO_ORIGIN = { x: 0, y: 0 } as const;

function setOf(changes: readonly Change[]): SetCommand | null {
  return changes.length === 0 ? null : { type: "set", changes };
}

/**
 * One `set` of `{x, y}` per block: each node position quantized to `step`,
 * then turned into the position of the block's place origin (`nodePosition`
 * inverted) quantized to `GRID_FREE`, leaving out a block whose position is
 * its stored one.
 */
function placing(
  view: View,
  moves: readonly Move[],
  step: number,
  metrics: FontMetrics,
  pane: PaneSource | undefined,
): SetCommand | null {
  const changes: Change[] = [];
  for (const move of moves) {
    const block = view.blocks[move.id];
    const origin =
      block === undefined
        ? NO_ORIGIN
        : drawingOf(block, view.graphical, metrics, undefined, pane).origin;
    const scale = block?.scale ?? 1;
    const x = quantize(quantize(move.x, step) + origin.x * scale, GRID_FREE);
    const y = quantize(quantize(move.y, step) + origin.y * scale, GRID_FREE);
    if (block !== undefined && block.x === x && block.y === y) continue;
    changes.push({ target: { block: move.id }, values: { x, y } });
  }
  return setOf(changes);
}

/**
 * One `set` placing every moved block where its node is dropped, `moves`
 * holding node positions (the block's top-left corner, `nodePosition`): each
 * quantized to `GRID_FREE` and stored as the position of the block's place
 * origin, in the order of `moves`; a block whose stored position does not
 * change is left out, and `null` is returned when nothing is left. Snapping
 * is `snap`'s job: the caller passes the dragged node's snapped position,
 * and the other nodes of the drag moved by the same delta.
 */
export function moveCommand(
  view: View,
  moves: readonly Move[],
  metrics: FontMetrics,
  pane?: PaneSource,
): SetCommand | null {
  return placing(view, moves, GRID_FREE, metrics, pane);
}

/**
 * One `set` moving the blocks `ids` by `dx`, `dy` grid steps: each node's
 * position moved and quantized to the grid when it snaps, otherwise to
 * `GRID_FREE`, then stored as the position of its place origin. `null` when
 * nothing moves.
 */
export function nudgeCommand(
  view: View,
  ids: readonly BlockId[],
  dx: number,
  dy: number,
  metrics: FontMetrics,
  pane?: PaneSource,
): SetCommand | null {
  if (dx === 0 && dy === 0) return null;
  const { grid } = view.settings;
  const moves: Move[] = [];
  for (const id of ids) {
    const block = view.blocks[id];
    if (block === undefined) continue;
    const node = nodePosition(block, drawingOf(block, view.graphical, metrics, undefined, pane));
    moves.push({ id, x: node.x + dx * grid.size, y: node.y + dy * grid.size });
  }
  return placing(view, moves, positionStep(grid), metrics, pane);
}

/** The visible part of the canvas: Svelte Flow's transform and the pane's size in screen pixels. */
export interface Visible {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly width: number;
  readonly height: number;
}

/** A node's rectangle on the canvas. */
interface NodeRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The node rectangle of `block` drawn as `drawing`: its drawing's size times its scale, from its node position. */
function nodeRect(block: Pick<Block, "x" | "y" | "scale">, drawing: Drawing): NodeRect {
  const { x, y } = nodePosition(block, drawing);
  return {
    left: x,
    top: y,
    right: x + drawing.width * block.scale,
    bottom: y + drawing.height * block.scale,
  };
}

/** Whether the interiors of two rectangles intersect; edges that only touch do not. */
function overlaps(a: NodeRect, b: NodeRect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** `rect` grown by `margin` on every side. */
function grown(rect: NodeRect, margin: number): NodeRect {
  return {
    left: rect.left - margin,
    top: rect.top - margin,
    right: rect.right + margin,
    bottom: rect.bottom + margin,
  };
}

/**
 * One `add` of a new block `id` holding `manifest`, its top-left at the
 * centre of what `visible` shows, quantized as a move under the view's grid
 * is, then moved right past every block it would overlap: while its node
 * rectangle (its drawing at the workspace's block defaults) meets a root
 * block's grown by the grid size on every side, its node moves to the right
 * edge of the rightmost such block plus the grid size, its `x` rounded up
 * to the position step. Its `y` never changes; its other placement members
 * are the workspace's block defaults. With `hidden`, the block is added
 * hidden (`hidden: true`), placed where it would be placed shown.
 */
export function addCommand(
  view: View,
  id: BlockId,
  manifest: Manifest,
  visible: Visible,
  metrics: FontMetrics,
  pane?: PaneSource,
  hidden = false,
): AddCommand {
  const { grid } = view.settings;
  const step = positionStep(grid);
  let x = quantize((visible.width / 2 - visible.x) / visible.zoom, step);
  const y = quantize((visible.height / 2 - visible.y) / visible.zoom, step);
  const command = (): AddCommand => ({
    type: "add",
    into: WORKSPACE,
    block: { id, manifest, x, y, ...(hidden ? { hidden: true } : {}) },
  });
  const added = preview(view, command());
  const block = isCommandError(added) ? undefined : added.blocks[id];
  // A manifest core refuses is refused by the dispatch too; where it would lie does not matter.
  if (block === undefined) return command();
  const drawing = drawingOf(block, view.graphical, metrics, undefined, pane);
  const { top, bottom } = nodeRect({ x, y, scale: block.scale }, drawing);
  // Its `y` never changes, so only the blocks beside its rows can be met, left to right.
  const others = Object.values(view.blocks)
    .filter((other) => other.parent === null)
    .map((other) =>
      grown(nodeRect(other, drawingOf(other, view.graphical, metrics, undefined, pane)), grid.size),
    )
    .filter((other) => other.top < bottom && top < other.bottom)
    .sort((left, right) => left.left - right.left);
  // The block only moves right: a block passed (its right edge at most the new left edge) is
  // never met again, and one starting at or right of the right edge is not met yet; so each
  // block is looked at once, in the order of its left edge.
  let next = 0;
  for (;;) {
    const rect = nodeRect({ x, y, scale: block.scale }, drawing);
    let right: number | null = null;
    for (; next < others.length; next += 1) {
      const other = others[next];
      if (other === undefined || other.left >= rect.right) break;
      if (overlaps(rect, other)) right = Math.max(right ?? other.right, other.right);
    }
    if (right === null) return command();
    // The grown right edge is the block's right edge plus the grid size.
    x = Math.ceil((right + drawing.origin.x * block.scale) / step) * step + 0;
  }
}
