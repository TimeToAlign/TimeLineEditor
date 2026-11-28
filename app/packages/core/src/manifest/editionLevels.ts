/**
 * The levels of an edition's skeleton, and the words a reader names a
 * timeline inside one by: a root in `ordinals` whose `meta` `skeleton`
 * lists the names of its levels, outermost first (`["part", "page",
 * "accolade", "measure"]`). The root's children are items of the first
 * level, theirs of the second, and so on: a timeline's level is the one at
 * its depth below the root, whether it has children or not. Every value on
 * a skeleton's timelines counts the items of the one level whose items are
 * each 1 long (pages). This is not the statements' skeleton (`skeletonOf`).
 */

import { Rational } from "../number/rational.ts";
import { toRational } from "../number/real.ts";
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
  /** The unit spelled out: the plural of the first level whose items are each 1 long, else `ordinals`. */
  readonly unit: string;
}

/** How a timeline inside a skeleton is named: its level and the unit its values count, spelled out. */
export interface SkeletonWords {
  /**
   * The name of the level at the timeline's depth below its root (`page`);
   * `null` for the root itself and for a depth the root names no level at.
   */
  readonly level: string | null;
  /** The plural of the level whose items are each 1 long (`pages`); `ordinals` where none is. */
  readonly unit: string;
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
 * The unit the values on `root`'s timelines count: the plural (the name
 * and `s`) of the first of `levels` whose items, the timelines at its depth
 * below `root`, are at least one and each exactly 1 long; `ordinals` where
 * none is. One walk of the tree.
 */
function countedUnit(root: TimelineManifest, levels: readonly string[]): string {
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
  const counted = levels.findIndex((_, at) => (items[at] ?? 0) > 0 && unitLong[at] === true);
  return counted < 0 ? "ordinals" : `${levels[counted]}s`;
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
  const found = levels === null ? null : { levels, unit: countedUnit(root, levels) };
  editionLevels.set(root, found);
  return found;
}

/**
 * How `manifest`'s timeline `timeline` is named inside a skeleton: the
 * level at its depth below its root and the unit the skeleton's values
 * count, spelled out (`SkeletonWords`); `null` for a timeline whose root is
 * no skeleton's (not in `ordinals`, or its `meta` `skeleton` missing or not
 * a non-empty list of non-empty names) and for an ID no timeline carries.
 * The levels are found once per root object.
 */
export function skeletonWords(manifest: Manifest, timeline: string): SkeletonWords | null {
  let at = locateTimeline(manifest, timeline);
  if (at === undefined) return null;
  let depth = 0;
  while (at.parent !== undefined) {
    at = at.parent;
    depth += 1;
  }
  const found = levelsOf(at.timeline);
  if (found === null) return null;
  const level = depth === 0 ? null : (found.levels[depth - 1] ?? null);
  return { level, unit: found.unit };
}

/** A timeline's name headed by its level inside a skeleton (`page 129`); the name alone elsewhere. */
export function namedByLevel(name: string, words: SkeletonWords | null): string {
  return words === null || words.level === null ? name : `${words.level} ${name}`;
}
