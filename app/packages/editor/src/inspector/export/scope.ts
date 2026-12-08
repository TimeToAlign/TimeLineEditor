/**
 * What a graphic export draws: the blocks the selection lies in, placed as
 * the canvas places them, and the rectangle of the canvas cut out of them;
 * or, with nothing selected, every shown block whole.
 */

import type { Pane, Subject } from "@timetoalign/tilie-arranger";
import {
  blockPlaces,
  blocksInOrder,
  resolveSelection,
  shownBlocksInOrder,
} from "@timetoalign/tilie-arranger";
import type { Block, BlockId, Editing, View } from "@timetoalign/tilie-core";
import { assertNever, selectionOf } from "@timetoalign/tilie-core";
import type { DrawnBox } from "@timetoalign/tilie-layout";
import type { Cut, Placed } from "@timetoalign/tilie-writers";
import { drawingOf, nodePosition } from "@timetoalign/tilie-writers";
import type { FontMetrics } from "@timetoalign/timetoshare";
import { inspectedSubject } from "../words.ts";

/** The drawings to write, the rectangle cut out of them (none: all of them), and the file's stem. */
export interface ExportScope {
  readonly placed: readonly Placed[];
  readonly cut: Cut | null;
  readonly stem: string;
}

/** What the canvas draws with: the font metrics, its pane, and the innermost open editor. */
interface Canvas {
  readonly metrics: FontMetrics;
  readonly pane: Pane | undefined;
  readonly editing: Editing | null;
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

/**
 * `block` placed as the canvas places it, drawn as the canvas draws it: at
 * `places`' place for it (the arranger's `blockPlaces`, which packs an
 * arranged workspace), else at its stated place.
 */
function placedOf(
  view: View,
  block: Block,
  places: ReadonlyMap<string, { readonly x: number; readonly y: number }>,
  { metrics, pane }: Canvas,
): Placed {
  const drawing = drawingOf(block, view.graphical, metrics, undefined, pane);
  return { drawing, ...(places.get(block.id) ?? nodePosition(block, drawing)), scale: block.scale };
}

/**
 * The ID of the timeline or virtual timeline whose card holds what
 * `resolved` names: the one an entry, a timestamp or an elision lies on,
 * the line a chunk is drawn on, a part's owner's; `null` for a container,
 * whose box is its own, and for what no one card holds (a MatchStamp and
 * its anchors, a FlowMap, a MeasureMap, the title).
 */
function ownerLine(resolved: Subject["resolved"]): string | null {
  switch (resolved.kind) {
    case "entry":
    case "timestamp":
    case "elision":
      return resolved.at.timeline.id;
    case "chunk":
    case "chunk_band":
      return resolved.line.kind === "timeline"
        ? resolved.line.at.timeline.id
        : resolved.line.virtual.id;
    case "part":
      return ownerLine(resolved.owner);
    case "workspace":
    case "block":
    case "title":
    case "frame":
    case "timeline":
    case "card":
    case "band":
    case "measure_map":
    case "matchstamp":
    case "anchor":
    case "flow_map":
    case "virtual_timeline":
    case "virtual_card":
    case "virtual_band":
      return null;
    default:
      return assertNever(resolved);
  }
}

/**
 * The box `subject` is cut to: its own, else the card of the timeline that
 * holds it, as the canvas resolves that card where `canvas.editing` works;
 * `null` where neither is drawn, for the whole block.
 */
function boxToCut(view: View, subject: Subject, canvas: Canvas): DrawnBox | null {
  if (subject.box !== null) return subject.box;
  const id = ownerLine(subject.resolved);
  if (id === null) return null;
  const card = { block: subject.block, id, part: ["card" as const] };
  const [found] = resolveSelection(
    view,
    selectionOf([card]),
    canvas.editing,
    canvas.metrics,
    canvas.pane,
  );
  return found?.box ?? null;
}

/** The rectangle of `box` of `placed` on the canvas; with none, its whole drawing. */
function rectangleOf(box: DrawnBox | null, placed: Placed): Cut {
  const { drawing, x, y, scale } = placed;
  const whole = { x: 0, y: 0, width: drawing.width, height: drawing.height };
  const { x: left, y: top, width, height } = box ?? whole;
  return { x: x + left * scale, y: y + top * scale, width: width * scale, height: height * scale };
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
 * without one, the card of the timeline holding it, else its block's whole
 * drawing). The drawings and positions are the canvas's at `metrics` and
 * `pane`, the blocks where the canvas places them (an arranged workspace
 * packs them), a card where `editing`, the innermost open editor, works.
 * `null` when there is nothing to draw.
 */
export function exportScope(
  view: View,
  subjects: readonly Subject[],
  metrics: FontMetrics,
  pane: Pane | undefined,
  editing: Editing | null = null,
): ExportScope | null {
  const canvas: Canvas = { metrics, pane, editing };
  const places = blockPlaces(view, metrics, pane);
  if (subjects.length === 0) {
    const shown = shownBlocksInOrder(view);
    if (shown.length === 0) return null;
    return {
      placed: shown.map((block) => placedOf(view, block, places, canvas)),
      cut: null,
      stem: fileStem(view.name),
    };
  }
  const held = new Set<BlockId>(subjects.map((subject) => subject.block));
  const blocks = blocksInOrder(view).filter((block) => held.has(block.id));
  const placedBy = new Map(
    blocks.map((block) => [block.id, placedOf(view, block, places, canvas)] as const),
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
    return at === undefined ? [] : [rectangleOf(boxToCut(view, subject, canvas), at)];
  });
  return { placed, cut: union(rectangles), stem };
}
