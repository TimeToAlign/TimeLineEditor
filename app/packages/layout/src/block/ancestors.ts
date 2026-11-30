/**
 * The ancestor cards of a block (`docs/drawing.md` in TimeToShare, section
 * 8.8): the root of a member that is a child timeline, drawn whole behind
 * the frame of that member's group at the proportions of its own axis, its
 * line continuing the member's ancestor line of it. An ancestor card takes
 * no room: no item moves for it and the block's one horizontal layout does
 * not count it.
 */

import {
  type ContainerRef,
  cardAddress,
  idAddress,
  indexOf,
  type OwnerAddress,
  placeKeyText,
  type Real,
  sameAddress,
} from "@timetoalign/tilie-core";
import {
  type AncestorCard,
  ancestorOffsets,
  BLOCK_KEY,
  elementKey,
  reachOf,
} from "@timetoalign/tilie-core/drawing";
import type { DrawnAxis, ElisionExposure } from "../boxes.ts";
import { placedAt, placedAxis } from "../canvas.ts";
import type { Style } from "../cascade.ts";
import { CARD_SPACING, G, K, SHADOW_OFFSET } from "../constants.ts";
import { DEFAULT_VIEW, type DrawnElement } from "../elements.ts";
import {
  type AncestorElisions,
  ancestorElisions,
  ancestorProportion,
  carriedGaps,
  exposedGap,
  type FrameRoom,
  type Stretch,
} from "../elisions.ts";
import { layoutMember, layoutScope, type MemberLayout } from "../member.ts";
import type { TextMeasure } from "../metrics.ts";
import { add, lengthValue, negate, proportion } from "../numbers.ts";
import { type Context, type Holder, shown, withAxis } from "../traversal.ts";
import { axesOf } from "./axes.ts";
import {
  type Columns,
  columnsOf,
  contentRight,
  type Horizontal,
  horizontalOf,
} from "./horizontal.ts";
import type { ItemDrawing, LaidItem } from "./items.ts";
import type { AlignedRows, Card, Item, Reach } from "./places.ts";

/**
 * A displayed ancestor card laid out behind its frame, in that frame's item
 * coordinates: its own rectangle first, then its root's member drawing, and
 * the axes of the lines that drawing draws.
 */
export interface LaidAncestorCard {
  /** Its container as core lists it. */
  readonly ref: ContainerRef;
  /** The group whose frame it lies behind and the member it is aligned to. */
  readonly group: string;
  readonly member: string;
  /**
   * Every group whose frame it lies behind: `[group]`, or for a root drawn once behind a row every
   * group hanging on it, in the row's order (section 8.8, Drawn once).
   */
  readonly groups: readonly string[];
  /**
   * Where it is drawn: the place and scale of the frame it lies behind, or for a root drawn once
   * the place of its card's top left corner and its first group's scale.
   */
  readonly place: { readonly x: number; readonly y: number; readonly scale: number };
  readonly elements: readonly DrawnElement[];
  /**
   * The axes of its root's member drawing, in item coordinates and in the order of their
   * elements, each marked with `ancestor` as the card's record is.
   */
  readonly axes: readonly DrawnAxis[];
  /** Its rectangle in item coordinates. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The number of its contents: its root's row and its root's present bands. */
  readonly contentCount: number;
  /** The right and bottom edges it draws, its shadow included, for the block's size. */
  readonly rights: readonly number[];
  readonly bottoms: readonly number[];
  /** What it decides of its elisions (section 8.9), in its frame's item coordinates. */
  readonly exposure: ElisionExposure;
}

/** The ordinate of the first line element at `address` of `type` among `elements`. */
export function lineAt(
  elements: readonly DrawnElement[],
  type: "timeline" | "child" | "ancestor",
  address: OwnerAddress,
): number | undefined {
  for (const element of elements) {
    if (element.type === type && sameAddress(element.address, address)) return element.y;
  }
  return undefined;
}

/** Where an ancestor card lies behind its frame, before its root is laid out (section 8.8). */
export interface Behind {
  readonly ancestor: AncestorCard;
  readonly ref: ContainerRef;
  /** Its style, and whether that style displays it. */
  readonly style: Style;
  readonly displayed: boolean;
  /** The frame's item, and the index of the card of the member it is aligned to. */
  readonly item: Item;
  readonly frameAt: number;
  readonly cardAt: number;
  /** `ts` (negated: the offsets from the root down to the member), `λ`, `te`, `xs`, `LA`. */
  readonly below: Real;
  readonly ts: Real;
  readonly lambda: Real;
  readonly te: Real;
  readonly xs: number;
  readonly LA: number;
  /** Its key, `{item: G, member: R}`. */
  readonly key: { readonly item: string; readonly member: string };
}

/**
 * The ancestor cards of the block in the order of section 8.8, the frames
 * taken in the order of `items` (the item order of an arranged block, section
 * 8.5), whether displayed or not, at
 * the start `s0` of the block's member drawings: for the ancestor card of the
 * root `R` aligned to the member `M` in the frame `G`, `ts` the start of `R`
 * on `M`'s axis (the offsets from `R` down to `M`, summed and negated), `λ`
 * `M`'s length or reach, `te = ts + λR` (`R`'s length or reach), the
 * proportions `us = ts / λ` and `ue = te / λ`, `xs = s0 + L × us`, `xe = s0 +
 * L × ue` with `L` the frame's length, and `LA = xe − xs`.
 */
export function behind(
  context: Context,
  block: Holder,
  items: readonly Item[],
  s0: number,
): Behind[] {
  const { manifest, cascade } = context;
  const found = indexOf(manifest).containers.ancestorCards.flatMap(({ ref, card: ancestor }) => {
    const { group, member, root } = ancestor;
    const R = root.timeline;
    const M = member.timeline;
    const style = cascade.resolve(
      elementKey("ancestor_card", cardAddress(R.id), R, BLOCK_KEY),
      block.style,
    );
    const frameAt = items.findIndex((item) => item.frame !== null && item.key.item === group.id);
    const item = items[frameAt];
    const cardAt = item?.cards.findIndex((card) => card.member.timeline.id === M.id) ?? -1;
    if (item === undefined || cardAt === -1) return [];
    const [below] = ancestorOffsets(member);
    if (below === undefined) return [];
    const ts = negate(below);
    const lambda = lengthValue(M) ?? reachOf(M, manifest);
    const te = add(ts, lengthValue(R) ?? reachOf(R, manifest));
    const L = item.length;
    const xs = s0 + L * proportion(ts, lambda);
    const xe = s0 + L * proportion(te, lambda);
    const key = { item: group.id, member: R.id };
    const displayed = shown(style);
    return [
      {
        ancestor,
        ref,
        style,
        displayed,
        item,
        frameAt,
        cardAt,
        below,
        ts,
        lambda,
        te,
        xs,
        LA: xe - xs,
        key,
      },
    ];
  });
  // The frames in the order of the items, each frame's cards in its display order.
  return found.sort((left, right) => left.frameAt - right.frameAt);
}

/**
 * `R` laid out alone (section 8.8, step 1): the one ungrouped root of a block of nothing else, at
 * `LA`, without any gap.
 */
export function alone(context: Context, block: Holder, at: Behind): MemberLayout {
  const laid: Context = { ...context, placement: { ...context.placement, length: at.LA } };
  return layoutMember(laid, at.ancestor.root, block, at.key, CARD_SPACING, 0, null);
}

/** `M`'s span on `R`'s axis, from `−ts` to `−ts + λ`: the protected span (section 8.9). */
export const protectedSpan = (at: Behind): Stretch => [at.below, add(at.below, at.lambda)];

/** A frame's rectangle in its item coordinates: its left edge, width and height. */
export interface FrameBox {
  readonly x: number;
  readonly width: number;
  readonly height: number;
}

/** The frame of each laid item, by its index; undefined for a block-held card. */
export function frameBoxes(laid: readonly LaidItem[]): (FrameBox | undefined)[] {
  return laid.map(({ boxes }) => boxes.find((box) => box.kind === "frame"));
}

/**
 * The root of an ancestor card laid out alone (section 8.8, step 1): `first`
 * without any gap, which its proportion's `σ` reads; the elisions the card
 * draws (section 8.9); and `layout`, `first` laid out on their axis, the
 * card's own rows.
 */
export interface ElidedRoot {
  readonly first: MemberLayout;
  readonly elisions: AncestorElisions;
  readonly layout: MemberLayout;
  /**
   * Where `R`'s start lies in its frame's item coordinates and the graphical length it is laid out
   * at, where they are not the card's `xs` and `LA`, and its top, the block's spacing above its
   * frame: a root drawn at its block's shared scale (section 8.8, One scale).
   */
  readonly placed?: { readonly xs: number; readonly LA: number; readonly top: number };
}

/**
 * The roots of the block's ancestor cards laid out alone on their elided
 * axes, each once, by the card's place key: `frames` the frames of the
 * block's items as first laid out, before any member card's ancestor rows
 * align on the card behind it (section 8.3), by item index, and `s0` the
 * start of their member drawings. The card's proportion reads its frame so
 * laid out, so that the rows the card draws, which the member cards' rows
 * then take (`alignedRows`), depend on nothing those rows move. Undefined
 * for a card whose frame is not laid out.
 */
export function elidedRoots(
  context: Context,
  block: Holder,
  frames: readonly (FrameBox | undefined)[],
  s0: number,
): (at: Behind) => ElidedRoot | undefined {
  const memo = new Map<string, ElidedRoot | undefined>();
  return (at) => {
    const key = placeKeyText(at.key);
    if (memo.has(key)) return memo.get(key);
    const frame = frames[at.frameAt];
    let found: ElidedRoot | undefined;
    if (frame !== undefined) {
      const first = alone(context, block, at);
      const elisions = elisionsBehind(context, at, first, frame, s0);
      const { axis } = elisions;
      const layout =
        axis === undefined ? first : layoutScope(withAxis(first.scope, axis), at.key, undefined);
      found = { first, elisions, layout };
    }
    memo.set(key, found);
    return found;
  };
}

/** The ordinates of the lines of `R`'s timelines in its drawing alone, by timeline ID (section 8.8, step 1). */
function ordinatesOf(layout: MemberLayout): Map<string, number> {
  const ordinates = new Map<string, number>();
  for (const element of layout.drawAt(0, 0, 0, layout.height).elements) {
    const { id } = element.address;
    if ((element.type === "timeline" || element.type === "child") && id !== undefined) {
      if (!ordinates.has(id)) ordinates.set(id, element.y);
    }
  }
  return ordinates;
}

/**
 * The elisions of the ancestor card `at` (section 8.9), `R` laid out alone as
 * `first`, behind its frame drawn `frame` wide and high, the block's member
 * drawings starting at `s0`: the gaps carried from its frame, then by its mode
 * its stored card elisions or the elisions it derives, none in `M`'s span, the
 * protected span. Its proportion is the one `elision-proportion` states or
 * `auto` computes (`ancestorProportion`), unless `proportion` is given, as for
 * a root drawn once behind a row (section 8.8), which takes the least of its
 * ancestor cards'.
 */
export function elisionsBehind(
  context: Context,
  at: Behind,
  first: MemberLayout,
  frame: { readonly x: number; readonly width: number; readonly height: number },
  s0: number,
  proportion?: number,
): AncestorElisions {
  const { ancestor, style, item, below, ts, lambda, te } = at;
  const R = ancestor.root.timeline;
  const L = item.length;
  const chain = ancestor.member.ancestors.map((each) => each.timeline.id);
  const styled: Style =
    proportion === undefined ? style : { ...style, "elision-proportion": proportion };
  const elisions = ancestorElisions(
    first.scope,
    styled,
    protectedSpan(at),
    chain,
    carriedGaps(item.elisions, ts, lambda, R.number_type),
    frameRoom(frame, s0, L - item.DG),
    () => {
      const widest = first.names.length === 0 ? 0 : Math.max(...first.names);
      return ancestorProportion({
        view: context.placement.view ?? DEFAULT_VIEW,
        scale: item.scale,
        L,
        drawnLength: L - item.DG,
        width: frame.width,
        height: frame.height,
        sigma: K + widest + (first.names.length === 0 ? 0 : G),
        lambda,
        EL: below,
        ER: add(te, negate(lambda)),
      });
    },
  );
  return proportion === undefined
    ? elisions
    : { ...elisions, automatic: style["elision-proportion"] === "auto" };
}

/**
 * The room a frame `frame` leaves left of its member drawings, which start at
 * `s0`, and right of its members' drawn length `drawnLength` (section 8.8,
 * step 2), in its item coordinates: the widths of the seams of an ancestor
 * card behind it, so that what lies outside `M`'s span lies outside the frame.
 */
export function frameRoom(
  frame: { readonly x: number; readonly width: number },
  s0: number,
  drawnLength: number,
): FrameRoom {
  return { left: s0 - frame.x, right: frame.x + frame.width - (s0 + drawnLength) };
}

/**
 * The rows the member cards of the block align on the ancestor cards behind
 * them (section 8.3): for every displayed ancestor card whose root's line is
 * drawn and whose target line is drawn in its member's card, at the block's
 * columns `columns`, the ordinates of its root's timelines in `rowsOf` of it,
 * its root laid out alone on the gaps the card draws, carried, stored and
 * derived alike, so that every label stack the card draws counts in `dr`;
 * for each member card of that frame below that root. A card `rowsOf` gives
 * nothing for aligns nothing (behind a row, only a root's once card does,
 * section 8.8).
 */
export function alignedRows(
  context: Context,
  block: Holder,
  items: readonly Item[],
  columns: Columns,
  rowsOf: (at: Behind) => MemberLayout | undefined,
): AlignedRows {
  const aligned = new Map<string, ReadonlyMap<string, number>>();
  for (const at of behind(context, block, items, columns.s0)) {
    if (!at.displayed) continue;
    const card = at.item.cards[at.cardAt];
    if (card === undefined) continue;
    const R = at.ancestor.root.timeline;
    const drawn = card.layout.drawAt(columns.s0, columns.n, card.top, card.top + card.height);
    const target =
      lineAt(drawn.elements, "ancestor", idAddress(R.id)) ??
      lineAt(drawn.elements, "timeline", idAddress(card.member.timeline.id));
    if (target === undefined) continue;
    const rows = rowsOf(at);
    if (rows === undefined || !rows.scope.rootEntry.drawn) continue;
    const ordinates = ordinatesOf(rows);
    for (const each of at.item.cards) {
      const below = each.member.ancestors[0]?.timeline.id === R.id;
      if (below && each.ref.key !== null) aligned.set(placeKeyText(each.ref.key), ordinates);
    }
  }
  return aligned;
}

/**
 * Every displayed ancestor card of the block (section 8.8), frame by frame and
 * by its members' display order, `block` the holder of the block's own
 * elements, `items` the block's items and `drawings` their member drawings at
 * the block's start `s0`, `rootOf` each card's root laid out alone on its
 * elided axis (`elidedRoots`). `R` is laid out as
 * the one ungrouped root of a block holding nothing else, at the length `LA`,
 * spacing 4 and margin 0, with the name column `K` and its own start `s0'`,
 * on its elided axis (section 8.9): the gaps carried from its frame, and as
 * its mode chooses its stored card elisions or the elisions it derives at
 * its proportion `r`, which reads the frame as drawn, `L' = L − DG`; its card
 * ends at `Ri + K`. It is moved so that its line starts at `xs + DL`, `DL` the
 * shrinks of the gaps left of `M`'s span, and lies at the ordinate of `R`'s
 * ancestor line in `M`'s card, on whichever side of `M`'s line `R`'s band
 * order puts it (section 8.3), or of `M`'s line where that ancestor line is
 * not displayed. An ancestor card whose style does not display it, or whose
 * line or target ordinate is not drawn, is not drawn. Its lines have axes
 * as any card's (`axesOf` over `R`'s drawing at `s0'` and `LA`), moved with
 * it.
 */
export function ancestorCards(
  context: Context,
  block: Holder,
  items: readonly Item[],
  drawings: readonly ItemDrawing[],
  horizontal: Horizontal,
  measure: TextMeasure,
  rootOf: (at: Behind) => ElidedRoot | undefined,
): LaidAncestorCard[] {
  const { manifest } = context;
  return behind(context, block, items, horizontal.s0).flatMap((at): LaidAncestorCard[] => {
    if (!at.displayed) return [];
    const { ancestor, ref, style, item, frameAt, cardAt, below, key } = at;
    const { group, member, root } = ancestor;
    const R = root.timeline;
    const M = member.timeline;
    const address = cardAddress(R.id);
    const drawn = drawings[frameAt]?.drawn[cardAt];
    if (drawn === undefined) return [];
    const target =
      lineAt(drawn.elements, "ancestor", idAddress(R.id)) ??
      lineAt(drawn.elements, "timeline", idAddress(M.id));
    if (target === undefined) return [];
    // Its elisions (section 8.9): the gaps carried from its frame, then by its mode its stored card
    // elisions or the derived ones, none in `M`'s span, the protected span.
    const elidedRoot = rootOf(at);
    if (elidedRoot === undefined) return [];
    const { elisions, layout } = elidedRoot;
    const xs = elidedRoot.placed?.xs ?? at.xs;
    const LA = elidedRoot.placed?.LA ?? at.LA;
    const chain = member.ancestors.map((each) => each.timeline.id);
    const elided = elisions.axis;
    const card: Card = {
      member: root,
      ref,
      address,
      style,
      stated: {},
      spacing: CARD_SPACING,
      margin: 0,
      top: 0,
      height: layout.height,
      layout,
      mode: elisions.mode,
    };
    const aloneItem: Item = {
      key,
      frame: null,
      stated: {},
      x: 0,
      y: 0,
      length: LA,
      scale: 1,
      spacing: CARD_SPACING,
      margin: 0,
      height: layout.height,
      cards: [card],
      content: layout.height,
      elisions: undefined,
      DG: 0,
    };
    const columns = columnsOf([aloneItem]);
    const own = layout.drawAt(columns.s0, columns.n, 0, layout.height);
    const right =
      contentRight(
        horizontalOf(columns, [aloneItem], [{ elements: own.elements, L: LA }], measure),
        LA,
      ) + K;
    const line = lineAt(own.elements, "timeline", idAddress(R.id));
    if (line === undefined) return [];
    // `R`'s line starts at `xs` plus the shrinks of the gaps left of `M`'s span.
    const DL = elided === undefined ? 0 : elided.shrinkBefore(below);
    const dx = xs + DL - columns.s0;
    const dy = elidedRoot.placed?.top ?? target - line;
    const rectangle: DrawnElement = {
      type: "ancestor_card",
      address,
      style,
      x: dx,
      y: dy,
      width: right,
      height: layout.height,
      shadowOffset: SHADOW_OFFSET,
    };
    const shadow = style.shadow === "none" ? 0 : SHADOW_OFFSET;
    const marked = { group: group.id, member: M.id };
    const axes = axesOf(manifest, root, key, own, columns.s0, LA, elided).map(
      (axis): DrawnAxis => ({ ...placedAxis(axis, dx, dy), ancestor: marked }),
    );
    const x0 = dx + columns.s0;
    return [
      {
        ref,
        group: group.id,
        member: M.id,
        groups: [group.id],
        place: { x: item.x, y: item.y, scale: item.scale },
        elements: [rectangle, ...own.elements.map((element) => placedAt(element, dx, dy))],
        axes,
        x: dx,
        y: dy,
        width: right,
        height: layout.height,
        contentCount: layout.contentCount,
        rights: [dx + right + shadow],
        bottoms: [dy + layout.height + shadow],
        exposure: {
          kind: "ancestor_card",
          key,
          address,
          mode: style["elision-mode"],
          drawn: elisions.mode,
          proportion: elisions.proportion,
          automatic: elisions.automatic,
          chain,
          depths: elisions.depths,
          display: elisions.display,
          gaps: (elided?.gaps ?? []).map((gap) =>
            exposedGap(gap, x0 + gap.left, x0 + gap.right, []),
          ),
          runs: elided?.runs ?? [{ u0: 0, u1: 1, L: LA, D: 0 }],
          x0,
          place: { x: item.x, y: item.y, scale: item.scale },
        },
      },
    ];
  });
}

/**
 * How far the displayed ancestor cards behind each frame reach, in its item coordinates (section
 * 8.8, No room), by the frame's place key text: their least top (0 where none rises above the
 * frame) and their largest bottom edge, shadows not counted; none for a frame without them.
 */
export function reachesOf(cards: readonly LaidAncestorCard[]): Map<string, Reach> {
  const reaches = new Map<string, Reach>();
  for (const card of cards) {
    const key = placeKeyText({ item: card.group });
    const known = reaches.get(key) ?? { top: 0, bottom: Number.NEGATIVE_INFINITY };
    reaches.set(key, {
      top: Math.min(known.top, card.y),
      bottom: Math.max(known.bottom, card.y + card.height),
    });
  }
  return reaches;
}
