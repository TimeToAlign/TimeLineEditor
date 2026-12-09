/**
 * The Timelines of the MatchClaim filter: every timeline of the block's
 * manifest, roots and children at any depth, each a checkbox whether the
 * filter shows its MatchClaims, in label order (core's `compareByLabel`),
 * and what a toggle, Select all or Select none stores as the filter's
 * `timelines`: `null` while every timeline is listed, else the IDs listed,
 * in code-point order.
 */

import type { Manifest, TimelineManifest } from "@timetoalign/tilie-core";
import { compareByLabel, compareCodePoints } from "@timetoalign/tilie-core";
import type { CheckboxEntry } from "../checkboxList.ts";

/** Every timeline of `manifest`, roots and their children at any depth. */
function timelinesOf(manifest: Manifest): TimelineManifest[] {
  const walk = (timelines: readonly TimelineManifest[]): TimelineManifest[] =>
    timelines.flatMap((timeline) => [timeline, ...walk(timeline.children ?? [])]);
  return walk(manifest.timelines);
}

/**
 * The entries of the Timelines of `manifest` under the filter's
 * `timelines` (`null`: every one), each labelled by its name, else its ID,
 * in label order, then by ID.
 */
export function filterTimelines(
  manifest: Manifest,
  timelines: readonly string[] | null,
): CheckboxEntry[] {
  return timelinesOf(manifest)
    .map(
      (timeline): CheckboxEntry => ({
        id: timeline.id,
        label: timeline.name ?? timeline.id,
        checked: timelines === null || timelines.includes(timeline.id),
        mixed: false,
        enabled: true,
      }),
    )
    .sort(compareByLabel);
}

/**
 * The filter's `timelines` once the entries `ids` of `entries` (every
 * timeline listed) are checked (`checked`) or cleared: `null` while every
 * entry is checked, else the IDs checked, in code-point order.
 */
export function timelinesAfter(
  entries: readonly CheckboxEntry[],
  ids: readonly string[],
  checked: boolean,
): readonly string[] | null {
  const changed = new Set(ids);
  const listed = entries
    .filter((entry) => (changed.has(entry.id) ? checked : entry.checked))
    .map((entry) => entry.id);
  return listed.length === entries.length ? null : listed.sort(compareCodePoints);
}
