/**
 * The flag of a cut name: a row's name the drawing cuts to its `max-width`
 * (`docs/drawing.md` in TimeToShare, section 6.6) shown whole while the
 * pointer is on it, as if the name grew in place over its neighbours: its
 * whole text where the name is, on a box filled as the box holding the name
 * is. The name finds its whole text by its address, through the drawn
 * element its descriptor names. An overlay over a block's drawing, like the
 * marks: no element of the drawing.
 */

import type { ElementAddress } from "@timetoalign/tilie-core";
import { addressKey } from "@timetoalign/tilie-core";
import type {
  BlockElement,
  Drawing,
  DrawnElement,
  RectElement,
  TextMeasure,
} from "@timetoalign/tilie-layout";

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
   * height, filled with the cascaded `fill` of the innermost box holding the name that is filled
   * with a colour, else the canvas's background (`holderFillOf`).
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
 * What a flag's box is filled with where no box holding the name is filled: the canvas's
 * background, which shows behind a block that is not filled (the canvas draws none of its own).
 */
export const CANVAS_BACKGROUND = "#FFFFFF";

/**
 * Which drawing of a name the pointer is on, held across redraws: its address's key
 * (`addressKey`) and the type and address key of the innermost box holding that drawing
 * (`holdersOf`), which tell apart the drawings of one name (a root's row in its ancestor card
 * and its ancestor line in a member's card) where an element's index would not survive a
 * command drawing an element before it.
 */
export interface NameDrawing {
  readonly key: string;
  readonly holder: DrawnElement["type"];
  readonly holderKey: string;
}

/** The drawing of the name at `index` of `drawing` (`NameDrawing`); `null` for anything but a name. */
export function nameDrawingOf(drawing: Drawing, index: number): NameDrawing | null {
  const element = drawing.elements[index];
  if (element?.type !== "name") return null;
  const [holder] = holdersOf(drawing, index, element.x, element.baseline);
  if (holder === undefined) throw new Error("a drawing opens with its block");
  return {
    key: addressKey(element.address),
    holder: holder.type,
    holderKey: addressKey(holder.address),
  };
}

/** Whether `a` and `b` are the same drawing of one name. */
export function sameNameDrawing(a: NameDrawing | null, b: NameDrawing | null): boolean {
  if (a === null || b === null) return a === b;
  return a.key === b.key && a.holder === b.holder && a.holderKey === b.holderKey;
}

/** The index of the first name element of `drawing` that is the drawing `named`; `null` where none is. */
export function nameIndexOf(drawing: Drawing, named: NameDrawing): number | null {
  for (let index = 0; index < drawing.elements.length; index += 1) {
    const element = drawing.elements[index];
    if (element?.type !== "name" || addressKey(element.address) !== named.key) continue;
    if (sameNameDrawing(nameDrawingOf(drawing, index), named)) return index;
  }
  return null;
}

/**
 * The boxes a text at `(x, y)`, the element at `index`, lies in, innermost
 * first: each frame, card or ancestor card drawn before it whose rectangle
 * holds the point, displayed or not, then the block, the first element of
 * every drawing.
 */
function holdersOf(
  drawing: Drawing,
  index: number,
  x: number,
  y: number,
): (BlockElement | RectElement)[] {
  const holders: (BlockElement | RectElement)[] = [];
  for (let at = index - 1; at >= 0; at -= 1) {
    const box = drawing.elements[at];
    if (box === undefined) continue;
    if (box.type === "block") return [...holders, box];
    if (box.type !== "frame" && box.type !== "card" && box.type !== "ancestor_card") continue;
    if (box.x <= x && x <= box.x + box.width && box.y <= y && y <= box.y + box.height) {
      holders.push(box);
    }
  }
  throw new Error("a drawing opens with its block");
}

/**
 * What a text at `(x, y)`, the element at `index`, is drawn on: the cascaded
 * `fill` of the innermost of its holders (`holdersOf`) that is displayed and
 * filled with a colour, walking outward past every box hidden or filled
 * `none` (it shows what holds it), to the block; where none is filled, the
 * canvas's background (`CANVAS_BACKGROUND`), so the box is never transparent.
 */
function holderFillOf(drawing: Drawing, index: number, x: number, y: number): string {
  const filled = holdersOf(drawing, index, x, y).find(
    (box) => box.style.display !== "none" && box.style.fill !== "none",
  );
  return filled?.style.fill ?? CANVAS_BACKGROUND;
}

/** A point of a block's drawing, in the drawing's units. */
interface DrawingPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * The name the pointer shows the flag of after it moves to `point`, where
 * `under` is the drawing of the name under it (`nameDrawingOf`, `null` off
 * every name): the name it showed the flag of (`hovered`) while `point`
 * lies on that flag's box (`shown`, `null` where no flag of `hovered` is
 * shown), so the pointer can move onto the flag and read it although the
 * flag lets the pointer through to what lies below; else `under`.
 */
export function hoveredNameAt(
  hovered: NameDrawing | null,
  shown: NameFlag | null,
  point: DrawingPoint,
  under: NameDrawing | null,
): NameDrawing | null {
  if (hovered === null || shown === null) return under;
  const { x, y, width, height } = shown.box;
  const onFlag = x <= point.x && point.x <= x + width && y <= point.y && point.y <= y + height;
  return onFlag ? hovered : under;
}

/**
 * The drawing of the name the keyboard focus is on (decided reading of "its
 * element has the keyboard focus", where the canvas is one tab stop and no
 * drawn element takes the focus): with the keyboard holding the focus in
 * the canvas (`focused`; a click focusing it does not count), the first drawing in `drawing` of the cut name of the one
 * element selected in the whole canvas (`selected`, `null` unless exactly
 * one is): the element's own name (`{id, part: ["name"]}` of an element
 * addressed `{id}`) or the name part itself where that part is selected;
 * `null` for anything else, a name drawn whole included.
 */
export function focusedNameOf(
  drawing: Drawing,
  selected: ElementAddress | null,
  focused: boolean,
): NameDrawing | null {
  if (!focused || selected === null || selected.facet !== undefined) return null;
  const part = selected.part;
  if (part !== undefined && (part.length !== 1 || part[0] !== "name")) return null;
  const key = addressKey({ ...selected, part: ["name"] });
  const index = drawing.elements.findIndex(
    (element) =>
      element.type === "name" && element.whole !== undefined && addressKey(element.address) === key,
  );
  return index < 0 ? null : nameDrawingOf(drawing, index);
}

/**
 * A flag hidden by Escape: the name under the pointer then (`hover`) and
 * the block's selected elements then (`selection`, the map itself).
 */
export interface FlagDismissal {
  readonly hover: NameDrawing | null;
  readonly selection: ReadonlyMap<string, unknown>;
}

/**
 * Whether a flag stays hidden by `dismissal` (`null` where Escape hid
 * none) with `hover` under the pointer and `selection` selected now: until
 * the name under the pointer changes or the selection changes, a selection
 * emptied excepted, which is what the same Escape does where something is
 * selected.
 */
export function flagDismissed(
  dismissal: FlagDismissal | null,
  hover: NameDrawing | null,
  selection: ReadonlyMap<string, unknown>,
): boolean {
  if (dismissal === null || !sameNameDrawing(dismissal.hover, hover)) return false;
  return selection === dismissal.selection || selection.size === 0;
}
