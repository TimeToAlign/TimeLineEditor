/**
 * Removing elements from a manifest. Removing a timeline, root or child,
 * removes its subtree, the named timestamps and the elisions lying on it,
 * its ID from every group, from every display order and from every stack
 * (a stack left with fewer than two items goes), every `addresses` entry of a
 * `graphical` rule addressing a removed element or a part, band or
 * card of one (a rule left with no `addresses` goes), and every
 * rule whose `within` names a removed timeline. Removing a named
 * timestamp or an elision removes it and the rules' `addresses` entries
 * naming it or its parts alike. Removing a named MatchStamp removes it, its alignment
 * anchors and the match timestamps no MatchStamp left names; a MatchStamp
 * goes with every match timestamp one of its anchors names, so a removed
 * timeline or match timestamp takes it along. A resource keeps naming the
 * timelines left. A rule's `flow` naming a removed FlowMap or virtual
 * timeline goes, and a rule left setting nothing with it. A FlowMap goes
 * with the root timeline it orders, and a
 * virtual timeline with the map applied or the timeline it comes from, at
 * any depth of virtual timelines; a FlowMap chunk or a jump's destination
 * left naming a removed element leaves the manifest dangling, which the
 * schema check refuses. Removing a group removes the group only: its
 * members stay where they are. A group left without members stays. Removing
 * a measure map removes it only; a measure view still naming it leaves the
 * manifest dangling, which the schema check refuses. A removed element's
 * statements go with it, and every reference to it in the statements and
 * provenance of the elements left (`withoutReferencesTo`) is taken out.
 */

import type { Rule } from "@timetoalign/timetoshare";
import { ENTRY_KINDS, entriesOf, isStack } from "./files.ts";
import { withoutReferencesTo } from "./statements.ts";
import type { Manifest, ManifestGraphical, ReadonlyView, TimelineManifest } from "./types.ts";

/** The IDs of every map, region and flow-control element of one timeline. */
function entryIds(timeline: TimelineManifest): string[] {
  return ENTRY_KINDS.flatMap((kind) => entriesOf(timeline, kind).map((item) => item.id));
}

/**
 * The timeline tree `removedBy` reads, once per manifest (a manifest is
 * never changed), so that removing some timelines and entries costs what
 * they remove rather than a walk of every timeline: every timeline's ID,
 * each followed by its entries' IDs, in the tree's pre-order (`tree`), so a
 * timeline's subtree with every entry it holds is one stretch of it, ending
 * before `ends[at]` for the timeline at `at` (an entry's stretch is itself);
 * and the first place of each ID in `tree` (`first`), the further places of
 * an ID held more than once in `more`.
 */
interface TreeIndex {
  readonly tree: readonly string[];
  readonly ends: readonly number[];
  readonly first: ReadonlyMap<string, number>;
  readonly more: ReadonlyMap<string, readonly number[]>;
}

const treeIndexes = new WeakMap<Manifest, TreeIndex>();

/** The tree index of `manifest` (`TreeIndex`), once per manifest. */
function treeIndexOf(manifest: Manifest): TreeIndex {
  const known = treeIndexes.get(manifest);
  if (known !== undefined) return known;
  const tree: string[] = [];
  const ends: number[] = [];
  const first = new Map<string, number>();
  const more = new Map<string, number[]>();
  const place = (id: string): number => {
    const at = tree.length;
    tree.push(id);
    ends.push(at + 1);
    if (!first.has(id)) first.set(id, at);
    else more.set(id, [...(more.get(id) ?? []), at]);
    return at;
  };
  const visit = (timeline: TimelineManifest): void => {
    const at = place(timeline.id);
    for (const id of entryIds(timeline)) place(id);
    for (const child of timeline.children) visit(child);
    ends[at] = tree.length;
  };
  for (const root of manifest.timelines) visit(root);
  const found: TreeIndex = { tree, ends, first, more };
  treeIndexes.set(manifest, found);
  return found;
}

/**
 * The IDs that removing the elements with the IDs `elements` (timelines,
 * groups, measure maps, maps, regions, flow-control elements, named
 * timestamps, elisions and named MatchStamps) removes: the elements themselves, every
 * timeline below a removed one, every map, region and flow-control element
 * those timelines hold, every named timestamp and every elision lying on
 * one of them, every
 * named MatchStamp an anchor of which names a removed timestamp, with its
 * anchors, and every match timestamp no MatchStamp left names (so a
 * manifest whose MatchStamps changed drops the match timestamps left over,
 * `elements` empty), every FlowMap of a removed root timeline and every
 * virtual timeline of a removed map or timeline. An ID naming nothing removes nothing.
 * The timelines and entries removed are read from the tree's index
 * (`treeIndexOf`), in the tree's pre-order, so their cost follows what is
 * removed, not the number of timelines.
 */
export function removedBy(manifest: Manifest, elements: Iterable<string>): Set<string> {
  const asked = new Set(elements);
  const removed = new Set<string>();
  const { tree, ends: stretchEnds, first, more } = treeIndexOf(manifest);
  const starts: number[] = [];
  for (const id of asked) {
    const at = first.get(id);
    if (at === undefined) continue;
    starts.push(at, ...(more.get(id) ?? []));
  }
  starts.sort((left, right) => left - right);
  let reached = 0;
  for (const from of starts) {
    const to = stretchEnds[from] as number;
    for (let at = Math.max(from, reached); at < to; at += 1) removed.add(tree[at] as string);
    reached = Math.max(reached, to);
  }
  for (const group of manifest.groups) if (asked.has(group.id)) removed.add(group.id);
  for (const map of manifest.measure_maps) if (asked.has(map.id)) removed.add(map.id);
  for (const { id, timeline } of manifest.flow_maps ?? []) {
    if (asked.has(id) || removed.has(timeline)) removed.add(id);
  }
  // A virtual timeline may come from another one listed after it: until nothing more goes.
  // Before the named timestamps and elisions, which may lie on a virtual timeline.
  const virtual = manifest.virtual_timelines ?? [];
  let grown = true;
  while (grown) {
    grown = false;
    for (const { id, map, timeline } of virtual) {
      if (removed.has(id) || !(asked.has(id) || removed.has(map) || removed.has(timeline)))
        continue;
      removed.add(id);
      grown = true;
    }
  }
  const timestamps = manifest.graphical?.timestamps ?? [];
  for (const { id, timeline } of timestamps) {
    if (asked.has(id) || removed.has(timeline)) removed.add(id);
  }
  for (const { id, timeline } of manifest.graphical?.elisions ?? []) {
    if (asked.has(id) || removed.has(timeline)) removed.add(id);
  }
  const named = new Set<string>();
  for (const { id, alignment_anchors: anchors } of manifest.graphical?.matchstamps ?? []) {
    const ends = new Set(anchors.flatMap((anchor) => anchor.timestamps));
    if (asked.has(id) || [...ends].some((end) => removed.has(end))) {
      removed.add(id);
      for (const anchor of anchors) removed.add(anchor.id);
    } else for (const end of ends) named.add(end);
  }
  for (const { id, matchstamp } of timestamps) {
    if (matchstamp && !named.has(id)) removed.add(id);
  }
  return removed;
}

/**
 * `rule` without its `flow` where that names a removed FlowMap or virtual
 * timeline, so the cards it switched are drawn as written again;
 * `undefined` where it sets nothing else.
 */
function withoutRemovedFlow(
  rule: ReadonlyView<Rule>,
  removed: ReadonlySet<string>,
): ReadonlyView<Rule> | undefined {
  const { set } = rule;
  if (typeof set === "string" || set.flow === undefined || !removed.has(set.flow)) return rule;
  const { flow: _, ...rest } = set;
  return Object.keys(rest).length === 0 ? undefined : { ...rule, set: rest };
}

/** `items` without those whose ID `removed` holds: `items` itself where it holds none. */
function withoutRemoved<T extends { readonly id: string }>(
  items: readonly T[],
  removed: ReadonlySet<string>,
): readonly T[] {
  return items.some((item) => removed.has(item.id))
    ? items.filter((item) => !removed.has(item.id))
    : items;
}

/** `items`, each given by `each`: `items` itself where `each` gives every item back as itself. */
function mappedOrSame<T>(items: readonly T[], each: (item: T) => T): readonly T[] {
  const made = items.map(each);
  return made.every((item, index) => item === items[index]) ? items : made;
}

/**
 * `manifest` with `elements` removed, and everything `removedBy` names with
 * them. Every part that loses nothing is the part of `manifest` (a timeline
 * whose subtree holds nothing removed, a list from which nothing goes, a
 * group keeping all its members), so the parts a removal leaves are never
 * copied.
 */
export function withoutElements(manifest: Manifest, elements: Iterable<string>): Manifest {
  const removed = removedBy(manifest, elements);
  if (removed.size === 0) return manifest;
  const prune = <T extends TimelineManifest>(timeline: T): T => {
    const children = mappedOrSame(withoutRemoved(timeline.children, removed), prune);
    const maps = withoutRemoved(timeline.conversion_maps, removed);
    const regions = withoutRemoved(timeline.regions, removed);
    const flow = withoutRemoved(timeline.flow_control, removed);
    if (
      children === timeline.children &&
      maps === timeline.conversion_maps &&
      regions === timeline.regions &&
      flow === timeline.flow_control
    ) {
      return timeline;
    }
    return { ...timeline, children, conversion_maps: maps, regions, flow_control: flow };
  };
  const pruned: Manifest = {
    ...manifest,
    timelines: mappedOrSame(withoutRemoved(manifest.timelines, removed), prune),
    groups: mappedOrSame(withoutRemoved(manifest.groups, removed), (group) =>
      group.members.some((id) => removed.has(id))
        ? { ...group, members: group.members.filter((id) => !removed.has(id)) }
        : group,
    ),
    measure_maps: withoutRemoved(manifest.measure_maps, removed),
    resources: mappedOrSame(manifest.resources, (resource) =>
      resource.timelines.some((id) => removed.has(id))
        ? { ...resource, timelines: resource.timelines.filter((id) => !removed.has(id)) }
        : resource,
    ),
    ...(manifest.flow_maps === undefined
      ? {}
      : { flow_maps: withoutRemoved(manifest.flow_maps, removed) }),
    ...(manifest.virtual_timelines === undefined
      ? {}
      : { virtual_timelines: withoutRemoved(manifest.virtual_timelines, removed) }),
  };
  const result = withoutReferencesTo(pruned, removed);
  const { graphical } = manifest;
  if (graphical === undefined) return result;
  const changed: { -readonly [key in keyof ManifestGraphical]: ManifestGraphical[key] } = {
    ...graphical,
  };
  if (graphical.order !== undefined) {
    changed.order = Object.fromEntries(
      Object.entries(graphical.order)
        .filter(([group]) => !removed.has(group))
        .map(([group, members]) => [group, members.filter((id) => !removed.has(id))]),
    );
  }
  if (graphical.stacks !== undefined) {
    changed.stacks = graphical.stacks
      .map((stack): readonly string[] => stack.filter((id) => !removed.has(id)))
      .filter(isStack);
  }
  if (graphical.timestamps !== undefined) {
    changed.timestamps = withoutRemoved(graphical.timestamps, removed);
  }
  if (graphical.matchstamps !== undefined) {
    changed.matchstamps = withoutRemoved(graphical.matchstamps, removed);
  }
  if (graphical.elisions !== undefined) {
    changed.elisions = withoutRemoved(graphical.elisions, removed);
  }
  if (graphical.rules !== undefined) {
    changed.rules = graphical.rules.flatMap((stated) => {
      const rule = withoutRemovedFlow(stated, removed);
      if (rule === undefined) return [];
      const { addresses, within } = rule.select;
      if (within !== undefined && removed.has(within)) return [];
      if (addresses === undefined) return [rule];
      const [first, ...more] = addresses.filter(
        (address) => address.id === undefined || !removed.has(address.id),
      );
      if (first === undefined) return [];
      if (more.length + 1 === addresses.length) return [rule];
      return [{ ...rule, select: { ...rule.select, addresses: [first, ...more] } }];
    });
  }
  return { ...result, graphical: changed as ManifestGraphical };
}
