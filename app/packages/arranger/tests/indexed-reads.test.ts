/// <reference types="node" />
/**
 * The reads Show coordinates and a selection make of a drawing and of a
 * manifest, through the indexes kept per drawing and per manifest, equal
 * the definitions they replaced; the strategy is `README.md`'s ("Indexed
 * reads equal their definitions").
 */

import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type {
  ConversionMap,
  CrossSectionMember,
  CrossSectionSpec,
  ElementAddress,
  Manifest,
  Real,
  TimelineAxis,
  TimelineManifest,
  View,
} from "@timetoalign/tilie-core";
import {
  addressKey,
  ancestorMembers,
  DEFAULT_GRANULARITY,
  findTimeline,
  idAddress,
  isLoadError,
  loadManifest,
  placeKeyText,
  removedBy,
  resolveElement,
  samePlaceKey,
  timelineAxisOf,
  timestampAt,
} from "@timetoalign/tilie-core";
import { manifestElements, orderedChildren, virtualDrawing } from "@timetoalign/tilie-core/drawing";
import { addReal, Rational, toFloat, toRational } from "@timetoalign/tilie-core/numbers";
import type { Drawing, LineAxis } from "@timetoalign/tilie-layout";
import { crossedLines, lineAxes } from "@timetoalign/tilie-layout";
import { SCHEMA_VERSION } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import { SKELETON_ROOT, skeletonText } from "../../core/tests/skeleton.ts";
import { affectedBy } from "../src/affected.ts";
import { zeroOf } from "../src/cardAxis.ts";
import { axesOf, crossSectionSpec } from "../src/coordinates.ts";
import { drawingOf } from "../src/drawing.ts";
import { regionOf } from "../src/gestures/region.ts";
import {
  A,
  blockIn,
  metrics,
  skeletonView,
  viewOf,
  withAutoElisions,
  withFullCards,
  withoutAncestorCards,
} from "./support.ts";

const fixturesDir = path.join(
  path.dirname(createRequire(import.meta.url).resolve("@timetoalign/timetoshare/package.json")),
  "fixtures",
  SCHEMA_VERSION,
);

/** Every manifest fixture by its path below the fixtures directory, without `.yaml` and without the minimal twins. */
const FIXTURES = ["", "groups/", "bundles/", "flow/"].flatMap((prefix) =>
  readdirSync(path.join(fixturesDir, prefix))
    .filter((name) => name.endsWith(".yaml") && !name.endsWith(".minimal.yaml"))
    .map((name) => `${prefix}${name.slice(0, -5)}`)
    .sort(),
);

// The definitions the indexes replaced, kept as the oracle.

type HeldRegion = { timeline: TimelineManifest; region: TimelineManifest["regions"][number] };

function oldRegionOf(manifest: Manifest, id: string): HeldRegion | undefined {
  const search = (timelines: readonly TimelineManifest[]): HeldRegion | undefined => {
    for (const timeline of timelines) {
      const region = timeline.regions.find((each) => each.id === id);
      if (region !== undefined) return { timeline, region };
      const found = search(timeline.children);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return search(manifest.timelines);
}

function oldDrawnAddresses(manifest: Manifest): ElementAddress[] {
  return manifestElements(manifest).flatMap(({ address, type }) =>
    type === "band" ? [] : [address],
  );
}

function oldAffectedBy(
  manifest: Manifest,
  selected: ReadonlyMap<string, ElementAddress>,
  edited: string | null,
): ReadonlySet<string> {
  const isFlowControl = (id: string): boolean => {
    const resolved = resolveElement(manifest, idAddress(id));
    return resolved?.kind === "entry" && resolved.entry === "flow_control";
  };
  const isVirtualCard = (address: ElementAddress): boolean =>
    resolveElement(manifest, address)?.kind === "virtual_card";
  const owners = [...selected.values()].flatMap((address) => {
    const { id, facet } = address;
    return id === undefined ||
      facet !== undefined ||
      id === edited ||
      isFlowControl(id) ||
      isVirtualCard(address)
      ? []
      : [id];
  });
  const removed = removedBy(manifest, owners);
  if (removed.size === 0) return new Set();
  const addresses = [...oldDrawnAddresses(manifest), ...[...removed].map(idAddress)];
  return new Set(
    addresses.flatMap((address) => {
      const owner = address.id;
      if (owner === undefined || !removed.has(owner)) return [];
      const key = addressKey(address);
      return selected.has(key) || selected.has(addressKey(idAddress(owner))) ? [] : [key];
    }),
  );
}

function oldAxesOf(drawing: Drawing): ReadonlyMap<string, LineAxis> {
  const marked = new Map(
    [...lineAxes(drawing)].filter(([key]) => crossedLines(drawing, key).length > 0),
  );
  const markedList = [...marked];
  const ancestors = new Map(
    [...lineAxes(drawing)].flatMap(([key, axis]): [string, string][] => {
      if (marked.has(key)) return [];
      const member = markedList.find(
        ([, line]) => line.timeline === axis.card.member && samePlaceKey(line.card, axis.card),
      );
      return member === undefined ? [] : [[key, member[0]]];
    }),
  );
  const measurable = (axis: LineAxis) =>
    axis.xEnd > axis.xStart && toFloat(toRational(axis.drawnLength)) > 0;
  return new Map(
    [...lineAxes(drawing)].filter(
      ([key, axis]) => (marked.has(key) || ancestors.has(key)) && measurable(axis),
    ),
  );
}

function oldTimelineOrVirtual(manifest: Manifest, id: string): TimelineManifest | undefined {
  return findTimeline(manifest, id) ?? virtualDrawing(manifest, id)?.timeline;
}

function oldDrawnTimeline(manifest: Manifest, id: string): TimelineManifest {
  const timeline = oldTimelineOrVirtual(manifest, id);
  if (timeline === undefined) throw new Error(`the drawn timeline '${id}' is not in its manifest`);
  return timeline;
}

function oldTraversalRankOf(manifest: Manifest): ReadonlyMap<string, number> {
  const found = new Map<string, number>();
  const walk = (timeline: TimelineManifest): void => {
    if (!found.has(timeline.id)) found.set(timeline.id, found.size);
    for (const child of orderedChildren(timeline)) walk(child);
  };
  for (const root of manifest.timelines) walk(root);
  return found;
}

interface OldCardTimeline {
  readonly timeline: TimelineManifest;
  readonly zero: Rational;
  readonly ordinate: number;
  readonly reach?: Real;
  readonly maps: readonly ConversionMap[];
  readonly mapOrdinates: ReadonlyMap<string, number>;
  readonly mapOffsets: ReadonlyMap<string, Real>;
}

function oldCardTimelines(
  manifest: Manifest,
  drawing: Drawing,
  lineKey: string,
): readonly OldCardTimeline[] {
  const all = lineAxes(drawing);
  const line = all.get(lineKey);
  if (line === undefined) throw new Error(`the drawing draws no line ${lineKey}`);
  const card = placeKeyText(line.card);
  const lines = [...all.values()].filter(
    (each) =>
      placeKeyText(each.card) === card &&
      (each.ancestor === undefined) === (line.ancestor === undefined),
  );
  const ordinates = new Map<string, number>();
  const ends = new Map<string, Real>();
  for (const each of lines) {
    ordinates.set(each.timeline, each.y);
    ends.set(each.timeline, addReal(each.start, each.drawnLength));
  }
  for (const each of lines) {
    for (const segment of each.segments) {
      if (ordinates.has(segment.id)) continue;
      ordinates.set(segment.id, each.y);
      ends.set(segment.id, segment.length);
    }
  }
  const maps = new Map<string, ConversionMap[]>();
  const mapOrdinates = new Map<string, Map<string, number>>();
  const mapOffsets = new Map<string, Map<string, Real>>();
  for (const { maps: drawn } of lines) {
    for (const { id, owner, holder, offset, yc } of drawn) {
      const owned = mapOrdinates.get(owner) ?? new Map<string, number>();
      if (owned.has(id)) continue;
      const map = oldDrawnTimeline(manifest, holder).conversion_maps.find((item) => item.id === id);
      if (map === undefined) continue;
      owned.set(id, yc);
      mapOrdinates.set(owner, owned);
      maps.set(owner, [...(maps.get(owner) ?? []), map]);
      if (holder !== owner) {
        const shifted = mapOffsets.get(owner) ?? new Map<string, Real>();
        shifted.set(id, offset);
        mapOffsets.set(owner, shifted);
      }
    }
  }
  const ranks = oldTraversalRankOf(manifest);
  const rankOf = (id: string): number => ranks.get(id) ?? ranks.size;
  return [...ordinates]
    .sort(([left], [right]) => rankOf(left) - rankOf(right))
    .map(([id, ordinate]): OldCardTimeline => {
      const timeline = oldDrawnTimeline(manifest, id);
      const reach = timeline.length === null ? ends.get(id) : undefined;
      return {
        timeline,
        zero: zeroOf(manifest, id),
        ordinate,
        ...(reach === undefined ? {} : { reach }),
        maps: maps.get(id) ?? [],
        mapOrdinates: mapOrdinates.get(id) ?? new Map(),
        mapOffsets: mapOffsets.get(id) ?? new Map(),
      };
    });
}

function oldCrossedAt<T extends TimelineAxis>(
  axis: T,
  ordinate: number | undefined,
  mapOrdinates?: ReadonlyMap<string, number>,
): T {
  const maps = mapOrdinates === undefined || mapOrdinates.size === 0 ? {} : { mapOrdinates };
  if (ordinate === undefined) return "mapOrdinates" in maps ? { ...axis, ...maps } : axis;
  return { ...axis, ordinate, ...maps };
}

function oldCardAxis(item: OldCardTimeline): TimelineAxis {
  const own = timelineAxisOf(item.timeline, item.maps);
  const axis = item.mapOffsets.size === 0 ? own : { ...own, mapOffsets: item.mapOffsets };
  return oldCrossedAt(
    item.reach === undefined ? axis : { ...axis, reach: item.reach },
    item.ordinate,
    item.mapOrdinates,
  );
}

function oldCrossSectionSpec(
  manifest: Manifest,
  drawing: Drawing,
  lineKey: string,
  anchor?: string,
): CrossSectionSpec {
  const line = lineAxes(drawing).get(lineKey);
  if (line === undefined) throw new Error(`the drawing draws no line ${lineKey}`);
  const id = anchor ?? line.timeline;
  const timelines = oldCardTimelines(manifest, drawing, lineKey);
  const own = timelines.find((item) => item.timeline.id === id);
  const zero = own?.zero ?? zeroOf(manifest, id);
  const drawn = timelines
    .filter((item) => item !== own)
    .map(
      (item): CrossSectionMember => ({ ...oldCardAxis(item), offset: item.zero.subtract(zero) }),
    );
  const listed = new Set(timelines.map((item) => item.timeline.id));
  return {
    block: A,
    granularity: DEFAULT_GRANULARITY,
    anchor:
      own === undefined ? timelineAxisOf(oldDrawnTimeline(manifest, id), []) : oldCardAxis(own),
    members: [
      ...drawn,
      ...ancestorMembers(manifest, id).filter((ancestor) => !listed.has(ancestor.timeline)),
    ],
  };
}

/** Each fixture as block A, with its ancestor cards shown whole and hidden. */
const CASES = FIXTURES.flatMap((fixture) =>
  (
    [
      ["shown", withFullCards],
      ["hidden", withoutAncestorCards],
    ] as const
  ).map(([cards, variant]) => ({ fixture, cards, variant })),
);

const viewWith = (fixture: string, variant: (view: View) => View): View =>
  variant(viewOf({ id: A, fixture }));

/**
 * The timelines of the timestamp read on `spec` at the start, the middle
 * and the end of `line`'s drawn span, exact on the anchor's axis: as the
 * shared index finds them, and as the definition's spec, whose members are
 * indexed on their own, does.
 */
function timestampsOn(line: LineAxis, spec: CrossSectionSpec, oracle: CrossSectionSpec) {
  const start = toRational(line.start);
  const length = toRational(line.drawnLength);
  const at = [start, start.add(length.divide(Rational.fromParts(2n, 1n))), start.add(length)];
  const timelines = (of: CrossSectionSpec) =>
    at.map((position) => timestampAt(of, position).parts.map((part) => part.timeline));
  return { read: timelines(spec), oracle: timelines(oracle) };
}

/**
 * Every line a pointer reads in `drawing` and every cross-section read on
 * it equal the definitions, and so do the timelines its timestamps list.
 */
function expectReadsAsDefined(manifest: Manifest, drawing: Drawing): void {
  const axes = axesOf(drawing);
  expect([...axes]).toEqual([...oldAxesOf(drawing)]);
  for (const [key, line] of axes) {
    // Anchored on the line's own timeline, on each segment it holds, and on its root.
    const anchors = [undefined, ...line.segments.map(({ id }) => id), manifest.timelines[0]?.id];
    for (const anchor of anchors) {
      const spec = crossSectionSpec(manifest, A, drawing, key, DEFAULT_GRANULARITY, anchor);
      const oracle = oldCrossSectionSpec(manifest, drawing, key, anchor);
      expect(spec).toEqual(oracle);
      const { read, oracle: defined } = timestampsOn(line, spec, oracle);
      expect(read).toEqual(defined);
    }
  }
}

describe("the lines a pointer reads and their cross-sections", () => {
  it.each(CASES)(
    "equal the definitions in $fixture, ancestor cards $cards",
    ({ fixture, variant }) => {
      const view = viewWith(fixture, variant);
      const block = blockIn(view, A);
      expectReadsAsDefined(block.manifest, drawingOf(block, view.graphical, metrics));
      // The same manifest redrawn: at another length, where a card drawn alike keeps the
      // timelines it read, then with the ancestor cards' elisions derived and with the cards
      // hidden, where the cards' lines change.
      const longer = { ...block, length: (block.length * 3) / 2 };
      expectReadsAsDefined(block.manifest, drawingOf(longer, view.graphical, metrics));
      for (const redrawn of [withAutoElisions(view), withoutAncestorCards(view)]) {
        expectReadsAsDefined(block.manifest, drawingOf(block, redrawn.graphical, metrics));
      }
    },
  );

  it("equal the definitions on a skeleton, drawn, then redrawn at another length", () => {
    const view = skeletonView();
    const block = blockIn(view, A);
    const drawing = drawingOf(block, view.graphical, metrics);
    expectReadsAsDefined(block.manifest, drawing);
    const longer = drawingOf({ ...block, length: (block.length * 3) / 2 }, view.graphical, metrics);
    expectReadsAsDefined(block.manifest, longer);
  });
});

describe("what removing a selection takes away", () => {
  it.each(FIXTURES)("equals the definition in %s for every drawn address selected", (fixture) => {
    const view = viewOf({ id: A, fixture });
    const { manifest } = blockIn(view, A);
    const drawn = oldDrawnAddresses(manifest);
    const firstTimeline = manifest.timelines[0]?.id ?? null;
    for (const address of drawn) {
      const selected = new Map([[addressKey(address), address]]);
      for (const edited of [null, firstTimeline]) {
        expect([...affectedBy(manifest, selected, edited)]).toEqual([
          ...oldAffectedBy(manifest, selected, edited),
        ]);
      }
    }
    // The whole manifest selected at once.
    const all = new Map(drawn.map((address) => [addressKey(address), address]));
    expect([...affectedBy(manifest, all, null)]).toEqual([...oldAffectedBy(manifest, all, null)]);
  });

  it("equals the definition on the edition skeleton, a part, a page and a measure selected", () => {
    const manifest = loadManifest(skeletonText());
    if (isLoadError(manifest)) throw new Error("the skeleton is refused");
    const part = `${SKELETON_ROOT}_2`;
    const page = findTimeline(manifest, part)?.children[0]?.id;
    const measure =
      page === undefined ? undefined : findTimeline(manifest, page)?.children[0]?.children[0]?.id;
    if (page === undefined || measure === undefined)
      throw new Error("the second part has no measure");
    // The part takes most of the manifest away (read off the ranked addresses), the page a few
    // dozen elements and the measure its own (both gathered and sorted).
    for (const id of [part, page, measure]) {
      const selected = new Map([[addressKey(idAddress(id)), idAddress(id)]]);
      expect([...affectedBy(manifest, selected, null)]).toEqual([
        ...oldAffectedBy(manifest, selected, null),
      ]);
    }
  });
});

describe("the region a selected ID names", () => {
  it.each(FIXTURES)(
    "equals the definition in %s for every ID the manifest's elements carry",
    (fixture) => {
      const { manifest } = blockIn(viewOf({ id: A, fixture }), A);
      const ids = new Set(
        oldDrawnAddresses(manifest).flatMap(({ id }) => (id === undefined ? [] : [id])),
      );
      for (const id of [...ids, "no_such_id"]) {
        const found = regionOf(manifest, id);
        const defined = oldRegionOf(manifest, id);
        // The same region object and timeline object, or none for both.
        expect(found?.region).toBe(defined?.region);
        expect(found?.timeline).toBe(defined?.timeline);
      }
    },
  );
});
