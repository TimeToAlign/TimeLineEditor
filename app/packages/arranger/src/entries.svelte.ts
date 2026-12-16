/**
 * What a block node draws of its drawing, kept so that a change redraws
 * only what it changes. Each descriptor becomes one entry, computed once
 * per drawing (`entriesOf`), so that a change that keeps the drawing (a
 * selection, a hover, a box's preview) hands the node the same entries and
 * its loops do nothing. What the moment adds to an element (selected,
 * affected, outside the edited element, hidden under a reordered card's
 * copy) is held per element key (`EntryFlags`) and written onto the
 * elements whose flags a change changes, so no element renders again. A
 * reorder's slide measures
 * the elements only while a reorder slides (`Slides`).
 */

import type { ElementAddress, Manifest } from "@timetoalign/tilie-core";
import { addressKey } from "@timetoalign/tilie-core";
import type { Drawing, DrawnBox, Role } from "@timetoalign/tilie-layout";
import { shapeBox, showsSelection } from "@timetoalign/tilie-layout";
import type { Attribute, AttributeValue, Descriptor } from "@timetoalign/tilie-writers";
import { attributeText, type Owner, ownerOf, roleOf } from "@timetoalign/tilie-writers";
import type { AnimationConfig } from "svelte/animate";
import type { Attachment } from "svelte/attachments";
import { SOURCE_ATTRIBUTE } from "./gesture.ts";

/** One drawn descriptor with what every render reads of it, computed once per drawing. */
export interface Entry {
  readonly descriptor: Descriptor;
  /** Its index among the drawing's descriptors, which its element writes (`SOURCE_ATTRIBUTE`). */
  readonly index: number;
  /**
   * `<address key>#<tag>#<n>`, `n` counting the earlier descriptors of that address and tag
   * (`addressKey`).
   */
  readonly key: string;
  /** The element address it carries (its source's), `{}` for the background. */
  readonly address: ElementAddress;
  /** Its address's key (`addressKey`), computed once per drawing. */
  readonly addressKey: string;
  readonly role: Role;
  readonly attributes: Readonly<Record<string, string>>;
  /** The frame or card whose own rectangle it draws; `undefined` for anything else. */
  readonly box: DrawnBox | undefined;
  /** The named timestamp or MatchStamp it draws a part of (`ownerOf`); `null` for anything else. */
  readonly owner: Owner | null;
  /**
   * The keys of the addresses whose selection it shows: its owner's and what
   * a press on it selects (`Owner.selects`); none without an owner.
   */
  readonly ownerKeys: readonly string[];
  /**
   * Whether, selected, it takes a halo: a line, path or polygon drawn by its
   * stroke (a stroked rectangle is a box, outlined; a shape or text without a
   * stroke glows behind its fill).
   */
  readonly stroked: boolean;
}

/** Whether a role is a box's own rectangle: a frame's or a card's, never a card's shadow. */
export function isBoxShape(role: Role): boolean {
  return role === "frame" || role === "card";
}

/**
 * A descriptor attribute as the DOM receives it: numbers, points and path
 * data are written as the SVG writer writes them; strings are passed as they
 * are, since the DOM escapes nothing it sets through `setAttribute`.
 */
export function domValue(value: AttributeValue): string {
  return typeof value === "string" ? value : attributeText(value);
}

const ownersByManifest = new WeakMap<Manifest, Map<string, Owner | null>>();

/**
 * The owners (`ownerOf`) of the addresses of `manifest` read so far, by
 * address key: a redraw of the same manifest (a new length, a new size)
 * resolves no address again.
 */
function ownersIn(manifest: Manifest): Map<string, Owner | null> {
  let found = ownersByManifest.get(manifest);
  if (found === undefined) {
    found = new Map();
    ownersByManifest.set(manifest, found);
  }
  return found;
}

const keysOfAddresses = new WeakMap<ElementAddress, string>();

/**
 * The key (`addressKey`) of `address`, computed once per address object:
 * addresses are never changed in place, and a drawing at another length
 * draws most of its elements with the address objects of the one before.
 */
function keyOf(address: ElementAddress): string {
  let key = keysOfAddresses.get(address);
  if (key === undefined) {
    key = addressKey(address);
    keysOfAddresses.set(address, key);
  }
  return key;
}

/** Whether two attribute values write the same text: equal numbers or strings, or equal points or path data. */
function sameValue(a: AttributeValue, b: AttributeValue): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a.length !== b.length) return false;
  for (let at = 0; at < a.length; at += 1) {
    const p = a[at];
    const q = b[at];
    if (p === undefined || q === undefined) return false;
    if (Array.isArray(p) || Array.isArray(q)) {
      if (!Array.isArray(p) || !Array.isArray(q) || !samePoint(p, q)) return false;
    } else if (!("command" in p) || !("command" in q) || !sameCommand(p, q)) {
      return false;
    }
  }
  return true;
}

function samePoint(p: readonly number[], q: readonly number[]): boolean {
  return p[0] === q[0] && p[1] === q[1];
}

function sameCommand(
  p: { readonly command: string; readonly points: readonly (readonly number[])[] },
  q: { readonly command: string; readonly points: readonly (readonly number[])[] },
): boolean {
  if (p.command !== q.command || p.points.length !== q.points.length) return false;
  return p.points.every((point, at) => {
    const other = q.points[at];
    return other !== undefined && samePoint(point, other);
  });
}

/**
 * The attributes of `descriptor` as the DOM receives them (`domValue`), read
 * from `before`, the entry of the same key in an earlier drawing of the same
 * manifest, where it wrote the same attribute names in the same order: each
 * attribute whose value is unchanged keeps `before`'s text, only what changed
 * is formatted again, and where nothing changed `before`'s very attributes
 * are kept.
 */
function attributesFrom(
  descriptor: Descriptor,
  before: Entry | undefined,
): Readonly<Record<string, string>> {
  const { attrs } = descriptor;
  const old = before?.descriptor.attrs;
  if (before === undefined || old === undefined || !sameNames(old, attrs)) return written(attrs);
  let attributes: Record<string, string> | null = null;
  for (let at = 0; at < attrs.length; at += 1) {
    const [name, value] = attrs[at] as Attribute;
    if (sameValue((old[at] as Attribute)[1], value) || namedAfter(attrs, at)) continue;
    attributes ??= { ...before.attributes };
    attributes[name] = domValue(value);
  }
  return attributes ?? before.attributes;
}

/** Whether two attribute lists name the same attributes in the same order. */
function sameNames(a: readonly Attribute[], b: readonly Attribute[]): boolean {
  if (a.length !== b.length) return false;
  for (let at = 0; at < a.length; at += 1) {
    if ((a[at] as Attribute)[0] !== (b[at] as Attribute)[0]) return false;
  }
  return true;
}

/** Whether an attribute after the `at`th of `attrs` has its name: the last of a name is written. */
function namedAfter(attrs: readonly Attribute[], at: number): boolean {
  const name = (attrs[at] as Attribute)[0];
  for (let later = at + 1; later < attrs.length; later += 1) {
    if ((attrs[later] as Attribute)[0] === name) return true;
  }
  return false;
}

/** The attributes `attrs` as the DOM receives them (`domValue`), each name once, its last value. */
function written(attrs: readonly Attribute[]): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [name, value] of attrs) attributes[name] = domValue(value);
  return attributes;
}

/** The keys of the addresses whose selection an entry owned by `owner` shows (`Entry.ownerKeys`). */
function ownerKeysOf(owner: Owner | null): readonly string[] {
  return owner === null ? [] : [...new Set([owner.address, owner.selects].map(addressKey))];
}

/**
 * The entry of `descriptor`, the `index`th of `drawing` drawn from `manifest`, its address's key
 * `key` and its own `entryKey`;
 * `before` the entry of the same key in an earlier drawing of `manifest`, whose address-derived
 * values and unchanged attribute texts it keeps.
 */
function entryOf(
  manifest: Manifest,
  drawing: Drawing,
  descriptor: Descriptor,
  index: number,
  key: string,
  entryKey: string,
  before: Entry | undefined,
): Entry {
  const { address, element } = descriptor.source;
  const role = roleOf(descriptor);
  const same = before !== undefined && before.addressKey === key ? before : undefined;
  let owner = same?.owner;
  if (owner === undefined) {
    const owners = ownersIn(manifest);
    owner = owners.get(key);
    if (owner === undefined) {
      owner = ownerOf(manifest, address);
      owners.set(key, owner);
    }
  }
  const attributes = attributesFrom(descriptor, same);
  const { stroke } = attributes;
  return {
    descriptor,
    index,
    key: entryKey,
    address,
    addressKey: key,
    role,
    attributes,
    box: isBoxShape(role) ? shapeBox(drawing, element) : undefined,
    owner,
    ownerKeys: same?.ownerKeys ?? ownerKeysOf(owner),
    stroked: descriptor.tag !== "rect" && stroke !== undefined && stroke !== "none",
  };
}

/**
 * The entries keyed last for a manifest, with each one's `<address key>#<tag>`
 * and its count `n` by index, and those entries by key, made when first asked.
 */
interface Previous {
  readonly entries: readonly Entry[];
  readonly pairs: readonly string[];
  readonly counts: Uint32Array;
  byKey: Map<string, Entry> | null;
}

/**
 * How many manifests keep the entries keyed last for them: a block at a new
 * length is keyed again for the same manifest, while a command, an undo or a
 * redo gives it another, so the manifests of the blocks redrawn last suffice,
 * and the undo history's manifests pin no entries.
 */
export const KEYED_MANIFESTS = 16;

/** The entries `keyed` made last for each of the `KEYED_MANIFESTS` manifests keyed last, oldest first. */
const previousOf = new Map<Manifest, Previous>();

/** The entry made last for each descriptor, per manifest. */
const madeIn = new WeakMap<Manifest, WeakMap<Descriptor, Entry>>();

/** The entry keyed `key` among `previous`. */
function previousEntry(previous: Previous, key: string): Entry | undefined {
  if (previous.byKey === null) {
    previous.byKey = new Map(previous.entries.map((entry) => [entry.key, entry]));
  }
  return previous.byKey.get(key);
}

/**
 * Each descriptor with a key that survives a redraw, so that a reorder of a
 * group's members or of a timeline's bands moves their elements, which
 * slide to their new places, rather than redrawing them. A descriptor an
 * earlier drawing of the same manifest wrote (writers' descriptor objects
 * kept per element, `descriptorsOf`) at the same index under the same key,
 * holding the same box, keeps its entry object, so its element is not
 * rendered again. Any other descriptor whose key the entries keyed last for
 * the manifest hold, while it is one of the `KEYED_MANIFESTS` manifests
 * keyed last (a drawing at another length), keeps that entry's owner,
 * owner keys and every attribute text whose value is unchanged (`entryOf`),
 * and at the same index with the same address and tag its key's strings.
 */
function keyed(manifest: Manifest, drawing: Drawing, descriptors: readonly Descriptor[]): Entry[] {
  const seen = new Map<string, number>();
  const previous = previousOf.get(manifest);
  let made = madeIn.get(manifest);
  if (made === undefined) {
    made = new WeakMap();
    madeIn.set(manifest, made);
  }
  const pairs: string[] = [];
  const counts = new Uint32Array(descriptors.length);
  const entries = descriptors.map((descriptor, index) => {
    const { address, element } = descriptor.source;
    const prior = previous?.entries[index];
    const samePlace =
      prior !== undefined && prior.address === address && prior.descriptor.tag === descriptor.tag;
    const key = samePlace ? prior.addressKey : keyOf(address);
    const pair = (samePlace ? previous?.pairs[index] : undefined) ?? `${key}#${descriptor.tag}`;
    const n = seen.get(pair) ?? 0;
    seen.set(pair, n + 1);
    pairs.push(pair);
    counts[index] = n;
    const sameKey = samePlace && previous?.counts[index] === n;
    const entryKey = sameKey ? prior.key : `${pair}#${n}`;
    const kept = made.get(descriptor);
    if (
      kept !== undefined &&
      kept.index === index &&
      kept.key === entryKey &&
      (!isBoxShape(kept.role) || kept.box === shapeBox(drawing, element))
    ) {
      return kept;
    }
    const earlier =
      kept ??
      (sameKey ? prior : previous === undefined ? undefined : previousEntry(previous, entryKey));
    const entry = entryOf(manifest, drawing, descriptor, index, key, entryKey, earlier);
    made.set(descriptor, entry);
    return entry;
  });
  previousOf.delete(manifest);
  previousOf.set(manifest, { entries, pairs, counts, byKey: null });
  for (const oldest of previousOf.keys()) {
    if (previousOf.size <= KEYED_MANIFESTS) break;
    previousOf.delete(oldest);
  }
  return entries;
}

interface Keyed {
  readonly manifest: Manifest;
  readonly drawing: Drawing;
  readonly entries: readonly Entry[];
}

const keyedByDescriptors = new WeakMap<readonly Descriptor[], Keyed>();

/**
 * The entries of `descriptors`, the descriptors of `drawing` drawn from
 * `manifest` (`keyed`), computed once: the same three objects give the same
 * array of the same entries. Manifests, drawings and descriptor lists are
 * never changed in place, so nothing goes stale.
 */
export function entriesOf(
  manifest: Manifest,
  drawing: Drawing,
  descriptors: readonly Descriptor[],
): readonly Entry[] {
  const found = keyedByDescriptors.get(descriptors);
  if (found !== undefined && found.manifest === manifest && found.drawing === drawing) {
    return found.entries;
  }
  const entries = keyed(manifest, drawing, descriptors);
  keyedByDescriptors.set(descriptors, { manifest, drawing, entries });
  return entries;
}

/** The entries below the raised cards split where a leaving card is drawn (`splitBelow`). */
export interface Below {
  /** The block's own rectangle, drawn under everything. */
  readonly backdrop: readonly Entry[];
  /** Every other entry, in drawing order. */
  readonly rest: readonly Entry[];
}

const belowByEntries = new WeakMap<readonly Entry[], Below>();

/** `entries` split into the block's rectangle and the rest, once per array of entries. */
export function splitBelow(entries: readonly Entry[]): Below {
  let found = belowByEntries.get(entries);
  if (found === undefined) {
    found = {
      backdrop: entries.filter((entry) => entry.role === "block"),
      rest: entries.filter((entry) => entry.role !== "block"),
    };
    belowByEntries.set(entries, found);
  }
  return found;
}

/** An element shows the selection, its own address's or its owner's (`isSelected`). */
export const SELECTED = 1;
/** An element goes with the selection on Delete. */
export const AFFECTED = 2;
/** An element lies outside the edited group or timeline. */
export const OUTSIDE = 4;
/** An element is hidden under the copy of the card a reorder moves. */
export const HIDDEN = 8;

/** What the flags of a drawing's elements are read from at one moment. */
export interface FlagSource {
  /** The selected element addresses, by their keys. */
  readonly selected: ReadonlyMap<string, ElementAddress>;
  /** The keys of the addresses removing the selection also removes. */
  readonly affected: ReadonlySet<string>;
  /** The keys of the addresses inside the edited element; `null` where nothing is outside. */
  readonly inside: ReadonlySet<string> | null;
  /** The descriptors hidden under a reordered card's copy. */
  readonly hidden: ReadonlySet<Descriptor>;
}

/**
 * Whether `entry` shows the selection `selected`: its own address selected
 * (`showsSelection`), or the named timestamp or MatchStamp it draws a part of.
 */
export function isSelected(entry: Entry, selected: ReadonlyMap<string, ElementAddress>): boolean {
  return (
    showsSelection(entry.role, entry.addressKey, selected) ||
    entry.ownerKeys.some((key) => selected.has(key))
  );
}

/** The flags of each of `entries` read from `source`, by the entry's index. */
export function flagsOf(entries: readonly Entry[], source: FlagSource): Uint8Array {
  const flags = new Uint8Array(entries.length);
  const { selected, affected, inside, hidden } = source;
  for (const entry of entries) {
    let bits = 0;
    if (selected.size > 0 && isSelected(entry, selected)) bits |= SELECTED;
    if (affected.has(entry.addressKey)) bits |= AFFECTED;
    if (inside !== null && !inside.has(entry.addressKey)) bits |= OUTSIDE;
    if (hidden.size > 0 && hidden.has(entry.descriptor)) bits |= HIDDEN;
    flags[entry.index] = bits;
  }
  return flags;
}

/**
 * The flags of the elements a block node draws, by element key, written
 * onto the elements themselves (`writeFlags`): each element's attachment
 * (`writer`) registers it while it is mounted and writes the flags held for
 * its key, and holding new flags (`hold`) writes the flags that differ onto
 * the registered elements, each attribute once. A change of the selection
 * that marks or unmarks thousands of elements (a part's measures, affected
 * by its removal) so costs one write per attribute it changes: no element
 * is rendered again, and no reactive value per element is set, scheduled
 * and run. A registered element always carries the flags held for its key.
 */
export class EntryFlags {
  /** The element drawn for each key, while it is mounted. */
  readonly #elements = new Map<string, Element>();
  readonly #writers = new Map<string, Attachment<Element>>();
  /** The entries and the flags held last (`flagsOf`, by entry index), and each entry's index by key. */
  #held: readonly Entry[] = [];
  #heldFlags: Uint8Array = new Uint8Array(0);
  #indexOf: ReadonlyMap<string, number> = new Map();

  /** The flags held for the element keyed `key` (`writtenFlags`); none for a key not held. */
  of(key: string): number {
    const index = this.#indexOf.get(key);
    const entry = index === undefined ? undefined : this.#held[index];
    return entry === undefined ? 0 : writtenFlags(entry, this.#heldFlags[entry.index] ?? 0);
  }

  /**
   * The attachment of the element keyed `key`: it registers the element
   * while it is mounted and writes the flags held for the key onto it. One
   * function per key, so that a redraw finds the same attachment; it reads
   * no reactive value, so it runs once per element mounted.
   */
  writer(key: string): Attachment<Element> {
    let found = this.#writers.get(key);
    if (found === undefined) {
      found = (element) => {
        this.#elements.set(key, element);
        writeFlags(element, 0, this.of(key));
        return () => {
          if (this.#elements.get(key) === element) this.#elements.delete(key);
        };
      };
      this.#writers.set(key, found);
    }
    return found;
  }

  /**
   * Hold `flags` (`flagsOf`) for `entries` and write the flags that differ
   * from those held onto the registered elements; the attachments of keys
   * no longer drawn are dropped. For the entries held last, only the
   * indices whose flags differ are visited.
   */
  hold(entries: readonly Entry[], flags: Uint8Array): void {
    if (entries === this.#held) {
      const before = this.#heldFlags;
      this.#heldFlags = flags;
      for (let index = 0; index < flags.length; index += 1) {
        const was = before[index] ?? 0;
        const now = flags[index] ?? 0;
        const entry = entries[index];
        if (was === now || entry === undefined) continue;
        this.#write(entry.key, writtenFlags(entry, was), writtenFlags(entry, now));
      }
      return;
    }
    const indexOf = new Map(entries.map((entry) => [entry.key, entry.index]));
    for (const entry of entries) {
      this.#write(entry.key, this.of(entry.key), writtenFlags(entry, flags[entry.index] ?? 0));
    }
    for (const key of [...this.#writers.keys()]) {
      if (!indexOf.has(key)) this.#writers.delete(key);
    }
    this.#held = entries;
    this.#heldFlags = flags;
    this.#indexOf = indexOf;
  }

  /** Write the flags `after` onto the element keyed `key`, where it is mounted, carrying `before`. */
  #write(key: string, before: number, after: number): void {
    if (before === after) return;
    const element = this.#elements.get(key);
    if (element !== undefined) writeFlags(element, before, after);
  }
}

/** The flags of `entry` its element writes: `bits` without the selection of a box. */
function writtenFlags(entry: Entry, bits: number): number {
  return isBoxShape(entry.role) ? bits & ~SELECTED : bits;
}

/**
 * Write the flags `after` (`writtenFlags`) onto `element`, which carries
 * `before`: `visibility` while it is hidden under a reordered card's copy,
 * `data-selected`, `data-affected` and `data-outside`, each set or removed
 * only where its flag differs.
 */
function writeFlags(element: Element, before: number, after: number): void {
  const changed = before ^ after;
  if ((changed & HIDDEN) !== 0) writeFlag(element, "visibility", "hidden", after & HIDDEN);
  if ((changed & SELECTED) !== 0) writeFlag(element, "data-selected", "", after & SELECTED);
  if ((changed & AFFECTED) !== 0) writeFlag(element, "data-affected", "", after & AFFECTED);
  if ((changed & OUTSIDE) !== 0) writeFlag(element, "data-outside", "", after & OUTSIDE);
}

/** Set attribute `name` of `element` to `value` where `on` is not 0, else remove it. */
function writeFlag(element: Element, name: string, value: string, on: number): void {
  if (on !== 0) element.setAttribute(name, value);
  else element.removeAttribute(name);
}

/**
 * What an element of the drawing renders as attributes, in this order: its
 * own attributes, those of its motion (`moved`), `pointer-events` where it
 * lets the pointer `through`, and the index of its source
 * (`SOURCE_ATTRIBUTE`). Its flags are no attributes it renders: its
 * attachment writes them (`EntryFlags.writer`).
 */
export function elementAttributes(
  entry: Entry,
  own: Readonly<Record<string, string>>,
  moved: Readonly<Record<string, string>>,
  through: boolean,
): Record<string, string | undefined> {
  return {
    ...own,
    ...moved,
    "pointer-events": through ? "none" : undefined,
    [SOURCE_ATTRIBUTE]: String(entry.index),
  };
}

/** A CSS declaration list (`transform: …; opacity: …`) as a Web Animations keyframe. */
function keyframeOf(css: string): Keyframe {
  const keyframe: Keyframe = {};
  for (const part of css.split(";")) {
    const at = part.indexOf(":");
    if (at < 0) continue;
    const property = part
      .slice(0, at)
      .trim()
      .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    keyframe[property] = part.slice(at + 1).trim();
  }
  return keyframe;
}

/**
 * The slide of a reorder: where each element lies before a redraw
 * (`measure`), then, once the redraw is in the DOM, each that moved slides
 * from there (`play`), as Svelte's `animate:` does, but measured only when
 * a slide is asked for rather than on every redraw. A redraw stops every
 * slide still running, so an element moved at once always lies where it is
 * drawn.
 */
export class Slides {
  #from: Map<Element, DOMRect> | null = null;
  readonly #running = new Map<Element, Animation>();

  /** Where each of `elements` lies on the screen now, before a redraw moves it. */
  measure(elements: Iterable<Element>): void {
    const from = new Map<Element, DOMRect>();
    for (const element of elements) from.set(element, element.getBoundingClientRect());
    this.#from = from;
  }

  /**
   * After a redraw: stop every slide still running; then each element
   * measured before it, still drawn, whose box moved slides by the motion
   * `config` gives it (`null`: none), from where it lay to where it lies.
   */
  play(
    config: (element: Element, rects: { from: DOMRect; to: DOMRect }) => AnimationConfig | null,
  ): void {
    for (const animation of this.#running.values()) animation.cancel();
    this.#running.clear();
    const from = this.#from;
    this.#from = null;
    if (from === null) return;
    for (const [element, before] of from) {
      if (!element.isConnected) continue;
      const after = element.getBoundingClientRect();
      if (
        before.left === after.left &&
        before.right === after.right &&
        before.top === after.top &&
        before.bottom === after.bottom
      ) {
        continue;
      }
      const motion = config(element, { from: before, to: after });
      if (motion === null) continue;
      const animation = this.#slide(element, motion);
      if (animation !== null) this.#running.set(element, animation);
    }
  }

  /** Stop every slide. */
  stop(): void {
    for (const animation of this.#running.values()) animation.cancel();
    this.#running.clear();
    this.#from = null;
  }

  /**
   * `motion` run on `element` as Web Animations keyframes, sampled at
   * 60 per second through its easing and held at its end until it finishes,
   * when it is removed; `null` for a motion that takes no time.
   */
  #slide(element: Element, motion: AnimationConfig): Animation | null {
    const { delay = 0, duration = 0, easing = (t: number) => t, css } = motion;
    if (css === undefined || (duration === 0 && delay === 0)) return null;
    const steps = Math.max(1, Math.ceil(duration / (1000 / 60)));
    const keyframes: Keyframe[] = [];
    for (let step = 0; step <= steps; step += 1) {
      const t = easing(step / steps);
      keyframes.push(keyframeOf(css(t, 1 - t)));
    }
    const animation = element.animate(keyframes, { duration, delay, fill: "both" });
    animation.onfinish = () => {
      animation.cancel();
      if (this.#running.get(element) === animation) this.#running.delete(element);
    };
    return animation;
  }
}
