/**
 * Selectors and the cascade of the `graphical` layers
 * (`docs/drawing.md` in TimeToShare, sections 2.1 to 2.5).
 *
 * The cascade runs on each drawing of an element at its own place in the
 * tree of sections 2.1 and 8.1, and the drawing code supplies that place:
 * for every drawing it calls `cascade.resolve(key, parent)` once, with
 *
 * - `key`, the drawing's `ElementKey`, built by core from the key of the
 *   element holding it: `BLOCK_KEY` for the block, `unownedKey(type,
 *   address, holder)` for a title, an alignment anchor's line or its label,
 *   `frameKey(group)` for a group's frame, `elementKey(type, address,
 *   timeline, holder, map?)` for every element of a timeline (a card, a
 *   line, an ancestor line, a mark, a map, a region, a segment's node, …),
 *   `bandKey(timeline, facet, holder)` for one of a timeline's five bands,
 *   `textKey(owner, "name" | "label")` for an element's own text. Its
 *   `inside` is the **holder chain**, the types of every element holding it,
 *   outermost first, and it is the only thing the selector member `inside`
 *   reads;
 * - `parent`, the style `resolve` gave the drawing of its holder (the
 *   element its key was built from), or `undefined` for the block.
 *
 * Drawings that share an address (a timeline drawn as an ancestor line and
 * as a line of its own, a member's start marked on its own line and on an
 * ancestor line) are keyed separately: they match the same `addresses`, `within`
 * and `element`, but each inherits from its own `parent` and matches
 * `inside` by its own chain.
 *
 * A declaration's `flow` (section 2.4) is no style a drawing takes: which
 * card is switched is read from the manifest's own layer by core
 * (`cardFlow`, `switchOf`), and the cascade leaves it unset.
 */

import { addressKey, type ReadonlyView } from "@timetoalign/tilie-core";
import { type ElementKey, selectorMatches } from "@timetoalign/tilie-core/drawing";
import type { Declaration, ElementType, Graphical, Selector } from "@timetoalign/timetoshare";

/** The cascaded value of every property on one element. */
export interface Style {
  readonly stroke: string;
  readonly "stroke-width": number;
  readonly "stroke-dasharray": string;
  readonly fill: string;
  readonly opacity: number;
  readonly "font-size": number;
  readonly rx: number;
  readonly shadow: string;
  readonly display: "inline" | "none";
  readonly content: string;
  readonly "max-width": number | "none";
  /**
   * The degrees a wedge is turned about its tip (section 6.6); `null` where no rule sets it,
   * which the wedge reads as its initial value: −45 on a groupstamp's wedge, 0 on any other.
   */
  readonly rotation: number | null;
  /** Which elisions a card or a frame draws (section 8.9), read by `card`, `ancestor_card` and `frame`. */
  readonly "elision-mode": "auto" | "full" | "proportional" | "custom";
  /** The proportion of the elisions an ancestor card derives, or `auto` (section 8.9). */
  readonly "elision-proportion": number | "auto";
  /** The depths an ancestor card derives its elisions on, `auto` or positive integers (section 8.9). */
  readonly "elision-depths": string;
  /** The `display` of every elision a card derives: `none`, or elision display words (section 8.9). */
  readonly "elision-display": string;
  /**
   * Which labels of its stack a flow line or a jump draws, and whether a jump's arcs draw their
   * labels: `none`, or the words `name`, `id` and `label` (section 6.4, Flow labels).
   */
  readonly "label-display": string;
  /** The length of each tick of a boundary, from its line's edge outwards (section 6.6). */
  readonly "tick-length": number;
  /** The side of its line a boundary ticks on: above (the segment labels' side), below or both. */
  readonly "tick-side": "above" | "below" | "both";
}

/**
 * The initial value of every property: what a drawing's style holds for a
 * property that no rule sets and that it does not inherit from its holder.
 */
export const INITIAL_STYLE: Style = {
  stroke: "none",
  "stroke-width": 1,
  "stroke-dasharray": "none",
  fill: "none",
  opacity: 1,
  "font-size": 9,
  rx: 0,
  shadow: "none",
  display: "inline",
  content: "none",
  "max-width": "none",
  rotation: null,
  "elision-mode": "custom",
  "elision-proportion": "auto",
  "elision-depths": "auto",
  "elision-display": "ellipsis name",
  "label-display": "name label",
  "tick-length": 4,
  "tick-side": "above",
};

type StyleValues = { -readonly [Property in keyof Style]?: Style[Property] };

/**
 * One style property: whether an element without a value of its own takes
 * its holder's (section 2.5), else the initial value; and how a declaration
 * sets it. A parent's `Style` holds every property, so the
 * same setter copies an inherited value.
 */
interface StyleProperty {
  readonly inherits: boolean;
  readonly set: (values: StyleValues, declaration: Declaration | Style) => void;
}

/** Every style property, the one table of what the cascade sets and what it inherits. */
const STYLE_PROPERTIES = {
  stroke: {
    inherits: true,
    set: (values, declaration) => {
      if (declaration.stroke !== undefined) values.stroke = declaration.stroke;
    },
  },
  "stroke-width": {
    inherits: true,
    set: (values, declaration) => {
      if (declaration["stroke-width"] !== undefined)
        values["stroke-width"] = declaration["stroke-width"];
    },
  },
  "stroke-dasharray": {
    inherits: true,
    set: (values, declaration) => {
      if (declaration["stroke-dasharray"] !== undefined)
        values["stroke-dasharray"] = declaration["stroke-dasharray"];
    },
  },
  fill: {
    inherits: true,
    set: (values, declaration) => {
      if (declaration.fill !== undefined) values.fill = declaration.fill;
    },
  },
  opacity: {
    inherits: false,
    set: (values, declaration) => {
      if (declaration.opacity !== undefined) values.opacity = declaration.opacity;
    },
  },
  "font-size": {
    inherits: true,
    set: (values, declaration) => {
      if (declaration["font-size"] !== undefined) values["font-size"] = declaration["font-size"];
    },
  },
  rx: {
    inherits: false,
    set: (values, declaration) => {
      if (declaration.rx !== undefined) values.rx = declaration.rx;
    },
  },
  shadow: {
    inherits: false,
    set: (values, declaration) => {
      if (declaration.shadow !== undefined) values.shadow = declaration.shadow;
    },
  },
  display: {
    inherits: false,
    set: (values, declaration) => {
      if (declaration.display !== undefined) values.display = declaration.display;
    },
  },
  content: {
    inherits: false,
    set: (values, declaration) => {
      if (declaration.content !== undefined) values.content = declaration.content;
    },
  },
  "max-width": {
    inherits: false,
    set: (values, declaration) => {
      if (declaration["max-width"] !== undefined) values["max-width"] = declaration["max-width"];
    },
  },
  rotation: {
    inherits: false,
    set: (values, declaration) => {
      if (declaration.rotation !== undefined) values.rotation = declaration.rotation;
    },
  },
  "elision-mode": {
    inherits: false,
    set: (values, declaration) => {
      if (declaration["elision-mode"] !== undefined)
        values["elision-mode"] = declaration["elision-mode"];
    },
  },
  "elision-proportion": {
    inherits: false,
    set: (values, declaration) => {
      if (declaration["elision-proportion"] !== undefined)
        values["elision-proportion"] = declaration["elision-proportion"];
    },
  },
  "elision-depths": {
    inherits: false,
    set: (values, declaration) => {
      if (declaration["elision-depths"] !== undefined)
        values["elision-depths"] = declaration["elision-depths"];
    },
  },
  "elision-display": {
    inherits: false,
    set: (values, declaration) => {
      if (declaration["elision-display"] !== undefined)
        values["elision-display"] = declaration["elision-display"];
    },
  },
  "label-display": {
    inherits: false,
    set: (values, declaration) => {
      if (declaration["label-display"] !== undefined)
        values["label-display"] = declaration["label-display"];
    },
  },
  "tick-length": {
    inherits: false,
    set: (values, declaration) => {
      if (declaration["tick-length"] !== undefined)
        values["tick-length"] = declaration["tick-length"];
    },
  },
  "tick-side": {
    inherits: false,
    set: (values, declaration) => {
      if (declaration["tick-side"] !== undefined) values["tick-side"] = declaration["tick-side"];
    },
  },
} satisfies Record<keyof Style, StyleProperty>;

const PROPERTIES: readonly StyleProperty[] = Object.values(STYLE_PROPERTIES);
const INHERITED = PROPERTIES.filter((property) => property.inherits);

interface Ranked {
  readonly select: ReadonlyView<Selector>;
  readonly set: Declaration;
  readonly rank: readonly number[];
  readonly order: number;
}

/**
 * The rules an element may match by its type, class, region classes and facet, lowest rank first,
 * those naming `addresses` left out; which of the members `domain`, `modality`, `coordinates`,
 * `alternate` and `within` any of them names, and the `inside` types they name: the members of a
 * key that decide among them. `matched` holds the rules matching, by those members' values
 * (`#deciding`).
 */
interface Candidates {
  readonly rules: readonly Ranked[];
  readonly domain: boolean;
  readonly modality: boolean;
  readonly coordinates: boolean;
  readonly alternate: boolean;
  readonly within: boolean;
  readonly inside: readonly ElementType[];
  readonly matched: Map<number | string, Matched>;
}

/**
 * The rules matching a key, lowest rank first, and the styles they give: over no parent, and over
 * each parent style.
 */
interface Matched {
  readonly rules: readonly Ranked[];
  none?: Style;
  readonly over: WeakMap<Style, Style>;
  /** `resolveBand`'s answers, over no parent and over each parent style. */
  noneBand?: BandStyle;
  readonly overBand: WeakMap<Style, BandStyle>;
}

/** A band's style, and whether the band is shown explicitly (`Cascade.resolveBand`). */
interface BandStyle {
  readonly style: Style;
  readonly explicit: boolean;
}

/** A text no two different values share: `null`, `undefined`, or the string's length and itself. */
function part(value: string | boolean | null | undefined): string {
  if (value === null) return "n";
  if (value === undefined) return "u";
  const text = String(value);
  return `${typeof value === "boolean" ? "b" : "s"}${text.length}:${text}`;
}

/**
 * The declarations of `declaration` that paint and never lay out, `stroke`, `stroke-width`,
 * `stroke-dasharray`, `fill` and `opacity`: the only ones a rule naming `alternate` sets
 * (section 2.3).
 */
function painting(declaration: Declaration): Declaration {
  const { stroke, "stroke-width": width, "stroke-dasharray": dashes, fill, opacity } = declaration;
  return {
    ...(stroke === undefined ? {} : { stroke }),
    ...(width === undefined ? {} : { "stroke-width": width }),
    ...(dashes === undefined ? {} : { "stroke-dasharray": dashes }),
    ...(fill === undefined ? {} : { fill }),
    ...(opacity === undefined ? {} : { opacity }),
  };
}

function compareRanks(left: readonly number[], right: readonly number[]): number {
  for (let index = 0; index < left.length; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** No group: what a cascade read on timelines alone takes. */
const NO_GROUPS: ReadonlySet<string> = new Set();

/**
 * The rules of every layer, lowest rank first (section 2.5: layer,
 * `addresses`, `within` depth, `class`, `facet`, `coordinates` or `alternate`, `element`,
 * `inside`, the count of `domain` and `modality`, position). A rule whose selector names
 * `alternate` keeps only its declarations that paint (`painting`, section 2.3): a region's place
 * in its row is known only once the rows are, so such a rule never changes what is displayed or
 * how wide a label is. `ancestry` maps every timeline id to the ids from its root down to it, so
 * its length is the timeline's depth (the roots 1); `groups` holds every group's ID (core's
 * `indexOf(manifest).groups`). The depth of a `within` is 0 for none (and for an ID naming
 * neither), 1 for a group, the timeline's depth plus 1 for a timeline: a group's `within`
 * outranks none and is outranked by every timeline's.
 */
export class Cascade {
  readonly #general: readonly Ranked[];
  readonly #byElement: ReadonlyMap<string, readonly Ranked[]>;
  readonly #byClass: ReadonlyMap<string, readonly Ranked[]>;
  readonly #byFacet: ReadonlyMap<string, readonly Ranked[]>;
  /** The rules naming `addresses`, by each address's `id` (`undefined` for none), then its key. */
  readonly #byAddress: ReadonlyMap<string | undefined, ReadonlyMap<string, readonly Ranked[]>>;
  readonly #ancestry: ReadonlyMap<string, readonly string[]>;
  readonly #groups: ReadonlySet<string>;
  /**
   * The candidates of every signature met so far, by the key's type: `plain` where no rule names
   * the key's class, its region classes or its facet, otherwise by the text of those a rule
   * names; `type` the key's type where a rule names it, else `null`.
   */
  readonly #candidates = new Map<
    ElementType | null,
    {
      readonly type: ElementType | null;
      plain?: Candidates;
      readonly named: Map<string, Candidates>;
    }
  >();

  constructor(
    layers: readonly (ReadonlyView<Graphical> | undefined)[],
    ancestry: ReadonlyMap<string, readonly string[]>,
    groups: ReadonlySet<string> = NO_GROUPS,
  ) {
    this.#ancestry = ancestry;
    this.#groups = groups;
    const ranked: Ranked[] = [];
    layers.forEach((layer, level) => {
      (layer?.rules ?? []).forEach((rule, position) => {
        const found =
          typeof rule.set === "string"
            ? layer?.styles !== undefined && Object.hasOwn(layer.styles, rule.set)
              ? layer.styles[rule.set]
              : undefined
            : rule.set;
        // A style name the layer's `styles` does not hold sets nothing.
        if (found === undefined) return;
        const { select } = rule;
        const set = select.alternate === undefined ? found : painting(found);
        const within =
          select.within === undefined
            ? 0
            : groups.has(select.within)
              ? 1
              : (ancestry.get(select.within)?.length ?? -1) + 1;
        ranked.push({
          select,
          set,
          rank: [
            level,
            select.addresses === undefined ? 0 : 1,
            within,
            select.class === undefined &&
            select.facet === undefined &&
            select.coordinates === undefined &&
            select.alternate === undefined
              ? 0
              : 1,
            select.element === undefined ? 0 : 1,
            select.inside === undefined ? 0 : 1,
            (select.domain === undefined ? 0 : 1) + (select.modality === undefined ? 0 : 1),
            position,
          ],
          order: 0,
        });
      });
    });
    ranked.sort((a, b) => compareRanks(a.rank, b.rank));
    const general: Ranked[] = [];
    const byElement = new Map<string, Ranked[]>();
    const byClass = new Map<string, Ranked[]>();
    const byFacet = new Map<string, Ranked[]>();
    const byAddress = new Map<string | undefined, Map<string, Ranked[]>>();
    const add = (buckets: Map<string, Ranked[]>, key: string, rule: Ranked) => {
      const bucket = buckets.get(key) ?? [];
      bucket.push(rule);
      buckets.set(key, bucket);
    };
    ranked.forEach((rule, order) => {
      const rankedRule: Ranked = { ...rule, order };
      const { select } = rule;
      // A rule naming `addresses` matches only at one of them, so it is found by address alone.
      if (select.addresses !== undefined) {
        for (const address of select.addresses) {
          let byKey = byAddress.get(address.id);
          if (byKey === undefined) {
            byKey = new Map();
            byAddress.set(address.id, byKey);
          }
          const key = addressKey(address);
          // An address named twice by one rule lists it once.
          if (!(byKey.get(key) ?? []).includes(rankedRule)) add(byKey, key, rankedRule);
        }
        return;
      }
      if (select.element !== undefined) add(byElement, select.element, rankedRule);
      if (select.class !== undefined) add(byClass, select.class, rankedRule);
      if (select.facet !== undefined) add(byFacet, select.facet, rankedRule);
      if (
        select.element === undefined &&
        select.class === undefined &&
        select.facet === undefined
      ) {
        general.push(rankedRule);
      }
    });
    this.#general = general;
    this.#byElement = byElement;
    this.#byClass = byClass;
    this.#byFacet = byFacet;
    this.#byAddress = byAddress;
  }

  /** Whether an element matches every member present in a selector. */
  matches(select: ReadonlyView<Selector>, element: ElementKey): boolean {
    return selectorMatches(select, element, this.#ancestry);
  }

  /**
   * The cascaded style of one drawing of an element: `element` its key, with
   * its holder chain; `parent` the cascaded style of its holder's drawing,
   * `undefined` for the block (section 2.5).
   */
  resolve(element: ElementKey, parent: Style | undefined): Style {
    return this.#resolve(element, parent, true);
  }

  /**
   * The cascaded style of an element that has no address, such as a position
   * an editor marks that no named timestamp holds: `resolve` without the
   * rules whose selector names `addresses`, which select addressed
   * elements only. `element`'s own address is not compared.
   */
  resolveUnaddressed(element: ElementKey, parent: Style | undefined): Style {
    return this.#resolve(element, parent, false);
  }

  /**
   * The cascaded style of one of a timeline's bands, as `resolve` gives it,
   * and whether the band is **shown explicitly** (section 6.4, Empty bands):
   * the rule that sets its `display` (section 2.5, step 1), the last in rank
   * order matching it and stating `display`, sets `inline` and its selector
   * names `addresses` or a `within` naming a timeline. A band `inline` by the
   * initial value alone, by a rule `within` a group (one of the cascade's
   * `groups`) or by a rule naming neither, such as the bundle's, is not
   * (section 2.4). Each rule is tested once.
   */
  resolveBand(band: ElementKey, parent: Style | undefined): BandStyle {
    const matched = this.#applied(band, true);
    const known = parent === undefined ? matched.noneBand : matched.overBand.get(parent);
    if (known !== undefined) return known;
    const rule = matched.rules.findLast((candidate) => candidate.set.display !== undefined);
    const resolved: BandStyle = {
      style: this.#styled(matched, parent),
      explicit:
        rule !== undefined &&
        rule.set.display === "inline" &&
        (rule.select.addresses !== undefined ||
          (rule.select.within !== undefined && !this.#groups.has(rule.select.within))),
    };
    if (parent === undefined) matched.noneBand = resolved;
    else matched.overBand.set(parent, resolved);
    return resolved;
  }

  #resolve(element: ElementKey, parent: Style | undefined, addressed: boolean): Style {
    return this.#styled(this.#applied(element, addressed), parent);
  }

  /**
   * The style the rules `matched` give, lowest rank first, over what `parent` passes on; one
   * object for one list of rules over one parent object, since neither is ever changed.
   */
  #styled(matched: Matched, parent: Style | undefined): Style {
    const known = parent === undefined ? matched.none : matched.over.get(parent);
    if (known !== undefined) return known;
    const values: StyleValues = {};
    if (parent !== undefined) for (const property of INHERITED) property.set(values, parent);
    for (const rule of matched.rules) {
      for (const property of PROPERTIES) property.set(values, rule.set);
    }
    const style: Style = { ...INITIAL_STYLE, ...values };
    if (parent === undefined) matched.none = style;
    else matched.over.set(parent, style);
    return style;
  }

  /**
   * The rules matching `element`, lowest rank first; without those naming
   * `addresses` when `addressed` is false. The rules it may match by its type, class, region
   * classes and facet are tested once for each text of the members of a key they read
   * (`Candidates`); a rule naming `addresses` is tested only on a key at one of them.
   */
  #applied(element: ElementKey, addressed: boolean): Matched {
    const candidates = this.#candidatesOf(element);
    const deciding = this.#deciding(candidates, element);
    let matched = candidates.matched.get(deciding);
    if (matched === undefined) {
      matched = {
        rules: candidates.rules.filter((rule) => this.matches(rule.select, element)),
        over: new WeakMap(),
        overBand: new WeakMap(),
      };
      candidates.matched.set(deciding, matched);
    }
    // Most layers select no address, and most addresses state an ID no rule names: the key is
    // written only where one might match.
    const byKey = addressed ? this.#byAddress.get(element.address.id) : undefined;
    if (byKey === undefined) return matched;
    const atAddress = (byKey.get(addressKey(element.address)) ?? []).filter((rule) =>
      this.matches(rule.select, element),
    );
    if (atAddress.length === 0) return matched;
    const rules = [...matched.rules, ...atAddress].sort((left, right) => left.order - right.order);
    return { rules, over: new WeakMap(), overBand: new WeakMap() };
  }

  /**
   * The candidates of `element`'s signature: its type, class, region classes and facet, each
   * only where a rule names it. A rule naming an element type, a class or a facet lies in the
   * bucket of that value, so a value no bucket holds is one no candidate's selector names, and
   * every key with such a value is tested exactly as one without it.
   */
  #candidatesOf(element: ElementKey): Candidates {
    let byType = this.#candidates.get(element.type);
    if (byType === undefined) {
      const named = element.type !== null && this.#byElement.has(element.type);
      byType = { type: named ? element.type : null, named: new Map() };
      this.#candidates.set(element.type, byType);
    }
    const { type } = byType;
    const byClass = this.#byClass;
    const { types } = element;
    const facet = element.facet !== null && this.#byFacet.has(element.facet) ? element.facet : null;
    const plain =
      facet === null &&
      (element.class === null || !byClass.has(element.class)) &&
      (types === undefined || !types.some((name) => byClass.has(name)));
    if (plain && byType.plain !== undefined) return byType.plain;
    const named = plain
      ? []
      : [element.class, ...(types ?? [])].filter(
          (name): name is string => name !== null && byClass.has(name),
        );
    const text = plain ? "" : `${part(facet)}${named.map(part).join("")}`;
    const known = plain ? undefined : byType.named.get(text);
    if (known !== undefined) return known;
    const found = new Set(this.#general);
    if (type !== null) for (const rule of this.#byElement.get(type) ?? []) found.add(rule);
    for (const name of named) for (const rule of byClass.get(name) ?? []) found.add(rule);
    if (facet !== null) for (const rule of this.#byFacet.get(facet) ?? []) found.add(rule);
    const rules = [...found].sort((left, right) => left.order - right.order);
    const names = (member: keyof Selector) =>
      rules.some((rule) => rule.select[member] !== undefined);
    const candidates: Candidates = {
      rules,
      domain: names("domain"),
      modality: names("modality"),
      coordinates: names("coordinates"),
      alternate: names("alternate"),
      within: names("within"),
      inside: [
        ...new Set(
          rules.flatMap(({ select }) => (select.inside === undefined ? [] : [select.inside])),
        ),
      ],
      matched: new Map(),
    };
    if (plain) byType.plain = candidates;
    else byType.named.set(text, candidates);
    return candidates;
  }

  /**
   * What decides among `candidates` on `element`: the members of its key that the candidates'
   * selectors read beyond its signature, each only where one of them names it, and for each
   * `inside` type they name whether its holder chain holds it. A number where those are words of
   * their closed sets, booleans or nothing; a text where one is an ID (`within`) or any other.
   */
  #deciding(candidates: Candidates, element: ElementKey): number | string {
    const domain = candidates.domain ? indexIn(DOMAINS, element.domain) : 0;
    const modality = candidates.modality ? indexIn(MODALITIES, element.modality) : 0;
    const coordinates = candidates.coordinates ? indexIn(COORDINATES, element.coordinates) : 0;
    const alternate = candidates.alternate ? indexIn(ALTERNATES, element.alternate) : 0;
    let held = 0;
    for (const type of candidates.inside) held = 2 * held + (element.inside.includes(type) ? 1 : 0);
    if (!candidates.within && domain >= 0 && modality >= 0 && coordinates >= 0 && alternate >= 0) {
      return (
        (((domain * 3 + modality) * 3 + coordinates) * 3 + alternate) *
          2 ** candidates.inside.length +
        held
      );
    }
    let text = `${held} `;
    if (candidates.domain) text += part(element.domain);
    if (candidates.modality) text += part(element.modality);
    if (candidates.coordinates) text += part(element.coordinates);
    if (candidates.alternate) text += part(element.alternate);
    if (candidates.within) {
      text += `${part(element.timeline)}${part(element.group)}${part(element.window)}`;
    }
    return text;
  }
}

/** The values of `domain`, `modality`, `coordinates` and `alternate` a key may hold, absent first. */
const DOMAINS = [null, "graphical", "logical", "physical"] as const;
const MODALITIES = [null, "continuous", "discrete"] as const;
const COORDINATES = [undefined, "primary", "secondary"] as const;
const ALTERNATES = [undefined, false, true] as const;

/** The place of `value` in `values`, `-1` for none. */
function indexIn(values: readonly unknown[], value: unknown): number {
  return values.indexOf(value);
}
