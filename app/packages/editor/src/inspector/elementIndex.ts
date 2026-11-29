/**
 * The keys of a manifest's elements (core's `indexOf(manifest).elements`),
 * indexed once per manifest so that what the Properties tab asks of one
 * timeline, one address or one type reads that one's keys, never every key
 * of the manifest: each list holds the keys that meet its condition, in the
 * order of the manifest's keys, so a filter of a list by a test that implies
 * its condition gives what a filter of every key gives.
 */

import type { Facet, Manifest } from "@timetoalign/tilie-core";
import { addressKey, indexOf } from "@timetoalign/tilie-core";
import type { ElementKey } from "@timetoalign/tilie-core/drawing";
import type { ElementType } from "@timetoalign/timetoshare";

const NONE: readonly ElementKey[] = [];

/** The keys of a manifest's elements by address, type, timeline, parent and root. */
export class ElementIndex {
  /** Every key, in the manifest's order. */
  readonly elements: readonly ElementKey[];
  readonly #ancestry: ReadonlyMap<string, readonly string[]>;
  readonly #byAddress = new Map<string, ElementKey[]>();
  readonly #byType = new Map<ElementType | null, ElementKey[]>();
  readonly #byTimeline = new Map<string, ElementKey[]>();
  readonly #byParent = new Map<string, ElementKey[]>();
  readonly #byRoot = new Map<string, ElementKey[]>();
  readonly #byWithin = new Map<string, Map<ElementType | null, ElementKey[]>>();
  /** The address key (`addressKey`) of each key. */
  readonly #texts = new Map<ElementKey, string>();
  /** The position in `elements` of each key at an address, by the address's key. */
  readonly #positions = new Map<string, number[]>();

  constructor(manifest: Manifest) {
    const { elements, ancestry } = indexOf(manifest);
    this.elements = elements;
    this.#ancestry = ancestry;
    elements.forEach((key, position) => {
      const text = addressKey(key.address);
      this.#texts.set(key, text);
      push(this.#byAddress, text, key);
      const positions = this.#positions.get(text);
      if (positions === undefined) this.#positions.set(text, [position]);
      else positions.push(position);
      push(this.#byType, key.type, key);
      const within = new Set<string>();
      if (key.group !== undefined) within.add(key.group);
      if (key.window !== undefined) within.add(key.window);
      if (key.timeline !== null) for (const id of this.ancestry(key.timeline)) within.add(id);
      for (const id of within) {
        let byType = this.#byWithin.get(id);
        if (byType === undefined) {
          byType = new Map();
          this.#byWithin.set(id, byType);
        }
        push(byType, key.type, key);
      }
      if (key.timeline === null) return;
      push(this.#byTimeline, key.timeline, key);
      const ids = this.ancestry(key.timeline);
      const parent = ids.at(-2);
      if (ids.length > 1 && parent !== undefined) push(this.#byParent, parent, key);
      const root = ids[0];
      if (root !== undefined) push(this.#byRoot, root, key);
    });
  }

  /** The IDs from the root of `timeline`'s tree down to it; a virtual timeline's itself. */
  ancestry(timeline: string): readonly string[] {
    return this.#ancestry.get(timeline) ?? [timeline];
  }

  /** The keys whose address has the key `text` (`addressKey`). */
  at(text: string): readonly ElementKey[] {
    return this.#byAddress.get(text) ?? NONE;
  }

  /** The keys of type `type`. */
  ofType(type: ElementType | null): readonly ElementKey[] {
    return this.#byType.get(type) ?? NONE;
  }

  /** The keys belonging to the timeline `timeline` (`ElementKey.timeline`). */
  on(timeline: string): readonly ElementKey[] {
    return this.#byTimeline.get(timeline) ?? NONE;
  }

  /** The keys belonging to a timeline whose parent (`ancestry`) is `parent`. */
  belowParent(parent: string): readonly ElementKey[] {
    return this.#byParent.get(parent) ?? NONE;
  }

  /** The keys belonging to a timeline of the tree whose root (`ancestry`) is `root`. */
  inTree(root: string): readonly ElementKey[] {
    return this.#byRoot.get(root) ?? NONE;
  }

  /**
   * The keys of type `type` a selector `within: id` can match (core's
   * `selectorMatches`): those a group `id`'s frame holds (`ElementKey.group`), those a virtual
   * timeline `id`'s windows show (`ElementKey.window`), and those of a
   * timeline whose ancestry holds `id`.
   */
  within(id: string, type: ElementType | null): readonly ElementKey[] {
    return this.#byWithin.get(id)?.get(type) ?? NONE;
  }

  /** The address key (`addressKey`) of `key`, one of the manifest's keys. */
  textOf(key: ElementKey): string {
    return this.#texts.get(key) ?? addressKey(key.address);
  }

  /**
   * The keys whose address has one of the keys `texts` (`addressKey`), in
   * the manifest's order, each place in it once however many of `texts`
   * name its address.
   */
  atAny(texts: Iterable<string>): ElementKey[] {
    const positions = new Set<number>();
    for (const text of texts)
      for (const position of this.#positions.get(text) ?? []) positions.add(position);
    return [...positions]
      .sort((left, right) => left - right)
      .flatMap((position) => {
        const key = this.elements[position];
        return key === undefined ? [] : [key];
      });
  }
}

/** Add `key` to the list of `at` in `lists`. */
function push<K>(lists: Map<K, ElementKey[]>, at: K, key: ElementKey): void {
  const list = lists.get(at);
  if (list === undefined) lists.set(at, [key]);
  else list.push(key);
}

const indexes = new WeakMap<Manifest, ElementIndex>();

/** The index of `manifest`'s element keys, made once per manifest (which is never changed). */
export function elementIndexOf(manifest: Manifest): ElementIndex {
  let found = indexes.get(manifest);
  if (found === undefined) {
    found = new ElementIndex(manifest);
    indexes.set(manifest, found);
  }
  return found;
}

const belowByManifest = new WeakMap<
  Manifest,
  WeakMap<HeldFacet, ReadonlyMap<string, ReadonlySet<Facet>>>
>();

/** The facet of the band a key of `manifest` is held in, or `undefined` for none that counts. */
export type HeldFacet = (manifest: Manifest, key: ElementKey) => Facet | undefined;

/**
 * For each timeline of `manifest`, the facets `held` gives some key of a
 * timeline below it (a timeline other than itself whose ancestry holds it),
 * read once per manifest and `held` function: whether a descendant of `T`
 * holds an element of a facet is then one lookup, not a pass over every key.
 */
export function facetsBelow(
  manifest: Manifest,
  held: HeldFacet,
): ReadonlyMap<string, ReadonlySet<Facet>> {
  let byHeld = belowByManifest.get(manifest);
  if (byHeld === undefined) {
    byHeld = new WeakMap();
    belowByManifest.set(manifest, byHeld);
  }
  let found = byHeld.get(held);
  if (found === undefined) {
    const index = elementIndexOf(manifest);
    const below = new Map<string, Set<Facet>>();
    for (const key of index.elements) {
      const { timeline } = key;
      if (timeline === null) continue;
      const facet = held(manifest, key);
      if (facet === undefined) continue;
      for (const above of index.ancestry(timeline)) {
        if (above === timeline) continue;
        let facets = below.get(above);
        if (facets === undefined) {
          facets = new Set();
          below.set(above, facets);
        }
        facets.add(facet);
      }
    }
    found = below;
    byHeld.set(held, found);
  }
  return found;
}
