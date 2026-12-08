/**
 * What removing elements removes, read from the index kept per manifest,
 * equals the definition it replaced, and the elements of a manifest's
 * drawing are listed once per manifest; the strategy is `README.md`'s
 * ("Removal and the drawing's elements, once per manifest").
 */

import type { Rule } from "@timetoalign/timetoshare";
import { compactJson } from "@timetoalign/timetoshare";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { manifestElements } from "../src/manifest/elements.ts";
import { ENTRY_KINDS, entriesOf } from "../src/manifest/files.ts";
import { removedBy, withoutElements } from "../src/manifest/remove.ts";
import { withoutReferencesTo } from "../src/manifest/statements.ts";
import type {
  Manifest,
  ManifestGraphical,
  ReadonlyView,
  TimelineManifest,
} from "../src/manifest/types.ts";
import { allFixtures, loadText } from "./support.ts";

// The definition the index replaced, kept as the oracle: it walks the whole manifest.

function oracleEntryIds(timeline: TimelineManifest): string[] {
  return ENTRY_KINDS.flatMap((kind) => entriesOf(timeline, kind).map((item) => item.id));
}

function oracleRemovedBy(manifest: Manifest, elements: Iterable<string>): Set<string> {
  const asked = new Set(elements);
  const removed = new Set<string>();
  const visit = (timeline: TimelineManifest, inRemoved: boolean): void => {
    const gone = inRemoved || asked.has(timeline.id);
    if (gone) removed.add(timeline.id);
    for (const id of oracleEntryIds(timeline)) {
      if (gone || asked.has(id)) removed.add(id);
    }
    for (const child of timeline.children) visit(child, gone);
  };
  for (const root of manifest.timelines) visit(root, false);
  for (const group of manifest.groups) if (asked.has(group.id)) removed.add(group.id);
  for (const map of manifest.measure_maps) if (asked.has(map.id)) removed.add(map.id);
  for (const { id, timeline } of manifest.flow_maps ?? []) {
    if (asked.has(id) || removed.has(timeline)) removed.add(id);
  }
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

/** A rule without its `flow` where that names a removed FlowMap or virtual timeline, as the definition cut it. */
function oracleWithoutRemovedFlow(
  rule: ReadonlyView<Rule>,
  removed: ReadonlySet<string>,
): ReadonlyView<Rule> | undefined {
  const { set } = rule;
  if (typeof set === "string" || set.flow === undefined || !removed.has(set.flow)) return rule;
  const { flow: _, ...rest } = set;
  return Object.keys(rest).length === 0 ? undefined : { ...rule, set: rest };
}

/** The removal's definition before it copied only what loses something: every timeline copied. */
function oracleWithoutElements(manifest: Manifest, elements: Iterable<string>): Manifest {
  const removed = removedBy(manifest, elements);
  if (removed.size === 0) return manifest;
  const kept = (item: { readonly id: string }) => !removed.has(item.id);
  const prune = <T extends TimelineManifest>(timeline: T): T => ({
    ...timeline,
    children: timeline.children.filter(kept).map(prune),
    conversion_maps: timeline.conversion_maps.filter(kept),
    regions: timeline.regions.filter(kept),
    flow_control: timeline.flow_control.filter(kept),
  });
  const pruned: Manifest = {
    ...manifest,
    timelines: manifest.timelines.filter(kept).map(prune),
    groups: manifest.groups
      .filter((group) => !removed.has(group.id))
      .map((group) => ({ ...group, members: group.members.filter((id) => !removed.has(id)) })),
    measure_maps: manifest.measure_maps.filter((map) => !removed.has(map.id)),
    resources: manifest.resources.map((resource) =>
      resource.timelines.some((id) => removed.has(id))
        ? { ...resource, timelines: resource.timelines.filter((id) => !removed.has(id)) }
        : resource,
    ),
    ...(manifest.flow_maps === undefined ? {} : { flow_maps: manifest.flow_maps.filter(kept) }),
    ...(manifest.virtual_timelines === undefined
      ? {}
      : { virtual_timelines: manifest.virtual_timelines.filter(kept) }),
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
  if (graphical.timestamps !== undefined) {
    changed.timestamps = graphical.timestamps.filter(kept);
  }
  if (graphical.matchstamps !== undefined) {
    changed.matchstamps = graphical.matchstamps.filter(kept);
  }
  if (graphical.elisions !== undefined) {
    changed.elisions = graphical.elisions.filter(kept);
  }
  if (graphical.rules !== undefined) {
    changed.rules = graphical.rules.flatMap((stated) => {
      const rule = oracleWithoutRemovedFlow(stated, removed);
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

/** Every string `id` anywhere in `value`, in the order met, each once. */
function idsIn(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) idsIn(item, found);
  else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      if (key === "id" && typeof item === "string") found.add(item);
      else idsIn(item, found);
    }
  }
  return found;
}

/** `manifest` without its first named MatchStamp, so the match timestamps only it named are named by none. */
function withoutFirstMatchStamp(manifest: Manifest): Manifest | null {
  const graphical = manifest.graphical;
  const matchstamps = graphical?.matchstamps ?? [];
  if (graphical === undefined || matchstamps.length === 0) return null;
  return { ...manifest, graphical: { ...graphical, matchstamps: matchstamps.slice(1) } };
}

/** Every fixture, then each one holding a named MatchStamp without its first. */
const MANIFESTS: readonly { readonly name: string; readonly manifest: Manifest }[] = (() => {
  const loaded = allFixtures.map(({ name, text }) => ({ name, manifest: loadText(text, name) }));
  return [
    ...loaded,
    ...loaded.flatMap(({ name, manifest }) => {
      const without = withoutFirstMatchStamp(manifest);
      return without === null
        ? []
        : [{ name: `${name} without its first MatchStamp`, manifest: without }];
    }),
  ];
})();

/** The two answers as arrays, so that the order of the set is compared too. */
const both = (manifest: Manifest, ids: readonly string[]) => ({
  indexed: [...removedBy(manifest, ids)],
  oracle: [...oracleRemovedBy(manifest, ids)],
});

describe("what removing elements removes", () => {
  it("covers every fixture and the match timestamps a removed MatchStamp leaves unnamed", () => {
    const variants = MANIFESTS.slice(allFixtures.length).map(({ name }) => name);
    expect(variants).toEqual(
      [
        "groups/group_child_member_stamps.yaml",
        "bundles/bundle_matchstamp_cards.yaml",
        "bundles/bundle_matchstamp_groupstamp.yaml",
        "bundles/bundle_matchstamps.yaml",
      ].map((name) => `${name} without its first MatchStamp`),
    );
    const unnamed = MANIFESTS.filter(({ manifest }) => oracleRemovedBy(manifest, []).size > 0);
    expect(unnamed.map(({ name }) => name)).toEqual(variants);
  });

  it.each(MANIFESTS)("equals the definition in $name", ({ manifest }) => {
    const ids = [...idsIn(manifest)];
    for (const asked of [[], ids, ["no element"], ...ids.map((id) => [id])]) {
      const { indexed, oracle } = both(manifest, asked);
      expect(indexed).toEqual(oracle);
    }
  });

  it("equals the definition for any choice of elements, fast-check", () => {
    const cases = MANIFESTS.map(({ manifest }) => ({
      manifest,
      ids: [...idsIn(manifest), "no element"],
    }));
    fc.assert(
      fc.property(
        fc
          .constantFrom(...cases)
          .chain(({ manifest, ids }) =>
            fc.tuple(fc.constant(manifest), fc.array(fc.constantFrom(...ids), { maxLength: 8 })),
          ),
        ([manifest, asked]) => {
          const { indexed, oracle } = both(manifest, asked);
          expect(indexed).toEqual(oracle);
        },
      ),
      { numRuns: 2000 },
    );
  });
});

/** Every ID a timeline's subtree holds: its own, its descendants' and their entries'. */
function subtreeIds(timeline: TimelineManifest): string[] {
  return [timeline.id, ...oracleEntryIds(timeline), ...timeline.children.flatMap(subtreeIds)];
}

describe("removing elements", () => {
  it.each(MANIFESTS)(
    "gives the definition's manifest, copying only what loses something, in $name",
    ({ manifest }) => {
      const ids = [...idsIn(manifest)];
      // Removing nothing removes the match timestamps no MatchStamp names, in the 4 variants.
      if (removedBy(manifest, []).size === 0) expect(withoutElements(manifest, [])).toBe(manifest);
      for (const asked of [[], ids, ["no element"], ...ids.map((id) => [id])]) {
        const result = withoutElements(manifest, asked);
        expect(compactJson(result)).toBe(compactJson(oracleWithoutElements(manifest, asked)));
        const removed = removedBy(manifest, asked);
        const untouched = <T>(items: readonly T[], idsOf: (item: T) => readonly string[]) =>
          items.filter((item) => idsOf(item).every((id) => !removed.has(id)));
        for (const root of untouched(manifest.timelines, subtreeIds)) {
          expect(result.timelines).toContain(root);
        }
        for (const group of untouched(manifest.groups, (group) => [group.id, ...group.members])) {
          expect(result.groups).toContain(group);
        }
        for (const map of untouched(manifest.measure_maps, (map) => [map.id])) {
          expect(result.measure_maps).toContain(map);
        }
        for (const resource of untouched(manifest.resources, (resource) => resource.timelines)) {
          expect(result.resources).toContain(resource);
        }
      }
    },
  );
});

describe("the elements of a manifest's drawing", () => {
  it.each(MANIFESTS)("are listed once per manifest, as anew, in $name", ({ manifest }) => {
    const listed = manifestElements(manifest);
    expect(manifestElements(manifest)).toBe(listed);
    // A copy is another manifest object, holding the same members: its list is computed anew.
    const copy: Manifest = { ...manifest };
    expect(manifestElements(copy)).not.toBe(listed);
    expect(manifestElements(copy)).toEqual(listed);
  });
});
