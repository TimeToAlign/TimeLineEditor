/**
 * The markers band: a timeline's coordinate markers, the wedges of its named
 * timestamps with the stacks of their labels, the cross-section lines of
 * those timestamps, which its timeline's line holds and the band only lays
 * out, and the reach of a line's marks, which ancestor lines share
 * (`docs/drawing.md` in TimeToShare, sections 2, 6.4, Markers, 6.6 and 8.3).
 */

import {
  type ElementAddress,
  idAddress,
  type NamedTimestamp,
  partAddress,
  type TimelineManifest,
} from "@timetoalign/tilie-core";
import {
  cardStamps,
  type ElementKey,
  elementKey,
  namedTimestamps,
  type StampCoordinate,
  TIMESTAMP_LABELS,
  type TimestampLabel,
} from "@timetoalign/tilie-core/drawing";
import type { Real } from "@timetoalign/tilie-core/numbers";
import { type LinePosition, opposite, type PreparedBand, type Side } from "./bands.ts";
import type { AxisTimestamp } from "./boxes.ts";
import type { Style } from "./cascade.ts";
import { LABEL_GAP, MARKER_HEIGHT } from "./constants.ts";
import { FADED_OPACITY } from "./defaults.ts";
import type {
  MarkerElement,
  ShownCoordinate,
  TextElement,
  VerticalLineElement,
} from "./elements.ts";
import { type StackLabel, stackLabelBelow, stackLines } from "./elisions.ts";
import { type Extent, labelExtent } from "./fit.ts";
import { centredLabel } from "./names.ts";
import { add, coordinateText, coordinateValue, negate } from "./numbers.ts";
import { type WedgeCorner, type WedgeOffset, wedgeCorners, wedgeSpan } from "./rotation.ts";
import { carried, cut, gapOf, type Span, type StackItem, type Tiers } from "./stacks.ts";
import {
  type Entry,
  type Gap,
  type Measured,
  maxSize,
  nth,
  type Scope,
  type Styled,
  shown,
} from "./traversal.ts";

/** The reach of the wedges or marks of a line of width `w`: `w / 2 + 13`, and `lines` label lines beyond. */
export const markReach = (scope: Scope, w: number, lines: number, size: number): number =>
  lines === 0 ? w / 2 + MARKER_HEIGHT : w / 2 + MARKER_HEIGHT + LABEL_GAP + lines * scope.h(size);

/** The distance from the axis of a line of width `w` to the inner edge of its mark label line `line`. */
export const markLabelOffset = (scope: Scope, w: number, line: number, size: number): number =>
  w / 2 + MARKER_HEIGHT + LABEL_GAP + (line - 1) * scope.h(size);

/**
 * A wedge's style with its `rotation` read (section 2.5): the value a rule
 * set, else the initial value 0.
 */
export function rotatedStyle(style: Style): Style {
  return style.rotation === null ? { ...style, rotation: 0 } : style;
}

/**
 * The style of what marks a position that has no coordinate (section 6.6:
 * a groupstamp's secondary coordinate where a length of the group is not
 * known, and the frame's line over such a member's card) and of a rejected
 * flow-control element with its label: its opacity `FADED_OPACITY`, the
 * defaults' opacity of ancestor lines, in place of the cascaded one, a rule
 * of the drawing that no style changes.
 */
export function fadedStyle(style: Style): Style {
  return { ...style, opacity: FADED_OPACITY };
}

/**
 * A wedge at `x` of the markers band of the line placed at `at`, the band
 * starting at `start` outwards on `side` and `w` the line's stroke width
 * (section 6.6, Wedges): its tip `start + w / 2` out, and each corner of its
 * base, turned by the style's `rotation` (0 where unset) about the tip, at
 * its offset across and its distance beyond the tip's, that distance added
 * to the tip's before it becomes an ordinate; unturned, its base 13 further
 * out and 6 wide. A named timestamp's wedge is drawn by it, and so is the
 * wedge an editor shows at a position no named timestamp holds (`wedgeAt`).
 */
export function wedgeElement(
  address: ElementAddress,
  style: Style,
  x: number,
  at: LinePosition,
  side: Side,
  start: number,
  w: number,
): MarkerElement {
  const rotated = rotatedStyle(style);
  const tip = start + w / 2;
  const corner = ({ dx, out }: WedgeOffset): WedgeCorner => ({ dx, y: at.yAt(side, tip + out) });
  const [first, second] = wedgeCorners(rotated.rotation ?? 0);
  return {
    type: "wedge",
    address,
    style: rotated,
    x,
    yt: at.yAt(side, tip),
    corners: [corner(first), corner(second)],
  };
}

/**
 * The cross-section line at `x` from `(x, y1)` to `(x, y2)`, one piece of a
 * line across its card less its gap (section 6.6). Every named timestamp's
 * line is drawn by it.
 */
export function crossSectionElement(
  address: ElementAddress,
  style: Style,
  x: number,
  [y1, y2]: readonly [number, number],
): VerticalLineElement {
  return { type: "cross_section", address, style, x, y1, y2 };
}

/**
 * A drawn label of a named timestamp's stack: its element, its text measured, and the coordinate
 * it shows, which only its coordinate label carries.
 */
export interface StampLabel extends Styled, Measured {
  readonly coordinate: ShownCoordinate | undefined;
}

/**
 * The drawn labels of a stack of `timestamp` on `timeline`, in the order of `TIMESTAMP_LABELS`:
 * each label its `display` lists that has a text and whose style, from `styledLabel`, shows it.
 * `own` is the value the stack marks on `timeline`'s axis, null for a secondary coordinate
 * without a value, which draws no coordinate label (section 6.6); a timestamp without a name
 * draws no name label (section 2). The coordinate label alone carries `own`; a markers band and
 * an ancestor line build their stacks alike through this function.
 */
export function stampLabels(
  timestamp: NamedTimestamp,
  timeline: TimelineManifest,
  own: Real | null,
  styledLabel: (word: TimestampLabel) => Styled,
  measured: (owner: Styled, text: string) => Measured,
): StampLabel[] {
  const texts: Readonly<Record<TimestampLabel, string | undefined>> = {
    name: timestamp.name,
    id: timestamp.id,
    coordinate: own === null ? undefined : coordinateText(own, timeline.number_type, timeline.unit),
  };
  return TIMESTAMP_LABELS.filter((word) => timestamp.display.includes(word)).flatMap(
    (word): StampLabel[] => {
      const text = texts[word];
      if (text === undefined) return [];
      const label = styledLabel(word);
      if (!shown(label.style)) return [];
      const coordinate =
        word === "coordinate" && own !== null ? { unit: timeline.unit, value: own } : undefined;
      return [{ ...label, ...measured(label, text), coordinate }];
    },
  );
}

/**
 * A coordinate of a named timestamp marked in a markers band, at its
 * position on the root's axis (section 3.1): its primary coordinate on the
 * band's timeline or a segment joining it, or a secondary one (section 2),
 * with what it draws there: its wedge, its stack of labels and, for its
 * primary coordinate, its cross-section line, each only when its `display`
 * lists it and it is displayed (section 2.4); and the `rotation` its wedge
 * has, drawn or not, which carries its stack (section 6.6).
 */
interface Stamp {
  readonly id: string;
  readonly at: Real;
  readonly primary: boolean;
  readonly rotation: number;
  readonly wedge: Styled | undefined;
  /** Its stack: its drawn labels in the order of `TIMESTAMP_LABELS`. */
  readonly labels: readonly StampLabel[];
  readonly line: Styled | undefined;
}

/** A secondary coordinate's value on the timeline it marks; `null` where it has none (section 6.6). */
interface Secondary {
  readonly value: Real | null;
}

/**
 * The markers band of the timeline drawn with the line `line`, with what its
 * segments without a line join to it (section 6.4, Markers and Segments
 * without a line), `sources` the line and those segments (none when its
 * line is not displayed).
 */
export interface MarkersBand extends PreparedBand {
  /**
   * The drawn cross-section lines of the named timestamps it holds, in the order it places their
   * timestamps, the band drawn from `start` on `side` of the line placed at `at`, each across
   * `span`, the card's top and bottom, less its gap (section 6.6). Each is held by its
   * timeline's line, not by the band: drawn whether or not its wedge or its labels are, whether or
   * not the band is displayed or present, since it takes no room.
   */
  crossSections(at: LinePosition, start: number, side: Side, span: Span): VerticalLineElement[];
  /**
   * Every named timestamp it holds, in the order it places them, with the abscissa of its
   * cross-section line at the line placed at `at`, whether or not that line is drawn: where the
   * alignment anchors joining its timestamp meet it (section 8.7), the card's span `span`; and
   * that line's style; none at a position in a gap, which has no abscissa.
   */
  timestamps(at: LinePosition, span: Span): AxisTimestamp[];
  /**
   * The styles of a wedge and a cross-section line of the band's timeline that no named
   * timestamp holds: the cascade's, the wedge held by the band and the line by the timeline's
   * line, without the rules naming `addresses` (`Cascade.resolveUnaddressed`).
   */
  readonly unnamed: { readonly wedge: Style; readonly crossSection: Style };
  /**
   * The labels of the label stacks of the gaps it places (section 6.4, Markers), each gap's in
   * stack order, each with the distance of its baseline below the gap's ellipsis: from the line
   * its stack starts on among the stacks drawn below the same ellipses (section 6.6), one line
   * after another. A gap's labels are held by the gap and written with its other descriptors
   * (section 8.5).
   */
  elisionLabels(): Map<Gap, StackLabel[]>;
}

/**
 * A markers band before its stacks are tiered (section 6.4, Markers): the
 * stacks of its named timestamps and gaps in the order its first fit takes
 * them, and the band once they are placed in `tiers`, by its own first fit
 * alone or by one first fit over the bands of a row of one band order.
 */
export interface StagedMarkers {
  readonly stacks: readonly StackItem[];
  band(tiers: Tiers): MarkersBand;
}

/**
 * What the markers band of a line holds that no length, spacing, margin or
 * elided axis changes (`markersSource`): its primary stamps, its stamps with
 * a stack and the width of each one's widest label, its drawn wedges, its
 * stacks' labels and the styles of an unnamed wedge and cross-section line.
 */
export interface MarkersSource {
  readonly primaries: readonly Stamp[];
  /** The stamps with a stack, in the order its first fit takes them. */
  readonly withStacks: readonly Stamp[];
  /** The width of the widest label of each of `withStacks`. */
  readonly widths: readonly number[];
  /** Where each of `withStacks` lies in it. */
  readonly stackIndex: ReadonlyMap<Stamp, number>;
  readonly wedges: readonly Stamp[];
  /** The labels of `withStacks`, stack after stack. */
  readonly labels: readonly StampLabel[];
  readonly unnamed: MarkersBand["unnamed"];
}

/**
 * The stamps, labels and styles of the markers band of the timeline drawn
 * with the line `line` (`markersBand`), `sources` the line and the segments
 * joining it: everything the band draws but where it lies.
 */
export function markersSource(scope: Scope, line: Entry, sources: readonly Entry[]): MarkersSource {
  const { cascade, styled, measured } = scope;
  const stampOf = (
    source: Entry,
    timeline: TimelineManifest,
    timestamp: NamedTimestamp,
    at: Real,
    secondary: Secondary | undefined,
    writtenAt: Real | undefined,
  ): Stamp => {
    const primary = secondary === undefined;
    const band = source.bands.markers;
    const banded = shown(band.style);
    const address = idAddress(timestamp.id);
    const coordinates: StampCoordinate = primary ? "primary" : "secondary";
    const lists = (word: (typeof timestamp.display)[number]) => timestamp.display.includes(word);
    const drawn = (item: Styled): Styled | undefined => (shown(item.style) ? item : undefined);
    const keyed = (type: "wedge" | "label", where: typeof address) => ({
      ...elementKey(type, where, timeline, band.key),
      coordinates,
    });
    // The value the wedge marks, on the timeline it marks (section 5.2): a secondary coordinate's
    // as core's `cardStamps` writes it in the timeline's number type, none where it has no value;
    // on a switched card the written coordinate, never the played one (section 8.10).
    const own =
      secondary !== undefined ? secondary.value : (writtenAt ?? add(at, negate(source.start)));
    const labels = !banded
      ? []
      : stampLabels(
          timestamp,
          timeline,
          own,
          (word) => styled(keyed("label", partAddress(address, word)), band.style),
          measured,
        );
    const turned = rotated(styled(keyed("wedge", address), band.style));
    const wedge = own === null ? { ...turned, style: fadedStyle(turned.style) } : turned;
    return {
      id: timestamp.id,
      at,
      primary,
      rotation: wedge.style.rotation ?? 0,
      wedge: banded && lists("wedge") ? drawn(wedge) : undefined,
      labels,
      // A window holds its named timestamps' cross-section lines in its markers band (section
      // 8.10, Windows), which hides them with the rest.
      line:
        primary && lists("cross_section") && (banded || source.line || source.window === null)
          ? drawn(lineOf(scope, source, partAddress(address, "line")))
          : undefined,
    };
  };
  // On a switched card, and in a window of a virtual card, each stamp is drawn at each of its
  // played positions, in the order of the pieces, labelled with its written coordinate (section
  // 8.10).
  const primaries = sources.flatMap((source) => {
    const unfolded = scope.unfolding !== null || source.piece !== null;
    const timeline = source.manifest;
    return namedTimestamps(scope.manifest, timeline.id).flatMap((timestamp) => {
      const value = coordinateValue(timestamp.coordinate, timeline.number_type);
      const at = scope.at(source, value);
      if (at === undefined) return [];
      return [stampOf(source, timeline, timestamp, at, undefined, unfolded ? value : undefined)];
    });
  });
  // A hidden secondary coordinate takes no room.
  const secondaries = sources.flatMap((source) =>
    crossingStamps(scope, source)
      .flatMap(({ timestamp, at, value }) => {
        const played = scope.play(source, at);
        return played === undefined
          ? []
          : [stampOf(source, source.manifest, timestamp, played, { value }, undefined)];
      })
      .filter((stamp) => stamp.wedge !== undefined || stamp.labels.length > 0),
  );
  const stamps = [...primaries, ...secondaries];
  const withStacks = stamps.filter((stamp) => stamp.labels.length > 0);
  const unnamedKey = (type: "wedge" | "cross_section", holder: ElementKey) =>
    elementKey(type, idAddress(line.manifest.id), line.manifest, holder);
  return {
    primaries,
    withStacks,
    widths: withStacks.map((stamp) => Math.max(...stamp.labels.map((label) => label.width))),
    stackIndex: new Map(withStacks.map((stamp, index) => [stamp, index])),
    wedges: stamps.filter((stamp) => stamp.wedge !== undefined),
    labels: withStacks.flatMap((stamp) => stamp.labels),
    unnamed: {
      wedge: cascade.resolveUnaddressed(
        unnamedKey("wedge", line.bands.markers.key),
        line.bands.markers.style,
      ),
      crossSection: cascade.resolveUnaddressed(unnamedKey("cross_section", line.key), line.style),
    },
  };
}

/** The markers band of each source holding no named timestamp, found once (`idleMarkers`). */
const idleBands = new WeakMap<MarkersSource, StagedMarkers>();

/**
 * The markers band of `source` where it holds no named timestamp and the band
 * places no gap's stack: no stack, and the band drawing nothing, 0 wide,
 * whatever its tiers.
 */
function idleMarkers(source: MarkersSource): StagedMarkers {
  const found = idleBands.get(source);
  if (found !== undefined) return found;
  const band: MarkersBand = {
    facet: "markers",
    elements: 0,
    width: 0,
    extents: [],
    centred: [],
    draw: () => ({ wedges: [], wedgeLabels: [] }),
    crossSections: () => [],
    timestamps: () => [],
    elisionLabels: () => new Map(),
    unnamed: source.unnamed,
  };
  const staged: StagedMarkers = { stacks: [], band: () => band };
  idleBands.set(source, staged);
  return staged;
}

/**
 * The markers band of the timeline drawn with the line `line` (section 6.4,
 * Markers): the named timestamps of each of `sources`, the line's own first
 * and then each joined segment's, segment after segment, each one's in
 * canonical order, each at its timeline's start plus its coordinate (section
 * 3.1); then the secondary coordinates on each of `sources` of every named
 * timestamp the card draws whose position its span holds (core's
 * `cardStamps`), source after source, in canonical order of their
 * timestamps, each read on that source's axis. Of each, the wedge and the
 * labels its `display` lists are drawn when they are displayed and its
 * timeline's markers band is displayed; its labels, name, ID and coordinate
 * (sections 5.2 and 5.3), form its stack. The stacks are placed by one first
 * fit, in that order, into tiers counted in lines (`tiersOf`), each stack
 * one item as wide as its widest label, centred on its timestamp's `X`, at
 * its unturned place; a wedge's `rotation`, 0 where no rule sets it, carries
 * its stack (`carried`). After them come the label stacks of the gaps lying
 * on its sources, each centred on `L × um` at full scale and as many lines
 * high as the last line it is drawn on below its ellipsis (`stackLines`), so
 * a stack moved to a later level takes that room. The band holds its wedges
 * and its labels directly and is present when it draws either; it is `w / 2 + 13` wide without a
 * label, `w / 2 + 13 + 2 + T × h(9)` with `T ≥ 1` lines of labels, `w` the
 * stroke width of the line and 9 the largest font size of its drawn labels;
 * it adds to its timeline's extent `[L × u + a, L × u + b]` for every wedge
 * it draws, `a` and `b` the smallest and largest of 0 and its corners'
 * offsets across (`[−3, 3]` unturned), and the extent of every stack where
 * its wedge carries it. A cross-section line is held by its timeline's line,
 * not by the band: it is drawn when its timestamp's `display` lists it and
 * its own display is `inline`, whatever the band's, and takes no room. A
 * wedge, its labels and its cross-section line at a position in a gap are
 * not drawn (section 6.6, Elisions), and that position takes its room all the
 * same. `source` is what the band draws (`markersSource`), found once where
 * the line's preparation is kept.
 */
export function markersBand(
  scope: Scope,
  line: Entry,
  sources: readonly Entry[],
  source: MarkersSource = markersSource(scope, line, sources),
): StagedMarkers {
  const { relativeX, h, a } = scope;
  const { primaries, withStacks, widths, stackIndex, wedges, labels, unnamed } = source;
  // After the coordinates' stacks, the stacks of the gaps of the elisions lying on its sources, in
  // the order of the gaps from the left, each centred on its piece's midpoint at full scale.
  const gaps = (scope.axis?.gaps ?? []).filter(
    (gap) => gap.entry !== undefined && sources.includes(gap.entry) && gap.source.labels.length > 0,
  );
  // A band holding no named timestamp and no gap's stack is alike at every length.
  if (
    primaries.length === 0 &&
    withStacks.length === 0 &&
    wedges.length === 0 &&
    gaps.length === 0
  ) {
    return idleMarkers(source);
  }
  const gapWidest = (gap: Gap) => Math.max(...gap.source.labels.map((label) => label.width));
  // The line each gap's stack starts on below its ellipsis, where the stacks drawn below the
  // ellipses of the card or the frame keep apart (section 6.6): the band takes the room of a stack
  // drawn from line `n` as of a stack `n − 1` lines higher, its first `n − 1` lines empty.
  const startLines = scope.axis === undefined ? undefined : stackLines(scope.axis);
  const firstLineOf = (gap: Gap) => startLines?.get(gap) ?? 1;
  // Where each stack lies: `L × u` of its timestamp.
  const xs = withStacks.map((stamp) => relativeX(stamp.at));
  const items: StackItem[] = withStacks.map((stamp, index) => ({
    x: nth(xs, index),
    lines: stamp.labels.length,
    width: nth(widths, index),
  }));
  for (const gap of gaps) {
    items.push({
      x: scope.L * gap.source.um,
      lines: firstLineOf(gap) - 1 + gap.source.labels.length,
      width: gapWidest(gap),
    });
  }
  return { stacks: items, band: (tiers) => tieredBand(tiers) };

  function tieredBand(tiers: Tiers): MarkersBand {
    const gapLabels = gaps.flatMap((gap) => gap.source.labels);
    const size = gapLabels.length === 0 ? maxSize(labels) : maxSize([...labels, ...gapLabels]);
    const w = line.style["stroke-width"];
    // Where its wedge carries the stack of the stamp at `index` of `withStacks`, the band starting
    // at `start` (0 for the carry alone, which no start moves).
    const carry = (index: number, start: number) =>
      carried(
        nth(withStacks, index).rotation,
        start + w / 2,
        nth(tiers.first, index),
        nth(withStacks, index).labels.length,
        nth(widths, index),
        h(size),
      );
    const vx = withStacks.map((stamp, index) => (stamp.rotation === 0 ? 0 : carry(index, 0).vx));
    const wedgeExtent = ({ at, rotation }: Stamp): Extent => {
      const [left, right] = wedgeSpan(rotation);
      const x = relativeX(at);
      return [x + left, x + right];
    };
    const count = wedges.length + labels.length + gapLabels.length;
    // The gap of the cross-section line of `stamp` in a band drawn from `start` (section 6.6).
    const gap = (stamp: Stamp, at: LinePosition, start: number, side: Side): Span | null => {
      const index = stackIndex.get(stamp);
      const distances = gapOf(
        at.x(stamp.at),
        stamp.rotation,
        start + w / 2,
        stamp.wedge !== undefined,
        index === undefined ? null : { carried: carry(index, start), width: nth(widths, index) },
      );
      if (distances === null) return null;
      const [first, second] = distances.map((distance) => at.yAt(side, distance));
      return [Math.min(first ?? 0, second ?? 0), Math.max(first ?? 0, second ?? 0)];
    };
    const extents: Extent[] = wedges.map(wedgeExtent);
    for (let index = 0; index < withStacks.length; index += 1) {
      extents.push(labelExtent(nth(xs, index) + nth(vx, index), nth(widths, index)));
    }
    for (const gap of gaps) extents.push(labelExtent(scope.L * gap.source.um, gapWidest(gap)));
    return {
      facet: "markers",
      elements: count,
      width: count === 0 ? 0 : markReach(scope, w, tiers.lines, size),
      extents,
      centred: [
        ...withStacks.flatMap((stamp, index) => {
          const x = scope.drawnX(stamp.at);
          if (x === undefined) return [];
          return stamp.labels.map((label) => ({ width: label.width, x, v: nth(vx, index) }));
        }),
        // An elision's label is centred on its gap's middle `xm`, for which `L × u` stands for
        // `xm − x0` (section 6.7).
        ...gaps.flatMap((gap) =>
          gap.source.labels.map((label) => ({ width: label.width, x: (gap.left + gap.right) / 2 })),
        ),
      ],
      draw: (start, side, at) => ({
        wedges: wedges.flatMap(({ wedge, at: position }) =>
          wedge === undefined || at.gap(position) !== undefined
            ? []
            : [wedgeElement(wedge.address, wedge.style, at.x(position), at, side, start, w)],
        ),
        wedgeLabels: withStacks.flatMap((stamp, stack) => {
          if (at.gap(stamp.at) !== undefined) return [];
          const placed = carry(stack, start);
          const towards = placed.inwards ? opposite(side) : side;
          return stamp.labels.map(
            (label, index): TextElement =>
              centredLabel(
                label,
                at.x(stamp.at) + placed.vx,
                at.beyond(towards, at.yAt(side, nth(placed.starts, index)), size),
                label,
                label.coordinate,
              ),
          );
        }),
      }),
      crossSections: (at, start, side, span) =>
        primaries.flatMap((stamp) => {
          const drawn = stamp.line;
          if (drawn === undefined || at.gap(stamp.at) !== undefined) return [];
          return cut(span, gap(stamp, at, start, side)).map((piece) =>
            crossSectionElement(drawn.address, drawn.style, at.x(stamp.at), piece),
          );
        }),
      timestamps: (at, span) =>
        primaries.flatMap((stamp) =>
          at.gap(stamp.at) !== undefined
            ? []
            : [
                {
                  id: stamp.id,
                  x: at.x(stamp.at),
                  line: stamp.line?.style ?? null,
                  segment: { y1: span[0], y2: span[1] },
                },
              ],
        ),
      // A gap's stack is drawn below its ellipsis, its `x` the gap's middle, which the gap gives
      // (section 6.6); its lines `h(s)` high, `s` the band's size, as the room the band takes.
      elisionLabels: () =>
        new Map(
          gaps.map((gap) => [
            gap,
            gap.source.labels.map(
              (label, index): StackLabel => ({
                type: "label",
                address: label.address,
                style: label.style,
                below: stackLabelBelow(firstLineOf(gap) + index, h(size), a(size)),
                anchor: "middle",
                text: label.text,
              }),
            ),
          ]),
        ),
      unnamed,
    };
  }
}

/**
 * The cross-section line at `address` of a named timestamp of `source`, held
 * by the line of `source` (its node, for a segment without a line), not by
 * its markers band, so that hiding the band leaves the line (section 2.1):
 * its address and its cascaded style.
 */
function lineOf(scope: Scope, source: Entry, address: ElementAddress): Styled {
  return scope.styled(
    elementKey("cross_section", address, source.manifest, source.key),
    source.style,
  );
}

/** A wedge's styled element with its `rotation` read, 0 where no rule sets it (`rotatedStyle`). */
function rotated(wedge: Styled): Styled {
  return { ...wedge, style: rotatedStyle(wedge.style) };
}

/**
 * The named timestamps with a secondary coordinate on the timeline of
 * `source` (section 2, core's `cardStamps` of the card in its frame), each at
 * its position on the root's axis with its coordinate on that timeline (`null`
 * where it has none, section 6.6), in the canonical order of
 * `graphical.timestamps`.
 */
function crossingStamps(
  scope: Scope,
  source: Entry,
): { readonly timestamp: NamedTimestamp; readonly at: Real; readonly value: Real | null }[] {
  const card = cardStamps(scope.manifest, scope.member, scope.frame);
  const origin = negate(card.window[0]);
  return (card.secondaries.get(source.manifest.id) ?? []).map(({ timestamp, position, value }) => ({
    timestamp,
    at: add(position, origin),
    value,
  }));
}
