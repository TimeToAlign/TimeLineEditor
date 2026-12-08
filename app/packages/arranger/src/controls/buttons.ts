/**
 * The words and kinds of the shared controls (`Button`, `EditPair`,
 * `SegmentedControl`), kept apart from the components so that they are read
 * and tested without mounting one.
 */

/** A button's variant: the action that keeps an edit, any other, a destructive one. */
export type ButtonVariant = "primary" | "plain" | "danger";

/** A button's size: regular, or small for a button inline in a row. */
export type ButtonSize = "regular" | "small";

/**
 * What a pair that keeps or drops an edit says while the edit is not applied:
 * "1 change not applied", "n changes not applied" where the changes are
 * counted (`changes` a number), "Changes not applied" where they are not
 * (`changes` `"uncounted"`), and nothing where nothing is pending (`0` or
 * `null`).
 */
export function notAppliedText(changes: number | "uncounted" | null): string | null {
  if (changes === "uncounted") return "Changes not applied";
  if (changes === null || changes <= 0) return null;
  return `${changes} ${changes === 1 ? "change" : "changes"} not applied`;
}

/** One segment of a segmented control: the value it chooses, its word, and, where it takes no choice, why. */
export interface Segment<Value extends string> {
  readonly value: Value;
  readonly label: string;
  /** A title shown on hover, saying what the segment does. */
  readonly title?: string;
  /** Why this one segment cannot be chosen; absent where it can. */
  readonly refused?: string;
  /** The segment's test ID, where a test names it. */
  readonly testid?: string;
}
