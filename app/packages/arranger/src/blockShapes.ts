import type { Drawing } from "@timetoalign/tilie-layout";
import type { Descriptor } from "@timetoalign/tilie-writers";
import { ADDRESS_ATTRIBUTES, attributeText } from "@timetoalign/tilie-writers";
import type { BandBox } from "./boxes.ts";
import { boxKey, isDisplayed, keyedBox } from "./boxes.ts";
import type { Entry } from "./entries.svelte.ts";
import { domValue } from "./entries.svelte.ts";
import { SOURCE_ATTRIBUTE } from "./gesture.ts";

/**
 * The copies a block node draws of its drawing's elements, none of them
 * addressed: the marks' outlines, the halos of selected strokes, the zones
 * boundaries are hit in, a reordered card's ghost, and the shapes a mark
 * copies, keyed.
 */

/** How much wider than its stroke a selected stroke's halo is, and how opaque. */
const HALO_WIDENING = 3;
const HALO_OPACITY = "0.35";

/** How much wider than its tick the zone a boundary is hit in is. */
const HIT_WIDENING = 4;

/** The attributes of a rectangle's outline. */
const OUTLINE = ["x", "y", "width", "height", "rx"];

/** Whether `name` is one of the attributes a descriptor writes its address with. */
function isAddressAttribute(name: string): boolean {
  return ADDRESS_ATTRIBUTES.some((attribute) => attribute === name);
}

/**
 * A mark's shape: its box's rectangle and corner radius, or its line with
 * every attribute but the address's, so a mark is never read as the element.
 */
export function shapeOf(entry: Entry): Record<string, string> {
  return Object.fromEntries(
    Object.entries(entry.attributes).filter(([name]) =>
      entry.descriptor.tag === "rect" ? OUTLINE.includes(name) : !isAddressAttribute(name),
    ),
  );
}

/**
 * The halo of a selected stroke: a copy of its shape, no address, a wider
 * translucent stroke and no fill, drawn under the stroke where the stroke's
 * layer allows it, so the selection follows the stroke and never shows a box
 * (no `filter`, which is rastered again at every zoom step). Its stroke's
 * colour is the selection's, the canvas's token `--tilie-selection` its
 * class `tilie-halo` takes (`canvas.css`), so it keeps no stroke of its own.
 */
export function haloOf(entry: Entry): Record<string, string> {
  const own = Number(entry.attributes["stroke-width"] ?? 1);
  const attributes = Object.fromEntries(
    Object.entries(shapeOf(entry)).filter(
      ([name]) => !name.startsWith("marker") && name !== "stroke",
    ),
  );
  return {
    ...attributes,
    fill: "none",
    "stroke-opacity": HALO_OPACITY,
    "stroke-width": attributeText(own + HALO_WIDENING),
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
}

/**
 * The zone a boundary's tick is hit in: a copy of the tick, unpainted, its
 * stroke `HIT_WIDENING` wider, so that a tick a few units long and one wide
 * is still found by the pointer; it starts at the line's edge as the tick
 * does, so the line itself stays the line's.
 */
export function hitZoneOf(entry: Entry): Record<string, string> {
  const own = Number(entry.attributes["stroke-width"] ?? 1);
  const attributes = Object.fromEntries(
    Object.entries(shapeOf(entry)).filter(([name]) => name !== "stroke"),
  );
  return {
    ...attributes,
    stroke: "transparent",
    "stroke-width": attributeText(own + HIT_WIDENING),
    "pointer-events": "stroke",
    [SOURCE_ATTRIBUTE]: String(entry.index),
  };
}

/**
 * A band mark's corner radius: that of the card holding the band, as the
 * cascade styles it; square where the card is not drawn.
 */
export function radiusOf(shown: Drawing, band: BandBox): number {
  const card = band.holder === null ? undefined : keyedBox(shown, band.holder);
  if (card === undefined || !isDisplayed(card)) return 0;
  const element = shown.elements[card.range.start];
  return element?.type === "card" ? element.style.rx : 0;
}

/** A ghost's attributes: those of its descriptor, its address's left out. */
export function ghostAttributesOf(descriptor: Descriptor): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [name, value] of descriptor.attrs) {
    if (!isAddressAttribute(name)) attributes[name] = domValue(value);
  }
  return attributes;
}

/**
 * The entries a mark copies: each frame's and card's own rectangle by its
 * box's place key (`boxKey`), each segment boundary's line by its address's
 * key (`addressKey`). Made whole for each array of entries and never changed
 * after, so it is a plain map.
 */
export function shapesOf(entries: readonly Entry[]): ReadonlyMap<string, readonly Entry[]> {
  const found = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key =
      entry.box !== undefined
        ? boxKey(entry.box)
        : entry.role === "boundary"
          ? entry.addressKey
          : null;
    if (key === null) continue;
    found.set(key, [...(found.get(key) ?? []), entry]);
  }
  return found;
}
