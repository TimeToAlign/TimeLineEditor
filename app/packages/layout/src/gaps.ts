/**
 * The gaps of a drawing's elisions (`docs/drawing.md` in TimeToShare,
 * sections 2, 3.2, 6.6 and 8.9): where each piece is drawn, which elision
 * an address stands for, and which gap lies under a point.
 */

import type { ElementAddress, Elision, Manifest } from "@timetoalign/tilie-core";
import { addressKey, idAddress, partAddress, samePlaceKey } from "@timetoalign/tilie-core";
import type { ElisionExposure, ExposedGap } from "./boxes.ts";
import type { Drawing, ElisionElement } from "./elements.ts";
import type { DrawingPoint, Stacking } from "./hits.ts";
import { keyedBox } from "./hits.ts";

/**
 * One piece of an elision a drawing draws: its element, where it lies among
 * the elements, the container that decides it (an ungrouped root's card,
 * an ancestor card or a frame) and its record there.
 */
export interface GapPiece {
  /** Its index in `drawing.elements`. */
  readonly index: number;
  readonly element: ElisionElement;
  readonly exposure: ElisionExposure;
  readonly gap: ExposedGap;
}

const NO_PIECES: readonly GapPiece[] = [];

/** The gap of `exposure` that `element` draws: the one at its address whose left edge lies nearest. */
function exposedOf(exposure: ElisionExposure, element: ElisionElement): ExposedGap | undefined {
  const key = addressKey(element.address);
  let found: ExposedGap | undefined;
  for (const gap of exposure.gaps) {
    if (addressKey(gap.address) !== key) continue;
    if (found === undefined || Math.abs(gap.x1 - element.x1) < Math.abs(found.x1 - element.x1)) {
      found = gap;
    }
  }
  return found;
}

const piecesByDrawing = new WeakMap<Drawing, readonly GapPiece[]>();

/**
 * Every gap `drawing` draws, in drawing order, each with the container
 * recording it: the card whose range holds it, else (a group elision's gap,
 * written after every item) the frame recording a gap at its address.
 */
export function gapsOf(drawing: Drawing): readonly GapPiece[] {
  let found = piecesByDrawing.get(drawing);
  if (found === undefined) {
    const cards = drawing.boxes.filter((box) => box.kind === "card");
    found = drawing.elements.flatMap((element, index): GapPiece[] => {
      if (element.type !== "elision") return [];
      const key = cards.findLast(({ range }) => range.start <= index && index < range.end)?.key;
      const holders =
        key == null
          ? drawing.elisions.filter((exposure) => {
              // A frame's gap spans its member cards, so it lies inside the frame's box.
              const frame = exposure.kind === "frame" ? keyedBox(drawing, exposure.key) : undefined;
              return (
                frame !== undefined && frame.y <= element.yt && element.yb <= frame.y + frame.height
              );
            })
          : drawing.elisions.filter(
              (exposure) => exposure.kind !== "frame" && samePlaceKey(exposure.key, key),
            );
      // A gap drawn in several frames (a shared member's) belongs to the one recording it there.
      let found: GapPiece | undefined;
      for (const exposure of holders) {
        const gap = exposedOf(exposure, element);
        if (gap === undefined) continue;
        if (
          found === undefined ||
          Math.abs(gap.x1 - element.x1) < Math.abs(found.gap.x1 - element.x1)
        ) {
          found = { index, element, exposure, gap };
        }
      }
      return found === undefined ? [] : [found];
    });
    piecesByDrawing.set(drawing, found.length === 0 ? NO_PIECES : found);
  }
  return found;
}

/** The pieces of `drawing` drawing the elision `address`, in drawing order. */
export function piecesOf(drawing: Drawing, address: ElementAddress): readonly GapPiece[] {
  const key = addressKey(address);
  return gapsOf(drawing).filter(({ element }) => addressKey(element.address) === key);
}

/** Whether `address` is a default elision's, `{id: T, part: ["elision"]}`. */
export function isDefaultGap(address: ElementAddress): boolean {
  return (
    address.id !== undefined &&
    address.facet === undefined &&
    address.part?.length === 1 &&
    address.part[0] === "elision"
  );
}

/** The stored elision `id` of `manifest`; `undefined` where none has that ID. */
export function storedElision(manifest: Manifest, id: string): Elision | undefined {
  return manifest.graphical?.elisions?.find((elision) => elision.id === id);
}

/** The parts of a stored elision's gap that stand for it: its ellipses and its labels. */
const STORED_PARTS: ReadonlySet<string> = new Set(["ellipsis", "name", "id", "coordinate"]);
/** The parts of a default elision's gap that stand for it: a default has no ID label. */
const DEFAULT_PARTS: ReadonlySet<string> = new Set(["ellipsis", "name", "coordinate"]);

/**
 * The elision `element` of `manifest` is the gap of, or a part of that gap:
 * a stored elision's `{id: E}` for itself, its ellipses `{id: E, part:
 * [ellipsis]}` and its labels `[name | id | coordinate]`, a default one's
 * `{id: T, part: ["elision"]}` for itself, its ellipses and its labels
 * `{id: T, part: ["elision", ellipsis | name | coordinate]}`; `null` for
 * any other address.
 */
export function gapOf(manifest: Manifest, element: ElementAddress): ElementAddress | null {
  const { id, facet, part = [] } = element;
  if (id === undefined || facet !== undefined) return null;
  if (part[0] === "elision") {
    return part.length === 1 ||
      (part.length === 2 && typeof part[1] === "string" && DEFAULT_PARTS.has(part[1]))
      ? partAddress(idAddress(id), "elision")
      : null;
  }
  if (storedElision(manifest, id) === undefined) return null;
  return part.length === 0 ||
    (part.length === 1 && typeof part[0] === "string" && STORED_PARTS.has(part[0]))
    ? idAddress(id)
    : null;
}

/** Whether `element` of `manifest` is an elision's own address, stored or default. */
export function isGap(manifest: Manifest, element: ElementAddress): boolean {
  const gap = gapOf(manifest, element);
  return gap !== null && addressKey(gap) === addressKey(element);
}

/**
 * The gap under `point` (block-local canvas units) in `drawing`: the last
 * drawn whose rectangle holds it, its left and right edges excluded (an
 * edge is where a run of a row ends, and what lies exactly there is drawn,
 * section 6.6; its top and bottom included) and that no frame or card
 * stacked above its holder covers there (`stacking`); `null` for none.
 */
export function gapAt(drawing: Drawing, point: DrawingPoint, stacking: Stacking): GapPiece | null {
  return (
    gapsOf(drawing).findLast(({ index, element }) => {
      const { x1, x2, yt, yb } = element;
      return (
        x1 < point.x &&
        point.x < x2 &&
        yt <= point.y &&
        point.y <= yb &&
        !stacking.coveredElement(index, point)
      );
    }) ?? null
  );
}
