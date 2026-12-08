/** A block's drawing, memoized by the identity of its inputs and by its placement, and where its node lies. */

import type { Block, FlowReading, ReadonlyView } from "@timetoalign/tilie-core";
import { containersOf } from "@timetoalign/tilie-core";
import type { Drawing, DrawnBox, DrawnElement, View } from "@timetoalign/tilie-layout";
import { DEFAULT_LAYER, draw, manifestLayer, sizedDrawing } from "@timetoalign/tilie-layout";
import type { Descriptor } from "@timetoalign/tilie-writers";
import { elementDescriptors } from "@timetoalign/tilie-writers";
import type { FontMetrics, Graphical } from "@timetoalign/timetoshare";
import { isAncestorCard } from "./boxes.ts";
import type { PaneSource } from "./pane.ts";

interface Memo {
  readonly graphical: ReadonlyView<Graphical>;
  readonly metrics: FontMetrics;
  /** The pane it was drawn for; `undefined` for layout's default view. */
  readonly view: View | undefined;
  /** The reading it was drawn with, as `readingKey` writes it. */
  readonly reading: string;
  readonly drawing: Drawing;
}

/** How many placements of one manifest keep their drawing. */
const RECENT = 32;

const drawings = new WeakMap<Block, Memo>();
/** Per manifest, the drawings of the placements drawn last, by `placementKey`, the latest last. */
const placed = new WeakMap<Block["manifest"], Map<string, Memo>>();
const descriptors = new WeakMap<Drawing, readonly Descriptor[]>();
/** Each element's descriptors, written at the index they were written for. */
const written = new WeakMap<
  DrawnElement,
  { readonly index: number; readonly descriptors: readonly Descriptor[] }
>();

/** The placement members a drawing depends on. */
type Placement = Pick<
  Block,
  "length" | "spacing" | "margin" | "width" | "height" | "places" | "arrangement"
>;

/** The one string form of a reading of flow control, `null` for none. */
const readingKey = (reading: FlowReading | null): string => JSON.stringify(reading);

/** The one string form of a placement's values, the pane and the reading, `-0` told apart from `0`. */
function placementKey(
  { length, spacing, margin, width, height, places, arrangement }: Placement,
  view: View | undefined,
  reading: string,
): string {
  return JSON.stringify(
    [
      length,
      spacing,
      margin,
      width,
      height,
      places,
      arrangement ?? null,
      view?.width,
      view?.height,
      reading,
    ],
    (_key, value) => (Object.is(value, -0) ? "-0" : value),
  );
}

/** The style layers a block is drawn with: the defaults, the workspace's rules, then its manifest's. */
export function styleLayers(
  graphical: ReadonlyView<Graphical>,
  manifest: Block["manifest"],
): (ReadonlyView<Graphical> | undefined)[] {
  return [DEFAULT_LAYER, graphical, manifestLayer(manifest)];
}

/**
 * The drawing of a block: its manifest drawn at its placement with the
 * default layer, the workspace's `graphical` and the manifest's own
 * (`manifestLayer`: its styles and rules), from lowest to highest, for the
 * pane `pane` of the canvas showing it (its `view`, the placement's `view`;
 * layout's default view without one) where the manifest draws an ancestor
 * card, whose automatic proportion alone reads it (and only then is the
 * pane read, so a reaction drawing any other manifest never follows it), and
 * with the pane's reading of flow control for the block (`readingOf`; none
 * without one), which fades what it does not read. Blocks are
 * immutable, so the drawing is memoized per block and redrawn only when the
 * workspace's `graphical`, the metrics, the pane or the reading change.
 * `overrides` replace members of the block's placement (a resize measuring
 * the content at another length or with no size request). Every drawing is
 * also kept by its manifest and its placement's values, the `RECENT` last
 * of a manifest: a resize measures one block at many placements whenever
 * the pointer rests and on release, and the block its preview stores draws
 * one of them again. A placement with a size request is drawn from the
 * drawing of the same placement without one (`sizedDrawing`), so a block
 * resized around its content lays nothing out again.
 */
export function drawingOf(
  block: Block,
  graphical: ReadonlyView<Graphical>,
  metrics: FontMetrics,
  overrides?: Partial<Block>,
  pane?: PaneSource,
): Drawing {
  const manifest = overrides?.manifest ?? block.manifest;
  // Only an ancestor card's default proportion reads the pane (section 8.9): a manifest drawing
  // none is drawn once, whatever the pane.
  const view = containersOf(manifest).ancestorCards.length === 0 ? undefined : pane?.view;
  const reading = pane?.readingOf?.(block) ?? null;
  const read = readingKey(reading);
  if (overrides === undefined) {
    const memo = drawings.get(block);
    if (
      memo !== undefined &&
      memo.graphical === graphical &&
      memo.metrics === metrics &&
      memo.view === view &&
      memo.reading === read
    ) {
      return memo.drawing;
    }
  }
  const placement = { ...block, ...overrides };
  let recent = placed.get(placement.manifest);
  if (recent === undefined) {
    recent = new Map();
    placed.set(placement.manifest, recent);
  }
  const key = placementKey(placement, view, read);
  let memo = recent.get(key);
  recent.delete(key);
  if (memo === undefined || memo.graphical !== graphical || memo.metrics !== metrics) {
    // A size request changes the block's own size alone (`sizedDrawing`): drawn from its content.
    const drawing =
      placement.width === null && placement.height === null
        ? draw(
            placement.manifest,
            {
              length: placement.length,
              spacing: placement.spacing,
              margin: placement.margin,
              width: null,
              height: null,
              places: placement.places,
              arrangement: placement.arrangement ?? null,
              ...(view === undefined ? {} : { view }),
            },
            styleLayers(graphical, placement.manifest),
            metrics,
            reading,
          )
        : sizedDrawing(
            drawingOf(block, graphical, metrics, { ...overrides, width: null, height: null }, pane),
            placement,
          );
    memo = { graphical, metrics, view, reading: read, drawing };
  }
  recent.set(key, memo);
  for (const oldest of recent.keys()) {
    if (recent.size <= RECENT) break;
    recent.delete(oldest);
  }
  if (overrides === undefined) drawings.set(block, memo);
  return memo.drawing;
}

/**
 * The element descriptors of a drawing (writers' `toDescriptors`),
 * memoized by the drawing; an element another drawing holds at the same
 * index (a block resized around its content keeps every element but its
 * own) gives the same descriptor objects, written once.
 */
export function descriptorsOf(drawing: Drawing): readonly Descriptor[] {
  let found = descriptors.get(drawing);
  if (found === undefined) {
    const all: Descriptor[] = [];
    drawing.elements.forEach((element, index) => {
      let own = written.get(element);
      if (own?.index !== index) {
        own = { index, descriptors: elementDescriptors(element, index) };
        written.set(element, own);
      }
      for (const descriptor of own.descriptors) all.push(descriptor);
    });
    found = all;
    descriptors.set(drawing, found);
  }
  return found;
}

/**
 * Where the node of `block` drawn as `drawing` lies: a block's `x`, `y` are
 * the canvas position of its place origin (`docs/drawing.md` in
 * TimeToShare, section 8.6), which lies at `drawing.origin` in the block, so
 * a block that grows left or up moves nothing it holds.
 */
export function nodePosition(
  block: Pick<Block, "x" | "y" | "scale">,
  drawing: Drawing,
): { x: number; y: number } {
  return {
    x: block.x - drawing.origin.x * block.scale,
    y: block.y - drawing.origin.y * block.scale,
  };
}

/** A raised ancestor card and the entries it draws, in drawing order. */
export interface RaisedCard<E> {
  readonly box: DrawnBox;
  readonly entries: readonly E[];
}

/**
 * The entries of a block in the layers it shows them in (`stackingOf`):
 * `below`, every entry no raised card draws, in drawing order, then each
 * displayed ancestor card of the root `root` (`raisedRoot`, or the root a
 * raise is folding back, `Unfolding.root`) in record order with the
 * entries it draws (its rectangle and its drawing, the record's range).
 * With no root, or a root without a displayed ancestor card, `below` is
 * `entries` itself (the same array) and nothing is raised. The drawing is
 * never changed: only the order and the layers the block shows it in.
 */
export function raisedLayers<E extends { readonly descriptor: Descriptor }>(
  entries: readonly E[],
  drawing: Drawing,
  root: string | null,
): { readonly below: readonly E[]; readonly raised: readonly RaisedCard<E>[] } {
  if (root === null) return { below: entries, raised: [] };
  const cards = drawing.boxes.filter((box) => isAncestorCard(box) && box.address.id === root);
  const holding = (entry: E) =>
    cards.find(({ range }) => {
      const { element } = entry.descriptor.source;
      return range.start <= element && element < range.end;
    });
  const raised = cards.flatMap((box) => {
    const drawn = entries.filter((entry) => holding(entry) === box);
    return drawn.length === 0 ? [] : [{ box, entries: drawn }];
  });
  if (raised.length === 0) return { below: entries, raised: [] };
  return { below: entries.filter((entry) => holding(entry) === undefined), raised };
}
