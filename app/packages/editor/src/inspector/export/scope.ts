/**
 * What a graphic export draws: the blocks the selection lies in, placed as
 * the canvas places them, and the rectangle of the canvas cut out of them;
 * or, with nothing selected, every shown block whole.
 */

import type { Pane, Subject } from "@timetoalign/tilie-arranger";
import { blocksInOrder, drawingOf, nodePosition, selectionOf } from "@timetoalign/tilie-arranger";
import type { Block, BlockId, View } from "@timetoalign/tilie-core";
import type { Cut, Placed } from "@timetoalign/tilie-writers";
import type { FontMetrics } from "@timetoalign/timetoshare";
import { inspectedSubject } from "../words.ts";

/** The drawings to write, the rectangle cut out of them (none: all of them), and the file's stem. */
export interface ExportScope {
  readonly placed: readonly Placed[];
  readonly cut: Cut | null;
  readonly stem: string;
}

/** The stem of a file named after nothing usable. */
const FALLBACK_STEM = "export";

/**
 * `text` as a file name's stem: letters, digits, `-`, `_` and `.` kept,
 * every run of other characters one `-`, `-` and `.` trimmed from both
 * ends; `export` when nothing is left.
 */
export function fileStem(text: string): string {
  const stem = text.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^[-.]+|[-.]+$/g, "");
  return stem === "" ? FALLBACK_STEM : stem;
}

/** `block` placed as the canvas places it, drawn as the canvas draws it. */
function placedOf(view: View, block: Block, metrics: FontMetrics, pane: Pane | undefined): Placed {
  const drawing = drawingOf(block, view.graphical, metrics, undefined, pane);
  return { drawing, ...nodePosition(block, drawing), scale: block.scale };
}

/** The rectangle of `subject` on the canvas: its box, else its block's whole drawing. */
function rectangleOf(subject: Subject, placed: Placed): Cut {
  const { drawing, x, y, scale } = placed;
  const box = subject.box ?? { x: 0, y: 0, width: drawing.width, height: drawing.height };
  return {
    x: x + box.x * scale,
    y: y + box.y * scale,
    width: box.width * scale,
    height: box.height * scale,
  };
}

/** The smallest rectangle holding every one of `rectangles`, at least one. */
function union(rectangles: readonly Cut[]): Cut {
  const left = Math.min(...rectangles.map((rectangle) => rectangle.x));
  const top = Math.min(...rectangles.map((rectangle) => rectangle.y));
  const right = Math.max(...rectangles.map((rectangle) => rectangle.x + rectangle.width));
  const bottom = Math.max(...rectangles.map((rectangle) => rectangle.y + rectangle.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The stem of the one subject: its element's name, else its id, else the words for it. */
function subjectStem(view: View, subject: Subject): string {
  const found = inspectedSubject(view, selectionOf([subject.address]));
  return found === null ? FALLBACK_STEM : (found.name ?? found.id ?? found.words);
}

/**
 * What exporting `subjects`, the selection resolved by the arranger, draws:
 * with none, every block not hidden, whole, named after the workspace; with
 * only blocks, those blocks whole; otherwise the blocks the subjects lie in,
 * cut to the smallest rectangle holding each subject's box (a subject
 * without one, its block's whole drawing). The drawings and positions are
 * the canvas's at `metrics` and `pane`. `null` when there is nothing to draw.
 */
export function exportScope(
  view: View,
  subjects: readonly Subject[],
  metrics: FontMetrics,
  pane: Pane | undefined,
): ExportScope | null {
  if (subjects.length === 0) {
    const shown = blocksInOrder(view).filter((block) => block.hidden !== true);
    if (shown.length === 0) return null;
    return {
      placed: shown.map((block) => placedOf(view, block, metrics, pane)),
      cut: null,
      stem: fileStem(view.name),
    };
  }
  const held = new Set<BlockId>(subjects.map((subject) => subject.block));
  const blocks = blocksInOrder(view).filter((block) => held.has(block.id));
  const placedBy = new Map(
    blocks.map((block) => [block.id, placedOf(view, block, metrics, pane)] as const),
  );
  const placed = [...placedBy.values()];
  if (placed.length === 0) return null;
  const [only] = subjects;
  const stem = fileStem(
    subjects.length === 1 && only !== undefined ? subjectStem(view, only) : "selection",
  );
  if (subjects.every((subject) => subject.kind === "block")) return { placed, cut: null, stem };
  const rectangles = subjects.flatMap((subject) => {
    const at = placedBy.get(subject.block);
    return at === undefined ? [] : [rectangleOf(subject, at)];
  });
  return { placed, cut: union(rectangles), stem };
}
