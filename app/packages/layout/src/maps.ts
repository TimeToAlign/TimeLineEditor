/**
 * The conversion maps band: a timeline's displayed maps, those of the
 * segments that join it and those it inherits from its ancestors, each in
 * the slot that the bands of its row, side and level share
 * (`docs/drawing.md` in TimeToShare, sections 6.4 and 6.6).
 */

import {
  compareCodePoints,
  idAddress,
  type Real,
  type TimelineManifest,
} from "@timetoalign/tilie-core";
import { ancestorOffsets } from "@timetoalign/tilie-core/drawing";
import { compareReal } from "@timetoalign/tilie-core/numbers";
import type { LineElements, LinePosition, PreparedBand, Side } from "./bands.ts";
import { MAP_GAP, MAP_SPACING } from "./constants.ts";
import type { MapElement } from "./elements.ts";
import { type Extent, Rows } from "./fit.ts";
import { add, lengthValue, negate, zero } from "./numbers.ts";
import { type Entry, type Holder, nth, type Scope, type Styled, shown } from "./traversal.ts";

/** One displayed map of a conversion maps band, before any slot or distance is known. */
export interface MapMember {
  readonly map: Styled & Holder;
  /**
   * The timeline it spans: the band's own, or a segment without a line that joins it; for an
   * inherited map, the band's own over the part of it that the map's timeline spans.
   */
  readonly entry: Entry;
  /** The timeline holding the map: `entry`'s own, or for an inherited map the ancestor's. */
  readonly holder: TimelineManifest;
  /** Where the zero of `entry`'s timeline lies on the holder's axis: 0 for its own map. */
  readonly offset: Real;
  /** The extent of that timeline, from `L × u` of its start to its end (sections 3.4 and 6.3). */
  readonly extent: Extent;
  /** Its `name`, part of its key when not null. */
  readonly name: string | null;
  /** Its `type`, the rest of its key. */
  readonly type: string;
}

/**
 * The slots shared by the present conversion maps bands of the lines of one
 * row that lie on one side of those lines at one level (section 6.4,
 * Conversion maps): what every band of the set needs besides its start.
 */
export interface Slots {
  /** The side of their lines the bands lie on. */
  readonly side: Side;
  /** Their level: signed, 1, 2, … above, −1, −2, … below. */
  readonly level: number;
  /** The lines whose bands share the slots, in traversal order. */
  readonly lines: readonly Entry[];
  /** The slot of each of their maps, from 1. */
  readonly slot: ReadonlyMap<MapMember, number>;
  /** The number `J` of slots. */
  readonly J: number;
  /** `w`, the largest stroke width of their lines. */
  readonly w: number;
  /** The width `e = w / 2 + J × (g + d)` of each of the bands. */
  readonly width: number;
}

/** A map of a conversion maps band as no length places it: a `MapMember` without its extent. */
export type MapSource = Omit<MapMember, "extent">;

/**
 * The maps of the conversion maps band of a line whose bands draw `sources`
 * (section 6.4, Conversion maps and Segments without a line), in the order
 * they are taken: the displayed maps of each of `sources`, the line first
 * and then each joined segment, each one's in canonical order; then the maps
 * each of `sources` that is no segment without a line inherits
 * (`inheritedMembers`). On an unfolded card (section 8.10) a source is its
 * timeline's drawing in one stretch piece, so each map is drawn once in
 * every piece its timeline reaches into, clipped to it, each drawing a
 * member of its own.
 */
export function mapSources(scope: Scope, sources: readonly Entry[]): MapSource[] {
  const { mapped } = scope;
  const shownIn = sources.filter((source) => shown(source.bands.conversion_maps.style));
  const own = shownIn.flatMap((source) =>
    source.manifest.conversion_maps.flatMap((map): MapSource[] => {
      const styled = mapped(idAddress(map.id), source, map);
      if (!shown(styled.style)) return [];
      const offset = zero(source.manifest.number_type);
      const holder = source.manifest;
      return [
        {
          map: styled,
          entry: source,
          holder,
          offset,
          name: map.name ?? null,
          type: map.type,
        },
      ];
    }),
  );
  return [...own, ...shownIn.flatMap((source) => inheritedMembers(scope, source))];
}

/**
 * The maps of the conversion maps band of a line whose bands draw `sources`
 * (`mapSources`, given as `kept` where the line's preparation is kept), each
 * with the extent of the timeline it spans. A map adds nothing to its line's
 * extent.
 */
export function mapMembers(
  scope: Scope,
  sources: readonly Entry[],
  kept: readonly MapSource[] = mapSources(scope, sources),
): MapMember[] {
  const { relativeX, relativeEnd } = scope;
  return kept.map((member) => ({
    ...member,
    extent: [relativeX(member.entry.start), relativeEnd(member.entry)],
  }));
}

/** An ancestor whose maps a drawing inherits, and where its zero lies on the axis of the drawing's start. */
interface Ancestry {
  readonly timeline: TimelineManifest;
  readonly zero: Real;
}

/**
 * The ancestors whose maps the drawing `source` inherits, its parent first,
 * each with where its zero lies on the axis `source.written` reads: up the
 * traversal through each parent's drawing, at its own start as written, to
 * the member's root, and on through the member's own ancestors, each at the
 * negated offset of the member's root on its axis (core's
 * `ancestorOffsets`). A drawing in a chunk's window inherits from the
 * window's source and the source's descendants alone (section 8.10,
 * Sources): its chain ends at the window, which draws the source and
 * inherits nothing. A switched card's root (section 8.10) holds nothing, so
 * the chain passes over it.
 */
function ancestriesOf(scope: Scope, source: Entry): Ancestry[] {
  const found: Ancestry[] = [];
  for (let at = source.parent; at !== undefined; at = at.parent) {
    if (source.window !== null && at.window === null) return found;
    if (scope.unfolding !== null && at.piece === null) break;
    found.push({ timeline: at.manifest, zero: at.written.start });
  }
  const { ancestors } = scope.member;
  const offsets = ancestorOffsets(scope.member);
  const above = ancestors.map(({ timeline }, index) => ({
    timeline,
    zero: negate(nth(offsets, index)),
  }));
  return [...found, ...above.toReversed()];
}

/**
 * The maps the drawing `source` inherits (section 6.4, Conversion maps): a
 * child lies on its parent's axis at an exact offset, so every map of every
 * ancestor converts it. For each ancestor (`ancestriesOf`), the parent
 * first, up to the root and on to the outermost ancestor of a member that is
 * a child timeline, or in a window up to its source, each ancestor's
 * displayed maps in canonical order, each drawn as a map of the source's
 * own over the part of the source's span that the ancestor's spans,
 * `[max(0, −o), min(λ, λA − o)]` on the source's own axis, `o` the source's
 * zero on the ancestor's axis, `λ` its length or reach and `λA` the
 * ancestor's length (unbounded where not known); none where that part is
 * empty. None for a segment without a line, whose segment line inherits
 * them, and for the root of a switched card, which holds nothing of its own.
 */
function inheritedMembers(scope: Scope, source: Entry): MapSource[] {
  const { mapped } = scope;
  if (source.segment && !source.line) return [];
  if (scope.unfolding !== null && source.piece === null) return [];
  const { start: own, end: ownEnd } = source.written;
  return ancestriesOf(scope, source).flatMap(({ timeline, zero: at }) => {
    const length = lengthValue(timeline);
    const from = compareReal(at, own) > 0 ? at : own;
    const end = length === null ? null : add(at, length);
    const to = end !== null && compareReal(end, ownEnd) < 0 ? end : ownEnd;
    const order = compareReal(from, to);
    if (order > 0 || (order === 0 && compareReal(own, ownEnd) !== 0)) return [];
    const span = scope.over(source, add(from, negate(own)), add(to, negate(own)));
    if (span === undefined) return [];
    const whole = compareReal(to, ownEnd) === 0;
    const offset = add(own, negate(at));
    const entry: Entry = {
      ...source,
      start: span.start,
      end: span.end,
      startCut: span.startCut,
      endCut: span.endCut,
      open: source.open && whole,
      rootEnd: source.rootEnd && whole,
    };
    return timeline.conversion_maps.flatMap((map): MapSource[] => {
      const styled = mapped(idAddress(map.id), source, map);
      if (!shown(styled.style)) return [];
      const name = map.name ?? null;
      return [{ map: styled, entry, holder: timeline, offset, name, type: map.type }];
    });
  });
}

/**
 * Keys in their order (section 6.4, Conversion maps): those with a name by
 * name, then by type, those without after them, by type, comparing Unicode
 * code points.
 */
function compareKeys(left: MapMember, right: MapMember): number {
  if (left.name !== null && right.name !== null) {
    return compareCodePoints(left.name, right.name) || compareCodePoints(left.type, right.type);
  }
  if (left.name !== null) return -1;
  if (right.name !== null) return 1;
  return compareCodePoints(left.type, right.type);
}

/**
 * The slots of `members`, the maps of the bands laid out together in the
 * order they are taken (section 6.4, Conversion maps): the maps of each key,
 * in that order, placed by first fit (section 6.3) with their extents into
 * that key's sub-slots; the sub-slots of the keys, in key order, are the
 * slots 1 to `J`.
 */
export function mapSlots(members: readonly MapMember[]): {
  readonly slot: ReadonlyMap<MapMember, number>;
  readonly J: number;
} {
  const keys: MapMember[][] = [];
  for (const member of members) {
    const key = keys.find((group) => compareKeys(nth(group, 0), member) === 0);
    if (key === undefined) keys.push([member]);
    else key.push(member);
  }
  keys.sort((left, right) => compareKeys(nth(left, 0), nth(right, 0)));
  const slot = new Map<MapMember, number>();
  let J = 0;
  for (const key of keys) {
    const rows = new Rows();
    for (const member of key) slot.set(member, J + rows.place(member.extent));
    J += rows.count;
  }
  return { slot, J };
}

/**
 * The slots of the conversion maps bands of `lines`, laid out together on
 * `side` at `level` (section 6.4, Conversion maps): `members`, their maps in
 * the order they are taken, given their slots (`mapSlots`), `w` the largest
 * stroke width of their lines, each band `e = w / 2 + J × (g + d)` wide.
 */
export function slotsOver(
  side: Side,
  level: number,
  lines: readonly Entry[],
  members: readonly MapMember[],
  w: number,
): Slots {
  const { slot, J } = mapSlots(members);
  return { side, level, lines, slot, J, w, width: w / 2 + J * (MAP_GAP + MAP_SPACING) };
}

/**
 * The conversion maps band of a line holding `members` (section 6.4): its
 * width and start come from its slots, so prepared it has none, and its maps
 * are drawn by `drawMaps`.
 */
export function conversionMapsBand(members: readonly MapSource[]): PreparedBand {
  return {
    facet: "conversion_maps",
    elements: members.length,
    width: 0,
    extents: [],
    centred: [],
    draw: () => ({}),
  };
}

/** The member each drawn map draws (`drawMaps`), by its element. */
const drawnMembers = new WeakMap<MapElement, MapMember>();

/**
 * The member a map element `drawMaps` drew draws: on an unfolded card, the
 * drawing in its own stretch piece, never another piece's of the same map.
 */
export function drawnMember(map: MapElement): MapMember {
  const member = drawnMembers.get(map);
  if (member === undefined) throw new Error("a map element that no conversion maps band drew");
  return member;
}

/**
 * The maps of a conversion maps band starting at `start` outwards on `side`
 * of the line placed at `at`, in the order they are taken (section 6.4,
 * Conversion maps): the map in slot `j` centred `c + w / 2 + j × (g + d) −
 * d / 2` out from the line, summed in that order, `w` the slots' largest
 * stroke width, spanning its own timeline from `Xs` to `Xe`. A map whose
 * start lies in a gap starts at the gap's right edge, one whose end does
 * ends at its left edge, and one whose start and end so meet or cross is not
 * drawn (section 6.6, Elisions).
 */
export function drawMaps(
  members: readonly MapMember[],
  slots: Slots,
  start: number,
  side: Side,
  at: LinePosition,
): Pick<LineElements, "maps"> {
  const { w } = slots;
  return {
    maps: members.flatMap((member): MapElement[] => {
      const j = slots.slot.get(member);
      if (j === undefined) throw new Error("a map is drawn without its slot");
      const { entry } = member;
      const first = at.gap(entry.start);
      const last = entry.rootEnd ? undefined : at.gap(entry.end);
      const xs = first === undefined ? at.x(entry.start) : first[1];
      const xe = last === undefined ? at.xEnd(entry) : last[0];
      if ((first !== undefined || last !== undefined) && xs >= xe) return [];
      const element: MapElement = {
        type: "map",
        address: member.map.address,
        style: member.map.style,
        xs,
        xe,
        yc: at.yAt(side, start + w / 2 + j * (MAP_GAP + MAP_SPACING) - MAP_SPACING / 2),
        spacing: MAP_SPACING,
        cuts: at.cuts(entry.start, entry.rootEnd ? null : entry.end),
      };
      drawnMembers.set(element, member);
      return [element];
    }),
  };
}
