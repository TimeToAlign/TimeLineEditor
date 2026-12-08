import type { Point } from "./gesture.ts";

/** How the canvas shows its flow: the screen pixel of flow (0, 0) and the pixels per flow unit. */
export interface ViewTransform {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

/** Where a block's drawing lies in the flow: its node's position and its block's scale. */
export interface Placed {
  readonly origin: Point;
  readonly scale: number;
}

/** The canvas pixel (from the canvas's top-left corner) of the flow position `point`. */
export function toScreen({ x, y, zoom }: ViewTransform, point: Point): Point {
  return { x: x + point.x * zoom, y: y + point.y * zoom };
}

/** The flow position of the canvas pixel `point`; the inverse of `toScreen`. */
export function toFlow({ x, y, zoom }: ViewTransform, point: Point): Point {
  return { x: (point.x - x) / zoom, y: (point.y - y) / zoom };
}

/** The flow position of the drawing point `point` of a drawing placed at `placed`. */
export function placedPoint({ origin, scale }: Placed, point: Point): Point {
  return { x: origin.x + point.x * scale, y: origin.y + point.y * scale };
}

/** The drawing point of the flow position `point` in a drawing placed at `placed`; the inverse of `placedPoint`. */
export function drawingPointOf({ origin, scale }: Placed, point: Point): Point {
  return { x: (point.x - origin.x) / scale, y: (point.y - origin.y) / scale };
}

/** A flag's foot and the top of what it marks, in canvas pixels; `flagPlace` (`coordinates.ts`) turns it into the flag's own place. */
export interface ScreenFlagPlace {
  readonly x: number;
  readonly y: number;
  readonly top: number;
}

/**
 * The place of a flag standing at the flow position `at` over a mark whose
 * top lies at the flow ordinate `top`, in canvas pixels; with `placed`, both
 * are drawing points of the drawing placed there.
 */
export function screenFlagPlace(
  view: ViewTransform,
  at: Point,
  top: number,
  placed: Placed | null = null,
): ScreenFlagPlace {
  const screen = (point: Point) =>
    toScreen(view, placed === null ? point : placedPoint(placed, point));
  const foot = screen(at);
  return { x: foot.x, y: foot.y, top: screen({ x: at.x, y: top }).y };
}
