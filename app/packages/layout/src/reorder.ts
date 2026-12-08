/**
 * Reordering: where a dragged content drops among the contents of its
 * container, and the `set` storing the new order. One rule for every level
 * (`orderAt`): a group's member cards (its display order; members are never
 * placed, `docs/drawing.md` in TimeToShare, sections 8.1 and 8.6), the items
 * of an arranged block (its arrangement's order) and the blocks of an
 * arranged canvas (their `index`). A drop's preview is its `set` applied
 * (core's `preview`).
 */

import type {
  Block,
  BlockId,
  CanvasArrangement,
  CanvasDirection,
  Editing,
  ItemArrangement,
  Manifest,
  SetCommand,
  View,
} from "@timetoalign/tilie-core";
import {
  addressParts,
  columnsOf,
  displayOrder,
  idAddress,
  inBlock,
  indexBetween,
  placedElement,
  placeKeyText,
  samePlaceKey,
  sameSequence,
  WORKSPACE,
} from "@timetoalign/tilie-core";
import type { Column } from "@timetoalign/tilie-core/drawing";
import {
  arrangementInEffect,
  isArrangementConflict,
  itemOrder,
  rowOf,
  stackOf,
  structuresOf,
} from "@timetoalign/tilie-core/drawing";
import { compareReal } from "@timetoalign/tilie-core/numbers";
import type { Drawing } from "./elements.ts";
import type { CardBox } from "./hits.ts";
import { isDisplayed, isHeld, isItem, keyedBox } from "./hits.ts";

/** A content of a container where it is drawn: its ID and its rectangle. */
export interface OrderEntry {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The order `entries` (every content of a container, in their order, each
 * where it is drawn in that order) take when `dragged` is dropped at
 * `point`: `dragged` before the first other content that does not precede
 * the point, or last. Along `vertical` a content precedes the point when its
 * middle lies at or above it; along `horizontal` at or left of it; in a
 * `matrix`, read row by row, when its row (the contents sharing its top)
 * lies above the point's (the last row whose top lies at or above the
 * point, the first where none does), or it lies in the point's row with its
 * middle at or left of it. The contents do not move under the pointer while
 * it searches: `entries` are where they lie before the drop.
 */
export function orderAt(
  entries: readonly OrderEntry[],
  dragged: string,
  point: { readonly x: number; readonly y: number },
  direction: CanvasDirection,
): string[] {
  const others = entries.filter((entry) => entry.id !== dragged);
  const middleX = (entry: OrderEntry) => entry.x + entry.width / 2;
  const middleY = (entry: OrderEntry) => entry.y + entry.height / 2;
  let precedes: (entry: OrderEntry) => boolean;
  if (direction === "vertical") precedes = (entry) => middleY(entry) <= point.y;
  else if (direction === "horizontal") precedes = (entry) => middleX(entry) <= point.x;
  else {
    const tops = [...new Set(others.map((entry) => entry.y))].sort((a, b) => a - b);
    const rowOf = (y: number) => Math.max(0, tops.filter((top) => top <= y).length - 1);
    const row = rowOf(point.y);
    precedes = (entry) => {
      const own = rowOf(entry.y);
      return own < row || (own === row && middleX(entry) <= point.x);
    };
  }
  const at = others.findIndex((entry) => !precedes(entry));
  const order = others.map((entry) => entry.id);
  order.splice(at < 0 ? order.length : at, 0, dragged);
  return order;
}

/** `order` with `moved` taken out and put back `step` places further (`null` where that lies outside). */
export function steppedOrder(
  order: readonly string[],
  moved: string,
  step: number,
): string[] | null {
  const from = order.indexOf(moved);
  const to = from + step;
  if (from < 0 || step === 0 || to < 0 || to >= order.length) return null;
  const next = order.filter((id) => id !== moved);
  next.splice(to, 0, moved);
  return next;
}

/**
 * The displayed member cards of `group`'s frame in drawing order, the
 * group's display order: the cards the frame holds. Neither the frame's
 * rectangle nor where the cards lie decides, so a hidden frame and
 * overlapping items change nothing (section 8.5); a hidden card is left
 * out.
 */
function memberCards(drawing: Drawing, group: string): CardBox[] {
  if (keyedBox(drawing, { item: group })?.kind !== "frame") {
    throw new RangeError(`${group} is no group of the drawing`);
  }
  return drawing.boxes.filter(
    (box): box is CardBox =>
      isHeld(box) &&
      box.holder !== null &&
      samePlaceKey(box.holder, { item: group }) &&
      isDisplayed(box),
  );
}

/** The member a card of `manifest`'s drawing holds: the timeline its place key stands for. */
function memberOf(manifest: Manifest, card: CardBox): string {
  const member = placedElement(manifest, card.key);
  if (member === undefined) {
    throw new RangeError(`${placeKeyText(card.key)} is no card of the manifest`);
  }
  return member;
}

/**
 * The display order of `group` that dropping its member `dragged` at the
 * drawing's ordinate `y` gives: `dragged` before the first other member
 * whose card's middle lies below `y`, or last when none does. `drawing` is
 * the drawing of `manifest` in the stored order, so the cards do not move
 * under the pointer while it searches; each card stands for its timeline
 * (core's `placedElement`). The vertical call of `orderAt`.
 */
export function memberOrderAt(
  manifest: Manifest,
  drawing: Drawing,
  group: string,
  dragged: string,
  y: number,
): string[] {
  const cards = memberCards(drawing, group).map((card) => ({
    ...card,
    id: memberOf(manifest, card),
  }));
  return orderAt(cards, dragged, { x: 0, y }, "vertical");
}

/**
 * The `set` giving `group` of `block` the display order `order`, `null` when
 * it is the order already displayed (core's `displayOrder`). An order equal
 * to the group's `members` deletes the group's entry (`order: null`)
 * instead of repeating them.
 */
export function reorderCommand(
  block: Block,
  group: string,
  order: readonly string[],
): SetCommand | null {
  if (sameSequence(displayOrder(block.manifest, group), order)) return null;
  const members = block.manifest.groups.find((candidate) => candidate.id === group)?.members ?? [];
  const value = sameSequence(members, order) ? null : [...order];
  return {
    type: "set",
    changes: [{ target: inBlock(block.id, idAddress(group)), values: { order: value } }],
  };
}

/** A group or a timeline in a reason: its name, else its ID, in double quotes. */
function quoted(manifest: Manifest, id: string): string {
  const element =
    manifest.groups.find((group) => group.id === id) ??
    manifest.timelines.find((timeline) => timeline.id === id);
  return `"${element?.name ?? id}"`;
}

/**
 * Why the items of `manifest` cannot stand side by side in the order
 * `order` that moving the item `moved` gives (core's `itemOrder` of it).
 * Where core's rules refuse the row (`rowOf`: only a cycle refuses, since
 * groups whose stretches overlap share a column), its reason. Else where the
 * column of `moved` would leave its place among the columns hanging on the
 * shared roots it hangs on (the drawing specification's "Drawn once": along
 * every shared root the columns follow the row from left to right): for each
 * such root, in the order of the column's anchors, `"G" stays right of "A",
 * "B" and left of "C" on "R"`, naming in the order's order the columns whose
 * stretches lie wholly before its own (it stays right of them) and wholly
 * after (left), where the order puts them on the wrong side, each column by
 * its group anchored on the root; clauses joined by `; `. A column stands in
 * the order where its first item does. `null` where the column keeps every
 * such place: a column hanging on no shared root is never refused.
 */
export function rowRefusal(
  manifest: Manifest,
  order: readonly string[],
  moved: string,
): string | null {
  const row = rowOf(manifest, order);
  if (isArrangementConflict(row)) return row.reason;
  const place = new Map(itemOrder(manifest, order).map((id, index) => [id, index]));
  const placeOf = (column: Column) => place.get(column.items[0] ?? "") ?? 0;
  const own = row.columns.find((column) => column.items.includes(moved));
  if (own === undefined) return null;
  const at = placeOf(own);
  const groupOn = (column: Column, root: string) =>
    column.anchors.find((anchor) => anchor.root === root)?.group ?? "";
  const clauses = own.stretches.flatMap((stretch) => {
    const right: Column[] = [];
    const left: Column[] = [];
    for (const other of row.columns) {
      const span = other.stretches.find((each) => each.root === stretch.root);
      if (other === own || span === undefined) continue;
      const before = compareReal(span.end, stretch.start) <= 0;
      const after = compareReal(stretch.end, span.start) <= 0;
      const there = placeOf(other);
      if (before && !after && there > at) right.push(other);
      else if (after && !before && there < at) left.push(other);
    }
    const names = (columns: Column[]) =>
      columns
        .sort((a, b) => placeOf(a) - placeOf(b))
        .map((column) => quoted(manifest, groupOn(column, stretch.root)))
        .join(", ");
    const sides = [
      ...(right.length === 0 ? [] : [`right of ${names(right)}`]),
      ...(left.length === 0 ? [] : [`left of ${names(left)}`]),
    ];
    return sides.length === 0
      ? []
      : [
          `${quoted(manifest, groupOn(own, stretch.root))} stays ${sides.join(" and ")} on ${quoted(manifest, stretch.root)}`,
        ];
  });
  return clauses.length === 0 ? null : clauses.join("; ");
}

/** Whether `block` states no arrangement, so that its arrangement in effect is the default one. */
const isDefault = (block: Block): boolean =>
  block.arrangement === null || block.arrangement === undefined;

/**
 * Why `block`'s items cannot stand side by side as its arrangement in effect
 * (core's `arrangementInEffect`) has them: where that is `horizontal` and
 * core's rules refuse its row (`rowOf`: a cycle, the one refusal), the
 * conflict's reason (of the default, the first refused connected structure's,
 * core's `structuresOf`); `null` where they give one, and where the items are
 * not arranged side by side. The block is then drawn one item under another.
 */
export function sideBySideRefusal(block: Block): string | null {
  const arrangement = arrangementInEffect(block.manifest, block.arrangement);
  if (arrangement?.direction !== "horizontal") return null;
  if (isDefault(block)) return structuresOf(block.manifest).refused?.reason ?? null;
  const row = rowOf(block.manifest, arrangement.order);
  return isArrangementConflict(row) ? row.reason : null;
}

/**
 * The columns `block` draws its items in, in the arrangement in effect
 * (core's `arrangementInEffect`), from the left or the top, each column's
 * items from the top (the drawing specification's "Columns"): side by side
 * the columns of the row core's rules give (`rowOf`), one under another, and
 * side by side where those rules refuse the row, the columns of core's
 * `stackOf`; the default arrangement (none stated), the columns of each
 * connected structure in turn (core's `structuresOf`); with no arrangement
 * in effect each item alone, in the item order. The drawing's
 * `arrangement.columns` are these.
 */
export function shownColumns(block: Block): readonly (readonly string[])[] {
  const { manifest } = block;
  const arrangement = arrangementInEffect(manifest, block.arrangement);
  const order = arrangement?.order ?? [];
  if (arrangement === null) return itemOrder(manifest, order).map((id) => [id]);
  if (isDefault(block)) {
    return structuresOf(manifest).rows.flatMap((row) => row.columns.map((column) => column.items));
  }
  if (arrangement.direction === "horizontal") {
    const row = rowOf(manifest, order);
    if (!isArrangementConflict(row)) return row.columns.map((column) => column.items);
  }
  return stackOf(manifest, order).flatMap((row) => row.columns.map((column) => column.items));
}

/** The order of `block`'s items as it draws them: its columns' items, column by column (`shownColumns`). */
export function shownItemOrder(block: Block): readonly string[] {
  return shownColumns(block).flat();
}

/**
 * The items of `drawing` in `order`, each where the drawing draws its box:
 * the entries `orderAt` reads.
 */
export function itemEntries(drawing: Drawing, order: readonly string[]): OrderEntry[] {
  return order.flatMap((id) => {
    const box = keyedBox(drawing, { item: id });
    return box === undefined || !isItem(box)
      ? []
      : [{ id, x: box.x, y: box.y, width: box.width, height: box.height }];
  });
}

/** The column of `columns` holding `item`; throws where none does. */
function columnOf(columns: readonly (readonly string[])[], item: string): readonly string[] {
  const column = columns.find((candidate) => candidate.includes(item));
  if (column === undefined) throw new RangeError(`${item} is no item of the arrangement`);
  return column;
}

/** `columns` with `column` replaced by `items`, flattened: the item order they give. */
function withColumn(
  columns: readonly (readonly string[])[],
  column: readonly string[],
  items: readonly string[],
): string[] {
  return columns.flatMap((each) => (each === column ? items : each));
}

/**
 * The item order `columns` (`shownColumns`, where `drawing` draws them) take
 * when the item `dragged` is dropped at `point`. A column is fixed by the
 * stretches that overlap in it, so an item never leaves its column: in a
 * column of several items `dragged` takes the place in it `orderAt` gives
 * one under another; an item alone in its column moves its column to the
 * place among the columns `orderAt` gives along `direction`, each column
 * where its items' boxes lie together, named by its first item.
 */
export function arrangedOrderAt(
  columns: readonly (readonly string[])[],
  drawing: Drawing,
  dragged: string,
  point: { readonly x: number; readonly y: number },
  direction: CanvasDirection,
): string[] {
  const own = columnOf(columns, dragged);
  if (own.length > 1) {
    return withColumn(columns, own, orderAt(itemEntries(drawing, own), dragged, point, "vertical"));
  }
  const entries = columns.flatMap((column): OrderEntry[] => {
    const boxes = itemEntries(drawing, column);
    const [first] = column;
    if (boxes.length === 0 || first === undefined) return [];
    const x = Math.min(...boxes.map((box) => box.x));
    const y = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.x + box.width));
    const bottom = Math.max(...boxes.map((box) => box.y + box.height));
    return [{ id: first, x, y, width: right - x, height: bottom - y }];
  });
  const byFirst = new Map(columns.map((column) => [column[0], column]));
  return orderAt(entries, dragged, point, direction).flatMap((id) => byFirst.get(id) ?? []);
}

/**
 * The item order `columns` (`shownColumns`) take when an arrow moves the
 * item `moved` `step` places: `within` its column of several items, one
 * place up or down in it; else, alone in its column, its column `step`
 * places among the columns. `null` where that lies outside, where the item
 * shares its column and the step is not `within`, or where it stands alone
 * and the step is.
 */
export function steppedItems(
  columns: readonly (readonly string[])[],
  moved: string,
  step: number,
  within: boolean,
): string[] | null {
  const own = columnOf(columns, moved);
  if (within !== own.length > 1) return null;
  if (within) {
    const items = steppedOrder(own, moved, step);
    return items === null ? null : withColumn(columns, own, items);
  }
  const heads = columns.map((column) => column[0] ?? "");
  const next = steppedOrder(heads, moved, step);
  const byFirst = new Map(columns.map((column) => [column[0], column]));
  return next === null ? null : next.flatMap((id) => byFirst.get(id) ?? []);
}

/**
 * The `set` giving `block` the arrangement `arrangement` (`null` places its
 * items at their places again), `null` when it holds it already. Core stores
 * a horizontal arrangement as the row its rules give, and refuses one they
 * refuse (`arrangement_conflict`).
 */
export function itemArrangementCommand(
  block: Block,
  arrangement: ItemArrangement | null,
): SetCommand | null {
  const was = block.arrangement ?? null;
  if (
    was === arrangement ||
    (was !== null &&
      arrangement !== null &&
      was.direction === arrangement.direction &&
      sameSequence(was.order, arrangement.order))
  ) {
    return null;
  }
  return { type: "set", changes: [{ target: { block: block.id }, values: { arrangement } }] };
}

/** The `set` giving the workspace the arrangement `arrangement` of its blocks, `null` when it holds it. */
export function canvasArrangementCommand(
  view: View,
  arrangement: CanvasArrangement | null,
): SetCommand | null {
  const was = view.arrangement ?? null;
  if (
    was === arrangement ||
    (was !== null &&
      arrangement !== null &&
      was.direction === arrangement.direction &&
      was.columns === arrangement.columns)
  ) {
    return null;
  }
  return { type: "set", changes: [{ target: WORKSPACE, values: { arrangement } }] };
}

/**
 * The `set` putting the block `moved` where `order` (the blocks of `view`
 * the canvas arranges, the shown ones, in their order, `moved` at its new
 * place) has it: one new `index` (core's `indexBetween`) above its
 * neighbour before it there and below the next index of its siblings (the
 * blocks of its parent) above that one, so it lands between its shown
 * neighbours and on no hidden block's index; every other block keeps its
 * own, a hidden one included. `null` when `moved` keeps its place.
 */
export function blockIndexCommand(
  view: View,
  order: readonly BlockId[],
  moved: BlockId,
): SetCommand | null {
  const at = order.indexOf(moved);
  const block = view.blocks[moved];
  if (at < 0 || block === undefined) return null;
  const indexOf = (id: BlockId | undefined) =>
    id === undefined ? null : (view.blocks[id]?.index ?? null);
  const before = indexOf(order[at - 1]);
  const after = indexOf(order[at + 1]);
  const own = block.index;
  if ((before === null || before < own) && (after === null || own < after)) return null;
  let upper: string | null = null;
  for (const sibling of Object.values(view.blocks)) {
    if (sibling.id === moved || sibling.parent !== block.parent) continue;
    const { index } = sibling;
    if ((before === null || before < index) && (upper === null || index < upper)) upper = index;
  }
  return {
    type: "set",
    changes: [{ target: { block: moved }, values: { index: indexBetween(before, upper) } }],
  };
}

/**
 * The arrangement the contents of a level stand in: blocks on the arranger
 * (`vertical`, `horizontal` or a `matrix` of `columns` columns), the items
 * of a block in its bundle editor (`vertical` or `horizontal`, `columns` 1).
 */
export interface Arranged {
  readonly direction: CanvasDirection;
  /** The number of columns of a matrix; 1 otherwise. */
  readonly columns: number;
}

/** The number of blocks of `view` the canvas draws: every block but the hidden ones. */
export function shownBlockCount(view: View): number {
  return Object.values(view.blocks).filter((block) => block.hidden !== true).length;
}

/**
 * How the contents of the level under `editing` are arranged, as drawn: on
 * the arranger the workspace's arrangement of its blocks (a matrix's columns
 * `columnsOf` the number of shown blocks, `shownBlockCount`: a hidden one
 * takes no place); in the bundle editor of a block its
 * items' arrangement in effect (core's `arrangementInEffect`: side by side
 * where none is stated and a root is shared), `vertical` where `horizontal` is stated but the rules
 * refuse it (the block is then drawn one item under another,
 * `sideBySideRefusal`); `null` where the contents lie at their places, and in a group
 * or timeline editor, whose cards keep their own order.
 */
export function arrangedOf(view: View, editing: Editing | null): Arranged | null {
  if (editing === null) {
    const { arrangement } = view;
    if (arrangement === undefined) return null;
    const count = shownBlockCount(view);
    const columns = arrangement.direction === "matrix" ? columnsOf(arrangement, count) : 1;
    return { direction: arrangement.direction, columns };
  }
  if (editing.kind !== "bundle") return null;
  const block = view.blocks[addressParts(editing.target).block];
  if (block === undefined) return null;
  const arrangement = arrangementInEffect(block.manifest, block.arrangement);
  if (arrangement === null) return null;
  const refused = sideBySideRefusal(block) !== null;
  return { direction: refused ? "vertical" : arrangement.direction, columns: 1 };
}
