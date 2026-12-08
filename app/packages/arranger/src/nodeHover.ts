import type { BlockId, Manifest } from "@timetoalign/tilie-core";
import type { Drawing } from "@timetoalign/tilie-layout";
import type { DrawingPoint, Hover } from "./boxes.ts";
import { bandUnder, hitOf, hoverOf, isAffordance, pressSelection } from "./boxes.ts";
import type { Editing } from "./editing.ts";
import { sourceAt } from "./gesture.ts";
import type { NameDrawing } from "./nameFlag.ts";
import { nameDrawingOf } from "./nameFlag.ts";
import type { ChunkRef, ChunkZone } from "./ribbons.ts";
import { chunkOf, chunksAt } from "./ribbons.ts";

/** What a block node's hover reads of it. */
export interface HoverContext {
  readonly block: BlockId;
  readonly manifest: Manifest;
  readonly drawing: Drawing;
  readonly editing: Editing | null;
  /** The keys of the addresses inside the edited element. */
  readonly inside: ReadonlySet<string>;
  /** Where the pointer shows a chunk (`chunkZones`). */
  readonly zones: readonly ChunkZone[];
  /** How far around a chunk's line the pointer still shows it, in drawing units. */
  readonly reach: number;
}

/** What the pointer is over in a block's drawing. */
export interface PointerOver {
  /** The box, boundary and band it highlights. */
  readonly hover: Hover;
  /** The drawing of the name under it (`nameDrawingOf`); `null` off every name. */
  readonly name: NameDrawing | null;
  /**
   * The chunks of virtual cards under it: the chunk of the element hit (its
   * label, leader or boundary), else every chunk whose zone holds the
   * pointer, its line widened by `reach` (`chunksAt`).
   */
  readonly chunks: readonly ChunkRef[];
}

/**
 * What the pointer over the element `target`, at the drawing point `point`,
 * is over (the descriptor under it, `sourceAt`): the hover marks a band in
 * every view where a press there lies inside the edited element.
 */
export function pointerOver(
  target: EventTarget | null,
  point: DrawingPoint,
  context: HoverContext,
): PointerOver {
  const { block, manifest, drawing, editing, inside } = context;
  const source = sourceAt(target);
  const hit = hitOf(block, drawing, source, point, editing);
  const pressedInside = pressSelection(hit, editing, inside) !== null;
  const hover = hoverOf(hit, pressedInside ? bandUnder(drawing, hit, point, editing) : null);
  const named = source !== null && !isAffordance(source);
  const name = named && source.type === "name" ? nameDrawingOf(drawing, source.element) : null;
  const chunk = named ? chunkOf(manifest, source.address) : null;
  const chunks = chunk !== null ? [chunk] : chunksAt(context.zones, point, context.reach);
  return { hover, name, chunks };
}

/** Whether two hovers highlight the same box, boundary and band. */
export function sameHover(left: Hover, right: Hover): boolean {
  return (
    left.box === right.box &&
    left.boundary === right.boundary &&
    left.band === right.band &&
    left.bandHolder === right.bandHolder
  );
}

/** Whether two lists of chunks name the same chunks in the same order. */
export function sameChunks(left: readonly ChunkRef[], right: readonly ChunkRef[]): boolean {
  return (
    left.length === right.length &&
    left.every(
      (chunk, at) => chunk.timeline === right[at]?.timeline && chunk.index === right[at]?.index,
    )
  );
}
