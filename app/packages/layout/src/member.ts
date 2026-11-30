/**
 * A member drawing: one timeline drawn as a root, every timeline drawn with
 * a line of its own laid out with its bands at its own line, the rows of
 * their children bands laid out together, the ancestor bands, and its
 * elements in descriptor order with its bands' records (`docs/drawing.md` in
 * TimeToShare, sections 6, 7.2, 8.3 and 8.5).
 */

import { bandAddress, type PlaceKey } from "@timetoalign/tilie-core";
import type { GroupFrame, MemberDrawing } from "@timetoalign/tilie-core/drawing";
import {
  type AncestorPiece,
  ancestorBandElements,
  ancestorBands,
  ancestorCentred,
  ancestorCrossSections,
  ancestorLabelElements,
  ancestorLineElements,
  ancestorLineMarks,
  ancestorLines,
  ancestorNames,
  ancestorTimestamps,
  ancestorWedgeElements,
  ancestorY,
  chevrons,
} from "./ancestors.ts";
import {
  ancestorBandRecords,
  type Centred,
  type LineElements,
  type SegmentElement,
} from "./bands.ts";
import type {
  AncestorBand,
  AxisMarker,
  AxisTimestamp,
  AxisWedge,
  DrawnBox,
  ElementRange,
} from "./boxes.ts";
import { type Fitted, prepareTimelines } from "./children.ts";
import type { DrawnElement, MapElement } from "./elements.ts";
import { type CrossingRow, crossingRows, gapElements, type StackLabel } from "./elisions.ts";
import { heights } from "./heights.ts";
import { drawnMember } from "./maps.ts";
import { lineNames, nameElement, type RowName, rowName } from "./names.ts";
import { layoutRow, type PlacedLine, placeLines, type Row, rowsBelow, rowsOf } from "./rows.ts";
import { rowSlots } from "./slots.ts";
import {
  type Context,
  type Entry,
  type Gap,
  type Holder,
  known,
  nth,
  type Scope,
  shown,
  traverse,
} from "./traversal.ts";

/**
 * One member drawing laid out before its horizontal start and its top are
 * known: what the shared start `x0` needs, its height, and its elements and
 * bands once `x0`, the name column `n` and its top are given.
 */
export interface MemberLayout {
  /** The widths of its drawn names, its ancestors' included. */
  readonly names: readonly number[];
  /** Its centred labels: their widths and the proportions they are centred on. */
  readonly centred: readonly Centred[];
  /** The stroke widths of its drawn ancestor lines that run on to the left. */
  readonly chevrons: readonly number[];
  /** Its height `Hm`: the content height `Hc` (section 6.5), the ancestor bands included. */
  readonly height: number;
  /**
   * The number of its card's contents (section 1): its root's row, its root's present bands and
   * its ancestor bands, one on each side holding an ancestor line.
   */
  readonly contentCount: number;
  /** The timeline drawn as a root, traversed, on its card's elided axis where it has one. */
  readonly scope: Scope;
  /**
   * It drawn with the shared start `x0`, the name column `n`, its top `top` and its card's bottom
   * `bottom`, in item coordinates; on its scope's elided axis where its card draws gaps (sections
   * 3.2 and 8.9), the card's own gaps then drawn after it.
   */
  drawAt(x0: number, n: number, top: number, bottom: number): MemberDrawn;
}

/** A gap of a frame drawn across a member card: the ordinates of the card's rows it crosses, and its labels there. */
export interface FramedGap {
  readonly gap: Gap;
  readonly rows: readonly number[];
  readonly labels: readonly StackLabel[];
}

/** A member drawing drawn in its item, in item coordinates. */
export interface MemberDrawn {
  /**
   * Its elements in descriptor order (sections 7.2 and 8.5), its card excluded, its card's own
   * gaps last, each with its continuations, ellipses and labels.
   */
  readonly elements: DrawnElement[];
  /** The gaps of its frame it draws rows of, from the left, which the frame draws (section 8.5). */
  readonly framed: readonly FramedGap[];
  /**
   * The records of its present bands, its timelines in traversal order, each one's top to
   * bottom, held by its card; each range is empty at the end of `elements`, counted from its
   * first element.
   */
  readonly bands: DrawnBox[];
  /** Where a coordinate marker of each of its drawn lines lies, by the line's element. */
  readonly markers: ReadonlyMap<DrawnElement, AxisMarker>;
  /** The mark of each of its drawn ancestor lines at the abscissa 0, by the line's element. */
  readonly marks: ReadonlyMap<DrawnElement, AxisWedge>;
  /** The named timestamps each of its drawn lines and ancestor lines holds, by the line's element. */
  readonly timestamps: ReadonlyMap<DrawnElement, readonly AxisTimestamp[]>;
  /** The entry each of its drawn lines draws, by the line's element (`LineMarker.entry`). */
  readonly entries: ReadonlyMap<DrawnElement, Entry>;
  /**
   * Where each drawing of its ancestor lines lies on its ancestor's own axis, by the drawing's
   * element, on a carried card of a switched frame (section 8.10); empty on a card drawn as
   * written (`AncestorPiece.axis`).
   */
  readonly ancestorAxes: ReadonlyMap<DrawnElement, NonNullable<AncestorPiece["axis"]>>;
  /** The band of each of its drawn ancestor lines, from A1 to Ak (`ancestorBandRecords`). */
  readonly ancestorBands: readonly AncestorBand[];
}

/**
 * Lay out one timeline drawn as a root (sections 3 to 6, and 8.3 for its
 * ancestors) in the card whose place key is `card`, of spacing `S` and
 * margin `V`, a member card of `frame` where one is given, so that the
 * groupstamps of the frame's other members cross it (section 6.6), its
 * line held by `holder`, the block or its group's frame (`layoutScope`).
 */
export function layoutMember(
  context: Context,
  member: MemberDrawing,
  holder: Holder,
  card: PlaceKey,
  S: number,
  V: number,
  frame: GroupFrame | null,
): MemberLayout {
  return layoutScope(traverse(context, member, holder, S, V, frame), card, undefined);
}

/**
 * Lay out the timeline traversed as `scope`, on its elided axis where it
 * has one, in the card whose place key is `card`, by the three passes of
 * section 6.4: every first fit, every row, and the slots of the conversion
 * maps bands of each row's lines; the distances, from the deepest rows up,
 * then the ancestor bands, their rows on the root's side at least as far
 * apart as the ordinates `aligned` of their timelines' lines in the root's
 * drawing alone (section 8.3), and the heights; the ordinates, from the
 * root's line down, once `drawAt` gives the member drawing's start and top.
 * The top row holding a line of `byRoot` is named by the root instead, and
 * the other such rows not at all: a root drawn once behind several groups
 * names none of their members (section 8.8, Drawn once).
 */
export function layoutScope(
  scope: Scope,
  card: PlaceKey,
  aligned: ReadonlyMap<string, number> | undefined,
  byRoot: ReadonlySet<string> = new Set(),
): MemberLayout {
  const { rootEntry } = scope;

  const { root: rootRow, fitted } = rowsOf(scope, prepareTimelines(scope));
  const slots = rowSlots(rootRow, fitted);
  const root = known(layoutRow(rootRow, fitted, slots), rootEntry);
  const ancestors = ancestorLines(scope);
  const bands = ancestorBands(scope, ancestors, rootRow.pitch, root.edges, aligned);
  const { yLocal, Hc } = heights(scope, bands.edges.above, bands.edges.below);

  // One text per row (section 6.6): each ancestor's, then the rows of lines, whose order from
  // the top down is known once their ordinates are. A line that is not displayed hides its name,
  // so the root's row draws none where the root's line is hidden.
  const ancestorTexts = ancestorNames(ancestors).map((item) => rowName(scope, [item]));
  const rowTexts = rowsBelow(rootRow).map((row) => {
    const named = row.lines.some((line) => byRoot.has(line.manifest.id));
    const lines = named ? [rootEntry] : row.lines.filter((line) => line.drawn);
    return { row, named, text: rowName(scope, lineNames(lines)) };
  });
  const drawnNames = [...ancestorTexts, ...rowTexts.map((item) => item.text)].filter(
    (text): text is RowName => text !== undefined,
  );

  const centred = [
    ...ancestorCentred(scope, ancestors),
    ...[...fitted.values()].flatMap((line) => line.prepared.centred),
  ];

  const drawAt = (x0: number, n: number, top: number, bottom: number): MemberDrawn => {
    const yRoot = top + yLocal;
    const rootPlace = { x0, y: yRoot, size: rootRow.size, top, Hc, bottom };
    const placed = placeLines(root, rootRow, rootPlace);
    const drawn = placed.map((line) => line.drawing.elements(line.place));
    const each = <K extends keyof LineElements>(key: K): LineElements[K][number][] => {
      const all: LineElements[K][number][] = [];
      for (const elements of drawn) for (const item of elements[key]) all.push(item);
      return all;
    };
    // Boundaries and segment labels follow their segments' traversal order across lines.
    const bySegment = <T>(items: readonly SegmentElement<T>[]): T[] =>
      items
        .map((item) => ({ at: known(scope.traversalOrder, item.segment), item }))
        .sort((left, right) => left.at - right.at)
        .map(({ item }) => item.element);
    const ordinate = new Map<Row, number>(placed.map((line) => [line.row, line.place.y]));
    const names = [
      ...ancestorTexts.flatMap((text, index) =>
        text === undefined
          ? []
          : [
              nameElement(
                scope,
                text,
                n,
                ancestorY(bands, index, nth(ancestors, index).side, yRoot),
              ),
            ],
      ),
      ...rowTexts
        .map((item) => ({ ...item, y: known(ordinate, item.row) }))
        .sort((left, right) => left.y - right.y)
        // Of the rows named by the root, only the top one draws it.
        .filter((item, index, all) => !item.named || all.findIndex((each) => each.named) === index)
        .flatMap((item) =>
          item.text === undefined ? [] : [nameElement(scope, item.text, n, item.y)],
        ),
    ];
    const ancestorDrawings = ancestorLineElements(scope, ancestors, bands, x0, yRoot);
    const ancestorLinesDrawn = ancestorDrawings.flatMap((drawings) =>
      drawings.map(({ element }) => element),
    );
    // What the ancestor lines' bands draw comes first in each category (section 8.5).
    const ancestorDrawn = ancestorBandElements(scope, ancestors, bands, rootPlace);
    const ancestral = <K extends keyof (typeof ancestorDrawn)[number]>(key: K) =>
      ancestorDrawn.flatMap((part) => [...part[key]]);
    const elements: DrawnElement[] = [
      ...each("flowLines"),
      ...each("maps"),
      ...ancestral("regions"),
      ...each("regions"),
      ...each("jumps"),
      ...each("forks"),
      ...ancestorLinesDrawn,
      ...each("line"),
      ...bySegment(each("boundaries")),
      ...ancestorWedgeElements(scope, ancestors, bands, x0, yRoot),
      ...each("wedges"),
      ...names,
      ...ancestorLabelElements(scope, ancestors, bands, x0, yRoot),
      ...each("wedgeLabels"),
      ...bySegment(each("segmentLeaders")),
      ...ancestral("regionLeaders"),
      ...each("regionLeaders"),
      ...each("jumpLeaders"),
      ...each("stackLeaders"),
      ...bySegment(each("segmentLabels")),
      ...ancestral("regionLabels"),
      ...each("regionLabels"),
      ...each("jumpLabels"),
      ...each("flowLineLabels"),
      ...each("symbols"),
      ...ancestorCrossSections(scope, ancestors, bands, x0, yRoot, [top, bottom]),
      ...each("crossSections"),
    ];
    // The gaps of its card's axis (sections 6.6 and 8.5): the rows each crosses, the ancestor
    // lines first, then each line followed by its maps, in the order their descriptors are
    // written; its own gaps drawn after it, its frame's handed to the frame.
    const framed: FramedGap[] = [];
    const { axis } = scope;
    if (axis !== undefined) {
      const rows: CrossingRow[] = [
        // Each ancestor line, over the stretch it is drawn over (section 8.3).
        ...ancestors.flatMap((ancestor, index) => {
          const line = ancestorDrawings[index]?.[0]?.element;
          if (line === undefined) return [];
          return [{ y: line.y, start: ancestor.start, end: ancestor.right ? null : ancestor.te }];
        }),
        ...placed.flatMap((line, index) => {
          const own = nth(drawn, index);
          const entry = line.drawing.prepared.line;
          const lineRows: CrossingRow[] =
            own.line.length === 0
              ? []
              : [{ y: line.place.y, start: entry.start, end: entry.rootEnd ? null : entry.end }];
          return [...lineRows, ...own.maps.map(mapRow)];
        }),
      ];
      const labelsOf = new Map(each("gapLabels"));
      for (const gap of axis.gaps) {
        const crossing = crossingRows(axis, gap, rows);
        const labels = labelsOf.get(gap) ?? [];
        if (gap.source.framed) {
          framed.push({ gap, rows: crossing, labels });
          continue;
        }
        // A gap that is not displayed draws nothing; only a root's gap between two anchors stays
        // on the axis so, the scale changing there (section 8.8, Drawn once).
        if (!shown(gap.source.style)) continue;
        elements.push(
          ...gapElements(gap, x0 + gap.left, x0 + gap.right, top, bottom, crossing, labels),
        );
      }
    }
    const end = { start: elements.length, end: elements.length };
    const lineMarkers = each("markers");
    const markers = new Map(lineMarkers.map((item) => [item.line, item.marker]));
    const entries = new Map(lineMarkers.map((item) => [item.line, item.entry]));
    const marks = ancestorLineMarks(ancestors, ancestorDrawings);
    const held = ancestorTimestamps(scope, ancestors, ancestorDrawings, x0, [top, bottom]);
    const timestamps = new Map<DrawnElement, readonly AxisTimestamp[]>([
      ...lineMarkers.map((item) => [item.line, item.timestamps] as const),
      ...held,
    ]);
    const ancestorAxes = new Map(
      ancestorDrawings.flatMap((drawings) =>
        drawings.flatMap(({ element, axis }) => (axis === null ? [] : [[element, axis] as const])),
      ),
    );
    return {
      elements,
      framed,
      bands: bandRecords(placed, fitted, card, end),
      markers,
      marks,
      timestamps,
      entries,
      ancestorAxes,
      ancestorBands: ancestorBandRecords(ancestors),
    };
  };

  return {
    scope,
    names: drawnNames.map((item) => item.width),
    centred,
    chevrons: chevrons(ancestors),
    height: Hc,
    contentCount: 1 + root.bands.length + bands.count,
    drawAt,
  };
}

/**
 * The row of a card that a drawn map gives a gap to cross (section 6.6):
 * its ordinate, and the span of the drawing of the timeline it spans that it
 * is drawn over, on an unfolded card (section 8.10) that drawing's in the
 * map's own stretch piece.
 */
export function mapRow(map: MapElement): CrossingRow {
  const { entry } = drawnMember(map);
  return { y: map.yc, start: entry.start, end: entry.rootEnd ? null : entry.end };
}

/**
 * The records of the bands of a member drawing whose lines are placed as
 * `lines` (in traversal order) after the first pass `fitted`, in item
 * coordinates, before its item is placed, each held by the card keyed `card`
 * and given the empty range `range`, since a band draws nothing: for each
 * line, each present band of `TimelineDrawing.bands` (top to bottom) with
 * its address, timeline, facet, level and elements, its line's ordinate
 * `yl`, and its rectangle.
 * Vertically a band above its line runs from `yl − E` to `yl − c`, one below
 * from `yl + c` to `yl + E`, `c` its start and `E` its outer edge (section
 * 6.4, Where a band lies); `y` is the top, `height` the bottom less the top.
 * Horizontally every line's bands, the root's as a child's, run from `x0 +
 * a` to `x0 + b`, `[a, b]` its `Fitted.extent` (section 6.4, Children); `x`
 * is the left, `width` the right less the left.
 */
function bandRecords(
  lines: readonly PlacedLine[],
  fitted: ReadonlyMap<Entry, Fitted>,
  card: PlaceKey,
  range: ElementRange,
): DrawnBox[] {
  return lines.flatMap(({ drawing, place }) => {
    const timeline = drawing.prepared.line.manifest.id;
    const [a, b] = known(fitted, drawing.prepared.line).extent;
    const left = place.x0 + a;
    const right = place.x0 + b;
    const yl = place.y;
    return drawing.bands.map((band): DrawnBox => {
      const top = band.side === "above" ? yl - band.edge : yl + band.start;
      const bottom = band.side === "above" ? yl - band.start : yl + band.edge;
      return {
        kind: "band",
        key: null,
        address: bandAddress(timeline, band.facet),
        holder: card,
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
        range,
        displayed: false,
        band: { timeline, facet: band.facet, level: band.level, elements: band.elements, line: yl },
      };
    });
  });
}
