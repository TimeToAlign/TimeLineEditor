/**
 * A block arranged side by side (`docs/drawing.md` in TimeToShare, sections
 * 8.6 and 8.8, Drawn once): its items in one row, packed from the left by
 * their row extents, and every shared root, one that two or more groups hang
 * on, drawn once behind the row on a line, several roots side by side on one
 * line where their extents leave room, each group standing where its anchor's
 * stretch lies on its roots. Every other ancestor card than the once card a
 * column's anchor lies on is kept behind its group's frame, as in a block not
 * arranged, so that no group stands apart from a root it hangs on. One under
 * another, every root two or more groups hang on, and every root of the common
 * unit at the one scale, is drawn once: its first group's card, grown to lie
 * behind every group hanging on it and the items of their stacks. The row, the
 * shared roots and the anchors are core's (`rowOf`); this module places them.
 */

import { cardAddress, idAddress, placeKeyText, type Real } from "@timetoalign/tilie-core";
import {
  type Anchor,
  type Column,
  compareByName,
  type Row,
  reachOf,
  stacksOf,
} from "@timetoalign/tilie-core/drawing";
import { compareReal } from "@timetoalign/tilie-core/numbers";
import type { NumberType } from "@timetoalign/timetoshare";
import { packed } from "../arrangement.ts";
import type { DrawnAxis } from "../boxes.ts";
import { CARD_SPACING, COMMON_UNIT, K, P, SHADOW_OFFSET, STANDARD_GAP } from "../constants.ts";
import type { DrawnElement } from "../elements.ts";
import {
  arrangementSource,
  type CardPiece,
  carriedGaps,
  type DrawnMode,
  derivedDisplay,
  drawnMode,
  type ElisionWord,
  exposedGap,
  type PlacedGap,
  type PlacedSeam,
  placedAxis,
  rounded,
  storedCuts,
  wholeUnit,
} from "../elisions.ts";
import { layoutScope, type MemberLayout } from "../member.ts";
import type { TextMeasure } from "../metrics.ts";
import { add, lengthValue, negate, proportion } from "../numbers.ts";
import { type CardAxis, type Context, type Holder, known, nth, withAxis } from "../traversal.ts";
import {
  alignedRows,
  alone,
  ancestorCards,
  type Behind,
  behind,
  type ElidedRoot,
  elidedRoots,
  frameBoxes,
  frameRoom,
  type LaidAncestorCard,
  lineAt,
  protectedSpan,
  reachesOf,
} from "./ancestors.ts";
import { axesOf } from "./axes.ts";
import { columnsOf, contentRight, type Horizontal, horizontalOf } from "./horizontal.ts";
import { type ItemDrawing, type LaidItem, type LaidOut, laidOut } from "./items.ts";
import { type Item, placeItems, stackedBottom, stackedTop } from "./places.ts";

/** The half of the standard gap a gap or seam between two anchors keeps on either side of `c`. */
const HALF_GAP = STANDARD_GAP / 2;

/** The row gap's least value: the standard gap and 8 on either side of it (section 8.6). */
const LEAST_ROW_GAP = 48;

/** How far beyond its outer frame's edge a shared root's start or end gap may begin (section 8.8). */
const OUTER_REACH = 8;

/** A block laid out in columns: its items at their places, laid out, and its ancestor cards. */
export interface RowLayout {
  readonly items: readonly Item[];
  readonly drawings: readonly ItemDrawing[];
  readonly horizontal: Horizontal;
  readonly laid: readonly LaidItem[];
  /**
   * The ancestor cards in the order they are written (section 8.5): the once cards of the shared
   * roots, row by row, each row's line by line from the top and on each line from the left, then
   * the kept ancestor cards (section 8.8, Drawn once), frame by frame in the item order.
   */
  readonly ancestors: readonly LaidAncestorCard[];
  /** The shared roots row by row, each row's line by line from the top and on each line from the left (section 1). */
  readonly roots: readonly string[];
}

/** One anchor of a group on a root, with the ancestor card behind that group aligned to it. */
interface Anchored {
  readonly anchor: Anchor;
  readonly at: Behind;
  /** `R` laid out alone behind the group, at that card's `LA` (section 8.8, step 1). */
  readonly first: MemberLayout;
}

/**
 * A column's anchor on a shared root (section 8.8, Columns): the anchor of its first group hanging
 * on the root, the column's stretch there, and the room right of the column.
 */
interface ColumnAnchor {
  readonly anchored: Anchored;
  readonly start: Real;
  readonly end: Real;
  /** The largest right edge of the column's frames and cards, in place coordinates. */
  readonly right: number;
  /** The smallest left edge of the frames and cards of the next column of the row; `right` where none is. */
  readonly next: number;
}

/** A shared root drawn once along the row, before its ordinates are known. */
interface OnceCard {
  /** The anchors of the columns hanging on it, from the left. */
  readonly anchors: readonly ColumnAnchor[];
  readonly layout: MemberLayout;
  readonly axis: CardAxis;
  /** The `display` of the gaps the arrangement cuts in it: its `elision-display`. */
  readonly display: readonly ElisionWord[];
  /** The start `s0'` and name column `n'` of `R` laid out alone. */
  readonly s0: number;
  readonly n: number;
  /** Its right edge `Ri' + K`, in its own coordinates. */
  readonly right: number;
  /** The ordinate `yR` of `R`'s line in its layout, its height `Hm`; null where its line is not drawn. */
  readonly yR: number | null;
  readonly height: number;
  /** Its first group's scale `s1`, its left edge in place coordinates. */
  readonly scale: number;
  readonly left: number;
  /** It is displayed and its root's line is drawn; it is drawn where the line it is aligned to is too. */
  readonly drawn: boolean;
}

/** An ancestor card at its block's one scale (section 8.8, One scale). */
interface Uniform {
  /** The card with `LA` its root's length at the one scale. */
  readonly at: Behind;
  /** Its root laid out alone at that length, without any gap, and on its cut axis. */
  readonly first: MemberLayout;
  readonly layout: MemberLayout;
  readonly axis: CardAxis | undefined;
  /** The position of a value of its root's axis from the one start `X0`, in place coordinates. */
  readonly X: (t: Real) => number;
  /** The mode its root's cuts follow, and whether that root's head card's mode is `auto`. */
  readonly mode: DrawnMode;
  readonly automatic: boolean;
  /** The start `s0'` of its root's line in `layout`, the cut layout it is drawn from. */
  readonly s0: number;
}

/**
 * A gap a root of the common unit is cut by at the one scale: from `s` to `e` on its own axis,
 * drawn `g` wide in place coordinates; `stored` the stored card elision's piece it draws, none for
 * a derived cut.
 */
interface Cut {
  readonly s: Real;
  readonly e: Real;
  readonly g: number;
  readonly stored: CardPiece | undefined;
}

/** Where a root is cut at the one scale, and where its values lie from `X0`. */
interface Cuts {
  readonly gaps: readonly Cut[];
  readonly mode: DrawnMode;
  readonly automatic: boolean;
  readonly X: (t: Real) => number;
  /** The natural width `along(e − s)` of a stretch, in place coordinates. */
  readonly natural: (s: Real, e: Real) => number;
}

/** How far a frame's displayed kept ancestor cards reach beyond it. */
interface Overhang {
  readonly left: number;
  readonly right: number;
}

/**
 * The block of `context` arranged in the rows `rows` (sections 8.6 and 8.8,
 * Drawn once): side by side one row of columns, one under another (`stacked`)
 * one row of one column for each column, in their order. A column's items
 * stand one under another, each at its x in the column, the first at 0 and
 * each further group so that its stretch starts where the run of the first
 * group placed on a shared root they share puts it; a column's row extent
 * runs from the least to the largest edge of its items' (their drawn widths
 * and the kept ancestor cards that lie beyond them),
 * the columns of a row packed from `P` the row gap `max(S, 48)` apart, the one
 * column of a stacked row from `P`, an item of a stacked row hanging on no
 * shared root at its default `x`. The once card of each shared root lies
 * behind its row, drawn in runs at its columns' anchors' scales, with a gap or
 * a seam between two columns and a start or an end gap where it runs on past
 * its outer frames; a row's shared roots lie on lines, one under another and
 * side by side where their extents lie `S` apart, the cards and the groups of
 * each column padded so that every column anchor lies on its root's line; the
 * tops so that the highest frame, card, once card or ancestor card of a row
 * lies at the first item's default `y`, `top`, or, stacked, a row the
 * block's spacing below everything above it, an item hanging on no shared root
 * at its default `y`; a row packed again further right where a once card
 * would lie left of `P`.
 */
export function rowLayout(
  context: Context,
  block: Holder,
  top: number,
  rows: readonly Row[],
  stacked: boolean,
  measure: TextMeasure,
): RowLayout {
  const { placement, manifest } = context;
  const spacing = placement.spacing;
  const order = rows.flatMap((row) => row.row);
  const shared = new Set(rows.flatMap((row) => row.roots));
  // The once cards are found on the items as first laid out: what they read of the row, its
  // frames' places, widths and heights and the block's columns, no ancestor row moves.
  // One scale (section 8.8): in a block arranged one under another, every root of the common unit
  // drawn as an ancestor card, once or kept, and every frame hanging on one are drawn at one scale,
  // `L` canvas units for `Umax`, the longest of those roots' covered stretches: a root's line and
  // the line of a frame's anchor below it give one second one length, so the frames lie over their
  // stretches of the roots behind them.
  const arrangedVertically =
    stacked && placement.arrangement !== null && placement.arrangement !== undefined;
  const common = (at: Behind) =>
    arrangedVertically && at.ancestor.root.timeline.unit === COMMON_UNIT;
  const firstPlaced = placeItems(context, block, top, new Map(), [], { order });
  const firstAts = behind(
    context,
    block,
    firstPlaced,
    laidOut(context, firstPlaced, measure).horizontal.s0,
  );
  const scaled = oneScale(firstAts.filter(common), placement.length);
  const lengths = new Map<string, number>();
  if (scaled !== undefined) {
    for (const [id, at] of firstAnchors(firstAts.filter(common), rows)) {
      lengths.set(id, scaled.along(at.lambda) / at.item.scale);
    }
    // Every other frame with a member of the common unit: at `along(λF)/sG`, `λF` the length or
    // reach of its longest member of that unit, so that member gives one second `along(1)` too.
    for (const item of firstPlaced) {
      if (item.frame === null || lengths.has(item.key.item)) continue;
      const lambdaF = longestCommon(item, manifest);
      if (lambdaF !== undefined) lengths.set(item.key.item, scaled.along(lambdaF) / item.scale);
    }
  }
  const arranged = { order, lengths };
  // The once cards are found on the items as first laid out: what they read of the row, its
  // frames' places, widths and heights and the block's columns, no ancestor row moves.
  const placed =
    lengths.size === 0 ? firstPlaced : placeItems(context, block, top, new Map(), [], arranged);
  const before = laidOut(context, placed, measure);
  const { horizontal } = before;
  const s0 = horizontal.s0;
  const frames = before.laid.map(({ boxes }) => boxes[0] ?? { x: 0, width: 0, height: 0 });
  // An item a drawing passes over (an unplaced virtual timeline) stands in no column.
  const indexOf = new Map(placed.map((item, index) => [item.key.item, index] as const));
  const indexAt = (id: string) => known(indexOf, id);
  const drawnItems = (column: Column) => column.items.filter((id) => indexOf.has(id));

  // Every group hanging on a root keeps its ancestor card of it behind its frame, laid out as in a
  // block not arranged, except a column's anchor on a shared root, which lies on the once card;
  // its abscissas widen the frame's row extent.
  const onLine = new Set(
    rows.flatMap((row) =>
      row.columns.flatMap((column) =>
        column.anchors.map((anchor) => placeKeyText({ item: anchor.group, member: anchor.root })),
      ),
    ),
  );
  const elided = elidedRoots(context, block, frameBoxes(before.laid), s0);
  const ats = new Map(
    behind(context, block, placed, s0).map((at) => [placeKeyText(at.key), at] as const),
  );
  // The groups hanging on each root, for the roots of another unit than the common one.
  const hangingOn = new Map<string, Set<string>>();
  for (const at of ats.values()) {
    const id = at.ancestor.root.timeline.id;
    hangingOn.set(id, (hangingOn.get(id) ?? new Set()).add(at.key.item));
  }
  // One under another, a root of another unit that two or more groups hang on is drawn once too,
  // laid out alone at the block's length `L`, as a root no group hangs on (section 8.8, Drawn once).
  const sharedElse = (at: Behind) => {
    if (!arrangedVertically || common(at)) return false;
    const lambdaR = add(at.te, negate(at.ts));
    return (
      (hangingOn.get(at.ancestor.root.timeline.id)?.size ?? 0) > 1 &&
      compareReal(lambdaR, zero(lambdaR)) > 0
    );
  };
  const atShared = (at: Behind) => (scaled !== undefined && common(at)) || sharedElse(at);
  /** The length in place coordinates of a stretch `t` of the root of `at` drawn once. */
  const alongOf =
    (at: Behind) =>
    (t: Real): number => {
      if (common(at)) return scaled === undefined ? 0 : scaled.along(t);
      return placement.length * proportion(t, add(at.te, negate(at.ts)));
    };
  // The roots drawn once one under another: those of the common unit at the one scale, and those of
  // another unit that two or more groups hang on, each drawn once behind every group hanging on it.
  const commonRoots = new Set(
    [...ats.values()].filter(atShared).map((at) => at.ancestor.root.timeline.id),
  );
  // Each root of the common unit is drawn once, as the card of its first group in the item order,
  // lying behind every group hanging on it (section 8.8, Drawn once); its groups in item order.
  const headOf = new Map<string, Behind>();
  const groupsOfRoot = new Map<string, string[]>();
  for (const at of ats.values()) {
    if (!atShared(at)) continue;
    const id = at.ancestor.root.timeline.id;
    if (!headOf.has(id)) headOf.set(id, at);
    const groups = groupsOfRoot.get(id) ?? [];
    if (!groups.includes(at.key.item)) groups.push(at.key.item);
    groupsOfRoot.set(id, groups);
  }
  const elseRoots = new Set(
    [...ats.values()].filter(sharedElse).map((at) => at.ancestor.root.timeline.id),
  );
  const isHead = (at: Behind) => headOf.get(at.ancestor.root.timeline.id)?.key.item === at.key.item;
  const headAt = (at: Behind) => known(headOf, at.ancestor.root.timeline.id);
  // Where each root of the common unit is cut, the same behind every frame: by the mode of its
  // first card in the item order, since one root drawn behind several frames is cut in one place.
  const cutsFound = new Map<string, Cuts>();
  const cutsOf = (at: Behind, first: MemberLayout): Cuts => {
    const id = at.ancestor.root.timeline.id;
    const found = cutsFound.get(id);
    if (found !== undefined) return found;
    const cards = [...ats.values()].filter(
      (each) => atShared(each) && each.ancestor.root.timeline.id === id,
    );
    const head = nth(cards, 0);
    const kept = cards.map(protectedSpan);
    const stored = storedCuts(first.scope, kept);
    const mode = drawnMode(head.style, stored.length > 0);
    // A root of another unit is cut only where its stored elisions cut it, as a root alone.
    const made = cutsAlong(
      first.scope,
      common(head) ? kept : [],
      mode,
      mode === "custom" ? stored : [],
      head.item.scale,
      alongOf(head),
      head.style["elision-mode"] === "auto",
    );
    cutsFound.set(id, made);
    return made;
  };
  const uniformFound = new Map<string, Uniform>();
  /**
   * The ancestor card `at` at the one scale: its root laid out alone at its length there, on its
   * cut axis, `X` the position of a value of its axis from the one start `X0`.
   */
  const uniformOf = (at: Behind): Uniform => {
    const key = placeKeyText(at.key);
    const found = uniformFound.get(key);
    if (found !== undefined) return found;
    const scale = at.item.scale;
    const lambdaR = add(at.te, negate(at.ts));
    const LA = alongOf(at)(lambdaR) / scale;
    const first = alone(context, block, { ...at, LA });
    const cuts = cutsOf(at, first);
    const scope = first.scope;
    const local = (t: Real) => cuts.X(t) / scale;
    const gaps: PlacedGap[] = cuts.gaps.map(({ s, e, g, stored }) => ({
      source:
        stored?.source ?? arrangementSource(scope, at.style, s, e, (scope.u(s) + scope.u(e)) / 2),
      a: s,
      b: e,
      n: cuts.natural(s, e) / scale,
      g: g / scale,
      left: local(s),
      right: local(e),
      entry: stored === undefined ? scope.rootEntry : stored.entry,
    }));
    const axis = gaps.length === 0 ? undefined : placedAxis(scope, gaps, [], local);
    // Behind two or more groups the card stands for all of them: the row of their members is named
    // by the root, never by the first group's member (section 8.8, Drawn once).
    const id = at.ancestor.root.timeline.id;
    const groupMembers = new Set(
      (groupsOfRoot.get(id)?.length ?? 0) > 1
        ? [...ats.values()]
            .filter((each) => atShared(each) && each.ancestor.root.timeline.id === id)
            .map((each) => each.ancestor.member.timeline.id)
        : [],
    );
    const layout =
      axis === undefined && groupMembers.size === 0
        ? first
        : layoutScope(
            axis === undefined ? scope : withAxis(scope, axis),
            at.key,
            undefined,
            groupMembers,
          );
    const made: Uniform = {
      at: { ...at, LA },
      first,
      layout,
      axis,
      X: cuts.X,
      mode: cuts.mode,
      automatic: cuts.automatic,
      s0: columnsOf([aloneItem({ at: { ...at, LA } }, layout)]).s0,
    };
    uniformFound.set(key, made);
    return made;
  };
  const atOf = (group: string, root: string) =>
    ats.get(placeKeyText({ item: group, member: root }));
  // At the one scale every item hanging on a root of the common unit stands where its first
  // anchor's start lies on that root, every such root starting at one abscissa `X0`: `uniformX`
  // holds its x less `X0`. Its first anchor: on a shared root, as core lists them, else its first
  // ancestor card of the common unit.
  const uniformX = new Map<string, number>();
  const stacks = stacksOf(manifest);
  const uniform = commonRoots.size > 0;
  if (uniform) {
    // A root of the common unit places its groups before a root of another unit drawn once does.
    const drawnOnce = [...ats.values()].filter(atShared);
    const anchors = firstAnchors(drawnOnce.filter(common), rows);
    for (const [id, at] of firstAnchors(drawnOnce.filter(sharedElse), rows)) {
      if (!anchors.has(id)) anchors.set(id, at);
    }
    for (const item of placed) {
      const at = anchors.get(item.key.item);
      if (at !== undefined)
        uniformX.set(item.key.item, uniformOf(headAt(at)).X(at.below) - item.scale * s0);
    }
    // An item of a stack placed by no root stands at the x of the first of its stack's items that is.
    for (const item of placed) {
      const id = item.key.item;
      if (uniformX.has(id)) continue;
      const by = stacks.find((each) => each.includes(id))?.find((each) => uniformX.has(each));
      if (by !== undefined) uniformX.set(id, known(uniformX, by));
    }
  }
  const uniformRoots = new Map<string, ElidedRoot>();
  /**
   * What a card at the one scale draws: its root alone on its cut axis, behind its frame, its start
   * at `X0`, `xs` so that it lies there after the shrinks of the cuts left of its member's span.
   */
  const uniformRoot = (at: Behind): ElidedRoot => {
    const key = placeKeyText(at.key);
    const found = uniformRoots.get(key);
    if (found !== undefined) return found;
    const { at: placedAt, first, layout, axis, mode, automatic } = uniformOf(at);
    const DL = axis === undefined ? 0 : axis.shrinkBefore(at.below);
    const x = known(uniformX, at.key.item);
    const made: ElidedRoot = {
      first,
      elisions: {
        mode,
        proportion: 1,
        automatic,
        depths: [],
        display: derivedDisplay(at.style),
        axis,
      },
      layout,
      placed: { xs: -x / at.item.scale - DL, LA: placedAt.LA },
    };
    uniformRoots.set(key, made);
    return made;
  };
  const ownRoot = (at: Behind): ElidedRoot | undefined => {
    if (atShared(at)) return isHead(at) ? uniformRoot(at) : undefined;
    if (shared.has(at.ancestor.root.timeline.id) && onLine.has(placeKeyText(at.key))) {
      return undefined;
    }
    return elided(at);
  };
  const ownCards = (laid: LaidOut) =>
    ancestorCards(context, block, laid.items, laid.drawings, laid.horizontal, measure, ownRoot);
  const overhangs = overhangsOf(before, ownCards(before));
  const gap = Math.max(spacing, LEAST_ROW_GAP);

  // Each anchor's root laid out alone once (section 8.8, step 1), however often a row reads it.
  const anchoredFound = new Map<string, Anchored | undefined>();
  const anchoredOf = (anchor: Anchor): Anchored | undefined => {
    const key = placeKeyText({ item: anchor.group, member: anchor.root });
    if (anchoredFound.has(key)) return anchoredFound.get(key);
    const at = atOf(anchor.group, anchor.root);
    const found = at === undefined ? undefined : { anchor, at, first: alone(context, block, at) };
    anchoredFound.set(key, found);
    return found;
  };
  const named = new Map(manifest.timelines.map((root) => [root.id, root] as const));
  const byName = (left: string, right: string) =>
    compareByName(known(named, left), known(named, right));

  // Each item's x in its column (section 8.8, Horizontally first): the first at 0, then, again and
  // again, the first group in the item order not yet placed that hangs on a shared root a placed
  // group hangs on, on the first such root in name order, its stretch starting where the run of
  // the first group placed on that root puts its start.
  const inColumn = new Map<string, number>();
  // `X0`: the least abscissa at which no root's card and no frame placed by a root lies left of `P`.
  const X0 = !uniform
    ? 0
    : Math.max(
        P,
        ...[...headOf.values()].map((at) => P + at.item.scale * uniformOf(at).s0),
        ...[...uniformX].map(([id, x]) => {
          const index = indexAt(id);
          return P - (x + nth(placed, index).scale * nth(frames, index).x);
        }),
      );
  for (const row of rows) {
    for (const column of row.columns) {
      const items = drawnItems(column);
      const hanging = (group: string) => row.anchors.filter((anchor) => anchor.group === group);
      const placedOrder: string[] = [];
      const put = (id: string, x: number) => {
        inColumn.set(id, x);
        placedOrder.push(id);
      };
      const [head] = items;
      if (head !== undefined) put(head, 0);
      for (;;) {
        const reached = new Set(placedOrder.flatMap((id) => hanging(id).map((a) => a.root)));
        const next = items.find(
          (id) => !inColumn.has(id) && hanging(id).some((anchor) => reached.has(anchor.root)),
        );
        if (next === undefined) break;
        const [root] = hanging(next)
          .map((anchor) => anchor.root)
          .filter((id) => reached.has(id))
          .sort(byName);
        const ref = placedOrder.find((id) => hanging(id).some((anchor) => anchor.root === root));
        const own = hanging(next).find((anchor) => anchor.root === root);
        const refAt = ref === undefined || root === undefined ? undefined : atOf(ref, root);
        const ownAt = root === undefined ? undefined : atOf(next, root);
        put(
          next,
          refAt === undefined || ownAt === undefined || own === undefined || ref === undefined
            ? 0
            : runOf(refAt, s0, known(inColumn, ref))(own.start) - runOf(ownAt, s0, 0)(own.start),
        );
      }
      // An item placed by no anchor stands at the x of its stack's first item so placed (the column's
      // first item counted), directly above or below it; any other at 0.
      const byAnchor = new Set(placedOrder);
      for (const id of items) {
        if (inColumn.has(id)) continue;
        const stack = stacks.find((each) => each.includes(id)) ?? [];
        const by = stack.find((each) => byAnchor.has(each));
        put(id, by === undefined ? 0 : known(inColumn, by));
      }
    }
  }

  // The row extent of each item, `left` at its x in the column less what reaches left of it, and
  // its width; a column's from its least `left` to its largest right edge.
  const extentOf = (id: string) => {
    const index = indexAt(id);
    const { left, right } = nth(overhangs, index);
    const scale = nth(placed, index).scale;
    return {
      left: known(inColumn, id) - left,
      width: left + scale * nth(frames, index).width + right,
    };
  };
  const columnExtent = (column: Column) => {
    const extents = drawnItems(column).map(extentOf);
    const left = Math.min(...extents.map((extent) => extent.left));
    const width = Math.max(...extents.map((extent) => extent.left - left + extent.width));
    return { left, width };
  };

  // The places along each row and its once cards, which follow from them alone.
  const xs = new Map<string, number>();
  const onces: OnceCard[][] = [];
  for (const row of rows) {
    const hangsOnNothing = stacked && row.roots.length === 0;
    const byRoot = (id: string) => {
      const x = uniformX.get(id);
      return x === undefined ? undefined : X0 + x;
    };
    const extents = row.columns.map(columnExtent);
    const lefts = (start: number) => {
      const offsets = packed(
        extents.map(({ width }) => ({ width, height: 0 })),
        { direction: "horizontal", gap, start: { x: start, y: 0 } },
      );
      const found = new Map<string, number>();
      row.columns.forEach((column, index) => {
        const at = nth(offsets, index).x;
        const { left } = nth(extents, index);
        for (const id of drawnItems(column)) {
          const shared = uniform ? byRoot(id) : undefined;
          found.set(
            id,
            shared ?? (hangsOnNothing || uniform ? P : at + (known(inColumn, id) - left)),
          );
        }
      });
      return found;
    };
    const onceAt = (found: ReadonlyMap<string, number>) =>
      row.roots.flatMap((root) => {
        if (commonRoots.has(root)) return [];
        const anchors = columnAnchors(row, root, found);
        if (anchors.length === 0) return [];
        return [onceCard(anchors, found, frames, horizontal, measure)];
      });
    const columnAnchors = (
      at: Row,
      root: string,
      found: ReadonlyMap<string, number>,
    ): ColumnAnchor[] => {
      const edges = at.columns.map((column) => {
        const items = drawnItems(column).map((id) => {
          const index = indexAt(id);
          const x = known(found, id);
          return { x, right: x + nth(placed, index).scale * nth(frames, index).width };
        });
        return {
          left: Math.min(...items.map((item) => item.x)),
          right: Math.max(...items.map((item) => item.right)),
        };
      });
      return at.columns.flatMap((column, index): ColumnAnchor[] => {
        const anchor = column.anchors.find((each) => each.root === root);
        const stretch = column.stretches.find((each) => each.root === root);
        const anchored = anchor === undefined ? undefined : anchoredOf(anchor);
        if (anchored === undefined || stretch === undefined) return [];
        const { right } = nth(edges, index);
        const next = edges[index + 1]?.left ?? right;
        return [{ anchored, start: stretch.start, end: stretch.end, right, next }];
      });
    };
    let found = lefts(P);
    let once = onceAt(found);
    const leftmost = Math.min(...once.map((card) => card.left));
    if (leftmost < P) {
      found = lefts(P + (P - leftmost));
      once = onceAt(found);
    }
    for (const [id, x] of found) xs.set(id, x);
    onces.push(once);
  }

  // The once card of each shared root is the ancestor card behind the group of the anchor of the
  // first column of the row hanging on it; it aligns its frame's rows on its own rows (section 8.3),
  // every label stack it draws counted, and a kept ancestor card aligns
  // its frame's as in a block not arranged.
  const onceRows = new Map(
    onces
      .flat()
      .map((card) => [placeKeyText(nth(card.anchors, 0).anchored.at.key), card.layout] as const),
  );
  const aligned = alignedRows(
    context,
    block,
    placed,
    horizontal,
    (at) => onceRows.get(placeKeyText(at.key)) ?? ownRoot(at)?.layout,
  );
  const items =
    aligned.size === 0 ? placed : placeItems(context, block, top, aligned, placed, arranged);
  const first = aligned.size === 0 ? before : laidOut(context, items, measure);

  // The ordinate `yM` of each column's anchors in their cards.
  const yM = new Map<Anchored, number>();
  for (const card of onces.flat()) {
    for (const { anchored } of card.anchors) {
      const line = anchorLine(first.drawings, anchored);
      if (line !== undefined) yM.set(anchored, line);
    }
  }
  const anchoredByKey = new Map(
    onces
      .flat()
      .flatMap((card) => card.anchors.map(({ anchored }) => anchored))
      .map((anchored) => [placeKeyText(anchored.at.key), anchored] as const),
  );
  /** The column's anchors whose lines are drawn, group by group from its top, each group's in display order. */
  const anchorsIn = (column: Column) =>
    column.anchors.flatMap((anchor) => {
      const anchored = anchoredByKey.get(placeKeyText({ item: anchor.group, member: anchor.root }));
      return anchored === undefined || !yM.has(anchored) ? [] : [anchored];
    });

  // The items of a column one under another (section 8.8, Vertically): `hG`, the top of each in
  // its column, the first at 0, each further one the block's spacing below the largest bottom edge
  // of the items above it and of their kept cards, lower where its own kept cards rise above it,
  // and lower by the gap `grown` grows above it.
  const stackedIn = (
    laid: LaidOut,
    own: readonly LaidAncestorCard[],
    grown: ReadonlyMap<string, number>,
  ) => {
    const reaches = reachesOf(own);
    const tops = new Map<string, number>();
    for (const row of rows) {
      for (const column of row.columns) {
        let lowest: number | undefined;
        for (const id of drawnItems(column)) {
          const item = nth(laid.items, indexAt(id));
          const reach = reaches.get(placeKeyText(item.key));
          const h = stackedTop(lowest, 0, spacing, item.scale, reach) + (grown.get(id) ?? 0);
          tops.set(id, h);
          const bottom = stackedBottom(h, item.scale, item.height, reach);
          lowest = lowest === undefined ? bottom : Math.max(lowest, bottom);
        }
      }
    }
    return tops;
  };
  const h0 = stackedIn(first, ownCards(first), new Map());
  /** `ŷM = hG + sG × yM`, the ordinate of a column's anchor in its column. */
  const yHat = (anchored: Anchored) =>
    known(h0, anchored.anchor.group) + anchored.at.item.scale * known(yM, anchored);

  // Row by row: its lines (section 8.8, Vertically, step 1), each shared root in its order taking
  // the highest line below the lines of the roots above it on which its extent overlaps none
  // already there; their ordinates (step 2), the first at 0, each further one below the cards of
  // the line above and as low as each column lying on both needs; the padding (step 3), the gap
  // above each later anchor's card in its frame, or above its group in its column, grown by what
  // its root's line asks beyond the column's own distance.
  const extentOfCard = (card: OnceCard) => ({
    left: card.left,
    right: card.left + card.scale * (card.right + SHADOW_OFFSET),
  });
  const padding = new Map<string, number>();
  const grown = new Map<string, number>();
  const laidRows = rows.map((row, rowAt) => {
    const once = nth(onces, rowAt);
    const cardOf = new Map(
      once.map((card) => [nth(card.anchors, 0).anchored.anchor.root, card] as const),
    );
    const roots = row.roots.filter((root) => cardOf.has(root));
    const lineOf = new Map<string, number>();
    const lines: string[][] = [];
    for (const root of roots) {
      const mine = extentOfCard(known(cardOf, root));
      let line = 0;
      for (const [upper, lower] of row.above) {
        const above = lineOf.get(upper);
        if (lower === root && above !== undefined) line = Math.max(line, above + 1);
      }
      const apart = (other: string) => {
        const theirs = extentOfCard(known(cardOf, other));
        return mine.right + spacing <= theirs.left || theirs.right + spacing <= mine.left;
      };
      while (line < lines.length && !nth(lines, line).every(apart)) line++;
      if (line === lines.length) lines.push([]);
      nth(lines, line).push(root);
      lineOf.set(root, line);
    }
    const lineY: number[] = [];
    const ordinate = new Map<string, number>();
    lines.forEach((onLine, line) => {
      if (line === 0) {
        lineY.push(0);
      } else {
        const above = nth(lines, line - 1);
        const candidates = [
          nth(lineY, line - 1) +
            Math.max(...above.map((root) => extentBelow(known(cardOf, root)))) +
            spacing +
            Math.max(...onLine.map((root) => extentAbove(known(cardOf, root)))),
        ];
        for (const column of row.columns) {
          const own = anchorsIn(column);
          own.forEach((each, index) => {
            const previous = index > 0 ? own[index - 1] : undefined;
            if (previous === undefined || !onLine.includes(each.anchor.root)) return;
            const Q = ordinate.get(previous.anchor.root);
            if (Q === undefined) return;
            candidates.push(Q + (yHat(each) - yHat(previous)));
          });
        }
        lineY.push(Math.max(...candidates));
      }
      for (const root of onLine) ordinate.set(root, nth(lineY, line));
    });
    for (const column of row.columns) {
      const own = anchorsIn(column);
      own.forEach((each, index) => {
        const previous = index > 0 ? own[index - 1] : undefined;
        if (previous === undefined) return;
        const delta =
          known(ordinate, each.anchor.root) -
          known(ordinate, previous.anchor.root) -
          (yHat(each) - yHat(previous));
        if (delta === 0) return;
        const { group } = each.anchor;
        if (group === previous.anchor.group) {
          const key = placeKeyText({ item: group, member: each.anchor.member });
          padding.set(key, delta / each.at.item.scale);
        } else {
          grown.set(group, (grown.get(group) ?? 0) + delta);
        }
      });
    }
    return { row, once, lines, ordinate };
  });
  const padded =
    padding.size === 0
      ? items
      : placeItems(context, block, top, aligned, items, { ...arranged, padding });
  const paddedLaid = padding.size === 0 ? first : laidOut(context, padded, measure);
  const own = ownCards(paddedLaid);
  const reaches = reachesOf(own);
  const hG = stackedIn(paddedLaid, own, grown);

  // The tops (step 4), row by row: a column at its first anchor's on its root less that anchor's
  // ordinate in it, each of its items that top plus its own; a once card at its line less its
  // reach above it; every column hanging on no shared root at the highest of them, the row's top,
  // or 0 where there is none. Then everything moves so that the highest frame, card, once card or
  // kept ancestor card lies at `top`; stacked, each row the block's spacing
  // below the largest bottom edge of everything above it, an item hanging on no shared root at its
  // default `y`.
  const ys = new Map<string, number>();
  const onceTops = new Map<OnceCard, number>();
  let lowest: number | undefined;
  for (const { row, once, ordinate } of laidRows) {
    const columnTops = new Map<Column, number>();
    for (const column of row.columns) {
      const [head] = anchorsIn(column);
      if (head !== undefined) {
        columnTops.set(column, known(ordinate, head.anchor.root) - yHat(head));
      }
    }
    const cardTops = once.map(
      (card) => known(ordinate, nth(card.anchors, 0).anchored.anchor.root) - extentAbove(card),
    );
    const highest = [...columnTops.values(), ...cardTops];
    const T0 = highest.length === 0 ? 0 : Math.min(...highest);
    const tops = new Map<string, number>();
    for (const column of row.columns) {
      const columnTop = columnTops.get(column) ?? T0;
      for (const id of drawnItems(column)) tops.set(id, columnTop + known(hG, id));
    }
    const ids = row.columns.flatMap(drawnItems);
    const bottomOf = (id: string, y: number) => {
      const item = nth(padded, indexAt(id));
      const reach = reaches.get(placeKeyText(item.key));
      return stackedBottom(y, item.scale, item.height, reach);
    };
    let shift: number;
    if (stacked && row.roots.length === 0) {
      // An item hanging on no shared root lies at its default `y` (section 8.6).
      const [id] = ids;
      const item = id === undefined ? undefined : nth(padded, indexAt(id));
      const reach = item === undefined ? undefined : reaches.get(placeKeyText(item.key));
      const y = item === undefined ? top : stackedTop(lowest, top, spacing, item.scale, reach);
      shift = y - (id === undefined ? 0 : known(tops, id));
    } else {
      const ownTops = own.flatMap((card) => {
        const y = tops.get(card.group);
        if (y === undefined) return [];
        const item = nth(padded, indexAt(card.group));
        return [y + item.scale * card.y];
      });
      const T = Math.min(...cardTops, ...ownTops, ...ids.map((id) => known(tops, id)));
      const Y = !stacked || lowest === undefined ? top : lowest + spacing;
      shift = Y - T;
    }
    for (const id of ids) {
      const y = known(tops, id) + shift;
      ys.set(id, y);
      const bottom = bottomOf(id, y);
      lowest = lowest === undefined ? bottom : Math.max(lowest, bottom);
    }
    once.forEach((card, index) => {
      const y = nth(cardTops, index) + shift;
      onceTops.set(card, y);
      const bottom = y + card.scale * card.height;
      lowest = lowest === undefined ? bottom : Math.max(lowest, bottom);
    });
  }
  const final = padded.map(
    (item): Item => ({ ...item, x: known(xs, item.key.item), y: known(ys, item.key.item) }),
  );
  const result = laidOut(context, final, measure);
  // The kept ancestor cards move with their frames.
  const ownPlaced = own.map((card): LaidAncestorCard => {
    const item = final.find((each) => each.key.item === card.group);
    if (item === undefined) return card;
    const place = { x: item.x, y: item.y, scale: item.scale };
    return { ...card, place, exposure: { ...card.exposure, place } };
  });
  // A root drawn once one under another: its first group's card spans every group hanging on it
  // and every item of their stacks, which stand in their column, to as far below the lowest of them
  // as it reaches past its own frame; from as far above the highest of them as it reaches above its
  // own, unless the card of another root drawn once behind one of those groups lies higher, when it
  // starts at its own top, so that it hides no line of that card.
  const frameOf = new Map(final.map((item) => [item.key.item, item] as const));
  const spanning = (card: LaidAncestorCard): readonly string[] | undefined => {
    const root = card.ref.key?.member;
    if (root === undefined) return undefined;
    const groups = groupsOfRoot.get(root);
    const head = headOf.get(root);
    if (groups === undefined || head === undefined || head.key.item !== card.group)
      return undefined;
    return groups.length < 2 ? undefined : groups;
  };
  const naturalTop = (card: LaidAncestorCard) => card.place.y + card.place.scale * card.y;
  const spanningCards = ownPlaced.flatMap((card, index) => {
    const groups = spanning(card);
    return groups === undefined ? [] : [{ card, index, groups: new Set(groups) }];
  });
  const highest = (card: LaidAncestorCard, index: number, groups: readonly string[]) =>
    !spanningCards.some(
      (other) =>
        other.index !== index &&
        groups.some((group) => other.groups.has(group)) &&
        (naturalTop(other.card) < naturalTop(card) ||
          (naturalTop(other.card) === naturalTop(card) && other.index < index)),
    );
  const spanned = ownPlaced.map((card, index): LaidAncestorCard => {
    const groups = spanning(card);
    if (groups === undefined) return card;
    // Its groups in the item order, as a once card lists them.
    const ordered = [...groups].sort(
      (left, right) => (indexOf.get(left) ?? Infinity) - (indexOf.get(right) ?? Infinity),
    );
    const spannedIds = new Set(
      groups.flatMap((id) => stacks.find((stack) => stack.includes(id)) ?? [id]),
    );
    const frames = [...spannedIds].flatMap((id) => {
      const item = frameOf.get(id);
      return item === undefined ? [] : [item];
    });
    const own = known(frameOf, card.group);
    const { scale } = card.place;
    const cardTop = card.place.y + scale * card.y;
    const cardBottom = cardTop + scale * card.height;
    const above = Math.max(0, own.y - cardTop);
    const below = Math.max(0, cardBottom - (own.y + own.scale * own.height));
    const top = highest(card, index, groups)
      ? Math.min(cardTop, ...frames.map((item) => item.y - above))
      : cardTop;
    const bottom = Math.max(
      cardBottom,
      ...frames.map((item) => item.y + item.scale * item.height + below),
    );
    const y = (top - card.place.y) / scale;
    const height = (bottom - top) / scale;
    const shadow = card.bottoms.length === 0 ? 0 : nth(card.bottoms, 0) - (card.y + card.height);
    return {
      ...card,
      groups: ordered,
      elements: card.elements.map((element, index) =>
        index === 0 && element.type === "ancestor_card" ? { ...element, y, height } : element,
      ),
      y,
      height,
      bottoms: [y + height + shadow],
    };
  });
  // The once cards row by row, each row's line by line from the top and on each line from the left.
  const written = laidRows.flatMap(({ once, lines }) => {
    const cardOf = new Map(
      once.map((card) => [nth(card.anchors, 0).anchored.anchor.root, card] as const),
    );
    return lines.flatMap((onLine) =>
      onLine
        .map((root) => ({ root, card: known(cardOf, root) }))
        .sort((left, right) => left.card.left - right.card.left),
    );
  });
  const rowOfRoot = new Map(rows.flatMap((row) => row.roots.map((root) => [root, row] as const)));
  return {
    ...result,
    ancestors: [
      ...written.flatMap(({ root, card }) =>
        yM.has(nth(card.anchors, 0).anchored)
          ? laidOnce(context, card, known(onceTops, card), groupsOn(known(rowOfRoot, root), root))
          : [],
      ),
      ...spanned,
    ],
    // The shared roots drawn in runs, then those of another unit than the common one drawn once one
    // under another, in the rows' order.
    roots: [
      ...written.map(({ root }) => root),
      ...rows.flatMap((row) => row.roots).filter((root) => elseRoots.has(root)),
    ],
  };
}

/**
 * The run of the anchor of the ancestor card `at` with its frame at `xG` (section 8.8, The axis of
 * a once card): `XM(t) = xG + sG × (x0 + (L × u − D))`, `u` the proportion of `t − a` of `λ`, `x0`
 * the start `s0` of the block's member drawings and `D` the shrinks of the frame's gaps with `q ≤
 * u`; where `R`'s ancestor line in `M`'s card puts `t`, continued to either side of `M`'s span.
 */
function runOf(at: Behind, s0: number, xG: number): (t: Real) => number {
  const { item } = at;
  const frameGaps = item.elisions?.gaps ?? [];
  return (t: Real): number => {
    const u = proportion(add(t, negate(at.below)), at.lambda);
    let D = 0;
    for (const gap of frameGaps) if (gap.ub <= u) D = D + gap.shrink;
    return xG + item.scale * (s0 + (item.length * u - D));
  };
}

/**
 * How far the displayed kept ancestor cards `cards` reach beyond the frames
 * of `laid`, by item index, after the item's scale, shadows not counted: `left` past its left
 * edge, `right` past its right edge, 0 where none does.
 */
function overhangsOf(laid: LaidOut, cards: readonly LaidAncestorCard[]): Overhang[] {
  return laid.laid.map(({ item, boxes }) => {
    const width = boxes[0]?.width ?? 0;
    let left = 0;
    let right = 0;
    for (const card of cards) {
      if (card.group !== item.key.item) continue;
      left = Math.max(left, -item.scale * card.x);
      right = Math.max(right, item.scale * (card.x + card.width - width));
    }
    return { left, right };
  });
}

/** Every group hanging on `root`, in the row's order. */
function groupsOn(row: Row, root: string): string[] {
  return [...new Set(row.anchors.filter((anchor) => anchor.root === root).map((a) => a.group))];
}

/**
 * The ordinate `yM`, in its group's item coordinates, of the root's ancestor line in the anchor's
 * card, or of the anchor's own line where that ancestor line is not displayed; undefined where
 * neither is drawn.
 */
function anchorLine(drawings: readonly ItemDrawing[], { at }: Anchored): number | undefined {
  const drawn = drawings[at.frameAt]?.drawn[at.cardAt];
  if (drawn === undefined) return undefined;
  return (
    lineAt(drawn.elements, "ancestor", idAddress(at.ancestor.root.timeline.id)) ??
    lineAt(drawn.elements, "timeline", idAddress(at.ancestor.member.timeline.id))
  );
}

/** `aR`, how far a once card reaches above its root's line: `s1 × yR`. */
const extentAbove = (card: OnceCard): number => (card.yR === null ? 0 : card.scale * card.yR);

/** `bR`, how far a once card reaches below its root's line: `s1 × (Hm − yR)`. */
const extentBelow = (card: OnceCard): number =>
  card.yR === null ? 0 : card.scale * (card.height - card.yR);

/** Where a shared root is cut beyond its outer stretches: from `s` to `e` on its own axis. */
interface OuterGap {
  readonly s: Real;
  readonly e: Real;
}

/**
 * The once card of a shared root along the row, the anchors `anchors` of the
 * columns hanging on it from the left, the items' left edges `xs` by ID and
 * their laid boxes `frames` (section 8.8, Drawn once, The axis of a once
 * card): `R`'s line in runs, one for each column, at its anchor's frame's
 * scale (`runOf`); between two columns next to each other a gap from the
 * largest whole unit `s` no less than the first's stretch's end with `XA(s) ≤
 * c − 16` to the smallest `e` no more than the second's stretch's start with
 * `XB(e) ≥ c + 16`, `c` the middle of the room right of the first column, or
 * a seam at `max(b, min(a, s))` where `s` is not below `e`; the gaps carried
 * from each column's anchor's frame in its run; left of the first column's
 * stretch and right of the last's `R` running on outwards (`XO`), cut by a
 * start gap or an end gap 32 wide where more than 32 of it lies beyond the
 * whole unit within 8 of `xl` or `xr`, so that it ends at most 40 beyond
 * them. It draws no card elision and derives none, whatever its mode. `R` is
 * laid out alone behind the group of the first column's anchor, at that
 * card's `LA`, on that axis.
 */
function onceCard(
  anchors: readonly ColumnAnchor[],
  xs: ReadonlyMap<string, number>,
  frames: readonly { readonly x: number; readonly width: number; readonly height: number }[],
  horizontal: Horizontal,
  measure: TextMeasure,
): OnceCard {
  const head = nth(anchors, 0).anchored;
  const last = nth(anchors, anchors.length - 1).anchored;
  const { first } = head;
  const scope = first.scope;
  const R = scope.rootEntry.manifest;
  const numberType = R.number_type;
  const s0 = horizontal.s0;
  const s1 = head.at.item.scale;
  // `XM(t)` of each column's anchor's run: where `R`'s ancestor line in `M`'s card puts `t`, continued.
  const runs = anchors.map(({ anchored: { at } }) => runOf(at, s0, known(xs, at.key.item)));
  // The room right of each column: the mean of its largest right edge and the next column's least left.
  const between = anchors.slice(1).map((after, index) => {
    const before = nth(anchors, index);
    const XA = nth(runs, index);
    const XB = nth(runs, index + 1);
    const c = (before.right + before.next) / 2;
    const b = before.end;
    const a = after.start;
    const s = largestWhole(b, numberType, (t) => XA(t) <= c - HALF_GAP) ?? b;
    const e = smallestWhole(a, numberType, (t) => XB(t) >= c + HALF_GAP) ?? a;
    if (compareReal(s, e) < 0) return { start: s, end: e, XA, XB };
    const lower = compareReal(a, s) < 0 ? a : s;
    const m = compareReal(b, lower) > 0 ? b : lower;
    return { start: m, end: m, XA, XB };
  });

  const protectedStart = nth(anchors, 0).start;
  const protectedEnd = nth(anchors, anchors.length - 1).end;
  const sN = last.at.item.scale;
  // The room the first and the last group's frames leave left and right of their member drawings
  // (section 8.8, step 2), the widths of the card's seams at the ends of its stretches.
  const roomOf = ({ at }: Anchored) =>
    frameRoom(nth(frames, at.frameAt), s0, at.item.length - at.item.DG);
  const OL = s1 * roomOf(head).left;
  const OR = sN * roomOf(last).right;
  const XM1 = nth(runs, 0);
  const XN = nth(runs, runs.length - 1);
  // `XO(t)`: left of the first stretch `R` runs on outwards from the first frame's left edge `xl`,
  // right of the last from the last frame's right edge `xr`, at their scales; a position at the
  // first stretch's start or the last one's end lies on the seam's outer side there.
  const XO = (t: Real): number => (compareReal(t, protectedStart) <= 0 ? XM1(t) - OL : XN(t) + OR);
  const xl = XO(protectedStart);
  const xr = XO(protectedEnd);
  const start = zeroOf(scope);
  const end = add(start, scope.lambda);
  // The start gap and the end gap: where more than the standard gap of `R` lies beyond the whole
  // unit within 8 of the outer frame's edge, it is cut there, the gap 32 wide.
  let startGap: OuterGap | undefined;
  if (compareReal(start, protectedStart) < 0) {
    const e =
      smallestWhole(protectedStart, numberType, (t) => XO(t) >= xl - OUTER_REACH) ?? protectedStart;
    if (compareReal(start, e) < 0 && XO(e) - XO(start) > STANDARD_GAP) startGap = { s: start, e };
  }
  let endGap: OuterGap | undefined;
  if (compareReal(protectedEnd, end) < 0) {
    const s =
      largestWhole(protectedEnd, numberType, (t) => XO(t) <= xr + OUTER_REACH) ?? protectedEnd;
    if (compareReal(s, end) < 0 && XO(end) - XO(s) > STANDARD_GAP) endGap = { s, e: end };
  }
  // A position inside an outer gap lies on the gap's drawn width in proportion.
  const within = ({ s, e }: OuterGap, t: Real) =>
    (scope.u(t) - scope.u(s)) / (scope.u(e) - scope.u(s));
  const X = (t: Real, after: boolean): number => {
    if (startGap !== undefined && compareReal(t, startGap.e) < 0) {
      const right = XO(startGap.e);
      return right - STANDARD_GAP + STANDARD_GAP * within(startGap, t);
    }
    if (endGap !== undefined && compareReal(t, endGap.s) > 0) {
      return XO(endGap.s) + STANDARD_GAP * within(endGap, t);
    }
    let index = 0;
    while (index < between.length) {
      const { start: from, end: to } = nth(between, index);
      const seam = compareReal(from, to) === 0;
      const compared = compareReal(t, from);
      if (compared < 0 || (compared === 0 && !(seam && after))) break;
      index++;
    }
    const value = nth(runs, index)(t);
    const toStart = compareReal(t, protectedStart);
    if (index === 0 && (toStart < 0 || (toStart === 0 && !after))) return value - OL;
    const toEnd = compareReal(t, protectedEnd);
    if (index === runs.length - 1 && (toEnd > 0 || (toEnd === 0 && after))) return value + OR;
    return value;
  };
  const X0 = X(start, false);
  const local = (t: Real, after: boolean) => (X(t, after) - X0) / s1;
  const outer = (gap: OuterGap, left: number): PlacedGap => ({
    source: arrangementSource(
      scope,
      head.at.style,
      gap.s,
      gap.e,
      (scope.u(gap.s) + scope.u(gap.e)) / 2,
    ),
    a: gap.s,
    b: gap.e,
    n: (XO(gap.e) - XO(gap.s)) / s1,
    g: STANDARD_GAP / s1,
    left: (left - X0) / s1,
    right: (left + STANDARD_GAP - X0) / s1,
    entry: scope.rootEntry,
  });
  const gaps: PlacedGap[] =
    startGap === undefined ? [] : [outer(startGap, XO(startGap.e) - STANDARD_GAP)];
  const seams: PlacedSeam[] = [];
  anchors.forEach(({ anchored: { at } }, index) => {
    const scale = at.item.scale;
    const frameGaps = at.item.elisions;
    for (const carried of carriedGaps(frameGaps, at.ts, at.lambda, numberType)) {
      gaps.push({
        source: carried.gap.source,
        a: carried.a,
        b: carried.b,
        n: (carried.gap.n * scale) / s1,
        g: (carried.gap.g * scale) / s1,
        left: local(carried.a, false),
        right: local(carried.b, false),
        entry: undefined,
      });
    }
    const room = between[index];
    if (room === undefined) return;
    const { start: from, end: to, XA, XB } = room;
    if (compareReal(from, to) === 0) {
      seams.push({ at: from, inclusive: false, startsRight: true });
      return;
    }
    gaps.push({
      source: arrangementSource(scope, head.at.style, from, to, (scope.u(from) + scope.u(to)) / 2),
      a: from,
      b: to,
      n: (XA(to) - XA(from)) / s1,
      g: (XB(to) - XA(from)) / s1,
      left: local(from, false),
      right: local(to, true),
      entry: scope.rootEntry,
    });
  });
  if (endGap !== undefined) gaps.push(outer(endGap, XO(endGap.s)));
  seams.push(
    { at: protectedStart, inclusive: true, startsRight: false },
    { at: protectedEnd, inclusive: false, startsRight: false },
  );
  const axis = placedAxis(scope, gaps, seams, local);
  const layout = layoutScope(withAxis(scope, axis), head.at.key, undefined);
  const columns = columnsOf([aloneItem(head, layout)]);
  const own = layout.drawAt(columns.s0, columns.n, 0, layout.height);
  const right =
    contentRight(
      horizontalOf(
        columns,
        [aloneItem(head, layout)],
        [{ elements: own.elements, L: head.at.LA }],
        measure,
      ),
      head.at.LA,
    ) + K;
  const yR = lineAt(own.elements, "timeline", idAddress(R.id)) ?? null;
  return {
    anchors,
    layout,
    axis,
    display: derivedDisplay(head.at.style),
    s0: columns.s0,
    n: columns.n,
    right,
    yR,
    height: layout.height,
    scale: s1,
    left: X0 - s1 * columns.s0,
    drawn: head.at.displayed && yR !== null,
  };
}

/** The zero of the root of `scope` on its own axis. */
function zeroOf(scope: MemberLayout["scope"]): Real {
  return scope.rootEntry.start;
}

/** `R` laid out alone as an item of one card, for the columns and the right edge of its card. */
function aloneItem({ at }: { readonly at: Behind }, layout: MemberLayout): Item {
  return {
    key: at.key,
    frame: null,
    stated: {},
    x: 0,
    y: 0,
    length: at.LA,
    scale: 1,
    spacing: CARD_SPACING,
    margin: 0,
    height: layout.height,
    cards: [
      {
        member: at.ancestor.root,
        ref: at.ref,
        address: cardAddress(at.ancestor.root.timeline.id),
        style: at.style,
        stated: {},
        spacing: CARD_SPACING,
        margin: 0,
        top: 0,
        height: layout.height,
        layout,
        mode: null,
      },
    ],
    content: layout.height,
    elisions: undefined,
    DG: 0,
  };
}

/**
 * The once card `card` drawn with its top at `top` (section 8.8, Drawing a
 * once card): its rectangle and its root's member drawing in its own
 * coordinates, placed at `X(start) − s1 × s0'` and `top` with its first
 * group's scale, its lines' axes, and its elisions; nothing where it is not
 * drawn, though it keeps its place.
 */
function laidOnce(
  context: Context,
  card: OnceCard,
  top: number,
  groups: readonly string[],
): LaidAncestorCard[] {
  if (!card.drawn) return [];
  const head = nth(card.anchors, 0).anchored;
  const { at } = head;
  const { ancestor, ref, style, key } = at;
  const root = ancestor.root;
  const address = cardAddress(root.timeline.id);
  const { layout, axis } = card;
  const own = layout.drawAt(card.s0, card.n, 0, layout.height);
  const rectangle: DrawnElement = {
    type: "ancestor_card",
    address,
    style,
    x: 0,
    y: 0,
    width: card.right,
    height: layout.height,
    shadowOffset: SHADOW_OFFSET,
  };
  const shadow = style.shadow === "none" ? 0 : SHADOW_OFFSET;
  const marked = { group: at.key.item, member: ancestor.member.timeline.id };
  const axes = axesOf(context.manifest, root, key, own, card.s0, at.LA, axis).map(
    (each): DrawnAxis => ({ ...each, ancestor: marked }),
  );
  const place = { x: card.left, y: top, scale: card.scale };
  return [
    {
      ref,
      group: marked.group,
      member: marked.member,
      groups,
      place,
      elements: [rectangle, ...own.elements],
      axes,
      x: 0,
      y: 0,
      width: card.right,
      height: layout.height,
      contentCount: layout.contentCount,
      rights: [card.right + shadow],
      bottoms: [layout.height + shadow],
      exposure: {
        kind: "ancestor_card",
        key,
        address,
        mode: style["elision-mode"],
        drawn: "once",
        proportion: 1,
        automatic: false,
        chain: ancestor.member.ancestors.map((each) => each.timeline.id),
        depths: [],
        display: card.display,
        gaps: axis.gaps.map((gap) => exposedGap(gap, card.s0 + gap.left, card.s0 + gap.right, [])),
        runs: axis.runs,
        x0: card.s0,
        place,
      },
    },
  ];
}

/**
 * The largest whole unit of an axis of `numberType` no less than `from` for
 * which `fits` holds, `fits` holding up to some point and failing beyond it;
 * undefined where it fails at the first.
 */
function largestWhole(
  from: Real,
  numberType: NumberType,
  fits: (value: Real) => boolean,
): Real | undefined {
  const at = (k: bigint) => wholeUnit(k, numberType);
  let low = rounded(from, true);
  if (!fits(at(low))) return undefined;
  let step = 1n;
  while (fits(at(low + step))) {
    low = low + step;
    step = step * 2n;
  }
  // `low` fits, `low + step` does not.
  let high = low + step;
  while (high - low > 1n) {
    const middle = (low + high) / 2n;
    if (fits(at(middle))) low = middle;
    else high = middle;
  }
  return at(low);
}

/**
 * The smallest whole unit no more than `from` for which `fits` holds, `fits`
 * holding down to some point and failing below it; undefined where it fails
 * at the first.
 */
function smallestWhole(
  from: Real,
  numberType: NumberType,
  fits: (value: Real) => boolean,
): Real | undefined {
  const at = (k: bigint) => wholeUnit(k, numberType);
  let high = rounded(from, false);
  if (!fits(at(high))) return undefined;
  let step = 1n;
  while (fits(at(high - step))) {
    high = high - step;
    step = step * 2n;
  }
  let low = high - step;
  while (high - low > 1n) {
    const middle = (low + high) / 2n;
    if (fits(at(middle))) high = middle;
    else low = middle;
  }
  return at(high);
}

/**
 * The one scale of a block arranged one under another (section 8.8, One scale), `cards` its
 * ancestor cards of the common unit: `along(t)`, the length in place coordinates of a stretch `t`,
 * `L × (t / Umax)`, `Umax` the longest stretch of one root that the members of the frames hanging
 * on it cover, overlapping spans counted once; the longest root where every such stretch is
 * without length; undefined where there is no card or every root is without length.
 */
function oneScale(
  cards: readonly Behind[],
  L: number,
): { readonly along: (t: Real) => number } | undefined {
  let longest: Real | undefined;
  const longer = (value: Real) => {
    if (
      compareReal(value, zero(value)) > 0 &&
      (longest === undefined || compareReal(value, longest) > 0)
    ) {
      longest = value;
    }
  };
  const byRoot = new Map<string, Behind[]>();
  for (const at of cards) {
    const id = at.ancestor.root.timeline.id;
    byRoot.set(id, [...(byRoot.get(id) ?? []), at]);
  }
  for (const own of byRoot.values()) {
    let covered: Real | undefined;
    for (const [a, b] of merged(own.map(protectedSpan))) {
      const length = add(b, negate(a));
      covered = covered === undefined ? length : add(covered, length);
    }
    if (covered !== undefined) longer(covered);
  }
  if (longest === undefined) for (const at of cards) longer(add(at.te, negate(at.ts)));
  const Umax = longest;
  if (Umax === undefined) return undefined;
  return { along: (t: Real) => L * proportion(t, Umax) };
}

/**
 * The length or reach of the longest member of the common unit of the frame `item` (section 8.8,
 * One scale); undefined where it has none, or none longer than 0.
 */
function longestCommon(item: Item, manifest: Context["manifest"]): Real | undefined {
  let longest: Real | undefined;
  for (const card of item.cards) {
    const M = card.member.timeline;
    if (M.unit !== COMMON_UNIT) continue;
    const lambda = lengthValue(M) ?? reachOf(M, manifest);
    if (compareReal(lambda, zero(lambda)) <= 0) continue;
    if (longest === undefined || compareReal(lambda, longest) > 0) longest = lambda;
  }
  return longest;
}

/** The zero of the number type of `value`'s axis, as a value of it. */
function zero(value: Real): Real {
  return add(value, negate(value));
}

/** `spans` sorted by their starts, those that overlap or touch merged into one. */
function merged(spans: readonly (readonly [Real, Real])[]): [Real, Real][] {
  const sorted = [...spans].sort(
    ([a1, b1], [a2, b2]) => compareReal(a1, a2) || compareReal(b1, b2),
  );
  const found: [Real, Real][] = [];
  for (const [a, b] of sorted) {
    const last = found[found.length - 1];
    if (last !== undefined && compareReal(a, last[1]) <= 0) {
      if (compareReal(b, last[1]) > 0) last[1] = b;
    } else {
      found.push([a, b]);
    }
  }
  return found;
}

/**
 * The first anchor of each item hanging on a root of `cards` (section 8.8, One scale): its anchor
 * on a shared root that comes first in core's order of the anchors of `rows` and has a card among
 * `cards`, else its first card among them; by item ID.
 */
function firstAnchors(cards: readonly Behind[], rows: readonly Row[]): Map<string, Behind> {
  const byKey = new Map(cards.map((at) => [placeKeyText(at.key), at] as const));
  const found = new Map<string, Behind>();
  for (const anchor of rows.flatMap((row) => row.anchors)) {
    const at = byKey.get(placeKeyText({ item: anchor.group, member: anchor.root }));
    if (at !== undefined && !found.has(anchor.group)) found.set(anchor.group, at);
  }
  for (const at of cards) if (!found.has(at.key.item)) found.set(at.key.item, at);
  return found;
}

/**
 * Where the root of `scope` is cut at the one scale (section 8.8, One scale), `spans` the stretches
 * on its axis of the members of the frames hanging on it and `along` the one scale: where `cut`
 * holds, each stretch the merged spans leave free, before the first, between two and after the
 * last, from the largest whole unit `s` within 8 after the span before it (the root's start
 * before the first) to the smallest whole unit `e` within 8 before the span after it (the root's
 * end after the last), where `along(e − s)` exceeds the standard gap, drawn the standard gap of 32
 * wide; `X(t)` the position of `t` from the root's start, `along(t − z)` less the shrinks of the
 * gaps before it, in proportion across the gap it lies in.
 */
function cutsAlong(
  scope: MemberLayout["scope"],
  spans: readonly (readonly [Real, Real])[],
  mode: DrawnMode,
  stored: readonly CardPiece[],
  scale: number,
  along: (t: Real) => number,
  automatic: boolean,
): Cuts {
  const numberType = scope.rootEntry.manifest.number_type;
  const start = scope.rootEntry.start;
  const end = add(start, scope.lambda);
  const width = (s: Real, e: Real) => along(add(e, negate(s)));
  const covered = merged(spans);
  const gaps: Cut[] = [];
  const first = covered[0];
  const last = covered[covered.length - 1];
  for (const piece of stored) {
    const n = width(piece.a, piece.b);
    gaps.push({ s: piece.a, e: piece.b, g: piece.width(n / scale) * scale, stored: piece });
  }
  gaps.sort((p, q) => compareReal(p.s, q.s));
  if (mode === "proportional" && first !== undefined && last !== undefined) {
    const free: (readonly [Real, Real, boolean, boolean])[] = [[start, first[0], true, false]];
    covered.slice(1).forEach(([a], index) => {
      free.push([nth(covered, index)[1], a, false, false]);
    });
    free.push([last[1], end, false, true]);
    for (const [p, q, atStart, atEnd] of free) {
      if (compareReal(p, q) >= 0) continue;
      const s = atStart ? p : (largestWhole(p, numberType, (t) => width(p, t) <= OUTER_REACH) ?? p);
      const e = atEnd ? q : (smallestWhole(q, numberType, (t) => width(t, q) <= OUTER_REACH) ?? q);
      if (compareReal(s, e) < 0 && width(s, e) > STANDARD_GAP) {
        gaps.push({ s, e, g: STANDARD_GAP, stored: undefined });
      }
    }
  }
  const X = (t: Real): number => {
    let shrink = 0;
    for (const { s, e, g } of gaps) {
      if (compareReal(t, e) >= 0) {
        shrink = shrink + (width(s, e) - g);
      } else {
        if (compareReal(t, s) > 0) {
          const within = proportion(add(t, negate(s)), add(e, negate(s)));
          return width(start, s) - shrink + g * within;
        }
        break;
      }
    }
    return width(start, t) - shrink;
  };
  return { gaps, mode, automatic, X, natural: width };
}
