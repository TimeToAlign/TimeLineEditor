/**
 * The checkbox lists of timelines and groups in the inspector: the
 * Timelines of the MatchClaim filter, and the Groups and Members of the
 * Properties tab. Each lists its entries by the label it shows, then by ID
 * (core's `compareByLabel`). A list of more than `LONG_LIST` entries offers
 * a search field, which shows only the entries whose label contains its
 * text, ignoring case, and the buttons Select all and Select none, which
 * check or clear every enabled entry shown and no other, as one change; a
 * shorter list offers none of the three, and its every entry is shown.
 * The search text is emptied whenever the list comes to stand for another
 * subject (`searchSubject`), so a search never filters another subject's list.
 */

import type { Address } from "@timetoalign/tilie-core";
import { addressKey } from "@timetoalign/tilie-core";

/** The most entries a list holds without a search field, Select all and Select none. */
export const LONG_LIST = 10;

/** One checkbox of a list, as Select all and Select none read it. */
export interface CheckboxEntry {
  readonly id: string;
  /** The label it shows, which the search field matches. */
  readonly label: string;
  readonly checked: boolean;
  /** Checked for some of what it stands for and not for the rest (indeterminate). */
  readonly mixed: boolean;
  /** Whether it can be changed; Select all and Select none never change a disabled entry. */
  readonly enabled: boolean;
}

/**
 * The subject a list of the selection's memberships stands for: the
 * selected addresses, in order, as one string, which changes exactly when
 * the selection does.
 */
export function searchSubject(addresses: readonly Address[]): string {
  return addresses.map(addressKey).join("\n");
}

/** Whether a list of `count` entries offers the search field, Select all and Select none. */
export function isLong(count: number): boolean {
  return count > LONG_LIST;
}

/**
 * The entries of a list shown under the search text `text`: those whose
 * label contains it, ignoring case, in a long list; every entry of a short
 * list, which has no search field, whatever the text.
 */
export function shownEntries<T extends { readonly label: string }>(
  entries: readonly T[],
  text: string,
): readonly T[] {
  if (!isLong(entries.length) || text === "") return entries;
  const sought = text.toLowerCase();
  return entries.filter((entry) => entry.label.toLowerCase().includes(sought));
}

/** Whether Select all (`checked`) or Select none (not `checked`) changes `entry`. */
function changes(entry: CheckboxEntry, checked: boolean): boolean {
  return entry.enabled && (checked ? !entry.checked || entry.mixed : entry.checked || entry.mixed);
}

/** The IDs of the entries among `shown` that Select all (`checked`) or Select none changes, in order. */
export function selectedIds(shown: readonly CheckboxEntry[], checked: boolean): string[] {
  return shown.filter((entry) => changes(entry, checked)).map((entry) => entry.id);
}

/**
 * Why Select all (`checked`) or Select none changes nothing among `shown`,
 * the button then disabled; `null` while it changes an entry.
 */
export function unchangedReason(shown: readonly CheckboxEntry[], checked: boolean): string | null {
  if (shown.length === 0) return "No entry is shown.";
  if (!shown.some((entry) => entry.enabled)) return "No entry shown can be changed.";
  if (shown.some((entry) => changes(entry, checked))) return null;
  return checked ? "Every entry shown is checked." : "No entry shown is checked.";
}
