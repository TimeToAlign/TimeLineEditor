<script lang="ts">
import type {
  Address,
  Command,
  Editing,
  Granularity,
  Manifest,
  OpenEditor,
  Pin,
  RemoveCommand,
  SetCommand,
  Store,
  StyleCommand,
} from "@timetoalign/tilie-core";
import type { FontMetrics } from "@timetoalign/timetoshare";
import type { Viewport } from "@xyflow/svelte";
import { SelectionMode, SvelteFlow } from "@xyflow/svelte";
import "@xyflow/svelte/dist/style.css";
import "./canvas.css";
import type { DeleteQuestion, TransientCommand } from "@timetoalign/tilie-core";
import { addressParts, positionStep, type Selection, selectionOf } from "@timetoalign/tilie-core";
import type {
  EditorChoice,
  GapEdge,
  GapModes,
  Guide,
  KnotsOf,
  LivePlacement,
  Opening,
} from "@timetoalign/tilie-layout";
import {
  arrangedOf,
  arrangeMenuOf,
  DEFAULT_GAP_MODES,
  editorOf,
  isGap,
  openedFocus,
} from "@timetoalign/tilie-layout";
import type {
  Level,
  MatchOverlayInput,
  MatchStampPin,
  Pressed,
  ResizeMode,
  Visible,
} from "@timetoalign/tilie-writers";
import {
  DONE,
  editorsAt,
  hitAt,
  levelOf,
  NO_TABLES,
  openable,
  RECENTRE,
  resizableOf,
  rulesOf,
} from "@timetoalign/tilie-writers";
import { untrack } from "svelte";
import { createSubscriber, MediaQuery } from "svelte/reactivity";
import BlockNode from "./BlockNode.svelte";
import { BlockDrag, type NodeDrag } from "./blockDrag.ts";
import { blockAriaLabels, OUTSIDE_EDITOR_HELP, outsideEditorHelpId } from "./blockName.ts";
import CanvasToolbar from "./CanvasToolbar.svelte";
import CoordinateFlag from "./CoordinateFlag.svelte";
import CoordinateMarks from "./CoordinateMarks.svelte";
import type { MeasureMapsAnswer } from "./coordinates.ts";
import { FrameCoalescer } from "./coordinates.ts";
import EditorMenu from "./EditorMenu.svelte";
import { EditorFocus } from "./editorFocus.svelte.ts";
import Flag from "./Flag.svelte";
import FlowEditorPane from "./FlowEditorPane.svelte";
import type { FlowServer, FlowTarget } from "./flowEditor.svelte.ts";
import { FlowEditorSession } from "./flowEditor.svelte.ts";
import { flowRows } from "./flowEditor.ts";
import { flowPaneOf, PANE_GAP, paneHeight } from "./flowEditorRows.ts";
import GapHandles from "./GapHandles.svelte";
import { CLICK_DISTANCE, GestureSlot, listen, type Point } from "./gesture.ts";
import { CanvasPointer } from "./gestures/canvas.ts";
import type { GapLive } from "./gestures/gap.ts";
import { previewed } from "./gestures/host.ts";
import type { RegionLive } from "./gestures/region.ts";
import { PAN_SPEED, shiftWheel } from "./gestures/wheel.ts";
import type { KeyContext } from "./keys.ts";
import { focusOnCanvas, handleKey, inArrowControl, isTextInput, within } from "./keys.ts";
import type { LiveStore } from "./liveStore.svelte.ts";
import MatchFlag from "./MatchFlag.svelte";
import MatchOverlay from "./MatchOverlay.svelte";
import { setNodeActions } from "./nodeActions.ts";
import { CanvasNodes } from "./nodes.svelte.ts";
import { Pane } from "./pane.ts";
import { pickable } from "./picking.ts";
import RegionHandles from "./RegionHandles.svelte";
import ResizeToolbar from "./ResizeToolbar.svelte";
import SnapGuides from "./SnapGuides.svelte";
import { ShowCoordinates } from "./showCoordinates.svelte.ts";
import { ShowMatches } from "./showMatches.svelte.ts";
import { screenFlagPlace } from "./viewTransform.ts";

interface Props {
  /** The workspace store, read through `liveStore`; replacing it shows the new workspace, fitted into view. */
  live: LiveStore;
  metrics: FontMetrics;
  /** The selected addresses: block ids and `<block>/<element address>`. */
  selection: Selection;
  /** While locked, nothing is moved: dragging a block pans the canvas instead. */
  locked: boolean;
  /** A read-only canvas writes nothing: it selects, pans and zooms. */
  readonly?: boolean;
  mode: ResizeMode;
  viewport: Viewport;
  /**
   * Called with the placement of the block a gesture changes, as the canvas
   * shows it before release, with the drawing its node shows, whenever it
   * changes; with `null` once the gesture ends. Only a gesture on a single
   * block or inside one reports one.
   */
  onlive?: (placement: LivePlacement | null) => void;
  /**
   * A command shown applied to its block and never stored, while given (a
   * control's value before it is committed); while a gesture previews a
   * block, the gesture's preview is shown instead. Nothing is reported
   * through `onlive`.
   */
  transient?: TransientCommand | null;
  /**
   * How finely "Show coordinates" picks positions and shows floats; the
   * workspace's granularity setting when not given.
   */
  granularity?: Granularity;
  /**
   * The pinned timestamp: an unnamed one is marked with its wedge and its
   * cross-section line at its position, which follow a replaced pin; a
   * named one is drawn by its block's drawing, so nothing more is marked.
   */
  pinned?: Pin | null;
  /**
   * While "Show coordinates" is on, called with the pin a click on a line
   * or a map makes and the key of the line it was read on (in layout's
   * `lineAxes`; a pin read again there, `timelinePin` with that line
   * preferred, and the timestamp named from it list the same rows), and
   * with `null` on any other click on the canvas; called with `null` when
   * "Show coordinates" is turned off.
   */
  oncoordinatepin?: (pin: Pin | null, line: string | null) => void;
  /**
   * The expanded MeasureMaps of a manifest, given its text (the server's
   * measure-maps route), or why the server gave none (`MeasureMapsAnswer`);
   * without it (`undefined`: no server), until it answers, or when it
   * fails, measure views say why their rows are missing.
   */
  measureMaps?: ((manifest: string) => Promise<MeasureMapsAnswer>) | undefined;
  /**
   * While set, the canvas picks instead of selecting: a press on a
   * timeline (its line, card, band or a part of it) or a region
   * (`pickable`), or Enter or Space on such a focused element, calls it
   * with `{block, id}` and does nothing else; a press on anything else in
   * a block or on the pane, and Enter or Space on anything else, selects
   * nothing and reports what can be picked (`onrefuse`); Escape is left to
   * the caller, and the pointer is a crosshair; `null` (the default)
   * selects.
   */
  picking?: ((address: Address) => void) | null;
  /**
   * What "Show matches" draws: one entry per block with a loaded MatchClaim
   * table, the anchor index of that table drawn over that block alone, and
   * the block's named MatchStamps compared with it, whose alignment anchors
   * take the user's belief in the MatchClaims stating them (`beliefs`), one
   * out of date drawn all red; empty (the default) without a server or a
   * loaded table, when "Show matches" draws nothing and named MatchStamps
   * draw as styled.
   */
  matches?: readonly MatchOverlayInput[];
  /**
   * The pinned potential MatchStamp, drawn blue in its block, its anchors by
   * the user's belief; `null` for none.
   */
  pinnedMatchStamp?: MatchStampPin | null;
  /**
   * While "Show matches" is on, called with the potential MatchStamp a click
   * on its line or connector pins, with its block, and with `null` on any
   * other click on the canvas; called with `null` when "Show matches" is
   * turned off.
   */
  onmatchstamppin?: (pin: MatchStampPin | null) => void;
  /**
   * Called with whether "Show matches" is shown whenever it is turned on or
   * off (by its key or its toolbar button), so the host can load the tables
   * it draws from.
   */
  onmatches?: (shown: boolean) => void;
  /**
   * Called with the text of every refusal: a command the store refused, an
   * editor it could not open, a key, a drop or a pick refused. The canvas
   * shows none of them itself; its host shows each where it shows its
   * messages.
   */
  onrefuse?: (text: string) => void;
  /**
   * Called with the text of every failed server operation the canvas
   * started (the flow editor's Recompute). The canvas shows none of them
   * itself; its host shows each where it shows its messages.
   */
  onfail?: (text: string) => void;
  /**
   * The pane this canvas's drawings are fitted to, which the canvas measures:
   * given by a host that draws the same blocks beside it (the inspector),
   * so both draw at it; the canvas's own when not given.
   */
  pane?: Pane;
  /**
   * The server's flow routes, which the flow editor's Recompute and its
   * findings ask; without it (`undefined`: no server) Recompute is disabled
   * and says why, and no findings are shown.
   */
  flows?: FlowServer | undefined;
  /**
   * Asked before a deletion that also deletes virtual timelines made from
   * what it names (`deleteQuestion`): resolves the command the user chose,
   * "Delete all" (`remove`) or "Hide instead" (`hide`), or `null` to store
   * nothing. Without it the deletion is stored as asked, "Delete all", where
   * core admits it (`remove` not `null`).
   */
  confirmDelete?: (
    question: DeleteQuestion,
  ) => Promise<RemoveCommand | SetCommand | StyleCommand | null>;
  /**
   * Called after a key changed the selection (Tab, Enter, Shift+Enter, Escape, …), once the
   * selection and the open editors are those the key left, so the host can announce what is
   * selected.
   */
  onkeyselect?: () => void;
}

let {
  live,
  metrics,
  selection = $bindable(),
  locked = $bindable(),
  readonly = false,
  mode = $bindable(),
  viewport = $bindable(),
  onlive,
  transient = null,
  granularity,
  pinned = null,
  oncoordinatepin,
  measureMaps,
  picking = null,
  matches = NO_TABLES,
  pinnedMatchStamp = null,
  onmatchstamppin,
  onmatches,
  onrefuse,
  onfail,
  pane = new Pane(),
  flows,
  confirmDelete,
  onkeyselect,
}: Props = $props();

/**
 * This canvas's own id for Svelte Flow, which suffixes the ids of its
 * accessible descriptions with it, so two canvases on one page share none.
 */
const flowId = $props.id();

/** Above this many blocks only the blocks in view are mounted. */
const CULLING_THRESHOLD = 500;
const nodeTypes = { block: BlockNode };
/**
 * Delete, Backspace and Shift+click are the canvas's own (`keys.ts`,
 * `click`), so Svelte Flow binds neither; an empty list, as Svelte Flow turns
 * `null` into an empty shortcut its shortcut library warns about.
 */
const NO_KEYS: string[] = [];
/** The wheel pans; with Ctrl or Cmd held, or a touchpad pinch (a wheel with `ctrlKey`), it zooms. */
const ZOOM_KEYS = ["Control", "Meta"];
const translateExtent: [[number, number], [number, number]] = [
  [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY],
  [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
];

const store: Store = $derived(live.store);
const view = $derived(live.view);
/** The innermost open editor, `null` on the arranger. */
const editing: Editing | null = $derived.by(() => {
  const innermost = live.editing.at(-1);
  return innermost === undefined ? null : { target: innermost.target, kind: innermost.kind };
});
const level: Level = $derived(levelOf(editing));
/** How the contents of the level shown are arranged (`arrangedOf`); `null` where they lie free. */
const arranged = $derived(arrangedOf(view, editing));
/** What the canvas allows now: the one answer every key and pointer path asks. */
const rules = $derived(rulesOf(editing, { locked, readonly, arranged }));

/** The Arrange menu of the level shown (`arrangeMenuOf`), disabled on a locked or read-only canvas. */
const arrangeMenu = $derived(arrangeMenuOf(view, editing, locked || readonly, dispatch));

let toolbar: ReturnType<typeof CanvasToolbar> | undefined = $state();
let root: HTMLElement | undefined = $state();
let guides: readonly Guide[] = $state.raw([]);
let marquee = $state(false);
/** The canvas's size in pixels: what "Show matches" draws follows the view. */
let canvasWidth = $state(0);
let canvasHeight = $state(0);
/** The pointer over the canvas, in pixels from its top-left corner; `null` while it is elsewhere. */
let hover: Point | null = $state.raw(null);
/**
 * Whether boxes are being moved: a block dragged by Svelte Flow, or a
 * gesture inside a drawing that moves an item, a held card or a band. The
 * resize toolbar is hidden meanwhile, so no handle is left behind at the
 * bounds the move started from.
 */
let moving = $state(false);
/** The gesture in progress inside a drawing or on a resize handle, which Escape ends. */
const gestures = new GestureSlot((next) => (moving = next));
const reducedMotion = new MediaQuery("(prefers-reduced-motion: reduce)");

/**
 * The device pixels per CSS pixel, read again when the window moves to a
 * screen of another ratio: a media query on the ratio read last, as
 * `svelte/reactivity/window`'s `devicePixelRatio` watches it. That one asks
 * `matchMedia` as its module is imported, before a test's DOM has one, so
 * the canvas makes its own when it mounts.
 */
const deviceRatio: () => number = (() => {
  const ratio = () => window.devicePixelRatio || 1;
  const subscribe = createSubscriber((update) => {
    let stop = () => {};
    const watch = () => {
      stop = listen(window.matchMedia(`(resolution: ${ratio()}dppx)`), "change", () => {
        stop();
        watch();
        update();
      });
    };
    watch();
    return () => stop();
  });
  return () => {
    subscribe();
    return ratio();
  };
})();

/** The transient command's block as the command leaves the view; `null` without one. */
const transientPreview = $derived(
  transient === null
    ? null
    : { id: transient.block, view: previewed(view, transient.command, store.minter()) },
);

const nodes = new CanvasNodes(
  () => ({ view, selection, metrics, editing, pane, flow: flowId }),
  () => transientPreview,
);

// --- The flow editor ---------------------------------------------------------

/** The flow editor `editor` is, where it is one; `null` otherwise. */
function flowTargetOf(editor: OpenEditor | undefined): FlowTarget | null {
  if (editor?.kind !== "flow" || editor.target.id === undefined) return null;
  const { block } = addressParts(editor.target);
  return { session: editor.session, block, root: editor.target.id };
}

/** The open flow editor: the innermost editor where it is one; `null` otherwise. */
const flowTarget: FlowTarget | null = $derived(flowTargetOf(live.editing.at(-1)));

/** The session of the open flow editor, which changes only when another one opens. */
const flowOpened = $derived(flowTarget?.session ?? null);

const flowSession = new FlowEditorSession({
  store: () => store,
  entryCount: () => live.entries.length,
  dispatch: (command) => dispatch(command),
  refuse: (message) => onrefuse?.(message),
  fail: (message) => onfail?.(message),
  drawing: (block) => nodes.byId.get(block)?.data.drawing,
  server: () => flows,
});

/** The edited block's node while a flow editor is open. */
const flowNode = $derived(flowTarget === null ? undefined : nodes.byId.get(flowTarget.block));

// Whichever way a flow editor opened (a double-click, Enter, a long press, the inspector's Edit
// button), its findings are asked of the server once, as it opens.
$effect(() => {
  if (flowOpened === null) return;
  untrack(() => {
    if (flowTarget !== null) void flowSession.askFindings(flowTarget);
  });
});

/** The flow editor's pane as drawn under the edited card; `null` without a flow editor. */
const flowPane = $derived.by(() => {
  if (flowTarget === null || flowNode === undefined) return null;
  const { block, drawing } = flowNode.data;
  const rows = flowRows(block.manifest, flowTarget.root, flowSession.findingsOf(flowTarget));
  return flowPaneOf(block, drawing, view.graphical, metrics, flowTarget.root, rows);
});

/** The new FlowMap's row of the open flow editor; `null` while none is open. */
const flowDraft = $derived(flowSession.draftOf(flowTarget));

let flowPaneView: ReturnType<typeof FlowEditorPane> | undefined = $state();

/** Whether `event` arose inside the flow editor's pane, which handles its own pointer and keys. */
function inFlowPane(event: Event): boolean {
  const target = event.target;
  return target instanceof Element && target.closest(".tilie-flow-pane") !== null;
}

const editorFocus = new EditorFocus({
  store: () => store,
  viewport: () => viewport,
  show: (next, duration) => toolbar?.setViewport(next, duration),
  nodes: () => nodes.byId,
  metrics: () => metrics,
  root: () => root,
  pane: () => pane,
  reducedMotion: () => reducedMotion.current,
  below: () =>
    flowPane === null || flowNode === undefined
      ? 0
      : (PANE_GAP + paneHeight(flowPane, flowDraft?.flowMap === null)) * flowNode.data.block.scale,
});

/**
 * The block drag under way: the blocks Svelte Flow drags, and the stop of
 * the window listeners that hear its press end; `null` while none is.
 */
let blockDrag: { readonly blocks: readonly string[]; readonly unlisten: () => void } | null = null;

const drag = new BlockDrag({
  view: () => view,
  metrics: () => metrics,
  pane: () => pane,
  zoom: () => viewport.zoom,
  projected: () => nodes.projected,
  shown: () => nodes.nodes,
  show: (next) => (nodes.nodes = next),
  selection: () => selection,
  select: (next) => (selection = next),
  guides: (next) => (guides = next),
  arranged: () => (editing === null ? (rules.arranged ?? null) : null),
  dispatch,
  report: (placement) => onlive?.(placement),
});

/**
 * Svelte Flow has started dragging the blocks of `event`: the resize toolbar
 * is hidden, and the end of the press is heard on the window, in the capture
 * phase, so no handler stops it from arriving.
 */
function startBlockDrag({ nodes: dragged }: NodeDrag): void {
  endBlockDrag();
  const capture = { capture: true };
  const stops = ["pointerup", "pointercancel"].map((type) =>
    listen(window, type, endBlockDrag, capture),
  );
  blockDrag = {
    blocks: dragged.map(({ id }) => id),
    unlisten: () => {
      for (const stop of stops) stop();
    },
  };
  moving = true;
}

/**
 * The block drag has ended, once: the resize toolbar returns, the snap
 * guides and the live placement are withdrawn. Svelte Flow says so with
 * `onnodedragstop`, except when it aborts the drag itself (a second touch,
 * the dragged node removed); the press's end and a dragged block leaving
 * the view therefore end it too. Every press ends with a `pointerup` or a
 * `pointercancel`, the touch's included, and a stop that follows it still
 * stores the move.
 */
function endBlockDrag(): void {
  if (blockDrag === null) return;
  blockDrag.unlisten();
  blockDrag = null;
  moving = false;
  guides = [];
  onlive?.(null);
}

// A dragged block gone from the view ends its drag: Svelte Flow aborts it without a stop.
$effect(() => {
  const { blocks } = view;
  if (moving && blockDrag?.blocks.some((id) => blocks[id] === undefined)) untrack(endBlockDrag);
});

// Unmounted mid-drag, the canvas leaves no listener on the window.
$effect(() => endBlockDrag);

/** Show the canvas at `next`; see `CanvasToolbar.setViewport`. */
export function setViewport(next: Viewport): void {
  editorFocus.moved();
  toolbar?.setViewport(next);
}

/** What the canvas shows: the viewport and the arranger's size in screen pixels. */
export function visible(): Visible {
  const { x, y, zoom } = viewport;
  return { x, y, zoom, width: root?.clientWidth ?? 0, height: root?.clientHeight ?? 0 };
}

/** Give the arranger the focus, so the canvas keys apply. */
export function focus(): void {
  root?.focus({ preventScroll: true });
}

/**
 * The bundled faces the drawing's text is set in, as `canvas.css` declares
 * them: DejaVu Sans, then Noto Music for what DejaVu Sans does not map.
 */
const FACES = ["TiLiE DejaVu Sans", "TiLiE Noto Music"] as const;

/**
 * The canvas is mounted only once both bundled faces have loaded: `draw`
 * measures text with their advance table, and Chromium keeps the layout of
 * SVG text drawn before a face arrives. Without a font loading API (jsdom)
 * there is nothing to wait for.
 */
const fontLoaded: Promise<void> | true =
  typeof document === "undefined" || !("fonts" in document)
    ? true
    : Promise.all(
        FACES.map((family) =>
          document.fonts.load(`16px "${family}"`).then((faces) => {
            if (faces.length === 0) throw new Error(`the face "${family}" is not declared`);
          }),
        ),
      ).then(() => undefined);

// A newly opened workspace is fitted into view once the flow exists, and only then: an empty
// one is not, since Svelte Flow would hold the fit until the first block appears.
$effect(() => {
  const current = store;
  const flow = toolbar;
  untrack(() => {
    if (flow !== undefined && Object.keys(current.view.blocks).length > 0) flow.fit();
  });
});

function dispatch(command: Command): boolean {
  const error = store.dispatch(command);
  if (error !== null) onrefuse?.(error.message);
  return error === null;
}

/**
 * Open the editor `target` opens: a root's flow control band, its root's
 * flow-control editor (`editorOf`); then what it shows chosen for the
 * address it was asked from (`openedFocus`): a window's element selected in
 * the virtual card's editor, in place of the edited element its opening
 * selected, or a chunk's entry chosen in its FlowMap's row of the
 * flow-control editor's pane. The one opening of the canvas, for a
 * double-click, a double tap, the long press's menu, Enter and a host
 * (Find). Whether the editor opened: a refusal is reported (`onrefuse`).
 */
export function openEditor({ target, from }: Opening): boolean {
  const opened = editorOf(target);
  const error = store.open(opened.target, opened.kind);
  if (error !== null) {
    onrefuse?.(error.message);
    return false;
  }
  const focus = openedFocus(store.view, opened, from);
  if (focus?.kind === "select") selection = selectionOf([focus.address]);
  const flow = flowTargetOf(store.editing.at(-1));
  if (focus?.kind === "chunk" && flow !== null) {
    flowSession.choose(flow, focus.flowMap, focus.index);
  }
  return true;
}

/** The one address selected, which Enter opens the editor of; `null` for none or several. */
function soleSelected(): Address | null {
  const [address, ...others] = selection.values();
  return address !== undefined && others.length === 0 ? address : null;
}

/** The editors a long press listed and where the menu stands; `null` while none is shown. */
let editorMenu: {
  readonly choices: readonly EditorChoice[];
  readonly x: number;
  readonly y: number;
} | null = $state.raw(null);

setNodeActions({
  dispatch(command: Command) {
    dispatch(command);
  },
  select(address) {
    selection = selectionOf([address]);
  },
  refuse(message) {
    onrefuse?.(message);
  },
  preview(block, shown) {
    if (shown !== null) nodes.preview = { id: block, view: shown.view };
    else if (nodes.preview?.id === block) nodes.preview = null;
    onlive?.(nodes.live(null));
  },
  get metrics() {
    return metrics;
  },
  pane: () => pane,
  previewing: (block) => nodes.preview?.id === block || transient?.block === block,
  view: () => view,
  minter: () => store.minter(),
  zoom: () => viewport.zoom,
  rules: () => rules,
  reducedMotion: () => reducedMotion.current,
  coordinates: () => showCoordinates.on,
  matches: () => showMatches.on,
  matchPaint: (block) => showMatches.paintOf(block),
  gestures,
});

/** The one selected elision and the node holding it, as stored; `null` otherwise. */
const selectedGap = $derived.by(() => {
  if (selection.size !== 1) return null;
  const [address] = selection.values();
  if (address === undefined) return null;
  const { block, element } = addressParts(address);
  const node = nodes.byId.get(block);
  if (element === null || node === undefined) return null;
  return isGap(node.data.block.manifest, element) ? { node, element } : null;
});

/** What a selected elision's handles and arrows change: Coordinates, Width or both. */
let gapModes: GapModes = $state.raw(DEFAULT_GAP_MODES);

/** Press or release a gap mode; the last one pressed stays pressed (never neither). */
function toggleGapMode(chosen: keyof GapModes): void {
  const next = { ...gapModes, [chosen]: !gapModes[chosen] };
  if (next.coordinates || next.width) gapModes = next;
}

/** The edge of a selected elision the arrows move, chosen by `[` and `]`. */
let gapEdge: GapEdge = "end";

/** The dragged gap handle's place and value, from its gesture; `null` while none is dragged. */
let gapDrag: GapLive | null = $state.raw(null);

/** The dragged region handle's place and value, from its gesture; `null` while none is dragged. */
let regionDrag: RegionLive | null = $state.raw(null);

/** What the resize toolbar acts on (`resizableOf`). */
const resizable = $derived(resizableOf(selection, nodes.byId, editing, level));

/** The resized box on the canvas as shown: the block's node, or its frame or card, previewed. */
const resizableBounds = $derived(
  resizable === undefined ? undefined : nodes.boundsOf(resizable.block, resizable.box),
);

/** Svelte Flow's own grid snapping, on while the workspace snaps to its grid. */
const snapping: { snapGrid?: [number, number] } = $derived(
  view.settings.grid.snap ? { snapGrid: [view.settings.grid.size, view.settings.grid.size] } : {},
);

/** The canvas's own pointer: clicks, the marquee, a double-click and a double tap. */
const pointer = new CanvasPointer({
  view: () => view,
  metrics: () => metrics,
  nodes,
  selection: () => selection,
  select: (next) => (selection = next),
  editing: () => editing,
  rules: () => rules,
  marquee: () => marquee,
  toCanvas: (client) => toolbar?.toCanvas(client),
  act(action) {
    if (action === DONE) store.done();
    else if (action === RECENTRE) {
      if (editing !== null) void editorFocus.focusOn(editing.target);
    } else if (rules.open) openEditor(action);
  },
  longPress(pressed, client) {
    const choices = rules.open ? editorsAt(view, pressed, editing) : [];
    editorMenu = choices.length === 0 ? null : { choices, x: client.x, y: client.y };
  },
});

// --- Show coordinates and Show matches --------------------------------------

/** Pointer moves, one reading per animation frame. */
const frames = new FrameCoalescer<Point | null>((point) => (hover = point));

/**
 * "Show coordinates": hovering a line shows its coordinate and its maps'
 * values, a click pins, and named timestamps take no pointer.
 */
const showCoordinates = new ShowCoordinates({
  view: () => viewport,
  nodes,
  ratio: deviceRatio,
  granularity: () => granularity ?? view.settings.granularity,
  measureMaps: () => measureMaps,
  hover: () => hover,
  moving: () => moving,
  pinned: () => pinned,
});

/**
 * "Show matches": the potential MatchStamps are drawn, hovering one shows its
 * flag, a click pins it, and named MatchStamps take no pointer. It and "Show
 * coordinates" take turns.
 */
const showMatches = new ShowMatches({
  view: () => viewport,
  nodes,
  size: () => ({ width: canvasWidth, height: canvasHeight }),
  ratio: deviceRatio,
  workspace: () => view,
  granularity: () => granularity ?? view.settings.granularity,
  matches: () => matches,
  pinned: () => pinnedMatchStamp,
  hover: () => hover,
  moving: () => moving,
});

/**
 * The expanded MeasureMaps of `manifest` as this canvas's readings take
 * them: asked of `measureMaps` once per manifest object and kept, `undefined`
 * for a manifest without MeasureMaps or without `measureMaps`. Read in a
 * reaction, it is read again when an answer arrives.
 */
export function knotsOf(manifest: Manifest): ReturnType<KnotsOf> {
  return showCoordinates.knotsOf(manifest);
}

/** What the pointer reads now; nothing while boxes move or "Show coordinates" is off. */
const reading = $derived(showCoordinates.reading);

/** The potential MatchStamp the pointer hovers; nothing while boxes move or "Show matches" is off. */
const matchHover = $derived(showMatches.hovered);

/** The gap flag in canvas pixels: the dragged handle's, else the hovered gap's; `null` for none. */
const gapFlag = $derived.by(() => {
  if (gapDrag !== null) {
    return { ...screenFlagPlace(viewport, gapDrag.at, gapDrag.top), text: gapDrag.text };
  }
  const { gapHover } = showCoordinates;
  if (gapHover === null) return null;
  const at = { x: gapHover.x, y: gapHover.top };
  return { ...screenFlagPlace(viewport, at, gapHover.top), text: gapHover.text };
});

/** The flag of a dragged region handle in canvas pixels, as a gap handle's; `null` for none. */
const regionFlag = $derived.by(() => {
  if (regionDrag === null) return null;
  return { ...screenFlagPlace(viewport, regionDrag.at, regionDrag.top), text: regionDrag.text };
});

/** What a screen reader hears when a click pins a timestamp; the moving flag is not announced. */
let announced = $state("");

/** The pointer in canvas pixels from the canvas's top-left corner. */
function pixelOf(event: MouseEvent): Point | null {
  const box = root?.getBoundingClientRect();
  return box === undefined ? null : { x: event.clientX - box.left, y: event.clientY - box.top };
}

/** A move with no button held is read; one dragging something reads nothing. */
function onpointermove(event: PointerEvent) {
  pointer.pointermove(event);
  if (!showCoordinates.on && !showMatches.on) return;
  frames.push(event.buttons === 0 ? pixelOf(event) : null);
}

function onpointerleave() {
  frames.cancel();
  hover = null;
}

/** Where the last primary press on the canvas began, in client pixels; `null` after a button's. */
let pinPress: Point | null = null;

/** A press records where it began, for `pinOnRelease`. */
function pinOnPress(event: PointerEvent) {
  const onButton = event.target instanceof Element && event.target.closest("button") !== null;
  pinPress =
    event.isPrimary && event.button === 0 && !onButton
      ? { x: event.clientX, y: event.clientY }
      : null;
}

/**
 * While "Show coordinates" is on, a click on the canvas (a primary press
 * released within the click distance) pins the timestamp of the hovered
 * line or map, read at the release itself (MeasureMaps that failed for
 * its block are asked again), and clears the pin anywhere else; a press on a button (the toolbars) does neither, and with
 * "Show coordinates" off a click pins nothing. While "Show matches" is on,
 * it pins the potential MatchStamp under it in the same way; without a table
 * it pins nothing.
 */
function pinOnRelease(event: PointerEvent) {
  const press = pinPress;
  pinPress = null;
  if (!(showCoordinates.on || showMatches.on) || press === null || !event.isPrimary) return;
  if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK_DISTANCE) return;
  const point = pixelOf(event);
  if (showMatches.on) {
    const pinnedStamp = showMatches.pinAt(point);
    if (pinnedStamp === undefined) return;
    announced = pinnedStamp.pin === null ? "" : "Pinned a MatchStamp";
    onmatchstamppin?.(pinnedStamp.pin);
    return;
  }
  const read = showCoordinates.pinAt(point);
  announced = read.announced;
  oncoordinatepin?.(read.pin, read.line);
}

/** The pointer's hover forgotten, with any frame waiting, and nothing announced. */
function forgetHover(): void {
  frames.cancel();
  hover = null;
  announced = "";
}

/** Turn "Show coordinates" on or off, "Show matches" off with it on; turned off, the pin is cleared. */
function setCoordinates(next: boolean): void {
  if (next === showCoordinates.on) return;
  showCoordinates.on = next;
  if (next) {
    setMatches(false);
    return;
  }
  forgetHover();
  oncoordinatepin?.(null, null);
}

/** Turn "Show matches" on or off, "Show coordinates" off with it on; turned off, the pin is cleared. */
function setMatches(next: boolean): void {
  if (next === showMatches.on) return;
  showMatches.on = next;
  if (next) {
    setCoordinates(false);
    onmatches?.(true);
    return;
  }
  forgetHover();
  onmatchstamppin?.(null);
  onmatches?.(false);
}

// Unmounted, the canvas leaves no frame waiting.
$effect(() => () => frames.cancel());

// --- Picking ---------------------------------------------------------------

/** The refusal of a press that picks nothing. */
const NOT_PICKABLE = "Pick a timeline or a region; Escape cancels.";

/** Whether the current press was taken by picking, so its release and click do nothing more. */
let picked = false;

/**
 * Pick what `pressed` hit: call `picking` with what `pickable` maps it to,
 * or say what can be picked (on the pane, the block itself and anything
 * else `pickable` maps to nothing).
 */
function pickAt(pressed: Pressed, pick: (address: Address) => void): void {
  const hit = hitAt(pressed, editing);
  const address =
    hit === null || pressed.node === undefined
      ? null
      : pickable(hit, pressed.node.data.block.manifest);
  if (address === null) onrefuse?.(NOT_PICKABLE);
  else pick(address);
}

/**
 * While picking, a primary press on a block or on the pane is taken before
 * anything inside sees it (`pickAt`), so it neither selects nor deselects.
 * Preventing the press keeps the mouse events that would start Svelte
 * Flow's drag, pan or marquee from following it. A press elsewhere (the
 * toolbars) acts as ever.
 */
function pickOnPress(event: PointerEvent): boolean {
  picked = false;
  if (picking === null || !event.isPrimary || event.button !== 0) return false;
  const pressed = pointer.pressedAt(event.target, { x: event.clientX, y: event.clientY });
  if (pressed.node === undefined && !pressed.pane) return false;
  event.preventDefault();
  event.stopPropagation();
  picked = true;
  pickAt(pressed, picking);
  return true;
}

/**
 * The click that ends a press taken by picking reaches nothing inside the
 * canvas; while picking, neither does any click on a block or the pane, so
 * Svelte Flow selects and deselects nothing.
 */
function onclickcapture(event: MouseEvent) {
  const taken = picked;
  picked = false;
  if (!taken && picking === null) return;
  const pressed = taken ? null : pointer.pressedAt(event.target);
  if (taken || pressed?.node !== undefined || pressed?.pane === true) event.stopPropagation();
}

/**
 * While picking, Enter or Space on the focused element of the canvas picks
 * it, as a press on it would (`pickAt`), and selects nothing.
 */
function pickOnKey(event: KeyboardEvent): boolean {
  if (picking === null) return false;
  const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
  if (!plain || (event.key !== "Enter" && event.key !== " ")) return false;
  pickAt(pointer.pressedAt(event.target), picking);
  return true;
}

/** A press records itself and gives the canvas the focus, unless the focus is already inside it. */
function onpointerdowncapture(event: PointerEvent) {
  if (pickOnPress(event)) return;
  if (inFlowPane(event)) return;
  pointer.pointerdowncapture(event);
  if (flowTarget !== null && pointer.pressedAt(event.target).node?.id === flowTarget.block) {
    if (flowPaneView?.pressCard(event) === true) {
      if (root !== undefined && !root.contains(document.activeElement)) focus();
      return;
    }
  }
  pinOnPress(event);
  if (root !== undefined && !root.contains(document.activeElement)) focus();
}

/** A release ends the canvas pointer's press and may pin a reading, before anything inside stops it. */
function onpointerupcapture(event: PointerEvent) {
  if (picked) return;
  pointer.pointerupcapture(event);
  pinOnRelease(event);
}

// --- Keys ------------------------------------------------------------------

/** The canvas as the key `event` acts on it. */
function keyContext(event: KeyboardEvent): KeyContext {
  return {
    view,
    selection,
    editing,
    rules,
    metrics,
    pane,
    granularity: granularity ?? view.settings.granularity,
    gapModes,
    toggleGapMode,
    gapEdge,
    chooseGapEdge: (edge) => (gapEdge = edge),
    editors: live.editing.length,
    select: (next) => (selection = next),
    dispatch,
    refuse: (message) => onrefuse?.(message),
    confirmDelete: (question) => confirmDelete?.(question) ?? Promise.resolve(question.remove),
    setMode: (next) => (mode = next),
    toggleLock: () => (locked = !locked),
    toggleCoordinates: () => setCoordinates(!showCoordinates.on),
    toggleMatches: () => setMatches(!showMatches.on),
    zoomIn: () => toolbar?.zoomIn(),
    zoomOut: () => toolbar?.zoomOut(),
    fit: () => toolbar?.fit(),
    abortGesture: () => gestures.abort(),
    done: () => store.done(),
    open: (target) => openEditor({ target, from: soleSelected() }),
    openable: () => openable(view, selection, (id) => nodes.byId.get(id)?.data.drawing, editing),
    // The focused block, reached by Tab, is selected as a click on its background would.
    pressed: () => pointer.pressedBy(event),
    onDrawing: root !== undefined && focusOnCanvas(root, event.target),
    drawingOf: (id) => nodes.byId.get(id)?.data.drawing,
    focusBlock,
  };
}

/** Moves the keyboard focus to the node of block `id`, unless it holds it. */
function focusBlock(id: string): void {
  const node = root?.querySelector<HTMLElement>(`.svelte-flow__node[data-id="${CSS.escape(id)}"]`);
  if (node !== null && node !== undefined && document.activeElement !== node) node.focus();
}

/**
 * The canvas library's texts about a block (`blockAriaLabels`): its help text says that Enter
 * opens it where editors open and that the arrow keys move it where blocks move.
 */
const ariaLabelConfig = $derived(
  blockAriaLabels(rules.open, rules.nudge || (editing === null && rules.arranged !== undefined)),
);

/**
 * The canvas keys, read before Svelte Flow sees them, so its own handling of
 * the same keys never applies a second time; only keys whose target lies in
 * the canvas are its own. Undo and redo are the page's.
 */
function onkeydowncapture(event: KeyboardEvent) {
  if (event.defaultPrevented || isTextInput(event.target)) return;
  if (picking !== null && event.key === "Escape") return;
  if (!within(root, event.target) || inArrowControl(event) || inFlowPane(event)) return;
  const before = selection;
  const editors = live.editing.length;
  if (!pickOnKey(event) && !handleKey(keyContext(event), event)) return;
  event.preventDefault();
  event.stopPropagation();
  if (selection !== before || live.editing.length !== editors) onkeyselect?.();
}
</script>

<svelte:window {onkeydowncapture} />

<!--
  The arranger is one tab stop with keys of its own, an ARIA application;
  Svelte counts that role as non-interactive, so its tab stop is allowed here.
-->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  class="tilie-canvas"
  role="application"
  aria-label="Arranger"
  tabindex="0"
  bind:this={root}
  data-reading={reading === null && matchHover === null ? undefined : ""}
  data-picking={picking === null ? undefined : ""}
  data-arranged={editing === null && arranged !== null ? "" : undefined}
  bind:clientWidth={null,
  (next) => {
    canvasWidth = next ?? 0;
    pane.measure(canvasWidth, canvasHeight);
    editorFocus.resized();
  }}
  bind:clientHeight={null,
  (next) => {
    canvasHeight = next ?? 0;
    pane.measure(canvasWidth, canvasHeight);
    editorFocus.resized();
  }}
  {@attach () => () => pane.release()}
  {onpointerdowncapture}
  {onpointerupcapture}
  {onclickcapture}
  ondblclick={(event) => {
    if (!inFlowPane(event)) pointer.dblclick(event);
  }}
  onpointermovecapture={onpointermove}
  onpointercancelcapture={pointer.pointercancel}
  {onpointerleave}
  {@attach shiftWheel((dx) => setViewport({ ...viewport, x: viewport.x + dx }))}
>
  {#await fontLoaded}
    <p class="tilie-font-state">Loading the fonts…</p>
  {:then}
    <SvelteFlow
      id={flowId}
      {ariaLabelConfig}
      bind:nodes={nodes.nodes}
      bind:viewport
      edges={[]}
      {nodeTypes}
      minZoom={0.05}
      maxZoom={256}
      {translateExtent}
      {...snapping}
      elevateNodesOnSelect={false}
      onlyRenderVisibleElements={Object.keys(view.blocks).length > CULLING_THRESHOLD}
      deleteKey={NO_KEYS}
      selectionKey="Shift"
      multiSelectionKey={NO_KEYS}
      paneClickDistance={CLICK_DISTANCE}
      selectionMode={SelectionMode.Full}
      selectionOnDrag={marquee}
      panOnDrag={!marquee}
      panOnScroll
      panOnScrollSpeed={PAN_SPEED}
      zoomOnScroll={false}
      zoomOnDoubleClick={false}
      zoomActivationKey={ZOOM_KEYS}
      nodesDraggable={(rules.move || (editing === null && rules.arranged !== undefined)) &&
        picking === null}
      nodesConnectable={false}
      proOptions={{ hideAttribution: true }}
      onnodeclick={pointer.nodeclick}
      onpaneclick={pointer.paneclick}
      onselectionend={pointer.selectionend}
      onmovestart={(event) => {
        if (event !== null) editorFocus.moved();
      }}
      onnodedragstart={(event) => {
        startBlockDrag(event);
        drag.start(event);
      }}
      onnodedrag={(event) => drag.drag(event)}
      onnodedragstop={(event) => {
        endBlockDrag();
        drag.stop(event);
      }}
    >
      {#if !moving && resizable !== undefined && resizableBounds !== undefined}
        {@const block = view.blocks[resizable.block]}
        {#if block !== undefined}
          <ResizeToolbar
            {block}
            box={resizable.box}
            {level}
            bounds={resizableBounds}
            zoom={viewport.zoom}
            locked={!rules.resize}
            bind:mode
          />
        {/if}
      {/if}
      {#if !moving && selectedGap !== null}
        <GapHandles
          node={selectedGap.node}
          address={selectedGap.element}
          zoom={viewport.zoom}
          granularity={granularity ?? view.settings.granularity}
          modes={gapModes}
          locked={!rules.resize}
          ontoggle={toggleGapMode}
          onlive={(next) => (gapDrag = next)}
        />
      {/if}
      {#if !moving}
        <RegionHandles
          {selection}
          nodes={nodes.byId}
          zoom={viewport.zoom}
          granularity={granularity ?? view.settings.granularity}
          locked={!rules.resize}
          onlive={(next) => (regionDrag = next)}
        />
      {/if}
      {#if flowTarget !== null && flowPane !== null && flowNode !== undefined}
        <FlowEditorPane
          bind:this={flowPaneView}
          pane={flowPane}
          target={flowTarget}
          session={flowSession}
          draft={flowDraft}
          block={flowNode.data.block}
          drawing={flowNode.data.drawing}
          origin={flowNode.position}
          {viewport}
          {canvasWidth}
          server={flows !== undefined}
          granularity={granularity ?? view.settings.granularity}
          step={positionStep(view.settings.grid)}
          reducedMotion={reducedMotion.current}
          slot={gestures}
          toCanvas={(client) => toolbar?.toCanvas(client)}
        />
      {/if}
      <SnapGuides {guides} zoom={viewport.zoom} />
      <CoordinateMarks marks={showCoordinates.marks} />
      <MatchOverlay layers={showMatches.layers} />
      <CanvasToolbar
        bind:this={toolbar}
        bind:locked
        bind:marquee
        bind:coordinates={() => showCoordinates.on, setCoordinates}
        bind:matches={() => showMatches.on, setMatches}
        lockable={rules.lock}
        arrange={arrangeMenu}
      />
      <!-- The help text of a block outside the open editor (`project` points it there). -->
      <div id={outsideEditorHelpId(flowId)} hidden>{OUTSIDE_EDITOR_HELP}</div>
    </SvelteFlow>
  {:catch error}
    <p class="tilie-font-state" role="status">
      The canvas cannot be shown: its fonts, DejaVu Sans and Noto Music, did not load ({error instanceof Error
        ? error.message
        : String(error)}).
    </p>
  {/await}
  {#if reading !== null && showCoordinates.flag !== null}
    <CoordinateFlag
      pin={reading.pin}
      hovered={reading.row}
      x={showCoordinates.flag.x}
      y={showCoordinates.flag.y}
      top={showCoordinates.flag.top}
      width={root?.clientWidth ?? 0}
    />
  {/if}
  {#if showMatches.flag !== null}
    <MatchFlag
      groups={showMatches.flag.groups}
      x={showMatches.flag.x}
      y={showMatches.flag.y}
      top={showMatches.flag.top}
      width={root?.clientWidth ?? 0}
    />
  {/if}
  {#if gapFlag !== null}
    <Flag
      kind="elision"
      label="Elision"
      x={gapFlag.x}
      y={gapFlag.y}
      top={gapFlag.top}
      width={root?.clientWidth ?? 0}
      footer={null}
    >
      <div class="tilie-coordinates-head" data-testid="elision-text">{gapFlag.text}</div>
    </Flag>
  {/if}
  {#if regionFlag !== null}
    <Flag
      kind="region"
      label="Region"
      x={regionFlag.x}
      y={regionFlag.y}
      top={regionFlag.top}
      width={root?.clientWidth ?? 0}
      footer={null}
    >
      <div class="tilie-coordinates-head" data-testid="region-text">{regionFlag.text}</div>
    </Flag>
  {/if}
  <p class="tilie-announced" data-testid="coordinate-pinned" role="status">{announced}</p>
</div>
{#if editorMenu !== null}
  <EditorMenu
    choices={editorMenu.choices}
    x={editorMenu.x}
    y={editorMenu.y}
    onchoose={(choice) => {
      if (rules.open) openEditor(choice);
    }}
    onclose={() => (editorMenu = null)}
  />
{/if}
