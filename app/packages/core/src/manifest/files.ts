/**
 * What a manifest holds beyond its tree of timelines (`tree.ts`): the entries
 * its timelines list, whether it has a title, and the timelines its drawing
 * draws as roots (`docs/drawing.md` in TimeToShare, section 8.1).
 */

import { compareCodePoints } from "../json.ts";
import { axisCoordinate } from "../number/coordinate.ts";
import { addReal, type Real, realOf } from "../number/real.ts";
import { displayOrder, statedItemOrder } from "./order.ts";
import type { Located } from "./tree.ts";
import type {
  AxisValue,
  ConversionMap,
  FlowControlElement,
  Group,
  Manifest,
  Region,
  Stack,
  TimelineManifest,
  VirtualTimeline,
} from "./types.ts";

/** Each kind of element a timeline holds in a list, and the type of its entries. */
export interface EntryTypes {
  readonly map: ConversionMap;
  readonly region: Region;
  readonly flow_control: FlowControlElement;
}

/** The kind of an element a timeline holds in a list. */
export type EntryKind = keyof EntryTypes;

/** An element a timeline holds in a list: a conversion map, a region or a flow-control element. */
export type ListedElement = EntryTypes[EntryKind];

/** One list of a timeline: where it lies, how to read it and how to replace it. */
export interface EntryList<E> {
  /** The members leading from a timeline to the list. */
  readonly path: readonly string[];
  get(timeline: TimelineManifest): readonly E[];
  replace(timeline: TimelineManifest, list: readonly E[]): TimelineManifest;
}

/** Where each kind of entry lies in a timeline: the one table of the three lists. */
export const ENTRY_LISTS: { readonly [kind in EntryKind]: EntryList<EntryTypes[kind]> } = {
  map: {
    path: ["conversion_maps"],
    get: (timeline) => timeline.conversion_maps,
    replace: (timeline, conversion_maps) => ({ ...timeline, conversion_maps }),
  },
  region: {
    path: ["regions"],
    get: (timeline) => timeline.regions,
    replace: (timeline, regions) => ({ ...timeline, regions }),
  },
  flow_control: {
    path: ["flow_control"],
    get: (timeline) => timeline.flow_control,
    replace: (timeline, flow_control) => ({ ...timeline, flow_control }),
  },
};

/** The kinds of listed elements, in the order a timeline's entries are visited. */
export const ENTRY_KINDS: readonly EntryKind[] = ["map", "region", "flow_control"];

/** The list of entries of one kind in a timeline. */
export function entriesOf(timeline: TimelineManifest, kind: EntryKind): readonly ListedElement[] {
  return ENTRY_LISTS[kind].get(timeline);
}

/** Whether a manifest is named: it has an `id` or a `name`, and so a title. */
export function isNamed(manifest: Manifest): boolean {
  return manifest.id !== undefined || manifest.name !== null;
}

/** A timeline drawn as a root: a group's member or an ungrouped root. */
export interface MemberDrawing {
  readonly timeline: TimelineManifest;
  /**
   * Its ancestors from its root down to its parent, each with the offset, on
   * that ancestor's axis, of the next timeline down: the next ancestor, or
   * the member itself for its parent.
   */
  readonly ancestors: readonly Ancestor[];
}

/** An ancestor of a member that is a child timeline. */
export interface Ancestor {
  readonly timeline: TimelineManifest;
  /** A bare value on this ancestor's axis. */
  readonly offset: AxisValue;
}

const offsetsByMember = new WeakMap<MemberDrawing, readonly Real[]>();

/**
 * Where `member`'s timeline starts on the axis of each of its ancestors, in
 * the order of `member.ancestors`: the offsets from that ancestor down to the
 * member, summed from the ancestor down, each read on the axis it lies on and
 * combined as section 3.1 of `docs/drawing.md` combines values, so that the
 * ancestor's zero lies at its negation on the member's axis (sections 6.4 and
 * 8.3). The one place these sums are taken; empty for a root. One list per
 * member drawing.
 */
export function ancestorOffsets(member: MemberDrawing): readonly Real[] {
  const known = offsetsByMember.get(member);
  if (known !== undefined) return known;
  const steps = member.ancestors.map(({ timeline, offset }) =>
    realOf(axisCoordinate(offset, timeline)),
  );
  const found = steps.map((first, index) =>
    steps.slice(index + 1).reduce((sum, step) => addReal(sum, step), first),
  );
  offsetsByMember.set(member, found);
  return found;
}

/** A group's frame: the group and its member drawings in display order. */
export interface GroupFrame {
  readonly group: Group;
  readonly members: readonly MemberDrawing[];
}

/**
 * The ancestor card of a root behind a group's frame (section 8.8): the root
 * of a member that is a child timeline, drawn whole and aligned to that
 * member.
 */
export interface AncestorCard {
  readonly group: Group;
  /** The member it is aligned to: the first in display order below the root. */
  readonly member: MemberDrawing;
  /** The root, drawn as a root: it has no ancestors. */
  readonly root: MemberDrawing;
}

/** What the drawing of a manifest draws as roots (section 8.1). */
export interface MemberDrawings {
  /** The frames, in item order of their groups (`inItemOrder`). */
  readonly frames: readonly GroupFrame[];
  /** The roots drawn without a frame (no group names them and they contain no member), in item order. */
  readonly ungrouped: readonly MemberDrawing[];
  /**
   * The ancestor cards, frame by frame in the order of `frames`, then by their members' display
   * order: one per root of a member that is a child timeline, aligned to its first such member.
   */
  readonly ancestorCards: readonly AncestorCard[];
}

/** What `compareByName` orders: a group, a timeline or a virtual timeline. */
export interface Named {
  readonly id: string;
  readonly name?: string | null | undefined;
}

/**
 * The block's **name order** (section 8.1): by the title of a group or the
 * name of a timeline, its `name`, else its whole ID (section 5.3), compared
 * by code point, then by ID, compared by code point. Groups, ungrouped roots
 * and placed virtual timelines each follow it; every view listing them
 * follows it too.
 */
export function compareByName(left: Named, right: Named): number {
  return compareLabels(left.name ?? left.id, left.id, right.name ?? right.id, right.id);
}

/** What `compareByLabel` orders: an entry of a list, by the label it shows and its ID. */
export interface Labelled {
  readonly label: string;
  readonly id: string;
}

/**
 * The order of every list of timelines or groups: by the label an entry
 * shows, compared by code point, then by its ID, compared by code point.
 * `compareByName` is this order where the label is the name, else the ID.
 */
export function compareByLabel(left: Labelled, right: Labelled): number {
  return compareLabels(left.label, left.id, right.label, right.id);
}

/** Two entries by label, then by ID, each compared by code point. */
function compareLabels(left: string, leftId: string, right: string, rightId: string): number {
  return compareCodePoints(left, right) || compareCodePoints(leftId, rightId);
}

/**
 * The rank of an ID in the item order `manifest` states (section 8.1,
 * `statedItemOrder`): its index at its first mention, the length of the
 * order for an ID it does not list.
 */
function statedRank(manifest: Manifest): (id: string) => number {
  const rank = new Map<string, number>();
  for (const [index, id] of statedItemOrder(manifest).entries()) {
    if (!rank.has(id)) rank.set(id, index);
  }
  const unlisted = rank.size;
  return (id) => rank.get(id) ?? unlisted;
}

/** The roots of `manifest` holding no member of any group, at any depth: its ungrouped roots. */
function ungroupedRoots(manifest: Manifest): readonly TimelineManifest[] {
  const members = new Set(manifest.groups.flatMap((group) => group.members));
  const holdsMember = (timeline: TimelineManifest): boolean =>
    members.has(timeline.id) || timeline.children.some(holdsMember);
  return manifest.timelines.filter((root) => !holdsMember(root));
}

/** The virtual timelines of `manifest` that no group names. */
function virtualsInNoGroup(manifest: Manifest): readonly VirtualTimeline[] {
  const grouped = new Set(manifest.groups.flatMap((group) => group.members));
  return (manifest.virtual_timelines ?? []).filter((item) => !grouped.has(item.id));
}

/** A bundle's item sequence (`bundleItems`), its stacks (`stacksOf`) and each item's rank in it. */
interface ItemSequence {
  readonly items: readonly string[];
  readonly stacks: readonly (readonly string[])[];
  readonly rank: ReadonlyMap<string, number>;
}

const foundSequences = new WeakMap<Manifest, ItemSequence>();

/**
 * The item sequence of `manifest` (section 8.1): the items its stated item
 * order lists, in that order, then its other groups, its other ungrouped
 * roots, then its other virtual timelines in no group, each in name order;
 * then each stack gathered at the place of its earliest item. Memoised by
 * manifest.
 */
function sequenceOf(manifest: Manifest): ItemSequence {
  const known = foundSequences.get(manifest);
  if (known !== undefined) return known;
  const stated = statedRank(manifest);
  const byRank = (elements: readonly Named[]) =>
    [...elements]
      .sort((left, right) => stated(left.id) - stated(right.id) || compareByName(left, right))
      .map((element) => element.id);
  // Each kind in item order, so a stable sort by the stated rank alone merges them.
  const listed = [
    ...byRank(manifest.groups),
    ...byRank(ungroupedRoots(manifest)),
    ...byRank(virtualsInNoGroup(manifest)),
  ].sort((left, right) => stated(left) - stated(right));
  const stacks = keptStacks(manifest, new Set(listed));
  const items = withStacksGathered(listed, stacks);
  const sequence = { items, stacks, rank: new Map(items.map((id, index) => [id, index])) };
  foundSequences.set(manifest, sequence);
  return sequence;
}

/**
 * The stacks `manifest` states (`graphical.stacks`) over the items `items`:
 * an ID naming no item, or an item an earlier stack already holds, passed
 * over, and so is a stack left with fewer than two items.
 */
function keptStacks(
  manifest: Manifest,
  items: ReadonlySet<string>,
): readonly (readonly string[])[] {
  const taken = new Set<string>();
  const stacks: string[][] = [];
  for (const stated of manifest.graphical?.stacks ?? []) {
    const stack = [...new Set(stated)].filter((id) => items.has(id) && !taken.has(id));
    if (stack.length < 2) continue;
    for (const id of stack) taken.add(id);
    stacks.push(stack);
  }
  return stacks;
}

/**
 * `items` with every stack of `stacks` gathered at the place of its earliest
 * item: its items there, consecutively, in the stack's order; every other
 * item at its place.
 */
export function withStacksGathered(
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

/**
 * The rank of an ID in the bundle's item sequence (`bundleItems`): its
 * index, the number of items for an ID that is no item.
 */
function itemRank(manifest: Manifest): (id: string) => number {
  const { rank } = sequenceOf(manifest);
  return (id) => rank.get(id) ?? rank.size;
}

/**
 * `elements`, groups, roots or virtual timelines of `manifest`, in its item
 * sequence (`bundleItems`); elements that are no items after them, in name
 * order (`compareByName`).
 */
function inItemOrder<T extends Named>(manifest: Manifest, elements: readonly T[]): T[] {
  const rank = itemRank(manifest);
  return [...elements].sort(
    (left, right) => rank(left.id) - rank(right.id) || compareByName(left, right),
  );
}

/**
 * The IDs of a bundle's items in drawing order (sections 8.1 and 8.10), the
 * one sequence every reader of a block's items follows: the items its
 * stated item order lists, in that order, then its other groups, its other
 * ungrouped roots, then its other virtual timelines in no group, each in
 * name order; then each stack (`stacksOf`) gathered at the place of its
 * earliest item, its items there consecutively in the stack's order. The
 * frames and ungrouped roots of `memberDrawings` and the virtual timelines
 * of `ungroupedVirtuals` are each this sequence's items of their kind. A
 * listed ID that is no item is passed over. Memoised by manifest.
 */
export function bundleItems(manifest: Manifest): readonly string[] {
  return sequenceOf(manifest).items;
}

/**
 * The stacks of a bundle (`graphical.stacks`), each a list of item IDs top to
 * bottom, absent = none. An ID naming no item, or an item an earlier stack
 * already holds, is passed over, and so is a stack left with fewer than two
 * items. Memoised by manifest.
 */
export function stacksOf(manifest: Manifest): readonly (readonly string[])[] {
  return sequenceOf(manifest).stacks;
}

/** Whether `ids` form a stack (`Stack`): two IDs or more. */
export function isStack(ids: readonly string[]): ids is Stack {
  return ids.length >= 2;
}

/**
 * `manifest` with every ID that is no item of the bundle (`bundleItems`)
 * taken out of its stated item order and out of its stacks
 * (`graphical.stacks`), the others kept in their order, and every stack left
 * with fewer than two items dropped: what a change that groups or nests an
 * item leaves behind, since the schema refuses a listed non-item
 * (`item_order`). `manifest` itself where both list items only.
 */
export function withItemsOnlyListed(manifest: Manifest): Manifest {
  const { id, graphical } = manifest;
  if (graphical === undefined) return manifest;
  const items = new Set(bundleItems(manifest));
  const stated = statedItemOrder(manifest);
  const kept = stated.filter((item) => items.has(item));
  const order =
    id === undefined || graphical.order === undefined || kept.length === stated.length
      ? {}
      : { order: { ...graphical.order, [id]: kept } };
  const stacks = graphical.stacks ?? [];
  const keptStacksOf = stacks
    .map((stack): readonly string[] => stack.filter((item) => items.has(item)))
    .filter(isStack);
  const stacksChanged =
    keptStacksOf.length !== stacks.length ||
    keptStacksOf.some((stack, index) => stack.length !== stacks[index]?.length);
  if (Object.keys(order).length === 0 && !stacksChanged) return manifest;
  return {
    ...manifest,
    graphical: { ...graphical, ...order, ...(stacksChanged ? { stacks: keptStacksOf } : {}) },
  };
}

/**
 * The virtual timelines of `manifest` that no group names, in item order
 * (`inItemOrder`, section 8.1): each the item of a block-held card, which
 * the block draws where its `places` holds its ID (section 8.10).
 */
export function ungroupedVirtuals(manifest: Manifest): readonly VirtualTimeline[] {
  return inItemOrder(manifest, virtualsInNoGroup(manifest));
}

/**
 * The member drawings of a manifest in drawing order (section 8.1): every
 * group in item order (`inItemOrder`) with its members in their display
 * order (`displayOrder`), each with its ancestors, then the ungrouped roots
 * in item order, and the ancestor cards behind the frames. A member id no
 * timeline carries, which the schema refuses, is passed over.
 */
export function memberDrawings(manifest: Manifest): MemberDrawings {
  const roots = [...manifest.timelines].sort(compareByName);
  const found = new Map<string, MemberDrawing>();
  const visit = (timeline: TimelineManifest, ancestors: readonly Ancestor[]) => {
    if (!found.has(timeline.id)) found.set(timeline.id, { timeline, ancestors });
    for (const child of timeline.children) {
      visit(child, [...ancestors, { timeline, offset: child.offset }]);
    }
  };
  for (const root of roots) visit(root, []);
  const drawn = (id: string): MemberDrawing[] => {
    const member = found.get(id);
    return member === undefined ? [] : [member];
  };
  const groups = inItemOrder(manifest, manifest.groups);
  const frames = groups.map((group) => ({
    group,
    members: displayOrder(manifest, group.id).flatMap(drawn),
  }));
  const ungrouped = inItemOrder(manifest, ungroupedRoots(manifest)).flatMap((root) =>
    drawn(root.id),
  );
  const ancestorCards = frames.flatMap(({ group, members: drawings }) => {
    const roots = new Set<string>();
    return drawings.flatMap((member): AncestorCard[] => {
      const id = member.ancestors[0]?.timeline.id;
      if (id === undefined || roots.has(id)) return [];
      roots.add(id);
      return drawn(id).map((root) => ({ group, member, root }));
    });
  });
  return { frames, ungrouped, ancestorCards };
}

/** The member drawings of the virtual timelines of each manifest, by ID: one object each. */
const virtualDrawings = new WeakMap<Manifest, Map<string, MemberDrawing>>();

/**
 * The member drawing of the virtual timeline `id` of `manifest` (section
 * 8.10), which is drawn as a root holding nothing: a timeline of its ID,
 * name, unit, number type and length, locked (its end is fixed by its map),
 * without children, conversion maps, regions or flow control, and without
 * ancestors; one object per manifest and ID, so every reader keyed by a
 * member drawing reads the same. `undefined` for an ID no virtual timeline
 * carries.
 */
export function virtualDrawing(manifest: Manifest, id: string): MemberDrawing | undefined {
  let known = virtualDrawings.get(manifest);
  if (known === undefined) {
    known = new Map();
    virtualDrawings.set(manifest, known);
  }
  const found = known.get(id);
  if (found !== undefined) return found;
  const virtual = (manifest.virtual_timelines ?? []).find((item) => item.id === id);
  if (virtual === undefined) return undefined;
  const drawing: MemberDrawing = { timeline: virtualAxis(virtual), ancestors: [] };
  known.set(id, drawing);
  return drawing;
}

/**
 * The virtual timeline `id` of `manifest` located as the timeline its axis
 * is (`virtualDrawing`, section 8.10): a root holding nothing, at its own
 * place in the manifest's `virtual_timelines`, from which what lies on it (a
 * named timestamp, a coordinate of an alignment anchor) reads its axis;
 * `undefined` for an ID no virtual timeline carries.
 */
export function locateVirtual(manifest: Manifest, id: string): Located | undefined {
  const index = (manifest.virtual_timelines ?? []).findIndex((item) => item.id === id);
  const drawing = virtualDrawing(manifest, id);
  if (index < 0 || drawing === undefined) return undefined;
  return { timeline: drawing.timeline, path: ["virtual_timelines", index], parent: undefined };
}

/**
 * A virtual timeline read as the timeline its axis is: its ID, name, unit,
 * number type and length, locked, holding nothing (section 8.10).
 */
function virtualAxis(virtual: VirtualTimeline): TimelineManifest {
  return {
    id: virtual.id,
    name: virtual.name ?? null,
    unit: virtual.unit,
    number_type: virtual.number_type,
    length: virtual.length,
    locked: true,
    is_segment_line: false,
    meta: {},
    children: [],
    conversion_maps: [],
    regions: [],
    flow_control: [],
  };
}

/**
 * The frame `frame` with its virtual members (section 8.10): every member
 * of its group's display order that is a timeline or a virtual timeline,
 * in that order, a virtual one by its member drawing (`virtualDrawing`);
 * `frame` itself where its group has no virtual member.
 */
export function withVirtualMembers(manifest: Manifest, frame: GroupFrame): GroupFrame {
  const { group, members } = frame;
  const virtual = new Set((manifest.virtual_timelines ?? []).map((item) => item.id));
  if (!group.members.some((id) => virtual.has(id))) return frame;
  const real = new Map(members.map((member) => [member.timeline.id, member]));
  return {
    group,
    members: displayOrder(manifest, group.id).flatMap((id) => {
      const member = real.get(id) ?? virtualDrawing(manifest, id);
      return member === undefined ? [] : [member];
    }),
  };
}
