/**
 * The levels of an edition's skeleton, and the words a reader names a
 * timeline inside one by: a root in `ordinals` whose `meta` `skeleton`
 * lists the names of its levels, outermost first (`["part", "page",
 * "accolade", "measure"]`). The root's children are items of the first
 * level, theirs of the second, and so on: a timeline's level is the one at
 * its depth below the root, whether it has children or not. A value on a
 * skeleton's timelines counts the items of the one level whose items are
 * each 1 long (the unit level, pages), except on a timeline of a named
 * level below it, which counts its own level's items, its own length being
 * one (an accolade's values count accolades). This is not the statements'
 * skeleton (`skeletonOf`).
 *
 * A counted value is in the number type of its axis, shown as every value
 * of that type is shown: on a float axis the double quotient of the stored
 * doubles, a float; on a fraction axis the exact quotient, a fraction. A
 * typed count is read with the axis's reader, as an uncounted value is, and
 * multiplied back the same way: in doubles on a float axis, exactly on a
 * fraction axis. No skeleton is on an int axis: `ordinals` is continuous,
 * and the schema admits float or fraction only on a continuous unit (a
 * child keeps its parent's number type).
 */

import type { NumberType } from "@timetoalign/timetoshare";
import type { Problem } from "../errors.ts";
import { ErrorCode, problem } from "../errors.ts";
import type { CoordinateValue } from "../number/coordinate.ts";
import { Rational } from "../number/rational.ts";
import { fromFloat, toFloat, toRational } from "../number/real.ts";
import { lengthOf } from "./invariants.ts";
import { locateTimeline } from "./tree.ts";
import type { Manifest, TimelineManifest } from "./types.ts";

/** The length of an item of the level a skeleton's values count. */
const ONE = Rational.fromParts(1n, 1n);

/** The `meta` key of a skeleton's root naming its levels. */
const LEVELS_KEY = "skeleton";

/** A skeleton's root as readers name its timelines: its levels and the unit its values count. */
interface EditionLevels {
  readonly levels: readonly string[];
  /** The index in `levels` of the unit level, the first whose items are each 1 long; -1 where none is. */
  readonly counted: number;
}

/** How a timeline inside a skeleton is named: its level and the unit its values count, spelled out. */
export interface SkeletonWords {
  /**
   * The name of the level at the timeline's depth below its root (`page`);
   * `null` for the root itself and for a depth the root names no level at.
   */
  readonly level: string | null;
  /**
   * The unit its values count, spelled out: below the unit level (the first
   * whose items are each 1 long) the plural of its own level (`accolades`)
   * where its length is known and not 0; else the unit level's plural
   * (`pages`); `ordinals` where no level's items are each 1 long.
   */
  readonly unit: string;
  /**
   * The length on its own axis of one item of `unit`, which its values are
   * divided by (`countedValue`): its own length, its value as the length
   * stores it in its axis's number type, where it counts its own level's
   * items; `null` where its values count as they are.
   */
  readonly itemLength: CoordinateValue | null;
}

/** The levels a root states: a non-empty list of non-empty names; `null` for anything else. */
function statedLevels(root: TimelineManifest): readonly string[] | null {
  if (root.unit !== "ordinals") return null;
  const stated: unknown = root.meta[LEVELS_KEY];
  if (!Array.isArray(stated) || stated.length === 0) return null;
  const levels: string[] = [];
  for (const name of stated) {
    if (typeof name !== "string" || name === "") return null;
    levels.push(name);
  }
  return levels;
}

/** Whether a timeline is exactly 1 long on its own axis; one of unknown length is not. */
function oneLong(timeline: TimelineManifest): boolean {
  const length = lengthOf(timeline);
  return length !== null && toRational(length.value).equals(ONE);
}

/**
 * The unit level of `root`'s timelines: the index of the first of `levels`
 * whose items, the timelines at its depth below `root`, are at least one
 * and each exactly 1 long; -1 where none is. One walk of the tree.
 */
function unitLevel(root: TimelineManifest, levels: readonly string[]): number {
  const items = levels.map(() => 0);
  const unitLong = levels.map(() => true);
  const visit = (timeline: TimelineManifest, depth: number) => {
    if (depth > levels.length) return;
    if (depth > 0) {
      items[depth - 1] = (items[depth - 1] ?? 0) + 1;
      if (!oneLong(timeline)) unitLong[depth - 1] = false;
    }
    for (const child of timeline.children) visit(child, depth + 1);
  };
  visit(root, 0);
  return levels.findIndex((_, at) => (items[at] ?? 0) > 0 && unitLong[at] === true);
}

/** A timeline's length on its own axis, as stored, where it is known and not 0; `null` otherwise. */
function knownLength(timeline: TimelineManifest): CoordinateValue | null {
  const length = lengthOf(timeline);
  if (length === null) return null;
  return toRational(length.value).numerator === 0n ? null : length.value;
}

/**
 * A root's levels, memoised by the root object: a root and its tree are
 * read-only, so a root a later manifest shares keeps its answer; `null`
 * for a root that is no skeleton's.
 */
const editionLevels = new WeakMap<TimelineManifest, EditionLevels | null>();

function levelsOf(root: TimelineManifest): EditionLevels | null {
  const known = editionLevels.get(root);
  if (known !== undefined) return known;
  const levels = statedLevels(root);
  const found = levels === null ? null : { levels, counted: unitLevel(root, levels) };
  editionLevels.set(root, found);
  return found;
}

/**
 * How `manifest`'s timeline `timeline` is named inside a skeleton: the
 * level at its depth below its root, the unit its values count, spelled
 * out, and the length of one item of it where its values are divided by it
 * (`SkeletonWords`); `null` for a timeline whose root is
 * no skeleton's (not in `ordinals`, or its `meta` `skeleton` missing or not
 * a non-empty list of non-empty names) and for an ID no timeline carries.
 * The levels are found once per root object.
 */
export function skeletonWords(manifest: Manifest, timeline: string): SkeletonWords | null {
  const located = locateTimeline(manifest, timeline);
  if (located === undefined) return null;
  let at = located;
  let depth = 0;
  while (at.parent !== undefined) {
    at = at.parent;
    depth += 1;
  }
  const found = levelsOf(at.timeline);
  if (found === null) return null;
  const { levels, counted } = found;
  const level = depth === 0 ? null : (levels[depth - 1] ?? null);
  const below = level !== null && counted >= 0 && depth - 1 > counted;
  const itemLength = below ? knownLength(located.timeline) : null;
  if (itemLength !== null) return { level, unit: `${level}s`, itemLength };
  return { level, unit: counted < 0 ? "ordinals" : `${levels[counted]}s`, itemLength: null };
}

/** A value as a double: a float as it is, any other its nearest double. */
function doubleOf(value: CoordinateValue): number {
  return typeof value === "number" ? value : toFloat(toRational(value));
}

/**
 * `value`, of `numberType`, as a timeline inside a skeleton counts it:
 * divided by `itemLength` (`SkeletonWords`) in the axis's number type. On
 * a float axis the double quotient of the stored doubles, a float; on any
 * other the exact quotient, a fraction (a skeleton's axis is float or
 * fraction, the module says why). As it is, in its own number type, where
 * `itemLength` is `null`.
 */
export function countedValue(
  value: CoordinateValue,
  numberType: NumberType,
  itemLength: CoordinateValue | null,
): { readonly value: CoordinateValue; readonly numberType: NumberType } {
  if (itemLength === null) return { value, numberType };
  if (numberType === "float") {
    return { value: doubleOf(value) / doubleOf(itemLength), numberType: "float" };
  }
  return { value: toRational(value).divide(toRational(itemLength)), numberType: "fraction" };
}

/**
 * The value on the axis of `numberType` that a counted value `typed` (read
 * with that axis's reader, `parseAxisValue`) stands for: `typed` times
 * `itemLength`, in doubles on a float axis (the exact value of the double
 * product of `typed`'s nearest double and the stored length), exactly on
 * any other; `typed` itself where `itemLength` is `null`. A
 * double product that is not finite is refused as `invalid_value` at `[]`.
 */
export function uncountedValue(
  typed: Rational,
  numberType: NumberType,
  itemLength: CoordinateValue | null,
): Rational | Problem {
  if (itemLength === null) return typed;
  if (numberType !== "float") return typed.multiply(toRational(itemLength));
  const product = toFloat(typed) * doubleOf(itemLength);
  if (Number.isFinite(product)) return fromFloat(product);
  return problem(
    ErrorCode.invalidValue,
    `${typed} items of ${itemLength} lie beyond every float`,
    [],
  );
}

/** A timeline's name headed by its level inside a skeleton (`page 129`); the name alone elsewhere. */
export function namedByLevel(name: string, words: SkeletonWords | null): string {
  return words === null || words.level === null ? name : `${words.level} ${name}`;
}
