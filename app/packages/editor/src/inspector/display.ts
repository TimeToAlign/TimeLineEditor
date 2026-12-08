/**
 * The display controls of the Properties tab, every one declared once: what
 * a selected band, a selected flow-control element or a timeline's band
 * list shows of the drawing, and the one `style` a press sends, a rule in
 * the manifest's own layer (TimeToShare's `docs/drawing.md`, sections 2.3
 * to 2.5).
 *
 * A **declaration** (`Declaration`) states the one rule a control writes
 * (its `property` in the rule `select`), the elements it can ever affect
 * (those of its `types` that the rule names) and how its effect is judged
 * (`effect`). One function reads every declaration the same way
 * (`declared`): a control whose rule names no element of the manifest is
 * never relevant and is not offered; an offered control is pressed as the
 * cascade gives its elements (mixed where some of them show what it shows
 * and others not), and is **inert**, shown disabled with its reason, where a
 * press would change nothing drawn in the case at hand. A band's control is
 * never inert: showing a band, even an empty one, is how content is added to
 * it, so what it changes nothing of now is a hint beside it.
 *
 * A band's control **reaches** one timeline, its tree, a group or the
 * whole bundle (`Reach`): its own rule `{element: "band", addresses: [{id:
 * T, facet}]}`, beside it the same display `within` `T`, `{element: "band",
 * facet, within: T}`, which the cascade gives the band of `T` and of every
 * descendant unless a rule of higher rank (a band's own, a deeper `within`)
 * states otherwise, a group's `{element: "band", facet, within: G}`, which
 * the cascade gives every band its frame holds and every timeline's own or
 * tree rule outranks, and a bundle's `{element: "band", facet}`, naming
 * neither, which every one of those outranks (section 2.5). A group's and a
 * bundle's control switch one container's bands as a whole: each reads only
 * the bands of its facet that hold something, each drawing of a band apart
 * (by its address, its group and its holder chain: a timeline that is a
 * member of two groups has a band in each frame), of every timeline whose
 * bands its block's drawing lays out (layout's `presentBands`: every card
 * and member drawing, children included; not a timeline drawn only in
 * ancestor cards, which lay out no band), and the regions band of every
 * ancestor line drawn in a member's card (section 8.3, Bands; layout's
 * `ancestorLineBands`), a group's those its frame holds
 * alone, never a window's, which "From the sources" shows, nor a timeline's
 * whose line is not drawn (a hidden root, a virtual timeline not placed); an
 * empty band is shown through its own timeline's control. A band shows what it holds when it is there, displayed
 * and present as layout lays it out in its block's drawing (`presentBands`:
 * drawing a displayed element, or shown explicitly, section 6.4, Empty
 * bands; an ancestor line's band only drawing one, `ancestorLineBands`) or
 * a child's flow control band displayed (`inRootsBand`), and,
 * for a regions or a conversion maps band holding some, one of them is
 * displayed (the defaults hide the atomic sections, section 4): showing
 * writes the band's rule where the band is hidden or absent,
 * so an empty band appears, and the rule displaying its regions or maps
 * (`{element: type, within: T}`) where none is displayed (`bandCommands`).
 * A timeline's conversion maps band also holds the maps it inherits from
 * its ancestors (section 6.4, Conversion maps; core keys each with the
 * timeline whose band draws it), so its band's control shows and hides
 * them on its own line alone, while a map's own rule names the ancestor's
 * map by its address and so reaches it on the ancestor's line and on every
 * descendant's; a descendant's inherited map is no map of the
 * descendant's own (`inherited`).
 *
 * A virtual timeline's band list also holds, per band, the switch **From
 * the sources** (section 8.10, Windows): the one rule `{facet, inside:
 * "chunk", within: V}` showing that band of every chunk's window, which the
 * defaults hide (`sourcesControl`), never per chunk.
 *
 * A control shows what the cascade gives (layout's `Cascade` over the
 * arranger's `styleLayers`, read on core's keys of the manifest's
 * elements): whether they are displayed, or which labels their
 * `label-display` draws, so a jump's labels are composed with the words a
 * named timestamp's are (`name`, `id`, `label`). An element's control reads
 * every rule, a band's every rule but those naming `addresses`, so an
 * element's own control overrides its band's and the band's shows what
 * its elements take where none states its own. A press writes the
 * control's rule only where needed: it removes the property from that rule
 * when the cascade then gives what the press asks for, else states it
 * there. "Atomic sections" is the rule of section 2.3 alone: pressed while
 * the manifest's own layer states it, written and removed by a press.
 *
 * Whether a press changes anything drawn is read from the list of section
 * 2.4 of the ways one element hides another: an element is reached when
 * none of its holders (its band, its timeline's line, and the children
 * band and line of each ancestor; for a flow-control element of a child
 * also its root's flow control band, which lays it out) is hidden. A
 * control writing elements' `display` affects something when one of its
 * elements is reached (a jump only where it draws an arc, section 2.1); a
 * control writing `label-display` when one of its elements is reached and
 * has the label's text (a flow line also displayed itself); a band's
 * Visible when the band is reached and holds a displayed element.
 */

import type {
  Block,
  ElementAddress,
  Facet,
  Manifest,
  StyleCommand,
  TimelineManifest,
  View,
} from "@timetoalign/tilie-core";
import {
  addressKey,
  addressWords,
  assertNever,
  bandAddress,
  bandOrderOf,
  canonicalText,
  DEFAULT_BAND_ORDER,
  idAddress,
  inBlock,
  indexOf,
  isAtomicSection,
  isCommandError,
  isFacet,
  partAddress,
  preview,
  resolveAddress,
} from "@timetoalign/tilie-core";
import type { ElementKey } from "@timetoalign/tilie-core/drawing";
import { axisCoordinate, compareReal, realOf } from "@timetoalign/tilie-core/numbers";
import type {
  AncestorBand,
  Drawing,
  PaneSource,
  PresentBands,
  Style,
} from "@timetoalign/tilie-layout";
import { ancestorLineBands, Cascade, presentBands } from "@timetoalign/tilie-layout";
import type { Subject } from "@timetoalign/tilie-writers";
import { drawingOf, styleLayers } from "@timetoalign/tilie-writers";
import type { Address, ElementType, Selector } from "@timetoalign/timetoshare";
import { fontMetrics } from "@timetoalign/timetoshare";
import type { ElementIndex } from "./elementIndex.ts";
import { elementIndexOf, facetsBelow } from "./elementIndex.ts";
import type { FlowSubject } from "./flow.ts";
import { bandWord } from "./words.ts";

/** Whose drawing a control shows: a band's elements, one element's, or one rule's. */
type Scope = "band" | "element" | "rule";

/**
 * How far a band's control reaches: the band of its own timeline (`own`),
 * that of the timeline and of every descendant (`tree`, the rule `within`
 * the timeline), every band a group's frame holds (`group`, the rule
 * `within` the group), or that of every timeline its block draws
 * (`bundle`, the rule naming neither `addresses` nor `within`).
 */
export type Reach = "own" | "tree" | "group" | "bundle";

/** What a band's control reaches, with the timeline or the group it reaches from where it reaches one. */
type Reaching =
  | { readonly reach: "own" | "tree"; readonly timeline: string }
  | { readonly reach: "group"; readonly group: string }
  | { readonly reach: "bundle" };

/** The reach of a group's or the bundle's control, which switches one container's bands. */
type ContainerReaching = Extract<Reaching, { readonly reach: "group" | "bundle" }>;

/** The bundle's reach. */
const BUNDLE: ContainerReaching = { reach: "bundle" };

/** Whether a control reaching as `reaching` switches one container's bands as a whole: a group's frame's or the bundle's. */
const switchesContainer = ({ reach }: Reaching): boolean => reach === "group" || reach === "bundle";

/** The property a control writes: whether elements are drawn, or which labels a flow-control element draws. */
type Property = "display" | "label-display";

/**
 * How a control's effect in the case at hand is judged: on its elements
 * being drawn (`drawn`), on their labels' text (`label`, the word of
 * `label-display` it writes), or on what a band holds (`band`, the band's
 * own Visible).
 */
type Effect = "drawn" | "label" | "band";

/** One control, declared once: the rule it writes, the elements it can affect, how its effect is judged. */
interface Declaration {
  readonly word: string;
  readonly label: string;
  readonly property: Property;
  /** The rule a press writes or removes. */
  readonly select: Selector;
  readonly scope: Scope;
  /** The types of the elements it can affect, those the rule's selector names. */
  readonly types: readonly ElementType[];
  readonly effect: Effect;
}

/** A declared control as the case at hand shows it. */
export interface Control extends Declaration {
  /** Every element it shows shows what it shows. */
  readonly pressed: boolean;
  /** Not pressed, though some of its elements show what it shows: drawn mixed (indeterminate). */
  readonly mixed: boolean;
  /** Why a press changes nothing drawn now, the control then disabled; `null` where it changes something. */
  readonly inert: string | null;
  /** What a band's control shows of nothing now, beside it, never disabling it; `null` for none. */
  readonly hint: string | null;
}

/** The controls shown under one key of the Properties tab, in order. */
export interface ControlGroup {
  readonly key: string;
  readonly controls: readonly Control[];
}

/** The rule of section 2.3 showing the atomic sections, which the defaults hide. */
export const ATOMIC_SECTIONS: Selector = { element: "region", class: "tts:AtomicSection" };

/** The words of `label-display` in their canonical order, each with its button's label. */
const LABEL_WORDS = [
  { word: "name", label: "Name" },
  { word: "id", label: "ID" },
  { word: "label", label: "Label" },
] as const;

/** The flow-control element types whose labels `label-display` chooses (section 2.4). */
const LABELLED: readonly ElementType[] = ["break", "section_break", "barline", "jump"];

/** The flow lines, whose labels their line hides (section 2.4, "An element hides its label"). */
const FLOW_LINES: readonly ElementType[] = ["break", "section_break", "barline"];

/** The types a timeline's line is drawn as: a root's, a child's, a segment's without a line (none). */
const LINE_TYPES: readonly (ElementType | null)[] = ["timeline", "child", null];

/** The facet of the band holding each type of element a band holds directly (section 2.1). */
const HELD_BY: { readonly [type in ElementType]?: Facet } = {
  region: "regions",
  map: "conversion_maps",
  wedge: "markers",
  break: "flow_control",
  section_break: "flow_control",
  barline: "flow_control",
  jump: "flow_control",
  symbol: "flow_control",
  fork: "flow_control",
};

/** What each band holds, in words: the elements its timeline's Visible would show. */
const HELD_WORDS: { readonly [facet in Facet]: string } = {
  children: "children",
  conversion_maps: "conversion maps",
  markers: "named timestamps",
  regions: "regions",
  flow_control: "flow-control elements",
};

/**
 * The type of the elements whose display a band's control also shows, by
 * the band's facet: a regions band's regions, a conversion maps band's maps.
 * The other bands show what they hold as soon as they are displayed (their
 * elements have their own controls).
 */
const CONTENT: { readonly [facet in Facet]?: ElementType } = {
  regions: "region",
  conversion_maps: "map",
};

/** One drawn part a display control shows: its element type, its button's label, the part of its address. */
interface Drawn {
  readonly type: ElementType;
  readonly label: string;
  /** The part word of its address beside the element's ID; none for the element itself. */
  readonly part?: "symbol" | "fork";
}

/** What a flow control band's Display controls show, each for every element of the band's tree. */
const BAND_DRAWN: readonly Drawn[] = [
  { type: "jump", label: "Arcs" },
  { type: "symbol", label: "Symbols" },
  { type: "fork", label: "Forks" },
];

/** What a flow-control element's own Display controls show, by its role. */
const ELEMENT_DRAWN: { readonly [role in FlowSubject["element"]["role"]]: readonly Drawn[] } = {
  jump: [
    { type: "jump", label: "Arcs" },
    { type: "symbol", label: "Symbol", part: "symbol" },
    { type: "fork", label: "Fork", part: "fork" },
  ],
  break: [
    { type: "break", label: "Line" },
    { type: "symbol", label: "Symbol", part: "symbol" },
  ],
  section_break: [
    { type: "section_break", label: "Line" },
    { type: "symbol", label: "Symbol", part: "symbol" },
  ],
  barline: [
    { type: "barline", label: "Line" },
    { type: "symbol", label: "Symbol", part: "symbol" },
  ],
  jump_target: [{ type: "symbol", label: "Symbol", part: "symbol" }],
};

/**
 * What the controls of one block read: the block in `view`, the cascade its
 * manifest is drawn with, its manifest's element keys by address, and the
 * bands its drawing at `pane` lays out as present.
 */
class Reading {
  readonly view: View;
  readonly block: Block;
  readonly manifest: Manifest;
  readonly cascade: Cascade;
  /** The canvas's pane the block is drawn at; `undefined` for layout's default view. */
  readonly pane: PaneSource | undefined;
  /** The manifest's element keys by address, type, timeline, parent and root, once per manifest. */
  readonly index: ElementIndex;
  /** The style of each key read, by key. */
  readonly #styles = new Map<ElementKey, Style>();
  /** The block's drawing, drawn when first asked for. */
  #drawn: Drawing | undefined;
  /** The present bands of the block's drawing, read when first asked for. */
  #present: PresentBands | undefined;
  /** The timelines whose bands the block's drawing lays out (`laysOut`), read when first asked for. */
  #laidOut: ReadonlySet<string> | undefined;
  /** The bands of the ancestor lines the block's drawing draws, by address, read when first asked for. */
  #ancestorBands: ReadonlyMap<string, readonly AncestorBand[]> | undefined;
  /** Whether each band read is shown explicitly, by key. */
  readonly #explicit = new Map<ElementKey, boolean>();

  constructor(view: View, block: Block, pane?: PaneSource) {
    this.view = view;
    this.block = block;
    this.pane = pane;
    this.manifest = block.manifest;
    this.cascade = cascadeOf(view.graphical, block.manifest);
    this.index = elementIndexOf(block.manifest);
  }

  /** Every key of the manifest's elements. */
  get elements(): readonly ElementKey[] {
    return this.index.elements;
  }

  /** The keys of the elements at `address` of one of `types`. */
  keysAt(address: ElementAddress, types: readonly (ElementType | null)[]): ElementKey[] {
    return this.index.at(addressKey(address)).filter((key) => types.includes(key.type));
  }

  /** The style the cascade gives `key`. */
  styleOf(key: ElementKey): Style {
    let style = this.#styles.get(key);
    if (style === undefined) {
      style = this.cascade.resolve(key, undefined);
      this.#styles.set(key, style);
    }
    return style;
  }

  /** Whether `key` is displayed by its own `display`. */
  own(key: ElementKey): boolean {
    return this.styleOf(key).display === "inline";
  }

  /**
   * Whether the band `key` is present (section 6.4, Levels and Empty
   * bands), as layout lays it out in the block's drawing (`presentBands`),
   * the one the canvas shows where the view is the canvas's. A band of a
   * timeline that drawing does not draw with a line of its own (its line or
   * a holder of it hidden, a virtual timeline not placed) has no presence to
   * read there: it is present as it would be laid out drawing nothing, where
   * it is shown explicitly (`Cascade.resolveBand`).
   */
  present(key: ElementKey): boolean {
    const { id } = key.address;
    if (id === undefined || key.facet === null) return false;
    if (onAncestorLine(key)) return this.ancestorBandsOf(key).some((band) => band.present);
    const drawn = this.#presentBands().get(id);
    if (drawn !== undefined) return drawn.has(key.facet);
    let explicit = this.#explicit.get(key);
    if (explicit === undefined) {
      explicit = this.cascade.resolveBand(key, undefined).explicit;
      this.#explicit.set(key, explicit);
    }
    return explicit;
  }

  /**
   * The records of the drawings of the ancestor line band `key` in the block's drawing
   * (layout's `ancestorLineBands`), those of the same drawing (`sameDrawing`): none where its
   * line is not drawn (hidden, or its member not drawn); several where one frame draws the line
   * in the cards of two members, which the cascade reads alike.
   */
  ancestorBandsOf(key: ElementKey): readonly AncestorBand[] {
    if (this.#ancestorBands === undefined) {
      const found = new Map<string, AncestorBand[]>();
      for (const band of ancestorLineBands(this.#drawing())) {
        const text = addressKey(band.key.address);
        const known = found.get(text);
        if (known === undefined) found.set(text, [band]);
        else known.push(band);
      }
      this.#ancestorBands = found;
    }
    const drawings = this.#ancestorBands.get(addressKey(key.address)) ?? [];
    return drawings.filter((band) => sameDrawing(band.key, key));
  }

  /** Whether the block's drawing draws `timeline` with a line of its own (`presentBands`). */
  drawn(timeline: string): boolean {
    return this.#presentBands().has(timeline);
  }

  /**
   * Whether the block's drawing lays out the bands of `timeline`: draws it
   * with a line of its own (an axis with its marker, as `presentBands` reads
   * them; an ancestor line is not one) outside ancestor cards (section 8.8),
   * whose drawing lays out no band (`presentBands` records none of theirs).
   */
  laysOut(timeline: string): boolean {
    this.#laidOut ??= new Set(
      this.#drawing().axes.flatMap(({ address, marker, ancestor }) =>
        address.id !== undefined && marker !== null && ancestor === undefined ? [address.id] : [],
      ),
    );
    return this.#laidOut.has(timeline);
  }

  /** The block's drawing at the pane, drawn when first asked for. */
  #drawing(): Drawing {
    this.#drawn ??= drawingOf(this.block, this.view.graphical, fontMetrics, undefined, this.pane);
    return this.#drawn;
  }

  /** The present bands of the block's drawing at the pane. */
  #presentBands(): PresentBands {
    this.#present ??= presentBands(this.#drawing());
    return this.#present;
  }

  /** The IDs from the root of `timeline`'s tree down to it; a virtual timeline's itself. */
  ancestry(timeline: string): readonly string[] {
    return this.index.ancestry(timeline);
  }

  /** The words of `address` in this block, capitalised, as the Journal names it. */
  words(address: ElementAddress): string {
    const words = addressWords(this.view, inBlock(this.block.id, address));
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
}

/** A reading kept, with what it was made for besides its block. */
interface Kept {
  readonly view: View;
  readonly pane: PaneSource | undefined;
  /** The pane's settled size when it was made (`PaneSource.view`), which its drawing is fitted to. */
  readonly settled: unknown;
  readonly reading: Reading;
}

/** The readings made by `readingOf`, a few per block, the latest first. */
const readings = new WeakMap<Block, readonly Kept[]>();

/** How many readings of one block `readingOf` keeps. */
const KEPT_READINGS = 4;

/**
 * The reading of `block` in `view` at `pane` (`Reading`), the one made
 * before where the view, the block, the pane and the pane's settled size
 * are the same objects: views, blocks and manifests are never changed, so
 * what a reading caches (styles, bands present, the drawing) holds, and a
 * new selection in the same view reads none of it again.
 */
function readingOf(view: View, block: Block, pane: PaneSource | undefined): Reading {
  const settled = pane?.view;
  const kept = readings.get(block) ?? [];
  const found = kept.find(
    (item) => item.view === view && item.pane === pane && item.settled === settled,
  );
  if (found !== undefined) return found.reading;
  const reading = new Reading(view, block, pane);
  readings.set(block, [{ view, pane, settled, reading }, ...kept].slice(0, KEPT_READINGS));
  return reading;
}

/** The cascade a manifest is drawn with under the workspace's `graphical`. */
function cascadeOf(graphical: View["graphical"], manifest: Manifest): Cascade {
  const index = indexOf(manifest);
  return new Cascade(styleLayers(graphical, manifest), index.ancestry, index.groups);
}

/**
 * Whether the keys `a` and `b` name one drawing of one element: the same address, held in the
 * same group's frame or in none, through the same holder chain.
 */
function sameDrawing(a: ElementKey, b: ElementKey): boolean {
  return (
    addressKey(a.address) === addressKey(b.address) &&
    a.group === b.group &&
    sameChain(a.inside, b.inside)
  );
}

/** Whether the holder chains `a` and `b` list the same types in the same order. */
function sameChain(a: readonly ElementType[], b: readonly ElementType[]): boolean {
  return a.length === b.length && a.every((type, index) => type === b[index]);
}

/** Whether the band `key` is an ancestor line's band, its regions band (section 8.3, Bands). */
function onAncestorLine(key: ElementKey): boolean {
  return key.type === "band" && key.inside.at(-1) === "ancestor";
}

/** A holder of an element: the address whose display hides it, and the types drawn there. */
interface Holder {
  readonly address: ElementAddress;
  readonly types: readonly (ElementType | null)[];
}

const BAND: readonly ElementType[] = ["band"];

/** The band drawing `facet` of `timeline` as a holder. */
const bandHolder = (timeline: string, facet: Facet): Holder => ({
  address: bandAddress(timeline, facet),
  types: BAND,
});

/** The line of `timeline` and everything above it: the children band and line of each ancestor, nearest first. */
function lineAndAbove(reading: Reading, timeline: string): Holder[] {
  const holders: Holder[] = [];
  const ids = reading.ancestry(timeline);
  for (let index = ids.length - 1; index >= 0; index -= 1) {
    const id = ids[index];
    if (id === undefined) continue;
    if (index < ids.length - 1) holders.push(bandHolder(id, "children"));
    holders.push({ address: idAddress(id), types: LINE_TYPES });
  }
  return holders;
}

/**
 * The holders of `key`, nearest first (section 2.4): for an element a band
 * holds, that band (a child's flow-control element also its root's flow
 * control band, which lays it out); then its timeline's line and the
 * children band and line of each ancestor. A band's holders start at its
 * timeline's line, a child's at its parent's children band.
 */
function holdersOf(reading: Reading, key: ElementKey): Holder[] {
  if (key.timeline === null) return [];
  const timeline = key.timeline;
  if (key.type === "band") return lineAndAbove(reading, timeline);
  if (LINE_TYPES.includes(key.type)) return lineAndAbove(reading, timeline).slice(1);
  const facet = key.type === null ? undefined : HELD_BY[key.type];
  const bands = facet === undefined ? [] : [bandHolder(timeline, facet)];
  const [root] = reading.ancestry(timeline);
  if (facet === "flow_control" && root !== undefined && root !== timeline) {
    bands.push(bandHolder(root, "flow_control"));
  }
  return [...bands, ...lineAndAbove(reading, timeline)];
}

/** The first holder of `key` that is not displayed, but `shown`; `null` where every one is. */
function hiddenHolder(reading: Reading, key: ElementKey, shown?: ElementAddress): Holder | null {
  const kept = shown === undefined ? undefined : addressKey(shown);
  for (const holder of holdersOf(reading, key)) {
    if (addressKey(holder.address) === kept) continue;
    const keys = reading.keysAt(holder.address, holder.types);
    if (keys.length > 0 && !keys.some((item) => reading.own(item))) return holder;
  }
  return null;
}

/** Whether `distance`, a `by` on `timeline`'s axis, is 0. */
function isZero(distance: unknown, timeline: TimelineManifest): boolean {
  return compareReal(realOf(axisCoordinate(distance, timeline)), 0) === 0;
}

/**
 * Whether the element `key` draws anything of its type: a jump draws one arc
 * per destination whose place is not `by` 0 and whose `manifestation` is
 * not `volta` (section 2.1); every other element draws itself.
 */
function draws(reading: Reading, key: ElementKey): boolean {
  if (key.type !== "jump" || key.address.id === undefined) return true;
  const found = resolveAddress(reading.view, inBlock(reading.block.id, idAddress(key.address.id)));
  if (isCommandError(found) || found.kind !== "entry" || !("role" in found.element)) return true;
  const { timeline } = found.at;
  return (found.element.targets ?? []).some(
    (target) =>
      target.manifestation !== "volta" && (target.by === undefined || !isZero(target.by, timeline)),
  );
}

/**
 * The reason no element of `keys` is reached: the hidden holder of each,
 * in words ("The regions band of 'score' is hidden."); `null` where one of
 * them is reached.
 */
function hiddenReason(reading: Reading, keys: readonly ElementKey[]): string | null {
  const hidden = new Map<string, ElementAddress>();
  for (const key of keys) {
    const holder = hiddenHolder(reading, key);
    if (holder === null) return null;
    hidden.set(addressKey(holder.address), holder.address);
  }
  const words = [...hidden.values()].map((address, index) =>
    index === 0 ? reading.words(address) : uncapitalised(reading.words(address)),
  );
  const last = words.pop();
  if (last === undefined) return null;
  return words.length === 0 ? `${last} is hidden.` : `${words.join(", ")} and ${last} are hidden.`;
}

/** `text` with its first letter lower-case. */
function uncapitalised(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * The keys of the elements of `types` that the rule `select` names, in the
 * manifest's order: read from the keys at its `addresses` where it names
 * some, else from those of its `element` type or of the one type asked for
 * (`ElementIndex`), only those it can match `within` where it states it,
 * every key of which the test below also requires.
 */
function keysOf(reading: Reading, types: readonly ElementType[], select: Selector): ElementKey[] {
  const { index } = reading;
  const [only, ...others] = types;
  let candidates: readonly ElementKey[];
  if (select.addresses !== undefined) {
    candidates = index.atAny(select.addresses.map((address) => addressKey(address)));
  } else {
    const type = select.element ?? (others.length === 0 ? only : undefined);
    candidates =
      type === undefined
        ? reading.elements
        : select.within === undefined
          ? index.ofType(type)
          : index.within(select.within, type);
  }
  return candidates.filter(
    (key) => key.type !== null && types.includes(key.type) && reading.cascade.matches(select, key),
  );
}

/**
 * The elements a band `{id: T, facet}` holds directly (section 2.1): those
 * of its facet's types on `T`, a child of `T` for the children band, and
 * for a root's flow control band also every flow-control element of its
 * tree, which it lays out; never what an ancestor line holds.
 */
function heldBy(reading: Reading, timeline: string, facet: Facet): ElementKey[] {
  const root = reading.ancestry(timeline)[0] === timeline;
  // The keys of the children of `timeline`, of its tree, or of itself: every key the test takes.
  const candidates =
    facet === "children"
      ? reading.index.belowParent(timeline)
      : facet === "flow_control" && root
        ? reading.index.inTree(timeline)
        : reading.index.on(timeline);
  return candidates.filter((key) => {
    if (key.timeline === null || key.inside.includes("ancestor")) return false;
    if (facet === "children") {
      const ids = reading.ancestry(key.timeline);
      return LINE_TYPES.includes(key.type) && ids.length > 1 && ids.at(-2) === timeline;
    }
    const held = key.type === "label" && key.coordinates !== undefined ? "markers" : undefined;
    if ((key.type === null ? undefined : (HELD_BY[key.type] ?? held)) !== facet) return false;
    if (key.timeline === timeline) return true;
    return facet === "flow_control" && root && reading.ancestry(key.timeline)[0] === timeline;
  });
}

/**
 * The elements the band `band` holds directly: `heldBy`, a timeline's inherited maps
 * included (section 6.4, Conversion maps: core keys them with the timeline whose band holds
 * them); for an ancestor line's band (section 8.3, Bands), the regions of `Aj` that drawing
 * holds, those core lists as held by it (the regions meeting the line's stretch).
 */
function heldOf(reading: Reading, band: ElementKey): ElementKey[] {
  const { id } = band.address;
  if (id === undefined || band.facet === null) return [];
  if (!onAncestorLine(band)) return heldBy(reading, id, band.facet);
  const content = CONTENT[band.facet];
  const chain = [...band.inside, "band" as const];
  return reading.index
    .on(id)
    .filter(
      (key) =>
        key.type === content &&
        key.timeline === id &&
        key.group === band.group &&
        sameChain(key.inside, chain),
    );
}

/**
 * Whether `key` is a map its timeline inherits from an ancestor (section 6.4, Conversion
 * maps): core keys it with the timeline whose band draws it, the map being the ancestor's.
 */
function inherited(reading: Reading, key: ElementKey): boolean {
  return inheritedIn(reading.manifest, key);
}

/** `inherited`, read in `manifest`. */
function inheritedIn(manifest: Manifest, key: ElementKey): boolean {
  const { id } = key.address;
  if (key.type !== "map" || key.timeline === null || id === undefined) return false;
  const { owners, ancestry } = indexOf(manifest);
  const owner = owners.get(id);
  return (
    owner !== undefined &&
    owner !== key.timeline &&
    (ancestry.get(key.timeline) ?? [key.timeline]).includes(owner)
  );
}

/**
 * Whether a descendant of `timeline` holds an element of the type a band of `facet` holds of
 * its own: a map it inherits is an ancestor's.
 */
function heldBelow(reading: Reading, timeline: string, facet: Facet): boolean {
  return facetsBelow(reading.manifest, ownFacetOf).get(timeline)?.has(facet) ?? false;
}

/**
 * The facet of the band holding `key` of its own (`HELD_BY`): none for a
 * map its timeline inherits (`inherited`), which is an ancestor's, nor for
 * what belongs to no timeline or no band.
 */
function ownFacetOf(manifest: Manifest, key: ElementKey): Facet | undefined {
  if (key.timeline === null || key.type === null) return undefined;
  const facet = HELD_BY[key.type];
  return facet === undefined || inheritedIn(manifest, key) ? undefined : facet;
}

/**
 * What the band `{id: T, facet}` shows of nothing now: a hidden holder of
 * the band; else that `T` holds none of its facet's elements (adding that
 * its descendants hold some, which lie in their own bands); else the hidden
 * holders of what it holds, or that none of it is displayed. `null` where
 * the band is reached and holds a displayed element.
 */
function bandHint(reading: Reading, band: ElementKey): string | null {
  const holder = hiddenHolder(reading, band);
  if (holder !== null) return `${reading.words(holder.address)} is hidden.`;
  const { id } = band.address;
  const facet = band.facet;
  if (id === undefined || facet === null) return null;
  const held = heldBy(reading, id, facet).filter((key) => draws(reading, key));
  const things = HELD_WORDS[facet];
  if (held.length === 0) {
    const name = reading.words(idAddress(id));
    const below = heldBelow(reading, id, facet) ? "; its descendants hold some" : "";
    return `${name} holds no ${things}${below}.`;
  }
  const reached = held.filter((key) => hiddenHolder(reading, key, band.address) === null);
  if (reached.some((key) => reading.own(key))) return null;
  if (reached.length === 0) return hiddenReason(reading, held);
  return `None of the ${things} it holds is displayed.`;
}

/**
 * What the bands of `facet` within `T` show of nothing now: a hidden holder
 * of `T`'s band, or that neither `T` nor a descendant holds any of the
 * facet's elements; `null` otherwise.
 */
function treeHint(reading: Reading, band: ElementKey): string | null {
  const holder = hiddenHolder(reading, band);
  if (holder !== null) return `${reading.words(holder.address)} is hidden.`;
  const { id } = band.address;
  const facet = band.facet;
  if (id === undefined || facet === null) return null;
  if (heldBy(reading, id, facet).length > 0 || heldBelow(reading, id, facet)) return null;
  const name = uncapitalised(reading.words(idAddress(id)));
  return `Neither ${name} nor its descendants hold ${HELD_WORDS[facet]}.`;
}

/**
 * What the bands `bands` (`bandKeys`) a group's or the bundle's control
 * `target` switches show of nothing now: that none of them holds an element
 * of the facet that draws, or, where no band counts though a timeline drawn
 * only in ancestor cards holds some (`Reading.laysOut`; of its rule's bands),
 * that only such timelines hold them; `null` otherwise.
 */
function containerHint(
  reading: Reading,
  { facet, reaching }: BandTarget,
  bands: readonly ElementKey[],
): string | null {
  if (bands.some((band) => heldOf(reading, band).some((key) => draws(reading, key)))) return null;
  const things = HELD_WORDS[facet];
  const ancestral = keysOf(reading, BAND, bandSelect(facet, reaching)).some((key) => {
    const { id } = key.address;
    return (
      key.window === undefined &&
      !onAncestorLine(key) &&
      id !== undefined &&
      reading.drawn(id) &&
      !reading.laysOut(id) &&
      heldOf(reading, key).length > 0
    );
  });
  if (bands.length === 0 && ancestral) {
    return `Only timelines drawn in ancestor cards hold ${things}.`;
  }
  const container = reaching.reach === "group" ? idAddress(reaching.group) : {};
  return `${reading.words(container)} holds no ${things}.`;
}

/** What the bands `bands` of a band control reaching as `reaching` from `facet` show of nothing now. */
function reachHint(
  reading: Reading,
  { facet, reaching }: BandTarget,
  bands: readonly ElementKey[],
): string | null {
  switch (reaching.reach) {
    case "own": {
      const [band] = bands;
      return band === undefined ? null : bandHint(reading, band);
    }
    case "tree": {
      // The tree's hint reads the band of the timeline it lies within.
      const band = bands.find((key) => key.address.id === reaching.timeline);
      return band === undefined ? null : treeHint(reading, band);
    }
    case "group":
    case "bundle":
      return containerHint(reading, { facet, reaching }, bands);
    default:
      return assertNever(reaching);
  }
}

/**
 * The bands a band control's rule `select` names, one key per band: the
 * band of `T` for its own rule, those of `T` and of every descendant for its
 * rule `within` `T`; never an ancestor line's. For a group's or the
 * bundle's, only the bands it switches, one key per drawing (`sameDrawing`):
 * those its rule names (for a group's, the drawings its frame holds) holding
 * at least one element (`heldOf`, displayed or not) of every timeline whose
 * bands the block's drawing lays out (`Reading.laysOut`) and of every
 * ancestor line it draws (`Reading.ancestorBandsOf`), never a window's; an
 * empty band is shown through its own timeline's control.
 */
function bandKeys(reading: Reading, select: Selector): ElementKey[] {
  const target = bandTarget(reading, select);
  const whole = target !== null && switchesContainer(target.reaching);
  const bands = new Map<string, ElementKey[]>();
  const keys: ElementKey[] = [];
  for (const key of keysOf(reading, BAND, select)) {
    const text = reading.index.textOf(key);
    const known = bands.get(text) ?? [];
    if (whole ? known.some((other) => sameDrawing(other, key)) : known.length > 0) continue;
    const ancestral = onAncestorLine(key);
    if (!whole && ancestral) continue;
    const { id } = key.address;
    if (
      whole &&
      (key.window !== undefined ||
        id === undefined ||
        !(ancestral ? reading.ancestorBandsOf(key).length > 0 : reading.laysOut(id)) ||
        heldOf(reading, key).length === 0)
    ) {
      continue;
    }
    bands.set(text, [...known, key]);
    keys.push(key);
  }
  return keys;
}

/**
 * Whether `band` is a child's flow control band, which the control reads as
 * there while it is displayed (section 6.4, Gathering): it lies at no line
 * of its own and is never present, what it holds being laid out in its
 * root's flow control band, so displaying it is all a press of its control
 * can do.
 */
function inRootsBand(reading: Reading, band: ElementKey): boolean {
  const { id } = band.address;
  return band.facet === "flow_control" && id !== undefined && reading.ancestry(id)[0] !== id;
}

/**
 * Whether `band` is **there**: displayed and present (`Reading.present`: an
 * empty band displayed by the initial value alone is absent, one shown
 * explicitly present), or a child's flow control band displayed
 * (`inRootsBand`).
 */
function there(reading: Reading, band: ElementKey): boolean {
  return reading.own(band) && (inRootsBand(reading, band) || reading.present(band));
}

/**
 * Whether `band` shows what it holds: there (`there`) and, for a band whose
 * content its control also shows (`CONTENT`), holding none of it or one of
 * it displayed.
 */
function shows(reading: Reading, band: ElementKey): boolean {
  if (!there(reading, band)) return false;
  const content = band.facet === null ? undefined : CONTENT[band.facet];
  if (content === undefined) return true;
  const kept = heldOf(reading, band).filter((key) => key.type === content);
  return kept.length === 0 || kept.some((key) => reading.own(key));
}

/**
 * The control of a band `declaration` over the bands `keys`: pressed where
 * all show what they hold, mixed where some do; never inert. A group's or
 * the bundle's over no band (none of its facet holds anything, `bandKeys`)
 * is pressed while the manifest states its rule `display: inline`.
 */
function bandControl(
  reading: Reading,
  declaration: Declaration,
  keys: readonly ElementKey[],
): Control {
  const shown = keys.map((key) => shows(reading, key));
  const pressed =
    keys.length === 0
      ? stated(reading.manifest, declaration.select, "display") === "inline"
      : shown.every(Boolean);
  const target = bandTarget(reading, declaration.select);
  const hint = target === null ? null : reachHint(reading, target, keys);
  return { ...declaration, pressed, mixed: !pressed && shown.some(Boolean), inert: null, hint };
}

/**
 * Why a press of a control writing `label-display` changes nothing drawn:
 * no element of `keys` is reached (a flow line also displayed itself) and
 * has the text of `word`. `null` where one is and has it.
 */
function labelInert(reading: Reading, keys: readonly ElementKey[], word: string): string | null {
  const reached = keys.filter(
    (key) =>
      hiddenHolder(reading, key) === null &&
      (key.type === null || !FLOW_LINES.includes(key.type) || reading.own(key)),
  );
  if (reached.length === 0) {
    return hiddenReason(reading, keys) ?? "The lines whose labels it chooses are hidden.";
  }
  const part = LABEL_WORDS.find((item) => item.word === word)?.word;
  const texts = reached.filter((key) => {
    const { id } = key.address;
    if (id === undefined || part === undefined) return false;
    return reading.keysAt(partAddress(idAddress(id), part), ["label"]).length > 0;
  });
  return texts.length > 0 ? null : `Nothing here has a ${uncapitalised(labelOf(word))} to show.`;
}

/** The button's label of a word of `label-display`. */
function labelOf(word: string): string {
  return LABEL_WORDS.find((item) => item.word === word)?.label ?? word;
}

/**
 * Why a press of a control writing `display` changes nothing drawn: no
 * element of `keys` is reached, or none draws (a jump without an arc).
 * `null` where one is reached and draws.
 */
function drawnInert(reading: Reading, keys: readonly ElementKey[], label: string): string | null {
  const drawing = keys.filter((key) => draws(reading, key));
  if (drawing.length === 0) return `Nothing here draws ${uncapitalised(label)}.`;
  return hiddenReason(reading, drawing);
}

/** Why a press of `declaration`, whose rule names `keys`, changes nothing drawn; `null` where it changes something. */
function inertOf(
  reading: Reading,
  declaration: Declaration,
  keys: readonly ElementKey[],
): string | null {
  switch (declaration.effect) {
    case "band":
      return null;
    case "label":
      return labelInert(reading, keys, declaration.word);
    case "drawn":
      return drawnInert(reading, keys, declaration.label);
    default:
      return assertNever(declaration.effect);
  }
}

/** A `label-display` value with its words in their canonical order; `none` for no word. */
function labelValue(words: readonly string[]): string {
  const kept = LABEL_WORDS.filter(({ word }) => words.includes(word)).map(({ word }) => word);
  return kept.length === 0 ? "none" : kept.join(" ");
}

/** The words a `label-display` value lists. */
function labelWords(value: string): string[] {
  return value === "none" ? [] : value.split(" ");
}

/**
 * The value of `declaration`'s property on each element it shows, as the
 * cascade of `reading` gives it: a band's read without the rules naming
 * `addresses`; a `label-display` in its canonical spelling.
 */
function valuesOf(reading: Reading, declaration: Declaration): string[] {
  return keysOf(reading, declaration.types, declaration.select).map((key) => {
    const style =
      declaration.scope === "band"
        ? reading.cascade.resolveUnaddressed(key, undefined)
        : reading.styleOf(key);
    return declaration.property === "display"
      ? style.display
      : labelValue(labelWords(style["label-display"]));
  });
}

/** Whether `declaration` shows its word on every one of `values` (none: not pressed). */
function holds(declaration: Declaration, values: readonly string[]): boolean {
  return (
    values.length > 0 &&
    values.every((value) =>
      declaration.property === "display"
        ? value === "inline"
        : labelWords(value).includes(declaration.word),
    )
  );
}

/** The value of `property` the manifest's own rule with selector `select` states; `undefined` for none. */
function stated(manifest: Manifest, select: Selector, property: Property): string | undefined {
  const key = canonicalText(select);
  const rule = manifest.graphical?.rules?.find((item) => canonicalText(item.select) === key);
  if (rule === undefined) return undefined;
  const declaration =
    typeof rule.set === "string" ? manifest.graphical?.styles?.[rule.set] : rule.set;
  return declaration?.[property];
}

/**
 * `declaration` as the case at hand shows it: none where its rule names no
 * element of the manifest (never relevant), a group's and the bundle's
 * band control always offered; a band's as `bandControl` gives it; else pressed as the cascade
 * gives its elements ("Atomic
 * sections" while the manifest's own layer states it), mixed where some of
 * them show its word, and inert with its reason where a press changes
 * nothing drawn.
 */
function declared(reading: Reading, declaration: Declaration): Control[] {
  if (declaration.effect === "band") {
    const bands = bandKeys(reading, declaration.select);
    const target = bandTarget(reading, declaration.select);
    const whole = target !== null && switchesContainer(target.reaching);
    return bands.length === 0 && !whole ? [] : [bandControl(reading, declaration, bands)];
  }
  const keys = keysOf(reading, declaration.types, declaration.select);
  if (keys.length === 0) return [];
  const values = declaration.scope === "rule" ? [] : valuesOf(reading, declaration);
  const pressed =
    declaration.scope === "rule"
      ? stated(reading.manifest, declaration.select, declaration.property) === "inline"
      : holds(declaration, values);
  const mixed = !pressed && values.some((value) => holds(declaration, [value]));
  return [
    { ...declaration, pressed, mixed, inert: inertOf(reading, declaration, keys), hint: null },
  ];
}

/** The Display controls of `drawn`, each writing the rule `selectOf(drawn)`. */
function drawnControls(
  reading: Reading,
  drawn: readonly Drawn[],
  selectOf: (drawn: Drawn) => Selector,
  scope: "band" | "element",
): Control[] {
  return drawn.flatMap((item) =>
    declared(reading, {
      word: item.type,
      label: item.label,
      property: "display",
      select: selectOf(item),
      scope,
      types: [item.type],
      effect: "drawn",
    }),
  );
}

/** The Labels controls, Name, ID and Label, each writing `label-display` in the rule `select`. */
function labelControls(
  reading: Reading,
  select: Selector,
  scope: "band" | "element",
  types: readonly ElementType[],
): Control[] {
  return LABEL_WORDS.flatMap(({ word, label }) =>
    declared(reading, {
      word,
      label,
      property: "label-display",
      select,
      scope,
      types,
      effect: "label",
    }),
  );
}

/** The "Atomic sections" control, offered where the manifest holds atomic sections. */
function atomicControl(reading: Reading): Control[] {
  const { manifest } = reading;
  const regions = (timeline: Manifest["timelines"][number]): boolean =>
    timeline.regions.some((region) => isAtomicSection(manifest, region)) ||
    timeline.children.some(regions);
  if (!manifest.timelines.some(regions)) return [];
  return declared(reading, {
    word: "atomic_sections",
    label: "Atomic sections",
    property: "display",
    select: ATOMIC_SECTIONS,
    scope: "rule",
    types: ["region"],
    effect: "drawn",
  });
}

/** The groups of a list of `[key, controls]`, those without a control left out. */
function groups(entries: readonly (readonly [string, readonly Control[]])[]): ControlGroup[] {
  return entries.flatMap(([key, controls]) => (controls.length === 0 ? [] : [{ key, controls }]));
}

/**
 * The controls of the one band the subjects name, in `view`. A flow
 * control band of the timeline `T`: Display, the arcs, symbols and forks
 * of every element of `T`'s tree (`{element: type, within: T}`); Labels,
 * the words of their `label-display` (`{within: T}`); Regions, "Atomic
 * sections". A regions band: Regions. `[]` for any other band; `null`
 * unless the subjects are exactly one band.
 */
export function bandControls(view: View, subjects: readonly Subject[]): ControlGroup[] | null {
  const [subject, ...others] = subjects;
  if (subject === undefined || others.length > 0 || subject.resolved.kind !== "band") return null;
  const { block, at, facet } = subject.resolved;
  const reading = new Reading(view, block);
  if (facet === "regions") return groups([["Regions", atomicControl(reading)]]);
  if (facet !== "flow_control") return [];
  const within = at.timeline.id;
  return groups([
    [
      "Display",
      drawnControls(reading, BAND_DRAWN, ({ type }) => ({ element: type, within }), "band"),
    ],
    ["Labels", labelControls(reading, { within }, "band", LABELLED)],
    ["Regions", atomicControl(reading)],
  ]);
}

/**
 * The controls of a flow-control element `X`: Display, its own drawing (a
 * jump's arcs, symbol and fork, a flow line's line and symbol, a jump
 * target's symbol), each the rule `{element: type, addresses: [the part's
 * address]}`; Labels, the words of its `label-display` in the rule of its
 * arcs or line, `{element: role, addresses: [{id: X}]}`.
 */
export function elementControls(view: View, flow: FlowSubject): ControlGroup[] {
  const reading = new Reading(view, flow.block);
  const { id, role } = flow.element;
  const addressOf = (part?: "symbol" | "fork"): [Address] => [
    part === undefined ? { id } : { id, part: [part] },
  ];
  const labelled = LABELLED.find((type) => type === role);
  return groups([
    [
      "Display",
      drawnControls(
        reading,
        ELEMENT_DRAWN[role],
        ({ type, part }) => ({ element: type, addresses: addressOf(part) }),
        "element",
      ),
    ],
    [
      "Labels",
      labelled === undefined
        ? []
        : labelControls(reading, { element: labelled, addresses: addressOf() }, "element", [
            labelled,
          ]),
    ],
  ]);
}

/**
 * The value a press of `control` asks for on every element it shows: for
 * `display`, `none` when pressed, else `inline` (a band whose elements are
 * displayed in part is not pressed, and a press displays them all); for
 * `label-display`, the words of its first element with the control's word
 * taken out when pressed, else put in, in their canonical order.
 */
function askedOf(reading: Reading, control: Control): string {
  if (control.property === "display") return control.pressed ? "none" : "inline";
  const [first = "label"] = valuesOf(reading, control);
  const words = labelWords(first);
  return labelValue(
    control.pressed ? words.filter((word) => word !== control.word) : [...words, control.word],
  );
}

/**
 * The `style` a press of `control` sends for `block` in `view`. "Atomic
 * sections" states `display: inline`, or removes it when pressed. Any other
 * control asks for one value of its property on every element it shows
 * (`askedOf`): where the manifest's own rule `control.select` states that
 * property and the cascade without it gives what is asked, it removes it
 * (`null`); else it states the value asked.
 */
export function controlCommand(view: View, block: Block, control: Control): StyleCommand {
  const { property } = control;
  const command = (value: string | null): StyleCommand => ({
    type: "style",
    select: control.select,
    set: { [property]: value },
    blocks: [block.id],
  });
  if (control.scope === "rule") return command(control.pressed ? null : "inline");
  const asked = askedOf(new Reading(view, block), control);
  if (stated(block.manifest, control.select, property) !== undefined) {
    const removed = preview(view, command(null));
    const without = isCommandError(removed) ? undefined : removed.blocks[block.id];
    if (!isCommandError(removed) && without !== undefined) {
      const values = valuesOf(new Reading(removed, without), control);
      if (values.length > 0 && values.every((value) => value === asked)) return command(null);
    }
  }
  return command(asked);
}

/**
 * One row of a band list, a timeline's, a group's or a bundle's: the band's
 * facet and its Visible control, reaching its timeline, its tree, the group
 * or the bundle.
 */
export interface BandRow {
  readonly facet: Facet;
  /** The timeline whose band it is; `null` in a group's and a bundle's list. */
  readonly timeline: string | null;
  /** The group whose list it is; `null` in a timeline's and a bundle's list. */
  readonly group: string | null;
  /** How far `control` reaches: `own` in a timeline's list, `group` in a group's, `bundle` in a bundle's. */
  readonly reach: Reach;
  /**
   * The band's own `display` (`own`), or that of every band of the facet
   * holding something whose bands the block lays out (`bundle`), of those
   * the group's frame holds (`group`): its word the facet, its label the band's
   * word, pressed while its bands show what they hold, mixed while some do.
   */
  readonly control: Control;
  /** The same `within` the timeline (`tree`), the bands of its tree: pressed while all show, mixed while some do; `null` for a timeline without descendants and in a group's and a bundle's list. */
  readonly tree: Control | null;
  /**
   * A virtual timeline's switch "From the sources" (`sourcesControl`): the
   * bands of this facet of its chunks' windows; `null` for any other
   * timeline, and where no chunk of it draws a window.
   */
  readonly sources: Control | null;
}

/** The types of the elements a window band of each facet shows, at any depth (`sourcesHint`). */
const SHOWN: { readonly [facet in Facet]: readonly (ElementType | null)[] } = {
  children: ["child", "timeline", null],
  conversion_maps: ["map"],
  markers: ["wedge"],
  regions: ["region"],
  flow_control: ["break", "section_break", "barline", "jump", "symbol", "fork"],
};

/**
 * What the switch "From the sources" of the band `facet` of the virtual
 * timeline `V` shows of nothing now, beside it, never disabling it: the
 * band of `V` of that facet hidden (it hides what its windows join to it,
 * section 2.4), else a hidden holder of the windows (`V`'s line), else
 * that no window shows any element of that facet; `null` otherwise.
 */
function sourcesHint(
  reading: Reading,
  virtual: string,
  facet: Facet,
  window: ElementKey,
): string | null {
  const own = reading.keysAt(bandAddress(virtual, facet), BAND);
  if (own.length > 0 && !own.some((key) => reading.own(key))) {
    return `${reading.words(bandAddress(virtual, facet))} is hidden.`;
  }
  const holder = hiddenHolder(reading, window);
  if (holder !== null) return `${reading.words(holder.address)} is hidden.`;
  const types = SHOWN[facet];
  const shown = reading.elements.some(
    (key) => key.window === virtual && key.type !== "band" && types.includes(key.type),
  );
  return shown ? null : `The chunks' sources hold no ${HELD_WORDS[facet]}.`;
}

/**
 * The switch "From the sources" of the band `facet` of the virtual
 * timeline `V` (TimeToShare's `docs/drawing.md`, section 8.10, Windows):
 * the one rule `{facet, inside: "chunk", within: V}`, which displays that
 * band of every chunk's window and, through `within`, the bands of that
 * facet of everything the windows show, the same for every chunk. Pressed
 * while every window band of the facet is displayed, mixed while some are
 * (rules naming `addresses` left out, as a band's control reads them);
 * never inert, a hint where it shows nothing now (`sourcesHint`). `null`
 * where no chunk of `V` draws a window (an unresolved virtual timeline, or
 * one whose card is not drawn). A press sends `controlCommand`: it states
 * the rule, or removes it where the defaults then hide what it showed.
 */
function sourcesControl(reading: Reading, virtual: string, facet: Facet): Control | null {
  const windows = reading.elements.filter(
    (key) =>
      key.type === "band" &&
      key.window === virtual &&
      key.facet === facet &&
      key.address.id === virtual &&
      typeof key.address.part?.[0] === "number",
  );
  const [first] = windows;
  if (first === undefined) return null;
  const shown = windows.map(
    (key) => reading.cascade.resolveUnaddressed(key, undefined).display === "inline",
  );
  const pressed = shown.every(Boolean);
  return {
    word: facet,
    label: bandWord(facet),
    property: "display",
    select: { facet, inside: "chunk", within: virtual },
    scope: "band",
    types: BAND,
    effect: "band",
    pressed,
    mixed: !pressed && shown.some(Boolean),
    inert: null,
    hint: sourcesHint(reading, virtual, facet, first),
  };
}

/** The `style` of `block` writing `display: value` in the rule `select`. */
function displayCommand(
  block: Block,
  select: Selector,
  value: "inline" | "none" | null,
): StyleCommand {
  return { type: "style", select, set: { display: value }, blocks: [block.id] };
}

/** The facet a band control's rule names and how far it reaches. */
interface BandTarget {
  readonly facet: Facet;
  readonly reaching: Reaching;
}

/** The rule of a band control of `facet` reaching as `reaching` (`Reach`). */
function bandSelect(facet: Facet, reaching: Reaching): Selector {
  switch (reaching.reach) {
    case "own":
      return { element: "band", addresses: [{ id: reaching.timeline, facet }] };
    case "tree":
      return { element: "band", facet, within: reaching.timeline };
    case "group":
      return { element: "band", facet, within: reaching.group };
    case "bundle":
      return { element: "band", facet };
    default:
      return assertNever(reaching);
  }
}

/**
 * The facet and the reach of a band control's rule (`bandSelect`) in the
 * manifest `reading` reads: its band's address, its `within` and `facet` (a
 * group's where the manifest's index knows the ID as a group's, else a
 * tree's), or its `facet` alone; `null` for a rule naming no facet.
 */
function bandTarget(reading: Reading, select: Selector): BandTarget | null {
  const [address] = select.addresses ?? [];
  const facet = address?.facet ?? select.facet;
  if (!isFacet(facet)) return null;
  if (address?.id !== undefined) {
    return { facet, reaching: { reach: "own", timeline: address.id } };
  }
  const { within } = select;
  if (within !== undefined) {
    return indexOf(reading.manifest).groups.has(within)
      ? { facet, reaching: { reach: "group", group: within } }
      : { facet, reaching: { reach: "tree", timeline: within } };
  }
  return { facet, reaching: { reach: "bundle" } };
}

/** Whether a timeline below `timeline` holds an element of `type` of its own (`inherited`: a map it inherits is not). */
function heldBelowOf(reading: Reading, timeline: string, type: ElementType): boolean {
  return reading.elements.some(
    (key) =>
      key.type === type &&
      key.timeline !== null &&
      key.timeline !== timeline &&
      !inherited(reading, key) &&
      reading.ancestry(key.timeline).includes(timeline),
  );
}

/**
 * The rule displaying what the bands of a band `control` hold (`CONTENT`):
 * for a bundle's rule, `{element: type}`; for its rule `within` `T` or a
 * group's `within` `G`, `{element: type, within: T}` (`G`); for its own rule the same where `T` is a
 * timeline of the manifest's tree whose descendants hold none of that type,
 * else `{element: type, addresses: [...]}` naming each element of that
 * type `T` holds (a map it inherits by the ancestor's address, which shows
 * it wherever it is drawn). `null` for a band whose content has no rule here, or
 * holding none.
 */
function contentSelect(reading: Reading, control: Control): Selector | null {
  const target = bandTarget(reading, control.select);
  if (target === null) return null;
  const element = CONTENT[target.facet];
  if (element === undefined) return null;
  const { reaching } = target;
  if (reaching.reach === "bundle") return { element };
  if (reaching.reach === "group") return { element, within: reaching.group };
  const { timeline } = reaching;
  if (reaching.reach === "tree") return { element, within: timeline };
  const inTree = indexOf(reading.manifest).ancestry.has(timeline);
  if (inTree && !heldBelowOf(reading, timeline, element)) return { element, within: timeline };
  const [first, ...rest] = heldBy(reading, timeline, target.facet).flatMap((key) =>
    key.type === element && key.address.id !== undefined ? [{ id: key.address.id }] : [],
  );
  return first === undefined ? null : { element, addresses: [first, ...rest] };
}

/** Whether `band` holds an element of the type its control also displays (`CONTENT`) that draws. */
function filled(reading: Reading, band: ElementKey): boolean {
  const content = band.facet === null ? undefined : CONTENT[band.facet];
  return (
    content !== undefined &&
    heldOf(reading, band).some((key) => key.type === content && draws(reading, key))
  );
}

/**
 * The `style`s a press of the band control `control` sends for `block` in
 * `view`, drawn at `pane` (the canvas's), in order; `[]` where nothing is
 * to change. Pressed, it hides its bands; else it shows them. A band
 * **lacks** what a press asks for while, showing, it is not there (`there`:
 * an empty band displayed by the initial value alone is absent), unless it is displayed
 * and holds regions or maps that step 4 displays (`filled`), and, hiding,
 * while it is displayed. Each step is read on the view the previous ones
 * leave (`preview`), every reach alike:
 *
 * 1. for its rule `within` `T`, its group's or its bundle's, each of its
 *    bands lacking it: the band rules the manifest states that outrank it
 *    there (section 2.5) and state another value than the one asked,
 *    removed: the band's own rule, the rules `within` a timeline of the
 *    band's ancestry deeper than `T` (for the group's and the bundle's,
 *    any), as a tree's control writes them, and, for the bundle's, the rule
 *    `within` the group whose frame holds the band, as a group's control
 *    writes it; read
 *    again while a pass removes a rule, since a removal can bring forth a
 *    band (a descendant's line drawn again) that lacks in turn, so that one
 *    press settles its control (each pass removes a rule or ends it);
 * 2. its rule: removed where the manifest states it and the cascade without
 *    it leaves no more bands lacking than with the value asked; else stated
 *    `inline` or `none` where that leaves fewer bands lacking (a stated
 *    value already asked for kept). Showing an empty band so writes its own
 *    rule or its tree's `inline`, which shows it explicitly (section 2.4: a
 *    control displaying a band shows it explicitly), and the band appears,
 *    empty, to have content added;
 * 3. for its rule `within` `T`, each band still lacking it (a rule of higher
 *    rank states otherwise): the band's own rule stated, unless it states
 *    the value asked already;
 * 4. showing a regions or conversion maps band holding some, none of them
 *    displayed: the rule displaying them (`contentSelect`) stated; hiding,
 *    that rule removed where the manifest states it (it then changes
 *    nothing drawn, its bands hidden).
 *
 * A group's and the bundle's control switch one container's bands, never
 * through a list of timelines' rules: their bands are those holding
 * something that a card lays out or an ancestor line in it draws (`bandKeys`,
 * each drawing apart; a group's in its frame; step 1 reads an ancestor
 * line's band of `Aj` as `Aj`'s, its own rule and those `within` its
 * ancestry), they
 * write no own or tree rule (no step 3), and, where no band of its facet
 * holds anything, a press states its one rule `inline` or removes it, alone.
 */
export function bandCommands(
  view: View,
  block: Block,
  control: Control,
  pane?: PaneSource,
): StyleCommand[] {
  let reading = new Reading(view, block, pane);
  const target = bandTarget(reading, control.select);
  if (target === null) return [];
  const { facet, reaching } = target;
  const show = !control.pressed;
  const commands: StyleCommand[] = [];
  const read = (command: StyleCommand): Reading | null => {
    const viewed = preview(reading.view, command);
    if (isCommandError(viewed)) return null;
    const next = viewed.blocks[block.id];
    return next === undefined ? null : new Reading(viewed, next, pane);
  };
  const send = (command: StyleCommand): boolean => {
    const next = read(command);
    if (next === null) return false;
    commands.push(command);
    reading = next;
    return true;
  };
  const asked = show ? "inline" : "none";
  // Showing, a band lacks presence (an empty band displayed by the initial value alone is
  // absent) unless, displayed, it holds content that step 4 displays; hiding, a band lacks
  // `none` while it is displayed.
  const lacking = (on: Reading): ElementKey[] =>
    bandKeys(on, control.select).filter((key) =>
      show ? !there(on, key) && !(on.own(key) && filled(on, key)) : on.own(key),
    );
  const count = (on: Reading | null): number =>
    on === null ? Number.POSITIVE_INFINITY : lacking(on).length;
  const { select } = control;
  if (switchesContainer(reaching) && bandKeys(reading, select).length === 0) {
    return [displayCommand(block, select, control.pressed ? null : "inline")];
  }
  const many = reaching.reach !== "own";
  // The depth of the control's `within` in its tree: a rule `within` a deeper timeline outranks
  // it, and every timeline's a group's or the bundle's.
  const depth = reaching.reach === "tree" ? reading.ancestry(reaching.timeline).length : 0;
  const ownOf = (id: string): Selector => bandSelect(facet, { reach: "own", timeline: id });
  let removing = many;
  while (removing) {
    removing = false;
    for (const band of lacking(reading)) {
      const { id } = band.address;
      if (id === undefined) continue;
      const deeper = reading
        .ancestry(id)
        .slice(depth)
        .map((timeline) => bandSelect(facet, { reach: "tree", timeline }));
      // A rule `within` the group whose frame holds the band outranks the bundle's alone.
      const framed =
        reaching.reach === "bundle" && band.group !== undefined
          ? [bandSelect(facet, { reach: "group", group: band.group })]
          : [];
      for (const outranking of [...framed, ...deeper, ownOf(id)]) {
        const value = stated(reading.manifest, outranking, "display");
        if (value !== undefined && value !== asked) {
          removing = send(displayCommand(block, outranking, null)) || removing;
        }
      }
    }
  }
  const written = stated(reading.manifest, select, "display");
  const without = written === undefined ? reading : read(displayCommand(block, select, null));
  const stating = written === asked ? reading : read(displayCommand(block, select, asked));
  if (count(stating) < count(without)) {
    if (written !== asked) send(displayCommand(block, select, asked));
  } else if (written !== undefined) {
    send(displayCommand(block, select, null));
  }
  for (const band of reaching.reach === "tree" ? lacking(reading) : []) {
    const { id } = band.address;
    if (id === undefined) continue;
    const own = ownOf(id);
    if (stated(reading.manifest, own, "display") !== asked) send(displayCommand(block, own, asked));
  }
  const content = contentSelect(reading, control);
  if (content === null) return commands;
  const shown = stated(reading.manifest, content, "display");
  if (!show) {
    if (shown !== undefined) send(displayCommand(block, content, null));
  } else if (shown !== "inline" && !bandKeys(reading, select).every((key) => shows(reading, key))) {
    send(displayCommand(block, content, "inline"));
  }
  return commands;
}

/** The ID of the timeline or virtual timeline a subject names by its card, its line or one of its bands. */
export function timelineOf({ resolved }: Subject): string | null {
  if (resolved.kind === "card" || resolved.kind === "timeline" || resolved.kind === "band") {
    return resolved.at.timeline.id;
  }
  if (
    resolved.kind === "virtual_timeline" ||
    resolved.kind === "virtual_card" ||
    resolved.kind === "virtual_band"
  ) {
    return resolved.virtual.id;
  }
  return null;
}

/** The Visible control of the bands of `facet` reaching as `reaching`; `null` where its rule names no band. */
function reachControl(reading: Reading, facet: Facet, reaching: Reaching): Control | null {
  const [control = null] = declared(reading, {
    word: facet,
    label: bandWord(facet),
    property: "display",
    select: bandSelect(facet, reaching),
    scope: "element",
    types: BAND,
    effect: "band",
  });
  return control;
}

/**
 * The band list of the timeline, the group or the bundle the subjects name, in
 * `view`, its block drawn at `pane` (the canvas's). When every subject is
 * the card of one timeline or virtual timeline `T`, its line, or one of its
 * bands, one row per band of `T` in its band order (`bandOrderOf`: its entry
 * of `graphical.order` completed against the order it inherits), every
 * timeline alike: a root's, a child's (its flow control band included,
 * which holds the child's flow-control elements), a virtual timeline's (its
 * five bands, which also draw what its chunks' windows join to them). Each
 * row is the control of the band's own `display`, the rule `{element:
 * "band", addresses: [{id: T, facet}]}`, and, where `T` has descendants,
 * the same `within` `T`, `{element: "band", facet, within: T}` (`Reach`).
 * A virtual timeline's rows also hold its switch "From the sources"
 * (`sourcesControl`), the same for every chunk: no switch is offered per
 * chunk. When the one subject is a block, one row per facet in the default
 * band order, each the bundle's control `{element: "band", facet}` over
 * every band of the facet holding something whose bands its block lays out
 * (`bandKeys`); a facet no such band holds is offered too, with its hint.
 * When the one subject is a group's frame, the same rows, each the group's
 * control `{element: "band", facet, within: G}` over those bands its frame
 * holds.
 * Every control is pressed while its bands show what they hold, never
 * inert, a press sending `bandCommands`. `null` for any other selection.
 */
export function bandList(
  view: View,
  subjects: readonly Subject[],
  pane?: PaneSource,
): BandRow[] | null {
  const [first, ...rest] = subjects;
  if (first === undefined) return null;
  if (first.resolved.kind === "block") {
    const block = rest.length === 0 ? view.blocks[first.resolved.block.id] : undefined;
    return block === undefined ? null : containerBands(readingOf(view, block, pane), BUNDLE);
  }
  if (first.resolved.kind === "frame") {
    const block = rest.length === 0 ? view.blocks[first.block] : undefined;
    const group = first.resolved.group.id;
    return block === undefined
      ? null
      : containerBands(readingOf(view, block, pane), { reach: "group", group });
  }
  const ids = new Set<string>();
  for (const subject of subjects) {
    const id = timelineOf(subject);
    if (subject.block !== first.block || id === null) return null;
    ids.add(id);
  }
  const [id, ...others] = ids;
  if (id === undefined || others.length > 0) return null;
  const block = view.blocks[first.block];
  return block === undefined ? null : timelineBands(readingOf(view, block, pane), id);
}

/** The rows of the band list of the timeline or virtual timeline `id` (`bandList`). */
function timelineBands(reading: Reading, id: string): BandRow[] {
  const descendants = [...indexOf(reading.manifest).ancestry.values()].some(
    (ancestry) => ancestry.at(-1) !== id && ancestry.includes(id),
  );
  const virtual = (reading.manifest.virtual_timelines ?? []).some((item) => item.id === id);
  return bandOrderOf(reading.manifest, id)
    .filter(isFacet)
    .flatMap((facet) => {
      const control = reachControl(reading, facet, { reach: "own", timeline: id });
      if (control === null) return [];
      const tree = descendants
        ? reachControl(reading, facet, { reach: "tree", timeline: id })
        : null;
      const sources = virtual ? sourcesControl(reading, id, facet) : null;
      return [{ facet, timeline: id, group: null, reach: "own", control, tree, sources }];
    });
}

/** The rows of the band list of a group or of the bundle `reading` reads, reaching as `reaching` (`bandList`). */
function containerBands(reading: Reading, reaching: ContainerReaching): BandRow[] {
  const group = reaching.reach === "group" ? reaching.group : null;
  return DEFAULT_BAND_ORDER.filter(isFacet).flatMap((facet) => {
    const control = reachControl(reading, facet, reaching);
    if (control === null) return [];
    const { reach } = reaching;
    return [{ facet, timeline: null, group, reach, control, tree: null, sources: null }];
  });
}
