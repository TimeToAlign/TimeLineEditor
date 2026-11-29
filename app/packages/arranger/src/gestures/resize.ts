/** Resizing a block, a frame or a card by one of the resize toolbar's handles. */

import type { Block, SetCommand, View } from "@timetoalign/tilie-core";
import type { DrawnBox } from "@timetoalign/tilie-layout";
import type { Level } from "../containers.ts";
import type { Viewport } from "../focus.ts";
import type { GestureStrategy, Point } from "../gesture.ts";
import { itemResizeCommand, itemResizeValues } from "../items.ts";
import type { Rect } from "../marquee.ts";
import type { NodeActions } from "../nodeActions.ts";
import type { Delta, Handle, ResizeMode } from "../resize.ts";
import { ResizeMemo, resize, resizeCommand, SIDES } from "../resize.ts";
import { previewCommand, previewMotion } from "./host.ts";

/** The resize toolbar's side of a resize. */
export interface ResizeHost {
  readonly actions: NodeActions;
  /** The block resized, as stored, and the box of its drawing resized: its own box, a frame or a card. */
  target(): { readonly block: Block; readonly box: DrawnBox };
  /** The level the resize is made at. */
  level(): Level;
  /** The mode the toolbar shows; `undefined` where it offers none. */
  mode(): ResizeMode | undefined;
  /** Whether the toolbar takes no resize: the canvas is locked or read-only. */
  locked(): boolean;
  viewport(): Viewport;
  /** The resized box on the canvas as shown, in canvas units: at the pointer while a resize moves. */
  bounds(): Rect;
  /** The element of the resized block's node, as Svelte Flow shows it; `null` where none is. */
  element(): HTMLElement | null;
  /**
   * Pan the canvas at Svelte Flow's auto-pan speed when the client point
   * `screen` lies in the pane's edge band; whether it panned.
   */
  autoPan(screen: Point): Promise<boolean>;
}

/** What a press on a handle holds. */
export interface ResizePress {
  /** The view as stored at the press, which the command is built on. */
  readonly view: View;
  readonly block: Block;
  readonly box: DrawnBox;
  readonly level: Level;
  readonly mode: ResizeMode;
  /** The resized box on the canvas at the press. */
  readonly bounds: Rect;
  /** The pointer's client point at the press, and the viewport's pan then. */
  readonly screen: Point;
  readonly pan: Point;
  /** The pointer's last client point, which the auto-pan reads again after each pan. */
  last: Point;
  /** The animation frame of the auto-pan, while the resize is under way. */
  frame: number | null;
  /** The pointer's latest travel, which the next frame shows; `null` before the first. */
  delta: Delta | null;
  /** The animation frame that shows `delta`, while one is requested. */
  shown: number | null;
  /** The timer that lays `delta` out exactly once the pointer rests. */
  rest: ReturnType<typeof setTimeout> | null;
  /**
   * The view of the last exact preview, the travel it shows and the resized
   * box's bounds there: the view at the press, with no travel, before the
   * pointer has first rested.
   */
  exact: { readonly view: View; readonly delta: Delta | null; readonly bounds: Rect };
  /**
   * The node element a motion has moved and, in Box mode, its content
   * scaled back; `null` while none is.
   */
  moved: { readonly element: HTMLElement; readonly content: HTMLElement | null } | null;
  /** What each rest's command keeps for the next and for the release (`ResizeMemo`). */
  readonly memo: ResizeMemo;
}

/** How long, in milliseconds, the pointer rests before a resize is shown exactly. */
export const REST = 120;

/** The factor that takes `from` to `to`; 1 from nothing. */
const ratio = (to: number, from: number): number => (from > 0 ? to / from : 1);

/** Whether two travels are the same. */
const sameDelta = (left: Delta | null, right: Delta | null): boolean =>
  left === right ||
  (left !== null && right !== null && left.dx === right.dx && left.dy === right.dy);

/**
 * Where the pointer puts the box of `press` after `delta`: its dragged
 * edges moved by the travel, the opposite ones kept; in Scale mode the
 * larger of the two axis ratios applied to both sides, from the opposite
 * corner. No side becomes negative.
 */
export function motionBounds(
  bounds: Rect,
  mode: ResizeMode,
  handle: Handle,
  { dx, dy }: Delta,
): Rect {
  const [sx, sy] = SIDES[handle];
  const right = bounds.x + bounds.width;
  const bottom = bounds.y + bounds.height;
  let width = Math.max(0, bounds.width + sx * dx);
  let height = Math.max(0, bounds.height + sy * dy);
  if (mode === "scale") {
    const ratio = Math.max(
      bounds.width > 0 ? width / bounds.width : 0,
      bounds.height > 0 ? height / bounds.height : 0,
    );
    width = bounds.width * ratio;
    height = bounds.height * ratio;
  }
  return {
    x: sx < 0 ? right - width : bounds.x,
    y: sy < 0 ? bottom - height : bounds.y,
    width,
    height,
  };
}

/**
 * The resize by `handle`: the pointer's travel in canvas units (its screen
 * travel less the viewport's pan since the press, over the zoom) is the
 * resize's delta. A block becomes new placement values (`resize`), a frame
 * or a card new places (`itemResizeValues`); the release stores them in one
 * `set`, nothing when every value is stored already.
 *
 * While the pointer moves nothing is laid out or rendered again: at most
 * once per animation frame the box follows the pointer (`motionBounds`,
 * `previewMotion`), a block's node element showing the last exact drawing
 * scaled to it (Scale, Stretch) or at its size in the scaled box (Box), a
 * frame's or a card's handles alone. Once the pointer
 * has rested `REST` ms, the canvas shows the view the command gives
 * (`previewCommand`), the drawing a later motion starts from; the release
 * computes the command itself, each solve starting from the extents the
 * solves of the drag before it evaluated (`ResizeMemo`), so a rest on the
 * piece of an earlier one lays out twice. While the pointer lies in the pane's edge
 * band the canvas pans every frame, and the box follows the canvas point
 * under the pointer, as Svelte Flow does for a node drag.
 */
export function resizeGesture(
  host: ResizeHost,
  handle: Handle,
): GestureStrategy<ResizePress, Delta> {
  const { actions } = host;
  function deltaOf(press: ResizePress, screen: Point): Delta {
    const { x, y, zoom } = host.viewport();
    return {
      dx: (screen.x - press.screen.x - (x - press.pan.x)) / zoom,
      dy: (screen.y - press.screen.y - (y - press.pan.y)) / zoom,
    };
  }
  function command(press: ResizePress, delta: Delta): SetCommand | null {
    const { view, block, box, level, mode } = press;
    if (box.kind === "block") {
      const pane = actions.pane();
      const { values } = resize(
        block,
        view.graphical,
        actions.metrics,
        mode,
        handle,
        delta,
        pane,
        press.memo,
      );
      return resizeCommand(block, values);
    }
    const places = itemResizeValues(
      view,
      block.id,
      box,
      level,
      mode,
      handle,
      delta,
      actions.metrics,
      actions.pane(),
    );
    return itemResizeCommand(view, block.id, places, level, actions.metrics, actions.pane());
  }
  /** Show the latest travel as a motion, or as the exact preview that shows it already. */
  function showMotion(press: ResizePress): void {
    press.shown = null;
    const { delta, exact } = press;
    if (delta === null) return;
    if (sameDelta(delta, exact.delta)) {
      restoreElement(press);
      actions.preview(press.block.id, { view: exact.view });
      return;
    }
    previewMotion(actions, press.block.id, {
      from: exact.view,
      box: press.box,
      bounds: motionBounds(press.bounds, press.mode, handle, delta),
    });
    if (press.box.kind === "block") moveElement(press);
  }
  /**
   * Show the block's node at the bounds its motion shows (`host.bounds`):
   * its element, drawn at the exact bounds, scaled to them through the CSS
   * `translate` and `scale` of the element; in Box mode its content (the
   * element's first child) scaled back by the inverse, so the box follows
   * and the drawing keeps its size. Svelte Flow places a node by its
   * `transform`, which the individual `translate` and `scale` come before,
   * from its `transform-origin` `0 0`: the element's point p lies at
   * t + s × (b + p) for the exact bounds' corner b, so t = a − s × b puts
   * its corner at the motion's corner a. No size changes, so Svelte Flow
   * measures nothing again, and nothing is drawn.
   */
  function moveElement(press: ResizePress): void {
    const element = press.moved?.element ?? host.element();
    if (element === null) return;
    const content = element.firstElementChild;
    press.moved ??= {
      element,
      content: press.mode === "box" && content instanceof HTMLElement ? content : null,
    };
    const to = host.bounds();
    const from = press.exact.bounds;
    const sx = ratio(to.width, from.width);
    const sy = ratio(to.height, from.height);
    element.style.translate = `${to.x - sx * from.x}px ${to.y - sy * from.y}px`;
    element.style.scale = `${sx} ${sy}`;
    const kept = press.moved.content;
    if (kept !== null) {
      kept.style.transformOrigin = "0 0";
      kept.style.scale = `${ratio(1, sx)} ${ratio(1, sy)}`;
    }
  }
  /** Give the elements a motion moved their own styles back. */
  function restoreElement(press: ResizePress): void {
    const { moved } = press;
    if (moved === null) return;
    press.moved = null;
    moved.element.style.translate = "";
    moved.element.style.scale = "";
    if (moved.content !== null) {
      moved.content.style.transformOrigin = "";
      moved.content.style.scale = "";
    }
  }
  /** The pointer has rested: show the view the command of the latest travel gives. */
  function settle(press: ResizePress): void {
    press.rest = null;
    const { delta } = press;
    if (delta === null) return;
    if (press.shown !== null) cancelAnimationFrame(press.shown);
    press.shown = null;
    restoreElement(press);
    if (sameDelta(delta, press.exact.delta)) {
      actions.preview(press.block.id, { view: press.exact.view });
      return;
    }
    const view = previewCommand(actions, press.block.id, press.view, command(press, delta));
    press.exact = { view, delta, bounds: host.bounds() };
  }
  /** Follow the travel `delta`: shown at the next frame, laid out once the pointer rests. */
  function move(press: ResizePress, delta: Delta): void {
    press.delta = delta;
    press.shown ??= requestAnimationFrame(() => showMotion(press));
    if (press.rest !== null) clearTimeout(press.rest);
    press.rest = setTimeout(() => settle(press), REST);
  }
  /** Stop every frame and timer of the press. */
  function stop(press: ResizePress): void {
    for (const frame of [press.frame, press.shown]) {
      if (frame !== null) cancelAnimationFrame(frame);
    }
    if (press.rest !== null) clearTimeout(press.rest);
    press.frame = null;
    press.shown = null;
    press.rest = null;
    restoreElement(press);
  }
  function autoPan(press: ResizePress): void {
    void host.autoPan(press.last).then((panned) => {
      if (panned && press.frame !== null) move(press, deltaOf(press, press.last));
    });
    press.frame = requestAnimationFrame(() => autoPan(press));
  }
  return {
    takes(_event, at) {
      const mode = host.mode();
      if (mode === undefined || host.locked()) return null;
      const { block, box } = host.target();
      const { x, y } = host.viewport();
      const view = actions.view();
      const bounds = host.bounds();
      return {
        view,
        block,
        box,
        level: host.level(),
        mode,
        bounds,
        screen: at.screen,
        pan: { x, y },
        last: at.screen,
        frame: null,
        delta: null,
        shown: null,
        rest: null,
        exact: { view, delta: null, bounds },
        moved: null,
        memo: new ResizeMemo(),
      };
    },
    start(press) {
      press.frame = requestAnimationFrame(() => autoPan(press));
    },
    value(press, at) {
      press.last = at.screen;
      return deltaOf(press, at.screen);
    },
    preview(press, delta) {
      if (delta !== null) {
        move(press, delta);
        return;
      }
      stop(press);
      actions.preview(press.block.id, null);
    },
    command,
  };
}
