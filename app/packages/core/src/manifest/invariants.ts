/**
 * Manifest invariants beyond the schema, matching timetoalign's behavior.
 */

import type { Problem } from "../errors.ts";
import { ErrorCode, problem } from "../errors.ts";
import type { PathSegment } from "../json.ts";
import { showJson } from "../json.ts";
import type { Coordinate } from "../number/coordinate.ts";
import { axisCoordinate, CoordinateError, compareCoordinates } from "../number/coordinate.ts";
import { Rational } from "../number/rational.ts";
import type { Real } from "../number/real.ts";
import { addReal, compareReal, realOf } from "../number/real.ts";
import { rootPaths } from "./tree.ts";
import type { Manifest, TimelineManifest } from "./types.ts";

/**
 * Read a bare value on the own axis of `timeline` (`axisCoordinate`): the
 * coordinate, or an `invalid_coordinate` problem at `path`.
 */
export function readOnAxis(
  value: unknown,
  timeline: Pick<TimelineManifest, "unit" | "number_type">,
  path: readonly PathSegment[],
): Coordinate | Problem {
  try {
    return axisCoordinate(value, timeline, path);
  } catch (error) {
    if (error instanceof CoordinateError) {
      return problem(ErrorCode.invalidCoordinate, error.message, error.path);
    }
    throw error;
  }
}

/** Whether `value` is a problem: an object with a `code` and a `path`. */
export function isProblem(value: unknown): value is Problem {
  return typeof value === "object" && value !== null && "code" in value && "path" in value;
}

/** The end of a child at `offset` with `length` on its parent's axis: their sum. */
export function childEnd(offset: Coordinate, length: Coordinate): Real {
  return addReal(realOf(offset), realOf(length));
}

/**
 * The length of a timeline on its own axis, or null when it is not known. The
 * timeline is one of a checked manifest, so its length reads.
 */
export function lengthOf(timeline: TimelineManifest): Coordinate | null {
  return timeline.length === null ? null : axisCoordinate(timeline.length, timeline);
}

/**
 * The farthest point a child at `offset` reaches on its parent's axis: its
 * end where its length is known, its offset where it is not.
 */
export function childReach(offset: Coordinate, child: TimelineManifest): Real {
  const length = lengthOf(child);
  return length === null ? realOf(offset) : childEnd(offset, length);
}

/**
 * The farthest point on a timeline's axis its children reach (`childReach`);
 * 0 without children.
 */
export function contentEnd(timeline: TimelineManifest): Real {
  let end: Real = Rational.of(0n);
  for (const child of timeline.children) {
    const candidate = childReach(axisCoordinate(child.offset, timeline), child);
    if (compareReal(candidate, end) > 0) end = candidate;
  }
  return end;
}

/** A bare value as a message spells it: a fraction pair as `[n, d]`. */
export function spelled(value: unknown): string {
  return Array.isArray(value) ? `[${value.map(showJson).join(", ")}]` : showJson(value);
}

/**
 * The checks of one timeline and its subtree, on a manifest the schema
 * accepts: a child already shares its parent's unit and lies within its
 * parent's known length (TimeToShare's `validate` refuses both). The
 * schema accepts a child starting before its parent's origin; a negative
 * child offset is refused here, as not supported yet. A root's offset may
 * be negative.
 */
function checkTimeline(
  timeline: TimelineManifest,
  path: readonly PathSegment[],
  problems: Problem[],
  root = false,
): void {
  if (!root && CHECKED.has(timeline)) return;
  const found = problems.length;
  const report = (value: Coordinate | Problem): Coordinate | undefined => {
    if (isProblem(value)) {
      problems.push(value);
      return undefined;
    }
    return value;
  };
  if (timeline.length !== null) report(readOnAxis(timeline.length, timeline, [...path, "length"]));
  if (root && timeline.offset !== undefined) {
    report(readOnAxis(timeline.offset, timeline, [...path, "offset"]));
  }

  timeline.children.forEach((child, index) => {
    const childPath = [...path, "children", index];
    const offsetPath = [...childPath, "offset"];
    const offset = report(
      child.offset === undefined
        ? problem(ErrorCode.invalidCoordinate, "a child needs an offset", offsetPath)
        : readOnAxis(child.offset, timeline, offsetPath),
    );
    if (offset !== undefined && compareReal(realOf(offset), Rational.of(0n)) < 0) {
      problems.push(
        problem(
          ErrorCode.negativeChildOffset,
          `A negative child offset is not supported yet: child '${child.id}' has offset ${spelled(child.offset)}.`,
          offsetPath,
        ),
      );
    }
    checkTimeline(child, childPath, problems);
  });

  timeline.regions.forEach((region, index) => {
    const regionPath = [...path, "regions", index];
    const start = report(readOnAxis(region.start, timeline, [...regionPath, "start"]));
    const end = report(readOnAxis(region.end, timeline, [...regionPath, "end"]));
    if (start !== undefined && end !== undefined && compareCoordinates(end, start) < 0) {
      problems.push(
        problem(ErrorCode.regionEndBeforeStart, `region '${region.id}' ends before it starts`, [
          ...regionPath,
          "end",
        ]),
      );
    }
  });

  timeline.flow_control.forEach((entry, index) => {
    report(readOnAxis(entry.coordinate, timeline, [...path, "flow_control", index, "coordinate"]));
  });
  if (!root && problems.length === found) CHECKED.add(timeline);
}

/**
 * The child timelines whose subtrees `checkTimeline` found no problem in: a
 * timeline core holds never changes, so a subtree checked once is not
 * checked again. A root is checked each time, its offset with it.
 */
const CHECKED = new WeakSet<TimelineManifest>();

/** Every invariant violation of a manifest in canonical order, in traversal order, root by root. */
export function checkOrdered(manifest: Manifest): Problem[] {
  const problems: Problem[] = [];
  for (const root of rootPaths(manifest)) {
    checkTimeline(root.timeline, root.path, problems, true);
  }
  return problems;
}
