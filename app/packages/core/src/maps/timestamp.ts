/**
 * A timestamp: the cross-section of a timeline at a position.
 *
 * The timestamp of a timeline (the anchor) at a position, exact on the
 * anchor's own axis, is its cross-section there: the anchor, then each
 * member (the anchor's ancestors, whose coordinates follow from its own by
 * the offsets up the tree, and the segments and displayed descendants its
 * line crosses, as the caller lists them) whose span holds the position,
 * each with its coordinate and the value of each of its drawn maps. A
 * **row** is one of those values: a member's own coordinate or one of its
 * maps' values. One row abstraction (`rowAxis`) evaluates a row forward
 * from an anchor position and back from a value to an anchor position;
 * the values a timestamp shows, the position a pointer picks on a row
 * (`snapOnRow`) and the position an edited value gives (`positionFor`)
 * all go through it, so no reader evaluates or inverts a map another way.
 * The rows every reader lists (`timestampRows`), the timestamp as one JSON
 * value (`timestampJson`) and the texts shown for a measure and a missing
 * value are here too, so every reader writes them alike.
 */

import type { NumberType, TimeUnit } from "@timetoalign/timetoshare";
import { numberTypeOf } from "@timetoalign/timetoshare";
import type { Problem } from "../errors.ts";
import { ErrorCode, problem } from "../errors.ts";
import type { Json, JsonObject } from "../json.ts";
import type { Roots } from "../manifest/tree.ts";
import { locateTimeline } from "../manifest/tree.ts";
import type { ConversionMap, NamedTimestamp, TimelineManifest } from "../manifest/types.ts";
import type { CoordinateValue } from "../number/coordinate.ts";
import { axisCoordinate, axisValueOf } from "../number/coordinate.ts";
import { coordinateDict } from "../number/display.ts";
import { clampValue, nearest, snapValue } from "../number/grid.ts";
import { Rational } from "../number/rational.ts";
import type { Real } from "../number/real.ts";
import { compareReal, fromFloat, realOf, toFloat, toRational } from "../number/real.ts";
import type { BlockId } from "../workspace/blocks.ts";
import type { Granularity } from "../workspace/view.ts";
import type { CompileContext, MapEvaluator } from "./compile.ts";
import { compileMap } from "./compile.ts";
import type { Expressed } from "./express.ts";
import { express, expressAs } from "./express.ts";
import type { InversionContext } from "./invert.ts";
import { invert, invertible } from "./invert.ts";
import type { MapResult, MapValue, MeasureKnot, MeasureKnots } from "./values.ts";
import { addValues, floatOf, isMapValue, kindOf } from "./values.ts";

const ZERO = Rational.fromParts(0n, 1n);

/**
 * A timeline as a cross-section reads it: its axis, its length (`null`
 * when unknown) and its drawn maps, in drawing order.
 */
export interface TimelineAxis {
  readonly timeline: string;
  /** The timeline's name, or its whole ID without one. */
  readonly name: string;
  readonly unit: TimeUnit;
  readonly numberType: NumberType;
  readonly length: Real | null;
  /**
   * Where `length` is null, the coordinate on the timeline's own axis at
   * which the drawing the reading crosses it in ends it (its reach there);
   * absent where it is not drawn there. Only which positions cross the
   * timeline (`timestampAt`) reads it: a value past it is still a value of
   * the timeline (`positionFor`).
   */
  readonly reach?: Real;
  readonly maps: readonly ConversionMap[];
  /**
   * The ordinate, in canvas units of its block's drawing, of the drawn line
   * at which the reading crosses the timeline (its own line, an ancestor
   * line, a segment line holding it); absent where it is not drawn there.
   * The rows of a timestamp are listed top to bottom by it (`timestampRows`).
   */
  readonly ordinate?: number;
  /**
   * The ordinate, in the same units, of each map's drawing (by the map's ID)
   * in the card the reading crosses the timeline in; a map drawn nowhere
   * there has no entry. A part's rows are listed top to bottom by these
   * and `ordinate` (`timestampRows`).
   */
  readonly mapOrdinates?: ReadonlyMap<string, number>;
  /**
   * Where the timeline's zero lies, exactly, on the axis of the ancestor
   * holding each map it inherits (by the map's ID): a child lies on its
   * parent's axis at its offset, so an ancestor's map reads the timeline's
   * coordinate `c` at `c + offset`. A map of its own has no entry.
   */
  readonly mapOffsets?: ReadonlyMap<string, Real>;
}

/** `timeline` as a cross-section reads it, with the maps `maps` (those drawn for it, in drawing order). */
export function timelineAxisOf(
  timeline: TimelineManifest,
  maps: readonly ConversionMap[],
): TimelineAxis {
  return {
    timeline: timeline.id,
    name: timeline.name ?? timeline.id,
    unit: timeline.unit,
    numberType: timeline.number_type,
    length: timeline.length === null ? null : realOf(axisCoordinate(timeline.length, timeline)),
    maps,
  };
}

/**
 * A timeline a timestamp may hold: its zero lies `offset` from the anchor's
 * zero, on the anchor's axis, exactly. A member of a group the anchor is a
 * member of, read by the group (a groupstamp's), has a `scale` too: the
 * members of a group start and end together, so its coordinate is the
 * anchor's times its drawn length over the anchor's. Its coordinate at a
 * position `p` on the anchor's axis is `(p − offset) × scale`, `scale` 1
 * where it is not given. Where the length of such a member, or of the
 * anchor's member, is not known, the group gives it no coordinate (one
 * member's length is never carried to another): it is `valueless`, its
 * `scale` (a drawn length over another) only says where its drawing is
 * crossed, and none of its rows has a value.
 */
export interface CrossSectionMember extends TimelineAxis {
  readonly offset: Real;
  readonly scale?: Real;
  readonly valueless?: boolean;
}

/** `member`'s own coordinate at `position` on the anchor's axis, exactly: `(position − offset) × scale`. */
function ownAt(member: CrossSectionMember, position: Rational): Rational {
  const own = position.subtract(toRational(member.offset));
  return member.scale === undefined ? own : own.multiply(toRational(member.scale));
}

/** The position on the anchor's axis of `member`'s own coordinate `own`, exactly: `own / scale + offset`. */
function onAnchorAxis(member: CrossSectionMember, own: Rational): Rational {
  const unscaled = member.scale === undefined ? own : own.divide(toRational(member.scale));
  return unscaled.add(toRational(member.offset));
}

/** Where `member`'s span ends on the anchor's axis: `offset + length / scale`; null for an unknown length. */
function endOnAnchor(member: CrossSectionMember): Rational | null {
  return member.length === null ? null : onAnchorAxis(member, toRational(member.length));
}

/**
 * The ancestors of the timeline `timeline` of `manifest` as members of its
 * cross-section, its parent first, up to its root: each one's zero lies
 * minus the sum of the offsets from the timeline up to it from the
 * timeline's zero, exactly (a parent's coordinate is its child's plus the
 * child's offset), and each carries no map. Empty for a root and for an ID
 * no timeline carries.
 */
export function ancestorMembers(manifest: Roots, timeline: string): CrossSectionMember[] {
  const members: CrossSectionMember[] = [];
  let at = locateTimeline(manifest, timeline);
  let offset = ZERO;
  while (at?.parent !== undefined) {
    const { parent } = at;
    const own = toRational(realOf(axisCoordinate(at.timeline.offset, parent.timeline)));
    offset = offset.subtract(own);
    members.push({ ...timelineAxisOf(parent.timeline, []), offset });
    at = parent;
  }
  return members;
}

/**
 * What a timestamp is read from: the anchor, the members its cross-section
 * may hold (the anchor excluded, in the order given: by the canvas's
 * convention the anchor's ancestors, parent first, then the timelines its
 * line crosses), and the granularity its floats are shown with and its
 * pointer positions picked to. An ancestor's span holds its descendant's,
 * so an ancestor is crossed wherever its descendant is.
 */
export interface CrossSectionSpec {
  readonly block: BlockId;
  readonly granularity: Granularity;
  readonly anchor: TimelineAxis;
  readonly members: readonly CrossSectionMember[];
}

/**
 * Why the expanded rows of a manifest's MeasureMaps are not at hand: there
 * is no server to expand them (`no_server`), the server cannot expand them
 * (`unsupported`), no server answered the request (`unreachable`), its
 * answer is awaited (`pending`), or the server refused the request or its
 * answer lacks a MeasureMap (`failed`, or a `KnotsFailure` holding the
 * server's message where it gave one).
 */
export type KnotsAbsence =
  | "no_server"
  | "unsupported"
  | "unreachable"
  | "pending"
  | "failed"
  | KnotsFailure;

/** A failed expansion of a manifest's MeasureMaps, with the message the server gave for it. */
export interface KnotsFailure {
  readonly failed: string;
}

/** The expanded rows of a manifest's MeasureMaps, or why they are not at hand. */
export type Knots = readonly MeasureKnots[] | KnotsAbsence;

/** One map's value at a timestamp's position; `value` is `null` where the map gives none. */
export interface TimestampMap {
  readonly id: string;
  readonly name: string | null;
  readonly targetUnit: TimeUnit | null;
  readonly value: Expressed | null;
  /**
   * Why the map gives no value when it reads a MeasureMap whose expanded
   * rows are not at hand; `null` for every other map.
   */
  readonly missingKnots: KnotsAbsence | null;
}

/** One crossed timeline's part of a timestamp: its coordinate, in its number type, and its maps' values. */
export interface TimestampPart {
  readonly timeline: string;
  readonly name: string;
  readonly unit: TimeUnit;
  readonly numberType: NumberType;
  readonly position: CoordinateValue;
  readonly maps: readonly TimestampMap[];
}

/** The cross-section of a timeline at a position: the anchor's part first, then each crossed member's. */
export interface Timestamp {
  readonly block: BlockId;
  /** The anchor's timeline. */
  readonly timeline: string;
  /** The granularity of its spec: `decimals` is how many places its floats are shown with. */
  readonly granularity: Granularity;
  readonly parts: readonly TimestampPart[];
}

/** A row of a cross-section: the timeline's own coordinate (`map` `null`) or the value of its map `map`. */
export interface Row {
  readonly timeline: string;
  readonly map: string | null;
}

/**
 * A row read both ways. Forward, from a position on the anchor's axis to
 * the row's value; backward, from a value to the position on the anchor's
 * axis where the row takes it.
 */
export interface RowAxis {
  readonly row: Row;
  /** The timeline the row belongs to; the anchor's offset is 0. */
  readonly member: CrossSectionMember;
  /** Where the member starts on the anchor's axis: its offset, exactly. */
  readonly start: Rational;
  /** The unit of the row's values: the member's for its coordinate, the map's target unit (`null` where it names none). */
  readonly unit: TimeUnit | null;
  /** The number type of the row's values: the member's for its coordinate, its target unit's for a map (`null` without one). */
  readonly numberType: NumberType | null;
  /** Whether a value of the row leads back to one position over the member's span: always for a coordinate; for a map, while it is invertible there. */
  readonly invertible: boolean;
  /** Why a map reading a MeasureMap without its expanded rows gives nothing; `null` for every other row. */
  readonly missingKnots: KnotsAbsence | null;
  /**
   * The row's raw value at `position` on the anchor's axis: the member's
   * coordinate (`position` minus the offset, times the scale, written in the
   * member's number type), or the map's result there; `undefined` where it
   * gives none.
   */
  valueAt(position: Rational): MapResult | undefined;
  /** The row's value at `position` as readers show it, on its unit; `null` where it gives none. */
  expressedAt(position: Rational): Expressed | null;
  /**
   * The position on the anchor's axis at which the row takes `value`,
   * exact: a map's inverse over the member's span `[0, length]`, settled on
   * the member's axis (a float on a fraction axis to the nearest multiple
   * of `1 / denominator`, any value on an int axis to the nearest integer,
   * an exact value kept), divided by the scale, the offset added, settled on the anchor's axis
   * alike; a coordinate is the value itself. `null` where none is: the map
   * is not invertible over the span or gives the value nowhere. The
   * position is not held to the member's span.
   */
  positionOf(value: MapValue): Rational | null;
}

/** The compile context `knots` give, and why a MeasureMap's rows are missing when a map lacks them. */
interface Reading {
  readonly context: CompileContext;
  readonly absence: KnotsAbsence;
}

function readingOf(knots: Knots): Reading {
  return typeof knots === "string" || "failed" in knots
    ? { context: {}, absence: knots }
    : { context: { knots }, absence: "failed" };
}

/** The member named `timeline`: the anchor at offset 0, else the member given. */
function memberOf(spec: CrossSectionSpec, timeline: string): CrossSectionMember | undefined {
  if (spec.anchor.timeline === timeline) return { ...spec.anchor, offset: ZERO };
  return spec.members.find((member) => member.timeline === timeline);
}

/**
 * The position an inverse or a sum gives, on an axis of `numberType`: a
 * float on a fraction axis the nearest multiple of `1 / denominator`, any
 * value on an int axis the nearest integer (a tie going up both times); an
 * exact value on a fraction or float axis, and a float on a float axis, as
 * it is.
 */
function settled(value: Real, numberType: NumberType, granularity: Granularity): Rational {
  const exact = toRational(value);
  if (numberType === "int") return nearest(exact, 1n);
  if (numberType === "fraction" && typeof value === "number") {
    return nearest(exact, BigInt(granularity.denominator));
  }
  return exact;
}

/**
 * How `member` reads its map `map` with `reading`'s rows: the map compiled,
 * the offset an inherited map reads the member's coordinate at on its
 * holder's axis (none for a map of its own), and the member's coordinate
 * `x` as the map takes it, `x` plus that offset.
 */
function mapReaderOf(
  member: CrossSectionMember,
  map: ConversionMap,
  reading: Reading,
): {
  readonly evaluator: MapEvaluator;
  readonly offset: Real | undefined;
  readonly read: (x: CoordinateValue) => MapValue;
} {
  const evaluator = compileMap(map, reading.context);
  const offset = member.mapOffsets?.get(map.id);
  const shift = offset === undefined ? undefined : expressAs(toRational(offset), member.numberType);
  return { evaluator, offset, read: shift === undefined ? (x) => x : (x) => addValues(x, shift) };
}

/**
 * What `member`'s map, read at `offset` on its holder's axis (none for a
 * map of its own), is inverted over: the member's span `[0, length]`
 * shifted by the offset, with `reading`'s rows.
 */
function inversionIn(
  member: CrossSectionMember,
  offset: Real | undefined,
  reading: Reading,
): InversionContext {
  return {
    ...reading.context,
    span: {
      start: offset ?? ZERO,
      end:
        member.length === null || offset === undefined
          ? member.length
          : toRational(member.length).add(toRational(offset)),
    },
  };
}

function axisOf(
  spec: CrossSectionSpec,
  member: CrossSectionMember,
  map: ConversionMap | null,
  reading: Reading,
): RowAxis {
  const start = toRational(member.offset);
  const coordinate = (position: Rational): CoordinateValue | undefined =>
    expressAs(ownAt(member, position), member.numberType);
  const onAnchor = (own: Real): Rational =>
    settled(
      onAnchorAxis(member, settled(own, member.numberType, spec.granularity)),
      spec.anchor.numberType,
      spec.granularity,
    );
  const row: Row = { timeline: member.timeline, map: map === null ? null : map.id };
  if (map === null) {
    return {
      row,
      member,
      start,
      unit: member.unit,
      numberType: member.numberType,
      invertible: true,
      missingKnots: null,
      valueAt: coordinate,
      expressedAt: (position) => {
        const value = coordinate(position);
        return value === undefined
          ? null
          : { unit: member.unit, numberType: member.numberType, value };
      },
      positionOf: (value) => onAnchor(toRational(value)),
    };
  }
  const { evaluator, offset, read } = mapReaderOf(member, map, reading);
  const { targetUnit } = evaluator;
  const unread = (x: Real): Real => {
    if (offset === undefined) return x;
    if (typeof x === "number") return x - floatOf(offset);
    return x.subtract(toRational(offset));
  };
  // Only an inverse reads the span, so it is settled on the first one asked.
  let inversion: InversionContext | undefined;
  const inversionOf = (): InversionContext => {
    inversion ??= inversionIn(member, offset, reading);
    return inversion;
  };
  const valueAt = (position: Rational): MapResult | undefined => {
    const x = coordinate(position);
    return x === undefined ? undefined : evaluator.evaluate(read(x));
  };
  let solvable: boolean | undefined;
  return {
    row,
    member,
    start,
    unit: targetUnit,
    numberType: targetUnit === null ? null : numberTypeOf({ unit: targetUnit }),
    get invertible() {
      solvable ??= invertible(map, inversionOf());
      return solvable;
    },
    missingKnots: evaluator.missingKnots ? reading.absence : null,
    valueAt,
    expressedAt: (position) => {
      const result = valueAt(position);
      return result === undefined ? null : (express(result, targetUnit) ?? null);
    },
    positionOf: (value) => {
      const x = invert(map, value, inversionOf());
      return x === null ? null : onAnchor(unread(x));
    },
  };
}

function axisIn(spec: CrossSectionSpec, row: Row, reading: Reading): RowAxis | null {
  const member = memberOf(spec, row.timeline);
  if (member === undefined) return null;
  if (row.map === null) return axisOf(spec, member, null, reading);
  const map = member.maps.find((item) => item.id === row.map);
  return map === undefined ? null : axisOf(spec, member, map, reading);
}

/** Whether `row` of `spec`, a map's, is invertible (`RowAxis.invertible`), without reading it. */
function rowInvertible(spec: CrossSectionSpec, row: Row, reading: Reading): boolean {
  const member = memberOf(spec, row.timeline);
  const map = member?.maps.find((item) => item.id === row.map);
  if (member === undefined || map === undefined) return false;
  return invertible(map, inversionIn(member, member.mapOffsets?.get(map.id), reading));
}

/**
 * The row `row` of `spec` read both ways, its maps compiled with `knots`
 * (the expanded rows of the manifest's MeasureMaps, or why they are not at
 * hand); `null` where the spec has no such timeline or the timeline no
 * such map.
 */
export function rowAxis(
  spec: CrossSectionSpec,
  row: Row,
  knots: Knots = "no_server",
): RowAxis | null {
  return axisIn(spec, row, readingOf(knots));
}

/** Whether the own coordinate `own` lies on the closed span `[0, length]`, unbounded above for an unknown length. */
function withinSpan(own: Rational, length: Real | null): boolean {
  return own.numerator >= 0n && (length === null || compareReal(own, length) <= 0);
}

/**
 * Whether `member`'s closed span on the anchor's axis, `[offset, offset +
 * end / scale]`, holds `position`: `end` its length, else its `reach`
 * (where its drawing ends it), else unbounded above.
 */
function crosses(member: CrossSectionMember, position: Rational): boolean {
  return withinSpan(ownAt(member, position), member.length ?? member.reach ?? null);
}

/**
 * The members of a cross-section by the spans they hold on the anchor's
 * axis, as doubles: the members of positive or no scale, whose span is the
 * interval `[offset, offset + bound / scale]` (`bound` their length, else
 * their reach, else unbounded above), its start the double nearest to the
 * exact offset and its end a double no smaller than the double nearest to
 * the exact end (`spanEnd`), sorted by start (`starts`, `ends`, `members`
 * the member's index), with the largest end of every subtree of the
 * implicit balanced tree over that order at its middle (`reach`); and the
 * other members (`unindexed`: of a scale that is no finite normal positive
 * double, or whose end no double bounds), which every position tests.
 */
interface SpanIndex {
  readonly starts: Float64Array;
  readonly ends: Float64Array;
  readonly reach: Float64Array;
  readonly members: Int32Array;
  readonly unindexed: readonly number[];
}

const spanIndices = new WeakMap<readonly CrossSectionMember[], SpanIndex>();

const DOUBLE_EXACT = 2n ** 53n;

/**
 * The double nearest to `value`, ties to even (`toFloat`): where its
 * numerator and denominator are both doubles exactly, their quotient as a
 * double, which IEEE 754 division rounds so; else `toFloat`.
 */
export function nearestDouble(value: Rational): number {
  const { numerator, denominator } = value;
  return numerator <= DOUBLE_EXACT && numerator >= -DOUBLE_EXACT && denominator <= DOUBLE_EXACT
    ? Number(numerator) / Number(denominator)
    : toFloat(value);
}

/** The double nearest to a value of a `Real`: a float as it is (its value is exact). */
const nearestOf = (value: Real): number =>
  typeof value === "number" ? value : nearestDouble(value);

/** The smallest positive normal double: below it a double holds its value only to an absolute error. */
const SMALLEST_NORMAL = 2 ** -1022;

/**
 * An upper bound, as a double, of the double nearest to `offset + length /
 * scale`, each operand given as the double nearest to its exact value
 * (rounding keeps the order, so an exact value below the smallest normal
 * double rounds below it too): a length below the smallest normal double
 * is taken as that double, an upper bound of it; the bound computed in
 * doubles, then raised by 2^-48 of the operands' magnitudes, beyond the
 * error of the roundings of the operands, of the division and of the sum
 * (each within 2^-53 of its result) and of the nearest double to the exact
 * end, and by eight of the smallest subnormal, beyond their error where
 * they underflow. Positive infinity where it overflows; null where no
 * double bounds it: a scale that is not a finite normal positive double
 * (a scale beyond the doubles' range rounds to an infinity, which says
 * nothing of its quotient), or an infinite operand making the bound not a
 * number or negative infinity.
 */
export function spanEnd(offset: number, length: number, scale: number): number | null {
  if (!(scale >= SMALLEST_NORMAL && scale < Number.POSITIVE_INFINITY)) return null;
  const quotient = Math.max(length, SMALLEST_NORMAL) / scale;
  const end = offset + quotient;
  const raised = end + (Math.abs(offset) + Math.abs(quotient)) * 2 ** -48 + 8 * Number.MIN_VALUE;
  return Number.isNaN(raised) || raised === Number.NEGATIVE_INFINITY ? null : raised;
}

/** The span index of `members`, once per members array (a cross-section is never changed). */
function spanIndexOf(members: readonly CrossSectionMember[]): SpanIndex {
  const known = spanIndices.get(members);
  if (known !== undefined) return known;
  const count = members.length;
  const starts = new Float64Array(count);
  const ends = new Float64Array(count);
  const indexed: number[] = [];
  const unindexed: number[] = [];
  for (let at = 0; at < count; at += 1) {
    const member = members[at] as CrossSectionMember;
    const scale = member.scale === undefined ? 1 : nearestOf(member.scale);
    const start = nearestOf(member.offset);
    const bound = member.length ?? member.reach ?? null;
    const end =
      bound === null
        ? scale >= SMALLEST_NORMAL && scale < Number.POSITIVE_INFINITY
          ? Number.POSITIVE_INFINITY
          : null
        : spanEnd(start, nearestOf(bound), scale);
    if (end === null || Number.isNaN(start)) {
      unindexed.push(at);
    } else {
      starts[at] = start;
      ends[at] = end;
      indexed.push(at);
    }
  }
  // Compared, not subtracted: two starts beyond the doubles' range are equal infinities.
  indexed.sort((left, right) => {
    const a = starts[left] as number;
    const b = starts[right] as number;
    return a < b ? -1 : a > b ? 1 : left - right;
  });
  const sorted = indexed.length;
  const index: SpanIndex = {
    starts: new Float64Array(sorted),
    ends: new Float64Array(sorted),
    reach: new Float64Array(sorted),
    members: Int32Array.from(indexed),
    unindexed,
  };
  indexed.forEach((member, at) => {
    index.starts[at] = starts[member] as number;
    index.ends[at] = ends[member] as number;
  });
  const build = (low: number, high: number): number => {
    if (low >= high) return Number.NEGATIVE_INFINITY;
    const middle = (low + high) >>> 1;
    const reach = Math.max(
      index.ends[middle] as number,
      build(low, middle),
      build(middle + 1, high),
    );
    index.reach[middle] = reach;
    return reach;
  };
  build(0, sorted);
  spanIndices.set(members, index);
  return index;
}

/**
 * How the members of a cross-section derive from those of another one on a
 * common axis (`shiftedMembers`): `base`'s members but its anchor's (`own`,
 * −1 for none), in order, each at its offset less `zero` (the anchor's zero
 * on that axis), then `rest`, `count` of them in all.
 */
interface Shifted {
  readonly base: readonly CrossSectionMember[];
  readonly zero: Rational;
  readonly own: number;
  readonly count: number;
}

const shiftedFrom = new WeakMap<readonly CrossSectionMember[], Shifted>();

/**
 * The members of a cross-section anchored on a timeline whose zero lies at
 * `zero` on the axis `base`'s members are placed on (each one's offset its
 * zero there): `base`'s members but the anchor itself (at the index `own`,
 * −1 where it is none of them), in order, each at its offset less `zero`,
 * exactly, then `rest`. The members' spans are then found through `base`'s
 * index, kept once per `base` array however many anchors read it: a
 * position `p` on the anchor's axis lies at `p + zero` on `base`'s, exactly,
 * so a member's shifted span holds `p` exactly where its span in `base`
 * holds `p + zero`; each of `rest` is tested at every position.
 */
export function shiftedMembers(
  base: readonly CrossSectionMember[],
  zero: Rational,
  own: number,
  rest: readonly CrossSectionMember[] = [],
): readonly CrossSectionMember[] {
  const origin = zero.numerator === 0n;
  const members: CrossSectionMember[] = [];
  base.forEach((member, at) => {
    if (at === own) return;
    // At a zero of 0 a member whose offset is exact already is its own shift.
    const { offset } = member;
    members.push(
      origin && offset instanceof Rational
        ? member
        : { ...member, offset: toRational(offset).subtract(zero) },
    );
  });
  members.push(...rest);
  shiftedFrom.set(members, { base, zero, own, count: members.length });
  return members;
}

/**
 * The indices, ascending, of the members of `members` that `position` may
 * cross: every one whose double span holds the double nearest to
 * `position`, and every unindexed one. Rounding to the nearest double keeps
 * the order (`a ≤ b` gives `nearestDouble(a) ≤ nearestDouble(b)`) and each
 * double end bounds the nearest double to the exact end (`spanEnd`), so
 * every member whose exact span holds `position` is among them; `crosses`
 * decides, exactly, on these alone. Members made by `shiftedMembers` are
 * found through their base's index at the shifted position, and every one
 * of their `rest`.
 */
export function crossingCandidates(
  members: readonly CrossSectionMember[],
  position: Rational,
): number[] {
  const shifted = shiftedFrom.get(members);
  if (shifted !== undefined && shifted.count === members.length) {
    const { base, zero, own } = shifted;
    const derived = base.length - (own >= 0 && own < base.length ? 1 : 0);
    const found = crossingCandidates(base, position.add(zero)).flatMap((at) =>
      at === own ? [] : [own >= 0 && at > own ? at - 1 : at],
    );
    for (let at = derived; at < members.length; at += 1) found.push(at);
    return found;
  }
  const { starts, ends, reach, members: order, unindexed } = spanIndexOf(members);
  const at = nearestDouble(position);
  const found = [...unindexed];
  const visit = (low: number, high: number): void => {
    if (low >= high) return;
    const middle = (low + high) >>> 1;
    if ((reach[middle] as number) < at) return;
    visit(low, middle);
    if ((starts[middle] as number) > at) return;
    if ((ends[middle] as number) >= at) found.push(order[middle] as number);
    visit(middle + 1, high);
  };
  visit(0, starts.length);
  return found.sort((left, right) => left - right);
}

function partOf(
  spec: CrossSectionSpec,
  member: CrossSectionMember,
  position: Rational,
  reading: Reading,
): TimestampPart {
  const value = axisOf(spec, member, null, reading).valueAt(position);
  if (value === undefined || !isMapValue(value)) {
    throw new RangeError(`${position} is no ${member.numberType} value`);
  }
  // Every map reads the one coordinate (`RowAxis.expressedAt` of its row).
  const maps = member.maps.map((map): TimestampMap => {
    const { evaluator, read } = mapReaderOf(member, map, reading);
    const { targetUnit } = evaluator;
    const result = evaluator.evaluate(read(value));
    return {
      id: map.id,
      name: map.name ?? null,
      targetUnit,
      value: result === undefined ? null : (express(result, targetUnit) ?? null),
      missingKnots: evaluator.missingKnots ? reading.absence : null,
    };
  });
  return {
    timeline: member.timeline,
    name: member.name,
    unit: member.unit,
    numberType: member.numberType,
    position: value,
    maps,
  };
}

/**
 * The timestamp of `position`, exact on the anchor's axis: the anchor's
 * part, then the part of each member, in the order given, whose closed
 * span `[offset, offset + length]` holds the position (a boundary two
 * contiguous members share is crossed by both). Each part's coordinate is
 * the position minus its offset, written in its number type, and each map
 * is evaluated there in the order given. `knots` are the expanded rows of
 * the manifest's MeasureMaps, or why they are not at hand (`no_server`
 * when not given); a map reading a MeasureMap without its rows gives no
 * value and says why (`failed` when the rows given lack it).
 */
export function timestampAt(
  spec: CrossSectionSpec,
  position: Rational,
  knots: Knots = "no_server",
): Timestamp {
  const reading = readingOf(knots);
  const anchor: CrossSectionMember = { ...spec.anchor, offset: ZERO };
  const crossed = crossingCandidates(spec.members, position).flatMap((at) => {
    const member = spec.members[at] as CrossSectionMember;
    return crosses(member, position) ? [member] : [];
  });
  return {
    block: spec.block,
    timeline: spec.anchor.timeline,
    granularity: spec.granularity,
    parts: [anchor, ...crossed].map((member) => partOf(spec, member, position, reading)),
  };
}

/** A row's raw value at `position` as an exact number; `undefined` where it gives none or no number. */
function numberAt(axis: RowAxis, position: Rational): Rational | undefined {
  const value = axis.valueAt(position);
  return value === undefined || !isMapValue(value) ? undefined : toRational(value);
}

function magnitude(value: Rational): Rational {
  return value.numerator < 0n ? ZERO.subtract(value) : value;
}

/**
 * The position a pointer picks on a map's row: the map's value at the
 * pointer, snapped on the value's axis within half the values' spread over
 * the pointer's reach, then brought back exactly; `null` where the row has
 * no inverse there or no number.
 */
function snappedOnValues(
  axis: RowAxis,
  position: Rational,
  reach: Rational,
  granularity: Granularity,
): Rational | null {
  const value = axis.valueAt(position);
  if (value === undefined || !isMapValue(value) || !axis.invertible) return null;
  const v = toRational(value);
  const below = numberAt(axis, position.subtract(reach));
  const above = numberAt(axis, position.add(reach));
  if (below === undefined || above === undefined) return null;
  const spread = magnitude(above.subtract(below)).multiply(Rational.fromParts(1n, 2n));
  if (spread.numerator === 0n) return null;
  const snapped = snapValue(v, spread, axis.numberType ?? kindOf(value), granularity);
  return axis.positionOf(snapped);
}

/**
 * The position on the anchor's axis a pointer picks on the row `row`
 * (exact): `p` is the pointer, in units from the anchor's zero, `h` half a
 * device pixel in the anchor's units.
 *
 * - A member of an int axis (samples, ticks, pixels), on its coordinate's
 *   row and on every map's row alike: the integer nearest to `p` minus the
 *   offset (a tie going up), the offset added, so such a timeline steps by
 *   1 whatever the granularity; no map's value axis decides its step.
 * - Any other member's own coordinate: the simplest value of the member's
 *   number type within `h` of `p` minus the offset (`snapValue`), the
 *   offset added.
 * - A map's value of any other member: `v`, the map's value at `p`, is snapped within `hv`,
 *   half the absolute difference of its values at `p − h` and `p + h`,
 *   under the cap of the map's target number type (the value's own kind
 *   where the map names no target unit); the snapped value is inverted
 *   exactly (`RowAxis.positionOf`). A map without an inverse there, a
 *   value that is no number, or one whose inverse gives nothing falls back
 *   to the member's own coordinate.
 *
 * The result is held to the member's span within the anchor's `[0,
 * length]`.
 *
 * @throws {RangeError} if `p` is not finite, `h` is not finite and
 *   positive, or the spec has no such row.
 */
export function snapOnRow(
  spec: CrossSectionSpec,
  row: Row,
  p: number,
  h: number,
  knots: Knots = "no_server",
): Rational {
  if (!Number.isFinite(p)) throw new RangeError(`the position ${p} is not finite`);
  if (!Number.isFinite(h) || h <= 0) {
    throw new RangeError(`half a pixel of ${h} units is not finite and positive`);
  }
  const reading = readingOf(knots);
  const axis = axisIn(spec, row, reading);
  if (axis === null) {
    throw new RangeError(
      `the cross-section has no row ${row.map ?? "coordinate"} of '${row.timeline}'`,
    );
  }
  const position = fromFloat(p);
  const reach = fromFloat(h);
  const { member, start } = axis;
  const stepsByOne = member.numberType === "int";
  const own = (): Rational => {
    const at = ownAt(member, position);
    const scaled = member.scale === undefined ? reach : reach.multiply(toRational(member.scale));
    const snapped = stepsByOne
      ? nearest(at, 1n)
      : snapValue(at, scaled, member.numberType, spec.granularity);
    const found = axisOf(spec, member, null, reading).positionOf(snapped);
    if (found === null) throw new Error("a coordinate leads back to its position");
    return found;
  };
  const onValues = row.map !== null && !stepsByOne;
  const picked =
    (onValues ? snappedOnValues(axis, position, reach, spec.granularity) : null) ?? own();
  const end = endOnAnchor(member);
  const last = spec.anchor.length;
  const high = end === null || (last !== null && compareReal(end, last) > 0) ? last : end;
  return clampValue(picked, start.numerator < 0n ? ZERO : start, high);
}

/**
 * A pinned timestamp: what it is read from, the expanded MeasureMaps it was
 * read with (or why they are not at hand), the timestamp itself, and the
 * named timestamp it shows (`null` for an unnamed one), whose timeline is
 * the anchor.
 */
export interface Pin {
  readonly spec: CrossSectionSpec;
  readonly knots: Knots;
  readonly timestamp: Timestamp;
  readonly named: NamedTimestamp | null;
}

/** `pin` moved to `position` on its anchor's axis, its timestamp read anew. */
export function pinAt(pin: Pin, position: Rational): Pin {
  return { ...pin, timestamp: timestampAt(pin.spec, position, pin.knots) };
}

function refused(message: string): Problem {
  return problem(ErrorCode.invalidValue, message, []);
}

/**
 * The position on the pin's anchor axis, exact, at which the row `row`
 * takes the edited `value` (read by `parseAxisValue`), through the row's
 * `positionOf`. Refused, each as `invalid_value` at `[]`: a row of a
 * timeline the timestamp does not show, a map its timeline does not draw, a
 * row of a `valueless` member,
 * a value no position gives (the map is not invertible over its
 * timeline's span, or gives the value nowhere), a position outside the
 * timeline's `[0, length]`, and one outside the anchor's (an ancestor's
 * value beyond the anchor's span).
 */
export function positionFor(pin: Pin, row: Row, value: Rational): Rational | Problem {
  const { timeline } = row;
  if (!pin.timestamp.parts.some((part) => part.timeline === timeline)) {
    return refused(`the timestamp shows no '${timeline}'`);
  }
  const axis = rowAxis(pin.spec, row, pin.knots);
  if (axis === null) return refused(`'${timeline}' shows no map '${row.map}'`);
  if (axis.member.valueless === true) return refused(`'${timeline}' has no value here`);
  const position = axis.positionOf(value);
  if (position === null) return refused(`no position on '${timeline}' gives ${value}`);
  const outside = (own: Rational, name: string, length: Real | null): Problem | null => {
    if (withinSpan(own, length)) return null;
    const span = length === null ? "at least 0" : `0 to ${toRational(length)}`;
    return refused(`${own} lies outside '${name}' (${span})`);
  };
  const { anchor } = pin.spec;
  return (
    outside(ownAt(axis.member, position), timeline, axis.member.length) ??
    outside(position, anchor.timeline, anchor.length) ??
    position
  );
}

/** What a measure is shown as: its name, else its number, else its count. */
export function measureText(record: MeasureKnot): string {
  return record.name !== "" ? record.name : String(record.number ?? record.count);
}

/** What each reason a MeasureMap's rows are missing says. */
const MISSING_KNOTS_TEXTS: { readonly [absence in Exclude<KnotsAbsence, KnotsFailure>]: string } = {
  no_server: "needs a server to expand its measure map",
  unsupported: "the server cannot expand measure maps",
  unreachable: "no server answered, so its measure map is not expanded",
  pending: "waiting for the server",
  failed: "the server did not expand its measure map",
};

/**
 * What a map that gives no value says instead: why its MeasureMap's rows
 * are missing (a failure followed by the server's message where it gave
 * one), or, for any other map, that it has no value at the position (the
 * position lies outside its domain).
 */
export function missingValueText(map: Pick<TimestampMap, "missingKnots">): string {
  const missing = map.missingKnots;
  if (missing === null) return "no value here";
  if (typeof missing === "string") return MISSING_KNOTS_TEXTS[missing];
  return `${MISSING_KNOTS_TEXTS.failed}: ${missing.failed}`;
}

/** What every row of a `valueless` member says instead of a value. */
export const VALUELESS_TEXT = "no value: a length in the group is not known";

/**
 * One row of a pinned timestamp as every reader lists it: its row, the
 * timeline it belongs to, its label (the timeline's name for its
 * coordinate; a map's name, else the unit it converts to, else its ID: the
 * ID stays the row's `row.map`), its value (`null` where it has
 * none; a CombinationMap's outputs are one value), the text shown instead
 * of a missing value, and whether an edited value moves the timestamp.
 */
export interface TimestampRow {
  readonly row: Row;
  readonly timeline: string;
  readonly label: string;
  readonly value: Expressed | null;
  readonly missing: string | null;
  readonly editable: boolean;
}

/** A map's label: its name, else the unit it converts to, else (no target unit) its ID. */
function mapLabel(map: TimestampMap): string {
  return map.name ?? map.targetUnit ?? map.id;
}

/**
 * The labels of one list, in order, each label that another entry of the list carries too
 * followed by its entry's ID in parentheses ("seconds (cmap_2)"), so no two entries read alike;
 * a label no other entry carries, or that is its entry's ID, stays as it is.
 */
export function distinctLabels(
  entries: readonly { readonly label: string; readonly id: string }[],
): string[] {
  const counts = new Map<string, number>();
  for (const { label } of entries) counts.set(label, (counts.get(label) ?? 0) + 1);
  return entries.map(({ label, id }) =>
    (counts.get(label) ?? 0) > 1 && label !== id ? `${label} (${id})` : label,
  );
}

/** The order of two ordinates, top first, an absent one after every present one. */
function topDown(above: number | undefined, below: number | undefined): number {
  if (above === undefined || below === undefined) {
    return (above === undefined ? 1 : 0) - (below === undefined ? 1 : 0);
  }
  return above - below;
}

/**
 * The rows of `pin`'s timestamp in order: its parts top to bottom where the
 * reading crosses each one's timeline (its `ordinate` in the spec), and
 * within a part its rows top to bottom as they are drawn: its coordinate at
 * that `ordinate`, each map at its entry of the timeline's `mapOrdinates`.
 * Both sorts are stable, every part or row without an ordinate after those
 * with one, so a part without ordinates lists its coordinate, then its maps
 * in drawing order. A coordinate is editable; a map while it is
 * invertible over its timeline's span. Every row of a `valueless` member has
 * no value, says `VALUELESS_TEXT` instead and is not editable. The
 * timestamp's own parts keep the anchor first.
 */
export function timestampRows(pin: Pin): TimestampRow[] {
  const reading = readingOf(pin.knots);
  const axes = new Map<string, TimelineAxis & { readonly valueless?: boolean }>();
  for (const axis of [pin.spec.anchor, ...pin.spec.members]) {
    if (!axes.has(axis.timeline)) axes.set(axis.timeline, axis);
  }
  const parts = pin.timestamp.parts.toSorted((a, b) =>
    topDown(axes.get(a.timeline)?.ordinate, axes.get(b.timeline)?.ordinate),
  );
  return parts.flatMap((part) => {
    const { timeline } = part;
    const axis = axes.get(timeline);
    const valueless = axis?.valueless === true;
    const coordinate: TimestampRow = {
      row: { timeline, map: null },
      timeline,
      label: part.name,
      value: valueless
        ? null
        : { unit: part.unit, numberType: part.numberType, value: part.position },
      missing: valueless ? VALUELESS_TEXT : null,
      editable: !valueless,
    };
    const labels = distinctLabels(part.maps.map((map) => ({ label: mapLabel(map), id: map.id })));
    const maps = part.maps.map((map, index): TimestampRow => {
      const row: Row = { timeline, map: map.id };
      const label = labels[index] ?? mapLabel(map);
      if (valueless) {
        return { row, timeline, label, value: null, missing: VALUELESS_TEXT, editable: false };
      }
      return {
        row,
        timeline,
        label,
        value: map.value,
        missing: map.value === null ? missingValueText(map) : null,
        editable: rowInvertible(pin.spec, row, reading),
      };
    });
    const ordinateOf = (item: TimestampRow): number | undefined =>
      item.row.map === null ? axis?.ordinate : axis?.mapOrdinates?.get(item.row.map);
    return [coordinate, ...maps].toSorted((a, b) => topDown(ordinateOf(a), ordinateOf(b)));
  });
}

/**
 * A row's value as JSON: a number with a unit its coordinate dict, one
 * without `{number_type, value}`, a label as it is, a measure its record,
 * named outputs an object of their values; `null` where there is none.
 */
function valueJson(value: Expressed | null): Json {
  if (value === null || typeof value === "string") return value;
  if ("record" in value) return { ...value.record };
  if ("outputs" in value) {
    const outputs: { [output: string]: Json } = {};
    for (const [output, inner] of Object.entries(value.outputs)) outputs[output] = valueJson(inner);
    return outputs;
  }
  return value.unit === null
    ? { number_type: value.numberType, value: axisValueOf(value.value) }
    : { ...coordinateDict(value.value, value.unit, value.numberType) };
}

/**
 * `pin`'s timestamp as one JSON value: the named timestamp's members as the
 * manifest holds them, or, unnamed, `{timeline, coordinate}` (the anchor's
 * coordinate as a bare value on its own axis), then `mapping`, keyed by ID
 * in part order: each crossed timeline but the anchor its coordinate dict,
 * each map of each part its value (`null` where it gives none); every row of
 * a `valueless` member `null`.
 */
export function timestampJson(pin: Pin): Json {
  const { parts } = pin.timestamp;
  const [anchor] = parts;
  if (anchor === undefined) throw new Error("a timestamp has its anchor's part");
  const valueless = new Set(
    pin.spec.members.filter((member) => member.valueless === true).map(({ timeline }) => timeline),
  );
  const mapping: { [id: string]: Json } = {};
  for (const [index, part] of parts.entries()) {
    const none = valueless.has(part.timeline);
    if (index > 0) {
      mapping[part.timeline] = none
        ? null
        : { ...coordinateDict(part.position, part.unit, part.numberType) };
    }
    for (const map of part.maps) mapping[map.id] = none ? null : valueJson(map.value);
  }
  const entry: JsonObject = pin.named ?? {
    timeline: anchor.timeline,
    coordinate: axisValueOf(anchor.position),
  };
  return { ...entry, mapping };
}
