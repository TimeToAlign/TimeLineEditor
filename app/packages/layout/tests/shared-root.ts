/**
 * A generated manifest of one root shared by many groups (README, "A root shared by many
 * groups"): an edition's skeleton or a long recording with every piece's group hanging on it.
 */

import { isLoadError, loadManifest, type Manifest } from "@timetoalign/tilie-core";
import { dumps, withFileIds } from "@timetoalign/timetoshare";

/** The unit of the shared root: a segment line in `ordinals`, or one in `seconds`. */
export type SharedRootUnit = "ordinals" | "seconds";

/** The shared root's ID. */
export const SHARED_ROOT = "skeleton";

/** How long one child of the shared root and one group's own root are, in the root's unit. */
export const CHILD_LENGTH: Readonly<Record<SharedRootUnit, number>> = { ordinals: 1, seconds: 2 };

/** The ID of the `k`-th group (from 0). */
export const groupId = (k: number): string => `group_${k + 1}`;

/** The ID of the `m`-th child of the shared root (from 0). */
export const childId = (m: number): string => `measure_${m + 1}`;

/** The ID of the `k`-th group's own root (from 0). */
export const ownId = (k: number): string => `own_${k + 1}`;

/**
 * The child of the shared root that the `k`-th of `n` groups holds, spread as evenly as can be
 * over `measures` children: `⌊k × measures / n⌋`.
 */
export const anchorOf = (k: number, n: number, measures: number): number =>
  Math.floor((k * measures) / n);

/** A timeline `id` of `length` in `unit`, exact fractions, with `extra` members. */
const timeline = (id: string, unit: SharedRootUnit, length: number, extra: object = {}) => ({
  id,
  name: id,
  unit,
  number_type: "fraction",
  length: [length, 1],
  ...extra,
});

/**
 * One segment-line root `skeleton` in `unit` holding `measures` children, each `CHILD_LENGTH`
 * long and following one another from 0; and `n` groups, the `k`-th (`group_{k+1}`, named
 * "Piece k+1") holding the child `anchorOf(k, n, measures)` of that root and a root of its own,
 * `own_{k+1}`, `CHILD_LENGTH` long in the same unit, in that display order. With `segmentLine`
 * false the root is a plain line, so its children are drawn on a row of their own below it.
 * Written to a file and read back, so it passes the schema and the reading validator.
 */
export function sharedRoot(
  n: number,
  measures: number,
  unit: SharedRootUnit,
  segmentLine = true,
): Manifest {
  if (n > measures) throw new Error(`${n} groups on ${measures} children`);
  const step = CHILD_LENGTH[unit];
  const children = Array.from({ length: measures }, (_, m) =>
    timeline(childId(m), unit, step, { offset: [m * step, 1] }),
  );
  const root = timeline(SHARED_ROOT, unit, measures * step, {
    is_segment_line: segmentLine,
    children,
  });
  const owns = Array.from({ length: n }, (_, k) => timeline(ownId(k), unit, step));
  const groups = Array.from({ length: n }, (_, k) => ({
    id: groupId(k),
    name: `Piece ${k + 1}`,
    members: [childId(anchorOf(k, n, measures)), ownId(k)],
  }));
  const order = Object.fromEntries(groups.map((group) => [group.id, group.members]));
  const value = {
    timetoshare: "0.2.0",
    timelines: [root, ...owns],
    groups,
    graphical: { order },
  };
  const manifest = loadManifest(dumps(withFileIds(value)));
  if (isLoadError(manifest)) throw new Error(JSON.stringify(manifest.problems.slice(0, 3)));
  return manifest;
}
