/**
 * What an element a block node draws hits: a descriptor of the drawing,
 * read by its source (`source.ts`), or an affordance the canvas shows
 * beside the drawing. The boxes and what they hold are layout's
 * (`hits.ts` there); this module adds only what reads a descriptor.
 */

import type { BlockId, Editing, ElementAddress } from "@timetoalign/tilie-core";
import { assertNever, bandTimelineOf, inBlock } from "@timetoalign/tilie-core";
import type { Drawing, DrawingPoint, Hit, Role } from "@timetoalign/tilie-layout";
import { bandAt, blockBox, boxAt, shapeBox } from "@timetoalign/tilie-layout";
import type { Descriptor } from "./descriptors.ts";
import type { DescriptorSource } from "./source.ts";

/**
 * What an affordance of the canvas stands for: a named timestamp the
 * drawing draws nothing of (`affordancesOf`), shown by the canvas alone, so
 * it names no element of the drawing, only the timestamp's address.
 */
export interface AffordanceSource {
  readonly kind: "affordance";
  /** The named timestamp's address `{id}`. */
  readonly address: ElementAddress;
}

/** What an element of a block node draws: a descriptor of the drawing, or an affordance. */
export type CanvasSource = DescriptorSource | AffordanceSource;

/** Whether `source` is an affordance's rather than a descriptor's. */
export function isAffordance(source: CanvasSource): source is AffordanceSource {
  return "kind" in source;
}

/**
 * What a descriptor draws, read from its source: the block's background, a
 * frame, a card's own rectangle, a card's shadow, a segment's boundary line,
 * else an element.
 */
export function roleOf(descriptor: Descriptor): Role {
  const { type, role } = descriptor.source;
  switch (type) {
    case "block":
      return "block";
    case "frame":
      return "frame";
    case "card":
    case "ancestor_card":
      return role === "shadow" ? "shadow" : "card";
    case "boundary":
      return "boundary";
    case "timeline":
    case "child":
    case "ancestor":
    case "map":
    case "region":
    case "jump":
    case "break":
    case "section_break":
    case "barline":
    case "cross_section":
    case "wedge":
    case "alignment_anchor":
    case "leader":
    case "elision":
    case "ellipsis":
    case "symbol":
    case "fork":
    case "name":
    case "label":
      return "element";
    default:
      return assertNever(type);
  }
}

/**
 * What the element of source `source` hits in block `block`, drawn as
 * `drawing`: the frame or card a descriptor draws (its rectangle, or a
 * card's shadow), else the element it draws, classified by the drawing's
 * containers; for an affordance the element of its address, the named
 * timestamp (no box, no boundary); the block itself where nothing carrying
 * an element's address is hit (`source` null, or the block's background).
 * With `point` (in the drawing's units), also the displayed frame or card
 * on top under it (`boxAt`).
 *
 * A band is hit only in the timeline editor of its timeline, when `editing`,
 * the innermost open editor, is that editor in this block
 * (`bandTimelineOf`): where the hit is a container (the block, a frame, a
 * card), the band of the edited timeline whose rectangle holds
 * `point` (`bandAt`) is hit instead, so a drawn element is always hit before
 * a band.
 */
export function hitOf(
  block: BlockId,
  drawing: Drawing,
  source: CanvasSource | null,
  point?: DrawingPoint,
  editing: Editing | null = null,
): Hit {
  const within = point === undefined ? null : boxAt(drawing, point);
  const descriptor = source === null || isAffordance(source) ? null : source;
  const element = source === null || descriptor?.type === "block" ? null : source.address;
  const box =
    element === null
      ? (blockBox(drawing) ?? null)
      : descriptor?.type === "frame" ||
          descriptor?.type === "card" ||
          descriptor?.type === "ancestor_card"
        ? (shapeBox(drawing, descriptor.element) ?? null)
        : null;
  const timeline = bandTimelineOf(block, editing);
  const band =
    box === null || point === undefined || timeline === null
      ? null
      : bandAt(drawing, timeline, point);
  if (band !== null) {
    return {
      block,
      kind: "band",
      address: inBlock(block, band.address),
      box: band,
      boundary: false,
      within,
    };
  }
  if (element === null) {
    return { block, kind: "block", address: { block }, box, boundary: false, within };
  }
  return {
    block,
    kind: box?.kind ?? "element",
    address: inBlock(block, element),
    box,
    // A mark may carry a boundary's `{id: S, part: ["start"]}` form, but it is no boundary line.
    boundary: descriptor?.type === "boundary",
    within,
  };
}
