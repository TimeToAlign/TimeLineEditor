import type { BandBox, Drawing } from "@timetoalign/tilie-layout";
import { boxKey, isDisplayed, keyedBox } from "@timetoalign/tilie-layout";
import type { Descriptor } from "@timetoalign/tilie-writers";
import { ADDRESS_ATTRIBUTES, attributeText } from "@timetoalign/tilie-writers";
import type { Entry } from "./entries.svelte.ts";
import { domValue } from "./entries.svelte.ts";
import type { HitZones } from "./gesture.ts";

/**
 * The copies a block node draws of its drawing's elements, none of them
 * addressed: the marks' outlines, the halos of selected strokes, a
 * reordered card's ghost, and the shapes a mark copies, keyed; and the
 * zones boundaries are hit in, found by calculation (`BoundaryZones`).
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

/** The geometry of a boundary's zone in its own units: its tick, `HIT_WIDENING` wider. */
interface Zone {
  /** The index its tick's element names (`SOURCE_ATTRIBUTE`). */
  readonly index: number;
  readonly entry: Entry;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  /** Half the widened stroke's width. */
  readonly half: number;
  /** The tick's dash pattern, its count even; `null` for a solid stroke. */
  readonly dashes: readonly number[] | null;
  /** The left and right edges of the zone's own bounds. */
  readonly left: number;
  readonly right: number;
  /** Its place in drawing order among the zones. */
  readonly place: number;
}

/**
 * A stroke's dash pattern as SVG reads `stroke-dasharray`: `null` (solid)
 * where it is absent, holds a negative or unreadable value, or sums to
 * zero; an odd count repeated once.
 */
function dashesOf(text: string | undefined): readonly number[] | null {
  if (text === undefined || text === "none") return null;
  const values = text
    .split(/[\s,]+/)
    .filter((part) => part !== "")
    .map(Number);
  if (values.length === 0 || values.some((value) => !(value >= 0))) return null;
  if (values.reduce((sum, value) => sum + value, 0) === 0) return null;
  return values.length % 2 === 0 ? values : [...values, ...values];
}

/** Whether the distance `s` along a dashed stroke lies on a dash, its ends included. */
function onDash(dashes: readonly number[], s: number): boolean {
  const period = dashes.reduce((sum, value) => sum + value, 0);
  let at = s - Math.floor(s / period) * period;
  for (let i = 0; i < dashes.length; i += 1) {
    const length = dashes[i] as number;
    if (i % 2 === 0 && at <= length) return true;
    if (at < length) return false;
    at -= length;
  }
  return false;
}

/**
 * The zone a boundary's tick is hit in, as `pointer-events: stroke` hits an
 * unpainted copy of the tick whose stroke is `HIT_WIDENING` wider (its width
 * written as an attribute, so read back from that text): a tick a few units
 * long and one wide is still found by the pointer. Its caps are butt, so it
 * starts at the line's edge as the tick does and the line itself stays the
 * line's. `null` for a tick of no length, which a butt stroke does not draw.
 */
function zoneOf(entry: Entry, place: number): Zone | null {
  const { attributes } = entry;
  const x1 = Number(attributes.x1 ?? 0);
  const y1 = Number(attributes.y1 ?? 0);
  const x2 = Number(attributes.x2 ?? 0);
  const y2 = Number(attributes.y2 ?? 0);
  if (x1 === x2 && y1 === y2) return null;
  const width = Number(attributeText(Number(attributes["stroke-width"] ?? 1) + HIT_WIDENING));
  const half = width / 2;
  // A stroke's bounds: for a segment, its ends offset by half the width across it.
  const length = Math.hypot(x2 - x1, y2 - y1);
  const across = (Math.abs(y2 - y1) / length) * half;
  return {
    index: entry.index,
    entry,
    x1,
    y1,
    x2,
    y2,
    half,
    dashes: dashesOf(attributes["stroke-dasharray"]),
    left: Math.min(x1, x2) - across,
    right: Math.max(x1, x2) + across,
    place,
  };
}

/** Whether `zone` holds the point `(x, y)` of its own units, its edges included. */
function holds(zone: Zone, x: number, y: number): boolean {
  const dx = zone.x2 - zone.x1;
  const dy = zone.y2 - zone.y1;
  const length = Math.hypot(dx, dy);
  const s = ((x - zone.x1) * dx + (y - zone.y1) * dy) / length;
  if (s < 0 || s > length) return false;
  if (Math.abs((x - zone.x1) * dy - (y - zone.y1) * dx) / length > zone.half) return false;
  return zone.dashes === null || onDash(zone.dashes, s);
}

/** An affine matrix `[a, b, c, d, e, f]` as SVG writes one. */
type Affine = readonly [number, number, number, number, number, number];

/** The product `m × n`: `n` applied first. */
function times(m: Affine, n: Affine): Affine {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/**
 * The matrix of a `transform` attribute made of `matrix(…)` and
 * `translate(…)`, the only functions a motion writes (`placedAttributes`,
 * `morphTransform`); `null` for any other.
 */
export function affineOf(transform: string): Affine | null {
  let result: Affine = [1, 0, 0, 1, 0, 0];
  const pattern = /(matrix|translate)\(([^)]*)\)/g;
  let rest = transform;
  for (const [whole, name, list] of transform.matchAll(pattern)) {
    rest = rest.replace(whole, "");
    const values = (list as string)
      .split(/[\s,]+/)
      .filter((part) => part !== "")
      .map(Number);
    if (values.some((value) => !Number.isFinite(value))) return null;
    if (name === "matrix") {
      if (values.length !== 6) return null;
      result = times(result, values as unknown as Affine);
    } else {
      if (values.length < 1 || values.length > 2) return null;
      result = times(result, [1, 0, 0, 1, values[0] as number, values[1] ?? 0]);
    }
  }
  return rest.trim() === "" ? result : null;
}

/** The point `(x, y)` taken back through `m`; `null` where `m` is singular (nothing drawn through it is hit). */
function inverseAt(m: Affine, x: number, y: number): { x: number; y: number } | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (det === 0) return null;
  const u = x - m[4];
  const v = y - m[5];
  return { x: (m[3] * u - m[2] * v) / det, y: (m[0] * v - m[1] * u) / det };
}

/**
 * Where a block node's boundaries are hit, found by calculation instead of
 * by an element per boundary: each boundary's zone (`zoneOf`) lies above
 * every element drawn before the raised cards and below everything drawn
 * after them; where zones overlap, the later in drawing order is the one
 * hit. At rest the zones are found through an index of their left edges;
 * while a motion moves elements (`moving`), each zone is taken through the
 * `transform` it moves by (`transformOf`), one by one. Nothing is computed
 * before the first query.
 */
export class BoundaryZones implements HitZones {
  readonly #entries: readonly Entry[];
  /** The zones in drawing order; made at the first query, so a drawing never pointed at makes none. */
  #made: readonly Zone[] | null = null;
  readonly #above: (index: number) => boolean;
  readonly #moving: () => boolean;
  readonly #transformOf: (entry: Entry) => string | undefined;
  /** The zones by their left edge, and the widest zone's width; made at the first query. */
  #byLeft: readonly Zone[] | null = null;
  #widest = 0;

  /**
   * The zones of `entries`, the boundaries drawn below the raised cards in
   * drawing order; `above` says whether the element naming a source index
   * is drawn above the zones.
   */
  constructor(
    entries: readonly Entry[],
    above: (index: number) => boolean,
    moving: () => boolean,
    transformOf: (entry: Entry) => string | undefined,
  ) {
    this.#entries = entries;
    this.#above = above;
    this.#moving = moving;
    this.#transformOf = transformOf;
  }

  get #zones(): readonly Zone[] {
    if (this.#made === null) {
      const zones: Zone[] = [];
      for (const entry of this.#entries) {
        const zone = zoneOf(entry, zones.length);
        if (zone !== null) zones.push(zone);
      }
      this.#made = zones;
    }
    return this.#made;
  }

  above(index: number): boolean {
    return this.#above(index);
  }

  at(point: { readonly x: number; readonly y: number }): number | null {
    return this.#moving() ? this.#movedAt(point) : this.#restingAt(point);
  }

  /** The last zone in drawing order holding `point`, each zone where it rests. */
  #restingAt(point: { readonly x: number; readonly y: number }): number | null {
    const zones = this.#indexed();
    // The first zone whose left edge lies at or past `point.x − widest`.
    let low = 0;
    let high = zones.length;
    const from = point.x - this.#widest;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if ((zones[middle] as Zone).left < from) low = middle + 1;
      else high = middle;
    }
    let found: Zone | null = null;
    let order = -1;
    for (let at = low; at < zones.length; at += 1) {
      const zone = zones[at] as Zone;
      if (zone.left > point.x) break;
      if (point.x > zone.right || !holds(zone, point.x, point.y)) continue;
      if (zone.place > order) {
        order = zone.place;
        found = zone;
      }
    }
    return found?.index ?? null;
  }

  /** The last zone in drawing order holding `point`, each zone where its motion has it now. */
  #movedAt(point: { readonly x: number; readonly y: number }): number | null {
    for (let at = this.#zones.length - 1; at >= 0; at -= 1) {
      const zone = this.#zones[at] as Zone;
      const transform = this.#transformOf(zone.entry);
      let local: { x: number; y: number } | null = point;
      if (transform !== undefined) {
        const matrix = affineOf(transform);
        local = matrix === null ? null : inverseAt(matrix, point.x, point.y);
      }
      if (local !== null && holds(zone, local.x, local.y)) return zone.index;
    }
    return null;
  }

  #indexed(): readonly Zone[] {
    if (this.#byLeft === null) {
      this.#byLeft = [...this.#zones].sort((a, b) => a.left - b.left);
      this.#widest = this.#zones.reduce(
        (widest, zone) => Math.max(widest, zone.right - zone.left),
        0,
      );
    }
    return this.#byLeft;
  }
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
