/**
 * The boxes of a block's drawing and what the pointer does with them. The
 * drawing's containers (`docs/drawing.md` in TimeToShare, section 8) are
 * the block's own box, a group's frame, a timeline's card (an item of the
 * block for an ungrouped root, held by its group's frame for a member), a
 * root's ancestor card behind a frame (`isAncestorCard`) and the bands
 * of each timeline (section 6.4), which the drawing records and never
 * draws: a band is hit and selected only in its timeline's editor, and
 * highlighted under the pointer in every view (`bandUnder`). Layout records every one of them,
 * the block first, as `Drawing.boxes`; this module is the one reader of that
 * list and of the descriptors' sources, and derives nothing from where
 * elements lie or from the order of descriptors.
 *
 * It decides what a press hits, what it selects, what the pointer
 * highlights, and which boxes hold part of the selection, by what each box
 * draws, never by where it lies. While an editor is open, only what lies
 * inside the edited element is selected and highlighted. The editor a
 * double-click on a hit opens is `editorTargetOf`'s (`editors.ts`).
 */

import type {
  Address,
  Block,
  BlockId,
  ContainerKind,
  ElementAddress,
  PlaceKey,
} from "@timetoalign/tilie-core";
import {
  addressKey,
  assertNever,
  BUNDLE_ADDRESS,
  idAddress,
  inBlock,
  indexOf as manifestIndex,
  placeKeyText,
  samePlaceKey,
} from "@timetoalign/tilie-core";
import type { Drawing, DrawnBox, DrawnElement, LineAxis } from "@timetoalign/tilie-layout";
import type { Descriptor, DescriptorSource } from "@timetoalign/tilie-writers";
import type { Editing } from "./editing.ts";
import { addressParts, bandTimelineOf, frameGroupOf } from "./editing.ts";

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

/** A frame or a block-held card: a box placed freely in the block. */
export type ItemBox = DrawnBox & {
  readonly key: PlaceKey;
  readonly item: NonNullable<DrawnBox["item"]>;
};

/** Any card, an item of the block or held by a frame. */
export type CardBox = DrawnBox & {
  readonly kind: "card";
  readonly key: PlaceKey;
  readonly card: NonNullable<DrawnBox["card"]>;
};

/** A band of a timeline drawn with a line of its own. */
export type BandBox = DrawnBox & {
  readonly kind: "band";
  readonly band: NonNullable<DrawnBox["band"]>;
};

/** Whether `box` is an item: a frame, or a card the block holds. */
export function isItem(box: DrawnBox): box is ItemBox {
  return box.item !== undefined && box.key !== null;
}

/** Whether `box` is a card. */
export function isCard(box: DrawnBox): box is CardBox {
  return box.kind === "card" && box.card !== undefined && box.key !== null;
}

/** Whether `box` is a card held by a frame, a group member's: a card that is no item. */
export function isHeld(box: DrawnBox): box is CardBox {
  return isCard(box) && box.item === undefined;
}

/**
 * Whether `box` is an ancestor card (`docs/drawing.md` in TimeToShare, section 8.8): a card the
 * block holds behind a frame, with no place, never moved, resized or reordered, offering no band.
 * It is no item and no card of `isCard`.
 */
export function isAncestorCard(box: DrawnBox): boolean {
  return box.ancestor !== undefined;
}

/**
 * The root whose ancestor cards block `block` shows raised over every
 * frame while `editing`, the innermost open editor, is open: the root of
 * the timeline a timeline editor in this block edits, where no timeline
 * from the root's child down to the edited one is a group member (the
 * edited timeline is then drawn in no member card below the root), and
 * the root is either in no group or itself a member of one while it draws
 * an ancestor card, a descendant of it being a member: such a root stands
 * in its own group's frame and lies covered behind the frame holding its
 * descendant, and its card comes to the front over that frame; `null` for
 * any other editor, none, or another block's. The one decision of the
 * raise, which the stacking (`stackingOf`) is read with.
 */
export function raisedRoot(
  block: Pick<Block, "id" | "manifest">,
  editing: Editing | null,
): string | null {
  if (editing === null || editing.kind !== "timeline") return null;
  const { block: id, element } = addressParts(editing.target);
  const timeline = element?.id;
  if (id !== block.id || timeline === undefined) return null;
  const { manifest } = block;
  const { ancestry } = manifestIndex(manifest);
  const lineage = ancestry.get(timeline) ?? [];
  const root = lineage[0];
  if (root === undefined) return null;
  const members = new Set(manifest.groups.flatMap((group) => group.members));
  if (lineage.slice(1).some((below) => members.has(below))) return null;
  if (!members.has(root)) return root;
  const drawsAncestorCard = [...members].some(
    (member) => member !== root && ancestry.get(member)?.[0] === root,
  );
  return drawsAncestorCard ? root : null;
}

/** Whether a line of a drawing is covered at a point (block-local canvas units): a box stacked above it holds the point. */
export type Covered = (axis: LineAxis, point: DrawingPoint) => boolean;

/**
 * The order a block node shows its drawing in, from bottom to top, with the
 * ancestor cards of the root `raised` raised (`raisedRoot`, else `null`):
 * the ancestor cards that are not raised (`docs/drawing.md` in TimeToShare,
 * section 8.8, in record order, a later one over an earlier one), then
 * every other frame and card (one level: a member's card lies in its
 * frame, and items laid over one another by the user cover nothing here),
 * then the raised ancestor cards, in record order. The one statement of
 * that order: the block node draws by it (`raisedLayers`), the pointer and
 * every place of a coordinate read lines by `covered`, the marquee and an
 * editor's focus leave out what lies `behind`.
 */
export interface Stacking {
  /** The root whose ancestor cards are raised, else `null`. */
  readonly raised: string | null;
  /** How high a line lies: the rank of the card drawing it. */
  readonly rankOf: (axis: LineAxis) => number;
  /** Whether a line lies in a raised card, above every frame. */
  readonly lifted: (axis: LineAxis) => boolean;
  /** Whether a line lies in an ancestor card below the frames. */
  readonly sunk: (axis: LineAxis) => boolean;
  /** Whether a line is covered at a point: a displayed frame or card of a higher rank holds the point. */
  readonly covered: Covered;
  /** Whether the element at an index of `drawing.elements` lies in an ancestor card below the frames. */
  readonly behind: (index: number) => boolean;
  /** Whether the element at an index of `drawing.elements` lies in a raised card. */
  readonly above: (index: number) => boolean;
  /**
   * Whether the element at an index of `drawing.elements` is covered at a point: a displayed
   * frame or card of a higher rank than the card drawing it holds the point.
   */
  readonly coveredElement: (index: number, point: DrawingPoint) => boolean;
}

const stackings = new WeakMap<Drawing, Map<string | null, Stacking>>();

/** The box `box` holds the point `point` (both in block-local canvas units): its rectangle, edges included. */
function holdsPoint(box: DrawnBox, point: DrawingPoint): boolean {
  return (
    point.x >= box.x &&
    point.x <= box.x + box.width &&
    point.y >= box.y &&
    point.y <= box.y + box.height
  );
}

/**
 * The stacking of `drawing` with the ancestor cards of `raised` raised
 * (`Stacking`), once per drawing and root. Ranks: the `n` ancestor cards
 * not raised 0 to `n − 1` by record order, every other frame and card `n`,
 * a raised one `n + 1` plus its record index. A line takes the rank of the
 * card drawing it (an ancestor card's lines carry `LineAxis.ancestor`, its
 * key the card's); a box whose rectangle is not drawn covers nothing.
 */
export function stackingOf(drawing: Drawing, raised: string | null): Stacking {
  let byRoot = stackings.get(drawing);
  if (byRoot === undefined) {
    byRoot = new Map();
    stackings.set(drawing, byRoot);
  }
  const known = byRoot.get(raised);
  if (known !== undefined) return known;
  const cards = drawing.boxes.filter(isAncestorCard);
  const level = cards.length;
  const rankOfCard = (box: DrawnBox, at: number) =>
    raised !== null && box.address.id === raised ? level + 1 + at : at;
  const cardRanks = new Map(
    cards.map((box, at) => [box.key === null ? "" : placeKeyText(box.key), rankOfCard(box, at)]),
  );
  const ranked = drawing.boxes.flatMap((box): { box: DrawnBox; rank: number }[] => {
    if (!box.displayed || (box.kind !== "frame" && box.kind !== "card")) return [];
    const at = cards.indexOf(box);
    return [{ box, rank: at < 0 ? level : rankOfCard(box, at) }];
  });
  const ranges = cards.map((box, at) => ({ range: box.range, rank: rankOfCard(box, at) }));
  const rankOf = (axis: LineAxis) =>
    axis.ancestor === undefined ? level : (cardRanks.get(placeKeyText(axis.card)) ?? level);
  const coverers = new Map<number, readonly DrawnBox[]>();
  const coveringAbove = (rank: number) => {
    let found = coverers.get(rank);
    if (found === undefined) {
      found = ranked.filter((item) => item.rank > rank).map(({ box }) => box);
      coverers.set(rank, found);
    }
    return found;
  };
  const inRange = (index: number, test: (rank: number) => boolean) =>
    ranges.some(({ range, rank }) => test(rank) && range.start <= index && index < range.end);
  const rankOfElement = (index: number) =>
    ranges.find(({ range }) => range.start <= index && index < range.end)?.rank ?? level;
  const stacking: Stacking = {
    raised,
    rankOf,
    lifted: (axis) => rankOf(axis) > level,
    sunk: (axis) => rankOf(axis) < level,
    covered: (axis, point) => coveringAbove(rankOf(axis)).some((box) => holdsPoint(box, point)),
    behind: (index) => inRange(index, (rank) => rank < level),
    above: (index) => inRange(index, (rank) => rank > level),
    coveredElement: (index, point) =>
      coveringAbove(rankOfElement(index)).some((box) => holdsPoint(box, point)),
  };
  byRoot.set(raised, stacking);
  return stacking;
}

/** Whether `box` is a band. */
export function isBand(box: DrawnBox): box is BandBox {
  return box.kind === "band" && box.band !== undefined;
}

/** The one string form of a frame's or card's identity, its place key's (`placeKeyText`). */
export function boxKey(box: DrawnBox): string | null {
  return box.key === null ? null : placeKeyText(box.key);
}

/** A point in a drawing's own units. */
export interface DrawingPoint {
  readonly x: number;
  readonly y: number;
}

/** What a descriptor draws, as the pointer and the marks read it. */
export type Role = ContainerKind | "shadow" | "boundary" | "element";

/** What a pointer target hits in block `block`. */
export interface Hit {
  readonly block: BlockId;
  /** A container's kind, or `"element"` for anything else drawn. */
  readonly kind: ContainerKind | "element";
  /** `{block}` for the block itself, else the address of the element in the block. */
  readonly address: Address;
  /** The container hit: the block, a frame, a card or a band; `null` for an element. */
  readonly box: DrawnBox | null;
  /** Whether the target is a segment's boundary line. */
  readonly boundary: boolean;
  /**
   * The displayed frame or card on top at the point (`boxAt`); `null`
   * outside every one, or when no point was given.
   */
  readonly within: DrawnBox | null;
}

/**
 * What the pointer highlights in a block, held by strings so that a redraw
 * keeps it: a box by its place key (`boxKey`), a boundary and a band by
 * their addresses' keys (`addressKey`), a band also by the place key of the
 * card holding it, so that of the cards of one timeline only the one under
 * the pointer shows its band.
 */
export interface Hover {
  /** A card or a frame. The block itself is never marked: its node shows it. */
  readonly box: string | null;
  readonly boundary: string | null;
  /** The band the pointer is on (`bandUnder`), in every view. */
  readonly band: string | null;
  /** The place key (`placeKeyText`) of the card holding that band; `null` without one. */
  readonly bandHolder: string | null;
}

/** Nothing highlighted. */
export const NO_HOVER: Hover = { box: null, boundary: null, band: null, bandHolder: null };

/** The boxes holding part of a selection: the block itself, and its frames and cards by `boxKey`. */
export interface Holding {
  readonly block: boolean;
  readonly boxes: ReadonlySet<string>;
}

interface Index {
  /** Every record of every container, by its address's key, in drawing order. */
  readonly byAddress: ReadonlyMap<string, readonly DrawnBox[]>;
  /** The frames and cards by their place keys (`boxKey`). */
  readonly byKey: ReadonlyMap<string, ItemBox | CardBox>;
  /** The displayed frames and cards by the index of the element drawing their own rectangle. */
  readonly byShape: ReadonlyMap<number, DrawnBox>;
  /** The first element drawn with each address, by its key. */
  readonly drawn: ReadonlyMap<string, DrawnElement>;
  /**
   * Every drawn address, by its key, with the displayed frames and cards it
   * is drawn as part of, by their `boxKey`s; a box is not part of itself.
   */
  readonly holders: ReadonlyMap<string, ReadonlySet<string>>;
}

const indices = new WeakMap<Drawing, Index>();

function indexOf(drawing: Drawing): Index {
  let found = indices.get(drawing);
  if (found === undefined) {
    const byAddress = new Map<string, DrawnBox[]>();
    const byKey = new Map<string, ItemBox | CardBox>();
    const byShape = new Map<number, DrawnBox>();
    const drawn = new Map<string, DrawnElement>();
    const holders = new Map<string, Set<string>>();
    for (const element of drawing.elements) {
      const key = addressKey(element.address);
      if (drawn.has(key)) continue;
      drawn.set(key, element);
      holders.set(key, new Set());
    }
    for (const box of drawing.boxes) {
      const address = addressKey(box.address);
      const records = byAddress.get(address);
      if (records === undefined) byAddress.set(address, [box]);
      else records.push(box);
      const own = boxKey(box);
      if (isItem(box) || isCard(box)) byKey.set(placeKeyText(box.key), box);
      if (box.kind !== "frame" && box.kind !== "card") continue;
      if (own === null || !isDisplayed(box)) continue;
      byShape.set(box.range.start, box);
      for (const { address: part } of drawing.elements.slice(box.range.start, box.range.end)) {
        const partKey = addressKey(part);
        if (partKey !== address) holders.get(partKey)?.add(own);
      }
    }
    // A frame's gaps are written after every item, outside its range: the frame holds them too.
    for (const exposure of drawing.elisions) {
      if (exposure.kind !== "frame") continue;
      const frame = byKey.get(placeKeyText(exposure.key));
      const own = frame === undefined || !isDisplayed(frame) ? null : boxKey(frame);
      if (own === null) continue;
      for (const gap of exposure.gaps) holders.get(addressKey(gap.address))?.add(own);
    }
    found = { byAddress, byKey, byShape, drawn, holders };
    indices.set(drawing, found);
  }
  return found;
}

/**
 * Whether `box` is drawn: a frame or a card is when its own rectangle is
 * (`DrawnBox.displayed`; one that is not displayed keeps its record and the
 * range of what it still draws, section 2.4); the block's own box and a band,
 * which draws nothing, always count as drawn.
 */
export function isDisplayed(box: DrawnBox): boolean {
  return box.kind === "band" || box.displayed;
}

/**
 * The container of `drawing` at the element address `address`, its first
 * record (a timeline drawn at two lines has two records of each band, and a
 * member of several groups a card in each frame); the block for the
 * bundle's address `{}`; `undefined` where no container has it.
 */
export function boxOf(drawing: Drawing, address: ElementAddress): DrawnBox | undefined {
  return recordsOf(drawing, address)[0];
}

/** Every record of the container of `drawing` at the element address `address`, in drawing order. */
function recordsOf(drawing: Drawing, address: ElementAddress): readonly DrawnBox[] {
  return indexOf(drawing).byAddress.get(addressKey(address)) ?? [];
}

/**
 * The container of `drawing`, the drawing of block `block`, that the
 * element address `address` names where `editing`, the innermost open
 * editor, works: as `boxOf` gives it, except for a card address, which
 * covers every card of its timeline: inside a group editor the card in that
 * group's frame (`frameGroupOf`), else the timeline's only card, a card
 * with a place before an ancestor card; `undefined` where no frame tells
 * several cards apart (on the arranger, in the bundle editor), and where no
 * container has the address.
 */
export function workedBox(
  drawing: Drawing,
  block: BlockId,
  address: ElementAddress,
  editing: Editing | null,
): DrawnBox | undefined {
  const all = recordsOf(drawing, address);
  const placed = all.filter((box) => !isAncestorCard(box));
  const records = placed.length > 0 ? placed : all;
  const [first, ...others] = records;
  if (first?.kind !== "card" || others.length === 0) return first;
  const group = frameGroupOf(block, editing);
  return group === null
    ? undefined
    : records.find((box) => box.holder !== null && samePlaceKey(box.holder, { item: group }));
}

/** The block's own record, the first of `drawing.boxes`. */
export function blockBox(drawing: Drawing): DrawnBox | undefined {
  return boxOf(drawing, BUNDLE_ADDRESS);
}

/** The frame or card of `drawing` whose place lies under `key`. */
export function keyedBox(drawing: Drawing, key: PlaceKey): ItemBox | CardBox | undefined {
  return indexOf(drawing).byKey.get(placeKeyText(key));
}

/**
 * The displayed frame or card whose own rectangle is the element at
 * `element` in `drawing.elements` (a card's shadow is drawn from the same
 * element); `undefined` for any other element.
 */
export function shapeBox(drawing: Drawing, element: number): DrawnBox | undefined {
  return indexOf(drawing).byShape.get(element);
}

/** The item `key` of `drawing`, a group's frame or an ungrouped root's card. */
export function itemOf(drawing: Drawing, key: PlaceKey): ItemBox {
  const box = keyedBox(drawing, key);
  if (box === undefined || !isItem(box)) {
    throw new RangeError(`${placeKeyText(key)} is no item of the drawing`);
  }
  return box;
}

/** The item holding `box`: the box itself when it is an item, its frame when it is a held card. */
export function itemHolding(drawing: Drawing, box: DrawnBox): ItemBox {
  if (isItem(box)) return box;
  const holder = isHeld(box) && box.holder !== null ? keyedBox(drawing, box.holder) : undefined;
  if (holder === undefined || !isItem(holder)) {
    throw new RangeError(`${addressKey(box.address)} is no frame or card of the drawing`);
  }
  return holder;
}

/**
 * The number of contents of the container `box` (`docs/drawing.md` in
 * TimeToShare, section 1) as layout records it: a block's items, a frame's
 * cards, a card's rows and bands; a band has none.
 */
export function contentCountOf(box: DrawnBox): number {
  return box.contentCount ?? 0;
}

/**
 * What a vertical Stretch of the container `box` changes (section 1): its
 * `margin` when it has exactly one content, which has no gap to widen, else
 * its `spacing`, the gap between its contents.
 */
export function verticalStretchOf(box: DrawnBox): "spacing" | "margin" {
  return contentCountOf(box) === 1 ? "margin" : "spacing";
}

function holds(box: DrawnBox, { x, y }: DrawingPoint): boolean {
  return box.x <= x && x <= box.x + box.width && box.y <= y && y <= box.y + box.height;
}

/**
 * The last displayed container of `kinds` (frames and cards unless named)
 * whose rectangle holds `point`, edges included: the one drawn on top, since
 * a frame is drawn before its cards and items that overlap are drawn in item
 * order; `null` where none does. A frame or card that is not displayed holds
 * no point.
 */
export function boxAt(
  drawing: Drawing,
  point: DrawingPoint,
  kinds: readonly ContainerKind[] = ["frame", "card"],
): DrawnBox | null {
  return (
    drawing.boxes.findLast(
      (box) => kinds.includes(box.kind) && holds(box, point) && isDisplayed(box),
    ) ?? null
  );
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

const offered = new WeakMap<Drawing, Map<string, readonly BandBox[]>>();

/**
 * The bands the drawing records for `timeline`, in drawing order: the bands
 * its timeline editor offers. Every recorded band is present; whether an
 * editor offers them at all (the timeline editor of `timeline`, the
 * innermost open editor of its block) is the caller's test. Memoized by the
 * drawing.
 */
export function offeredBands(drawing: Drawing, timeline: string): readonly BandBox[] {
  let byTimeline = offered.get(drawing);
  if (byTimeline === undefined) {
    byTimeline = new Map();
    offered.set(drawing, byTimeline);
  }
  let found = byTimeline.get(timeline);
  if (found === undefined) {
    found = drawing.boxes.filter(
      (box): box is BandBox => isBand(box) && box.band.timeline === timeline,
    );
    byTimeline.set(timeline, found);
  }
  return found;
}

/**
 * The offered band of `timeline` whose rectangle, its edges included, holds
 * `point` (in the drawing's units), the first in drawing order, else `null`.
 * A band 0 high holds the points of its edge only. A drawn element is hit
 * before any band: the caller asks only where the press hit no element.
 */
export function bandAt(drawing: Drawing, timeline: string, point: DrawingPoint): BandBox | null {
  const { x, y } = point;
  return (
    offeredBands(drawing, timeline).find(
      (band) => band.x <= x && x <= band.x + band.width && band.y <= y && y <= band.y + band.height,
    ) ?? null
  );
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

/**
 * The hit of the selected `address` of block `block` as Enter reads it,
 * from the drawing alone, with no point: the block itself for the block,
 * a displayed frame or card for its address (for the cards of a member of
 * several groups the one in the frame `editing` works in, `workedBox`, else
 * the first displayed, so a hidden card never hides a shown one), else the
 * first element drawn with that address; `null` when nothing draws it
 * (another block's address, a band, a box that is not displayed, an
 * element not drawn).
 */
export function hitForAddress(
  block: BlockId,
  drawing: Drawing,
  address: Address,
  editing: Editing | null = null,
): Hit | null {
  const parts = addressParts(address);
  if (parts.block !== block) return null;
  const { element } = parts;
  if (element === null) {
    return {
      block,
      kind: "block",
      address,
      box: blockBox(drawing) ?? null,
      boundary: false,
      within: null,
    };
  }
  const records = recordsOf(drawing, element);
  if (records.length > 0) {
    const box = workedBox(drawing, block, element, editing) ?? records.find(isDisplayed);
    if (box === undefined || box.kind === "band" || !isDisplayed(box)) return null;
    return { block, kind: box.kind, address, box, boundary: false, within: null };
  }
  const drawn = indexOf(drawing).drawn.get(addressKey(element));
  if (drawn === undefined) return null;
  return {
    block,
    kind: "element",
    address,
    box: null,
    boundary: drawn.type === "boundary",
    within: null,
  };
}

/**
 * What a press selects: what it hit, when it lies inside the edited element,
 * else nothing (`null`). A card selects the card (its shadow does the same),
 * a frame its group, any other element that element, each when `inside`
 * (the keys of the drawn addresses inside the edited element,
 * `BlockNodeData.inside`) holds its element address; the block itself
 * selects the block on the arranger (`editing` null) and in the block's own
 * bundle editor, never in another editor. A band selects itself: only a
 * band of the edited timeline is hit.
 */
export function pressSelection(
  hit: Hit,
  editing: Editing | null,
  inside: ReadonlySet<string>,
): Address | null {
  if (hit.kind === "band") return hit.address;
  if (hit.kind === "block") {
    const bundle =
      editing !== null && editing.target.block === hit.block && editing.target.id === undefined;
    return editing === null || bundle ? hit.address : null;
  }
  const { element } = addressParts(hit.address);
  return element !== null && inside.has(addressKey(element)) ? hit.address : null;
}

/**
 * What the pointer highlights: the box under it (a card or a frame), the
 * boundary it is on, and `band`, the band it is on (`bandUnder`), which
 * the caller reads only where the press lies inside the edited element.
 */
export function hoverOf(hit: Hit, band: BandBox | null): Hover {
  const { element } = addressParts(hit.address);
  const key = element === null ? null : addressKey(element);
  return {
    box: hit.within === null ? null : boxKey(hit.within),
    boundary: hit.boundary ? key : null,
    band: band === null ? null : addressKey(band.address),
    bandHolder: band?.holder == null ? null : placeKeyText(band.holder),
  };
}

/**
 * Whether the band `band` is the one `hover` marks: the hovered band's
 * address, held by the hovered card.
 */
export function isHoveredBand(band: BandBox, hover: Hover): boolean {
  return (
    hover.band === addressKey(band.address) &&
    hover.bandHolder === (band.holder === null ? null : placeKeyText(band.holder))
  );
}

/**
 * The band the pointer is on at `point` (in the drawing's units) of block
 * `hit.block`, drawn as `drawing`, as the pointer highlights it and as a
 * double-click opens it, in every view, where `hit` is no drawn element (an
 * element is hit before any band): in the timeline editor of one of the
 * block's timelines (`bandTimelineOf`) the band hit (`hitOf`), the one a
 * click selects; elsewhere, of the bands held by the card under the point
 * (the displayed card on top, `hit.within`, else the card hit) the last in
 * drawing order whose rectangle holds the point, so a child's band before
 * the band of its parent holding the child's line. `null` on an element,
 * where no band holds the point, and on a frame, an ancestor card (which
 * offers no band) or the block. Whether the press lies inside the edited
 * element is the caller's test.
 */
export function bandUnder(
  drawing: Drawing,
  hit: Hit,
  point: DrawingPoint,
  editing: Editing | null,
): BandBox | null {
  if (hit.kind === "band") return hit.box !== null && isBand(hit.box) ? hit.box : null;
  if (hit.kind === "element") return null;
  // In a timeline editor of this block a band under the point is hit (`hitOf`), never found here.
  if (bandTimelineOf(hit.block, editing) !== null) return null;
  const card = hit.within ?? hit.box;
  if (card === null || !isCard(card)) return null;
  const { key } = card;
  return (
    drawing.boxes.findLast(
      (box): box is BandBox =>
        isBand(box) && box.holder !== null && samePlaceKey(box.holder, key) && holds(box, point),
    ) ?? null
  );
}

/**
 * The boxes of `drawing` holding part of the selection `selected` (element
 * addresses by their keys, as the descriptors carry them): a displayed frame or card holds
 * the selection when an element of its range (`DrawnBox.range`) carries a
 * selected address, the box itself excepted. A card holds its member
 * drawing, its timeline and everything drawn with it; a frame its title, its
 * members' cards and what they hold; the block's own box every drawn
 * element. Where a box lies plays no part, so items that overlap change
 * nothing. So a selected card marks its frame and the block but not itself;
 * a line marks its card, that card's frame and the block; and an address
 * drawn in several cards, such as an ancestor line, marks each of them. An
 * address that is not drawn marks nothing. A band, which draws nothing,
 * counts as its timeline's line. A group elision's gap, written after every
 * item, is held by its frame (and, carried, by each ancestor card behind it).
 */
export function holdingOf(
  drawing: Drawing,
  selected: ReadonlyMap<string, ElementAddress>,
): Holding {
  const held = new Set<string>();
  let block = false;
  if (selected.size === 0) return { block, boxes: held };
  const { holders } = indexOf(drawing);
  for (const address of selected.values()) {
    const line =
      address.facet === undefined || address.id === undefined ? address : idAddress(address.id);
    const holding = holders.get(addressKey(line));
    if (holding === undefined) continue;
    block = true;
    for (const box of holding) held.add(box);
  }
  return { block, boxes: held };
}

/**
 * Whether a descriptor shows the selection: the address it carries, keyed
 * `key` (`addressKey`, computed once per drawing), is selected and it is not
 * a card's shadow, so a selected card glows on its own rectangle.
 */
export function showsSelection(
  role: Role,
  key: string,
  selected: ReadonlyMap<string, ElementAddress>,
): boolean {
  return role !== "block" && role !== "shadow" && selected.has(key);
}

/**
 * Whether a descriptor shows that its box holds part of the selection: a
 * card's or a frame's own rectangle, `box`, among `holding` (`holdingOf`),
 * never a card's shadow.
 */
export function showsContainedSelection(
  role: Role,
  box: DrawnBox | undefined,
  holding: ReadonlySet<string>,
): boolean {
  const key = box === undefined ? null : boxKey(box);
  return (role === "card" || role === "frame") && key !== null && holding.has(key);
}
