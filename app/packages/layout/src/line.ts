/**
 * Level 0 of a timeline (`docs/drawing.md` in TimeToShare, sections 6.4,
 * Level 0 and Segment lines, 6.6 and 8.10): its line, the boundaries and
 * labels of its segments and of the chunks of the FlowMap it draws, which
 * belong to the line and to no band, and how far the line reaches on each
 * side.
 */

import type { ElementAddress, TimelineManifest } from "@timetoalign/tilie-core";
import { idAddress, partAddress } from "@timetoalign/tilie-core";
import { elementKey, playedAt } from "@timetoalign/tilie-core/drawing";
import { compareReal, type Real } from "@timetoalign/tilie-core/numbers";
import type { Centred, LineElements, LinePosition, Side } from "./bands.ts";
import type { Style } from "./cascade.ts";
import { LABEL_GAP } from "./constants.ts";
import type { Cut, LineElement, Tick } from "./elements.ts";
import { type Extent, labelExtent, oneTierFit, Rows } from "./fit.ts";
import { cleanText } from "./metrics.ts";
import { centredLabel } from "./names.ts";
import { midpoint } from "./numbers.ts";
import {
  type Entry,
  endOf,
  type Holder,
  keptSize,
  type Measured,
  nth,
  rootPieces,
  type Scope,
  type Styled,
  shown,
} from "./traversal.ts";
import { type ChunkSpan, chunkSpans, chunkStarts } from "./virtual.ts";

/** A timeline's line and its segments' boundaries and labels, before any distance is known. */
export interface LevelZero {
  /**
   * What level 0 adds to its timeline's extent (section 6.4, Children), measured from the root's
   * start: the line's own extent, from `L × u` of its start to `L × u` of its end, or for an open
   * end to `L × u + 9.5w` (summed as written, `w` its stroke width); and the extent of each drawn
   * segment label (section 6.3).
   */
  readonly extents: readonly Extent[];
  /** Its drawn segment labels, each centred on its segment's midpoint (section 6.7). */
  readonly centred: readonly Centred[];
  /**
   * How far the line reaches on `side` (section 6.4, Level 0 and Segment lines), `against` the
   * width of the band lying against the line on that side and sharing its room: the conversion
   * maps band at level 1 or −1 (the line's map stack, reaching `e`), or above the markers band at
   * level 1, else 0. Above, `m` (the larger of `against` and the line's tick reach `k` above)
   * plus `2 + T × h(9)` when its segment labels fill `T ≥ 1` tiers (9 standing for their largest
   * font size, section 6.2), and `m` when they fill none; below, the larger of `against` and its
   * tick reach below. A line that is not displayed draws no boundary and no segment label.
   */
  reach(side: Side, against: number): number;
  /**
   * Its elements at `at` (section 6.6), `against` as for `reach` above: its line, when displayed
   * (a `timeline` element for the root of the member drawing, ending as section 6.6 says for a
   * top-level timeline or a child, else a `child` ending in its diamond, either running on into
   * three chevrons where its end is open); its segments' boundaries at `x` of each segment's start
   * but the first's, a tick `tick-length` long from the line's edge on each side its `tick-side`
   * names, the one above first (section 6.6, Boundaries); its segments' labels, tier `n` with its
   * baseline at `y − (m + 2 + (n − 1) × h(9)) − d(9)`, each distance summed whole first (section
   * 3.3).
   */
  draw(at: LinePosition, against: number): Partial<LineElements>;
}

/**
 * The segment-label tiers of a line (section 6.4, Segment lines): the tier of
 * each of its segment labels, from 1, `undefined` for a label in one tier that
 * is left out (section 6.3), the number of tiers, the tick reach `k` on each
 * side, and the largest font size of the labels not left out (9 for none,
 * section 6.2). Its own first fit alone, or for the segment lines of a row of
 * one band order one first fit over all of them, with one `m` (the largest
 * tick reach of their lines on each side), one count and one size.
 */
export interface SegmentTiers {
  readonly tier: readonly (number | undefined)[];
  readonly count: number;
  readonly ticks: TickReach;
  readonly size: number;
}

/**
 * How far a line's boundaries reach on each side (section 6.4, Level 0): its tick reach `k`
 * there, the largest `w / 2 + l` of its drawn boundaries ticking on that side, `w` the line's
 * stroke width and `l` the boundary's `tick-length`; 0 where none ticks.
 */
export type TickReach = Readonly<Record<Side, number>>;

/** The tick reach of a line drawing no boundary. */
export const NO_TICKS: TickReach = { above: 0, below: 0 };

/** The tick reach of each line, side by side the larger (`TickReach`). */
export function largestTicks(reaches: readonly TickReach[]): TickReach {
  return reaches.reduce(
    (largest, reach) => ({
      above: Math.max(largest.above, reach.above),
      below: Math.max(largest.below, reach.below),
    }),
    NO_TICKS,
  );
}

/** Whether a boundary of style `style` ticks on `side` (section 6.6, Boundaries). */
function ticksOn(style: Style, side: Side): boolean {
  return style["tick-side"] === "both" || style["tick-side"] === side;
}

/**
 * A segment label before its tier is known (section 6.4, Segment lines): `L × u` of its centre,
 * the distance of its drawn position from the root's start (`L × u − D` on an elided axis,
 * undefined in a gap, section 3.2), its width and font size, and, for a label in one tier
 * (section 6.3, on a line in `ordinals`), what places and ranks it.
 */
export interface SegmentLabel {
  readonly x: number;
  readonly drawnX: number | undefined;
  readonly width: number;
  readonly size: number;
  readonly oneTier: OneTierRank | undefined;
}

/**
 * What places and ranks a segment label in one tier (sections 6.3 and 6.4, Segment lines): its
 * separation `g`, the advance width of the digit `0` at its font size; whether its segment is
 * the first of its segment line (or its chunk that of the FlowMap's first entry); the roundness
 * of the integer its text starts with; and its text, since a fit keeping two or more labels of
 * one text draws none of them.
 */
export interface OneTierRank {
  readonly g: number;
  readonly first: boolean;
  readonly roundness: number;
  readonly text: string;
}

/**
 * The roundness of the integer `n` that `text` starts with (section 6.4, Segment lines): its
 * longest leading run of the digits 0 to 9; for `n ≥ 1`, 1 when `n` is a multiple of 100, 2 of
 * 50, 3 of 10, 4 of 5, 5 of 2, 6 otherwise; 6 for `n = 0`, an anacrusis being no round number;
 * and 7 when `text` starts with no digit. The last two digits decide every rank of `n ≥ 1`.
 */
export function roundness(text: string): number {
  const digits = /^[0-9]+/.exec(text)?.[0];
  if (digits === undefined) return 7;
  if (/^0+$/.test(digits)) return 6;
  const n = Number(digits.slice(-2));
  return [100, 50, 10, 5, 2].findIndex((step) => n % step === 0) + 1 || 6;
}

/** The number of labels in one tier from which `segmentTiers` gathers them by rank before sorting. */
const GATHERED = 64;

/**
 * `ranked`, in label order, gathered by rank: those of the first rank first, then the others,
 * each by roundness, in label order within each; roundnesses outside 1 to 7 last.
 */
function gatheredByRank(ranked: readonly Ranked[]): Ranked[] {
  const byRank: Ranked[][] = Array.from({ length: 15 }, () => []);
  for (const item of ranked) {
    const { first, roundness } = item.rank;
    const bucket = roundness >= 1 && roundness <= 7 ? (first ? 0 : 7) + roundness - 1 : 14;
    byRank[bucket]?.push(item);
  }
  return byRank.flat();
}

/** A label in one tier with its place among the labels and its rank. */
interface Ranked {
  readonly index: number;
  readonly label: SegmentLabel;
  readonly rank: OneTierRank;
}

/**
 * The segment-label tiers of the labels `labels` by one first fit (section 6.3): the tier of
 * each, the labels that fill tiers first, in their order; then those in one tier in their
 * priority order (section 6.4, Segment lines), at their drawn positions, against the drawn
 * labels the others placed in tier 1 (`oneTierFit`), none of them placed when the fit keeps two
 * or more and all have one text; and the number of tiers, tier 1 counted for the labels in one
 * tier only when one of them is placed.
 */
export function segmentTiers(labels: readonly SegmentLabel[]): {
  readonly tier: (number | undefined)[];
  readonly count: number;
} {
  const rows = new Rows();
  const tier: (number | undefined)[] = [];
  // The labels in one tier in label order. Where every roundness is an integer and every centre
  // finite, the order sorted by is total, so the sort below gives the same order from any; many
  // labels are then first gathered by rank, those of the first rank first, each rank by
  // roundness, each in label order, where the sort meets long runs.
  const inOrder: Ranked[] = [];
  let total = true;
  labels.forEach((label, index) => {
    if (label.oneTier === undefined) {
      tier.push(rows.place(labelExtent(label.x, label.width)));
      return;
    }
    tier.push(undefined);
    const rank = label.oneTier;
    inOrder.push({ index, label, rank });
    if (!Number.isInteger(rank.roundness) || !Number.isFinite(label.x)) total = false;
  });
  const ranked = total && inOrder.length >= GATHERED ? gatheredByRank(inOrder) : inOrder;
  ranked.sort(
    (left, right) =>
      Number(right.rank.first) - Number(left.rank.first) ||
      left.rank.roundness - right.rank.roundness ||
      left.label.x - right.label.x ||
      left.index - right.index,
  );
  const occupied: Extent[] = [];
  labels.forEach((label, index) => {
    if (tier[index] === 1 && label.drawnX !== undefined) {
      occupied.push(labelExtent(label.drawnX, label.width));
    }
  });
  const placed = oneTierFit(
    ranked.map(({ label, rank }) => ({
      drawn:
        label.drawnX === undefined ? undefined : labelExtent(label.drawnX, label.width, rank.g),
      first: rank.first,
    })),
    occupied,
  );
  const kept = ranked.filter((_, at) => nth(placed, at));
  // Two or more labels of one text tell nothing: none of them is drawn (section 6.3).
  if (kept.length >= 2 && kept.every(({ rank }) => rank.text === nth(kept, 0).rank.text)) {
    return { tier, count: rows.count };
  }
  for (const { index } of kept) tier[index] = 1;
  return { tier, count: kept.length > 0 ? Math.max(rows.count, 1) : rows.count };
}

/**
 * Level 0 of a timeline before its segment labels are tiered: its line's
 * extent, its labels in canonical order; its line's tick reach;
 * whether it is a displayed segment line; and level 0 once its labels lie in
 * `tiers`.
 */
export interface StagedZero {
  /**
   * The line's own extent (section 6.4, Children), from `L × u` of its start to `L × u` of its
   * end, or for an open end to `L × u + 9.5w`, summed as written, `w` its stroke width.
   */
  readonly lineExtent: Extent;
  readonly labels: readonly SegmentLabel[];
  readonly ticks: TickReach;
  readonly segmentLine: boolean;
  zero(tiers: SegmentTiers): LevelZero;
}

/**
 * The boundaries of the segments `segments` of the line `line` on an
 * unfolded card (section 8.10): each segment's start but the first's, drawn
 * at every played position of it in the pieces the line is drawn in (the
 * root's pieces for the root's line, its own piece for any other), piece by
 * piece and within a piece in traversal order, each with the segment's
 * drawing in that piece, or its first drawing where its start closes a piece
 * that holds nothing else of it. `segments` are the line's own; a segment
 * of a drawn line is visible only where `line` is displayed.
 */
function unfoldedBoundaries(
  scope: Scope,
  line: Entry,
  segments: readonly Entry[],
): readonly { readonly segment: Entry; readonly at: Real }[] {
  const { unfolding } = scope;
  if (unfolding === null) return [];
  const pieces = line === scope.rootEntry ? rootPieces(scope) : [line];
  // The segments of every drawing of the line, so that a start closing this piece is found
  // where only a later piece draws the segment.
  const all =
    line === scope.rootEntry
      ? segments
      : scope.entries
          .filter((entry) => entry.line && entry.manifest === line.manifest)
          .flatMap((entry) => scope.index.segmentsByLine.get(entry) ?? []);
  const firstOf = new Map<TimelineManifest, Entry>();
  for (const segment of all) {
    if (!segment.first && !firstOf.has(segment.manifest)) firstOf.set(segment.manifest, segment);
  }
  return pieces.flatMap(({ piece }) => {
    if (piece === null) return [];
    return [...firstOf.values()].flatMap((first) => {
      const at = playedAt(unfolding, piece, first.written.start);
      if (at === undefined) return [];
      const own = segments.find(
        (segment) => segment.manifest === first.manifest && segment.piece === piece,
      );
      return [{ segment: own ?? first, at }];
    });
  });
}

/** The segment-label tiers of `staged` by its own first fit alone (`segmentTiers`). */
export function ownTiers(staged: StagedZero): SegmentTiers {
  const { tier, count } = segmentTiers(staged.labels);
  return {
    tier,
    count,
    ticks: staged.ticks,
    size: keptSize(
      staged.labels.map((label) => label.size),
      tier,
    ),
  };
}

/**
 * The entries whose lines the line `line` draws, one element each: `line`
 * itself; on a card of a switched frame whose root is not the switched one,
 * the root's pieces, its line drawn once in each (section 8.10).
 */
export function drawnEntries(scope: Scope, line: Entry): readonly Entry[] {
  if (line !== scope.rootEntry || !scope.carried) return [line];
  return rootPieces(scope);
}

/**
 * What level 0 of a line draws that no length, spacing or text measure
 * changes (`levelZero`): whether the line is displayed, its displayed
 * boundaries with their styles, the gaps of its FlowMap, its tick reach, and
 * its displayed labels with their styles and texts, the chunks' first.
 */
interface ZeroSource {
  readonly drawn: boolean;
  readonly boundaries: readonly ZeroBoundary[];
  readonly chunkBoundaries: readonly ZeroBoundary[];
  readonly flowGaps: readonly ChunkSpan[];
  readonly ticks: TickReach;
  readonly texts: readonly ZeroText[];
}

/** A boundary level 0 draws: its segment, its position on the root's axis, its key and style. */
interface ZeroBoundary extends Holder {
  readonly segment: Entry;
  readonly at: Real;
  readonly address: ElementAddress;
}

/**
 * A label level 0 draws, before it is measured: its segment, label, text (`clean` with its control
 * characters replaced, `cleanText`), centre, and the roundness of the integer it starts with.
 */
interface ZeroText {
  readonly segment: Entry;
  readonly label: Styled & Holder;
  readonly text: string;
  readonly clean: string;
  readonly roundness: number;
  readonly at: Real;
  readonly first: boolean;
}

/** A label of level 0 measured and placed at a length: its source, text, width, size and positions. */
interface ZeroLabel extends Measured, SegmentLabel {
  readonly text: ZeroText;
  /** Its separation `g` in one tier (section 6.3), else 1. */
  readonly separation: number;
}

/**
 * The sources of the lines of the traversals `traverse` keeps, by line: a
 * line of a card drawing no FlowMap's chunks is drawn alike at every length.
 */
const zeroSources = new WeakMap<Entry, ZeroSource>();

/** What level 0 of `line` draws at any length (`ZeroSource`), found once for a card drawing no FlowMap's chunks. */
function zeroSourceOf(scope: Scope, line: Entry): ZeroSource {
  const kept = scope.flow === null && scope.unfolding === null;
  const known = kept ? zeroSources.get(line) : undefined;
  if (known !== undefined) return known;
  const source = zeroSource(scope, line);
  if (kept) zeroSources.set(line, source);
  return source;
}

/** What level 0 of `line` draws at any length (`ZeroSource`). */
function zeroSource(scope: Scope, line: Entry): ZeroSource {
  const { index, rootEntry, styled } = scope;
  const drawn = shown(line.style);
  const segments = drawn ? (index.segmentsByLine.get(line) ?? []) : [];
  const part = (segment: Entry, word: "start" | "label") => {
    const key = elementKey(
      word === "start" ? "boundary" : "label",
      partAddress(idAddress(segment.manifest.id), word),
      segment.manifest,
      line.key,
    );
    return { ...styled(key, line.style), key };
  };
  const boundaries = (
    scope.unfolding === null
      ? segments
          .filter((segment) => !segment.first)
          .map((segment) => ({ segment, at: segment.start, ...part(segment, "start") }))
      : unfoldedBoundaries(scope, line, segments).map(({ segment, at }) => ({
          segment,
          at,
          ...part(segment, "start"),
        }))
  ).filter((boundary) => shown(boundary.style));
  // The line of a virtual timeline or of a switched card is a segment line of the chunks of its
  // FlowMap (section 8.10): it holds the boundaries at their drawn starts and their labels, the
  // chunks' labels before its segments', and draws a gap line over every gap's span.
  const { flow } = scope;
  const chunked = flow !== null && line === rootEntry && drawn ? flow : null;
  const chunkPart = (index: number, word: "start" | "label") => {
    const address = { id: chunked?.timeline ?? line.manifest.id, part: [index, word] };
    const key = elementKey(
      word === "start" ? "boundary" : "label",
      address,
      line.manifest,
      line.key,
    );
    return { ...styled(key, line.style), key };
  };
  const chunkBoundaries =
    chunked === null
      ? []
      : chunkStarts(scope)
          .map(({ chunk, at }) => ({ segment: line, at, ...chunkPart(chunk.index, "start") }))
          .filter((boundary) => shown(boundary.style));
  const spans = chunked === null ? [] : chunkSpans(scope);
  const flowGaps = spans.filter(({ chunk }) => chunk.gap);
  const w = line.style["stroke-width"];
  const reachOn = (side: Side) =>
    Math.max(
      0,
      ...[...boundaries, ...chunkBoundaries]
        .filter(({ style }) => ticksOn(style, side))
        .map(({ style }) => w / 2 + style["tick-length"]),
    );
  const ticks: TickReach = { above: reachOn("above"), below: reachOn("below") };
  const chunkLabels = spans.flatMap(({ chunk, start, end }) => {
    const label = chunkPart(chunk.index, "label");
    if (!shown(label.style)) return [];
    return [
      {
        segment: line,
        label,
        at: midpoint(start, end),
        first: chunk.index === 0,
        text: chunk.text,
      },
    ];
  });
  const segmentLabels = segments.flatMap((segment) => {
    const text = segment.manifest.name;
    const label = part(segment, "label");
    if (text === null || !shown(label.style)) return [];
    return [
      {
        segment,
        label,
        at: midpoint(segment.start, segment.end),
        first: segment.first,
        text,
      },
    ];
  });
  return {
    drawn,
    boundaries,
    chunkBoundaries,
    flowGaps,
    ticks,
    texts: [...chunkLabels, ...segmentLabels].map((item) => ({
      ...item,
      clean: cleanText(item.text),
      roundness: roundness(item.text),
    })),
  };
}

/**
 * Level 0 of the timeline drawn with the line `line` (sections 6.1, 6.4, 6.6
 * and 8.10): its segments are its children when it is a segment line, every
 * one of them, with a line of its own or not, and, on the root's line of a
 * virtual or switched card, the drawn chunks of its FlowMap, each over its
 * drawn span; their labels are placed by one first fit into the
 * segment-label tiers above the line, the chunks' first in the order of
 * the FlowMap's entries (`{id, part: [k, "label"]}`, the text `chunk.text`),
 * then the segments' in canonical order. A segment's or chunk's boundary
 * and label are held by the line, directly and in no band (section 2.1),
 * and drawn only with that line.
 */
export function levelZero(scope: Scope, line: Entry): StagedZero {
  const { member, rootEntry, measure, relativeX, relativeEnd, h, d } = scope;
  const { drawn, boundaries, chunkBoundaries, flowGaps, ticks, texts } = zeroSourceOf(scope, line);
  // The labels of a line in `ordinals` lie in one tier, `g` apart (section 6.3).
  const oneTier = line.manifest.unit === "ordinals";
  // Each label measured, with `L × u` of its centre and its drawn position.
  const labels = texts.map((item): ZeroLabel => {
    const size = item.label.style["font-size"];
    const separation = oneTier ? measure.width("0", size) : 1;
    return {
      text: item,
      clean: item.clean,
      width: measure.width(item.clean, size),
      size,
      separation,
      x: relativeX(item.at),
      drawnX: scope.drawnX(item.at),
      oneTier: oneTier
        ? { g: separation, first: item.first, roundness: item.roundness, text: item.text }
        : undefined,
    };
  });
  const w = line.style["stroke-width"];
  const end = relativeEnd(line);
  const lineExtent: Extent = [relativeX(line.start), line.open ? end + 9.5 * w : end];

  return {
    lineExtent,
    labels,
    ticks,
    segmentLine: drawn && line.manifest.is_segment_line,
    zero: placedZero,
  };

  function placedZero(placed: SegmentTiers): LevelZero {
    const { count, size } = placed;
    // A label in one tier that is left out has no tier, and takes no room (section 6.3).
    const tiered: { readonly label: ZeroLabel; readonly tier: number }[] = [];
    const extents: Extent[] = [lineExtent];
    const centred: Centred[] = [];
    labels.forEach((label, index) => {
      const tier = placed.tier[index];
      if (tier === undefined) return;
      tiered.push({ label, tier });
      extents.push(labelExtent(label.x, label.width, label.separation));
      if (label.drawnX !== undefined) centred.push({ width: label.width, x: label.drawnX });
    });
    const m = (against: number, side: Side = "above") => Math.max(against, placed.ticks[side]);

    return {
      extents,
      centred,
      reach: (side, against) => {
        if (side === "below" || count === 0) return m(against, side);
        return m(against) + LABEL_GAP + count * h(size);
      },
      draw: (at, against) => ({
        line: drawn ? drawnLines(at) : [],
        boundaries: (chunkBoundaries.length === 0
          ? boundaries
          : [...boundaries, ...chunkBoundaries]
        )
          .filter((boundary) => at.gap(boundary.at) === undefined)
          .map(({ segment, at: start, address, style }) => ({
            segment,
            element: {
              type: "boundary",
              address,
              style,
              x: at.x(start),
              ticks: ticksAt(at.y, w, style),
            },
          })),
        segmentLabels: tiered
          .filter(({ label }) => at.gap(label.text.at) === undefined)
          .map(({ label, tier }) => {
            const outwards = m(against) + LABEL_GAP + (tier - 1) * h(size);
            const { segment, at: centre } = label.text;
            return {
              segment,
              element: centredLabel(
                label.text.label,
                at.x(centre),
                at.y - outwards - d(size),
                label,
              ),
            };
          }),
        // A label beyond its first tier is joined to the line by its leader (section 6.6, Leaders).
        segmentLeaders: tiered
          .filter(({ label, tier }) => tier > 1 && at.gap(label.text.at) === undefined)
          // Only a label beyond its first tier has a leader to cascade.
          .map((item) => ({ item, leader: scope.leaderOf(item.label.text.label) }))
          .filter(({ leader }) => shown(leader.style))
          .map(({ item, leader }) => {
            const x = at.x(item.label.text.at);
            const outwards = m(against) + LABEL_GAP + (item.tier - 1) * h(size);
            return {
              segment: item.label.text.segment,
              element: {
                type: "leader",
                ...leader,
                x1: x,
                y1: at.y - m(against),
                x2: x,
                y2: at.y - outwards,
              },
            };
          }),
      }),
    };
  }

  /**
   * The line at `at` (`drawnLine`); on a card of a switched frame whose root is not the
   * switched one, the root's line drawn once in each stretch piece it reaches into, each piece's
   * marks kept only at the root's own start and end (section 8.10).
   */
  function drawnLines(at: LinePosition): LineElement[] {
    return drawnEntries(scope, line).flatMap((entry) => drawnLine(at, entry));
  }

  /**
   * The line of `entry` at `at`: from `Xs`, or from the right edge of the gap its start lies in,
   * without its circle; to its end mark past `Xe`, or to the left edge of the gap its end lies
   * in, without a mark; none where those meet or cross; cut at every gap it crosses (section
   * 6.6, Elisions). On a switched card an end cut at its piece's draws no mark either (section
   * 8.10).
   */
  function drawnLine(at: LinePosition, entry: Entry): LineElement[] {
    const first = at.gap(entry.start);
    const last = entry.rootEnd ? undefined : at.gap(entry.end);
    const xs = first === undefined ? at.x(entry.start) : first[1];
    const xEnd = last === undefined ? at.xEnd(entry) : last[0];
    if ((first !== undefined || last !== undefined) && xs >= xEnd) return [];
    const end =
      last !== undefined || entry.endCut
        ? "none"
        : endOf(entry.manifest, line === rootEntry && member.ancestors.length === 0, entry.open);
    const element: LineElement = {
      type: line === rootEntry ? "timeline" : "child",
      address: line.key.address,
      style: line.style,
      xs,
      xe: end === "unknown" ? xEnd + 4 * w : xEnd,
      y: at.y,
      start: first === undefined && !entry.startCut ? "circle" : "none",
      end,
      cuts: at.cuts(entry.start, entry.rootEnd ? null : entry.end),
    };
    // Over the span of a gap of its FlowMap the line is not drawn: a gap line stands in for it,
    // held by the drawing of the line in whose span it lies.
    const gaps = flowGaps.filter(
      (gap) => compareReal(entry.start, gap.start) <= 0 && compareReal(gap.end, entry.end) <= 0,
    );
    return gaps.length === 0
      ? [element]
      : [{ ...element, gapLines: gaps.map((gap): Cut => [at.x(gap.start), at.x(gap.end)]) }];
  }
}

/**
 * The ticks of a boundary of style `style` on a line at ordinate `y` of stroke width `w` (section
 * 6.6, Boundaries): above from `y − (w / 2 + l)` to `y − w / 2`, below from `y + w / 2` to `y +
 * (w / 2 + l)`, `l` its `tick-length`, the one above first, so that the line is never covered.
 */
function ticksAt(y: number, w: number, style: Style): Tick[] {
  const l = style["tick-length"];
  return [
    ...(ticksOn(style, "above") ? [{ y1: y - (w / 2 + l), y2: y - w / 2 }] : []),
    ...(ticksOn(style, "below") ? [{ y1: y + w / 2, y2: y + (w / 2 + l) }] : []),
  ];
}
