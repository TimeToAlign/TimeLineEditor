/**
 * Which of a block node's elements are rendered: those whose bounds meet
 * the part of the drawing the pane shows, widened by a margin, so that an
 * element is on the page before it can come into view and nothing far off
 * the screen is restyled, laid out or redrawn. The canvas alone culls: the
 * exports write the drawing's descriptors, every one of them.
 *
 * The rendered region changes only when the view has moved by half its
 * margin (`CullWindow`), and the elements meeting it are found through an
 * index of their bounds sorted by their left edges (`CullIndex`), so a move
 * of the view costs a comparison, and a new region a binary search per
 * width class plus the elements it finds.
 */

import type { Bounds, Drawing, TextMeasure } from "@timetoalign/tilie-layout";
import { boundsOf } from "@timetoalign/tilie-layout";
import type { Entry } from "./entries.svelte.ts";
import { isBoxShape } from "./entries.svelte.ts";

/** A rectangle of a drawing, in drawing units, by its edges. */
export type Region = Bounds;

/**
 * The margin of the rendered region on each side of the visible one, as a
 * share of the visible region's width (left and right) and height (top and
 * bottom).
 */
export const MARGIN = 1;

/**
 * How far, in drawing units, an element may paint beyond its geometric
 * bounds (`boundsOf` counts no stroke, marker or halo): a region meets the
 * bounds widened by this much.
 */
export const SLACK = 8;

/** How many times wider or taller than needed a region may grow, zoomed in, before it is made again. */
const OVERSIZE = 1.5;

/** The view of a pane: its translation in screen pixels and its zoom. */
export interface PaneView {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

/**
 * The part of a block's drawing a pane `width × height` screen pixels shows
 * at `view`, the block's node placed at `node` on the canvas and drawn at
 * `scale`, in drawing units; `null` where the pane has no size yet, or the
 * node no place, when nothing can be culled.
 */
export function visibleRegion(
  view: PaneView,
  pane: { readonly width: number; readonly height: number },
  node: { readonly x: number | undefined; readonly y: number | undefined },
  scale: number,
): Region | null {
  if (pane.width <= 0 || pane.height <= 0 || node.x === undefined || node.y === undefined) {
    return null;
  }
  const unit = view.zoom * scale;
  const left = (-view.x / view.zoom - node.x) / scale;
  const top = (-view.y / view.zoom - node.y) / scale;
  return { left, top, right: left + pane.width / unit, bottom: top + pane.height / unit };
}

/** `region` widened by `dx` left and right and `dy` above and below. */
function widened(region: Region, dx: number, dy: number): Region {
  return {
    left: region.left - dx,
    top: region.top - dy,
    right: region.right + dx,
    bottom: region.bottom + dy,
  };
}

/** Whether `outer` holds `inner` whole. */
function holds(outer: Region, inner: Region): boolean {
  return (
    outer.left <= inner.left &&
    outer.top <= inner.top &&
    outer.right >= inner.right &&
    outer.bottom >= inner.bottom
  );
}

/**
 * The rendered region of one node, kept while the view moves: the visible
 * region widened by the margin (`MARGIN`), made again only once the visible
 * region widened by half the margin leaves it, or once it is more than
 * `OVERSIZE` times as wide or as tall as the region made now would be.
 * Between, `regionFor` returns the same object, so nothing reading it is
 * computed again.
 */
export class CullWindow {
  #region: Region | null = null;

  /** The region to render for `visible`, the one held where it still serves. */
  regionFor(visible: Region): Region {
    const width = visible.right - visible.left;
    const height = visible.bottom - visible.top;
    const held = this.#region;
    if (
      held !== null &&
      holds(held, widened(visible, (width * MARGIN) / 2, (height * MARGIN) / 2)) &&
      held.right - held.left <= OVERSIZE * (1 + 2 * MARGIN) * width &&
      held.bottom - held.top <= OVERSIZE * (1 + 2 * MARGIN) * height
    ) {
      return held;
    }
    const made = widened(visible, width * MARGIN, height * MARGIN);
    this.#region = made;
    return made;
  }
}

/** The entries of one width class, sorted by their left edges, with their bounds widened by `SLACK`. */
interface WidthClass {
  /** No entry of the class is wider than this, its bounds widened. */
  readonly widest: number;
  readonly lefts: Float64Array;
  readonly rights: Float64Array;
  readonly tops: Float64Array;
  readonly bottoms: Float64Array;
  /** Each entry's position in the indexed list. */
  readonly positions: Uint32Array;
}

/** The first index of `sorted` holding a value of at least `value`. */
function firstAtLeast(sorted: Float64Array, value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((sorted[middle] ?? 0) < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The width class of a width: the classes double in width (0 holds widths below 1). */
function classOf(width: number): number {
  return width < 1 ? 0 : Math.ceil(Math.log2(width + 1));
}

/**
 * The bounds of a list of entries, to find those that meet a region: the
 * frames' and cards' own rectangles always (their elements carry the
 * gestures that move them, which must outlive any move of the view), every
 * other entry where its bounds, widened by `SLACK`, meet the region. The
 * entries are grouped by width class, each class sorted by left edge, so
 * those meeting a region are found by one binary search per class.
 */
export class CullIndex {
  readonly #entries: readonly Entry[];
  readonly #drawing: Drawing;
  /** The positions of the entries always rendered. */
  readonly #always: readonly number[];
  readonly #classes: readonly WidthClass[];
  #last: { readonly positions: readonly number[]; readonly entries: readonly Entry[] } | null =
    null;

  /**
   * The index of `entries`, drawn in `drawing`, their texts measured by
   * `measure`. Each entry's bounds, widened by `SLACK`, go straight into
   * typed arrays by its position, measured once for the entries of one
   * element drawn in a row (a boundary's ticks); each class holds its
   * positions in the entries' order, sorted by left edge.
   */
  constructor(entries: readonly Entry[], drawing: Drawing, measure: TextMeasure) {
    this.#entries = entries;
    this.#drawing = drawing;
    const count = entries.length;
    const lefts = new Float64Array(count);
    const rights = new Float64Array(count);
    const tops = new Float64Array(count);
    const bottoms = new Float64Array(count);
    const always: number[] = [];
    const grouped = new Map<number, number[]>();
    let measured: { readonly element: number; readonly bounds: Bounds } | null = null;
    entries.forEach((entry, position) => {
      const { element } = entry.descriptor.source;
      const drawn = drawing.elements[element];
      if (isBoxShape(entry.role) || drawn === undefined) {
        always.push(position);
        return;
      }
      if (measured?.element !== element) measured = { element, bounds: boundsOf(drawn, measure) };
      const { bounds } = measured;
      const left = bounds.left - SLACK;
      const right = bounds.right + SLACK;
      lefts[position] = left;
      rights[position] = right;
      tops[position] = bounds.top - SLACK;
      bottoms[position] = bounds.bottom + SLACK;
      const width = classOf(right - left);
      let members = grouped.get(width);
      if (members === undefined) {
        members = [];
        grouped.set(width, members);
      }
      members.push(position);
    });
    this.#always = always;
    this.#classes = [...grouped.values()].map((members) => {
      members.sort((a, b) => (lefts[a] ?? 0) - (lefts[b] ?? 0));
      let widest = Number.NEGATIVE_INFINITY;
      for (const position of members) {
        widest = Math.max(widest, (rights[position] ?? 0) - (lefts[position] ?? 0));
      }
      return {
        widest,
        lefts: Float64Array.from(members, (position) => lefts[position] ?? 0),
        rights: Float64Array.from(members, (position) => rights[position] ?? 0),
        tops: Float64Array.from(members, (position) => tops[position] ?? 0),
        bottoms: Float64Array.from(members, (position) => bottoms[position] ?? 0),
        positions: Uint32Array.from(members),
      };
    });
  }

  /**
   * Whether it indexes `entries` drawn in `drawing`: the same entry objects
   * in the same order, each drawing the same element object.
   */
  indexes(entries: readonly Entry[], drawing: Drawing): boolean {
    const own = this.#entries;
    const elementOf = (entry: Entry, of: Drawing) => of.elements[entry.descriptor.source.element];
    return (
      own.length === entries.length &&
      own.every(
        (entry, at) =>
          entry === entries[at] && elementOf(entry, drawing) === elementOf(entry, this.#drawing),
      )
    );
  }

  /**
   * The entries to render for `region`, in their order: those always
   * rendered and those whose bounds, widened by `SLACK`, meet it. The same
   * array as the call before where the same entries are found.
   */
  within(region: Region): readonly Entry[] {
    const { left, top, right, bottom } = region;
    const positions = [...this.#always];
    for (const each of this.#classes) {
      const { lefts, rights, tops, bottoms } = each;
      // One unit further left than the widest reaches, so no rounding of a width skips an entry.
      const from = firstAtLeast(lefts, left - each.widest - 1);
      for (let at = from; at < lefts.length; at += 1) {
        if ((lefts[at] ?? 0) > right) break;
        if ((rights[at] ?? 0) < left || (tops[at] ?? 0) > bottom || (bottoms[at] ?? 0) < top) {
          continue;
        }
        positions.push(each.positions[at] ?? 0);
      }
    }
    positions.sort((a, b) => a - b);
    const last = this.#last;
    if (
      last !== null &&
      last.positions.length === positions.length &&
      last.positions.every((position, at) => position === positions[at])
    ) {
      return last.entries;
    }
    const entries = positions.flatMap((position) => this.#entries[position] ?? []);
    this.#last = { positions, entries };
    return entries;
  }
}

const indexes = new WeakMap<readonly Entry[], { readonly drawing: Drawing; index: CullIndex }>();
/** The index made last for each text measure (each block node has its own). */
const lastOf = new WeakMap<TextMeasure, CullIndex>();

/**
 * The index (`CullIndex`) of `entries`, drawn in `drawing`, made once: the
 * same list and drawing give the same index, and so does a new list of the
 * entries the index made last for `measure` indexes (a block resized around
 * its content keeps every entry and element but its own rectangle's, which
 * no index holds). Entries and drawings are never changed in place, so
 * nothing goes stale; `measure` is the node's own.
 */
export function cullIndexOf(
  entries: readonly Entry[],
  drawing: Drawing,
  measure: TextMeasure,
): CullIndex {
  const found = indexes.get(entries);
  if (found !== undefined && found.drawing === drawing) return found.index;
  const last = lastOf.get(measure);
  const index =
    last?.indexes(entries, drawing) === true ? last : new CullIndex(entries, drawing, measure);
  indexes.set(entries, { drawing, index });
  lastOf.set(measure, index);
  return index;
}
