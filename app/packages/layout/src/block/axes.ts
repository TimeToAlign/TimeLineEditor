/**
 * The axis of every line a member drawing draws (`docs/drawing.md` in
 * TimeToShare, sections 3 and 8.3): where on the drawing its timeline's
 * own coordinates lie.
 */

import type { Manifest, PlaceKey, Real, TimelineManifest } from "@timetoalign/tilie-core";
import {
  ancestorOffsets,
  type MemberDrawing,
  orderedChildren,
  reachOf,
} from "@timetoalign/tilie-core/drawing";
import { compareReal } from "@timetoalign/tilie-core/numbers";
import type { AxisMap, AxisSegment, AxisTimestamp, DrawnAxis } from "../boxes.ts";
import type { LineElement } from "../elements.ts";
import { outside, type Stretch } from "../elisions.ts";
import { drawnMember } from "../maps.ts";
import type { MemberDrawn } from "../member.ts";
import {
  add,
  coordinateValue,
  lengthValue,
  midpoint,
  negate,
  proportion,
  zero,
} from "../numbers.ts";
import { type CardAxis, type Entry, rootPieces, type Scope } from "../traversal.ts";

/**
 * The full runs of a line spanning `start` to `end` on its root's axis, the
 * stretches of the gaps and run gaps of `axis` left out (sections 3.2 and
 * 8.10) and the span cut at its seams: what `outside` leaves of the span,
 * or, for a line of drawn length 0, the point itself where no gap or run gap
 * holds it (`CardAxis.gapOf`, `CardAxis.runGapOf`), and nothing where one does.
 */
function runsOf(start: Real, end: Real, axis: CardAxis | undefined): Stretch[] {
  if (axis === undefined) return [[start, end]];
  if (compareReal(start, end) === 0) {
    const held = axis.gapOf(start) !== undefined || axis.runGapOf(start) !== undefined;
    return held ? [] : [[start, end]];
  }
  const stretches = [
    ...axis.gaps.map((gap): Stretch => [gap.a, gap.b]),
    ...axis.runGaps,
    ...axis.seams.map((seam): Stretch => [seam, seam]),
  ];
  return outside(start, end, stretches);
}

/** Where a timeline of a member drawing lies on its root's axis (sections 3.1 and 3.4). */
interface Span {
  readonly timeline: TimelineManifest;
  readonly start: Real;
  readonly end: Real;
  /** Its end is open: no length and nothing else fixes it. */
  readonly open: boolean;
  /** Its end is the root's open end, drawn at `x0 + L` whatever the reach. */
  readonly rootEnd: boolean;
  /** Its length, null where it is not known. */
  readonly length: Real | null;
  /** The length its line is drawn with on its own axis: its length, else from its start to its end. */
  readonly drawnEnd: Real;
  /** The zero of its own axis. */
  readonly zero: Real;
}

/**
 * The span of every timeline of the tree of `root`, by id: a child of a
 * timeline starting at `s` with offset `o` starts at `s + o`, and each ends
 * by the first rule of section 3.4 that applies: its length; the root's
 * reach `lambda`, open; the next segment's start; its segment line's end;
 * else its own reach, open.
 */
function spansOf(manifest: Manifest, root: TimelineManifest, lambda: Real): Map<string, Span> {
  const spans = new Map<string, Span>();
  const visit = (
    timeline: TimelineManifest,
    parent: Span | undefined,
    start: Real,
    next?: Real,
  ) => {
    const length = lengthValue(timeline);
    const known = { open: false, rootEnd: false };
    const ending =
      length !== null
        ? { end: add(start, length), ...known }
        : parent === undefined
          ? { end: lambda, open: true, rootEnd: true }
          : parent.timeline.is_segment_line
            ? next !== undefined
              ? { end: next, ...known }
              : { end: parent.end, open: parent.open, rootEnd: parent.rootEnd }
            : { end: add(start, reachOf(timeline, manifest)), open: true, rootEnd: false };
    const span: Span = {
      timeline,
      start,
      ...ending,
      length,
      drawnEnd: length ?? add(ending.end, negate(start)),
      zero: zero(timeline.number_type),
    };
    spans.set(timeline.id, span);
    const starts = orderedChildren(timeline).map((child) => ({
      child,
      start: add(start, coordinateValue(child.offset, timeline.number_type)),
    }));
    starts.forEach(({ child, start: from }, index) => {
      visit(child, span, from, starts[index + 1]?.start);
    });
  };
  visit(root, undefined, zero(root.number_type));
  return spans;
}

/**
 * What the axes of the lines of a member drawing of `root` read that no
 * placement changes: the root's length `λ`, or its reach when its length is
 * not known (section 3.2); the span of every timeline of its tree
 * (`spansOf`); the line each timeline draws its maps at, its own or its
 * segment line's for a segment without a line; and the segments of each
 * segment line, found when first asked for.
 */
interface AxesSource {
  readonly lambda: Real;
  readonly spans: ReadonlyMap<string, Span>;
  readonly rootOpen: boolean;
  readonly lineOf: ReadonlyMap<string, string>;
  readonly segments: Map<string, readonly AxisSegment[]>;
}

/** The sources of the axes of the trees of the timelines drawn as roots, by manifest and root. */
const axesSources = new WeakMap<Manifest, WeakMap<TimelineManifest, AxesSource>>();

/** The source of the axes of the tree of `root` in `manifest` (`AxesSource`), found once per manifest. */
function axesSourceOf(manifest: Manifest, root: TimelineManifest): AxesSource {
  let byRoot = axesSources.get(manifest);
  if (byRoot === undefined) {
    byRoot = new WeakMap();
    axesSources.set(manifest, byRoot);
  }
  const known = byRoot.get(root);
  if (known !== undefined) return known;
  const lambda = lengthValue(root) ?? reachOf(root, manifest);
  const spans = spansOf(manifest, root, lambda);
  const lineOf = new Map<string, string>();
  const visit = (timeline: TimelineManifest, parent: TimelineManifest | undefined) => {
    const joins = parent?.is_segment_line === true && !timeline.is_segment_line;
    lineOf.set(timeline.id, joins && parent !== undefined ? parent.id : timeline.id);
    for (const child of timeline.children) visit(child, timeline);
  };
  visit(root, undefined);
  const source: AxesSource = {
    lambda,
    spans,
    rootOpen: spans.get(root.id)?.open === true,
    lineOf,
    segments: new Map(),
  };
  byRoot.set(root, source);
  return source;
}

/** The segments of `timeline` of `source`'s tree when it is a segment line, each with its offset and length; else none. */
function segmentsOf(source: AxesSource, timeline: TimelineManifest): readonly AxisSegment[] {
  if (!timeline.is_segment_line) return [];
  const known = source.segments.get(timeline.id);
  if (known !== undefined) return known;
  const segments = orderedChildren(timeline).flatMap((child): AxisSegment[] => {
    const span = source.spans.get(child.id);
    if (span === undefined) return [];
    return [
      {
        id: child.id,
        offset: coordinateValue(child.offset, timeline.number_type),
        length: add(span.end, negate(span.start)),
      },
    ];
  });
  source.segments.set(timeline.id, segments);
  return segments;
}

/**
 * The axes of the lines `drawn` draws for `member` of `manifest`, started at
 * `x0` and `L` long, in item coordinates and in the order of their elements,
 * each timeline's or child's line with where a coordinate marker of it lies
 * (`MemberDrawn.markers`), each ancestor line with its mark (`MemberDrawn.marks`).
 *
 * A timeline's or a child's line runs from `Xs`, its own axis's zero, to
 * `Xe`, its end: its length, or the end the next segment or its segment
 * line gives it (section 3.4), on its own axis; where its end is open, `Xe`
 * is its reach's and the end is not known. An ancestor line (section 8.3)
 * is clipped to the member: from `x0`, the member's start on the ancestor's
 * axis, to the ancestor's own end where that lies short of the member's
 * end, else to `x0 + L`, the member's end, not known where the member's end
 * is open. An axis names the card `card` that draws it, lists the segments
 * of its timeline when it is a segment line, each with its offset and its
 * length (section 3.4), and the maps drawn at its line, its own, those of
 * its segments without a line (section 6.4, Segments without a line) and
 * those it inherits from its ancestors (section 6.4, Conversion maps), in
 * the order they are drawn, each with the timeline it spans, the timeline
 * holding it and the offset it reads its owner at; an ancestor line, which
 * draws no map (section 8.3, Bands), lists the ancestor's own maps at its
 * line, from its start to its end, so that a reading on it converts as on
 * a line of its own.
 *
 * On the elided axis `elided` of a card drawing gaps (sections 3.2 and
 * 8.9), or run gaps (section 8.10, Runs), a line is drawn in full runs
 * between them, and has one axis per run, each linear, from the run's start
 * to its end at their drawn x (a run starting at a seam at the start of the
 * run right of it, one starting at a run gap's end `b` at `x(a)`),
 * with the coordinates there, every one with the timeline's address (`run`
 * telling them apart from the second on) and the named timestamps whose
 * cross-section lines lie on it.
 */
export function axesOf(
  manifest: Manifest,
  member: MemberDrawing,
  card: PlaceKey,
  drawn: MemberDrawn,
  x0: number,
  L: number,
  elided: CardAxis | undefined,
): DrawnAxis[] {
  const root = member.timeline;
  const source = axesSourceOf(manifest, root);
  const { lambda, spans, rootOpen, lineOf } = source;
  const relativeX = (value: Real) =>
    elided === undefined ? L * proportion(value, lambda) : elided.relative(value);
  // A run's start and end: at a seam on its right and its left side.
  const runX = (value: Real, side: "before" | "after") =>
    elided === undefined ? L * proportion(value, lambda) : elided.relativeAt(value, side);
  // `Xe` of a span's end: `x0 + L` at the root's open end, less on an elided axis the shrinks
  // before it, a seam there counted on the side facing the protected span (section 3.2).
  const endX = (span: Pick<Span, "rootEnd" | "end">) =>
    x0 + (span.rootEnd ? (elided === undefined ? L : elided.endAt(span.end)) : relativeX(span.end));
  // The maps drawn, each at the line of the timeline it spans (`drawnMember`): a map's address
  // is `{id}`, the same for every timeline drawing it.
  const mapsByLine = new Map<string, AxisMap[]>();
  for (const element of drawn.elements) {
    const { id } = element.address;
    if (element.type !== "map" || id === undefined) continue;
    const { entry, holder, offset } = drawnMember(element);
    const owner = entry.manifest.id;
    const line = lineOf.get(owner);
    if (line === undefined) continue;
    const { xs, xe, yc } = element;
    const map: AxisMap = { id, owner, holder: holder.id, offset, xs, xe, yc };
    const maps = mapsByLine.get(line);
    if (maps === undefined) mapsByLine.set(line, [map]);
    else maps.push(map);
  }
  const mapsAt = (id: string): AxisMap[] => [...(mapsByLine.get(id) ?? [])];
  const ancestorIndex = new Map(
    member.ancestors.map(({ timeline }, index) => [timeline.id, index]),
  );

  const lineAxes = (element: LineElement): DrawnAxis[] => {
    const span = element.address.id === undefined ? undefined : spans.get(element.address.id);
    if (span === undefined) return [];
    const { timeline, drawnEnd } = span;
    const whole: DrawnAxis = {
      address: element.address,
      card,
      line: element.y,
      xStart: element.xs,
      xEnd: endX(span),
      unit: timeline.unit,
      numberType: timeline.number_type,
      start: span.zero,
      end: span.open ? null : drawnEnd,
      drawnEnd,
      segments: segmentsOf(source, timeline),
      maps: mapsAt(timeline.id),
      marker: drawn.markers.get(element) ?? null,
      mark: null,
      timestamps: drawn.timestamps.get(element) ?? [],
    };
    // On an axis without gaps a line is one run, its whole span.
    if (elided === undefined) return [whole];
    const runs = runsOf(span.start, span.end, elided);
    const [first] = runs;
    if (
      runs.length === 1 &&
      first !== undefined &&
      compareReal(first[0], span.start) === 0 &&
      compareReal(first[1], span.end) === 0
    ) {
      return [whole];
    }
    return runs.map(([from, to], index): DrawnAxis => {
      const opening = compareReal(from, span.start) === 0;
      const closing = compareReal(to, span.end) === 0;
      const own = (value: Real) => add(value, negate(span.start));
      const xStart = opening ? element.xs : x0 + runX(from, "after");
      const xEnd = closing ? whole.xEnd : x0 + runX(to, "before");
      return {
        ...whole,
        xStart,
        xEnd,
        start: opening ? whole.start : own(from),
        end: closing ? whole.end : own(to),
        drawnEnd: closing ? whole.drawnEnd : own(to),
        timestamps: whole.timestamps.filter(({ x }) => xStart <= x && x <= xEnd),
        ...(index === 0 ? {} : { run: index }),
      };
    });
  };
  const ancestorAxes = (element: LineElement): DrawnAxis[] => {
    const { id } = element.address;
    const index = (id === undefined ? undefined : ancestorIndex.get(id)) ?? member.ancestors.length;
    const ancestor = member.ancestors[index];
    // The member's start on the ancestor's axis.
    const start = ancestorOffsets(member)[index];
    if (ancestor === undefined || start === undefined) return [];
    const { timeline } = ancestor;
    const length = lengthValue(timeline);
    // Where it does not run on, its end `te` on the member's axis lies at or short of `λ`.
    const te = element.end === "chevrons" || length === null ? null : add(negate(start), length);
    const short = te !== null && compareReal(te, lambda) < 0;
    const xEnd = short && te !== null ? x0 + relativeX(te) : endX({ rootEnd: true, end: lambda });
    const whole: DrawnAxis = {
      address: element.address,
      card,
      line: element.y,
      xStart: x0,
      xEnd,
      unit: timeline.unit,
      numberType: timeline.number_type,
      start,
      // Clipped at the member's end, the coordinate there; at its own end short of it, its length.
      end: short ? length : rootOpen ? null : add(start, lambda),
      drawnEnd: short && length !== null ? length : add(start, lambda),
      segments: [],
      // It draws no map: its maps are drawn by the member's lines, which inherit them.
      maps: [],
      marker: null,
      mark: drawn.marks.get(element) ?? null,
      timestamps: drawn.timestamps.get(element) ?? [],
    };
    // On its frame's elided axis, one axis per full run, as a line's (section 3.2).
    const reach = short && te !== null ? te : lambda;
    const runs = runsOf(zero(root.number_type), reach, elided);
    if (elided === undefined || runs.length <= 1) return [whole];
    return runs.map(([from, to], run): DrawnAxis => {
      const opening = compareReal(from, 0) === 0;
      const closing = compareReal(to, reach) === 0;
      const xStart = opening ? whole.xStart : x0 + runX(from, "after");
      const xEnd = closing ? whole.xEnd : x0 + runX(to, "before");
      return {
        ...whole,
        xStart,
        xEnd,
        start: opening ? whole.start : add(start, from),
        end: closing ? whole.end : add(start, to),
        drawnEnd: closing ? whole.drawnEnd : add(start, to),
        timestamps: whole.timestamps.filter(({ x }) => xStart <= x && x <= xEnd),
        ...(run === 0 ? {} : { run }),
      };
    });
  };
  return drawn.elements.flatMap((element) => {
    if (element.type !== "timeline" && element.type !== "child" && element.type !== "ancestor") {
      return [];
    }
    if (element.type !== "ancestor") return lineAxes(element);
    return ancestorAxes(element);
  });
}

/**
 * The axes of the lines `drawn` draws for the switched card, or card of a
 * switched frame, traversed as `scope` (section 8.10), in item coordinates
 * and in the order of their elements, `x0` their start; an ancestor line of
 * a carried member has one axis per piece it is drawn in, over the stretch
 * of its own axis drawn there (`MemberDrawn.ancestorAxes`), with its mark,
 * numbered by `run` from the second on. Each line drawn in
 * one piece is linear there and has one axis, from the coordinate of its
 * timeline's own axis at its drawn start to that at its drawn end: 0 and its
 * length, or, at an end cut at the piece's, the coordinate played there. The
 * line of the switched card's root is drawn across every piece and has one
 * axis per drawn piece, from `a` to `b` of its stretch (`run` telling them
 * apart from the second on), none for a piece a run drawn once hides. Each
 * axis holds the named timestamps it reaches, each in the first that does.
 */
export function unfoldedAxes(
  scope: Scope,
  card: PlaceKey,
  drawn: MemberDrawn,
  x0: number,
): DrawnAxis[] {
  const { unfolding, rootEntry } = scope;
  if (unfolding === null) throw new Error("a card drawn as written has no unfolded axes");
  const x = (value: Real) => {
    const relative = scope.drawnX(value);
    if (relative === undefined) throw new Error("an unfolded line ends in a run gap");
    return x0 + relative;
  };
  // The coordinate of `entry`'s own axis at its drawn start and end.
  const own = (entry: Entry, side: "start" | "end"): Real => {
    const { piece } = entry;
    const from = entry.written.start;
    if (piece === null) throw new Error("an unfolded line lies in no piece");
    if (side === "start") {
      return entry.startCut
        ? add(unfolding.uncarry(piece.a), negate(from))
        : zero(entry.manifest.number_type);
    }
    return add(entry.endCut ? unfolding.uncarry(piece.b) : entry.written.end, negate(from));
  };
  // Each ancestor line's drawings in their order, numbered by `run` from the second on.
  const ancestorRuns = new Map<string, number>();
  const ancestorAxis = (element: LineElement): DrawnAxis[] => {
    const placed = drawn.ancestorAxes.get(element);
    const { id } = element.address;
    const ancestor = scope.member.ancestors.find(({ timeline }) => timeline.id === id);
    if (placed === undefined || id === undefined || ancestor === undefined) return [];
    const run = ancestorRuns.get(id) ?? 0;
    ancestorRuns.set(id, run + 1);
    return [
      {
        address: element.address,
        card,
        line: element.y,
        ...placed,
        unit: ancestor.timeline.unit,
        numberType: ancestor.timeline.number_type,
        segments: [],
        maps: [],
        marker: null,
        mark: drawn.marks.get(element) ?? null,
        timestamps: drawn.timestamps.get(element) ?? [],
        ...(run === 0 ? {} : { run }),
      },
    ];
  };
  return drawn.elements.flatMap((element): DrawnAxis[] => {
    if (element.type === "ancestor") return ancestorAxis(element);
    if (element.type !== "timeline" && element.type !== "child") return [];
    const entry = drawn.entries.get(element);
    if (entry === undefined) return [];
    const timeline = entry.manifest;
    const base = {
      address: element.address,
      card,
      line: element.y,
      unit: timeline.unit,
      numberType: timeline.number_type,
      segments: [],
      maps: [],
      marker: drawn.markers.get(element) ?? null,
      mark: null,
    };
    const timestamps = drawn.timestamps.get(element) ?? [];
    const pieces =
      entry === rootEntry
        ? rootPieces(scope).filter(
            (piece) => scope.drawnX(midpoint(piece.start, piece.end)) !== undefined,
          )
        : [entry];
    const taken = new Set<AxisTimestamp>();
    return pieces.map((piece, run): DrawnAxis => {
      const xStart = x(piece.start);
      const xEnd = x(piece.end);
      const start = own(piece, "start");
      const end = own(piece, "end");
      const held = timestamps.filter(
        (item) => !taken.has(item) && xStart <= item.x && item.x <= xEnd,
      );
      for (const item of held) taken.add(item);
      return {
        ...base,
        xStart,
        xEnd,
        start,
        end: piece.open ? null : end,
        drawnEnd: end,
        timestamps: held,
        ...(run === 0 ? {} : { run }),
      };
    });
  });
}
