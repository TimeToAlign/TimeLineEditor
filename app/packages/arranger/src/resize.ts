/**
 * Resizing a block in three modes: scale the whole drawing, size the block
 * around the content, or stretch the content's lengths and distances.
 */

import type {
  Block,
  Change,
  ItemPlace,
  Places,
  ReadonlyView,
  SetCommand,
} from "@timetoalign/tilie-core";
import {
  ITEM_PLACE_MEMBERS,
  placeChange,
  placeEntries,
  withPlaceAt,
} from "@timetoalign/tilie-core";
import type { PaneSource } from "@timetoalign/tilie-layout";
import { blockBox, verticalStretchOf } from "@timetoalign/tilie-layout";
import { drawingOf, nodePosition } from "@timetoalign/tilie-writers";
import type { FontMetrics, Graphical } from "@timetoalign/timetoshare";
import { GRID_FREE, MIN_LENGTH, MIN_SCALE, quantize } from "./numbers.ts";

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
 * The extents one function has been evaluated to at points of the lattice
 * of `GRID_FREE` (point `k` is the value `k × GRID_FREE`), kept across the
 * searches (`solve`) over that function: a resize keeps one per function it
 * solves for the whole gesture, so a search for a new target starts from
 * what the searches before it found, and evaluates no point twice.
 */
export class Extents {
  /** The points evaluated, ascending, and the extent at each. */
  readonly #points: number[] = [];
  readonly #extents: number[] = [];
  #monotone = true;

  /** Whether the extents never shrink as the point grows, as far as they are known. */
  get monotone(): boolean {
    return this.#monotone;
  }

  /** How many points are known. */
  get size(): number {
    return this.#points.length;
  }

  /** The position of the first point at least `k`. */
  #at(k: number): number {
    let low = 0;
    let high = this.#points.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((this.#points[middle] ?? Number.POSITIVE_INFINITY) < k) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** The extent at point `k`; `undefined` where it is not known. */
  get(k: number): number | undefined {
    const at = this.#at(k);
    return this.#points[at] === k ? this.#extents[at] : undefined;
  }

  /** Know `extent` at the point `k`, not known before. */
  set(k: number, extent: number): void {
    const at = this.#at(k);
    const before = this.#extents[at - 1];
    const after = this.#extents[at];
    if ((before !== undefined && before > extent) || (after !== undefined && extent > after)) {
      this.#monotone = false;
    }
    this.#points.splice(at, 0, k);
    this.#extents.splice(at, 0, extent);
  }

  /**
   * The bracket of `goal` from `first` on: the largest point known, at
   * least `first`, whose extent is at most `goal` (`first` itself where none
   * is) and the smallest point known above it whose extent exceeds it
   * (`+∞` where none is).
   */
  bracket(goal: number, first: number): { readonly lo: number; readonly hi: number } {
    let lo = first;
    let hi = Number.POSITIVE_INFINITY;
    for (let at = this.#at(first); at < this.#points.length; at += 1) {
      const k = this.#points[at] ?? first;
      if ((this.#extents[at] ?? 0) <= goal) {
        lo = k;
        hi = Number.POSITIVE_INFINITY;
      } else if (hi === Number.POSITIVE_INFINITY) {
        hi = k;
      }
    }
    return { lo, hi };
  }
}

/**
 * The largest multiple of `GRID_FREE`, at least `floor`, at which the
 * extent of `f` (`extent` of its result) is at most `target`, with `f`'s
 * result there. A target below the smallest extent, at `floor`, is raised
 * to it, so a shrink beyond a flat piece stops at the knee where the extent
 * starts to grow, never at the floor. An extent that never grows past the
 * target, `REACH` beyond the largest point known to fit, leaves `start`.
 *
 * Precondition: the extent never shrinks as the value grows (a block's
 * drawn width or height as its length, spacing or margin grows). Search
 * over the lattice, keeping the largest point known to fit and the smallest
 * known not to, from every point `known` holds (the extents of earlier
 * searches over the same function, which this one adds its own to): a
 * Newton step from whichever end of the bracket has its neighbour known
 * (the slope over one step there), closer to the target, then the
 * neighbour of the point it reaches, so an affine piece holding the value
 * is settled by those two evaluations; without a known neighbour, the
 * neighbour of `start` or the secant across the bracket. Upwards each step
 * goes at least twice as far as the one before, short of `REACH`, and
 * within a bracket the middle is taken where a step does not halve it.
 * Under the precondition the value found is the one bisection finds
 * wherever the extent grows past the target within `REACH` of the points
 * evaluated. An extent flat at or below the target for more than `REACH`
 * (2^20 quarters) and growing past it beyond may differ: the "never grows,
 * keep `start`" verdict reaches `REACH` from the bracket's lower end, where
 * the bisection reaches it from its Newton guess, and a later search over
 * the same `known` may start from a lower end an earlier one found, so two
 * rests at one target in a drag may differ too. The floor's extent is
 * evaluated only where `start`'s exceeds the target, as it is the smallest
 * under the precondition.
 *
 * Where the precondition fails, the steps may settle on another value than
 * bisection. So every evaluation is checked against the extents known
 * (`Extents.monotone`): once a larger value has a smaller extent than a
 * smaller one, the search is the bisection the steps replace (a Newton
 * guess from `start` and its neighbour, then `REACH` and halving, its
 * target raised to the floor's extent) and returns what it finds. A failed
 * precondition that no evaluation shows goes undetected. `f` is evaluated
 * at most once per lattice point across the searches over one `known`,
 * once more for the result where it comes from an earlier search.
 */
export function solve<R>(
  f: (x: number) => R,
  extent: (result: R) => number,
  start: number,
  target: number,
  floor: number,
  known: Extents = new Extents(),
): Solved<R> {
  const results = new Map<number, R>();
  const evaluate = (x: number): R => {
    const found = results.get(x);
    if (found !== undefined) return found;
    const result = f(x);
    results.set(x, result);
    return result;
  };
  const at = (k: number): number => {
    const held = known.get(k);
    if (held !== undefined) return held;
    const value = extent(evaluate(k * GRID_FREE));
    known.set(k, value);
    return value;
  };
  const first = Math.ceil(floor / GRID_FREE);
  const begin = Math.max(first, Math.round(start / GRID_FREE));
  const left = (): Solved<R> => ({ value: start, result: evaluate(start) });
  // Under the precondition the floor's extent is at most `start`'s, so it raises no target `start`
  // reaches.
  const raised = () => Math.max(target, at(first)) + NOISE;
  let goal = at(begin) <= target ? target + NOISE : raised();
  // Invariant: at(lo) ≤ goal < at(hi).
  let { lo, hi } = known.bracket(goal, first);
  const probe = (k: number) => {
    if (k <= lo || k >= hi) return;
    if (at(k) <= goal) lo = k;
    else hi = k;
  };
  const found = (): Solved<R> => ({ value: lo * GRID_FREE, result: evaluate(lo * GRID_FREE) });
  /** A Newton step from `k` over the slope from `k` to `k + 1`, both known; `null` where it is flat. */
  const newtonFrom = (k: number): number | null => {
    const here = known.get(k);
    const next = known.get(k + 1);
    if (here === undefined || next === undefined || next <= here) return null;
    return k + Math.floor((goal - here) / (next - here));
  };
  /** The lattice value where the secant through `a` and `b` reaches the goal; `null` where it is flat. */
  const secant = (a: number, b: number): number | null => {
    const rise = at(b) - at(a);
    return rise > 0 ? a + Math.floor(((goal - at(a)) * (b - a)) / rise) : null;
  };
  /** The next point to evaluate inside the bracket: a Newton step from its closer end, else the secant. */
  const guess = (): number | null => {
    // The slope below `lo`, from `lo − 1`: `lo + 1` is known only where it is `hi`.
    const fromLo = newtonFrom(lo - 1);
    const fromHi = hi === Number.POSITIVE_INFINITY ? null : newtonFrom(hi);
    if (fromLo !== null && fromHi !== null) {
      return goal - at(lo) <= at(hi) - goal ? fromLo : fromHi;
    }
    if (fromLo !== null || fromHi !== null) return fromLo ?? fromHi;
    return hi === Number.POSITIVE_INFINITY ? null : secant(lo, hi);
  };
  /** Evaluate `k`, then its neighbour on the side of the goal, which settles an affine piece. */
  const step = (k: number) => {
    probe(k);
    if (k === lo) probe(k + 1);
    else if (k === hi) probe(k - 1);
  };
  if (lo === begin && known.get(begin + 1) === undefined) probe(begin + 1);
  if (hi === Number.POSITIVE_INFINITY && known.monotone) {
    const far = lo + REACH / GRID_FREE;
    let reach = 1;
    while (known.monotone && hi === Number.POSITIVE_INFINITY) {
      const next = Math.max(lo + reach, guess() ?? lo);
      if (next >= far) {
        if (at(far) <= goal) {
          if (known.monotone) return left();
        } else {
          hi = far;
        }
        break;
      }
      step(next);
      reach *= 2;
    }
  }
  while (known.monotone && hi - lo > 1) {
    const width = hi - lo;
    const k = Math.min(hi - 1, Math.max(lo + 1, guess() ?? lo + 1));
    step(k);
    if (hi - lo > width / 2) probe(Math.floor((lo + hi) / 2));
  }
  if (known.monotone) return found();
  // The bisection: a Newton guess from `start` and its neighbour, `REACH`, then halving.
  goal = raised();
  lo = first;
  hi = Number.POSITIVE_INFINITY;
  probe(begin);
  const slope = at(begin + 1) - at(begin);
  if (slope > 0) {
    const newton = Math.max(first, begin + Math.floor((goal - at(begin)) / slope));
    probe(newton);
    probe(newton + 1);
  }
  if (hi === Number.POSITIVE_INFINITY) {
    const far = lo + REACH / GRID_FREE;
    if (at(far) <= goal) return left();
    hi = far;
  }
  while (hi - lo > 1) probe(Math.floor((lo + hi) / 2));
  return found();
}

/**
 * What the resizes of one gesture keep for the next (`resize`): the extents
 * of each function a Stretch solves (`Extents`), for as long as the block,
 * the workspace's `graphical`, the metrics and the pane (its view and its
 * reading of the block) are those it was kept for.
 */
export class ResizeMemo {
  #inputs: readonly unknown[] = [];
  readonly #extents = new Map<string, Extents>();

  /** The extents of the function `name` for `inputs`, those kept for other inputs dropped. */
  extents(inputs: readonly unknown[], name: string): Extents {
    if (
      inputs.length !== this.#inputs.length ||
      inputs.some((each, at) => each !== this.#inputs[at])
    ) {
      this.#inputs = inputs;
      this.#extents.clear();
    }
    let found = this.#extents.get(name);
    if (found === undefined) {
      found = new Extents();
      this.#extents.set(name, found);
    }
    return found;
  }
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
 *   `height` is kept. `memo`, kept by a gesture for its whole drag, holds
 *   the extents each solve evaluated, from which the next resize starts.
 */
export function resize(
  block: Block,
  graphical: ReadonlyView<Graphical>,
  metrics: FontMetrics,
  mode: ResizeMode,
  handle: Handle,
  delta: Delta,
  pane?: PaneSource,
  memo: ResizeMemo = new ResizeMemo(),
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
      // Every input a stretched extent reads, so the extents kept are those of the same functions.
      const inputs = [
        block,
        graphical,
        metrics,
        pane?.view,
        JSON.stringify(pane?.readingOf?.(block) ?? null),
      ];
      if (sx !== 0) {
        const width = (value: number) =>
          boxed(block.width, content.width, stretch(value, across).width);
        const known = memo.extents(inputs, `length at ${vertical} ${across}`);
        length = solve(width, extentOf, length, targetWidth / z, MIN_LENGTH, known).value;
        values.length = length;
      }
      if (sy !== 0) {
        const height = (value: number) =>
          boxed(block.height, content.height, stretch(length, value).height);
        const known = memo.extents(inputs, `${vertical} at length ${length}`);
        across = solve(height, extentOf, across, targetHeight / z, 0, known).value;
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
