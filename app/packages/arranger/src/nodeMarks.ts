import { addressKey } from "@timetoalign/tilie-core";
import type { BandBox, Drawing, Holding, Hover, TextMeasure } from "@timetoalign/tilie-layout";
import { isBand, isHoveredBand, showsContainedSelection } from "@timetoalign/tilie-layout";
import type { MatchPaint } from "@timetoalign/tilie-writers";
import { OUT_OF_DATE_MARK } from "@timetoalign/tilie-writers";
import type { Entry } from "./entries.svelte.ts";
import { isBoxShape } from "./entries.svelte.ts";

/**
 * The marks a block node draws over its drawing, five kinds: a box holding
 * part of the selection, a selected box, the box and boundary under the
 * pointer, a band selected or under the pointer, and the out-of-date mark of
 * a named MatchStamp's label. Each is computed from what the node holds; the
 * node keeps each kind in a derived value of its own, so a change of one
 * never computes another again.
 */

/**
 * A mark over the drawing: a copy of a box's outline or a boundary's line,
 * with its kind. Every mark, a holding mark's and a band's too, is one
 * `.tilie-mark` element: `data-mark` its kind, `data-marks` the key
 * (`addressKey`) of the element address it marks (`{}` for the block),
 * `data-box` the container it outlines (`block`, `frame`, `card`, `band`;
 * none for a boundary).
 */
export interface Mark {
  readonly entry: Entry;
  readonly mark: "selection" | "hover";
}

/** A band marked over the drawing, with the selection's mark or the hover's. */
export interface BandMark {
  readonly band: BandBox;
  readonly mark: "selection" | "hover";
}

/** An out-of-date mark: its text's place, size and colour, keyed by its label's entry. */
export interface OutOfDateMark {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly fill: string;
}

/**
 * The boxes whose holding mark is drawn: the block's background when the
 * block holds part of the selection, and the cards and frames holding part
 * of it that are not selected themselves, a selected box showing the
 * selection's mark instead.
 */
export function holdingMarksOf(
  entries: readonly Entry[],
  holding: Holding,
  isSelected: (entry: Entry) => boolean,
): Entry[] {
  return entries.filter((entry) =>
    entry.role === "block"
      ? holding.block
      : showsContainedSelection(entry.role, entry.box, holding.boxes) && !isSelected(entry),
  );
}

/** The selected frames and cards, each marked on its own rectangle. */
export function selectionMarksOf(
  entries: readonly Entry[],
  isSelected: (entry: Entry) => boolean,
): Mark[] {
  return entries.flatMap((entry) =>
    isBoxShape(entry.role) && isSelected(entry) ? [{ entry, mark: "selection" as const }] : [],
  );
}

/**
 * The box and the boundary under the pointer inside the edited element; a
 * selected box keeps its selection's mark instead. A change of hover changes
 * these marks alone, never an element of the drawing.
 */
export function hoverMarksOf(
  hover: Hover,
  shapes: ReadonlyMap<string, readonly Entry[]>,
  inside: ReadonlySet<string>,
  isSelected: (entry: Entry) => boolean,
): Mark[] {
  return [hover.box, hover.boundary].flatMap((key) =>
    key === null
      ? []
      : (shapes.get(key) ?? []).flatMap((entry) =>
          inside.has(entry.addressKey) && (entry.role === "boundary" || !isSelected(entry))
            ? [{ entry, mark: "hover" as const }]
            : [],
        ),
  );
}

/**
 * The bands marked over the drawing, as drawn: every selected band among
 * those the block offers (of `bandTimeline`), and in every view the band
 * under the pointer (`isHoveredBand`), a selected band showing the
 * selection's mark under the pointer too. A band draws nothing of its own;
 * only its mark shows it.
 */
export function bandMarksOf(
  drawing: Drawing,
  bandTimeline: string | null,
  selected: { has(key: string): boolean },
  hover: Hover,
): BandMark[] {
  return drawing.boxes.flatMap((box): BandMark[] => {
    if (!isBand(box)) return [];
    const offered = bandTimeline !== null && box.band.timeline === bandTimeline;
    if (offered && selected.has(addressKey(box.address))) {
      return [{ band: box, mark: "selection" }];
    }
    return isHoveredBand(box, hover) ? [{ band: box, mark: "hover" }] : [];
  });
}

/**
 * The out-of-date marks (`OUT_OF_DATE_MARK`) of the name labels of named
 * MatchStamps out of date, each its own text beside its label, as wide as
 * the layout measures it and ending where the label starts, so that the label
 * keeps the width the layout measured and cut it to; in the label's size and
 * painted colour, one per marked label.
 */
export function outOfDateMarksOf(
  entries: readonly Entry[],
  drawing: Drawing,
  paint: MatchPaint,
  measure: TextMeasure,
): OutOfDateMark[] {
  if (paint.size === 0) return [];
  return entries.flatMap((entry) => {
    const painted = paint.get(entry.addressKey);
    const label = drawing.elements[entry.descriptor.source.element];
    const { text } = entry.descriptor;
    if (painted?.marked !== true || text === null || label === undefined) return [];
    if (label.type !== "label" && label.type !== "name") return [];
    const size = label.style["font-size"];
    const start = label.anchor === "middle" ? label.x - measure.width(text, size) / 2 : label.x;
    const x = start - measure.width(OUT_OF_DATE_MARK, size);
    return [{ key: entry.key, x, y: label.baseline, size, fill: painted.colour }];
  });
}
