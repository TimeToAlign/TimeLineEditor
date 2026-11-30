/**
 * The arrangement of a bundle's items (`docs/drawing.md` in TimeToShare,
 * sections 8.6 and 8.8, Drawn once): its groups, ungrouped roots and placed
 * virtual timelines in **columns**, one under another in each, and every
 * **shared root**, one that two or more groups hang on, drawn once on a line,
 * several roots side by side on one line where they do not overlap along the
 * row (the lines are the layout's, which knows the widths).
 *
 * A group **hangs on** a root when one of its members lies inside that root
 * (a child, a grandchild, …; a member that is the root itself does not). Its
 * first such member in the group's display order is its **anchor** on that
 * root, and the stretch the anchor covers on the root's axis, from its start
 * (the offsets down to it summed) to its end as drawn (section 3.4: its
 * length, else the end the drawing gives a timeline of unknown length), is
 * its **stretch** there. An ungrouped root is an item that hangs on nothing.
 * A root that one group hangs on is no shared root: its ancestor card stays
 * behind that group's frame, and no rule binds it.
 *
 * Side by side (`horizontal`), groups whose stretches overlap on a shared root
 * stand in one column, and so do columns whose stretches overlap on one; one
 * under another (`vertical`), every group linked through a shared root does.
 * A column's anchor on a root is that of its first group hanging on it. The
 * rules: along every shared root the columns hanging on it follow the row
 * from left to right without overlapping (touching is allowed), and in every
 * column its anchors lie in the same top-to-bottom order as the lines of
 * their roots. The row and the roots are ordered when neither relation has a
 * cycle; otherwise side by side is refused, naming the groups and roots in
 * conflict. One under another is never refused.
 *
 * The manifest's graphics may hold **stacks** (`graphical.stacks`): lists
 * of item IDs, top to bottom. A stack's items are drawn consecutively at the
 * place of its earliest item in the item order, and stand in one column, in
 * the stack's order; a stacked item that hangs on nothing takes its stack's
 * column and no anchor.
 *
 * Two items are **connected** when they hang on a common root or lie in one
 * stack; a **connected structure** is a maximal set of items so connected. A
 * block arranged `null` in which a root is shared arranges each connected
 * structure on its own (`arrangementInEffect`, `structuresOf`): side by side
 * along its shared roots where it has one, one under another otherwise, and
 * the structures one under another in the drawing order of their first items.
 */

import type { MatchClaimColumns } from "../matches/columns.ts";
import type { Real } from "../number/real.ts";
import { compareReal } from "../number/real.ts";
import type { ItemArrangement } from "../workspace/blocks.ts";
import { cardStamps } from "./elements.ts";
import { bundleItems, compareByName, memberDrawings } from "./files.ts";
import { displayOrder } from "./order.ts";
import type { Group, Manifest, TimelineManifest } from "./types.ts";

/** A group's anchor on a root: the member, and its stretch on the root's own axis. */
export interface Anchor {
  /** The ID of the group hanging on the root. */
  readonly group: string;
  /** The ID of the root. */
  readonly root: string;
  /** The ID of the group's first member in display order lying inside the root. */
  readonly member: string;
  /** Where the member starts on the root's axis: the offsets from the root down to it, summed. */
  readonly start: Real;
  /** Where the member ends as drawn on the root's axis (section 3.4). */
  readonly end: Real;
}

/** A column's stretch on one shared root: from the earliest start to the latest end of its groups' there. */
export interface ColumnStretch {
  readonly root: string;
  readonly start: Real;
  readonly end: Real;
}

/** The items of one column, one under another (section 8.8, Columns). */
export interface Column {
  /** The IDs of its items from the top, in the item order. */
  readonly items: readonly string[];
  /**
   * Its anchors, one on each shared root it hangs on, the anchor there of its first group hanging
   * on it: taken group by group from its top, each group's in display order.
   */
  readonly anchors: readonly Anchor[];
  /** Its stretch on each shared root it hangs on, in the order of `anchors`. */
  readonly stretches: readonly ColumnStretch[];
}

/** A bundle's items arranged in columns. */
export interface Row {
  /** The IDs of every item, column by column from the left, each column's from the top. */
  readonly row: readonly string[];
  /** The columns, from the left. */
  readonly columns: readonly Column[];
  /**
   * The IDs of the shared roots, each drawn once, in the order they take their lines: sorted by
   * `above`, starting from the place in the row of the first column hanging on each, roots of one
   * first column in name order.
   */
  readonly roots: readonly string[];
  /**
   * The pairs of shared roots that some column's anchors order, `[upper, lower]`: the upper root's
   * line lies above the lower's. Each pair once, in the order the columns give them.
   */
  readonly above: readonly (readonly [string, string])[];
  /**
   * Every anchor of every group on a shared root, column by column from the left, each column's
   * group by group from its top, each group's in its display order.
   */
  readonly anchors: readonly Anchor[];
}

/** Why a bundle's items cannot stand side by side. */
export interface ArrangementConflict {
  /** The IDs of the groups in conflict. */
  readonly groups: readonly string[];
  /** The IDs of the roots they are in conflict on. */
  readonly roots: readonly string[];
  /** The conflict in words, every group and root by its name, else its ID. */
  readonly reason: string;
}

/** Whether a result of `rowOf` is a refusal. */
export function isArrangementConflict(
  value: Row | ArrangementConflict,
): value is ArrangementConflict {
  return "reason" in value;
}

/** `value`, which the caller knows is there; throws where it is not. */
function present<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} is missing`);
  return value;
}

/** A group or timeline in a reason: its name, else its ID, in double quotes. */
const quoted = (element: Group | TimelineManifest): string => `"${element.name ?? element.id}"`;

/** The IDs of `items` that `order` names, each at its first mention, then the others in their order. */
function listedFirst(items: readonly string[], order: readonly string[]): readonly string[] {
  const known = new Set(items);
  const listed = new Set(order.filter((id) => known.has(id)));
  return [...listed, ...items.filter((id) => !listed.has(id))];
}

const foundStacks = new WeakMap<Manifest, readonly (readonly string[])[]>();

/**
 * The stacks of a bundle (`graphical.stacks`), each a list of item IDs top to
 * bottom, absent = none. An ID naming no item, or an item an earlier stack
 * already holds, is passed over, and so is a stack left with fewer than two
 * items. Memoised by manifest.
 */
export function stacksOf(manifest: Manifest): readonly (readonly string[])[] {
  const known = foundStacks.get(manifest);
  if (known !== undefined) return known;
  const items = new Set(bundleItems(manifest));
  const taken = new Set<string>();
  const stacks: string[][] = [];
  for (const stated of manifest.graphical?.stacks ?? []) {
    const stack = [...new Set(stated)].filter((id) => items.has(id) && !taken.has(id));
    if (stack.length < 2) continue;
    for (const id of stack) taken.add(id);
    stacks.push(stack);
  }
  foundStacks.set(manifest, stacks);
  return stacks;
}

/**
 * `value` read as the stacks of `manifest` (`graphical.stacks`), else why it
 * is none: a list of lists of strings, each list at least two IDs of the
 * bundle's items, every item in at most one.
 */
export function readStacks(
  manifest: Manifest,
  value: unknown,
): readonly (readonly string[])[] | { readonly reason: string } {
  const refused = (reason: string) => ({ reason });
  if (!Array.isArray(value)) return refused("stacks are a list of lists of item IDs");
  const items = new Set(bundleItems(manifest));
  const taken = new Set<string>();
  const stacks: string[][] = [];
  const stated: readonly unknown[] = value;
  for (const stack of stated) {
    if (!Array.isArray(stack)) return refused("a stack is a list of item IDs");
    const ids: readonly unknown[] = stack;
    if (ids.length < 2) return refused("a stack holds at least two items");
    const read: string[] = [];
    for (const id of ids) {
      if (typeof id !== "string") return refused("a stack is a list of item IDs");
      if (!items.has(id)) return refused(`'${id}' is no item of the bundle`);
      if (taken.has(id)) return refused(`'${id}' lies in two stacks`);
      taken.add(id);
      read.push(id);
    }
    stacks.push(read);
  }
  return stacks;
}

/** Whether the manifest's graphics state stacks at all (`graphical.stacks` present, `[]` included). */
export function statesStacks(manifest: Manifest): boolean {
  return manifest.graphical?.stacks !== undefined;
}

/**
 * `items` with every stack of `stacks` gathered at the place of its earliest
 * item: its items there, consecutively, in the stack's order; every other
 * item at its place.
 */
function gathered(
  items: readonly string[],
  stacks: readonly (readonly string[])[],
): readonly string[] {
  const present = new Set(items);
  const stackOfItem = new Map(stacks.flatMap((stack) => stack.map((id) => [id, stack] as const)));
  const done = new Set<string>();
  const out: string[] = [];
  for (const id of items) {
    if (done.has(id)) continue;
    const stack = stackOfItem.get(id);
    for (const each of stack === undefined ? [id] : stack.filter((one) => present.has(one))) {
      done.add(each);
      out.push(each);
    }
  }
  return out;
}

const foundItems = new WeakMap<Manifest, readonly string[]>();

/**
 * The IDs of a bundle's items in drawing order (sections 8.1 and 8.10): the
 * items its stated item order lists (`statedItemOrder`), in that order, then
 * every other item: its groups, its ungrouped roots, then its virtual
 * timelines in no group, each in name order (`compareByName`), a virtual
 * timeline the item of its block-held card, which the block draws where its
 * `places` holds the ID (core's `containersOf` lists those cards alike); then
 * each stack (`stacksOf`) gathered at the place of its earliest item. A
 * listed ID that is no item is passed over; a drawing passes over the items
 * it does not draw. Memoised by manifest.
 */
function itemsOf(manifest: Manifest): readonly string[] {
  const known = foundItems.get(manifest);
  if (known !== undefined) return known;
  const items = gathered(bundleItems(manifest), stacksOf(manifest));
  foundItems.set(manifest, items);
  return items;
}

/**
 * The order of a bundle's items an arrangement's stored `order` gives: the
 * items it names, each at its first mention, then every item it leaves out
 * in drawing order (`itemsOf`, which follows the manifest's item order); each
 * stack then gathered at the place of its earliest item, so that its items
 * stay consecutive. An ID naming no item is passed over. Of `[]`, the drawing
 * order itself.
 */
export function itemOrder(manifest: Manifest, order: readonly string[]): readonly string[] {
  return order.length === 0
    ? itemsOf(manifest)
    : gathered(listedFirst(itemsOf(manifest), order), stacksOf(manifest));
}

const foundAnchors = new WeakMap<Manifest, readonly Anchor[]>();

/**
 * Every anchor of a bundle, memoised by manifest: per group in drawing order
 * (name order), per root in the order of the group's display order. A group
 * has at most one anchor on each root.
 */
export function anchorsOf(manifest: Manifest): readonly Anchor[] {
  const known = foundAnchors.get(manifest);
  if (known !== undefined) return known;
  // Each anchor is the first member of its group inside its root, which is
  // what aligns an ancestor card to its frame; the root's drawing gives the
  // member's start and drawn end on the root's axis.
  const anchors = memberDrawings(manifest).ancestorCards.map(({ group, member, root }): Anchor => {
    const line = cardStamps(manifest, root).timelines.find(
      (item) => !item.ancestor && item.timeline.id === member.timeline.id,
    );
    if (line === undefined || line.end === null) {
      throw new Error(`'${member.timeline.id}' has no end in the card of its root`);
    }
    return {
      group: group.id,
      root: root.timeline.id,
      member: member.timeline.id,
      start: line.start,
      end: line.end,
    };
  });
  foundAnchors.set(manifest, anchors);
  return anchors;
}

/** A directed edge of an order: `from` before `to`, because of `by`. */
interface Edge {
  readonly from: string;
  readonly to: string;
  readonly by: string;
}

/**
 * `nodes` ordered so that every edge's `from` precedes its `to`, of the
 * nodes free to go next always the first in `nodes`' order; else a cycle,
 * as its edges, starting at the first node of the cycle in `nodes`' order.
 * Nodes that only follow a cycle take no part in it.
 * Of several edges between two nodes, the first in `edges` names the reason.
 */
function sorted(
  nodes: readonly string[],
  edges: readonly Edge[],
): { readonly order: readonly string[] } | { readonly cycle: readonly Edge[] } {
  const rank = new Map(nodes.map((node, index) => [node, index]));
  const out = new Map<string, Edge[]>(nodes.map((node) => [node, []]));
  const into = new Map<string, Edge[]>(nodes.map((node) => [node, []]));
  const before = new Map<string, number>(nodes.map((node) => [node, 0]));
  for (const edge of edges) {
    const list = out.get(edge.from);
    if (list === undefined || list.some((item) => item.to === edge.to)) continue;
    list.push(edge);
    into.get(edge.to)?.push(edge);
    before.set(edge.to, (before.get(edge.to) ?? 0) + 1);
  }
  const order: string[] = [];
  const placed = new Set<string>();
  while (order.length < nodes.length) {
    const next = nodes.find((node) => !placed.has(node) && before.get(node) === 0);
    if (next === undefined) break;
    order.push(next);
    placed.add(next);
    for (const edge of out.get(next) ?? []) before.set(edge.to, (before.get(edge.to) ?? 0) - 1);
  }
  if (order.length === nodes.length) return { order };
  // Every node left has an edge from another node left, but a node only
  // following a cycle may have none to one: strip those, last first, so that
  // every node still left has an edge to another, then walk them until one
  // repeats.
  const left = new Set(nodes.filter((node) => !placed.has(node)));
  const after = new Map(
    [...left].map((node) => [
      node,
      (out.get(node) ?? []).filter((edge) => left.has(edge.to)).length,
    ]),
  );
  const ends = [...left].filter((node) => after.get(node) === 0);
  for (let end = ends.pop(); end !== undefined; end = ends.pop()) {
    left.delete(end);
    for (const edge of into.get(end) ?? []) {
      if (!left.has(edge.from)) continue;
      const count = (after.get(edge.from) ?? 0) - 1;
      after.set(edge.from, count);
      if (count === 0) ends.push(edge.from);
    }
  }
  const onward = (edge: Edge) => left.has(edge.to);
  const byRank = (a: Edge, b: Edge) => (rank.get(a.to) ?? 0) - (rank.get(b.to) ?? 0);
  const start = present(
    nodes.find((node) => left.has(node)),
    "a node on a cycle",
  );
  const walked: Edge[] = [];
  const seen = new Map<string, number>();
  let at = start;
  while (!seen.has(at)) {
    seen.set(at, walked.length);
    const edge = present(
      (out.get(at) ?? []).filter(onward).sort(byRank)[0],
      `an edge from '${at}'`,
    );
    walked.push(edge);
    at = edge.to;
  }
  const cycle = walked.slice(seen.get(at));
  // Start the cycle at its first node in `nodes`' order.
  const first = cycle.reduce(
    (best, edge, index) =>
      (rank.get(edge.from) ?? 0) < (rank.get(cycle[best]?.from ?? "") ?? 0) ? index : best,
    0,
  );
  return { cycle: [...cycle.slice(first), ...cycle.slice(0, first)] };
}

/** Side by side in the item order, every root shared or not drawn once: `null` stated where a root is shared or a stack stated. */
const BY_DEFAULT: ItemArrangement = { direction: "horizontal", order: [] };

/** Whether two or more groups of `manifest` hang on one of its roots: whether it has a shared root. */
export function hasSharedRoot(manifest: Manifest): boolean {
  return sharedAnchors(manifest).length > 0;
}

/**
 * The arrangement in effect in a block of `manifest` that states
 * `arrangement` (sections 1 and 8.6): the one stated, `vertical` included;
 * where none is (`null` or absent), the default (`{direction: "horizontal",
 * order: []}`, each connected structure arranged on its own, `structuresOf`)
 * when a root is shared (`hasSharedRoot`) or the manifest has a stack
 * (`stacksOf`), else none, every item at its place. Every reader of a
 * block's arrangement, the drawing, the commands and the canvas, decides by
 * this function alone; a reader that lays the default out reads
 * `structuresOf`.
 */
export function arrangementInEffect(
  manifest: Manifest,
  arrangement: ItemArrangement | null | undefined,
): ItemArrangement | null {
  if (arrangement !== null && arrangement !== undefined) return arrangement;
  return hasSharedRoot(manifest) || stacksOf(manifest).length > 0 ? BY_DEFAULT : null;
}

/** A block's default arrangement: one row per connected structure, or per column of a refused one. */
export interface Structures {
  /**
   * The rows, one under another: each connected structure in the drawing order of its first item,
   * side by side as one row where it has a shared root, else one row of one column; a structure
   * whose row is refused, one row for each of its columns one under another (`stackOf`'s).
   */
  readonly rows: readonly Row[];
  /** The first refusal of a structure's row, if any. */
  readonly refused?: ArrangementConflict;
}

const foundStructures = new WeakMap<Manifest, Structures>();

/**
 * The connected structures of a bundle's items in drawing order (`itemOrder`
 * of `[]`), each the items in drawing order: two items are connected when they
 * hang on a common shared root or lie in one stack.
 */
export function connectedStructures(manifest: Manifest): readonly (readonly string[])[] {
  const items = itemOrder(manifest, []);
  const head = new Map(items.map((id) => [id, id]));
  const find = (id: string): string => {
    const up = present(head.get(id), `item '${id}'`);
    return up === id ? id : find(up);
  };
  const join = (left: string, right: string) => {
    if (!head.has(left) || !head.has(right)) return;
    head.set(find(right), find(left));
  };
  const anchors = sharedAnchors(manifest);
  for (const root of new Set(anchors.map((anchor) => anchor.root))) {
    const on = anchors.filter((anchor) => anchor.root === root);
    for (const anchor of on.slice(1)) join(nth(on, 0).group, anchor.group);
  }
  for (const stack of stacksOf(manifest)) {
    for (const id of stack.slice(1)) join(nth(stack, 0), id);
  }
  const structures = new Map<string, string[]>();
  for (const id of items) {
    const key = find(id);
    const known = structures.get(key) ?? [];
    known.push(id);
    structures.set(key, known);
  }
  return [...structures.values()];
}

/**
 * The default arrangement of a bundle (a block arranged `null` in which a root
 * is shared or a stack stated, `arrangementInEffect`): each connected
 * structure (`connectedStructures`) on its own, side by side along its shared
 * roots where it has one, one under another otherwise, the structures one
 * under another in the drawing order of their first items. A structure whose
 * row the rules refuse stands column under column, and the first refusal is
 * stated. Memoised by manifest.
 */
export function structuresOf(manifest: Manifest): Structures {
  const known = foundStructures.get(manifest);
  if (known !== undefined) return known;
  const rows: Row[] = [];
  let refused: ArrangementConflict | undefined;
  for (const items of connectedStructures(manifest)) {
    const found = arranged(manifest, columnsIn(manifest, items, "horizontal"));
    if (!isArrangementConflict(found)) {
      rows.push(found);
      continue;
    }
    refused ??= found;
    rows.push(...columnsIn(manifest, items, "vertical").map((column) => alone(manifest, column)));
  }
  const structures = refused === undefined ? { rows } : { rows, refused };
  foundStructures.set(manifest, structures);
  return structures;
}

/** The row of the one column `column`, which the rules never refuse. */
function alone(manifest: Manifest, column: Column): Row {
  const found = arranged(manifest, [column]);
  if (isArrangementConflict(found)) throw new Error(`a column was refused: ${found.reason}`);
  return found;
}

/**
 * `compute` memoised by manifest and stored order, the order compared by value: what `rowOf` and
 * `stackOf` give, read by the drawing, the commands and the canvas at every pointer move.
 */
function byManifestAndOrder<T extends object>(
  compute: (manifest: Manifest, order: readonly string[]) => T,
): (manifest: Manifest, order: readonly string[]) => T {
  const found = new WeakMap<Manifest, Map<string, T>>();
  return (manifest, order) => {
    let byOrder = found.get(manifest);
    if (byOrder === undefined) {
      byOrder = new Map();
      found.set(manifest, byOrder);
    }
    const key = JSON.stringify(order);
    const known = byOrder.get(key);
    if (known !== undefined) return known;
    const computed = compute(manifest, order);
    byOrder.set(key, computed);
    return computed;
  };
}

const rows = byManifestAndOrder((manifest, order) =>
  arranged(manifest, columnsIn(manifest, itemOrder(manifest, order), "horizontal")),
);

/**
 * A bundle's items side by side, starting from the stored order `order`
 * (`itemOrder`): the columns, groups whose stretches overlap on a shared root
 * in one, and so, again and again, columns whose stretches overlap on one;
 * the row, which keeps the item order of the columns wherever the stretches
 * leave it free; the shared roots drawn once in the order they take their
 * lines, the pairs of them the columns order, and the anchors on them; or the
 * conflict that makes it impossible, the first found of: the stretches
 * ordering the columns in a cycle, the columns ordering the roots in a cycle.
 * Stretches that overlap never refuse. Memoised by manifest and order.
 */
export function rowOf(manifest: Manifest, order: readonly string[]): Row | ArrangementConflict {
  return rows(manifest, order);
}

const columnRows = byManifestAndOrder((manifest, order): readonly Row[] =>
  columnsIn(manifest, itemOrder(manifest, order), "vertical").map((column) =>
    alone(manifest, column),
  ),
);

/**
 * A bundle's items one under another, starting from the stored order `order`
 * (`itemOrder`): its columns in the item order, every group linked to another
 * through a shared root in one column with it, every stack's items in one
 * column with each other, every other item alone in one,
 * each column as the row of that column alone (sections 8.6 and 8.8). Never
 * refused: no two columns share a shared root, and the anchors of one name
 * each root once. Memoised by manifest and order.
 */
export function stackOf(manifest: Manifest, order: readonly string[]): readonly Row[] {
  return columnRows(manifest, order);
}

/**
 * The columns of the items `items` in the item order (section 8.8, Columns):
 * `horizontal`, two groups whose stretches overlap on a shared root in one,
 * and so, again and again, two columns whose stretches overlap on one;
 * `vertical`, two groups hanging on one shared root in one; either way the
 * items of a stack in one, so that a stack moves as one unit. Each column's
 * items in the item order (a stack's consecutive, in its order), the columns
 * where their first items stand. Only the anchors of the items `items` count.
 */
function columnsIn(
  manifest: Manifest,
  items: readonly string[],
  direction: ItemArrangement["direction"],
): readonly Column[] {
  const place = new Map(items.map((id, index) => [id, index]));
  const anchors = sharedAnchors(manifest).filter((anchor) => place.has(anchor.group));
  const rank = (id: string) => present(place.get(id), `item '${id}'`);
  // Each item's column, named by its first item.
  const head = new Map(items.map((id) => [id, id]));
  const columnOf = (id: string): string => {
    const named = present(head.get(id), `item '${id}'`);
    return named === id ? id : columnOf(named);
  };
  const join = (left: string, right: string): boolean => {
    const a = columnOf(left);
    const b = columnOf(right);
    if (a === b) return false;
    if (rank(a) < rank(b)) head.set(b, a);
    else head.set(a, b);
    return true;
  };
  const shared = sharedRootsOf(manifest, anchors);
  for (const stack of stacksOf(manifest)) {
    const inItems = stack.filter((id) => place.has(id));
    for (const id of inItems.slice(1)) join(nth(inItems, 0), id);
  }
  if (direction === "vertical") {
    for (const root of shared) {
      const on = anchors.filter((anchor) => anchor.root === root);
      for (const anchor of on.slice(1)) join(nth(on, 0).group, anchor.group);
    }
  } else {
    let joined = true;
    while (joined) {
      joined = false;
      for (const root of shared) {
        const spans = stretchesOn(anchors, root, columnOf);
        for (const [index, left] of spans.entries()) {
          for (const right of spans.slice(index + 1)) {
            if (overlap(left, right)) joined = join(left.column, right.column) || joined;
          }
        }
        if (joined) break;
      }
    }
  }
  const members = new Map<string, string[]>();
  for (const id of items) {
    const column = columnOf(id);
    const known = members.get(column) ?? [];
    known.push(id);
    members.set(column, known);
  }
  return [...members.values()].map((column) => columnFrom(manifest, column, anchors));
}

/** Whether two stretches overlap: neither ends at or before the start of the other, compared exactly. */
const overlap = (
  left: { readonly start: Real; readonly end: Real },
  right: { readonly start: Real; readonly end: Real },
): boolean => compareReal(left.end, right.start) > 0 && compareReal(right.end, left.start) > 0;

/** On the shared root `root`, the stretch of each column `columnOf` names, from the earliest start to the latest end. */
function stretchesOn(
  anchors: readonly Anchor[],
  root: string,
  columnOf: (group: string) => string,
): { readonly column: string; readonly start: Real; readonly end: Real }[] {
  const spans = new Map<string, { start: Real; end: Real }>();
  for (const anchor of anchors) {
    if (anchor.root !== root) continue;
    const column = columnOf(anchor.group);
    const known = spans.get(column);
    spans.set(
      column,
      known === undefined
        ? { start: anchor.start, end: anchor.end }
        : {
            start: compareReal(anchor.start, known.start) < 0 ? anchor.start : known.start,
            end: compareReal(anchor.end, known.end) > 0 ? anchor.end : known.end,
          },
    );
  }
  return [...spans].map(([column, span]) => ({ column, ...span }));
}

/** The column of the items `items`, in the item order: its anchors and its stretches on shared roots. */
function columnFrom(manifest: Manifest, items: readonly string[], all: readonly Anchor[]): Column {
  const anchors: Anchor[] = [];
  for (const item of items) {
    const own = all.filter((anchor) => anchor.group === item);
    if (own.length === 0) continue;
    const members = displayOrder(manifest, item);
    own.sort((a, b) => members.indexOf(a.member) - members.indexOf(b.member));
    for (const anchor of own) {
      if (!anchors.some((each) => each.root === anchor.root)) anchors.push(anchor);
    }
  }
  const inColumn = new Set(items);
  const stretches = anchors.map(({ root }) => {
    const [span] = stretchesOn(
      all.filter((anchor) => inColumn.has(anchor.group)),
      root,
      () => "",
    );
    const { start, end } = present(span, `the stretch on '${root}'`);
    return { root, start, end };
  });
  return { items, anchors, stretches };
}

/** The shared roots of `anchors` in name order. */
function sharedRootsOf(manifest: Manifest, anchors: readonly Anchor[]): readonly string[] {
  const roots = new Map(manifest.timelines.map((root) => [root.id, root]));
  return [...new Set(anchors.map((anchor) => anchor.root))]
    .map((id) => present(roots.get(id), `root '${id}'`))
    .sort(compareByName)
    .map((root) => root.id);
}

/** The `index`-th element of `list`, which the caller knows is there. */
const nth = <T>(list: readonly T[], index: number): T => present(list[index], `element ${index}`);

/** The row of the columns `columns`, in the item order, or the conflict refusing it. */
function arranged(manifest: Manifest, columns: readonly Column[]): Row | ArrangementConflict {
  const groups = new Map(manifest.groups.map((group) => [group.id, group]));
  const roots = new Map(manifest.timelines.map((root) => [root.id, root]));
  const groupOf = (id: string) => present(groups.get(id), `group '${id}'`);
  const rootOf = (id: string) => present(roots.get(id), `root '${id}'`);
  const inColumns = new Set(columns.flatMap((column) => column.items));
  const anchors = sharedAnchors(manifest).filter((anchor) => inColumns.has(anchor.group));
  // A column is named by its first item.
  const nameOf = (column: Column) => nth(column.items, 0);
  const byName = new Map(columns.map((column) => [nameOf(column), column]));
  const columnNamed = (id: string) => present(byName.get(id), `column '${id}'`);
  const shared = sharedRootsOf(manifest, anchors);
  // Along each shared root each pair of columns hanging on it, in the item order, is ordered by its
  // stretches; two stretches without length at one position order nothing.
  const precedes: Edge[] = [];
  for (const root of shared) {
    const on = columns.flatMap((column) => {
      const span = column.stretches.find((each) => each.root === root);
      return span === undefined ? [] : [{ column: nameOf(column), ...span }];
    });
    for (const [index, left] of on.entries()) {
      for (const right of on.slice(index + 1)) {
        const leftFirst = compareReal(left.end, right.start) <= 0;
        const rightFirst = compareReal(right.end, left.start) <= 0;
        if (leftFirst === rightFirst) continue;
        precedes.push(
          leftFirst
            ? { from: left.column, to: right.column, by: root }
            : { from: right.column, to: left.column, by: root },
        );
      }
    }
  }
  const row = sorted(columns.map(nameOf), precedes);
  if ("cycle" in row) {
    // Each column is named by its first group hanging on the root of the step.
    const groupOn = (column: string, root: string) =>
      present(
        columnNamed(column).anchors.find((anchor) => anchor.root === root),
        `the anchor of '${column}' on '${root}'`,
      ).group;
    const { cycle } = row;
    const steps = cycle.map((edge, index) =>
      `on ${quoted(rootOf(edge.by))} ${quoted(groupOf(groupOn(edge.from, edge.by)))} ${
        cycle.length === 2
          ? index === 0
            ? "comes first"
            : ""
          : `${index === 0 ? "comes " : ""}before ${quoted(groupOf(groupOn(edge.to, edge.by)))}`
      }`.trimEnd(),
    );
    return {
      groups: cycle.map((edge) => groupOn(edge.from, edge.by)),
      roots: cycle.map((edge) => edge.by),
      reason: steps.join(", "),
    };
  }
  // In each column, in the item order, its anchors give the roots' order, top to bottom, each step
  // by the group of its upper anchor.
  const above: Edge[] = [];
  for (const column of columns) {
    for (const [index, upper] of column.anchors.entries()) {
      const lower = column.anchors[index + 1];
      if (lower !== undefined) above.push({ from: upper.root, to: lower.root, by: upper.group });
    }
  }
  // The roots start from the place of their first column in the row, roots of one first column in
  // name order; a cycle is found among them in name order.
  const inRow = new Map(row.order.map((id, index) => [id, index]));
  const firstAt = (root: string) =>
    Math.min(
      ...columns
        .filter((column) => column.stretches.some((each) => each.root === root))
        .map((column) => inRow.get(nameOf(column)) ?? 0),
    );
  const byFirst = shared
    .map((root, index) => ({ root, index, first: firstAt(root) }))
    .sort((a, b) => a.first - b.first || a.index - b.index)
    .map(({ root }) => root);
  const stacked = sorted(byFirst, above);
  if ("cycle" in stacked) {
    const found = sorted(shared, above);
    const cycle = "cycle" in found ? found.cycle : stacked.cycle;
    return {
      groups: cycle.map((edge) => edge.by),
      roots: cycle.map((edge) => edge.from),
      reason: cycle
        .map(
          (edge) =>
            `${quoted(groupOf(edge.by))} holds ${quoted(rootOf(edge.from))} above ${quoted(rootOf(edge.to))}`,
        )
        .join(", "),
    };
  }
  const pairs: (readonly [string, string])[] = [];
  for (const { from, to } of above) {
    if (!pairs.some(([upper, lower]) => upper === from && lower === to)) pairs.push([from, to]);
  }
  const placed = row.order.map(columnNamed);
  const items = placed.flatMap((column) => column.items);
  const at = new Map(items.map((id, index) => [id, index]));
  const ordered = anchors
    .map((anchor, index) => ({ anchor, index }))
    .sort(
      (a, b) => (at.get(a.anchor.group) ?? 0) - (at.get(b.anchor.group) ?? 0) || a.index - b.index,
    )
    .map(({ anchor }) => anchor);
  return { row: items, columns: placed, roots: stacked.order, above: pairs, anchors: ordered };
}

const foundShared = new WeakMap<Manifest, readonly Anchor[]>();

/**
 * The anchors of `manifest` on its shared roots, the roots two or more groups hang on, in the
 * order of `anchorsOf`; memoised by manifest.
 */
function sharedAnchors(manifest: Manifest): readonly Anchor[] {
  const known = foundShared.get(manifest);
  if (known !== undefined) return known;
  const all = anchorsOf(manifest);
  const groupsOn = new Map<string, Set<string>>();
  for (const { root, group } of all) {
    const groups = groupsOn.get(root) ?? new Set<string>();
    groups.add(group);
    groupsOn.set(root, groups);
  }
  const shared = all.filter((anchor) => (groupsOn.get(anchor.root)?.size ?? 0) > 1);
  foundShared.set(manifest, shared);
  return shared;
}

/**
 * The stacks a bundle's MatchClaims give, for a manifest that states none
 * (`graphical.stacks` absent): two items are **claim-linked** when one
 * MatchClaim has nodes on timelines drawn in both, a timeline drawn in an
 * item being the item's root or a member of its group, or any timeline below
 * either. Each connected component of claim-linked items holding two or more
 * items is one stack: its items that hang on a root first, then the others,
 * each part in drawing order (`itemOrder` of `[]`); the stacks in the drawing
 * order of their first items. A timeline drawn in no item links nothing.
 */
export function stacksFromMatchClaims(
  manifest: Manifest,
  claims: MatchClaimColumns,
): readonly (readonly string[])[] {
  const items = itemOrder(manifest, []);
  const rank = new Map(items.map((id, index) => [id, index]));
  const timelines = new Map<string, TimelineManifest>();
  const visit = (timeline: TimelineManifest) => {
    timelines.set(timeline.id, timeline);
    for (const child of timeline.children) visit(child);
  };
  for (const root of manifest.timelines) visit(root);
  // Each timeline's items: those it is drawn in.
  const itemsOn = new Map<string, Set<string>>();
  const drawnIn = (id: string, item: string) => {
    const known = itemsOn.get(id) ?? new Set<string>();
    known.add(item);
    itemsOn.set(id, known);
    for (const child of timelines.get(id)?.children ?? []) drawnIn(child.id, item);
  };
  const groups = new Map(manifest.groups.map((group) => [group.id, group]));
  for (const item of items) {
    const group = groups.get(item);
    for (const id of group === undefined ? [item] : group.members) drawnIn(id, item);
  }
  const head = new Map(items.map((id) => [id, id]));
  const find = (id: string): string => {
    const up = present(head.get(id), `item '${id}'`);
    return up === id ? id : find(up);
  };
  const join = (left: string, right: string) => {
    const a = find(left);
    const b = find(right);
    if (a === b) return;
    if ((rank.get(a) ?? 0) < (rank.get(b) ?? 0)) head.set(b, a);
    else head.set(a, b);
  };
  const timelineIds = claims.timelines.map((timeline) => timeline.id);
  for (let row = 0; row < claims.rows; row++) {
    const touched = [claims.a.timeline[row], claims.b.timeline[row]].flatMap((number) => [
      ...(itemsOn.get(timelineIds[number ?? -1] ?? "") ?? []),
    ]);
    for (const item of touched.slice(1)) join(nth(touched, 0), item);
  }
  const hanging = new Set(anchorsOf(manifest).map((anchor) => anchor.group));
  const components = new Map<string, string[]>();
  for (const id of items) {
    const key = find(id);
    const known = components.get(key) ?? [];
    known.push(id);
    components.set(key, known);
  }
  return [...components.values()]
    .filter((component) => component.length > 1)
    .map((component) => [
      ...component.filter((id) => hanging.has(id)),
      ...component.filter((id) => !hanging.has(id)),
    ]);
}
