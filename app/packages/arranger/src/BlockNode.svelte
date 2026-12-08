<script lang="ts">
import { addressKey, placedElement, placeKeyText, samePlaceKey } from "@timetoalign/tilie-core";
import type { Drawing, DrawnBox } from "@timetoalign/tilie-layout";
import { TextMeasure } from "@timetoalign/tilie-layout";
import type { Descriptor } from "@timetoalign/tilie-writers";
import { ADDRESS_ATTRIBUTES, attributeText } from "@timetoalign/tilie-writers";
import type { NodeProps } from "@xyflow/svelte";
import { useStore } from "@xyflow/svelte";
import { tick, untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";
import { prepareAffected } from "./affected.ts";
import { CardMotions } from "./animation/cardMotions.svelte.ts";
import { placedAttributes } from "./animation/elide.ts";
import type { CardUnfold } from "./animation/raise.ts";
import { raiseUnfold } from "./animation/raise.ts";
import { AT_REST, composed, frameAt, framePlaced, rectAt } from "./animation/unfold.ts";
import { Unfolding } from "./animation/unfolding.svelte.ts";
import type { BandBox, CanvasSource, Hover } from "./boxes.ts";
import {
  bandUnder,
  boxKey,
  hitOf,
  holdingOf,
  hoverOf,
  isAffordance,
  isBand,
  isDisplayed,
  isHeld,
  isHoveredBand,
  isItem,
  keyedBox,
  NO_HOVER,
  pressSelection,
  raisedRoot,
  showsContainedSelection,
} from "./boxes.ts";
import { LEVELS } from "./containers.ts";
import { affordancesOf, HIT_TOLERANCE } from "./coordinates.ts";
import { CullWindow, cullIndexOf, visibleRegion } from "./culling.ts";
import { raisedLayers } from "./drawing.ts";
import { addressParts, bandTimelineOf } from "./editing.ts";
import type { Entry } from "./entries.svelte.ts";
import {
  domValue,
  EntryFlags,
  elementAttributes,
  entriesOf,
  flagsOf,
  isBoxShape,
  SELECTED,
  Slides,
  splitBelow,
} from "./entries.svelte.ts";
import { flowOverlays, OVERLAY_LABEL_SIZE } from "./flowOverlay.ts";
import { SwitchMotion } from "./flowSwitchMotion.svelte.ts";
import type { GestureOptions } from "./gesture.ts";
import { drawingPoint, drawn, pointerGesture, SOURCE_ATTRIBUTE, sourceAt } from "./gesture.ts";
import { bandGesture } from "./gestures/band.ts";
import { cardDrawing, heldGesture } from "./gestures/held.ts";
import type { Ghost, NodeHost } from "./gestures/host.ts";
import { movedItemGesture } from "./gestures/item.ts";
import { prepareRegions } from "./gestures/region.ts";
import { whenIdle } from "./idle.ts";
import { focusOnCanvas, hidesNameFlag, keyboardFocusOnCanvas } from "./keys.ts";
import { OUT_OF_DATE_MARK } from "./matches.ts";
import { settle, slide } from "./motion.ts";
import NameFlag from "./NameFlag.svelte";
import {
  type FlagDismissal,
  flagDismissed,
  focusedNameOf,
  hoveredNameAt,
  type NameDrawing,
  nameDrawingOf,
  nameFlagOf,
  nameIndexOf,
  sameNameDrawing,
} from "./nameFlag.ts";
import type { BlockNode as BlockNodeType } from "./node.ts";
import { getNodeActions } from "./nodeActions.ts";
import Ribbons from "./Ribbons.svelte";
import type { ChunkRef, LitChunk } from "./ribbons.ts";
import { allLights, chunkOf, chunksAt, chunkZones, litSpans } from "./ribbons.ts";
import { type Owner, ownerOf } from "./selectionRules.ts";

/**
 * Svelte Flow passes every node prop; the node reads its data and where it
 * lies on the canvas, which culls what it draws (none given: nothing is culled).
 */
let {
  data,
  positionAbsoluteX,
  positionAbsoluteY,
}: Pick<NodeProps<BlockNodeType>, "data"> &
  Partial<Pick<NodeProps<BlockNodeType>, "positionAbsoluteX" | "positionAbsoluteY">> = $props();

/** The canvas engine's state: the view of the pane and its size, which cull what the node draws. */
const flow = useStore<BlockNodeType>();

/** This node's own prefix for the IDs its drawing defines (the clips of raised cards). */
const uid = $props.id();

const actions = getNodeActions();

/*
 * Each member of `data` on its own: the canvas gives a node a new `data`
 * object at every change of its block, its selection or its preview, and
 * what reads only the members a change keeps is not computed again.
 */
const block = $derived(data.block);
const blockId = $derived(data.block.id);
const manifest = $derived(data.block.manifest);
const drawing = $derived(data.drawing);
const descriptors = $derived(data.descriptors);
const selectedElements = $derived(data.selectedElements);
const affectedElements = $derived(data.affectedElements);
const editing = $derived(data.editing);
const inside = $derived(data.inside);

const width = $derived(drawing.width * block.scale);
const height = $derived(drawing.height * block.scale);

/** The canvas's text measure, for the out-of-date marks and the bounds of a raised card. */
const measure = new TextMeasure(actions.metrics);

/**
 * The raise of a root's ancestor cards over the frames while one of its
 * timelines lying in no group is edited (`raisedRoot`), unfolding out of
 * the member cards and folding back into them (decision record 0034).
 */
const unfolding = new Unfolding(
  () => raisedRoot(block, editing),
  () => actions.reducedMotion(),
);

/**
 * The block's elisions moving (decision record 0034): each new drawing moves
 * the cards and frames whose gaps changed sideways from the drawing before,
 * and unfolds an ancestor card shown out of its member card; never while the
 * block is drawn at a preview, which must lie where the pointer or the
 * control puts it, nor under reduced motion.
 */
const cardMotions = new CardMotions(
  () => ({ manifest, drawing, descriptors }),
  measure,
  () => actions.reducedMotion(),
  () => actions.previewing(blockId),
);

/**
 * The flow switch's motion (`SwitchMotion`): where a card became switched,
 * its chunks move from where they are written to where they are played;
 * never for a preview nor under reduced motion.
 */
const switchMotion = new SwitchMotion(
  () => ({ manifest, drawing }),
  () => actions.reducedMotion(),
  () => actions.previewing(blockId),
);

/** The `transform` an entry takes while its chunk moves (`SwitchMotion`), before its own; nothing at rest. */
function switchAttributes(entry: Entry): Record<string, string> {
  const moved = switchMotion.transformOf(
    entry.descriptor.source.element,
    entry.descriptor.tag === "text",
  );
  if (moved === null) return {};
  const own = entry.attributes.transform;
  return { transform: own === undefined ? moved : `${moved} ${own}` };
}

/** An entry's own opacity, which a motion's is multiplied with. */
const ownOpacity = (entry: Entry): number => Number(entry.attributes.opacity ?? 1);

/**
 * The drawing's entries (`entriesOf`, keyed once per drawing) in the
 * layers the block shows them in (`raisedLayers`): every entry no raised
 * card draws, then each raised card of the root `unfolding` shows, with how
 * it unfolds (`raiseUnfold`).
 */
const drawnEntries = $derived(entriesOf(manifest, drawing, descriptors));
const layers = $derived(raisedLayers(drawnEntries, drawing, unfolding.root));
const raisedCards = $derived(
  layers.raised.map((card) => ({
    ...card,
    key: boxKey(card.box) ?? addressKey(card.box.address),
    unfold: raiseUnfold(manifest, drawing, card.box, measure),
  })),
);

/**
 * The entries below the raised cards, split where the cards an elision
 * change hides fold back: the block's own rectangle first, then the rest
 * (`splitBelow`, once per array of entries).
 */
const below = $derived(splitBelow(layers.below));
const backdrop = $derived(below.backdrop);
const drawnBelow = $derived(below.rest);

/**
 * The part of the drawing rendered (`culling.ts`): what the pane shows
 * widened by a margin, kept while the view moves within it (`CullWindow`);
 * `null`, rendering everything, until the pane has a size.
 */
const cullWindow = new CullWindow();
const region = $derived.by(() => {
  const visible = visibleRegion(
    flow.viewport,
    flow,
    { x: positionAbsoluteX, y: positionAbsoluteY },
    block.scale,
  );
  return visible === null ? null : cullWindow.regionFor(visible);
});

/**
 * The entries below the raised cards that are rendered: those meeting the
 * rendered region (`CullIndex`), every frame's and card's rectangle among
 * them; the halos follow them. The marks read every entry, and the exports
 * the drawing's descriptors, never this.
 */
const shownBelow = $derived(
  region === null ? drawnBelow : cullIndexOf(drawnBelow, drawing, measure).within(region),
);

/** Every entry in the order the block shows it: below the raised cards, then theirs. */
const entries = $derived(
  layers.raised.length === 0
    ? layers.below
    : [...layers.below, ...layers.raised.flatMap((card) => card.entries)],
);

/**
 * What an entry of a raised card adds to its attributes at the progress
 * `t` of its unfolding (`frameAt`), composed with its elisions' motion
 * (`CardMotions`): its map as a `transform` and its opacity times its own;
 * nothing at rest.
 */
function unfoldAttributes(entry: Entry, unfold: CardUnfold, t: number): Record<string, string> {
  const element = entry.descriptor.source.element;
  const raise = t < 1 ? framePlaced(frameAt(unfold.motionOf(element), t)) : AT_REST;
  const placed = composed(raise, cardMotions.placedOf(element) ?? AT_REST);
  return placed === AT_REST ? {} : placedAttributes(placed, ownOpacity(entry));
}

/**
 * The entries a mark copies: each frame's and card's own rectangle by its
 * box's place key (`boxKey`), each segment boundary's line by its address's
 * key (`addressKey`).
 */
const shapes = $derived.by(() => {
  const found = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key =
      entry.box !== undefined
        ? boxKey(entry.box)
        : entry.role === "boundary"
          ? entry.addressKey
          : null;
    if (key === null) continue;
    found.set(key, [...(found.get(key) ?? []), entry]);
  }
  return found;
});

/** What the pointer highlights, held by address so that a redraw keeps the marks. */
let hover: Hover = $state.raw(NO_HOVER);

function show(next: Hover): void {
  if (
    next.box !== hover.box ||
    next.boundary !== hover.boundary ||
    next.band !== hover.band ||
    next.bandHolder !== hover.bandHolder
  ) {
    hover = next;
  }
}

/**
 * What the pointer is over: the descriptor under it and its drawing point.
 * Nothing is read while a button is held: a gesture, a pan or a marquee.
 */
function onpointermove(event: PointerEvent & { currentTarget: SVGSVGElement }) {
  if (event.buttons !== 0) return;
  const point = drawingPoint(event.currentTarget, { x: event.clientX, y: event.clientY });
  if (point === null) return;
  const source = sourceAt(event.target);
  const hit = hitOf(blockId, drawing, source, point, editing);
  // A band is highlighted in every view, where the press lies inside the edited element.
  const pressedInside = pressSelection(hit, editing, inside) !== null;
  show(hoverOf(hit, pressedInside ? bandUnder(drawing, hit, point, editing) : null));
  const under =
    source !== null && !isAffordance(source) && source.type === "name"
      ? nameDrawingOf(drawing, source.element)
      : null;
  const nextNamed = hoveredNameAt(named, shownFlag === hoverFlag ? hoverFlag : null, point, under);
  if (!sameNameDrawing(named, nextNamed)) {
    named = nextNamed;
    dismissal = null;
  }
  const chunk = source === null || isAffordance(source) ? null : chunkOf(manifest, source.address);
  hoverChunks(
    chunk !== null
      ? [chunk]
      : chunksAt(zones, point, HIT_TOLERANCE / (actions.zoom() * block.scale)),
  );
}

function onpointerleave() {
  show(NO_HOVER);
  if (named !== null) dismissal = null;
  named = null;
  hoverChunks([]);
}

/**
 * The drawing of the name under the pointer (`nameDrawingOf`): its address and the box holding
 * it, never its element's index, so a redraw that draws an element before it keeps it, found
 * again in the new drawing; `null` off every name.
 */
let named: NameDrawing | null = $state.raw(null);

/** The flag of the name drawing `name` where the drawing of the moment cuts it (`nameFlagOf`). */
function flagAt(name: NameDrawing | null) {
  if (name === null) return null;
  const element = nameIndexOf(drawing, name);
  if (element === null) return null;
  const entry = entries.find(
    (item) => item.descriptor.source.type === "name" && item.descriptor.source.element === element,
  );
  return entry === undefined ? null : nameFlagOf(drawing, element, shapeOf(entry), measure);
}

/**
 * The flag of the name under the pointer where the drawing cuts it: its
 * whole text, found through its element in the drawing of the moment, over
 * what lies behind; `null` off a cut name and where that name is no longer
 * drawn.
 */
const hoverFlag = $derived(flagAt(named));

/**
 * Whether the keyboard holds the focus on the drawing of the canvas holding this node: focus
 * the browser reads as keyboard focus (`keyboardFocusOnCanvas`), or a key pressed there since,
 * until a pointer press in the canvas. A click focusing the canvas shows no flag.
 */
let canvasFocused = $state(false);

/**
 * The one element selected on the whole canvas where it lies in this block;
 * `null` where none is or more than one (another block's included).
 */
const soleSelected = $derived.by(() => {
  if (selectedElements.size !== 1) return null;
  for (const node of flow.nodes) {
    if (node.selected) return null;
    if (node.id !== blockId && node.data.selectedElements.size > 0) return null;
  }
  return [...selectedElements.values()][0] ?? null;
});

/**
 * The flag of the cut name the keyboard focus is on (`focusedNameOf`): the
 * one selected element's name, or its name part selected, while the focus
 * is on the canvas's drawing.
 */
const focusFlag = $derived(flagAt(focusedNameOf(drawing, soleSelected, canvasFocused)));

/** The flag Escape hid last, until the name under the pointer or the selection changes (`flagDismissed`). */
let dismissal: FlagDismissal | null = $state.raw(null);

/** The flag shown: the hovered name's, else the focused name's, none while Escape hides it. */
const shownFlag = $derived(
  flagDismissed(dismissal, named, selectedElements) ? null : (hoverFlag ?? focusFlag),
);

/**
 * Follow the keyboard focus on the canvas holding the node's `<svg>` and the
 * Escape that hides a shown flag (`hidesNameFlag`), read beside the canvas's
 * own handling of the key, which it never takes; a pointer press in the
 * canvas ends the keyboard focus until the next key.
 */
const followFocus: Attachment<SVGSVGElement> = (element) => {
  const root = element.closest(".tilie-canvas");
  if (root === null) return;
  canvasFocused = keyboardFocusOnCanvas(root, document.activeElement);
  // A plain listener: the canvas's own handling stops the key's propagation, after which a
  // listener added with Svelte's `on` would not run.
  const onkeydown = (event: KeyboardEvent) => {
    if (focusOnCanvas(root, event.target)) canvasFocused = true;
    if (shownFlag !== null && hidesNameFlag(root, event)) {
      dismissal = { hover: named, selection: selectedElements };
    }
  };
  // Captured, as the canvas's own pointer handling may stop the press.
  const onpointerdown = () => {
    canvasFocused = false;
  };
  window.addEventListener("keydown", onkeydown, { capture: true });
  root.addEventListener("pointerdown", onpointerdown, { capture: true });
  const stops = [
    on(root, "focusin", (event) => {
      canvasFocused = keyboardFocusOnCanvas(root, event.target);
    }),
    on(root, "focusout", (event) => {
      if (!(event instanceof FocusEvent && focusOnCanvas(root, event.relatedTarget))) {
        canvasFocused = false;
      }
    }),
  ];
  return () => {
    window.removeEventListener("keydown", onkeydown, { capture: true });
    root.removeEventListener("pointerdown", onpointerdown, { capture: true });
    for (const stop of stops) stop();
  };
};

/**
 * While the browser is idle after the block's manifest is drawn, what a
 * selection reads of it whatever is selected is read once (what removing it
 * takes away, its regions by ID), so the first click selecting something
 * costs no more than a later one. Every read is kept per manifest, so this
 * changes nothing a selection shows.
 */
$effect(() => {
  const shown = manifest;
  return whenIdle(() => {
    prepareAffected(shown);
    prepareRegions(shown);
  });
});

/** Where the pointer shows a chunk (`chunkZones`), read once per drawing. */
const zones = $derived(chunkZones(manifest, drawing));

/**
 * The chunks of virtual cards under the pointer: the chunk of the element
 * hit (its label, leader or boundary), else every chunk whose zone holds
 * the pointer, its line widened by the canvas's hit tolerance (`chunksAt`):
 * a chunk's stretch of its virtual line, its label and the space between,
 * or a written stretch of its source, every chunk playing it.
 */
let hoveredChunks: readonly ChunkRef[] = $state.raw([]);

function hoverChunks(next: readonly ChunkRef[]): void {
  if (
    next.length !== hoveredChunks.length ||
    next.some(
      (chunk, at) =>
        chunk.timeline !== hoveredChunks[at]?.timeline || chunk.index !== hoveredChunks[at]?.index,
    )
  ) {
    hoveredChunks = next;
  }
}

/**
 * Whether an entry lets the pointer through: every part of a named
 * timestamp or MatchStamp while "Show coordinates" is on, so the lines
 * beneath are read wherever they lie; a MatchStamp's or a match
 * timestamp's while "Show matches" is on.
 */
function passes(owner: Owner | null): boolean {
  return (owner !== null && actions.coordinates()) || (owner?.match === true && actions.matches());
}

/** How this block's named MatchStamps are painted over their style (`namedPaint`), by address key. */
const paint = $derived(actions.matchPaint(blockId));

/**
 * An entry's attributes, a part of a named MatchStamp painted by belief or as
 * out of date. Only a MatchStamp's or a match timestamp's part (`Owner.match`)
 * is ever painted, so only those read `paint`: every other entry's render
 * stays independent of it, which every change of the view recomputes.
 */
function attributesOf(entry: Entry): Readonly<Record<string, string>> {
  if (entry.owner?.match !== true || paint.size === 0) return entry.attributes;
  const painted = paint.get(entry.addressKey);
  return painted === undefined
    ? entry.attributes
    : { ...entry.attributes, [painted.attribute]: painted.colour };
}

/**
 * The out-of-date marks (`OUT_OF_DATE_MARK`) of the name labels of named
 * MatchStamps out of date, each its own text beside its label, as wide as
 * the layout measures it and ending where the label starts, so that the label
 * keeps the width the layout measured and cut it to; in the label's size and
 * painted colour, one per marked label.
 */
const outOfDate = $derived.by(() => {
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
});

/** How much wider than its stroke a selected stroke's halo is, and how opaque. */
const HALO_WIDENING = 3;
const HALO_OPACITY = "0.35";

/**
 * The halo of a selected stroke: a copy of its shape, no address, a wider
 * translucent stroke and no fill, drawn under the stroke where the stroke's
 * layer allows it, so the selection follows the stroke and never shows a box
 * (no `filter`, which is rastered again at every zoom step). Its stroke's
 * colour is the selection's, the canvas's token `--tilie-selection` its
 * class `tilie-halo` takes (`canvas.css`), so it keeps no stroke of its own.
 */
function haloOf(entry: Entry): Record<string, string> {
  const own = Number(entry.attributes["stroke-width"] ?? 1);
  const attributes = Object.fromEntries(
    Object.entries(shapeOf(entry)).filter(
      ([name]) => !name.startsWith("marker") && name !== "stroke",
    ),
  );
  return {
    ...attributes,
    fill: "none",
    "stroke-opacity": HALO_OPACITY,
    "stroke-width": attributeText(own + HALO_WIDENING),
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
}

/**
 * The affordances of the named timestamps that draw nothing (`affordancesOf`),
 * read with the root this node's editor raises (`raisedRoot`), so one in a
 * stretch of an ancestor card that frames cover appears on the card while it
 * is raised; each with its key in the node and the key of the timestamp it
 * shows.
 */
const raised = $derived(raisedRoot(block, editing));
const affordances = $derived(
  affordancesOf(manifest, drawing, raised).map((affordance) => {
    const timestamp = addressKey(affordance.address);
    const owner = ownerOf(manifest, affordance.address);
    return { affordance, timestamp, owner, key: `${timestamp}#${affordance.line}` };
  }),
);

/**
 * What the node's elements draw, by the index each writes
 * (`SOURCE_ATTRIBUTE`): the descriptors' sources, then the affordances'.
 */
const sources: readonly CanvasSource[] = $derived([
  ...drawnEntries.map((entry) => entry.descriptor.source),
  ...affordances.map(({ affordance }) => affordance),
]);

/** The block itself, and its cards and frames, holding part of the selection. */
const holding = $derived(holdingOf(drawing, selectedElements));

function holdsSelection(entry: Entry): boolean {
  return showsContainedSelection(entry.role, entry.box, holding.boxes);
}

/**
 * What an editor edits in this block: `null` for the whole block (the
 * bundle editor), `undefined` when no editor is open on this block.
 */
const edited = $derived.by(() => {
  if (editing === null) return undefined;
  const { block: edits, element } = addressParts(editing.target);
  return edits === blockId ? element : undefined;
});

/**
 * Whether the element keyed `key` (`addressKey`) lies outside the edited
 * group or timeline, and so is faded and lets the pointer through. Another
 * block is outside as a whole, through its node; the bundle editor edits
 * everything its block draws.
 */
function isOutside(key: string): boolean {
  if (edited == null) return false;
  return !inside.has(key);
}

/** The copy of a held card that follows the pointer while it is reordered, then settles. */
let ghost = $state.raw<Ghost | null>(null);

/** The descriptors of the reordered card where the preview draws it, hidden under its copy. */
const hidden: ReadonlySet<Descriptor> = $derived(
  new Set(ghost === null ? [] : cardDrawing(drawing, descriptors, ghost.card)),
);

/**
 * The flags of every drawn element (`flagsOf`): selected, affected, outside
 * the edited element, hidden under a reordered card's copy; by entry index.
 */
const flagged = $derived(
  flagsOf(drawnEntries, {
    selected: selectedElements,
    affected: affectedElements,
    inside: edited == null ? null : inside,
    hidden,
  }),
);

/**
 * The flags per element key (`EntryFlags`): held before the drawing is
 * rendered and written onto the elements whose flags change, each element
 * registered by its attachment (`EntryFlags.writer`), so a change of the
 * selection renders no element's attributes again. Held from a pre-effect,
 * not read per element through `{@const}`: that would read the whole
 * `flagged` array in every element's render, and so render every element
 * again at each change.
 */
const flags = new EntryFlags();
$effect.pre(() => {
  const held = drawnEntries;
  const next = flagged;
  untrack(() => flags.hold(held, next));
});

/**
 * Whether an entry shows the selection: its own address selected, or the
 * named timestamp or MatchStamp it draws a part of.
 */
function isSelected(entry: Entry): boolean {
  return ((flagged[entry.index] ?? 0) & SELECTED) !== 0;
}

/** Whether an element shows the selection on itself: any but a box, whose selection is a mark. */
function glows(entry: Entry): boolean {
  return !isBoxShape(entry.role) && isSelected(entry);
}

/** Whether a selected element is a stroke with a halo (`Entry.stroked`). */
function haloed(entry: Entry): boolean {
  return entry.stroked && glows(entry);
}

/** The rendered selected strokes below the raised cards, whose halos the layer after them draws. */
const belowHalos = $derived(shownBelow.filter(haloed));

/** How much wider than its tick the zone a boundary is hit in is. */
const HIT_WIDENING = 4;

/** The rendered boundaries below the raised cards, each hit in its zone (`hitZoneOf`). */
const boundaryHits = $derived(
  shownBelow.filter(
    (entry) => entry.role === "boundary" && !hidden.has(entry.descriptor) && !passes(entry.owner),
  ),
);

/**
 * The zone a boundary's tick is hit in: a copy of the tick, unpainted, its
 * stroke `HIT_WIDENING` wider, so that a tick a few units long and one wide
 * is still found by the pointer; it starts at the line's edge as the tick
 * does, so the line itself stays the line's.
 */
function hitZoneOf(entry: Entry): Record<string, string> {
  const own = Number(entry.attributes["stroke-width"] ?? 1);
  const attributes = Object.fromEntries(
    Object.entries(shapeOf(entry)).filter(([name]) => name !== "stroke"),
  );
  return {
    ...attributes,
    stroke: "transparent",
    "stroke-width": attributeText(own + HIT_WIDENING),
    "pointer-events": "stroke",
    [SOURCE_ATTRIBUTE]: String(entry.index),
  };
}

/**
 * The boxes whose holding mark is drawn: the block's background when the
 * block holds part of the selection, and the cards and frames holding part
 * of it that are not selected themselves, a selected box showing the
 * selection's mark instead.
 */
const holdingMarks = $derived(
  entries.filter((entry) =>
    entry.role === "block" ? holding.block : holdsSelection(entry) && !isSelected(entry),
  ),
);

/**
 * A mark over the drawing: a copy of a box's outline or a boundary's line,
 * with its kind. Every mark, a holding mark's and a band's too, is one
 * `.tilie-mark` element: `data-mark` its kind, `data-marks` the key
 * (`addressKey`) of the element address it marks (`{}` for the block),
 * `data-box` the container it outlines (`block`, `frame`, `card`, `band`;
 * none for a boundary).
 */
interface Mark {
  readonly entry: Entry;
  readonly mark: "selection" | "hover";
}

/** The selected frames and cards, each marked on its own rectangle. */
const selectionMarks: readonly Mark[] = $derived(
  entries.flatMap((entry) =>
    isBoxShape(entry.role) && isSelected(entry) ? [{ entry, mark: "selection" as const }] : [],
  ),
);

/**
 * The box and the boundary under the pointer inside the edited element; a
 * selected box keeps its selection's mark instead. A change of hover changes
 * these marks alone, never an element of the drawing.
 */
const hoverMarks: readonly Mark[] = $derived(
  [hover.box, hover.boundary].flatMap((key) =>
    key === null
      ? []
      : (shapes.get(key) ?? []).flatMap((entry) =>
          inside.has(entry.addressKey) && (entry.role === "boundary" || !isSelected(entry))
            ? [{ entry, mark: "hover" as const }]
            : [],
        ),
  ),
);

const OUTLINE = ["x", "y", "width", "height", "rx"];

/** Whether `name` is one of the attributes a descriptor writes its address with. */
function isAddressAttribute(name: string): boolean {
  return ADDRESS_ATTRIBUTES.some((attribute) => attribute === name);
}

/**
 * A mark's shape: its box's rectangle and corner radius, or its line with
 * every attribute but the address's, so a mark is never read as the element.
 */
function shapeOf(entry: Entry): Record<string, string> {
  return Object.fromEntries(
    Object.entries(entry.attributes).filter(([name]) =>
      entry.descriptor.tag === "rect" ? OUTLINE.includes(name) : !isAddressAttribute(name),
    ),
  );
}

/**
 * The read-only flow control bands shown beside a child in its timeline
 * editor (`flowOverlays`): an overlay like the marks, drawn without
 * addresses, letting the pointer through, never part of the drawing.
 */
const overlays = $derived(flowOverlays(block, drawing, descriptors, editing, actions.metrics));

/**
 * The chunks of virtual cards whose ribbons are drawn (`ribbons.ts`): the
 * selected ones, then those under the pointer, each once.
 */
const shownChunks: readonly ChunkRef[] = $derived.by(() => {
  const chunks: ChunkRef[] = [];
  const found = [...selectedElements.values()].map((address) => chunkOf(manifest, address));
  for (const chunk of [...found, ...hoveredChunks]) {
    if (chunk === null) continue;
    if (chunks.some((one) => one.timeline === chunk.timeline && one.index === chunk.index))
      continue;
    chunks.push(chunk);
  }
  return chunks;
});

/** The ribbons of the shown chunks and the chunks they light (`allLights`), an overlay like the marks. */
const lights = $derived(allLights(manifest, drawing, shownChunks));
const litChunks: readonly LitChunk[] = $derived(litSpans(drawing, lights.lit));

/** The timeline whose bands this block offers (`bandTimelineOf`), else `null`. */
const bandTimeline = $derived(bandTimelineOf(blockId, editing));

/** A band marked over the drawing, with the selection's mark or the hover's. */
interface BandMark {
  readonly band: BandBox;
  readonly mark: "selection" | "hover";
}

/**
 * The bands marked over the drawing, as drawn: every selected band among
 * those this block offers, and in every view the band under the pointer
 * (`isHoveredBand`), a selected band showing the selection's mark under the
 * pointer too. A band draws nothing of its own; only its mark shows it.
 */
const bandMarks: readonly BandMark[] = $derived(
  drawing.boxes.flatMap((box): BandMark[] => {
    if (!isBand(box)) return [];
    const offered = bandTimeline !== null && box.band.timeline === bandTimeline;
    if (offered && selectedElements.has(addressKey(box.address))) {
      return [{ band: box, mark: "selection" }];
    }
    return isHoveredBand(box, hover) ? [{ band: box, mark: "hover" }] : [];
  }),
);

/** Whether anything is marked over the drawing: a ribbon, a lit chunk, a box's, a boundary's or a band's mark. */
const marked = $derived(
  lights.ribbons.length > 0 ||
    litChunks.length > 0 ||
    holdingMarks.length > 0 ||
    selectionMarks.length > 0 ||
    hoverMarks.length > 0 ||
    bandMarks.length > 0,
);

/**
 * A band mark's corner radius: that of the card holding the band, as the
 * cascade styles it; square where the card is not drawn.
 */
function radiusOf(shown: Drawing, band: BandBox): number {
  const card = band.holder === null ? undefined : keyedBox(shown, band.holder);
  if (card === undefined || !isDisplayed(card)) return 0;
  const element = shown.elements[card.range.start];
  return element?.type === "card" ? element.style.rx : 0;
}

/**
 * Whether the elements slide to their new places when the block is drawn
 * again: only while a reorder (of cards or of bands) previews an order, and
 * through the redraw of its drop or its abort, never under reduced motion.
 * Any other redraw (a resize's preview, an item drag, an edit, an undo)
 * moves them at once, so a preview is always exactly where the pointer put
 * it. Read when a redraw is about to be rendered, so it is no state.
 */
let sliding = false;

/** The node's `<svg>`, whose elements a sliding redraw measures; read when a redraw is rendered, no state. */
let svg: SVGSVGElement | undefined;

/** Keep the node's `<svg>` (`svg`) while it is mounted. */
const keepSvg: Attachment<SVGSVGElement> = (element) => {
  svg = element;
  return () => {
    svg = undefined;
  };
};

/**
 * The slide of a reorder (`Slides`): the elements below the raised cards
 * are measured before a redraw only while the elements slide, and after it
 * each that moved slides to its new place; a hidden element (the dragged
 * card, which its copy stands for) never slides, so it always lies where
 * it drops and its copy settles there. Any other redraw measures nothing.
 */
const slides = new Slides();

$effect.pre(() => {
  void drawnBelow;
  untrack(() => {
    if (!sliding || actions.reducedMotion() || svg === undefined) return;
    slides.measure(
      Array.from(svg.children).filter((element) => element.hasAttribute(SOURCE_ATTRIBUTE)),
    );
  });
});

$effect(() => {
  void drawnBelow;
  untrack(() =>
    slides.play((element, rects) => {
      const entry = drawnEntries[Number(element.getAttribute(SOURCE_ATTRIBUTE))];
      if (entry === undefined || entry.role === "block" || hidden.has(entry.descriptor)) {
        return null;
      }
      return sliding && !actions.reducedMotion() ? slide(element, rects) : null;
    }),
  );
});

$effect(() => () => slides.stop());

/** The node's side of its gestures. */
const host: NodeHost = {
  actions,
  data: () => data,
  slide(on) {
    if (on) {
      sliding = true;
      return;
    }
    // The redraw of the drop or the abort still slides, the one after it does not,
    // unless a reorder has started again: a copy that follows the pointer, not one settling.
    void tick().then(() => {
      sliding = ghost !== null && ghost.to === null;
    });
  },
  ghost(next) {
    ghost = next;
  },
};

const options: GestureOptions = {
  dispatch: (command) => actions.dispatch(command),
  slot: actions.gestures,
};

/**
 * The gestures made, by what they move, so that a redraw of the block, a
 * preview's included, finds the same attachment and leaves the gesture in
 * progress.
 */
const made = new Map<string, Attachment<Element>>();

function once(key: string, make: () => Attachment<Element>): Attachment<Element> {
  let found = made.get(key);
  if (found === undefined) {
    found = make();
    made.set(key, found);
  }
  return found;
}

/**
 * The gesture of `box` in this block's editor, on the box's own rectangle:
 * at a level that moves items (`LEVELS`, the bundle editor) every item (a
 * frame, an ungrouped root's card) moves, freely or to another place of its
 * block's arrangement (`movedItemGesture`); at a level that reorders (a
 * group's editor) the cards the edited frame holds reorder. What the canvas
 * allows at the moment of a press (the lock, read-only) is the strategy's
 * question (`rulesOf`), never the attachment's.
 */
function gestureOf(box: DrawnBox | undefined): Attachment<Element> | undefined {
  if (box === undefined || box.key === null || edited === undefined || editing === null) {
    return undefined;
  }
  const offered = LEVELS[editing.kind];
  const { key } = box;
  if (offered.move && isItem(box)) {
    return once(`item ${placeKeyText(key)}`, () =>
      pointerGesture(movedItemGesture(host, key), options),
    );
  }
  const member = placedElement(manifest, key);
  const group = edited?.id;
  const inEdited =
    group !== undefined && box.holder !== null && samePlaceKey(box.holder, { item: group });
  if (offered.reorder && inEdited && isHeld(box) && member) {
    return once(`held ${placeKeyText(key)}`, () =>
      pointerGesture(heldGesture(host, group, member), options),
    );
  }
  return undefined;
}

/** The band drag, made once: the `<svg>` it is attached to outlives every redraw. */
const bandMoves = pointerGesture(bandGesture(host), options);

/**
 * The motion of a settling copy (`ghost.to` set): from where it was
 * dropped, where it is drawn, to its card's place (`settle`), after which
 * the copy goes and the card shows; nothing for a copy that follows the
 * pointer.
 */
function settling(settled: Ghost): Attachment<SVGGElement> | undefined {
  const { to } = settled;
  if (to === null) return undefined;
  return (element) =>
    settle(element, settled.offset, to, () => {
      if (ghost === settled) ghost = null;
    });
}

/** A ghost's attributes: those of its descriptor, its address's left out. */
function ghostAttributesOf(descriptor: Descriptor): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [name, value] of descriptor.attrs) {
    if (!isAddressAttribute(name)) attributes[name] = domValue(value);
  }
  return attributes;
}
</script>

<div
  class="tilie-block"
  data-testid="block"
  data-contains-selection={holding.block ? "" : undefined}
>
  <!--
    The pointer handlers only show which box, boundary or band the pointer
    is over; they act on nothing, so the drawing keeps its own role. Each
    drawn element names what it draws by its index (`SOURCE_ATTRIBUTE`)
    among the sources the `<svg>` holds (`drawn`), so no element carries a
    listener or an attachment of its own but a box that a press moves.
  -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <svg
    {width}
    {height}
    viewBox="0 0 {drawing.width} {drawing.height}"
    {onpointermove}
    {onpointerleave}
    {@attach bandMoves}
    {@attach drawn(sources)}
    {@attach keepSvg}
    {@attach followFocus}
  >
    {#each backdrop as entry (entry.key)}
      <svelte:element
        this={entry.descriptor.tag}
        {...elementAttributes(entry, attributesOf(entry), {}, false)}
        {@attach flags.writer(entry.key)}
        {@attach gestureOf(entry.box)}>{entry.descriptor.text}</svelte:element
      >
    {/each}
    <!--
      An ancestor card hidden folds back into its member card: drawn from the
      drawing before, above the block's rectangle and below every frame,
      letting the pointer through.
    -->
    {#each cardMotions.leaving as card (card.key)}
      <g class="tilie-leaving" data-leaving={card.key} pointer-events="none" aria-hidden="true">
        {#each card.descriptors as descriptor (descriptor)}
          <svelte:element
            this={descriptor.tag}
            {...ghostAttributesOf(descriptor)}
            {...placedAttributes(
              card.placedAt(descriptor, cardMotions.progress),
              Number(ghostAttributesOf(descriptor).opacity ?? 1),
            )}>{descriptor.text}</svelte:element
          >
        {/each}
      </g>
    {/each}
    {#each shownBelow as entry (entry.key)}
      {@const placed = cardMotions.placedOf(entry.descriptor.source.element)}
      <svelte:element
        this={entry.descriptor.tag}
        {...elementAttributes(
          entry,
          attributesOf(entry),
          placed === null ? switchAttributes(entry) : placedAttributes(placed, ownOpacity(entry)),
          passes(entry.owner) || placed !== null,
        )}
        {@attach flags.writer(entry.key)}
        {@attach gestureOf(entry.box)}>{entry.descriptor.text}</svelte:element
      >
    {/each}
    <!--
      The halos of the selected strokes drawn above: the layer below the
      raised cards is one loop of the drawing's elements, so a halo cannot
      precede its stroke there; the halo is the stroke's own colour,
      translucent, so the stroke shows through it as over it. Each takes its
      stroke's motion.
    -->
    <!--
      The zones the boundaries below are hit in, above every element of that
      layer, in a group of their own so that no slide measures them; each
      names its boundary as the boundary does.
    -->
    {#if boundaryHits.length > 0}
      <g class="tilie-hits" aria-hidden="true">
        {#each boundaryHits as entry (entry.key)}
          {@const placed = cardMotions.placedOf(entry.descriptor.source.element)}
          <svelte:element
            this={entry.descriptor.tag}
            {...hitZoneOf(entry)}
            {...placed === null ? switchAttributes(entry) : placedAttributes(placed, ownOpacity(entry))}
            {@attach gestureOf(entry.box)}
          />
        {/each}
      </g>
    {/if}
    {#each belowHalos as entry (entry.key)}
      {@const placed = cardMotions.placedOf(entry.descriptor.source.element)}
      {#if !hidden.has(entry.descriptor)}
        <svelte:element
          this={entry.descriptor.tag}
          {...haloOf(entry)}
          {...placed === null ? switchAttributes(entry) : placedAttributes(placed, ownOpacity(entry))}
          class="tilie-halo"
          data-halo={entry.addressKey}
          pointer-events="none"
          aria-hidden="true"
        />
      {/if}
    {/each}
    <!--
      Each raised card in its own layer, clipped and its rows shifted while it
      unfolds or folds back (`raiseUnfold`, `frameAt`), letting the pointer
      through while it moves; at rest its entries are drawn as every other
      one. An ancestor card is never reordered nor dragged, so its entries
      take no slide and no gesture.
    -->
    {#each raisedCards as { key, entries: cardEntries, unfold }, at (key)}
      {@const t = unfolding.progress}
      {@const clip = t < 1 ? rectAt(unfold.from, unfold.to, t) : null}
      {@const clipId = `${uid}-raised-${at}`}
      {#if clip !== null}
        <clipPath id={clipId}>
          <rect
            x={attributeText(clip.x)}
            y={attributeText(clip.y)}
            width={attributeText(clip.width)}
            height={attributeText(clip.height)}
          />
        </clipPath>
      {/if}
      <g
        class="tilie-raised"
        data-raised={key}
        data-unfolding={clip === null ? undefined : ""}
        clip-path={clip === null ? undefined : `url(#${clipId})`}
        pointer-events={clip === null ? undefined : "none"}
      >
        {#each cardEntries as entry (entry.key)}
          {#if haloed(entry)}
            <svelte:element
              this={entry.descriptor.tag}
              {...haloOf(entry)}
              {...unfoldAttributes(entry, unfold, t)}
              class="tilie-halo"
              data-halo={entry.addressKey}
              pointer-events="none"
              aria-hidden="true"
            />
          {/if}
          <svelte:element
            this={entry.descriptor.tag}
            {...elementAttributes(
              entry,
              attributesOf(entry),
              unfoldAttributes(entry, unfold, t),
              passes(entry.owner),
            )}
            {@attach flags.writer(entry.key)}>{entry.descriptor.text}</svelte:element
          >
        {/each}
      </g>
    {/each}
    {#each outOfDate as mark (mark.key)}
      <text
        class="tilie-out-of-date"
        x={attributeText(mark.x)}
        y={attributeText(mark.y)}
        font-size={attributeText(mark.size)}
        fill={mark.fill}
        pointer-events="none">{OUT_OF_DATE_MARK}</text
      >
    {/each}
    <!-- An affordance's source follows the descriptors' (`sources`), named as theirs are (`SOURCE_ATTRIBUTE`). -->
    {#each affordances as { affordance, timestamp, owner, key }, at (key)}
      <polygon
        class="tilie-timestamp-affordance"
        data-affordance={timestamp}
        points={attributeText(affordance.points)}
        data-selected={selectedElements.has(timestamp) ? "" : undefined}
        data-outside={isOutside(timestamp) ? "" : undefined}
        pointer-events={passes(owner) ? "none" : undefined}
        data-source={drawnEntries.length + at}
      />
    {/each}
    {#each overlays as overlay (overlay.key)}
      <g
        class="tilie-flow-overlay"
        data-flow-overlay={overlay.timeline}
        pointer-events="none"
        aria-hidden="true"
      >
        <rect
          class="tilie-flow-overlay-box"
          x={attributeText(overlay.x)}
          y={attributeText(overlay.y)}
          width={attributeText(overlay.width)}
          height={attributeText(overlay.height)}
          rx="3"
        />
        <text
          class="tilie-flow-overlay-label"
          x={attributeText(overlay.labelX)}
          y={attributeText(overlay.baseline)}
          font-size={OVERLAY_LABEL_SIZE}>{overlay.label}</text
        >
        <g transform="translate(0 {attributeText(overlay.dy)})">
          {#each overlay.items as item (item.index)}
            <svelte:element this={item.tag} {...item.attributes}>{item.text}</svelte:element>
          {/each}
        </g>
      </g>
    {/each}
    <!--
      The ribbons and the marks, whose widths and dashes are divided by the
      canvas zoom: it is set on their layer alone, so a zoom step restyles
      them and no element of the drawing; no layer where nothing is marked.
    -->
    {#if marked}
      <g class="tilie-marks" style:--tilie-zoom={actions.zoom()}>
        <Ribbons ribbons={lights.ribbons} lit={litChunks} />
        {#each holdingMarks as entry (entry.key)}
          <rect
            {...shapeOf(entry)}
            class="tilie-mark"
            data-mark="holding"
            data-marks={entry.addressKey}
            data-box={entry.role}
            aria-hidden="true"
          />
        {/each}
        {#each [...selectionMarks, ...hoverMarks] as { entry, mark } (`${mark} ${entry.key}`)}
          <svelte:element
            this={entry.descriptor.tag}
            {...shapeOf(entry)}
            class="tilie-mark"
            data-mark={mark}
            data-marks={entry.addressKey}
            data-box={isBoxShape(entry.role) ? entry.role : undefined}
            aria-hidden="true"
          />
        {/each}
        {#each bandMarks as { band, mark } (band)}
          <rect
            class="tilie-mark"
            data-mark={mark}
            data-marks={addressKey(band.address)}
            data-box="band"
            x={band.x}
            y={band.y}
            width={band.width}
            height={band.height}
            rx={radiusOf(drawing, band)}
            aria-hidden="true"
          />
        {/each}
      </g>
    {/if}
    {#if ghost !== null}
      <g
        class="tilie-dragged"
        transform="translate({ghost.offset.x} {ghost.offset.y})"
        pointer-events="none"
        aria-hidden="true"
        {@attach settling(ghost)}
      >
        {#each ghost.descriptors as descriptor (descriptor)}
          <svelte:element this={descriptor.tag} {...ghostAttributesOf(descriptor)}
            >{descriptor.text}</svelte:element
          >
        {/each}
      </g>
    {/if}
    {#if shownFlag !== null}
      <NameFlag flag={shownFlag} />
    {/if}
  </svg>
</div>
