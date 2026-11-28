/**
 * The flag of a cut name: a row's name the drawing cuts to its `max-width`
 * (`docs/drawing.md` in TimeToShare, section 6.6) shown whole while the
 * pointer is on it, as if the name grew in place over its neighbours: its
 * whole text where the name is, on a box filled as the box holding the name
 * is. The name finds its whole text by its address, through the drawn
 * element its descriptor names. An overlay over a block's drawing, like the
 * marks: no element of the drawing.
 */

import type { Drawing, TextMeasure } from "@timetoalign/tilie-layout";

/**
 * The flag's box reaches this share of the font size beyond the whole text to the right and
 * above and below it; it starts where the name starts.
 */
export const NAME_FLAG_PADDING = 0.25;

/** The whole text of a cut name, where it is drawn, in the drawing's units. */
export interface NameFlag {
  readonly text: string;
  /**
   * The opaque box behind the text: from the name's start, the whole text's width, its line's
   * height, filled with the cascaded `fill` of the box holding the name.
   */
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly fill: string;
  };
  /** The name's own text attributes, its address's left out, so the flag is never read as the name. */
  readonly attributes: Readonly<Record<string, string>>;
}

/**
 * The flag of the element at `index` of `drawing`, drawn with
 * `attributes`: its whole text on its box, which starts at the name's start
 * and is padded by `NAME_FLAG_PADDING` of its font size to the right, above
 * and below, the text where the name's is (same start, baseline, size and
 * fill), the box filled as its holder (`holderFillOf`); `null` for anything
 * but a cut name, whose whole text the drawing already shows.
 */
export function nameFlagOf(
  drawing: Drawing,
  index: number,
  attributes: Readonly<Record<string, string>>,
  measure: TextMeasure,
): NameFlag | null {
  const element = drawing.elements[index];
  if (element?.type !== "name" || element.whole === undefined) return null;
  const size = element.style["font-size"];
  const padding = NAME_FLAG_PADDING * size;
  return {
    text: element.whole,
    box: {
      x: element.x,
      y: element.baseline - measure.ascent(size) - padding,
      width: measure.width(element.whole, size) + padding,
      height: measure.lineHeight(size) + 2 * padding,
      fill: holderFillOf(drawing, index, element.x, element.baseline),
    },
    attributes,
  };
}

/**
 * What a text at `(x, y)`, the element at `index`, is drawn on: the
 * cascaded `fill` of the innermost frame, card or ancestor card holding it,
 * the last one drawn before it whose rectangle holds the point, displayed
 * and filled (a box filled `none` shows what holds it); else the block's,
 * the first element of every drawing.
 */
function holderFillOf(drawing: Drawing, index: number, x: number, y: number): string {
  for (let at = index - 1; at >= 0; at -= 1) {
    const box = drawing.elements[at];
    if (box === undefined) continue;
    if (box.type === "block") return box.style.fill;
    if (box.type !== "frame" && box.type !== "card" && box.type !== "ancestor_card") continue;
    const holds = box.x <= x && x <= box.x + box.width && box.y <= y && y <= box.y + box.height;
    if (holds && box.style.display !== "none" && box.style.fill !== "none") return box.style.fill;
  }
  throw new Error("a drawing opens with its block");
}
