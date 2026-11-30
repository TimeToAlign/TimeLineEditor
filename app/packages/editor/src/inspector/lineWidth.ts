/**
 * The thickness of a selected timeline's line as the Properties tab shows
 * and edits it: the `stroke-width` its line is drawn with (TimeToShare's
 * `docs/drawing.md`, section 2.4), and the one `style` writing it in a rule
 * of the block's manifest addressed to that line alone. The line of a
 * timeline or a virtual timeline `T` has the address `{id: T}` (section
 * 2.2), so the rule's selector `{addresses: [{id: T}]}` matches its line
 * wherever it is drawn (a root's, a member's, a child's, an ancestor
 * line's) and nothing else (section 2.3). Nothing here computes a width:
 * the drawn one is layout's, the cascade's read layout's `Cascade`.
 */

import type { Subject } from "@timetoalign/tilie-arranger";
import { styleLayers } from "@timetoalign/tilie-arranger";
import type { Block, StyleCommand, View } from "@timetoalign/tilie-core";
import { addressKey, canonicalText, indexOf, sameAddress } from "@timetoalign/tilie-core";
import type { Drawing } from "@timetoalign/tilie-layout";
import { Cascade } from "@timetoalign/tilie-layout";
import type { ElementType, Selector } from "@timetoalign/timetoshare";
import { timelineOf } from "./display.ts";
import { elementIndexOf } from "./elementIndex.ts";

/** The step of the Line thickness control. */
export const LINE_WIDTH_STEP = 0.5;

/** The element types that draw a timeline's line, its own drawings before an ancestor line's. */
const LINE_TYPES: readonly (ElementType | null)[] = ["timeline", "child", "ancestor"];

/** The line thickness of the one timeline the subjects name. */
export interface LineWidth {
  readonly block: Block;
  /** The timeline or virtual timeline whose line it is. */
  readonly timeline: string;
  /** The `stroke-width` its line is drawn with. */
  readonly value: number;
  /** Whether the rule of `lineWidthCommand` states it, so that it can be removed. */
  readonly stated: boolean;
}

/** The selector of the line of the timeline `id`, and of nothing else. */
function lineOf(id: string): Selector {
  return { addresses: [{ id }] };
}

/** The `stroke-width` the rule `lineOf(id)` of `block`'s manifest states; `undefined` for none. */
function statedWidth(block: Block, id: string): number | undefined {
  const { manifest } = block;
  const key = canonicalText(lineOf(id));
  const rule = manifest.graphical?.rules?.find((item) => canonicalText(item.select) === key);
  if (rule === undefined) return undefined;
  const declaration =
    typeof rule.set === "string" ? manifest.graphical?.styles?.[rule.set] : rule.set;
  return declaration?.["stroke-width"];
}

/**
 * The line thickness of the one timeline or virtual timeline every subject
 * names by its card, its line or one of its bands, all in `block`, which
 * `drawing` draws as the canvas shows it; `null` otherwise. Its value is
 * the `stroke-width` of its first line in drawing order (its own drawing
 * before an ancestor line's); while no line of it is drawn, the one the
 * cascade gives its line; `null` where its manifest holds no line of it.
 */
export function lineWidthOf(
  view: View,
  block: Block,
  subjects: readonly Subject[],
  drawing: Drawing,
): LineWidth | null {
  if (subjects.length === 0 || subjects.some((subject) => subject.block !== block.id)) return null;
  const [timeline, ...others] = new Set(subjects.map(timelineOf));
  if (timeline === undefined || timeline === null || others.length > 0) return null;
  const address = { id: timeline };
  const drawn = LINE_TYPES.map((type) =>
    drawing.elements.find(
      (element) => element.type === type && sameAddress(element.address, address),
    ),
  ).find((element) => element !== undefined);
  const value = drawn?.style["stroke-width"] ?? cascadeWidth(view, block, timeline);
  if (value === null) return null;
  return { block, timeline, value, stated: statedWidth(block, timeline) !== undefined };
}

/**
 * The `stroke-width` the cascade gives the line of `timeline` in `block`,
 * read without a drawing; `null` where its manifest holds no line of it.
 */
function cascadeWidth(view: View, block: Block, timeline: string): number | null {
  const index = indexOf(block.manifest);
  const cascade = new Cascade(
    styleLayers(view.graphical, block.manifest),
    index.ancestry,
    index.groups,
  );
  const [key] = elementIndexOf(block.manifest)
    .at(addressKey({ id: timeline }))
    .filter((item) => LINE_TYPES.includes(item.type));
  return key === undefined ? null : cascade.resolve(key, undefined)["stroke-width"];
}

/**
 * The `style` giving the line of `line.timeline` the thickness `width`, a
 * number ≥ 0, through one rule of its block's manifest addressed to that
 * line alone; `null` removes the property from the rule (the rule with it
 * when nothing else is left), so the line takes the width the cascade
 * gives it without that rule.
 */
export function lineWidthCommand(line: LineWidth, width: number | null): StyleCommand {
  return {
    type: "style",
    select: lineOf(line.timeline),
    set: { "stroke-width": width },
    blocks: [line.block.id],
  };
}
