/**
 * The tree the drawing nests, as the keyboard walks it: the siblings of a
 * selected element in drawing order, the first element an element holds and
 * the container holding it. The levels are the shown blocks on the
 * arranger, a bundle's frames and ungrouped cards, a frame's member cards,
 * a card's bands, a band's elements and, in a timeline's children editor,
 * that timeline's children. A band's elements are read through the press
 * rules (`pressedIn`), so the keys and a press never disagree. Nothing here
 * reads the DOM.
 */

import type {
  Address,
  Block,
  BlockId,
  Editing,
  ElementAddress,
  PlaceKey,
  ResolvedElement,
  View,
} from "@timetoalign/tilie-core";
import {
  addressKey,
  addressParts,
  assertNever,
  bandAddress,
  bandTimelineOf,
  childrenTimelineOf,
  editedSelection,
  findTimeline,
  idAddress,
  inBlock,
  resolveElement,
  sameAddress,
  samePlaceKey,
  shownBlocksInOrder,
  timelineBoxAddress,
} from "@timetoalign/tilie-core";
import { orderedChildren } from "@timetoalign/tilie-core/drawing";
import { compareReal } from "@timetoalign/tilie-core/numbers";
import type { Bounds, Drawing, DrawnBox } from "@timetoalign/tilie-layout";
import {
  affordancesOf,
  boundsOf,
  isAncestorCard,
  isBand,
  lineAxes,
  raisedRoot,
  shownItemOrder,
  TextMeasure,
  workedBox,
} from "@timetoalign/tilie-layout";
import type { FontMetrics } from "@timetoalign/timetoshare";
import { descriptorsOf } from "./drawing.ts";
import type { CanvasSource } from "./hits.ts";
import type { PressedBlock } from "./selectionRules.ts";
import { insideIn, pressedIn } from "./selectionRules.ts";

/** The drawing of a shown block; `undefined` for a block the view does not show. */
export type DrawingOf = (block: BlockId) => Drawing | undefined;

/** Whether `box` is a placed card (never an ancestor card). */
function placedCard(box: DrawnBox): boolean {
  return box.kind === "card" && !isAncestorCard(box);
}

/** The items of block `block`: its frames and ungrouped cards in its arrangement's order. */
function itemsOf(view: View, block: BlockId, drawing: Drawing): readonly Address[] {
  const shown = view.blocks[block];
  if (shown === undefined) return [];
  const order = shownItemOrder(shown);
  const items = drawing.boxes.filter(
    (box) =>
      (box.kind === "frame" || placedCard(box)) &&
      box.holder === null &&
      box.key !== null &&
      box.key.member === undefined,
  );
  const rank = (box: DrawnBox) => order.indexOf(box.key?.item ?? "");
  return [...items]
    .sort((left, right) => rank(left) - rank(right))
    .map((box) => inBlock(block, box.address));
}

/** The member cards of the frame of group `group`, top to bottom. */
function membersOf(block: BlockId, drawing: Drawing, group: string): readonly Address[] {
  const cards = drawing.boxes.filter(
    (box) => placedCard(box) && box.holder !== null && samePlaceKey(box.holder, { item: group }),
  );
  return [...cards]
    .sort((left, right) => left.y - right.y)
    .map((box) => inBlock(block, box.address));
}

/** The bands of timeline `timeline`'s card, top to bottom, each address once. */
function bandsOf(block: BlockId, drawing: Drawing, timeline: string): readonly Address[] {
  const seen = new Set<string>();
  const bands: DrawnBox[] = [];
  for (const box of drawing.boxes) {
    if (!isBand(box) || box.band.timeline !== timeline || seen.has(box.band.facet)) continue;
    seen.add(box.band.facet);
    bands.push(box);
  }
  return bands.sort((left, right) => left.y - right.y).map((box) => inBlock(block, box.address));
}

/**
 * Whether `resolved` is an element a band holds, rather than a part of one
 * (selected for its style) or a container: a band's elements are elements.
 */
function isElement(resolved: ResolvedElement): boolean {
  switch (resolved.kind) {
    case "timeline":
    case "entry":
    case "measure_map":
    case "timestamp":
    case "elision":
    case "matchstamp":
    case "anchor":
    case "flow_map":
    case "virtual_timeline":
    case "chunk":
      return true;
    case "title":
    case "frame":
    case "card":
    case "band":
    case "virtual_card":
    case "virtual_band":
    case "chunk_band":
    case "part":
      return false;
    default:
      return assertNever(resolved);
  }
}

/** Whether the rectangle of `box` holds `bounds`, edges included. */
function holds(box: DrawnBox, bounds: Bounds): boolean {
  return (
    box.x <= bounds.left &&
    bounds.right <= box.x + box.width &&
    box.y <= bounds.top &&
    bounds.bottom <= box.y + box.height
  );
}

/** A piece of a drawing a press can hit: what it draws and its bounds in the drawing's units. */
interface Piece {
  readonly source: CanvasSource;
  readonly bounds: Bounds;
}

/**
 * The pieces the card placed under `holder` draws, in drawing order: each
 * element of the card's range once, its descriptor's source standing for
 * it, then the affordances on the card's lines (`affordancesOf`, the root
 * `editing` raises).
 */
function piecesOf(
  block: Block,
  drawing: Drawing,
  holder: PlaceKey | null,
  editing: Editing | null,
  measure: TextMeasure,
): readonly Piece[] {
  const card =
    holder === null
      ? undefined
      : drawing.boxes.find(
          (box) => box.kind === "card" && box.key !== null && samePlaceKey(box.key, holder),
        );
  if (holder === null || card === undefined) return [];
  const pieces: Piece[] = [];
  const seen = new Set<number>();
  for (const { source } of descriptorsOf(drawing)) {
    const { element } = source;
    if (element < card.range.start || element >= card.range.end || seen.has(element)) continue;
    seen.add(element);
    const drawn = drawing.elements[element];
    if (drawn !== undefined) pieces.push({ source, bounds: boundsOf(drawn, measure) });
  }
  const affordances = affordancesOf(block.manifest, drawing, raisedRoot(block, editing));
  const lines = affordances.length === 0 ? null : lineAxes(drawing);
  for (const affordance of affordances) {
    const axis = lines?.get(affordance.line);
    if (axis === undefined || !samePlaceKey(axis.card, holder)) continue;
    const xs = affordance.points.map(([x]) => x);
    const ys = affordance.points.map(([, y]) => y);
    const bounds = {
      left: Math.min(...xs),
      top: Math.min(...ys),
      right: Math.max(...xs),
      bottom: Math.max(...ys),
    };
    pieces.push({ source: { kind: "affordance", address: affordance.address }, bounds });
  }
  return pieces;
}

/** Where a press is read: the card placed under `holder`, the pieces it draws that `inside` keeps. */
interface PressedArea {
  readonly holder: PlaceKey | null;
  readonly inside: (bounds: Bounds) => boolean;
}

/**
 * The elements a press in `areas` of block `block`, drawn as `drawing`,
 * selects under the timeline editor of timeline `timeline` (`pressedIn`):
 * every piece the area's card draws and the area keeps is pressed at the
 * middle of its bounds, elements are kept and parts and containers left
 * out (`isElement`); each once, by where its drawing starts along the
 * card's timelines (the smallest left edge of its pieces: a card draws its
 * timelines along `x`), elements that start together in the order their
 * first pieces are drawn in.
 */
function pressedElements(
  block: Block,
  drawing: Drawing,
  timeline: string,
  areas: readonly PressedArea[],
  metrics: FontMetrics,
): readonly Address[] {
  const editing: Editing = { target: inBlock(block.id, idAddress(timeline)), kind: "timeline" };
  const node: PressedBlock = {
    id: block.id,
    data: { block, drawing, inside: insideIn(block, drawing, editing) },
  };
  const measure = new TextMeasure(metrics);
  const starts = new Map<string, { readonly address: Address; start: number }>();
  for (const { holder, inside } of areas) {
    for (const { source, bounds } of piecesOf(block, drawing, holder, editing, measure)) {
      if (!inside(bounds)) continue;
      const point = { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 };
      const pressed = pressedIn({ node, source, point, pane: false }, editing);
      const selected = pressed === null ? null : addressParts(pressed).element;
      if (pressed === null || selected === null) continue;
      const resolved = resolveElement(block.manifest, selected);
      if (resolved === undefined || !isElement(resolved)) continue;
      const key = addressKey(pressed);
      const known = starts.get(key);
      if (known === undefined) starts.set(key, { address: pressed, start: bounds.left });
      else known.start = Math.min(known.start, bounds.left);
    }
  }
  // `sort` is stable: elements that start together keep the order they were first met in.
  return [...starts.values()]
    .sort((left, right) => left.start - right.start)
    .map(({ address }) => address);
}

/**
 * The elements of the band `element` of block `block`, drawn as `drawing`:
 * what a press inside the band selects (`pressedElements`, under the
 * timeline editor of the band's timeline), reading the pieces its card
 * draws wholly inside one of the band's rectangles.
 */
function elementsOfBand(
  block: Block,
  drawing: Drawing,
  element: ElementAddress,
  metrics: FontMetrics,
): readonly Address[] {
  const { id } = element;
  if (id === undefined) return [];
  const areas = drawing.boxes.flatMap((band): PressedArea[] =>
    isBand(band) && sameAddress(band.address, element)
      ? [{ holder: band.holder, inside: (bounds) => holds(band, bounds) }]
      : [],
  );
  return pressedElements(block, drawing, id, areas, metrics);
}

/**
 * The children of timeline `timeline` of block `block`, drawn as `drawing`,
 * by where they start, ties in drawing order. A segment line (the
 * manifest's `is_segment_line`) draws its children as the segments of its
 * own line, which no press selects as timelines: they are the manifest's
 * children (`orderedChildren`, by offset, then ID), taken by the offsets
 * its first line drawn gives them (`LineAxis.segments`), ties in that
 * order, the line's own; where no line draws them, by the manifest's order
 * alone. Any other timeline draws them in its children band: they are that
 * band's elements (`elementsOfBand`) that are its children, leaving out the
 * maps drawn on their lines.
 */
function childrenOf(
  block: Block,
  drawing: Drawing,
  timeline: string,
  metrics: FontMetrics,
): readonly Address[] {
  const segmentLine = findTimeline(block.manifest, timeline);
  if (segmentLine?.is_segment_line === true) {
    const children = orderedChildren(segmentLine);
    const line = [...lineAxes(drawing).values()].find(
      (each) =>
        each.timeline === timeline && each.ancestor === undefined && each.segments.length > 0,
    );
    const address = (id: string) => inBlock(block.id, idAddress(id));
    if (line === undefined) return children.map((child) => address(child.id));
    const starts = new Map(line.segments.map((segment) => [segment.id, segment.offset]));
    // `sort` is stable: segments that start together keep the order the line lists them in.
    return children
      .flatMap((child) => {
        const start = starts.get(child.id);
        return start === undefined ? [] : [{ id: child.id, start }];
      })
      .sort((left, right) => compareReal(left.start, right.start))
      .map((child) => address(child.id));
  }
  const band = elementsOfBand(block, drawing, bandAddress(timeline, "children"), metrics);
  return band.filter((address) => {
    const { element } = addressParts(address);
    const resolved = element === null ? undefined : resolveElement(block.manifest, element);
    return resolved?.kind === "timeline" && resolved.at.parent?.timeline.id === timeline;
  });
}

/**
 * The timeline edited by the children editor `editing`, by its box address
 * (`timelineBoxAddress`, the editor's edited element), when `address` is one
 * of its children (`childrenOf`); `null` for any other address and editor.
 */
function childrenEditorHolding(
  view: View,
  block: Block,
  drawing: Drawing,
  address: Address,
  editing: Editing | null,
  metrics: FontMetrics,
): Address | null {
  const timeline = childrenTimelineOf(block.id, editing);
  if (timeline === null) return null;
  const children = childrenOf(block, drawing, timeline, metrics);
  return children.some((child) => sameAddress(child, address))
    ? timelineBoxAddress(view, block.id, timeline)
    : null;
}

/** The box `address` names in its block's drawing, the one of the frame worked in for a shared card. */
function boxNamed(address: Address, drawing: Drawing, editing: Editing | null) {
  const { block, element } = addressParts(address);
  return element === null ? undefined : workedBox(drawing, block, element, editing);
}

/**
 * The band of the timeline edited in block `block` (`bandTimelineOf`) whose
 * elements hold `address`, the first in drawing order; `null` where no
 * timeline editor is open in the block, which alone offers bands.
 */
function bandHolding(
  view: View,
  address: Address,
  drawingOf: DrawingOf,
  editing: Editing | null,
  metrics: FontMetrics,
): Address | null {
  const { block } = addressParts(address);
  const drawing = drawingOf(block);
  const timeline = bandTimelineOf(block, editing);
  if (drawing === undefined || timeline === null) return null;
  return (
    bandsOf(block, drawing, timeline).find((band) =>
      heldBy(view, band, drawingOf, editing, metrics).some((held) => sameAddress(held, address)),
    ) ?? null
  );
}

/**
 * The element holding `address` (a block's item its block, a member card its
 * group's frame, a band its timeline's box, `timelineBoxAddress`: the card,
 * or a child's timeline, which has none; a band's element its band in the
 * timeline editor offering it; a child timeline the edited timeline in that
 * timeline's children editor); `null` for a block, for an element the walk
 * does not reach and for an element of a block not drawn.
 */
export function containerOf(
  view: View,
  address: Address,
  drawingOf: DrawingOf,
  editing: Editing | null,
  metrics: FontMetrics,
): Address | null {
  const { block, element } = addressParts(address);
  const drawing = drawingOf(block);
  const shown = view.blocks[block];
  if (element === null || drawing === undefined || shown === undefined) return null;
  const edited = childrenEditorHolding(view, shown, drawing, address, editing, metrics);
  if (edited !== null) return edited;
  const box = boxNamed(address, drawing, editing);
  if (box === undefined) return bandHolding(view, address, drawingOf, editing, metrics);
  if (box.kind === "band") {
    return box.band === undefined ? null : timelineBoxAddress(view, block, box.band.timeline);
  }
  if (box.kind !== "frame" && box.kind !== "card") return null;
  if (box.holder === null) return { block };
  return box.kind === "card" ? inBlock(block, idAddress(box.holder.item)) : null;
}

/**
 * The elements `address` holds, in drawing order: a block's items, a
 * frame's member cards, a card's bands or a child timeline's (drawn in no
 * card), a band's elements, the edited timeline's children in its children
 * editor; empty for anything else.
 */
export function heldBy(
  view: View,
  address: Address,
  drawingOf: DrawingOf,
  editing: Editing | null,
  metrics: FontMetrics,
): readonly Address[] {
  const { block, element } = addressParts(address);
  const drawing = drawingOf(block);
  const shown = view.blocks[block];
  if (drawing === undefined || shown === undefined) return [];
  if (element === null) return itemsOf(view, block, drawing);
  const parent = childrenTimelineOf(block, editing);
  if (parent !== null && sameAddress(address, timelineBoxAddress(view, block, parent))) {
    return childrenOf(shown, drawing, parent, metrics);
  }
  const box = boxNamed(address, drawing, editing);
  if (box?.kind === "frame" && element.id !== undefined) {
    return membersOf(block, drawing, element.id);
  }
  if (box?.kind === "card" && element.id !== undefined) return bandsOf(block, drawing, element.id);
  if (box !== undefined && isBand(box)) return elementsOfBand(shown, drawing, element, metrics);
  // No box is named, and the address is its timeline's box address (`timelineBoxAddress`): a
  // child, drawn in no card, whose address is the timeline itself; or a card shared by two frames
  // while no group editor tells the frames apart (`workedBox`), whose card address stands for its
  // timeline. Either holds its timeline's bands, which every drawing of it draws alike.
  if (
    box === undefined &&
    element.id !== undefined &&
    sameAddress(address, timelineBoxAddress(view, block, element.id))
  ) {
    return bandsOf(block, drawing, element.id);
  }
  return [];
}

/**
 * The siblings of `address` in drawing order, itself among them: the shown
 * blocks by their `index` on the arranger, the items of its block, the
 * member cards of its frame, the bands of its card, the elements of its
 * band or, in a timeline's children editor, that timeline's children
 * (`heldBy` of its container). `null` where it has none: the edited
 * element of the innermost open editor `editing`, a block while an editor
 * is open, an element the walk does not reach.
 */
export function siblingsOf(
  view: View,
  address: Address,
  drawingOf: DrawingOf,
  editing: Editing | null,
  metrics: FontMetrics,
): readonly Address[] | null {
  if (editing !== null) {
    const [edited] = editedSelection(view, editing).values();
    if (edited !== undefined && sameAddress(edited, address)) return null;
  }
  const { block, element } = addressParts(address);
  if (element === null) {
    if (editing !== null || view.blocks[block]?.hidden === true) return null;
    return shownBlocksInOrder(view).map((shown) => ({ block: shown.id }));
  }
  const container = containerOf(view, address, drawingOf, editing, metrics);
  if (container === null) return null;
  const siblings = heldBy(view, container, drawingOf, editing, metrics);
  return siblings.some((sibling) => sameAddress(sibling, address)) ? siblings : null;
}
