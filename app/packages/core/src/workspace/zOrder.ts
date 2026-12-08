/** Stacking order: the `set` of fractional indices raising or lowering blocks among their siblings. */

import type { Change, SetCommand } from "../commands/types.ts";
import type { Block, BlockId } from "./blocks.ts";
import { indicesBetween } from "./order.ts";
import { sameSequence } from "./quantize.ts";
import type { View } from "./view.ts";
import { blocksInOrder } from "./view.ts";

/** A change of stacking order: to the front or back, or one step forward or backward. */
export type ZOrderAction = "front" | "back" | "forward" | "backward";

/** The ids of one sibling list after `action` on its members in `chosen`. */
function reordered(
  order: readonly BlockId[],
  chosen: ReadonlySet<BlockId>,
  action: ZOrderAction,
): BlockId[] {
  const picked = order.filter((id) => chosen.has(id));
  const rest = order.filter((id) => !chosen.has(id));
  switch (action) {
    case "front":
      return [...rest, ...picked];
    case "back":
      return [...picked, ...rest];
    case "forward":
      // From the top down, each chosen block passes the unchosen one above it.
      return passed([...order].reverse(), chosen).reverse();
    case "backward":
      return passed(order, chosen);
  }
}

/** `order` with every chosen id swapped with the unchosen one before it, from the start on. */
function passed(order: readonly BlockId[], chosen: ReadonlySet<BlockId>): BlockId[] {
  const next = [...order];
  for (let index = 1; index < next.length; index += 1) {
    const here = next[index];
    const before = next[index - 1];
    if (here === undefined || before === undefined) continue;
    if (chosen.has(here) && !chosen.has(before)) {
      next[index] = before;
      next[index - 1] = here;
    }
  }
  return next;
}

/**
 * One `set` of `index` raising or lowering the blocks `ids` among their
 * siblings: to the front or back, or one step past their unchosen
 * neighbour. Only the chosen blocks get new fractional indices, each run of
 * them between its unchosen neighbours and below every index a chosen block
 * holds there. `null` when the order is unchanged.
 */
export function zOrderCommand(
  view: View,
  ids: readonly BlockId[],
  action: ZOrderAction,
): SetCommand | null {
  const chosen = new Set(ids.filter((id) => view.blocks[id] !== undefined));
  const families = new Map<string, Block[]>();
  for (const block of blocksInOrder(view)) {
    const key = block.parent ?? "";
    families.set(key, [...(families.get(key) ?? []), block]);
  }
  const changes: Change[] = [];
  for (const family of families.values()) {
    const order = family.map((block) => block.id);
    const target = reordered(order, chosen, action);
    if (sameSequence(target, order)) continue;
    const indexOf = new Map(family.map((block) => [block.id, block.index]));
    const held = family.filter((block) => chosen.has(block.id)).map((block) => block.index);
    let run: BlockId[] = [];
    let lower: string | null = null;
    const place = (above: string | null) => {
      let upper = above;
      // A `set` applies its changes in turn, so no new index may equal an index a
      // chosen block still holds: the run fills the gap below the first of them.
      for (const index of held) {
        if ((lower === null || index > lower) && (upper === null || index < upper)) upper = index;
      }
      const indices = indicesBetween(lower, upper, run.length);
      for (const [offset, index] of indices.entries()) {
        const id = run[offset];
        if (id !== undefined) changes.push({ target: { block: id }, values: { index } });
      }
      run = [];
    };
    for (const id of target) {
      if (chosen.has(id)) {
        run.push(id);
        continue;
      }
      const index = indexOf.get(id) ?? null;
      if (run.length > 0) place(index);
      lower = index;
    }
    if (run.length > 0) place(null);
  }
  return changes.length === 0 ? null : { type: "set", changes };
}
