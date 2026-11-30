/**
 * One timeline drawn with a line of its own (the root of a member drawing, a
 * displayed child, a displayed segment that is a segment line) laid out with
 * its five bands at its own line (`docs/drawing.md` in TimeToShare, section
 * 6.4, Every timeline's bands). Its bands draw what it holds and what each
 * segment without a line of its own adds to them. The three passes of
 * section 6.4 split the work: `prepareTimeline` (every first fit), then,
 * once the slots of its conversion maps band are known, `reachOf`,
 * `ownStart` and `layoutTimeline` (the distances, once its children are laid
 * out), `TimelineDrawing.elements` (the ordinates). The children band's
 * first fit and its rows, and the slots and start of its conversion maps
 * band, shared with the other lines of its row, are laid out by `rows.ts`,
 * `children.ts` and `slots.ts`; this module never places a child.
 */

import { bandOrderOf, FACETS, type Facet, LINE } from "@timetoalign/tilie-core";
import { compareReal, type Real } from "@timetoalign/tilie-core/numbers";
import {
  bandSides,
  bandStart,
  type Centred,
  emptyBandWidth,
  fillSide,
  type JointSpans,
  type LaidBand,
  type LaidSide,
  type LineElements,
  type LineMarker,
  type LinePosition,
  levelsOf,
  type PreparedBand,
  type Side,
} from "./bands.ts";
import type { AxisTimestamp } from "./boxes.ts";
import { P } from "./constants.ts";
import type { Cut } from "./elements.ts";
import { type Extent, tieredFit } from "./fit.ts";
import { type FlowSource, flowControlBand, flowSource } from "./flow.ts";
import {
  drawnEntries,
  type LevelZero,
  largestTicks,
  levelZero,
  ownTiers,
  type StagedZero,
  segmentTiers,
} from "./line.ts";
import {
  conversionMapsBand,
  drawMaps,
  type MapMember,
  type MapSource,
  mapMembers,
  mapSources,
  type Slots,
} from "./maps.ts";
import {
  type MarkersBand,
  type MarkersSource,
  markersBand,
  markersSource,
  type StagedMarkers,
  wedgeElement,
} from "./markers.ts";
import type { TextMeasure } from "./metrics.ts";
import {
  type RegionsSource,
  regionsAlone,
  regionsBand,
  regionsSource,
  type StagedRegions,
} from "./regions.ts";
import { gapOf, tiersOf } from "./stacks.ts";
import { type Entry, keptSize, nth, type Scope, shown } from "./traversal.ts";

/**
 * The bands of a timeline as its modules prepare them, those with a first fit
 * of their own before it is placed: the markers band's stacks, the regions
 * band's regions and level 0's segment labels (section 6.4, Rows of one band
 * order); the children, conversion maps and flow control bands as they are.
 */
export interface Stages {
  readonly markers: StagedMarkers;
  readonly regions: StagedRegions;
  readonly zero: StagedZero;
  readonly children: PreparedBand;
  readonly conversion_maps: PreparedBand;
  readonly flow_control: PreparedBand;
}

/** One timeline once every first fit of its own bands is done (section 6.4, the first pass). */
export interface PreparedTimeline {
  readonly scope: Scope;
  /** Its bands before their first fits are placed, so that a row of one band order places them together. */
  readonly stages: Stages;
  /** Its line's own extent, its labels and its children's left out (section 6.4, Children). */
  readonly lineExtent: Extent;
  /** Its entry: a timeline drawn with a line of its own. */
  readonly line: Entry;
  /** Its band order (core's `bandOrderOf`): `line` and its five facets, top to bottom. */
  readonly order: readonly string[];
  /** The facets of its bands that are present though they may draw nothing (`explicitOf`). */
  readonly explicit: ReadonlySet<Facet>;
  /** The side of its line each of its bands lies on, by its band order (section 6.4, The band order). */
  readonly sides: Readonly<Record<Facet, Side>>;
  /**
   * Its five bands, present or not; the children and conversion maps bands without their widths
   * but an empty band's least width `Wb` (section 6.4, Empty bands).
   */
  readonly bands: Readonly<Record<Facet, PreparedBand>>;
  /** Its markers band, `bands.markers`, with the cross-section lines it holds. */
  readonly markers: MarkersBand;
  /** The facets of its present bands on each side, from level 1 or −1 outwards (section 6.4, Levels). */
  readonly levels: Readonly<Record<Side, readonly Facet[]>>;
  /**
   * The child lines its children band places, in the order its first fit takes them (section
   * 6.4, Children and Segments without a line): its own displayed children with a line of their
   * own (every child of a timeline that is no segment line; every segment that is a segment line)
   * in canonical order, then the displayed children of each joined segment, segment after segment
   * in traversal order, each one's in canonical order. Its children band is present when this is
   * not empty or the band is shown explicitly (section 6.4, Empty bands).
   */
  readonly children: readonly Entry[];
  /**
   * The maps of its conversion maps band in the order they are taken (section 6.4, Conversion
   * maps): its own, then those of each joined segment. Its band is present when this is not
   * empty or the band is shown explicitly (section 6.4, Empty bands).
   */
  readonly maps: readonly MapMember[];
  /** Its line, its segments' boundaries and labels. */
  readonly levelZero: LevelZero;
  /**
   * Its own extent (section 6.4, Children), from the root's start: the smallest interval holding
   * its line's extent and every extent its bands and its level 0 add, its children's left out.
   */
  readonly extent: Extent;
  /** Its drawn centred labels (section 6.7): its segment labels and its bands'. */
  readonly centred: readonly Centred[];
}

/** Where a timeline's line lies once every distance is known (section 6.4, the third pass). */
export interface LinePlace {
  /** The shared start `x0` (section 8.2), in item coordinates. */
  readonly x0: number;
  /** The ordinate `yl` of its line, in item coordinates. */
  readonly y: number;
  /** The name size `s` of the row its line lies in (section 6.2): the root's own name size for the root. */
  readonly size: number;
  /** The member drawing's top, in item coordinates (section 8.4). */
  readonly top: number;
  /** The member drawing's content height `Hc` (section 6.5), its ancestor band included (section 8.4). */
  readonly Hc: number;
  /**
   * The bottom of the card drawing the member drawing, in item coordinates: its top `top` plus its
   * height (sections 8.4 and 8.6), which every cross-section line of the card reaches (section
   * 6.6).
   */
  readonly bottom: number;
}

/** A child placed in its parent's children band (section 6.4, Children). */
export interface PlacedChild {
  /** The child's own drawing, laid out at its own line. */
  readonly drawing: TimelineDrawing;
  /** Its row `k` in its parent's children band, from 1, by that band's first fit (section 6.3). */
  readonly row: number;
  /**
   * `lk`, the distance of its row from its parent's line, outwards on the band's side, shared by
   * the rows `k` of every children band laid out together with its parent's.
   */
  readonly distance: number;
}

/**
 * A conversion maps band laid out together with the conversion maps bands of
 * the other lines of its row on the same side at the same level (section
 * 6.4, Conversion maps): what `rows.ts` gives `layoutTimeline`.
 */
export interface LaidMaps {
  /** The slots the bands share. */
  readonly slots: Slots;
  /** `c0`, the largest of the own starts of the bands laid out together (`ownStart`). */
  readonly start: number;
}

/**
 * A children band laid out together with the children bands of the other
 * lines of its timeline's row on the same side (section 6.4, Children): what
 * `rows.ts` gives `layoutTimeline`.
 */
export interface LaidChildren {
  /** `c0`, the largest of the own starts of the bands laid out together (`ownStart`). */
  readonly start: number;
  /** Its width: `i1 + o1 + … + iC + oC`, its own `C` rows with the halves they share, summed left to right. */
  readonly width: number;
  /** The children it places, in the order of `PreparedTimeline.children`. */
  readonly children: readonly PlacedChild[];
}

/**
 * One timeline drawn with a line of its own, laid out with its bands and its
 * children at every depth (section 6.4): the recursion's unit. A member
 * drawing is the tree of these from its root.
 */
export interface TimelineDrawing {
  readonly prepared: PreparedTimeline;
  /**
   * Its present bands, top to bottom: those above from the outermost to level 1, then those below
   * from level −1 outwards.
   */
  readonly bands: readonly LaidBand[];
  /**
   * The outer edge of each side (section 6.4, Where a band lies): for a child, its edges, which
   * size the halves of its row (Children); for the root, `Ea` and `Eb` before the ancestor band
   * (sections 6.5 and 8.3).
   */
  readonly edges: Readonly<Record<Side, number>>;
  /** Its children band laid out, `undefined` when it is absent or places no child (an empty band). */
  readonly children: LaidChildren | undefined;
  /** How far its line reaches on each side (section 6.4, Level 0; `reachOf`). */
  readonly reach: Readonly<Record<Side, number>>;
  /**
   * Its own elements with its line at `place`: its line and what its bands hold, by the
   * categories of section 7.2, never its children's, which each draw their own.
   */
  elements(place: LinePlace): LineElements;
}

/**
 * The timelines whose content the bands of the line `line` draw (section
 * 6.4, Segments without a line): `line` itself, then, when it is a segment
 * line, each of its displayed segments that is no segment line, in
 * traversal order; on a switched card's root (section 8.10), the root and
 * its drawing in each stretch piece of its FlowMap, in their order. Such a
 * segment's or piece's bands lie at `line`'s line: what each of
 * its displayed bands holds joins the band of `line` of the same facet, after
 * `line`'s own content; its own band order places nothing. None when `line`
 * is not displayed, which hides its timeline's whole drawing (section 2.4):
 * only the root is laid out so, every other line being placed only when
 * displayed.
 */
export function sourcesOf(scope: Scope, line: Entry): readonly Entry[] {
  if (!line.drawn) return [];
  return (scope.index.sourcesByLine.get(line) ?? []).filter((entry) => entry.line || entry.drawn);
}

/** The children band: the child lines it places, which each draw their own elements. */
function childrenBand(children: readonly Entry[]): PreparedBand {
  return {
    facet: "children",
    elements: children.length,
    width: 0,
    extents: [],
    centred: [],
    draw: () => ({}),
  };
}

/**
 * A line as its bands are laid out at it (section 6.4, Where a band lies):
 * a timeline's own line (`bandLineOf`) or an ancestor line (section 8.3,
 * Bands), each with its own band order and its own bands.
 */
export interface BandLine {
  /** The facets of its present bands on each side, from level 1 or −1 outwards (section 6.4, Levels). */
  readonly levels: Readonly<Record<Side, readonly Facet[]>>;
  /** Each present band; the children and conversion maps bands take their spans from their rows. */
  readonly band: (facet: Facet) => PreparedBand;
  /** How far the line reaches on `side`, `against` the width of the band lying against it there (`LevelZero.reach`). */
  readonly reach: (side: Side, against: number) => number;
  /** The line's stroke width `w`. */
  readonly w: number;
  /** The card spacing `S`. */
  readonly S: number;
}

/** A line's bands laid out on both sides (`placeBands`). */
export interface PlacedBands {
  readonly above: LaidSide;
  readonly below: LaidSide;
  /** Its present bands, top to bottom. */
  readonly laid: readonly LaidBand[];
  /** The outer edge of each side. */
  readonly edges: Readonly<Record<Side, number>>;
  /** How far its line reaches on each side (`lineReach`). */
  readonly reach: Readonly<Record<Side, number>>;
}

/** A timeline's own line as its bands are laid out at it. */
function bandLineOf(prepared: PreparedTimeline): BandLine {
  const { levels, bands, levelZero, line, scope } = prepared;
  return {
    levels,
    band: (facet) => bands[facet],
    reach: (side, against) => levelZero.reach(side, against),
    w: line.style["stroke-width"],
    S: scope.S,
  };
}

/**
 * The width of the band lying against `line` on `side` and sharing its room
 * (section 6.4, Where a band lies, Level 0 and Segment lines): the
 * conversion maps band at level 1 or −1, the line's map stack, `e` by its
 * slots `slots`, or the markers band at level 1, which the line's segment
 * labels lie beyond; else 0.
 */
function againstOf(line: BandLine, slots: Slots | undefined, side: Side): number {
  const facet = line.levels[side][0];
  if (facet === "conversion_maps") {
    if (slots === undefined)
      throw new Error("a conversion maps band is laid out without its slots");
    return slots.width;
  }
  return facet === "markers" && side === "above" ? line.band("markers").width : 0;
}

/**
 * How far `line` reaches on each side (section 6.4, Level 0), `slots` the
 * slots of its conversion maps band when it is present: its map stack on a
 * side is that band when it lies there at level 1 or −1, reaching `e`, and
 * empty otherwise.
 */
function lineReach(line: BandLine, slots: Slots | undefined): Readonly<Record<Side, number>> {
  return {
    above: line.reach("above", againstOf(line, slots, "above")),
    below: line.reach("below", againstOf(line, slots, "below")),
  };
}

/** How far the line of `prepared` reaches on each side (`lineReach`). */
export function reachOf(
  prepared: PreparedTimeline,
  slots: Slots | undefined,
): Readonly<Record<Side, number>> {
  return lineReach(bandLineOf(prepared), slots);
}

/**
 * The own start of the children band or the conversion maps band `facet`
 * of `line` on its side (section 6.4, Where a band lies): the start
 * `bandStart` gives it after the present bands at lower levels of its side,
 * those laid out with other lines' at `spans`, the line reaching as `slots`
 * makes it (`lineReach`). Defined only for a present band.
 */
export function bandOwnStart(
  line: BandLine,
  slots: Slots | undefined,
  facet: "children" | "conversion_maps",
  spans: JointSpans,
): number {
  const side = line.levels.above.includes(facet) ? "above" : "below";
  const reach = lineReach(line, slots)[side];
  const lower = line.levels[side].slice(0, line.levels[side].indexOf(facet));
  const before = fillSide(side, lower.map(line.band), reach, line.S, line.w, spans);
  return bandStart(facet, lower.length === 0 ? undefined : before.edge, reach, line.w, line.S);
}

/**
 * The present bands of `line` laid out on both sides (section 6.4, Where a
 * band lies): its reach by its slots `slots` (`lineReach`), each side filled
 * by `fillSide` from its present bands in level order, the children and
 * conversion maps bands, and every band of a row of one band order, where
 * `spans` says; its outer edges.
 */
export function placeBands(
  line: BandLine,
  slots: Slots | undefined,
  spans: JointSpans,
): PlacedBands {
  const reach = lineReach(line, slots);
  const fill = (side: Side) =>
    fillSide(side, line.levels[side].map(line.band), reach[side], line.S, line.w, spans);
  const above = fill("above");
  const below = fill("below");
  return {
    above,
    below,
    laid: [...above.bands.toReversed(), ...below.bands],
    edges: { above: above.edge, below: below.edge },
    reach,
  };
}

/**
 * What the first pass finds for the line of a timeline that no length,
 * spacing, margin or elided axis changes (`lineSourceOf`): its band order,
 * the timelines its bands draw (`sourcesOf`), the child lines its children
 * band places, and what its conversion maps, markers, regions and flow
 * control bands draw, their texts measured; and the code points of those
 * texts that the font's advance table does not map, which every drawing
 * measuring them reports.
 */
interface LineSource {
  readonly order: readonly string[];
  readonly sources: readonly Entry[];
  readonly children: readonly Entry[];
  readonly maps: readonly MapSource[];
  readonly markers: MarkersSource;
  readonly regions: RegionsSource;
  readonly flow: FlowSource;
  readonly explicit: ReadonlySet<Facet>;
  /** Its children band, which places `children` (`childrenBand`). */
  readonly childrenBand: PreparedBand;
  /** Its conversion maps band, which holds `maps` (`conversionMapsBand`). */
  readonly mapsBand: PreparedBand;
  readonly unmapped: readonly number[];
}

/** A line's source kept with what it was found under besides its traversal. */
interface KeptLine {
  readonly reading: Scope["reading"];
  readonly metrics: Scope["measure"]["metrics"];
  readonly member: Scope["member"];
  readonly frame: Scope["frame"];
  readonly source: LineSource;
}

/**
 * The sources of the lines of the traversals `traverse` keeps, by line entry:
 * such an entry belongs to one manifest, cascade, root and holder, so its
 * line's source is the same under the same reading of flow control, font
 * metrics, member drawing and frame at every length, spacing and margin.
 */
const keptLines = new WeakMap<Entry, KeptLine>();

/**
 * The code points of `texts`, each measured by `measure`, that the font does
 * not map: those of their points `measure` lists as unmapped, read from what
 * it measured, without reading the font again.
 */
function unmappedIn(measure: TextMeasure, texts: readonly string[]): number[] {
  const unmapped = new Set<number>();
  if (measure.unmapped.size === 0) return [];
  for (const text of texts) {
    for (const point of measure.advances(text).points) {
      const code = point.codePointAt(0) ?? 0;
      if (measure.unmapped.has(code)) unmapped.add(code);
    }
  }
  return [...unmapped];
}

/**
 * The source of the line `line` (`LineSource`), found once for a card that
 * draws no FlowMap's chunks and lies on no elided axis; the code points its
 * texts hold that the font does not map are reported to the scope's text
 * measure either way.
 */
function lineSourceOf(scope: Scope, line: Entry): LineSource {
  const keeps = scope.flow === null && scope.unfolding === null && scope.axis === undefined;
  const { reading, member, frame, measure } = scope;
  if (keeps) {
    const kept = keptLines.get(line);
    if (
      kept !== undefined &&
      kept.reading === reading &&
      kept.metrics === measure.metrics &&
      kept.member === member &&
      kept.frame === frame
    ) {
      for (const point of kept.source.unmapped) measure.unmapped.add(point);
      return kept.source;
    }
  }
  // The texts the bands measure: each code point of theirs the font does not map is one the
  // scope's measure, having measured them, lists.
  const texts: string[] = [];
  const recording: Scope = keeps
    ? {
        ...scope,
        measured: (owner, text) => {
          const measured = scope.measured(owner, text);
          texts.push(measured.clean);
          return measured;
        },
      }
    : scope;
  const sources = sourcesOf(scope, line);
  const children = sources.flatMap((each) =>
    (scope.index.childrenByParent.get(each) ?? []).filter((entry) => entry.line && entry.drawn),
  );
  const maps = mapSources(recording, sources);
  const source: LineSource = {
    order: bandOrderOf(scope.manifest, line.manifest.id),
    sources,
    children,
    maps,
    markers: markersSource(recording, line, sources),
    regions: regionsSource(recording, sources),
    flow: flowSource(recording, line),
    explicit: explicitOf(scope, line),
    childrenBand: childrenBand(children),
    mapsBand: conversionMapsBand(maps),
    unmapped: unmappedIn(measure, texts),
  };
  if (keeps) keptLines.set(line, { reading, metrics: measure.metrics, member, frame, source });
  return source;
}

/**
 * The first pass for the timeline drawn with the line `line` (section 6.4):
 * its band order (core's `bandOrderOf` over the scope's manifest), the side
 * of each band, each band prepared by its module from `sourcesOf` (markers,
 * conversion maps, regions, flow control; the children band from
 * `children`), its markers stacks, regions and segment labels placed by its
 * own first fits alone, the present bands' levels, its maps, its level 0,
 * its own extent and its centred labels. Uses no distance and no other
 * line's layout, so every line of a member drawing can be prepared first;
 * `prepareRow` places the first fits of a row of one band order together.
 */
export function prepareTimeline(scope: Scope, line: Entry): PreparedTimeline {
  const source = lineSourceOf(scope, line);
  const { order, sources, children, explicit } = source;
  const maps = mapMembers(scope, sources, source.maps);
  const stages: Stages = {
    markers: markersBand(scope, line, sources, source.markers),
    regions: regionsBand(scope, sources, scope.over, source.regions),
    zero: levelZero(scope, line),
    children: source.childrenBand,
    conversion_maps: source.mapsBand,
    flow_control: flowControlBand(scope, line, source.flow),
  };
  return assembled(
    { scope, line, order, explicit, children, maps, stages },
    stages.markers.band(tiersOf(stages.markers.stacks)),
    regionsAlone(stages.regions),
    stages.zero.zero(ownTiers(stages.zero)),
  );
}

/**
 * The facets of the bands of the line `line` that are present though they
 * may draw nothing (section 6.4, Empty bands): those shown explicitly
 * (`Entry.explicit`), none when its line is not displayed, which hides its
 * timeline's whole drawing, and its flow control band only on the root of
 * the member drawing, no other timeline's being ever present.
 */
function explicitOf(scope: Scope, line: Entry): ReadonlySet<Facet> {
  if (!line.drawn) return new Set();
  return new Set(
    FACETS.filter(
      (facet) => line.explicit.has(facet) && (facet !== "flow_control" || line === scope.rootEntry),
    ),
  );
}

/**
 * `band` as it lies when `explicit` holds its facet (section 6.4, Empty
 * bands): drawing nothing, it is an empty band, the larger of `Wb` and its
 * own width wide; any other band as it is.
 */
function emptied(scope: Scope, band: PreparedBand, explicit: ReadonlySet<Facet>): PreparedBand {
  return band.elements === 0 && explicit.has(band.facet)
    ? { ...band, width: Math.max(emptyBandWidth(scope.h), band.width) }
    : band;
}

/** What a line's preparation keeps before its first fits are placed. */
interface Unfitted {
  readonly scope: Scope;
  readonly line: Entry;
  readonly order: readonly string[];
  readonly explicit: ReadonlySet<Facet>;
  readonly children: readonly Entry[];
  readonly maps: readonly MapMember[];
  readonly stages: Stages;
}

/**
 * A line prepared from `base` with its markers band, regions band and level 0
 * placed: its present bands' levels (those drawing an element or shown
 * explicitly, or the facets `present` lists in a row of one band order), an
 * empty band at least `Wb` wide (`emptied`), its extent and its centred
 * labels.
 */
function assembled(
  base: Unfitted,
  markers: MarkersBand,
  regions: PreparedBand,
  zero: LevelZero,
  present?: ReadonlySet<Facet>,
): PreparedTimeline {
  const { scope, stages, order, explicit } = base;
  const empty = (band: PreparedBand) => emptied(scope, band, explicit);
  const emptiedMarkers = empty(markers);
  const markersBand: MarkersBand =
    emptiedMarkers === markers ? markers : { ...markers, width: emptiedMarkers.width };
  const bands: Record<Facet, PreparedBand> = {
    children: empty(stages.children),
    conversion_maps: empty(stages.conversion_maps),
    markers: markersBand,
    regions: empty(regions),
    flow_control: empty(stages.flow_control),
  };
  // The facets of its present bands, as bits in facet order: those drawing an element or shown
  // explicitly, or those `present` lists.
  let bits = 0;
  FACETS.forEach((facet, index) => {
    const shown =
      present === undefined ? bands[facet].elements > 0 || explicit.has(facet) : present.has(facet);
    if (shown) bits += 2 ** index;
  });
  const levels = levelsIn(order, bits);
  const extent = extentOf([zero.extents, ...FACETS.map((facet) => bands[facet].extents)]);
  // Level 0's centred labels, then each band's, in facet order.
  let centred = zero.centred;
  for (const facet of FACETS) {
    const own = bands[facet].centred;
    if (own.length > 0) centred = [...centred, ...own];
  }
  return {
    ...base,
    sides: sidesIn(order),
    bands,
    markers: markersBand,
    levels,
    levelZero: zero,
    lineExtent: stages.zero.lineExtent,
    extent,
    centred,
  };
}

/** The sides of each band order (`bandSides`), found once for each order a line's source keeps. */
const sidesOf = new WeakMap<readonly string[], Readonly<Record<Facet, Side>>>();

/** `bandSides` of `order` (`sidesOf`). */
function sidesIn(order: readonly string[]): Readonly<Record<Facet, Side>> {
  const found = sidesOf.get(order);
  if (found !== undefined) return found;
  const sides = bandSides(order);
  sidesOf.set(order, sides);
  return sides;
}

/** The levels of each band order by the facets present (`levelsOf`), the facets written as bits. */
const levelsByOrder = new WeakMap<
  readonly string[],
  Map<number, Readonly<Record<Side, readonly Facet[]>>>
>();

/** `levelsOf` of `order` with the bands whose facets `bits` holds, in facet order (`levelsByOrder`). */
function levelsIn(
  order: readonly string[],
  bits: number,
): Readonly<Record<Side, readonly Facet[]>> {
  let byPresent = levelsByOrder.get(order);
  if (byPresent === undefined) {
    byPresent = new Map();
    levelsByOrder.set(order, byPresent);
  }
  const found = byPresent.get(bits);
  if (found !== undefined) return found;
  const present = new Set(FACETS.filter((_, index) => Math.floor(bits / 2 ** index) % 2 === 1));
  const levels = levelsOf(order, present);
  byPresent.set(bits, levels);
  return levels;
}

/**
 * `wholeExtent` of the first of the extents of `lists`, taken in order, and
 * every one after it: a timeline's own extent from those of its level 0 and
 * its bands.
 */
function extentOf(lists: readonly (readonly Extent[])[]): Extent {
  let first: Extent | undefined;
  let more = false;
  let [a, b] = [0, 0];
  for (const list of lists) {
    for (const extent of list) {
      if (first === undefined) {
        first = extent;
        [a, b] = extent;
        continue;
      }
      more = true;
      a = Math.min(a, extent[0]);
      b = Math.max(b, extent[1]);
    }
  }
  if (first === undefined) throw new Error("a timeline has no extent");
  return more ? [a, b] : first;
}

/**
 * The lines of a row of one band order prepared together (section 6.4, Rows
 * of one band order), `lines` in traversal order, each prepared alone
 * (`prepareTimeline`): the stacks of all their markers bands placed by one
 * first fit into one set of tiers, line after line; the regions of all their
 * regions bands by one tiered first fit, line after line, so that their
 * rows, label tiers and pitches are one, at the largest font size of their
 * drawn labels; the segment labels of their segment lines by one first fit
 * into one set of segment-label tiers, at one `m`, which counts the largest
 * tick reach `k` of their lines on each side; the labels in one tier of either kind (section
 * 6.3) in one priority order across the lines. On each side the band of a facet is present for
 * every line when it is present for one, and the markers and regions bands
 * of each facet are as wide as the widest of them; the children and
 * conversion maps bands take their spans where the row's bands are laid out
 * (`rows.ts`).
 */
export function prepareRow(lines: readonly PreparedTimeline[]): PreparedTimeline[] {
  if (lines.length < 2) return [...lines];
  const slices = <T>(all: readonly T[], counts: readonly number[]): T[][] => {
    let offset = 0;
    return counts.map((count) => {
      const slice = all.slice(offset, offset + count);
      offset += count;
      return slice;
    });
  };
  const markers = tiersOf(lines.flatMap((line) => line.stages.markers.stacks));
  const firsts = slices(
    markers.first,
    lines.map((line) => line.stages.markers.stacks.length),
  );
  const regions = tieredFit(lines.flatMap((line) => line.stages.regions.items));
  const regionCounts = lines.map((line) => line.stages.regions.items.length);
  const [rows, tiers, places] = [
    slices(regions.row, regionCounts),
    slices(regions.tier, regionCounts),
    slices(regions.place, regionCounts),
  ];
  const regionSize = Math.max(
    ...lines.map((line, index) => keptSize(line.stages.regions.sizes, nth(tiers, index))),
  );
  const segmentLines = lines.filter((line) => line.stages.zero.segmentLine);
  const segmentFit = segmentTiers(segmentLines.flatMap((line) => line.stages.zero.labels));
  const segmentTier = slices(
    segmentFit.tier,
    segmentLines.map((line) => line.stages.zero.labels.length),
  );
  const shared = {
    count: segmentFit.count,
    ticks: largestTicks(segmentLines.map((line) => line.stages.zero.ticks)),
    size: Math.max(
      ...segmentLines.map((line, index) =>
        keptSize(
          line.stages.zero.labels.map((label) => label.size),
          nth(segmentTier, index),
        ),
      ),
    ),
  };
  const segmentIndex = new Map(segmentLines.map((line, index) => [line, index]));
  const fitted = lines.map((line, index) => {
    const { zero } = line.stages;
    const segment = segmentIndex.get(line);
    return {
      line,
      markers: line.stages.markers.band({ first: nth(firsts, index), lines: markers.lines }),
      regions: line.stages.regions.band(
        {
          row: nth(rows, index),
          tier: nth(tiers, index),
          tiers: regions.tiers,
          place: nth(places, index),
        },
        regionSize,
      ),
      zero: zero.zero(
        segment !== undefined ? { ...shared, tier: nth(segmentTier, segment) } : ownTiers(zero),
      ),
    };
  });
  const present = new Set(
    fitted.flatMap(({ line, markers: band, regions: band2 }) => {
      const { explicit } = line;
      return FACETS.filter((facet) => {
        const own = facet === "markers" ? band : facet === "regions" ? band2 : line.bands[facet];
        return own.elements > 0 || explicit.has(facet);
      });
    }),
  );
  const widest = (facet: "markers" | "regions") =>
    Math.max(
      ...fitted.map((each) => emptied(each.line.scope, each[facet], each.line.explicit).width),
    );
  const [markersWidth, regionsWidth] = [widest("markers"), widest("regions")];
  return fitted.map(({ line, markers: band, regions: band2, zero }) =>
    assembled(
      line,
      { ...band, width: markersWidth },
      { ...band2, width: regionsWidth },
      zero,
      present,
    ),
  );
}

/**
 * The own start of the children band or the conversion maps band of
 * `prepared`, `facet`, on its side (section 6.4, Where a band lies):
 * `bandOwnStart` at its line; for a children band the larger of that and
 * `pl / 2`, `pl` the pitch of the row its line lies in (`p0` for the root).
 * Defined only for a present band.
 */
export function ownStart(
  prepared: PreparedTimeline,
  slots: Slots | undefined,
  facet: "children" | "conversion_maps",
  spans: JointSpans,
  pl: number,
): number {
  const start = bandOwnStart(bandLineOf(prepared), slots, facet, spans);
  return facet === "children" ? Math.max(start, pl / 2) : start;
}

/**
 * The smallest interval holding `own` and every one of `children`, each end
 * compared exactly (section 6.4, Children): a timeline's own extent from
 * what its line and its bands add, and its extent from its own and its
 * placed children's, once for every line in the first pass (`Fitted.extent`).
 */
export function wholeExtent(own: Extent, children: readonly Extent[]): Extent {
  // `widen` over `children` in order, one bound after the other.
  let [a, b] = own;
  for (const [left, right] of children) {
    a = Math.min(a, left);
    b = Math.max(b, right);
  }
  return children.length === 0 ? own : [a, b];
}

/** `items`, where given, appended to `into`. */
function append<T>(into: T[], items: readonly T[] | undefined): void {
  if (items !== undefined) for (const item of items) into.push(item);
}

/** Merge the typed categories drawn by level zero and each band, each category's parts in order. */
function mergeLineElements(parts: readonly Partial<LineElements>[]): LineElements {
  const merged: { -readonly [K in keyof LineElements]: LineElements[K][number][] } = {
    flowLines: [],
    maps: [],
    regions: [],
    jumps: [],
    forks: [],
    symbols: [],
    line: [],
    boundaries: [],
    wedges: [],
    wedgeLabels: [],
    segmentLabels: [],
    segmentLeaders: [],
    regionLeaders: [],
    jumpLeaders: [],
    stackLeaders: [],
    regionLabels: [],
    jumpLabels: [],
    flowLineLabels: [],
    crossSections: [],
    gapLabels: [],
    markers: [],
  };
  for (const part of parts) {
    append(merged.flowLines, part.flowLines);
    append(merged.maps, part.maps);
    append(merged.regions, part.regions);
    append(merged.jumps, part.jumps);
    append(merged.forks, part.forks);
    append(merged.symbols, part.symbols);
    append(merged.line, part.line);
    append(merged.boundaries, part.boundaries);
    append(merged.wedges, part.wedges);
    append(merged.wedgeLabels, part.wedgeLabels);
    append(merged.segmentLabels, part.segmentLabels);
    append(merged.segmentLeaders, part.segmentLeaders);
    append(merged.regionLeaders, part.regionLeaders);
    append(merged.jumpLeaders, part.jumpLeaders);
    append(merged.stackLeaders, part.stackLeaders);
    append(merged.regionLabels, part.regionLabels);
    append(merged.jumpLabels, part.jumpLabels);
    append(merged.flowLineLabels, part.flowLineLabels);
    append(merged.crossSections, part.crossSections);
    append(merged.gapLabels, part.gapLabels);
    append(merged.markers, part.markers);
  }
  return merged;
}

/**
 * The start of the markers band of `prepared` on its side (section 6.4,
 * Where a band lies), `laid` the present bands of that side in level order,
 * `reach` the line's reach there and `w` its stroke width: the band's own
 * start when it is present, else the start `bandStart` would give it after
 * the present bands its band order lists between the line and it, as an
 * editor's mark at a position no named timestamp holds is drawn
 * (`DrawnAxis.marker`).
 */
function markersStart(
  prepared: PreparedTimeline,
  laid: readonly LaidBand[],
  reach: number,
  w: number,
): number {
  const own = laid.find((band) => band.facet === "markers");
  if (own !== undefined) return own.start;
  const { order, sides, scope } = prepared;
  const line = order.indexOf(LINE);
  const outwards =
    sides.markers === "above" ? order.slice(0, line).reverse() : order.slice(line + 1);
  const nearer = new Set(outwards.slice(0, outwards.indexOf("markers")));
  const before = laid.filter((band) => nearer.has(band.facet)).at(-1);
  return bandStart("markers", before?.edge, reach, w, scope.S);
}

/**
 * The second pass for one timeline, once its children band and its
 * conversion maps band are laid out with those of the other lines of its row
 * (`children`, `undefined` exactly when its band places no child, and
 * `maps`, exactly when it has no slots): its reach by its slots
 * (`reachOf`), each side filled by `fillSide` from its present bands in
 * level order, the children band at `children.start` and `children.width`
 * wide, the conversion maps band at `maps.start` and as wide as its slots
 * make it, or every band where `joint` gives the spans its row found (an
 * empty band's included, section 6.4, Empty bands; in a row of one band
 * order every band's); its outer edges; and its elements once its line's
 * place is known.
 */
export function layoutTimeline(
  prepared: PreparedTimeline,
  children: LaidChildren | undefined,
  maps: LaidMaps | undefined,
  joint?: JointSpans,
): TimelineDrawing {
  const { scope, line, bands } = prepared;
  const slots = maps?.slots;
  const w = line.style["stroke-width"];
  const spans: JointSpans = joint ?? {
    ...(children === undefined
      ? {}
      : { children: { start: children.start, width: children.width } }),
    ...(maps === undefined
      ? {}
      : { conversion_maps: { start: maps.start, width: maps.slots.width } }),
  };
  const bandLine = bandLineOf(prepared);
  const { above, below, laid, edges, reach } = placeBands(bandLine, slots, spans);

  const descendants = descendantsOf(scope, line, children);

  const elements = (place: LinePlace): LineElements => {
    const at = linePosition(scope, line.start, place);
    // The card's span, from its top to its bottom, that every cross-section line crosses
    // (section 6.6), and where the markers band starts, present or not.
    const span = [place.top, place.bottom] as const;
    const side = prepared.sides.markers;
    const start = markersStart(prepared, (side === "above" ? above : below).bands, reach[side], w);
    const parts = [
      prepared.levelZero.draw(at, againstOf(bandLine, slots, "above")),
      ...laid.map((band) =>
        band.facet === "conversion_maps" && slots !== undefined
          ? drawMaps(prepared.maps, slots, band.start, band.side, at)
          : bands[band.facet].draw(band.start, band.side, at),
      ),
      {
        crossSections: prepared.markers.crossSections(at, start, side, span),
        gapLabels: [...prepared.markers.elisionLabels()],
      },
    ];
    const merged = mergeLineElements(parts);
    const [drawnLine] = merged.line;
    if (drawnLine === undefined) return merged;
    // Where a wedge and a cross-section line of the line lie, drawn by the code that draws a
    // named timestamp's, at the abscissa 0.
    const { unnamed } = prepared.markers;
    const wedge = wedgeElement(drawnLine.address, unnamed.wedge, 0, at, side, start, w);
    const rotation = wedge.style.rotation ?? 0;
    const distances = gapOf(0, rotation, start + w / 2, shown(wedge.style), null);
    const gap =
      distances === null
        ? null
        : (() => {
            const [first, second] = distances.map((distance) => at.yAt(side, distance));
            return { y1: Math.min(first ?? 0, second ?? 0), y2: Math.max(first ?? 0, second ?? 0) };
          })();
    const marker = {
      wedge: { yt: wedge.yt, corners: wedge.corners, style: wedge.style },
      crossSection: { span: { y1: span[0], y2: span[1] }, gap, style: unnamed.crossSection },
      descendants,
    };
    const timestamps = prepared.markers.timestamps(at, span);
    const entries = drawnEntries(scope, line);
    if (entries.length !== merged.line.length) {
      throw new Error("a line draws one element for each entry it draws");
    }
    if (merged.line.length === 1) {
      return { ...merged, markers: [{ line: drawnLine, entry: line, marker, timestamps }] };
    }
    // A root drawn once in each piece of a switched frame (section 8.10): each piece holds the
    // timestamps over it, each in the first piece that reaches its abscissa.
    const taken = new Set<AxisTimestamp>();
    const markers = merged.line.map((element, index): LineMarker => {
      const own = timestamps.filter(
        (item) => !taken.has(item) && element.xs <= item.x && item.x <= element.xe,
      );
      for (const item of own) taken.add(item);
      return { line: element, entry: nth(entries, index), marker, timestamps: own };
    });
    return { ...merged, markers };
  };

  return {
    prepared,
    bands: laid,
    edges,
    children,
    reach,
    elements,
  };
}

/**
 * The IDs of the lines below each line at any depth in traversal order, by
 * its entry: what its children band places follows from its preparation's
 * children, which no length changes.
 */
const keptDescendants = new WeakMap<Entry, readonly string[]>();

/** The IDs of the lines `children`, the children band of `line`, holds at any depth, in traversal order. */
function descendantsOf(
  scope: Scope,
  line: Entry,
  children: LaidChildren | undefined,
): readonly string[] {
  const found = keptDescendants.get(line);
  if (found !== undefined) return found;
  const descendants = linesIn(children)
    .sort(scope.byTraversal)
    .map((entry) => entry.manifest.id);
  keptDescendants.set(line, descendants);
  return descendants;
}

/**
 * The lines a children band laid out as `laid` holds at any depth: its
 * children, each followed by the lines its own children band holds; every
 * one displayed (a child that is not is not placed, section 6.4, Children).
 */
function linesIn(laid: LaidChildren | undefined): Entry[] {
  return (laid?.children ?? []).flatMap(({ drawing }) => [
    drawing.prepared.line,
    ...linesIn(drawing.children),
  ]);
}

/**
 * A line of `scope` starting at `start` on the root's axis, placed at
 * `place` (sections 3.2, 3.3 and 6.4): what its bands and its level 0 draw
 * from, a timeline's own line or an ancestor line (section 8.3, Bands)
 * alike.
 */
export function linePosition(scope: Scope, start: Real, place: LinePlace): LinePosition {
  const { x0, y, top, Hc } = place;
  const elided = scope.axis;
  // The card margin `V` above the first row and below the last, inside the padding, counted from
  // the drawing's top.
  const near = top + (P + scope.V);
  const far = top + (Hc - P - scope.V);
  // On an elided axis a position lies `D` further left, an open root end `D` short of `x0 + L`,
  // a seam at it counted on the side facing the protected span (section 3.2).
  const axis: Pick<LinePosition, "x" | "xAfter" | "xEnd" | "gap" | "cuts"> =
    elided === undefined
      ? {
          x: (value) => x0 + scope.relativeX(value),
          xAfter: (value) => x0 + scope.relativeX(value),
          xEnd: (entry) => x0 + scope.relativeEnd(entry),
          gap: () => undefined,
          cuts: () => [],
        }
      : {
          // What lies at the line's own start lies on the run right of a seam there (section 8.8).
          x: (value) =>
            x0 + (compareReal(value, start) === 0 ? elided.startAt(value) : elided.relative(value)),
          xAfter: (value) => x0 + elided.startAt(value),
          xEnd: (entry) =>
            x0 + (entry.rootEnd ? elided.endAt(entry.end) : elided.relative(entry.end)),
          gap: (value) => {
            const gap = elided.gapOf(value);
            if (gap !== undefined) return [x0 + gap.left, x0 + gap.right];
            const run = elided.runGapOf(value);
            return run === undefined ? undefined : [x0 + run, x0 + run];
          },
          cuts: (start, end) =>
            elided.gaps
              .filter((gap) => elided.crosses(gap, start, end))
              .map((gap): Cut => [x0 + gap.left, x0 + gap.right]),
        };
  return {
    x0,
    ...axis,
    y,
    yAt: (side, outwards) => (side === "above" ? y - outwards : y + outwards),
    beyond: (side, ordinate, labelSize) =>
      side === "above" ? ordinate - scope.d(labelSize) : ordinate + scope.a(labelSize),
    // The breaks, section breaks and barlines, drawn by the root's band alone, run to the card
    // margin of the opposite side, inside the padding, counted from the drawing's top.
    flowLineEnd: (side) => (side === "below" ? near : far),
  };
}
