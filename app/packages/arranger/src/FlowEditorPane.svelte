<script lang="ts">
/**
 * The flow subeditor's pane, folded out under the edited card: one row per
 * FlowMap of the root, each drawn as its virtual timeline on the card's
 * scale (`flowPaneOf`), its name where a card has its name and its chips
 * above its line; Add + and Recompute in its head; the edited row (a new
 * FlowMap's, or a hand-made one's, chosen by a press or Enter on one of its
 * entries or by its Edit button) with its own Done and Cancel and "+ Gap",
 * which adds a gap at once, its length then typed in the row itself or
 * set by dragging the handle at the gap's right end, every other row
 * offering its Insert meanwhile; computed rows stay read only. A chunk
 * double-clicked on a virtual or switched card opens the pane with its
 * FlowMap's row folded out as the edited one (a hand-made row) and its
 * entry chosen: drawn selected and scrolled into the pane's view. The rows
 * keep the order first shown while the editor is open (`keptOrder`). The
 * wheel over the pane pans and zooms the canvas as anywhere else on it;
 * the pane is as wide as the canvas right of the card allows, and wider
 * rows scroll inside it. Drags carry the card's elements, a row's entries
 * and whole rows into the edited row, within it, or (a row) onto the
 * canvas as a card of its own (`gestures/flowDrag.ts`); "Place as card"
 * places a row's card at the height of its row, right of the pane as
 * shown (`rowPlace`). Where the findings are not known, a paragraph below
 * the rows says why, whole (a refusal by the server, or a failure to ask it).
 * An overlay of the canvas: nothing in it is part of the drawing.
 */
import type { Block, Granularity } from "@timetoalign/tilie-core";
import { assertNever, findTimeline, GRID_FREE, quantize } from "@timetoalign/tilie-core";
import { toFloat } from "@timetoalign/tilie-core/numbers";
import type { Drawing } from "@timetoalign/tilie-layout";
import { isAffordance } from "@timetoalign/tilie-writers";
import type { Viewport } from "@xyflow/svelte";
import { ViewportPortal } from "@xyflow/svelte";
import Button from "./controls/Button.svelte";
import EditPair from "./controls/EditPair.svelte";
import type { Draft, FlowEditorSession, FlowTarget } from "./flowEditor.svelte.ts";
import type { Dragged, FlowEntry } from "./flowEditor.ts";
import {
  cardPress,
  draggedGapText,
  entryText,
  exactValue,
  findingsFailureText,
  gapText,
  keptOrder,
  proposedGap,
  sweptValue,
} from "./flowEditor.ts";
import type { ChunkSpan, FlowPane, PaneRow } from "./flowEditorRows.ts";
import {
  EMPTY_DRAFT,
  PANE_FONT_SIZE,
  PANE_GAP,
  PANE_HEAD,
  PANE_MARGIN,
  PLACE_GAP,
  ROW_HEAD,
  rowPlace,
  shownWidth,
} from "./flowEditorRows.ts";
import type { GestureSlot, Point } from "./gesture.ts";
import { drawingPoint, sourceAt } from "./gesture.ts";
import type { ScreenRect } from "./gestures/flowDrag.ts";
import {
  dropAt,
  dropIndex,
  FLY_DURATION,
  followDrag,
  insideDistance,
  twinMiddle,
  twinOpacity,
  unionRect,
} from "./gestures/flowDrag.ts";

interface Props {
  pane: FlowPane;
  target: FlowTarget;
  session: FlowEditorSession;
  /** The new FlowMap's row of this editor; `null` while none is open. */
  draft: Draft | null;
  /** The edited block as shown, and its drawing. */
  block: Block;
  drawing: Drawing;
  /** Where the block's drawing lies on the canvas: its node's position. */
  origin: Point;
  viewport: Viewport;
  /** The canvas's width in screen pixels. */
  canvasWidth: number;
  /** Whether a server recomputes the computed FlowMaps. */
  server: boolean;
  granularity: Granularity;
  /** The step a placed card's position is rounded to. */
  step: number;
  reducedMotion: boolean;
  slot: GestureSlot;
  /** The canvas point under a client point; `undefined` before the canvas exists. */
  toCanvas: (client: Point) => Point | undefined;
}

let {
  pane,
  target,
  session,
  draft,
  block,
  drawing,
  origin,
  viewport,
  canvasWidth,
  server,
  granularity,
  step,
  reducedMotion,
  slot,
  toCanvas,
}: Props = $props();

/** Canvas pixels per drawing unit. */
const s = $derived(block.scale);
const manifest = $derived(block.manifest);
const rootName = $derived(
  manifest.timelines.find((item) => item.id === target.root)?.name ?? target.root,
);

/**
 * The order the rows were last shown in, and the editor they were shown
 * for: a record of what was drawn, which no reaction follows. It lasts as
 * long as the pane, which goes when the editor closes.
 */
let shown: { readonly target: FlowTarget; readonly ids: readonly string[] } | null = null;

/**
 * The rows in the order first shown while the editor is open: a row shown
 * keeps its place, a new one comes last (`keptOrder`); another editor's
 * rows start in `flowRows`'s order.
 */
const rows = $derived.by(() => {
  const ids = pane.rows.map((row) => row.row.id);
  const same =
    shown !== null &&
    shown.target.session === target.session &&
    shown.target.block === target.block &&
    shown.target.root === target.root;
  const order = same && shown !== null ? keptOrder(shown.ids, ids) : ids;
  shown = { target, ids: order };
  return order.flatMap((id) => pane.rows.find((row) => row.row.id === id) ?? []);
});

/** Why this root's findings are not known (refused, or not asked of the server); `null` otherwise. */
const findingsFailure = $derived(session.findingsFailureOf(target));

/** The entry a double-click on its chunk chose (`FlowEditorSession.choose`); `null` for none. */
const chosen = $derived(session.chosenOf(target));

/** Whether the entry `index` of `row` is the chosen one. */
function isChosen(row: PaneRow, index: number): boolean {
  return chosen !== null && chosen.flowMap === row.row.id && chosen.index === index;
}

/** Bring the chosen entry into the pane's view, scrolling the pane alone, never the canvas around it. */
function showChosen(element: HTMLElement): void {
  const scroller = element.closest<HTMLElement>(".tilie-flow-pane");
  if (scroller !== null) {
    const box = element.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    if (box.right > view.right) scroller.scrollLeft += box.right - view.right;
    if (box.left < view.left) scroller.scrollLeft -= view.left - box.left;
  }
}

/** The edited row as drawn, once its FlowMap is written; `null` otherwise. */
const draftRow = $derived(
  draft?.flowMap == null ? null : (pane.rows.find((row) => row.row.id === draft.flowMap) ?? null),
);

/**
 * The pane's width as shown, in drawing units (`shownWidth`): its rows',
 * or the canvas's room right of the card's left edge less a margin.
 */
const paneWidth = $derived.by(() => {
  const k = s * viewport.zoom;
  const left = viewport.x + (origin.x + pane.x * s) * viewport.zoom;
  return shownWidth(pane, (canvasWidth - left - PANE_MARGIN) / k);
});

/** The pane's element, read by the drags as they measure it: no reaction follows it. */
let paneElement: HTMLElement | undefined;

/** The FlowMap of the row whose cut name the pointer is on; `null` while it is on none. */
let hoveredName: string | null = null;

/**
 * The FlowMap of the row whose whole name Escape hid, until the pointer enters
 * that name again or the keyboard focuses it again; `null` while none is hidden.
 */
let hiddenWhole: string | null = $state(null);

/**
 * Escape hides the whole name shown: the focused name's, else the hovered one's.
 * The key is read as it bubbles and never taken, so whatever else Escape does in
 * the pane (closing the gap's field) it still does.
 */
function hideWhole(event: KeyboardEvent): void {
  if (event.key !== "Escape" || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return;
  }
  const focused =
    event.target instanceof Element && event.target.matches(".name[data-whole]")
      ? (event.target.closest<HTMLElement>("[data-flow-map]")?.dataset.flowMap ?? null)
      : null;
  const shown = focused ?? hoveredName;
  if (shown !== null) hiddenWhole = shown;
}

/** Keep the pane's element while it is mounted, and read Escape in it (`hideWhole`). */
function holdPane(element: HTMLElement): () => void {
  paneElement = element;
  element.addEventListener("keydown", hideWhole);
  return () => {
    element.removeEventListener("keydown", hideWhole);
    if (paneElement === element) paneElement = undefined;
  };
}

/** A row's name, shown again whole as the pointer enters it or the keyboard focuses it. */
function showWhole(row: PaneRow): void {
  if (hiddenWhole === row.row.id) hiddenWhole = null;
}

/** The translucent twin a drag lifts: its text or its row's drawing, where it is and how opaque. */
interface Twin {
  readonly text: string;
  readonly row: PaneRow | null;
  readonly x: number;
  readonly y: number;
  readonly opacity: number;
  readonly flying: boolean;
}
let twin: Twin | null = $state.raw(null);
/** A stretch swept on a line of the card, in drawing units; `null` while none is. */
let sweep: { readonly x1: number; readonly x2: number; readonly y: number } | null =
  $state.raw(null);

/**
 * The gap length typed in the edited row: the length of its gap entry
 * `index` (the one "+ Gap" has just added, which is selected, or one
 * clicked), or a new gap's at its end (`index` null) where "+ Gap" has no
 * length to propose; `null` while none is typed.
 */
let gap: { index: number | null; text: string; error: string | null } | null = $state(null);

/**
 * A gap's handle being dragged: the gap entry `index`, where its right
 * end is drawn meanwhile (pane coordinates) and the length it would be
 * given; `null` while none is dragged.
 */
let gapDrag: { readonly index: number; readonly x: number; readonly text: string } | null =
  $state.raw(null);

/** The editor's area on screen: the card and the pane. */
function editorRect(): ScreenRect | null {
  if (paneElement === undefined) return null;
  const rect = paneElement.getBoundingClientRect();
  const k = s * viewport.zoom;
  const cardRect = {
    left: rect.left,
    top: rect.top - (PANE_GAP + pane.card.height) * k,
    right: rect.left + pane.card.width * k,
    bottom: rect.top,
  };
  return unionRect(cardRect, rect);
}

/** The new row's area on screen; `null` while none is open. */
function draftRect(): ScreenRect | null {
  return paneElement?.querySelector(".row.draft")?.getBoundingClientRect() ?? null;
}

/** The entry index the pointer at `at` inserts at on the new row. */
function draftIndex(at: Point): number {
  const svg = paneElement?.querySelector(".row.draft svg");
  if (draftRow === null || svg == null) return 0;
  const rect = svg.getBoundingClientRect();
  const x = rect.width > 0 ? ((at.x - rect.left) * pane.width) / rect.width : 0;
  return dropIndex(draftRow.chunks, x, draftRow.row.entries.length);
}

/** The twin's opacity with the point deciding its drop at `at`. */
function opacityAt(at: Point): number {
  const rect = editorRect();
  return rect === null ? 1 : twinOpacity(insideDistance(rect, at));
}

/**
 * The middle of the timeline `row` draws, lifted as a twin whose top left
 * corner lies at `corner` (client pixels): halfway along its line, halfway
 * down its drawing; the point that decides whether the row has been
 * carried out of the editor.
 */
function rowMiddle(row: PaneRow, corner: Point): Point {
  const k = s * viewport.zoom;
  const start = { x: corner.x + row.lineStart * k, y: corner.y };
  return twinMiddle(start, (row.lineEnd - row.lineStart) * k, row.viewBox.height * k);
}

/** Fly the twin back to where it was lifted, then remove it; at once under reduced motion. */
function flyBack(home: Point): void {
  const shown = twin;
  if (shown === null || reducedMotion) {
    twin = null;
    return;
  }
  twin = { ...shown, x: home.x, y: home.y, flying: true };
  setTimeout(() => {
    if (twin?.flying === true) twin = null;
  }, FLY_DURATION);
}

/**
 * Drag `dragged` from the press `event`, its twin showing `text` (or the
 * row `row`'s drawing) lifted from `home` (client pixels of its top left
 * corner): to the new row (it lands, or moves there from it), out of the
 * editor (a row is placed as a card), or back.
 */
function drag(
  event: PointerEvent,
  dragged: Dragged,
  text: string,
  row: PaneRow | null,
  home: Point,
): void {
  const grab = { x: event.clientX - home.x, y: event.clientY - home.y };
  const placed = (at: Point) => ({ x: at.x - grab.x, y: at.y - grab.y });
  /** A row's twin's middle, which decides its leaving the editor; `null` for anything else. */
  const middle = (at: Point) => (row === null ? null : rowMiddle(row, placed(at)));
  const opacity = (at: Point) => opacityAt(middle(at) ?? at);
  followDrag(
    event,
    {
      start(at) {
        twin = { text, row, ...placed(at), opacity: opacity(at), flying: false };
      },
      move(at) {
        if (twin !== null) twin = { ...twin, ...placed(at), opacity: opacity(at) };
      },
      drop(at, alt) {
        const editor = editorRect();
        const where =
          editor === null
            ? "back"
            : dropAt(at, middle(at), editor, draft === null ? null : draftRect());
        if (where === "draft") {
          twin = null;
          const index = draftIndex(at);
          const from = dragged.kind === "entry" ? dragged.from : null;
          if (from !== null && from.flowMap === draft?.flowMap) {
            session.move(target, from.index, index, alt);
          } else {
            session.land(target, dragged, index);
          }
          return;
        }
        if (where === "canvas" && dragged.kind === "row") {
          const corner = toCanvas(placed(at));
          twin = null;
          if (corner !== undefined) {
            session.place(
              target,
              dragged.flowMap,
              quantize((corner.x - block.x) / s, step),
              quantize((corner.y - block.y) / s, step),
            );
          }
          return;
        }
        flyBack(home);
      },
      abort() {
        flyBack(home);
      },
    },
    slot,
  );
}

/**
 * A press on the edited card: a Region's brace or label, a child's line or
 * the root's line is carried into the new row, and with Shift a stretch is
 * swept on the root's or a child's line (a new Region). Whether the press
 * is taken; a taken press is the pane's alone, so nothing behind it starts
 * a pan, a node drag or a marquee.
 */
export function pressCard(event: PointerEvent): boolean {
  if (event.button !== 0 || !event.isPrimary) return false;
  const source = sourceAt(
    event.target,
    drawingPoint(event.target, { x: event.clientX, y: event.clientY }),
  );
  const drawn = source === null || isAffordance(source) ? null : source;
  const pressed = cardPress(manifest, target.root, drawn, event.shiftKey);
  if (pressed === null) return false;
  event.preventDefault();
  event.stopPropagation();
  if (pressed.kind === "line") {
    const surface = event.target;
    const pointAt = (at: Point) => drawingPoint(surface, at);
    const start = pointAt({ x: event.clientX, y: event.clientY });
    if (start === null) return true;
    const pixel = 1 / (s * viewport.zoom);
    followDrag(
      event,
      {
        start() {
          sweep = { x1: start.x, x2: start.x, y: start.y };
        },
        move(at) {
          const point = pointAt(at);
          if (point !== null && sweep !== null) sweep = { ...sweep, x2: point.x };
        },
        drop(at) {
          const end = pointAt(at);
          sweep = null;
          if (end === null) return;
          const value = (x: number) =>
            sweptValue(block, drawing, pane.key, pressed.timeline, x, pixel, granularity);
          const [a, b] = [value(start.x), value(end.x)];
          const numberType = findTimeline(manifest, pressed.timeline)?.number_type;
          if (a === null || b === null || numberType === undefined) return;
          const order = exactValue(a, numberType).compare(exactValue(b, numberType));
          if (order === 0) return;
          const [from, to] = order < 0 ? [a, b] : [b, a];
          session.land(target, { kind: "sweep", timeline: pressed.timeline, start: from, end: to });
        },
        abort() {
          sweep = null;
        },
      },
      slot,
    );
    return true;
  }
  const text = textOf(pressed);
  drag(event, pressed, text, null, { x: event.clientX - 8, y: event.clientY - 8 });
  return true;
}

/** The text a dragged thing's twin shows. */
function textOf(dragged: Dragged): string {
  switch (dragged.kind) {
    case "root":
      return `${rootName} (the whole timeline)`;
    case "element":
      return entryText(manifest, dragged.id);
    case "entry":
      return entryText(manifest, dragged.entry);
    case "row":
      return dragged.flowMap;
    case "sweep":
      return dragged.timeline;
    default:
      return assertNever(dragged);
  }
}

/** A press on an entry of a row: it is carried as its source. */
function pressEntry(event: PointerEvent, row: PaneRow, index: number): void {
  if (event.button !== 0 || !event.isPrimary) return;
  const entry = row.row.entries[index];
  if (entry === undefined) return;
  if (!isChosen(row, index)) session.unchoose(target);
  event.preventDefault();
  const element = event.currentTarget as HTMLElement;
  const rect = element.getBoundingClientRect();
  drag(
    event,
    { kind: "entry", entry, from: { flowMap: row.row.id, index } },
    entryText(manifest, entry),
    null,
    { x: rect.left, y: rect.top },
  );
}

/** A press on a row's name: the whole row is lifted, its twin its drawing. */
function pressRow(event: PointerEvent, row: PaneRow): void {
  if (event.button !== 0 || !event.isPrimary) return;
  event.preventDefault();
  const element = (event.currentTarget as HTMLElement).closest(".row");
  const rect = element?.querySelector("svg")?.getBoundingClientRect();
  drag(
    event,
    { kind: "row", flowMap: row.row.id },
    row.row.name,
    row,
    rect === undefined ? { x: event.clientX, y: event.clientY } : { x: rect.left, y: rect.top },
  );
}

/**
 * "Place as card": the row's card at the height of its row, right of the
 * pane as shown (`rowPlace`), exactly where its row lies rather than on
 * the grid, so the placed cards stand one under another as their rows do.
 */
function placeAtRow(row: PaneRow): void {
  const gap = PLACE_GAP / (s * viewport.zoom);
  const at = rowPlace(pane, rows, row.row.id, { width: paneWidth, gap });
  if (at === null) return;
  const x = quantize(at.x - drawing.origin.x, GRID_FREE);
  const y = quantize(at.y - drawing.origin.y, GRID_FREE);
  session.place(target, row.row.id, x, y);
}

/**
 * The keys of an entry: in the edited row Alt+arrows move it, D copies it,
 * Delete removes it; elsewhere Enter inserts it into the edited row, or,
 * with none edited, makes a hand-made row the edited one.
 */
function entryKey(event: KeyboardEvent, row: PaneRow, index: number): void {
  const entry = row.row.entries[index];
  if (entry === undefined) return;
  const own = row === draftRow;
  let acted = false;
  if (draft === null && (event.key === "Enter" || event.key === " ")) {
    edit(row);
    event.preventDefault();
    return;
  }
  if (own && event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
    acted = session.move(target, index, event.key === "ArrowLeft" ? index - 1 : index + 2, false);
  } else if (own && (event.key === "d" || event.key === "D")) {
    acted = session.move(target, index, index + 1, true);
  } else if (own && event.key === "Enter" && typeof entry !== "string") {
    gap = { index, text: gapText(entry), error: null };
    acted = true;
  } else if (own && (event.key === "Delete" || event.key === "Backspace")) {
    acted = session.remove(target, index);
  } else if (!own && draft !== null && (event.key === "Enter" || event.key === " ")) {
    acted = session.land(target, { kind: "entry", entry, from: { flowMap: row.row.id, index } });
  }
  if (acted || event.key === "Enter" || event.key === " ") event.preventDefault();
}

/** A press (a click, no drag) on a row's entry, or its Edit button: a hand-made row becomes the edited one. */
function edit(row: PaneRow): void {
  if (draft === null && !row.row.computed && session.edit(target, row.row.id)) gap = null;
}

/** Add +: a new row, no gap typed yet. */
function addRow(): void {
  gap = null;
  session.add(target);
}

/**
 * A click on a row's entry: a hand-made row becomes the edited one, and a
 * gap entry of the edited row has its length typed in the row.
 */
function clickEntry(row: PaneRow, index: number): void {
  const entry = row.row.entries[index];
  const own = row === draftRow;
  if (!own) edit(row);
  if (entry === undefined || typeof entry === "string") return;
  if (own || session.draftOf(target)?.flowMap === row.row.id) {
    gap = { index, text: gapText(entry), error: null };
  }
}

/**
 * "+ Gap": a gap added at once at the edited row's end, as long as its last
 * chunk plays (`proposedGap`), and selected, its length shown to be typed;
 * where no length is proposed, its length is typed first.
 */
function addGap(): void {
  const text = proposedGap(manifest, target.root, draft?.flowMap ?? null);
  if (text === "") {
    gap = { index: null, text, error: null };
    return;
  }
  const error = session.gap(target, text);
  if (error !== null) {
    gap = { index: null, text, error };
    return;
  }
  const now = session.draftOf(target);
  gap = { index: now === null ? 0 : session.entriesOf(now).length - 1, text, error: null };
}

/**
 * A press on the handle at the right end of the edited row's gap `span`:
 * dragged, the gap's length follows the handle (`draggedGapText`, the
 * root's axis at the rows' scale), shown in a flag beside it; released,
 * the length is stored in one change of the row's chunks.
 */
function pressGapHandle(event: PointerEvent, row: PaneRow, span: ChunkSpan): void {
  if (event.button !== 0 || !event.isPrimary) return;
  const entry = row.row.entries[span.index];
  const numberType = findTimeline(manifest, target.root)?.number_type;
  if (entry === undefined || typeof entry === "string" || numberType === undefined) return;
  if (!(pane.unit > 0)) return;
  event.preventDefault();
  event.stopPropagation();
  const k = s * viewport.zoom;
  const perPixel = 1 / (pane.unit * k);
  const start = toFloat(exactValue(entry.gap, numberType));
  const index = span.index;
  const lengthAt = (at: Point) =>
    draggedGapText(start + (at.x - event.clientX) * perPixel, perPixel, numberType);
  followDrag(
    event,
    {
      start() {
        gapDrag = { index, x: span.x2, text: gapText(entry) };
      },
      move(at) {
        gapDrag = { index, x: span.x2 + (at.x - event.clientX) / k, text: lengthAt(at) };
      },
      drop(at) {
        gapDrag = null;
        const text = lengthAt(at);
        const error = session.regap(target, index, text);
        if (gap !== null && gap.index === index) gap = { index, text, error };
      },
      abort() {
        gapDrag = null;
      },
    },
    slot,
  );
}

/** The edited row's Done or Cancel; the gap typed there goes with it. */
function finish(kept: boolean): void {
  gap = null;
  if (kept) session.done(target);
  else session.cancel(target);
}

/** The label an entry is announced by. */
function entryLabel(row: PaneRow, entry: FlowEntry, index: number): string {
  const count = row.row.entries.length;
  return `${entryText(manifest, entry)}, entry ${index + 1} of ${count}`;
}

/** The length typed, exact: a new gap at the edited row's end, or its gap entry's new length. */
function writeGap(): void {
  if (gap === null) return;
  const { index, text } = gap;
  const error = index === null ? session.gap(target, text) : session.regap(target, index, text);
  gap = error === null ? null : { index, text, error };
}

/** Keys of the gap's input: Enter writes it, Escape closes it. */
function gapKey(event: KeyboardEvent): void {
  if (event.key === "Enter") writeGap();
  else if (event.key === "Escape") gap = null;
  else return;
  event.preventDefault();
}

/** Focus the gap's input as it appears, its length selected so that typing replaces it. */
function focusInput(element: HTMLInputElement): void {
  element.focus();
  element.select();
}
</script>

{#snippet editPair()}
  <EditPair
    keep="Done"
    drop="Cancel"
    size="small"
    changes={session.changes(target)}
    onkeep={() => finish(true)}
    ondrop={() => finish(false)}
  />
{/snippet}

{#snippet gapControl()}
  <Button size="small" onclick={addGap}>+ Gap</Button>
  {#if gap !== null}
    <label class="gap">
      {gap.index === null ? "Gap length" : `Length of gap ${gap.index + 1}`}
      <input
        type="text"
        inputmode="decimal"
        data-testid="flow-gap"
        bind:value={() => gap?.text ?? "", (text) => {
          if (gap !== null) gap.text = text;
        }}
        aria-invalid={gap.error !== null}
        onkeydown={gapKey}
        {@attach focusInput}
      />
    </label>
    <Button size="small" onclick={writeGap}>{gap.index === null ? "Add gap" : "Set gap"}</Button>
    {#if gap.error !== null}<span class="problem" role="alert">{gap.error}</span>{/if}
  {/if}
{/snippet}

{#snippet rowDrawing(row: PaneRow)}
  <svg
    width={pane.width * s}
    height={row.viewBox.height * s}
    viewBox="{row.viewBox.x} {row.viewBox.y} {pane.width} {row.viewBox.height}"
    aria-hidden="true"
  >
    {#each row.items as item (item.index)}
      <svelte:element this={item.tag} {...item.attributes}>{item.text}</svelte:element>
    {/each}
  </svg>
{/snippet}

{#snippet chips(row: PaneRow)}
  {#each row.row.chips as chip (chip.kind)}
    <span class="chip" data-chip={chip.kind} title={chip.title}>{chip.text}</span>
  {/each}
{/snippet}

{#snippet drawnRow(row: PaneRow, own: boolean)}
  <li
    class={["row", own && "draft"]}
    aria-label={row.row.name}
    data-testid="flow-row"
    data-flow-map={row.row.id}
  >
    <div class="head" style:height="{ROW_HEAD * s}px" style:padding-left="{pane.lineStart * s}px">
      {@render chips(row)}
      {#if own}
        {@render editPair()}
        {@render gapControl()}
      {:else}
        {#if draft !== null}
          <Button
            size="small"
            onclick={() => session.land(target, { kind: "row", flowMap: row.row.id })}
            >Insert</Button
          >
        {:else if !row.row.computed}
          <Button size="small" onclick={() => edit(row)}>Edit</Button>
        {/if}
        <Button size="small" onclick={() => placeAtRow(row)}>Place as card</Button>
      {/if}
      {#if row.problem !== null}<span class="problem" role="status">{row.problem}</span>{/if}
    </div>
    <div class="drawing">
      {@render rowDrawing(row)}
      {#if row.name.whole === null}
        <span
          class="name"
          role="presentation"
          data-testid="flow-row-name"
          style:left="{pane.nameX * s}px"
          style:top="{row.lineY * s}px"
          onpointerdown={(event) => pressRow(event, row)}>{row.name.text}</span
        >
      {:else}
        <!--
          A cut name is a tab stop of its own, so the keyboard can show it whole (on its
          focus, never on the row's buttons or chunks, which it would cover), as a tooltip's
          trigger is; a screen reader reads the whole name, never the cut one. It does
          nothing on a key: its drag's keyboard way is the row's "Place as card".
        -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
        <span
          class="name"
          tabindex="0"
          data-testid="flow-row-name"
          data-whole={row.name.whole}
          data-hidden={hiddenWhole === row.row.id ? "" : undefined}
          style:left="{pane.nameX * s}px"
          style:top="{row.lineY * s}px"
          onpointerdown={(event) => pressRow(event, row)}
          onpointerenter={() => {
            hoveredName = row.row.id;
            showWhole(row);
          }}
          onpointerleave={() => {
            if (hoveredName === row.row.id) hoveredName = null;
          }}
          onfocus={() => showWhole(row)}
          ><span aria-hidden="true">{row.name.text}</span><span class="whole-text"
            >{row.name.whole}</span
          ></span
        >
      {/if}
      {#each row.chunks as span (span.index)}
        {@const entry = row.row.entries[span.index]}
        {#if entry !== undefined}
          <button
            type="button"
            class={[
              "entry",
              ((own && gap?.index === span.index) || isChosen(row, span.index)) && "selected",
            ]}
            data-testid="flow-entry"
            data-index={span.index}
            aria-current={isChosen(row, span.index) ? "true" : undefined}
            {@attach isChosen(row, span.index) ? showChosen : undefined}
            aria-label={entryLabel(row, entry, span.index)}
            aria-keyshortcuts={own
              ? `Alt+ArrowLeft Alt+ArrowRight D Delete${span.gap ? " Enter" : ""}`
              : "Enter"}
            style:left="{span.x1 * s}px"
            style:width="{Math.max(span.x2 - span.x1, 2) * s}px"
            style:height="{row.viewBox.height * s}px"
            onpointerdown={(event) => pressEntry(event, row, span.index)}
            onclick={(event) => {
              // Enter on a focused button also clicks it; the key has acted already.
              if (event.detail > 0) clickEntry(row, span.index);
            }}
            onkeydown={(event) => entryKey(event, row, span.index)}
          ></button>
          {#if own && span.gap && pane.unit > 0}
            {@const end = gapDrag?.index === span.index ? gapDrag.x : span.x2}
            <span
              class="gap-handle"
              role="presentation"
              data-testid="flow-gap-handle"
              data-index={span.index}
              style:left="{end * s}px"
              style:height="{row.viewBox.height * s}px"
              onpointerdown={(event) => pressGapHandle(event, row, span)}
            ></span>
            {#if gapDrag?.index === span.index}
              <span
                class="gap-flag"
                data-testid="flow-gap-flag"
                style:left="{end * s}px"
                style:top="{row.lineY * s}px">gap {gapDrag.text}</span
              >
            {/if}
          {/if}
        {/if}
      {/each}
    </div>
  </li>
{/snippet}

<ViewportPortal target="front" class="tilie-overlay">
  <section
    class={["tilie-flow-pane", "nodrag", "nopan"]}
    aria-label="FlowMaps of {rootName}"
    data-testid="flow-pane"
    {@attach holdPane}
    style:left="{origin.x + pane.x * s}px"
    style:top="{origin.y + pane.y * s}px"
    style:width="{paneWidth * s}px"
    style:font-size="{PANE_FONT_SIZE * s}px"
  >
    <div class="pane-head" style:height="{PANE_HEAD * s}px">
      <Button size="small" onclick={addRow} disabled={draft !== null}>Add +</Button>
      <Button
        size="small"
        onclick={() => void session.recompute(target)}
        disabled={!server || session.recomputing}
        aria-describedby={server ? undefined : "tilie-flow-no-server"}
        >{session.recomputing ? "Recomputing…" : "Recompute"}</Button
      >
      {#if !server}
        <span class="reason" id="tilie-flow-no-server">Recomputing needs a server</span>
      {/if}
    </div>
    <ul style:width="{pane.width * s}px">
      {#each rows as row (row.row.id)}
        {@render drawnRow(row, row === draftRow)}
      {/each}
      {#if draft !== null && draft.flowMap === null}
        <li
          class="row draft empty"
          aria-label="New FlowMap"
          data-testid="flow-draft"
        >
          <div class="head" style:height="{ROW_HEAD * s}px" style:padding-left="{pane.lineStart * s}px">
            {@render editPair()}
            {@render gapControl()}
          </div>
          <p class="hint" style:height="{EMPTY_DRAFT * s}px" style:padding-left="{pane.lineStart * s}px">
            Drag a Region, a child, the line or a row here
          </p>
        </li>
      {/if}
    </ul>
    {#if findingsFailure !== null}
      <p class="reason problem failure" role="status" data-testid="flow-findings-failure"
        >{findingsFailureText(findingsFailure)}</p
      >
    {/if}
  </section>
  {#if sweep !== null}
    <div
      class="tilie-flow-sweep"
      aria-hidden="true"
      data-testid="flow-sweep"
      style:left="{origin.x + Math.min(sweep.x1, sweep.x2) * s}px"
      style:top="{origin.y + (sweep.y - 6) * s}px"
      style:width="{Math.abs(sweep.x2 - sweep.x1) * s}px"
      style:height="{12 * s}px"
    ></div>
  {/if}
</ViewportPortal>

{#if twin !== null}
  {@const lifted = twin.row}
  <div
    class={["tilie-flow-twin", twin.flying && "flying"]}
    aria-hidden="true"
    data-testid="flow-twin"
    style:left="{twin.x}px"
    style:top="{twin.y}px"
    style:opacity={twin.opacity}
    style:--fly="{FLY_DURATION}ms"
  >
    {#if lifted !== null}
      <svg
        width={pane.width * s * viewport.zoom}
        height={lifted.viewBox.height * s * viewport.zoom}
        viewBox="{lifted.viewBox.x} {lifted.viewBox.y} {pane.width} {lifted.viewBox.height}"
      >
        {#each lifted.items as item (item.index)}
          <svelte:element this={item.tag} {...item.attributes}>{item.text}</svelte:element>
        {/each}
      </svg>
    {:else}
      <span class="label">{twin.text}</span>
    {/if}
  </div>
{/if}

<style>
  .tilie-flow-pane {
    position: absolute;
    box-sizing: border-box;
    overflow-x: auto;
    overflow-y: hidden;
    pointer-events: all;
    background: var(--tilie-surface, #fff);
    /* Lines that take no room, so each row lies exactly where the pane's model puts it. */
    outline: 1px solid var(--tilie-border, #c8c8c8);
    outline-offset: -1px;
    border-radius: 4px;
    /* biome-ignore lint/a11y/useGenericFontNames: the pane's drawing is laid out with these faces' advances alone. */
    font-family: "TiLiE DejaVu Sans", "TiLiE Noto Music";
    /* The shared small buttons take the pane's own size, which follows the canvas's zoom. */
    --tilie-font-small: 1em;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .pane-head,
  .head {
    display: flex;
    align-items: center;
    gap: 0.4em;
    white-space: nowrap;
  }

  .pane-head {
    padding: 0 0.5em;
    box-shadow: inset 0 -1px 0 var(--tilie-tint, #ececec);
  }

  .row {
    position: relative;
  }

  .row + .row {
    box-shadow: inset 0 1px 0 var(--tilie-tint, #ececec);
  }

  .row.draft {
    outline: 1px dashed var(--tilie-success, #1e7e34);
    outline-offset: -1px;
  }

  .drawing {
    position: relative;
  }

  .drawing svg {
    display: block;
    overflow: visible;
    font-kerning: none;
    font-variant-ligatures: none;
    text-rendering: geometricPrecision;
  }

  .name {
    position: absolute;
    transform: translateY(-50%);
    cursor: grab;
    touch-action: none;
    user-select: none;
    white-space: nowrap;
    /* Unhinted advances, as the drawing's texts: the name is cut to the width the advance table gives. */
    font-kerning: none;
    font-variant-ligatures: none;
    text-rendering: geometricPrecision;
  }

  /*
   * A cut name shown whole under the pointer and while it holds the keyboard focus, never while
   * the focus is on its row's buttons or chunks (the whole name would cover the chunks), on an
   * opaque face over what lies behind; Escape hides it (`data-hidden`). The overlay is the
   * focused name's own, so it never covers the focused element.
   */
  .name[data-whole]:not([data-hidden]):hover,
  .name[data-whole]:not([data-hidden]):focus-visible {
    z-index: 2;
  }

  .name[data-whole]:focus-visible {
    outline: var(--tilie-focus-ring, 2px solid #0a84ff);
    outline-offset: 1px;
  }

  /* Read by a screen reader in place of the cut text, never drawn. */
  .whole-text {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .name[data-whole]:not([data-hidden]):hover::after,
  .name[data-whole]:not([data-hidden]):focus-visible::after {
    content: attr(data-whole);
    position: absolute;
    top: 0;
    left: -0.25em;
    padding: 0 0.25em;
    outline: 1px solid var(--tilie-flag-border, #c8c8c8);
    background: var(--tilie-flag-background, #fff);
  }

  .entry {
    position: absolute;
    top: 0;
    padding: 0;
    border: none;
    border-radius: 3px;
    background: transparent;
    font: inherit;
    cursor: grab;
    touch-action: none;
  }

  .entry:hover {
    background: color-mix(in srgb, var(--tilie-selection, #0a84ff) 8%, transparent);
  }

  .entry.selected {
    background: color-mix(in srgb, var(--tilie-selection, #0a84ff) 18%, transparent);
    outline: 1px solid var(--tilie-selection, #0a84ff);
    outline-offset: -1px;
  }

  .gap-handle {
    position: absolute;
    top: 0;
    z-index: 1;
    box-sizing: border-box;
    width: 6px;
    margin-left: -3px;
    border-right: 2px solid var(--tilie-selection, #0a84ff);
    cursor: ew-resize;
    touch-action: none;
  }

  .gap-flag {
    position: absolute;
    z-index: 2;
    transform: translate(6px, -50%);
    padding: 0 0.3em;
    border: 1px solid var(--tilie-selection, #0a84ff);
    border-radius: 3px;
    background: var(--tilie-surface, #fff);
    white-space: nowrap;
    pointer-events: none;
  }

  .entry:focus-visible {
    outline: 2px solid var(--tilie-selection, #0a84ff);
    outline-offset: -2px;
  }

  input:focus-visible {
    outline: 2px solid var(--tilie-selection, #0a84ff);
    outline-offset: 1px;
  }

  .chip {
    padding: 0 0.4em;
    border: 1px solid var(--tilie-border, #c8c8c8);
    border-radius: 0.8em;
    color: var(--tilie-text-muted, #595959);
  }

  /* The warning's text colour, 4.9:1 on the pane's white, where the warning's edge is 2.4:1. */
  .chip[data-chip="findings"] {
    border-color: var(--tilie-warning, #8a6d00);
  }

  .reason,
  .hint {
    margin: 0;
    color: var(--tilie-text-muted, #595959);
  }

  .hint {
    display: flex;
    align-items: center;
  }

  .problem {
    color: var(--tilie-danger, #b00020);
  }

  /* Below the rows, so the head stays the one line the pane's geometry counts; wraps, never cut; stays in view while the rows scroll sideways. */
  .failure {
    position: sticky;
    left: 0;
    padding: 0.2em 0.5em;
    white-space: normal;
    overflow-wrap: anywhere;
    box-shadow: inset 0 1px 0 var(--tilie-tint, #ececec);
  }

  /* The edge every bordered control of the editor takes, 3.5:1 on white. */
  input {
    width: 6em;
    border: 1px solid var(--tilie-control-edge, #8a8a8a);
    font: inherit;
  }

  .gap {
    display: flex;
    align-items: center;
    gap: 0.3em;
  }

  .tilie-flow-sweep {
    position: absolute;
    box-sizing: border-box;
    border: 1px solid var(--tilie-selection, #0a84ff);
    background: color-mix(in srgb, var(--tilie-selection, #0a84ff) 15%, transparent);
    pointer-events: none;
  }

  .tilie-flow-twin {
    position: fixed;
    z-index: 2147483600;
    pointer-events: none;
  }

  .tilie-flow-twin.flying {
    transition:
      left var(--fly) ease-in,
      top var(--fly) ease-in;
  }

  .tilie-flow-twin svg {
    overflow: visible;
  }

  .tilie-flow-twin .label {
    padding: 0.1rem 0.4rem;
    border: 1px solid var(--tilie-selection, #0a84ff);
    border-radius: 3px;
    background: var(--tilie-surface, #fff);
    font-size: 0.8rem;
  }
</style>
