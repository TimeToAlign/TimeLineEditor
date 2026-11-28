/**
 * Ancestor lines and the ancestor bands of a member that is a child timeline
 * (`docs/drawing.md` in TimeToShare, section 8.3).
 */

import {
  bandOrderOf,
  type ElementAddress,
  type Facet,
  idAddress,
  LINE,
  type NamedTimestamp,
  partAddress,
  type TimelineManifest,
} from "@timetoalign/tilie-core";
import { bandKey, cardStamps, type ElementKey, elementKey } from "@timetoalign/tilie-core/drawing";
import { compareReal, type Real } from "@timetoalign/tilie-core/numbers";
import {
  bandSides,
  bandStart,
  type Centred,
  fillSide,
  type LaidBand,
  type LineElements,
  levelsOf,
  opposite,
  type PreparedBand,
  type Side,
} from "./bands.ts";
import type { AxisTimestamp, AxisWedge } from "./boxes.ts";
import type { Style } from "./cascade.ts";
import type {
  LineElement,
  LineEnd,
  MarkerElement,
  TextElement,
  VerticalLineElement,
} from "./elements.ts";
import {
  conversionMapsBand,
  drawMaps,
  type MapMember,
  mapMembers,
  type Slots,
  slotsOver,
} from "./maps.ts";
import {
  crossSectionElement,
  fadedStyle,
  markReach,
  rotatedStyle,
  type StampLabel,
  stampLabels,
} from "./markers.ts";
import { centredLabel, type NameItem, nameOf } from "./names.ts";
import { add, coordinateValue, lengthValue, negate, zero } from "./numbers.ts";
import { regionsAlone, regionsBand } from "./regions.ts";
import { wedgeCorners } from "./rotation.ts";
import { type Carried, carried, cut, gapOf, type Span, tiersOf } from "./stacks.ts";
import { type LinePlace, linePosition } from "./timeline.ts";
import {
  type Entry,
  endOf,
  type Holder,
  known,
  maxSize,
  nth,
  rootPieces,
  rowPitch,
  type Scope,
  type Styled,
  shown,
} from "./traversal.ts";

/**
 * A stack on an ancestor line (section 8.3): a named timestamp's coordinate
 * there, its primary one when the timestamp is the ancestor's own, else a
 * secondary one; with its wedge where drawn, its `rotation`, its drawn
 * labels and, for a primary coordinate, its cross-section line where drawn.
 */
interface AncestorStack {
  /** The timestamp's ID. */
  readonly id: string;
  /** It marks the ancestor's own timestamp's primary coordinate. */
  readonly primary: boolean;
  /** Its position on the member's axis. */
  readonly at: Real;
  /** Its abscissa from the member's start `x0` at full scale, unturned: `L × u`, which its first fit reads. */
  readonly x: number;
  readonly wedge: Styled | undefined;
  readonly rotation: number;
  readonly labels: readonly StampLabel[];
  readonly line: Styled | undefined;
}

/**
 * An ancestor drawn as a line beside the member, on the side opposite to where its own band order
 * puts its children band.
 */
interface AncestorLine {
  readonly timeline: TimelineManifest;
  /** The side of the member's line it lies on: opposite to its own children band's side. */
  readonly side: Side;
  readonly address: ElementAddress;
  readonly style: Style;
  /**
   * The style of a wedge held by it that no named timestamp holds (`Cascade.resolveUnaddressed`),
   * its `rotation` read: the mark an editor shows at a position on it.
   */
  readonly unnamed: Style;
  readonly name: Styled;
  /** It runs on to the left: `ts < 0`. */
  readonly left: boolean;
  /** It runs on to the right: its length or the member's is not known, or `te > λ`. */
  readonly right: boolean;
  /** Its end `te` on the member's axis where it does not run on. */
  readonly te: Real;
  /** How it ends where it does not run on. */
  readonly end: LineEnd;
  /** Its key, which holds its timestamps and their cross-section lines. */
  readonly key: ElementKey;
  /** Its start `ts` and its end `te` on the member's axis, null where its length is not known. */
  readonly start: Real;
  readonly finish: Real | null;
  /**
   * Its stacks in the order of its first fit (section 8.3): its own named timestamps within the
   * member's span, in canonical order, then the
   * secondary coordinates on it, in canonical order of their timestamps; each drawing a wedge or
   * a label.
   */
  readonly stacks: readonly AncestorStack[];
  /** The first line of each of `stacks` holding a label, by stack. */
  readonly first: ReadonlyMap<AncestorStack, number>;
  /** The lines its tiers hold together. */
  readonly lines: number;
  /** The largest font size of its stacks' labels, 9 without one. */
  readonly size: number;
  /** Its regions band and conversion maps band laid out at its line, with the room of its stacks. */
  readonly bands: LineBands;
}

/**
 * The two bands of `Aj` an ancestor line holds (section 8.3, Bands), laid
 * out at its line as the one line of its row: its regions band and its
 * conversion maps band, each drawing `Aj`'s own regions or maps over its
 * part of the line's stretch, and the room of its named timestamps, which
 * stands for a markers band next to the line on its outer side.
 */
interface LineBands {
  /**
   * The drawings of `Aj` they draw from, each over the line's stretch: one on a card drawn as
   * written; on a carried card of a switched frame (section 8.10), one in every stretch piece the
   * stretch reaches into, over its part there.
   */
  readonly sources: readonly Entry[];
  /** The regions band, by its own first fit over the clipped stretches. */
  readonly regions: PreparedBand;
  /** The maps of the conversion maps band in the order they are taken, with their slots. */
  readonly maps: readonly MapMember[];
  readonly slots: Slots | undefined;
  /**
   * The present bands, top to bottom, the room of the named timestamps among them as the markers
   * band it stands for, which draws nothing of its own (its stacks are the line's).
   */
  readonly laid: readonly LaidBand[];
  /** The outer edge of each side: that of its outermost present band, else 0. */
  readonly edges: Readonly<Record<Side, number>>;
}

/** The drawn ancestor lines, from the root A1 down to the parent Ak, at the member's scale. */
export function ancestorLines(scope: Scope): AncestorLine[] {
  const { manifest, member, root, rootEntry, cascade, textOf, measured } = scope;
  // The member's length or reach as written: `λ` of section 8.3 on a carried card too.
  const lambda = rootEntry.written.end;
  const ancestors = member.ancestors.map((ancestor, index) => {
    const timeline = ancestor.timeline;
    let below: Real = coordinateValue(ancestor.offset, timeline.number_type);
    for (const next of member.ancestors.slice(index + 1)) {
      below = add(below, coordinateValue(next.offset, next.timeline.number_type));
    }
    const start = negate(below);
    const length = lengthValue(timeline);
    const end = length === null ? null : add(start, length);
    const key = elementKey("ancestor", idAddress(timeline.id), timeline, rootEntry.key);
    const style = cascade.resolve(key, rootEntry.style);
    const line = { key, style };
    const unnamedKey = elementKey("wedge", idAddress(timeline.id), timeline, key);
    // Its children band's side in its own completed band order (core's `bandOrderOf`).
    const children = bandSides(bandOrderOf(manifest, timeline.id)).children;
    return {
      timeline,
      side: children === "above" ? ("below" as const) : ("above" as const),
      address: idAddress(timeline.id),
      style,
      unnamed: rotatedStyle(cascade.resolveUnaddressed(unnamedKey, style)),
      name: textOf(line, "name"),
      left: compareReal(start, zero(root.number_type)) < 0,
      // Where either end is not known, the line never claims the ancestor ends with the member.
      right: end === null || lengthValue(root) === null || compareReal(end, lambda) > 0,
      te: end ?? lambda,
      end: endOf(timeline, index === 0),
      key,
      start,
      finish: end,
    };
  });
  const card = cardStamps(manifest, member, scope.frame);
  const origin = negate(card.window[0]);
  return ancestors
    .filter((ancestor) => shown(ancestor.style))
    .map((ancestor) => {
      const { timeline, start, key, style } = ancestor;
      // A label of a stack of `timestamp` at `at` on the member's axis, read on the ancestor's: a
      // secondary coordinate's `secondary.value`, as core's `cardStamps` writes it in the
      // ancestor's number type; one without a value (section 6.6) draws no coordinate label and
      // its wedge faded.
      const stampStack = (
        timestamp: NamedTimestamp,
        at: Real,
        secondary: { readonly value: Real | null } | undefined,
      ) => {
        const primary = secondary === undefined;
        const address = idAddress(timestamp.id);
        const coordinates = primary ? ("primary" as const) : ("secondary" as const);
        const lists = (word: (typeof timestamp.display)[number]) =>
          timestamp.display.includes(word);
        const keyed = (type: "wedge" | "label", where: ElementAddress) => ({
          ...elementKey(type, where, timeline, key),
          coordinates,
        });
        const own = secondary === undefined ? add(at, negate(start)) : secondary.value;
        const labels = stampLabels(
          timestamp,
          timeline,
          own,
          (word) => scope.styled(keyed("label", partAddress(address, word)), style),
          measured,
        );
        const wedge = scope.styled(keyed("wedge", address), style);
        const rotated = rotatedStyle(wedge.style);
        const turned = { ...wedge, style: own === null ? fadedStyle(rotated) : rotated };
        const line = scope.styled(
          elementKey("cross_section", partAddress(address, "line"), timeline, key),
          style,
        );
        return {
          id: timestamp.id,
          primary,
          at,
          x: scope.relativeX(at),
          wedge: lists("wedge") && shown(wedge.style) ? turned : undefined,
          rotation: turned.style.rotation ?? 0,
          labels,
          line: primary && lists("cross_section") && shown(line.style) ? line : undefined,
        };
      };
      const own = card.stamps
        .filter(
          ({ timestamp, source }) => source === "ancestor" && timestamp.timeline === timeline.id,
        )
        .map(({ timestamp, position }) => stampStack(timestamp, add(position, origin), undefined));
      // A hidden secondary coordinate takes no room.
      const secondary = (card.secondaries.get(timeline.id) ?? [])
        .map(({ timestamp, position, value }) =>
          stampStack(timestamp, add(position, origin), { value }),
        )
        .filter((stack) => stack.wedge !== undefined || stack.labels.length > 0);
      const stacks = playedStacks(scope, [...own, ...secondary]);
      const labelled = stacks.filter((stack) => stack.labels.length > 0);
      const widest = (stack: AncestorStack) =>
        Math.max(...stack.labels.map((label) => label.width));
      const tiers = tiersOf(
        labelled.map((stack) => ({ x: stack.x, lines: stack.labels.length, width: widest(stack) })),
      );
      const size = maxSize(labelled.flatMap((stack) => stack.labels));
      const drawing = stacks.some((stack) => stack.wedge !== undefined || stack.labels.length > 0);
      const room = drawing
        ? markReach(scope, ancestor.style["stroke-width"], tiers.lines, size)
        : undefined;
      return {
        ...ancestor,
        stacks,
        first: new Map(labelled.map((stack, index) => [stack, nth(tiers.first, index)])),
        lines: tiers.lines,
        size,
        bands: lineBands(scope, ancestor, room),
      };
    });
}

/**
 * The two bands of the ancestor `line` laid out at its line (section 8.3,
 * Bands), `room` the width of the room of its named timestamps where a
 * wedge or a label of one is drawn on it. Its stretch runs over the
 * member's axis from 0 to its end `te` where that is less than `λ`, else
 * to `λ`. Its regions band draws, by one first fit (section 6.4, Regions),
 * each of `Aj`'s regions that meets the stretch, `max(s, 0) < min(e, λA)`
 * or `s = e` within it, `s` and `e` the smaller and the larger of its
 * start and end plus `ts`, compared exactly, over `[max(s, 0), min(e,
 * λA)]`; its conversion maps band each of `Aj`'s maps over the whole
 * stretch, in slots of its own. Only `Aj`'s own regions and maps: nothing a
 * segment without a line joins to its bands. The band order is `Aj`'s
 * (core's `bandOrderOf`) reduced to `line`, `regions` and
 * `conversion_maps`, with the room as a markers band next to `line` on the
 * outer side; a band is present only where it draws an element, never shown
 * explicitly. The line reaches out by its map stack alone (section 6.4,
 * Level 0), and each side is filled as a timeline's own (`fillSide`).
 */
function lineBands(
  scope: Scope,
  line: Pick<AncestorLine, "timeline" | "side" | "style" | "key" | "start" | "te">,
  room: number | undefined,
): LineBands {
  const { manifest, cascade, rootEntry, root, unfolding, S } = scope;
  const { timeline, side: outer, style, key, start: ts } = line;
  const origin = zero(root.number_type);
  const lambda = rootEntry.written.end;
  const short = compareReal(line.te, lambda) < 0;
  const reach = short ? line.te : lambda;
  const holder = (facet: Facet): Holder => {
    const own = bandKey(timeline.id, facet, key);
    return { key: own, style: cascade.resolve(own, style) };
  };
  // The three bands an ancestor line does not hold are never drawn there.
  const absent = (facet: Facet): Holder => ({
    key: bandKey(timeline.id, facet, key),
    style: { ...style, display: "none" },
  });
  const bands = {
    children: absent("children"),
    conversion_maps: holder("conversion_maps"),
    markers: absent("markers"),
    regions: holder("regions"),
    flow_control: absent("flow_control"),
  };
  const pieces = unfolding === null ? [rootEntry] : rootPieces(scope);
  const sources = pieces.flatMap((piece): Entry[] => {
    const span = scope.over(piece, origin, reach);
    if (span === undefined) return [];
    return [
      {
        ...piece,
        manifest: timeline,
        key,
        style,
        bands,
        explicit: new Set(),
        start: span.start,
        end: span.end,
        open: false,
        // Not short of the member's end on a card drawn as written, it ends where the line does.
        rootEnd: unfolding === null && !short,
        line: false,
      },
    ];
  });
  // A region of `Aj` at `[start, end]` of its own axis, on the member's axis clipped to the
  // stretch, then played in the source's piece as every element of the card is.
  const over = (source: Entry, start: Real, end: Real) => {
    const [low, high] = compareReal(start, end) <= 0 ? [start, end] : [end, start];
    const s = add(low, ts);
    const e = add(high, ts);
    const from = compareReal(s, origin) < 0 ? origin : s;
    const to = compareReal(e, reach) > 0 ? reach : e;
    const point =
      compareReal(s, e) === 0 && compareReal(s, origin) >= 0 && compareReal(s, reach) <= 0;
    return compareReal(from, to) < 0 || point ? scope.over(source, from, to) : undefined;
  };
  const regions = regionsAlone(regionsBand(scope, sources, over));
  const maps = mapMembers(scope, sources);
  const order = bandOrderOf(manifest, timeline.id).filter(
    (entry) => entry === LINE || entry === "regions" || entry === "conversion_maps",
  );
  const at = order.indexOf(LINE);
  const reduced =
    outer === "below"
      ? [...order.slice(0, at + 1), "markers", ...order.slice(at + 1)]
      : [...order.slice(0, at), "markers", ...order.slice(at)];
  const present = new Set<Facet>([
    ...(room === undefined ? [] : ["markers" as const]),
    ...(regions.elements > 0 ? ["regions" as const] : []),
    ...(maps.length > 0 ? ["conversion_maps" as const] : []),
  ]);
  const levels = levelsOf(reduced, present);
  const w = style["stroke-width"];
  const sides = bandSides(reduced);
  const mapsSide = sides.conversion_maps;
  const mapsLevel = levels[mapsSide].indexOf("conversion_maps") + 1;
  const slots =
    maps.length === 0
      ? undefined
      : slotsOver(mapsSide, mapsSide === "above" ? mapsLevel : -mapsLevel, sources, maps, w);
  const lineReach = (side: Side) =>
    levels[side][0] === "conversion_maps" && slots !== undefined ? slots.width : 0;
  const prepared: Readonly<Partial<Record<Facet, PreparedBand>>> = {
    markers: {
      facet: "markers",
      elements: room === undefined ? 0 : 1,
      width: room ?? 0,
      extents: [],
      centred: [],
      draw: () => ({}),
    },
    regions,
    conversion_maps: conversionMapsBand(maps),
  };
  const bandOf = (facet: Facet) => {
    const band = prepared[facet];
    if (band === undefined) throw new Error(`an ancestor line has no ${facet} band`);
    return band;
  };
  // The conversion maps band starts after the bands nearer the line on its side (section 6.4,
  // Where a band lies), as wide as its slots make it.
  const lower = levels[mapsSide].slice(0, mapsLevel - 1);
  const before = fillSide(mapsSide, lower.map(bandOf), lineReach(mapsSide), S, w, {});
  const spans =
    slots === undefined
      ? {}
      : {
          conversion_maps: {
            start: bandStart(
              "conversion_maps",
              lower.length === 0 ? undefined : before.edge,
              lineReach(mapsSide),
              w,
              S,
            ),
            width: slots.width,
          },
        };
  const fill = (side: Side) =>
    fillSide(side, levels[side].map(bandOf), lineReach(side), S, w, spans);
  const above = fill("above");
  const below = fill("below");
  return {
    sources,
    regions,
    maps,
    slots,
    laid: [...above.bands.toReversed(), ...below.bands],
    edges: { above: above.edge, below: below.edge },
  };
}

/**
 * The stacks `stacks` of an ancestor line at their drawn positions: as they
 * are on a card drawn as written; on a carried card of a switched frame
 * (section 8.10), each at every played position of its position, piece by
 * piece in the order of the pieces, and within a piece in their order, its
 * labels keeping the written coordinate.
 */
function playedStacks(scope: Scope, stacks: readonly AncestorStack[]): AncestorStack[] {
  if (scope.unfolding === null) return [...stacks];
  return rootPieces(scope).flatMap((piece) =>
    stacks.flatMap((stack) => {
      const at = scope.at(piece, stack.at);
      return at === undefined ? [] : [{ ...stack, at, x: scope.relativeX(at) }];
    }),
  );
}

/** Where the wedge of `stack` carries its labels on an ancestor line of stroke width `w`, `c` 0. */
function carriedOn(ancestor: AncestorLine, stack: AncestorStack, h: number): Carried | undefined {
  const n1 = ancestor.first.get(stack);
  if (n1 === undefined) return undefined;
  const W = Math.max(...stack.labels.map((label) => label.width));
  const w = ancestor.style["stroke-width"];
  return carried(stack.rotation, w / 2, n1, stack.labels.length, W, h);
}

/** The drawn centred labels of the ancestor lines (section 6.7), each with its carry. */
export function ancestorCentred(scope: Scope, ancestors: readonly AncestorLine[]): Centred[] {
  return ancestors.flatMap((ancestor) => [
    ...ancestor.stacks.flatMap((stack) => {
      const x = scope.drawnX(stack.at);
      if (x === undefined) return [];
      const v = carriedOn(ancestor, stack, scope.h(ancestor.size))?.vx ?? 0;
      return stack.labels.map((label) => ({ width: label.width, x, v }));
    }),
    // The labels of its regions (section 8.5, its names).
    ...ancestor.bands.regions.centred,
  ]);
}

/** The ancestor bands laid out: where each ancestor's line lies, and each side's outer edge. */
export interface AncestorBands {
  /** The distance of each drawn ancestor's line from the root's line, outwards on its side, from A1. */
  readonly distances: readonly number[];
  /**
   * The outer edge of each side: the outer edge of its ancestor band where it has one, else the
   * outer edge `Ea` or `Eb` of the root's side.
   */
  readonly edges: Readonly<Record<Side, number>>;
  /** The distance of the outermost ancestor line on each side that has an ancestor band. */
  readonly outermost: Readonly<Partial<Record<Side, number>>>;
  /** The number of ancestor bands: 0, 1 or 2. */
  readonly count: number;
}

/**
 * The ancestor bands (section 8.3), one on each side holding an ancestor line, each the outermost
 * band of its side. On a side whose outer edge is `E` (`Ea` above, `Eb` below), the band starts at
 * `c0 = max(p0 / 2, max(E, wm / 2) + S)`, `S` the card spacing and `wm` the stroke width of the
 * member's line, or 0 when that line is not displayed (section 6.5), and holds one row per drawn
 * ancestor line of that side, the nearest first, each with the pitch `q` of its name's font size,
 * an inner half `ir`, the larger of `q / 2` and the outer edge of its line's inner side, and an
 * outer half `or`, the larger of `q / 2` and the outer edge of its outer side, the side away from
 * the member, which the room of its named timestamps and its bands reach (`LineBands`). Row 1 lies at `c0
 * + i1`, row `r + 1` the distance `Δr = or + i(r + 1)` beyond row `r`; on the side of the root's
 * ancestor line where its ancestor card is drawn, `Δr = max(dr, or + i(r + 1))`, `dr` the
 * distance of the two rows' ancestors' lines in the root's drawing alone, `aligned` holding their
 * ordinates there by timeline ID. The band is `i1 + Δ1 + … + Δ(C − 1) + oC` wide. A side without
 * a drawn ancestor line has no band, and its edge stays `E`.
 */
export function ancestorBands(
  scope: Scope,
  ancestors: readonly AncestorLine[],
  p0: number,
  edges: Readonly<Record<Side, number>>,
  aligned: ReadonlyMap<string, number> | undefined,
): AncestorBands {
  const { rootEntry, S } = scope;
  const wm = rootEntry.drawn ? rootEntry.style["stroke-width"] : 0;
  const distances = new Map<AncestorLine, number>();
  const rootSide = ancestors.find(
    (ancestor) => ancestor.timeline.id === scope.member.ancestors[0]?.timeline.id,
  )?.side;
  const side = (which: Side): { edge: number; outermost: number | undefined } => {
    const E = edges[which];
    // One row per drawn ancestor line of the side, the nearest first.
    const nearestFirst = ancestors.filter((ancestor) => ancestor.side === which).reverse();
    if (nearestFirst.length === 0) return { edge: E, outermost: undefined };
    // A row's halves: half its pitch, or the outer edge of its line's side where that is larger.
    const rows = nearestFirst.map((ancestor) => {
      const q = rowPitch(scope, ancestor.name.style["font-size"]);
      const { edges: lineEdges } = ancestor.bands;
      return {
        inner: Math.max(q / 2, lineEdges[opposite(ancestor.side)]),
        outer: Math.max(q / 2, lineEdges[ancestor.side]),
      };
    });
    const ordinates = which === rootSide ? aligned : undefined;
    const c0 = Math.max(p0 / 2, Math.max(E, wm / 2) + S);
    const first = nth(rows, 0);
    let width = first.inner;
    let line = c0 + first.inner;
    distances.set(nth(nearestFirst, 0), line);
    for (let index = 1; index < rows.length; index += 1) {
      const own = nth(rows, index - 1).outer + nth(rows, index).inner;
      const near = ordinates?.get(nth(nearestFirst, index - 1).timeline.id);
      const far = ordinates?.get(nth(nearestFirst, index).timeline.id);
      const delta =
        near === undefined || far === undefined
          ? own
          : Math.max(Math.max(near, far) - Math.min(near, far), own);
      width = width + delta;
      line = line + delta;
      distances.set(nth(nearestFirst, index), line);
    }
    width = width + nth(rows, rows.length - 1).outer;
    return { edge: c0 + width, outermost: line };
  };
  const above = side("above");
  const below = side("below");
  return {
    distances: ancestors.map((ancestor) => known(distances, ancestor)),
    edges: { above: above.edge, below: below.edge },
    outermost: {
      ...(above.outermost === undefined ? {} : { above: above.outermost }),
      ...(below.outermost === undefined ? {} : { below: below.outermost }),
    },
    count: (above.outermost === undefined ? 0 : 1) + (below.outermost === undefined ? 0 : 1),
  };
}

/**
 * What the two bands of each drawn ancestor line draw (section 8.3, Bands),
 * from A1 to Ak, the line of ancestor `index` placed at its ordinate in the
 * card placed as `place` (the root's line's place): its maps, in the slots
 * of its conversion maps band, and its regions with their labels and
 * leaders, each band from its start on its side, drawn by the code that
 * draws a timeline's own bands, at the member's scale on the card's axis.
 */
export function ancestorBandElements(
  scope: Scope,
  ancestors: readonly AncestorLine[],
  bands: AncestorBands,
  place: LinePlace,
): Pick<LineElements, "maps" | "regions" | "regionLabels" | "regionLeaders">[] {
  return ancestors.map((ancestor, index) => {
    const y = ancestorY(bands, index, ancestor.side, place.y);
    const at = linePosition(scope, scope.rootEntry.start, { ...place, y });
    const { laid, regions, maps, slots } = ancestor.bands;
    const parts = laid.map((band): Partial<LineElements> => {
      if (band.facet === "regions") return regions.draw(band.start, band.side, at);
      if (band.facet === "conversion_maps" && slots !== undefined) {
        return drawMaps(maps, slots, band.start, band.side, at);
      }
      return {};
    });
    return {
      maps: parts.flatMap((part) => part.maps ?? []),
      regions: parts.flatMap((part) => part.regions ?? []),
      regionLabels: parts.flatMap((part) => part.regionLabels ?? []),
      regionLeaders: parts.flatMap((part) => part.regionLeaders ?? []),
    };
  });
}

/** The ancestors' names, from A1 to Ak, each its own row of the name column. */
export const ancestorNames = (ancestors: readonly AncestorLine[]): NameItem[] =>
  ancestors.map((ancestor) => ({ name: ancestor.name, text: nameOf(ancestor.timeline) }));

/** The ordinate of drawn ancestor `index` (from A1) lying on `side`, `yRoot` the root's line. */
export const ancestorY = (
  bands: AncestorBands,
  index: number,
  side: Side,
  yRoot: number,
): number =>
  side === "above" ? yRoot - nth(bands.distances, index) : yRoot + nth(bands.distances, index);

/** The stroke widths of the drawn ancestor lines that run on to the left. */
export const chevrons = (ancestors: readonly AncestorLine[]): number[] =>
  ancestors.filter((ancestor) => ancestor.left).map((ancestor) => ancestor.style["stroke-width"]);

/**
 * One drawing of an ancestor line: its element and, on a carried card of a
 * switched frame (section 8.10), the stretch of the ancestor's own axis it
 * draws, from the coordinate at its drawn start `xStart` to that at its drawn
 * end `xEnd` (null where the end is not known), the abscissas without its
 * chevrons; null on a card drawn as written, whose axes read the line whole.
 */
export interface AncestorPiece {
  readonly element: LineElement;
  readonly axis: {
    readonly xStart: number;
    readonly xEnd: number;
    readonly start: Real;
    readonly end: Real | null;
    readonly drawnEnd: Real;
  } | null;
}

/**
 * The ancestor lines, from A1 to Ak, each running on in chevrons or ending at the member's ends,
 * `x0 + L'` with `L' = L − DG` the drawn length of its frame's members (section 8.2); on the
 * frame's elided axis, an end short of the member's lying in a gap ends at the gap's left edge
 * without its mark, and each is cut at every gap it crosses (section 6.6, Elisions). Each is one
 * drawing; on a carried card of a switched frame (section 8.10) one in every stretch piece its
 * stretch of the member's axis, 0 to `te` or `λ`, reaches into, its start and end, chevrons
 * included, kept only where they lie in that piece and placed at their played x.
 */
export function ancestorLineElements(
  scope: Scope,
  ancestors: readonly AncestorLine[],
  bands: AncestorBands,
  x0: number,
  yRoot: number,
): AncestorPiece[][] {
  const { L, axis, unfolding, rootEntry, root } = scope;
  const lambda = rootEntry.written.end;
  const drawn = L - (axis?.total ?? 0);
  return ancestors.map((ancestor, index): AncestorPiece[] => {
    const w = ancestor.style["stroke-width"];
    // Short of the member's end (`te < λ`), the line ends at `x(te)` with its own end.
    const short = compareReal(ancestor.te, lambda) < 0;
    const y = ancestorY(bands, index, ancestor.side, yRoot);
    const line = { type: "ancestor", address: ancestor.address, style: ancestor.style, y } as const;
    if (unfolding !== null) {
      // The member's start on the ancestor's axis, and the stretch of the member's axis drawn.
      const below = negate(ancestor.start);
      const reach = short ? ancestor.te : lambda;
      const own = (value: Real) => add(below, value);
      return rootPieces(scope).flatMap((piece): AncestorPiece[] => {
        const span = scope.over(piece, zero(root.number_type), reach);
        const stretch = piece.piece;
        if (span === undefined || stretch === null) return [];
        const xStart = x0 + scope.relativeX(span.start);
        const xEnd = x0 + scope.relativeX(span.end);
        const opening = !span.startCut;
        const closing = !span.endCut;
        const end = closing
          ? short
            ? lengthValue(ancestor.timeline)
            : lengthValue(root) === null
              ? null
              : own(lambda)
          : own(unfolding.uncarry(stretch.b));
        const element: LineElement = {
          ...line,
          xs: opening && ancestor.left ? xStart - 4 * w : xStart,
          xe: closing && ancestor.right ? xEnd + 4 * w : xEnd,
          start: !opening ? "none" : ancestor.left ? "chevrons" : "circle",
          end: !closing ? "none" : ancestor.right ? "chevrons" : ancestor.end,
          cuts: [],
        };
        return [
          {
            element,
            axis: {
              xStart,
              xEnd,
              start: opening ? below : own(unfolding.uncarry(stretch.a)),
              end,
              drawnEnd: end ?? own(reach),
            },
          },
        ];
      });
    }
    const inGap = short ? axis?.gapOf(ancestor.te) : undefined;
    const end =
      inGap !== undefined
        ? x0 + inGap.left
        : short
          ? x0 + (axis === undefined ? scope.relativeX(ancestor.te) : axis.relative(ancestor.te))
          : x0 + drawn;
    const element: LineElement = {
      ...line,
      xs: ancestor.left ? x0 - 4 * w : x0 + L * 0,
      xe: ancestor.right ? x0 + drawn + 4 * w : end,
      start: ancestor.left ? "chevrons" : "circle",
      end: ancestor.right ? "chevrons" : inGap !== undefined ? "none" : ancestor.end,
      cuts: (axis?.gaps ?? [])
        .filter((gap) => axis?.crosses(gap, ancestor.start, ancestor.right ? null : ancestor.te))
        .map((gap) => [x0 + gap.left, x0 + gap.right] as const),
    };
    return [{ element, axis: null }];
  });
}

/**
 * A mark at the abscissa 0 of an ancestor line at `y` of stroke width `w`, in the style `style`
 * whose `rotation` is read: on the side `outwards` of the line away from the member, its tip on the
 * line's edge `w / 2` from it, each corner of the base at its offset across and its distance beyond
 * the tip, that distance added to `w / 2` before it becomes an ordinate, turned by `rotation` as a
 * wedge on that side of its line is (section 6.6).
 */
function markOn(style: Style, y: number, w: number, outwards: Side): AxisWedge {
  const at = (distance: number) => (outwards === "above" ? y - distance : y + distance);
  const [first, second] = wedgeCorners(style.rotation ?? 0);
  return {
    yt: at(w / 2),
    corners: [
      { dx: first.dx, y: at(w / 2 + first.out) },
      { dx: second.dx, y: at(w / 2 + second.out) },
    ],
    style,
  };
}

/**
 * The mark an editor shows at a position on each drawn ancestor line, `lines` the drawings of
 * `ancestors` in their order (`ancestorLineElements`): drawn as a named timestamp's wedge on it is
 * (`ancestorWedgeElements`), in the style of a wedge held by the line that no named timestamp
 * holds, so that no rule naming an address changes it; by each of its drawings' element.
 */
export function ancestorLineMarks(
  ancestors: readonly AncestorLine[],
  lines: readonly (readonly AncestorPiece[])[],
): Map<LineElement, AxisWedge> {
  return new Map(
    ancestors.flatMap((ancestor, index) =>
      nth(lines, index).map(({ element }) => [
        element,
        markOn(ancestor.unnamed, element.y, ancestor.style["stroke-width"], ancestor.side),
      ]),
    ),
  );
}

/**
 * The wedges of each ancestor line, from A1 to Ak, each's in the order of its first fit (its
 * timestamps' coordinates), on its side away from the member, turned by each one's `rotation`
 * (`markOn`); none at a position in a gap (section 6.6, Elisions).
 */
export function ancestorWedgeElements(
  scope: Scope,
  ancestors: readonly AncestorLine[],
  bands: AncestorBands,
  x0: number,
  yRoot: number,
): MarkerElement[] {
  return ancestors.flatMap((ancestor, index) => {
    const y = ancestorY(bands, index, ancestor.side, yRoot);
    const w = ancestor.style["stroke-width"];
    return ancestor.stacks.flatMap((stack): MarkerElement[] => {
      const x = scope.drawnX(stack.at);
      if (stack.wedge === undefined || x === undefined) return [];
      const { yt, corners, style } = markOn(stack.wedge.style, y, w, ancestor.side);
      return [{ type: "wedge", address: stack.wedge.address, style, x: x0 + x, yt, corners }];
    });
  });
}

/**
 * The labels of each ancestor line's stacks, in the same order, each stack in its tier beyond its
 * wedge's base on the side away from the member, carried by a turned wedge (section 6.6).
 */
export function ancestorLabelElements(
  scope: Scope,
  ancestors: readonly AncestorLine[],
  bands: AncestorBands,
  x0: number,
  yRoot: number,
): TextElement[] {
  const { a, d, h } = scope;
  return ancestors.flatMap((ancestor, index) => {
    const y = ancestorY(bands, index, ancestor.side, yRoot);
    const size = ancestor.size;
    return ancestor.stacks.flatMap((stack) => {
      const placed = carriedOn(ancestor, stack, h(size));
      const x = scope.drawnX(stack.at);
      if (placed === undefined || x === undefined) return [];
      const towards = placed.inwards ? opposite(ancestor.side) : ancestor.side;
      return stack.labels.map((label, line) => {
        const start = nth(placed.starts, line);
        const from = ancestor.side === "above" ? y - start : y + start;
        // The baseline beyond the line's start: its descent above it, its ascent below.
        const baseline = towards === "above" ? from - d(size) : from + a(size);
        return centredLabel(label, x0 + x + placed.vx, baseline, label, label.coordinate);
      });
    });
  });
}

/**
 * The gap of the cross-section line of the timestamp of `stack` on an ancestor line at `y`
 * (section 6.6), measured from the line on its outer side with `c` 0, as ordinates; null for none.
 */
function ancestorGap(
  scope: Scope,
  ancestor: AncestorLine,
  stack: AncestorStack,
  x: number,
  y: number,
): Span | null {
  const w = ancestor.style["stroke-width"];
  const placed = carriedOn(ancestor, stack, scope.h(ancestor.size));
  const distances = gapOf(
    x,
    stack.rotation,
    w / 2,
    stack.wedge !== undefined,
    placed === undefined
      ? null
      : { carried: placed, width: Math.max(...stack.labels.map((label) => label.width)) },
  );
  if (distances === null) return null;
  const [first, second] = distances.map((distance) =>
    ancestor.side === "above" ? y - distance : y + distance,
  );
  return [Math.min(first ?? 0, second ?? 0), Math.max(first ?? 0, second ?? 0)];
}

/**
 * The cross-section lines of the ancestors' own timestamps drawn in the member's card, from A1 to
 * Ak, each's in canonical order: across the card's span `span` less each one's gap.
 */
export function ancestorCrossSections(
  scope: Scope,
  ancestors: readonly AncestorLine[],
  bands: AncestorBands,
  x0: number,
  yRoot: number,
  span: Span,
): VerticalLineElement[] {
  return ancestors.flatMap((ancestor, index) => {
    const y = ancestorY(bands, index, ancestor.side, yRoot);
    return ancestor.stacks.flatMap((stack) => {
      const line = stack.line;
      const drawn = scope.drawnX(stack.at);
      if (line === undefined || drawn === undefined) return [];
      const x = x0 + drawn;
      return cut(span, ancestorGap(scope, ancestor, stack, x, y)).map((piece) =>
        crossSectionElement(line.address, line.style, x, piece),
      );
    });
  });
}

/**
 * The named timestamps each drawing of an ancestor line holds (`DrawnAxis.timestamps`), by its
 * element, `lines` the drawings of `ancestors` in their order (`ancestorLineElements`): a line
 * drawn once holds every one of its own; a line drawn once in each piece of a switched frame
 * (section 8.10) holds each at a played x in the first of its drawings reaching it. None at a
 * position in a gap, which has no abscissa.
 */
export function ancestorTimestamps(
  scope: Scope,
  ancestors: readonly AncestorLine[],
  lines: readonly (readonly AncestorPiece[])[],
  x0: number,
  span: Span,
): Map<LineElement, AxisTimestamp[]> {
  return new Map(
    ancestors.flatMap((ancestor, index) => {
      const stamps = ancestor.stacks.flatMap((stack): AxisTimestamp[] => {
        const x = scope.drawnX(stack.at);
        if (!stack.primary || x === undefined) return [];
        return [
          {
            id: stack.id,
            x: x0 + x,
            line: stack.line?.style ?? null,
            segment: { y1: span[0], y2: span[1] },
          },
        ];
      });
      const drawings = nth(lines, index);
      const [only] = drawings;
      if (drawings.length === 1 && only !== undefined) return [[only.element, stamps] as const];
      const taken = new Set<AxisTimestamp>();
      return drawings.map(({ element, axis }) => {
        const held = stamps.filter(
          (stamp) =>
            axis !== null && !taken.has(stamp) && axis.xStart <= stamp.x && stamp.x <= axis.xEnd,
        );
        for (const stamp of held) taken.add(stamp);
        return [element, held] as const;
      });
    }),
  );
}
