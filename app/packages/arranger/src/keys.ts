/**
 * The canvas's keys: one table of rows, each a match and what it does, read
 * in order; the first row that matches a key decides it. Every row asks the
 * canvas's rules (`rulesOf`) whether it may run, and nothing else.
 */

import type {
  Address,
  Command,
  DeleteQuestion,
  Editing,
  ElementAddress,
  Granularity,
  RemoveCommand,
  Selection,
  SetCommand,
  StyleCommand,
  View,
} from "@timetoalign/tilie-core";
import {
  addressParts,
  deleteQuestion,
  editedSelection,
  holdingOf,
  isCommandError,
  isElementAddress,
  NOTHING_SELECTED,
  removeCommand,
  resolveAddress,
  sameAddress,
  selectedBand,
  selectionOf,
  shownBlocksInOrder,
  type ZOrderAction,
  zOrderCommand,
} from "@timetoalign/tilie-core";
import { arrangementInEffect } from "@timetoalign/tilie-core/drawing";
import type { Arranged, GapEdge, GapModes, PaneSource } from "@timetoalign/tilie-layout";
import {
  blockIndexCommand,
  gapCommand,
  gapStep,
  isDefaultGap,
  isGap,
  itemArrangementCommand,
  piecesOf,
  rowRefusal,
  shownColumns,
  shownItemOrder,
  steppedItems,
  steppedOrder,
  subjectOf,
} from "@timetoalign/tilie-layout";
import type { DrawingOf, LevelRules, ResizeMode } from "@timetoalign/tilie-writers";
import {
  containerOf,
  drawingOf,
  heldBy,
  nudgeCommand,
  siblingsOf,
} from "@timetoalign/tilie-writers";
import type { FontMetrics } from "@timetoalign/timetoshare";
import type { BandDirection } from "./bands.ts";
import { bandStepCommand } from "./bands.ts";

/**
 * Whether `address` names cards that are ancestor cards alone (`docs/drawing.md` in TimeToShare,
 * section 8.8): the card address of a root drawn in no card of its own.
 */
function namesAncestorCards(view: View, address: Address): boolean {
  const resolved = resolveAddress(view, address);
  return (
    !isCommandError(resolved) &&
    resolved.kind === "card" &&
    resolved.cards.every((card) => holdingOf(card) === "ancestor")
  );
}

/** Arrow keys move by one grid step; with Shift by this many. */
export const LARGE_STEP = 8;

/** What a key acts on and through: the canvas at the moment the key is pressed. */
export interface KeyContext {
  readonly view: View;
  readonly selection: Selection;
  readonly editing: Editing | null;
  /** The canvas's rules now (`rulesOf`). */
  readonly rules: LevelRules;
  readonly metrics: FontMetrics;
  /** The pane the canvas's drawings are fitted to (`Pane.view`). */
  readonly pane: PaneSource | undefined;
  /** How finely a key moving an elision's edge picks its value: the canvas's granularity. */
  readonly granularity: Granularity;
  /** What a selected elision's handles and arrows change (the gap mode menu's toggles). */
  readonly gapModes: GapModes;
  /** Presses or releases one of the gap modes; releasing the last pressed one does nothing. */
  toggleGapMode(mode: keyof GapModes): void;
  /** The edge of a selected elision the arrows move: `[` chooses the start, `]` the end. */
  readonly gapEdge: GapEdge;
  chooseGapEdge(edge: GapEdge): void;
  /** How many editors are open: Escape closes the innermost. */
  readonly editors: number;
  select(next: Selection): void;
  /** Runs a command; whether the store accepted it (a refusal is reported to the canvas's host). */
  dispatch(command: Command): boolean;
  /** Reports a refusal that no command produced to the canvas's host. */
  refuse(message: string): void;
  /** Asks what a deletion taking virtual timelines along does (`deleteQuestion`): the command chosen, or null. */
  confirmDelete(
    question: DeleteQuestion,
  ): Promise<RemoveCommand | SetCommand | StyleCommand | null>;
  setMode(mode: ResizeMode): void;
  toggleLock(): void;
  /** Turns "Show coordinates" on or off. */
  toggleCoordinates(): void;
  /** Turns "Show matches" on or off. */
  toggleMatches(): void;
  zoomIn(): void;
  zoomOut(): void;
  fit(): void;
  /** Ends a gesture in progress (`GestureSlot.abort`); whether there was one. */
  abortGesture(): boolean;
  /** Closes the innermost editor. */
  done(): void;
  /** Opens the editor of `target`; whether it opened, a refusal reported. */
  open(target: Address): boolean;
  /** The editor Enter opens (`openable`); `null` when the selection opens none. */
  openable(): Address | null;
  /** What a press on the focused element (the key's target) selects, as a click would. */
  pressed(): Selection | null;
  /**
   * Whether the keyboard focus lies on the canvas's drawing (`focusOnCanvas`): its own tab stop
   * or a block, never a control inside the canvas.
   */
  readonly onDrawing: boolean;
  /** The drawing a shown block's node draws; `undefined` for a block not shown. */
  readonly drawingOf: DrawingOf;
  /** Moves the keyboard focus to the node of block `block`. */
  focusBlock(block: string): void;
}

/** One row of the key table. */
export interface KeyRow {
  /** The keys the row takes, in `aria-keyshortcuts` form: combinations separated by spaces. */
  readonly keys: string;
  /** What the row does, in a few words, as the list of shortcuts shows it. */
  readonly description: string;
  match(event: KeyboardEvent): boolean;
  /** Act; whether the key was the canvas's (it is then taken from the page). */
  run(context: KeyContext, event: KeyboardEvent): boolean;
}

const ARROWS: { readonly [key: string]: readonly [number, number] } = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const MODE_KEYS: { readonly [key: string]: ResizeMode } = { 1: "scale", 2: "box", 3: "stretch" };

/** The keys of the gap mode menu, read on a selected elision before the resize modes. */
const GAP_MODE_KEYS: { readonly [key: string]: keyof GapModes } = { 1: "coordinates", 2: "width" };

/** The keys choosing a selected elision's edge, by the character typed (`event.key`). */
const GAP_EDGE_KEYS: { readonly [key: string]: GapEdge } = { "[": "start", "]": "end" };

const Z_ORDER: { readonly [code: string]: readonly [ZOrderAction, ZOrderAction] } = {
  BracketRight: ["forward", "front"],
  BracketLeft: ["backward", "back"],
};

const command = (event: KeyboardEvent) => event.ctrlKey || event.metaKey;
const plain = (event: KeyboardEvent) => !command(event);

/** The ids of the selected blocks, without element addresses. */
function selectedBlocks({ view, selection }: KeyContext): string[] {
  return [...selection.values()].flatMap((address) =>
    address.block !== undefined &&
    !isElementAddress(address) &&
    Object.hasOwn(view.blocks, address.block)
      ? [address.block]
      : [],
  );
}

/** The one selected address, when it is an elision's gap, with its block's drawing. */
function selectedGap(context: KeyContext) {
  if (context.selection.size !== 1) return null;
  const [address] = context.selection.values();
  if (address === undefined) return null;
  const { block: id, element } = addressParts(address);
  const block = context.view.blocks[id];
  if (block === undefined || element === null || !isGap(block.manifest, element)) return null;
  const drawing = drawingOf(
    block,
    context.view.graphical,
    context.metrics,
    undefined,
    context.pane,
  );
  return { block, drawing, element };
}

/**
 * Left or Right on the one selected stored elision: its chosen edge (`[`
 * the start, `]` the end; the other where its pieces show only that one)
 * moves one grid step under the canvas's gap modes (`gapStep`), one `set`.
 * `null` when no elision is selected; a default or carried gap takes the
 * key and changes nothing.
 */
function gapArrow(context: KeyContext, event: KeyboardEvent): boolean | null {
  const gap = selectedGap(context);
  if (gap === null) return null;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return true;
  if (!context.rules.resize) return true;
  const { block, drawing, element } = gap;
  const { manifest } = block;
  const subjects = piecesOf(drawing, element).flatMap((piece) => {
    const subject = subjectOf(manifest, drawing, piece);
    return subject === null || subject.edges.length === 0 ? [] : [subject];
  });
  const chosen = context.gapEdge;
  const subject = subjects.find(({ edges }) => edges.includes(chosen)) ?? subjects[0];
  const edge = subject?.edges.includes(chosen) ? chosen : subject?.edges[0];
  if (subject === undefined || edge === undefined) return true;
  const direction = event.key === "ArrowLeft" ? -1 : 1;
  const step = context.view.settings.grid.size;
  const gapContext = { block: block.id, manifest, drawing, granularity: context.granularity };
  const change = gapStep(gapContext, subject, edge, direction, step, context.gapModes);
  const command = change === null ? null : gapCommand(context.view, block.id, subject, change);
  if (command !== null) context.dispatch(command);
  return true;
}

/**
 * How many places an arrow moves a content of an arrangement: along it,
 * Up and Down one place in a column, Left and Right in a row, and in a
 * matrix Left and Right one place in its row, Up and Down one row (the
 * number of columns); 0 for an arrow across a column or a row.
 */
export function arrangedStep(arranged: Arranged, key: string): number {
  const back = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  const vertical = key === "ArrowUp" || key === "ArrowDown";
  switch (arranged.direction) {
    case "vertical":
      return vertical ? back : 0;
    case "horizontal":
      return vertical ? 0 : back;
    case "matrix":
      return vertical ? back * arranged.columns : back;
  }
}

/**
 * The item of the edited block the one selected address names (a group's
 * frame, an ungrouped root or its card), with its block; `null` otherwise.
 */
function selectedItem(context: KeyContext) {
  if (context.selection.size !== 1 || context.editing === null) return null;
  const [address] = context.selection.values();
  if (address === undefined) return null;
  const { block: id, element } = addressParts(address);
  const block = context.view.blocks[id];
  if (block === undefined || element === null || element.id === undefined) return null;
  if (element.facet !== undefined) return null;
  if (element.part !== undefined && (element.part.length !== 1 || element.part[0] !== "card")) {
    return null;
  }
  return shownItemOrder(block).includes(element.id) ? { block, item: element.id } : null;
}

/**
 * How an arrow moves an item of an arranged block drawn `direction` (its
 * columns as drawn, `shownColumns`): along the columns, Left and Right side
 * by side, Up and Down one under another, it moves an item alone in its
 * column one column; across them, Up and Down side by side, and along them
 * one under another for an item sharing its column, one place within its
 * column. `step` 0 where the arrow moves nothing.
 */
export function itemStep(
  direction: Arranged["direction"],
  key: string,
  shared: boolean,
): { readonly step: number; readonly within: boolean } {
  const back = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  const vertical = key === "ArrowUp" || key === "ArrowDown";
  if (direction === "horizontal") {
    return vertical === shared ? { step: back, within: shared } : { step: 0, within: false };
  }
  return vertical ? { step: back, within: shared } : { step: 0, within: false };
}

/**
 * An arrow on an arranged level (`rules.arranged`): the one selected block on
 * the arranger moves `arrangedStep` places along the arrangement (a block's
 * places are those of the shown blocks: a hidden one takes none), one `set`
 * of its new `index`; the one selected item in the bundle editor moves as
 * `itemStep` says through the columns as drawn (`steppedItems`), one `set` of
 * its block's arrangement's order. Nothing beyond the first or the last
 * place, and an item never leaves its column. Side by side, an order the
 * rules refuse (`rowRefusal`) is refused with its reason. `null` where the
 * level is not arranged or nothing it arranges is selected.
 */
function arrangedArrow(context: KeyContext, event: KeyboardEvent): boolean | null {
  const { arranged } = context.rules;
  if (arranged === undefined) return null;
  if (context.editing === null) {
    const step = arrangedStep(arranged, event.key);
    const ids = selectedBlocks(context);
    const [id] = ids;
    if (id === undefined) return null;
    if (ids.length > 1) return true;
    const order = shownBlocksInOrder(context.view).map((block) => block.id);
    const next = steppedOrder(order, id, step);
    const moved = next === null ? null : blockIndexCommand(context.view, next, id);
    if (moved !== null) context.dispatch(moved);
    return true;
  }
  const selected = selectedItem(context);
  if (selected === null) return null;
  const { block, item } = selected;
  const columns = shownColumns(block);
  const shared = (columns.find((column) => column.includes(item))?.length ?? 1) > 1;
  const { step, within } = itemStep(arranged.direction, event.key, shared);
  const next = steppedItems(columns, item, step, within);
  const direction = arrangementInEffect(block.manifest, block.arrangement)?.direction;
  if (next === null || direction === undefined) return true;
  const refused =
    arranged.direction === "horizontal" ? rowRefusal(block.manifest, next, item) : null;
  if (refused !== null) {
    context.refuse(refused);
    return true;
  }
  const moved = itemArrangementCommand(block, { direction, order: next });
  if (moved !== null) context.dispatch(moved);
  return true;
}

/**
 * The refusal of Delete on a derived elision, naming the two controls that
 * store them: Custom, which also serves a card whose mode is stated
 * Proportional (Automatic already unticked), and the Automatic switch.
 */
const AUTOMATIC_REFUSAL =
  "Automatic elisions are not deleted one by one: switch the card to Custom (or untick Automatic) in the Elisions tab to keep them as stored elisions, then delete them.";

/** The refusal of Delete on a gap the arrangement cuts in a root drawn once (drawing.md section 8.8). */
const CUT_REFUSAL =
  "The arrangement cuts this root between the groups that share it: its gaps follow the groups and are not deleted.";

/**
 * Whether every gap the drawing draws at the default-gap address `element`
 * of block `id` is one the arrangement cuts in a root drawn once (layout's
 * exposure origin `arrangement`).
 */
function cutOnly(context: KeyContext, id: string, element: ElementAddress): boolean {
  const block = context.view.blocks[id];
  if (block === undefined) return false;
  const drawing = drawingOf(
    block,
    context.view.graphical,
    context.metrics,
    undefined,
    context.pane,
  );
  const pieces = piecesOf(drawing, element);
  return pieces.length > 0 && pieces.every((piece) => piece.gap.origin === "arrangement");
}

/**
 * Delete on default gaps (`{id: T, part: ["elision"]}`): an automatic
 * elision is never deleted on its own; the Elisions tab's Automatic switch
 * keeps a card's derived elisions as stored elisions, which are. Refused,
 * naming the switch, or, where every selected one is a gap the arrangement
 * cuts in a root drawn once, which no switch stores, saying so. `null` when
 * the selection holds none.
 */
function deleteDefaultGaps(context: KeyContext): boolean | null {
  const defaults = [...context.selection.values()].flatMap((address) => {
    const { block, element } = addressParts(address);
    return element !== null && isDefaultGap(element) ? [{ block, element }] : [];
  });
  if (defaults.length === 0) return null;
  const cuts = defaults.every(({ block, element }) => cutOnly(context, block, element));
  context.refuse(cuts ? CUT_REFUSAL : AUTOMATIC_REFUSAL);
  return true;
}

/** The one selected address; `null` for none or several. */
function soleOf(selection: Selection): Address | null {
  const [address, ...others] = selection.values();
  return address !== undefined && others.length === 0 ? address : null;
}

/** The address the innermost open editor selects on opening (`editedSelection`); `null` on the arranger. */
function editedOf({ view, editing }: KeyContext): Address | null {
  if (editing === null) return null;
  const [edited] = editedSelection(view, editing).values();
  return edited ?? null;
}

/** Selects `address` alone and moves the keyboard focus to its block. */
function selectAndFocus(context: KeyContext, address: Address): void {
  context.select(selectionOf([address]));
  if (address.block !== undefined) context.focusBlock(address.block);
}

/**
 * Tab or Shift+Tab: the one selected element's next or previous sibling in drawing order
 * (`siblingsOf`) is selected and its block takes the keyboard focus. Where none applies (nothing
 * or several selected, the last or first sibling, the edited element, the focus off the
 * drawing) the key is left to the browser, which moves the focus on: the siblings never wrap.
 */
function stepSibling(context: KeyContext, back: boolean): boolean {
  const sole = soleOf(context.selection);
  if (!context.onDrawing || sole === null) return false;
  const siblings = siblingsOf(
    context.view,
    sole,
    context.drawingOf,
    context.editing,
    context.metrics,
  );
  if (siblings === null) return false;
  const index = siblings.findIndex((sibling) => sameAddress(sibling, sole));
  const next = siblings[index + (back ? -1 : 1)];
  if (index < 0 || next === undefined) return false;
  selectAndFocus(context, next);
  return true;
}

/**
 * Enter on one selected element: the editor a double-click on it opens is opened unless it is
 * open, and the first element it holds in drawing order (`heldBy`) is selected; an element that
 * holds none keeps the selection, as does an editor that refuses to open. In an editor with
 * nothing selected Enter goes into the edited element. `null` where neither applies and where the focus is off the drawing (a button in the
 * canvas keeps its own Enter): Enter then selects the focused block, as Space does.
 */
function goInto(context: KeyContext): boolean | null {
  if (!context.onDrawing) return null;
  const sole =
    soleOf(context.selection) ?? (context.selection.size === 0 ? editedOf(context) : null);
  if (sole === null) return null;
  const target = context.openable();
  if (target !== null) {
    if (!context.rules.open) return null;
    if (!context.open(target)) return true;
  }
  // `context.editing` is the editor open when the key was pressed, not the one just opened: the
  // context is read once per key. It holds the same elements under either. The editors Enter
  // opens are a bundle editor on a block (its items), a group editor on a frame (its member
  // cards, one box each), a timeline editor on a card (its bands) and a children editor on a
  // children band (that band's elements): none of these reads the editor, except a card shared
  // by two frames, which the group editor open before picks in its own frame and the timeline
  // editor after leaves to its timeline (`heldBy`), both giving the timeline's bands.
  const [first] = heldBy(context.view, sole, context.drawingOf, context.editing, context.metrics);
  if (first !== undefined) selectAndFocus(context, first);
  return true;
}

/**
 * Shift+Enter: the container of the one selected element (`containerOf`) is selected; where it
 * is the innermost editor's edited element, where that element is selected or where nothing is
 * selected in an editor, the innermost editor closes as Done and its edited element is selected.
 * Where the selection has no container (a block on the arranger, no selection on the arranger,
 * several selected, an element the walk does not reach) the key is taken and nothing changes, so
 * that Svelte Flow, whose selection keys include Enter with Shift held, never selects the focused
 * node beside the selection.
 */
function goUp(context: KeyContext): boolean {
  if (!context.onDrawing) return false;
  const sole = soleOf(context.selection);
  const edited = editedOf(context);
  const container =
    sole === null
      ? null
      : containerOf(context.view, sole, context.drawingOf, context.editing, context.metrics);
  const leaves =
    edited !== null &&
    (context.selection.size === 0 ||
      (sole !== null && sameAddress(sole, edited)) ||
      (container !== null && sameAddress(container, edited)));
  if (leaves && edited !== null) {
    context.done();
    selectAndFocus(context, edited);
    return true;
  }
  if (container !== null) selectAndFocus(context, container);
  return true;
}

/** The key table, in the order the rows are read. */
export const KEYS: readonly KeyRow[] = [
  {
    keys: "Control+ArrowUp Control+ArrowDown Meta+ArrowUp Meta+ArrowDown",
    description: "Move the selected band one step up or down",
    // Ctrl/Cmd+Up/Down is the band's whenever a band is selected: it steps exactly one.
    match: (event) => command(event) && (event.key === "ArrowUp" || event.key === "ArrowDown"),
    run(context, event) {
      const bands = [...context.selection.values()].filter(
        (address) => selectedBand(context.view, address) !== null,
      );
      if (bands.length === 0) return false;
      const [address] = bands;
      if (bands.length === 1 && address !== undefined && context.rules.bands) {
        const direction: BandDirection = event.key === "ArrowUp" ? "up" : "down";
        const step = bandStepCommand(
          context.view,
          address,
          direction,
          context.editing,
          context.metrics,
          context.pane,
        );
        if (step !== null) context.dispatch(step);
      }
      return true;
    },
  },
  {
    keys: "Control+] Control+[ Control+Shift+] Control+Shift+[ Meta+] Meta+[ Meta+Shift+] Meta+Shift+[",
    description:
      "Bring the selected blocks forward or send them backward; with Shift, to the front or the back",
    // Raising and lowering reorders blocks.
    match: (event) => command(event) && Object.hasOwn(Z_ORDER, event.code),
    run(context, event) {
      const actions = Z_ORDER[event.code];
      if (actions === undefined || !context.rules.order) return false;
      const raised = zOrderCommand(
        context.view,
        selectedBlocks(context),
        actions[event.shiftKey ? 1 : 0],
      );
      if (raised !== null) context.dispatch(raised);
      return true;
    },
  },
  {
    keys: "ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown",
    description: `Nudge the selected blocks one grid step, with Shift ${LARGE_STEP}; move a selected elision's chosen edge, or the selected block or item of an arrangement one place`,
    // The arrows nudge the selected blocks where the level nudges: on the arranger. On the one
    // selected elision, Left and Right move its chosen edge under the gap modes; on an arranged
    // level they move the selected block or item to another place of the arrangement.
    match: (event) => plain(event) && Object.hasOwn(ARROWS, event.key),
    run(context, event) {
      const moved = gapArrow(context, event) ?? arrangedArrow(context, event);
      if (moved !== null) return moved;
      const ids = selectedBlocks(context);
      const arrow = ARROWS[event.key];
      if (ids.length === 0 || arrow === undefined || !context.rules.nudge) return false;
      const step = event.shiftKey ? LARGE_STEP : 1;
      const [dx, dy] = arrow;
      const nudged = nudgeCommand(
        context.view,
        ids,
        dx * step,
        dy * step,
        context.metrics,
        context.pane,
      );
      if (nudged !== null) context.dispatch(nudged);
      return true;
    },
  },
  {
    keys: "1 2 3",
    description:
      "Choose the resize mode Scale, Box or Stretch; on a selected elision, 1 and 2 press or release Coordinates and Width",
    // A locked or read-only canvas offers no resize, so its mode is not chosen either. On a
    // selected elision `1` and `2` press or release the gap modes Coordinates and Width instead.
    match: (event) => plain(event) && Object.hasOwn(MODE_KEYS, event.key),
    run(context, event) {
      const gapMode = GAP_MODE_KEYS[event.key];
      if (selectedGap(context) !== null) {
        if (gapMode === undefined) return true;
        if (context.rules.resize) context.toggleGapMode(gapMode);
        return true;
      }
      const chosen = MODE_KEYS[event.key];
      if (chosen === undefined || !context.rules.resize) return false;
      context.setMode(chosen);
      return true;
    },
  },
  {
    keys: "Delete Backspace",
    description: "Delete the selection",
    match: (event) => plain(event) && (event.key === "Delete" || event.key === "Backspace"),
    run(context) {
      if (context.selection.size === 0 || !context.rules.remove) return false;
      const defaults = deleteDefaultGaps(context);
      if (defaults !== null) return defaults;
      // An ancestor card stands for no element of its own: Delete leaves it, and its root, alone.
      const selection = selectionOf(
        [...context.selection.values()].filter(
          (address) => !namesAncestorCards(context.view, address),
        ),
      );
      if (selection.size === 0) return true;
      const removed = removeCommand(context.view, selection, context.editing);
      if ("refused" in removed) {
        context.refuse(removed.refused);
        return true;
      }
      const question = removed.type === "remove" ? deleteQuestion(context.view, removed) : null;
      if (question === null) {
        if (context.dispatch(removed)) context.select(NOTHING_SELECTED);
        return true;
      }
      void context.confirmDelete(question).then((chosen) => {
        if (chosen !== null && context.dispatch(chosen)) context.select(NOTHING_SELECTED);
      });
      return true;
    },
  },
  {
    keys: "[ ]",
    description: "Choose the start or the end of the selected elision for the arrows",
    // `[` and `]` (the characters typed, whatever the layout) choose the edge of a selected
    // elision the arrows move: the start and the end.
    match: (event) => plain(event) && Object.hasOwn(GAP_EDGE_KEYS, event.key),
    run(context, event) {
      const edge = GAP_EDGE_KEYS[event.key];
      if (edge === undefined || selectedGap(context) === null) return false;
      context.chooseGapEdge(edge);
      return true;
    },
  },
  {
    keys: "Tab Shift+Tab",
    description: "Select the next or previous sibling of the selected element",
    match: (event) => plain(event) && event.key === "Tab",
    run: (context, event) => stepSibling(context, event.shiftKey),
  },
  {
    keys: "Shift+Enter",
    description: "Go up to the container of the selected element, or leave the editor as Done",
    match: (event) => plain(event) && event.shiftKey && event.key === "Enter",
    run: (context) => goUp(context),
  },
  {
    keys: "Enter Space",
    description:
      "Go into the selected element: open its editor and select the first element it holds (Enter), or select the focused block",
    // Enter goes into the single selected element; else, like Space, it selects the focused
    // block as a click on its background would.
    match: (event) => plain(event) && (event.key === "Enter" || event.key === " "),
    run(context, event) {
      const entered = event.key === "Enter" ? goInto(context) : null;
      if (entered !== null) return entered;
      const next = context.pressed();
      if (next === null) return false;
      context.select(next);
      return true;
    },
  },
  {
    keys: "Plus - 0",
    description: "Zoom in, zoom out, fit the blocks to the view",
    match: (event) => plain(event) && (event.key === "+" || event.key === "-" || event.key === "0"),
    run(context, event) {
      if (event.key === "+") context.zoomIn();
      else if (event.key === "-") context.zoomOut();
      else if (Object.keys(context.view.blocks).length > 0) context.fit();
      return true;
    },
  },
  {
    keys: "L",
    description: "Lock or unlock the canvas",
    match: (event) => plain(event) && (event.key === "l" || event.key === "L"),
    run(context) {
      if (!context.rules.lock) return false;
      context.toggleLock();
      return true;
    },
  },
  {
    keys: "C",
    description: "Turn Show coordinates on or off",
    // "Show coordinates" is the viewer's own, on any canvas, read-only included.
    match: (event) => plain(event) && (event.key === "c" || event.key === "C"),
    run(context) {
      context.toggleCoordinates();
      return true;
    },
  },
  {
    keys: "M",
    description: "Turn Show matches on or off",
    // "Show matches" is the viewer's own too, on any canvas; it and "Show coordinates" take turns.
    match: (event) => plain(event) && (event.key === "m" || event.key === "M"),
    run(context) {
      context.toggleMatches();
      return true;
    },
  },
  {
    keys: "Escape",
    description: "End a gesture, clear the selection, or close the innermost editor",
    // Escape first ends a gesture in progress, then clears the selection, then closes the
    // innermost editor. It also hides a cut name's shown flag (`hidesNameFlag`), which each
    // block node reads of the same key, so hiding a flag never takes the key from this row.
    match: (event) => plain(event) && event.key === "Escape",
    run(context) {
      if (context.abortGesture()) return true;
      if (context.selection.size > 0) context.select(NOTHING_SELECTED);
      else if (context.editors > 0) context.done();
      return true;
    },
  },
];

/** Run the row a key matches; `false` when the key means nothing on the canvas. */
export function handleKey(context: KeyContext, event: KeyboardEvent): boolean {
  if (event.altKey) return false;
  return KEYS.find((row) => row.match(event))?.run(context, event) ?? false;
}

/** How a key of an `aria-keyshortcuts` combination is written, the same on every platform. */
const KEY_NAMES: { readonly [key: string]: string } = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Plus: "+",
  Escape: "Esc",
};

/** How a Mac's keyboard names a key that other keyboards name by its `aria-keyshortcuts` name. */
const MAC_KEY_NAMES: { readonly [key: string]: string } = {
  Enter: "↩",
  Delete: "⌦",
  Backspace: "⌫",
};

/** The modifiers in the order a label writes them: a Mac's symbol, and elsewhere its name. */
const MODIFIERS = [
  ["Control", "⌃", "Ctrl+"],
  ["Alt", "⌥", "Alt+"],
  ["Shift", "⇧", "Shift+"],
  ["Meta", "⌘", ""],
] as const;

/**
 * The labels of the combinations `keys` names (`aria-keyshortcuts` form)
 * that the platform takes, in their order: on a Mac (`mac`) a combination
 * holding Control is left out where the same one with Meta in its place is
 * named, and the modifiers are written as symbols (`⇧⌘Z`); elsewhere a
 * combination holding Meta is left out, and the modifiers are written by
 * name (`Ctrl+Shift+Z`).
 */
export function keyLabels(keys: string, mac: boolean): string[] {
  const combinations = keys.split(" ").filter((combination) => combination !== "");
  const named = new Set(combinations);
  return combinations.flatMap((combination) => {
    const parts = combination.split("+");
    const key = parts.at(-1) ?? "";
    const held = new Set(parts.slice(0, -1));
    if (!mac && held.has("Meta")) return [];
    if (mac && held.has("Control") && named.has(combination.replace("Control", "Meta"))) return [];
    const modifiers = MODIFIERS.filter(([modifier]) => held.has(modifier))
      .map(([, symbol, name]) => (mac ? symbol : name))
      .join("");
    const name =
      (mac ? MAC_KEY_NAMES[key] : undefined) ??
      KEY_NAMES[key] ??
      (key.length === 1 ? key.toUpperCase() : key);
    return [`${modifiers}${name}`];
  });
}

/** Whether `target` takes typed text: a text field, a list box or an editable element. */
export function isTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** Whether `target` lies in `root` (or is it). */
export function within(root: Element | undefined, target: EventTarget | null): boolean {
  return root !== undefined && target instanceof Node && root.contains(target);
}

/**
 * Whether the keyboard focus, on `target`, is on the canvas `root`'s drawing: on the canvas's
 * own tab stop (`root` itself) or on a block's node, never on a control inside the canvas (a
 * button, a radio group, a menu, the flow pane), which draws nothing selected.
 */
export function focusOnCanvas(root: Element, target: EventTarget | null): boolean {
  if (target === root) return true;
  return within(root, target) && target instanceof Element && target.matches(".svelte-flow__node");
}

/**
 * Whether the focus on `target` is on the canvas `root`'s drawing (`focusOnCanvas`) and the
 * browser reads it as keyboard focus (`target` matches `:focus-visible`), as a click focusing
 * the canvas is not.
 */
export function keyboardFocusOnCanvas(root: Element, target: EventTarget | null): boolean {
  return (
    focusOnCanvas(root, target) && target instanceof Element && target.matches(":focus-visible")
  );
}

/**
 * Whether `event` hides a cut name's shown flag on the canvas `root`: Escape without a
 * modifier, the focus on the canvas's drawing (`focusOnCanvas`) or anywhere else but a text
 * field or an open dialog, whose Escape is their own. The flag shown while the focus is off the
 * drawing is the hovered name's. The key is read, never taken: whatever else Escape does where
 * the focus is (the key table's Escape row on the canvas) it still does.
 */
export function hidesNameFlag(root: Element, event: KeyboardEvent): boolean {
  if (event.key !== "Escape" || !plain(event) || event.altKey) return false;
  const target = event.target;
  if (focusOnCanvas(root, target)) return true;
  if (isTextInput(target)) return false;
  return !(
    target instanceof Element &&
    target.closest('dialog[open], [role="dialog"], [role="alertdialog"]') !== null
  );
}

/**
 * Whether arrows, Home and End belong to a control the target lies in that reads them itself:
 * a toolbar, moving between its buttons, or a radio group, choosing another of its radios.
 */
export function inArrowControl(event: KeyboardEvent): boolean {
  if (
    !(event.target instanceof Element) ||
    event.target.closest('[role="toolbar"], [role="radiogroup"]') === null
  ) {
    return false;
  }
  return event.key.startsWith("Arrow") || event.key === "Home" || event.key === "End";
}
