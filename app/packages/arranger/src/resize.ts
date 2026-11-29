/**
 * Resizing a block in three modes: scale the whole drawing, size the block
 * around the content, or stretch the content's lengths and distances.
 */

import type { Block, Change, ItemPlace, Places, SetCommand } from "@timetoalign/tilie-core";
import { ITEM_PLACE_MEMBERS, placeEntries, withPlaceAt } from "@timetoalign/tilie-core";
import type { FontMetrics, Graphical } from "@timetoalign/timetoshare";
import { blockBox, verticalStretchOf } from "./boxes.ts";
import { drawingOf, nodePosition } from "./drawing.ts";
import { placeChange } from "./editing.ts";
import { GRID_FREE, MIN_LENGTH, MIN_SCALE, quantize } from "./numbers.ts";
import type { PaneSource } from "./pane.ts";

/** How a resize handle resizes a block: scale the drawing, size the box, or stretch the content. */
export type ResizeMode = "scale" | "box" | "stretch";

/** A resize handle: one of a box's four corners or four sides. */
export type Handle =
  | "top-left"
  | "top"
  | "top-right"
  | "right"
  | "bottom-right"
  | "bottom"
  | "bottom-left"
  | "left";

/** Each handle's horizontal and vertical side: −1 left or top, 1 right or bottom, 0 neither. */
export const SIDES: { readonly [handle in Handle]: readonly [-1 | 0 | 1, -1 | 0 | 1] } = {
  "top-left": [-1, -1],
  top: [0, -1],
  "top-right": [1, -1],
  right: [1, 0],
  "bottom-right": [1, 1],
  bottom: [0, 1],
  "bottom-left": [-1, 1],
  left: [-1, 0],
};

/** All eight handles, clockwise from the top-left corner. */
export const ALL_HANDLES: readonly Handle[] = [
  "top-left",
  "top",
  "top-right",
  "right",
  "bottom-right",
  "bottom",
  "bottom-left",
  "left",
];
const CORNERS: readonly Handle[] = ["top-left", "top-right", "bottom-right", "bottom-left"];

/** The handles a mode offers: the corners to scale, all eight to size or stretch. */
export function handlesFor(mode: ResizeMode): readonly Handle[] {
  return mode === "scale" ? CORNERS : ALL_HANDLES;
}

/** A pointer's travel in canvas units. */
export interface Delta {
  readonly dx: number;
  readonly dy: number;
}

type Values = { -readonly [member in keyof Block]?: Block[member] };

/** Binary noise below which an extent counts as reaching its target. */
const NOISE = 2 ** -30;
/** Beyond this many canvas units, an extent that has not grown never will. */
const REACH = 2 ** 20;

/** The extent of a function that returns its extent. */
const extentOf = (extent: number) => extent;

/** What `solve` found: the value and the result of the function there. */
export interface Solved<R> {
  readonly value: number;
  readonly result: R;
}

/**
 * The largest multiple of `GRID_FREE`, at least `floor`, at which the
 * extent of `f` (`extent` of its result) is at most `target`, with `f`'s
 * result there. A target below the smallest extent, at `floor`, is raised
 * to it, so a shrink beyond a flat piece stops at the knee where the extent
 * starts to grow, never at the floor. An extent that never grows past the
 * target leaves `start`.
 *
 * Precondition: the extent never shrinks as the value grows (a block's
 * drawn width or height as its length, spacing or margin grows). Search
 * over the lattice, keeping the largest value known to fit and the smallest
 * known not to: a Newton guess from `start` (the slope over one step) and
 * its neighbour, which settle an affine piece in four evaluations; while
 * nothing known exceeds the target, steps along the secant through the last
 * two values that fit, at least doubling, short of `REACH` (which decides
 * an extent that never grows, as it always has); then within the bracket
 * the secant's value and its neighbour, or the middle where the secant does
 * not halve it. Under the precondition the value found is the one bisection
 * finds, with fewer evaluations.
 *
 * Where the precondition fails, the secant steps may settle on another
 * value than bisection. So every evaluation is checked against the values
 * evaluated before it: once a larger value has a smaller extent than a
 * smaller one, the search starts again as the bisection the secant steps
 * replaced (the Newton guess and its neighbour, then `REACH` and halving)
 * and returns what it finds. A failed precondition that no evaluation
 * shows goes undetected. `f` is evaluated at most once per lattice point,
 * across both searches.
 */
export function solve<R>(
  f: (x: number) => R,
  extent: (result: R) => number,
  start: number,
  target: number,
  floor: number,
): Solved<R> {
  const results = new Map<number, R>();
  const evaluate = (x: number): R => {
    const found = results.get(x);
    if (found !== undefined) return found;
    const result = f(x);
    results.set(x, result);
    return result;
  };
  /** Every lattice point evaluated, with its extent, in the order of the points. */
  const known: { readonly k: number; readonly extent: number }[] = [];
  /** Whether the extents of `known` never shrink as the point grows. */
  let monotone = true;
  const at = (k: number): number => {
    let low = 0;
    let high = known.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((known[middle]?.k ?? Number.POSITIVE_INFINITY) < k) low = middle + 1;
      else high = middle;
    }
    const held = known[low];
    if (held !== undefined && held.k === k) return held.extent;
    const value = extent(evaluate(k * GRID_FREE));
    const before = known[low - 1];
    if (
      (before !== undefined && before.extent > value) ||
      (held !== undefined && value > held.extent)
    ) {
      monotone = false;
    }
    known.splice(low, 0, { k, extent: value });
    return value;
  };
  const first = Math.ceil(floor / GRID_FREE);
  const goal = Math.max(target, at(first)) + NOISE;
  // Invariant: at(lo) ≤ goal < at(hi).
  let lo = first;
  let hi = Number.POSITIVE_INFINITY;
  const probe = (k: number) => {
    if (k <= lo || k >= hi) return;
    if (at(k) <= goal) lo = k;
    else hi = k;
  };
  /** The lattice value where the secant through `a` and `b` reaches the goal; `null` where it is flat. */
  const secant = (a: number, b: number): number | null => {
    const rise = at(b) - at(a);
    return rise > 0 ? a + Math.floor(((goal - at(a)) * (b - a)) / rise) : null;
  };
  const begin = Math.max(first, Math.round(start / GRID_FREE));
  /** The bracket from `start`: `begin`, then the Newton guess and its neighbour. */
  const newton = () => {
    lo = first;
    hi = Number.POSITIVE_INFINITY;
    probe(begin);
    const slope = at(begin + 1) - at(begin);
    if (slope > 0) {
      const guess = Math.max(first, begin + Math.floor((goal - at(begin)) / slope));
      probe(guess);
      probe(guess + 1);
    }
  };
  const found = (): Solved<R> => ({ value: lo * GRID_FREE, result: evaluate(lo * GRID_FREE) });
  const left = (): Solved<R> => ({ value: start, result: evaluate(start) });
  newton();
  const far = lo + REACH / GRID_FREE;
  if (hi === Number.POSITIVE_INFINITY) {
    let below = lo === begin ? first : begin;
    let step = 1;
    while (monotone && hi === Number.POSITIVE_INFINITY) {
      const along = below < lo ? secant(below, lo) : null;
      const next = Math.max(lo + step, along === null ? lo : along + 1);
      if (next >= far) break;
      below = lo;
      probe(next);
      step *= 2;
    }
    if (monotone && hi === Number.POSITIVE_INFINITY) {
      const fits = at(far) <= goal;
      if (monotone && fits) return left();
      hi = far;
    }
  }
  while (monotone && hi - lo > 1) {
    const width = hi - lo;
    const along = secant(lo, hi);
    const k = along === null ? lo + 1 : Math.min(hi - 1, Math.max(lo + 1, along));
    probe(k);
    if (k === lo) probe(k + 1);
    else if (k === hi) probe(k - 1);
    if (hi - lo > width / 2) probe(Math.floor((lo + hi) / 2));
  }
  if (monotone) return found();
  newton();
  if (hi === Number.POSITIVE_INFINITY) {
    if (at(far) <= goal) return left();
    hi = far;
  }
  while (hi - lo > 1) probe(Math.floor((lo + hi) / 2));
  return found();
}

/**
 * The size request after a stretch that took the content from `content` to
 * `stretched` on one axis: a request larger than the content keeps its
 * proportion to the content, `request × stretched ÷ content` (multiplied
 * first), so every margin it adds stretches with the content; one at or
 * below the content draws nothing and becomes `null`.
 */
export function kept(request: number | null, content: number, stretched: number): number | null {
  if (request === null || request <= content) return null;
  return quantize((request * stretched) / content, GRID_FREE);
}

/**
 * The placement values that resize `block` by dragging `handle` by `delta`:
 * the dragged edge of its node ends under the pointer and the opposite edge
 * stays put. Every number is quantized to `GRID_FREE`, never to the grid:
 * for a left or top handle the node's new left or top edge is the opposite
 * edge less the achieved size, and the stored `x` or `y` is that edge's
 * place origin (`nodePosition` inverted, with the resized drawing's origin).
 *
 * - `scale` (corners only) sets `scale` to the larger of the two axis
 *   ratios, floored at `MIN_SCALE`.
 * - `box` sets `width` and `height`; a request at or below the content's
 *   own extent stores `null`, the content's size.
 * - `stretch` sets `length` from a left or right handle and, from a top or
 *   bottom one, `spacing`, the gap between the items at their default `y`,
 *   or `margin` for a block of one item, which has no gap
 *   (`verticalStretchOf`): the largest value whose box does not pass the
 *   pointer, floored at `MIN_LENGTH` and at 0; a shrink past a flat piece
 *   stops at its knee. The block
 *   follows the content on each axis (`kept`): a `width` or `height` larger
 *   than the content keeps its proportion to it, one at or below the
 *   content becomes `null`, and `null` stays. So the edge ends under the
 *   pointer with or without a size request, and a pointer moved back always
 *   finds a smaller value. Along time the stated places stretch with the
 *   content (`blockStretchPlaces`), so the items keep their arrangement;
 *   `places` is set when they change. Vertically every stated `y` and
 *   `height` is kept.
 */
export function resize(
  block: Block,
  graphical: Graphical,
  metrics: FontMetrics,
  mode: ResizeMode,
  handle: Handle,
  delta: Delta,
  pane?: PaneSource,
): { values: Partial<Block> } {
  const [sx, sy] = SIDES[handle];
  if (mode === "scale" && (sx === 0 || sy === 0)) {
    throw new RangeError(`a block scales from its corners, not from ${handle}`);
  }
  const drawing = drawingOf(block, graphical, metrics, undefined, pane);
  const z = block.scale;
  const node = nodePosition(block, drawing);
  const right = node.x + drawing.width * z;
  const bottom = node.y + drawing.height * z;
  const left = sx < 0 ? quantize(node.x + delta.dx, GRID_FREE) : node.x;
  const top = sy < 0 ? quantize(node.y + delta.dy, GRID_FREE) : node.y;
  const targetWidth = (sx > 0 ? right + delta.dx : right) - left;
  const targetHeight = (sy > 0 ? bottom + delta.dy : bottom) - top;
  const values: Values = {};
  let size = { width: drawing.width, height: drawing.height, scale: z };
  let { origin } = drawing;

  if (mode === "scale") {
    const ratio = Math.max(targetWidth / drawing.width, targetHeight / drawing.height);
    const scale = Math.max(MIN_SCALE, quantize(ratio, GRID_FREE));
    values.scale = scale;
    size = { ...size, scale };
  } else {
    const free = { width: null, height: null };
    const content = drawingOf(block, graphical, metrics, free, pane);
    if (mode === "box") {
      if (sx !== 0) {
        const width = quantize(targetWidth / z, GRID_FREE);
        values.width = width > content.width ? width : null;
        size = { ...size, width: values.width ?? content.width };
      }
      if (sy !== 0) {
        const height = quantize(targetHeight / z, GRID_FREE);
        values.height = height > content.height ? height : null;
        size = { ...size, height: values.height ?? content.height };
      }
    } else {
      const own = blockBox(drawing);
      if (own === undefined) throw new RangeError(`block ${block.id} draws no block box`);
      const vertical = verticalStretchOf(own);
      let { length } = block;
      let across = block[vertical];
      const stretch = (lengthTo: number, acrossTo: number) =>
        drawingOf(
          block,
          graphical,
          metrics,
          {
            ...free,
            length: lengthTo,
            [vertical]: acrossTo,
            places: blockStretchPlaces(block, lengthTo),
          },
          pane,
        );
      /** The block's extent at a content extent: the larger of it and the request following it. */
      const boxed = (request: number | null, before: number, extent: number) =>
        Math.max(extent, kept(request, before, extent) ?? 0);
      if (sx !== 0) {
        const width = (value: number) =>
          boxed(block.width, content.width, stretch(value, across).width);
        length = solve(width, extentOf, length, targetWidth / z, MIN_LENGTH).value;
        values.length = length;
      }
      if (sy !== 0) {
        const height = (value: number) =>
          boxed(block.height, content.height, stretch(length, value).height);
        across = solve(height, extentOf, across, targetHeight / z, 0).value;
        values[vertical] = across;
      }
      const stretched = stretch(length, across);
      const places = blockStretchPlaces(block, length);
      if (places !== block.places) values.places = places;
      origin = stretched.origin;
      const width = kept(block.width, content.width, stretched.width);
      const height = kept(block.height, content.height, stretched.height);
      if (width !== block.width) values.width = width;
      if (height !== block.height) values.height = height;
      size = {
        ...size,
        width: Math.max(stretched.width, width ?? 0),
        height: Math.max(stretched.height, height ?? 0),
      };
    }
  }
  if (sx < 0) {
    values.x = quantize(right - (size.width - origin.x) * size.scale, GRID_FREE);
  }
  if (sy < 0) {
    values.y = quantize(bottom - (size.height - origin.y) * size.scale, GRID_FREE);
  }
  return { values };
}

/**
 * The places of `block` stretched along time to `length`: every stated `x`,
 * `length` and `width`, an item's and a member's card's alike, scaled by
 * the ratio of the lengths, quantized to `GRID_FREE`, and every other
 * member kept (a container's `spacing` and `margin` are its own, never a
 * factor of the block's), so a stretch scales the items' and cards' sizes and
 * distances along time and keeps their arrangement. The block's own
 * `places` object when nothing changes.
 */
export function blockStretchPlaces(
  block: Pick<Block, "length" | "places">,
  length: number,
): Places {
  const horizontal = length / block.length;
  const ratios = {
    x: horizontal,
    length: horizontal,
    width: horizontal,
    y: 1,
    height: 1,
    scale: 1,
    spacing: 1,
    margin: 1,
  };
  let changed = false;
  let places: Places = {};
  for (const [key, place] of placeEntries(block.places)) {
    const scaled: { -readonly [member in keyof ItemPlace]: number } = {};
    const stated: ItemPlace = place;
    for (const member of ITEM_PLACE_MEMBERS) {
      const value = stated[member];
      if (value === undefined) continue;
      scaled[member] = quantize(value * ratios[member], GRID_FREE);
      if (scaled[member] !== value) changed = true;
    }
    places = withPlaceAt(places, key, scaled);
  }
  return changed ? places : block.places;
}

/** The members of a block a resize may set. */
const RESIZED = [
  "x",
  "y",
  "scale",
  "length",
  "spacing",
  "margin",
  "width",
  "height",
  "places",
] as const;

/**
 * The `set` storing a resize's values on its block: the block's own members
 * in one change, then the place of every item in `values.places` in one
 * change each, as `placeChange` writes it. `null` when every value is the block's own
 * (`places` its own object, as `blockStretchPlaces` keeps it): a resize that
 * changes no stored value is no command, like a drag that ends where it began.
 */
export function resizeCommand(block: Block, values: Partial<Block>): SetCommand | null {
  const changed = RESIZED.some(
    (member) => values[member] !== undefined && values[member] !== block[member],
  );
  if (!changed) return null;
  const { places, ...own } = values;
  const changes: Change[] = [{ target: { block: block.id }, values: own }];
  for (const [key, place] of placeEntries(places ?? {})) {
    changes.push(placeChange(block, key, place));
  }
  return { type: "set", changes };
}
