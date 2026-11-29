/**
 * The flow control band: the flow control of a root's whole tree, each
 * element at its position on the root's axis (`docs/drawing.md` in
 * TimeToShare, sections 6.4 and 6.6): the breaks, section breaks and
 * barlines (its flow lines), the arcs of the jumps, the symbols, the volta
 * forks and the stacks of the elements' labels; the label tiers, the
 * flow row, the symbol row, the fork row and the jump rows. Only the
 * root of a member drawing draws one: a child's flow control is drawn in
 * its root's band, the elements kept in the child's band for the cascade.
 */

import type {
  ElementAddress,
  FlowControlElement,
  JumpDestination,
  TimelineManifest,
} from "@timetoalign/tilie-core";
import {
  assertNever,
  destinationPlace,
  FLOW_LINE_ROLES,
  type FlowLineRole,
  idAddress,
  isRead,
  partAddress,
} from "@timetoalign/tilie-core";
import {
  elementKey,
  flowSymbols,
  memberFlow,
  passesText,
  playedAt,
} from "@timetoalign/tilie-core/drawing";
import type { Real } from "@timetoalign/tilie-core/numbers";
import { compareReal, realOf } from "@timetoalign/tilie-core/numbers";
import type { ElementType } from "@timetoalign/timetoshare";
import type { LinePosition, PreparedBand, Side } from "./bands.ts";
import type { Style } from "./cascade.ts";
import {
  FLOW_LINE_LABEL_OFFSET,
  FORK_ANGLE,
  FORK_BRANCH,
  FORK_LARGEST_ANGLE,
  FORK_STEM,
  FORK_TEXT_OFFSET,
  JUMP_DEPTH,
  JUMP_PITCH,
  LABEL_GAP,
  SYMBOL_GAP,
} from "./constants.ts";
import type { ForkBranch, Point } from "./elements.ts";
import { type Extent, labelExtent, Rows, tieredFit } from "./fit.ts";
import { fadedStyle } from "./markers.ts";
import { centredLabel } from "./names.ts";
import { add, coordinateValue, exactDistance, midpoint, times, zero } from "./numbers.ts";
import {
  type Context,
  type Entry,
  type Holder,
  type Measured,
  maxSize,
  nth,
  rootPieces,
  type Scope,
  type Styled,
  shown,
} from "./traversal.ts";

/**
 * Where a destination of `jump` lands on the own axis of `timeline` of the
 * scope's manifest, which lists the jump (core's `destinationPlace`): `by`,
 * that distance from the jump's coordinate; `to`, the coordinate of the jump
 * target, the start of the region or the offset of the child timeline with
 * that ID, or 0 for the timeline itself; neither, the start of the jump's
 * section, found among the section breaks of its root's whole tree that the
 * reading in force reads (section 3.1). `undefined` for a `to` that names
 * none of these or names an unread jump target (an unread element is no
 * place): without a reading only a rejected jump may hold one, under a
 * reading any jump.
 */
function placeOf(
  scope: Context,
  timeline: TimelineManifest,
  jump: FlowControlElement,
  destination: JumpDestination,
): Real | undefined {
  const { manifest, reading } = scope;
  const context = manifest["@context"];
  const place = destinationPlace(manifest, timeline, jump, destination, reading, context);
  switch (place.kind) {
    case "nowhere":
      return undefined;
    case "jump_target":
      return isRead(place.element, reading, context) ? realOf(place.at) : undefined;
    case "by":
    case "region":
    case "timeline":
    case "child":
    case "section":
      return realOf(place.at);
    default:
      return assertNever(place);
  }
}

/** Whether a distance on the own axis of `timeline` is 0, in whatever number type it is written. */
function isZero(distance: NonNullable<JumpDestination["by"]>, timeline: TimelineManifest): boolean {
  const { number_type } = timeline;
  return compareReal(coordinateValue(distance, number_type), zero(number_type)) === 0;
}

/** A drawn part of a flow-control element: its key, address and cascaded style. */
type Part = Holder & Styled;

/**
 * One drawing of a flow-control element as the band draws it: the element,
 * the timeline stating it, where that timeline starts on the root's axis as
 * written, where the drawing lies on the root's axis as drawn, how a
 * position of the root's axis as written is drawn in the same drawing, the
 * holder of its drawings (its own key, or the band's for a jump target,
 * which is no element), and the band holding it for the cascade.
 */
interface Gathered {
  readonly element: FlowControlElement;
  readonly timeline: TimelineManifest;
  readonly start: Real;
  readonly at: Real;
  /**
   * Where a position of the root's axis as written is drawn beside this drawing: itself on a card
   * drawn as written; on an unfolded card its played position in this drawing's stretch piece,
   * undefined where that piece does not hold it (section 8.10).
   */
  readonly play: (value: Real) => Real | undefined;
  readonly holder: Part;
  /** The band holding it for the cascade: its timeline's flow control band, or the member's. */
  readonly band: Holder;
}

/**
 * A style faded where the reading in force does not read its element (core's `isRead` under the
 * manifest's `@context`; without a reading, where some actor believes it `false`).
 */
const believedStyle = (scope: Context, style: Style, element: FlowControlElement): Style =>
  isRead(element, scope.reading, scope.manifest["@context"]) ? style : fadedStyle(style);

/**
 * The flow-control elements the flow control band of `line` lays out
 * (section 6.4, Flow control): none but for the root of the member drawing,
 * whose band lays out those of every timeline of its tree in traversal
 * order, each timeline's in the order of its `flow_control`, each at its
 * timeline's start plus its coordinate; for a member that is a child
 * timeline, those of its root's tree lying on `[0, λ]` of its own axis
 * (core's `memberFlow`), an element of a timeline outside the member's tree
 * held by the member's own flow control band. None where the root's own flow
 * control band is not displayed, which hides everything it lays out, the
 * flow control of the whole tree in the card (section 2.4). Otherwise an
 * element is laid out only where its holders display it: its band (a
 * child's own flow control band included), and, for an element of the
 * member's tree, its timeline's line and every band holding that
 * (`Entry.drawn`). On an unfolded card (section 8.10) each element is drawn
 * at every played position of its position, piece by piece in the order of
 * the pieces, and within a piece in the order above.
 */
function gathered(scope: Scope, line: Entry): readonly Gathered[] {
  const { rootEntry, cascade } = scope;
  const own = rootEntry.bands.flow_control;
  if (line !== rootEntry || !rootEntry.drawn || !shown(own.style)) return [];
  const keyed = (
    type: ElementType | null,
    at: ElementAddress,
    timeline: TimelineManifest,
    holder: Holder,
  ): Part => {
    const key = elementKey(type, at, timeline, holder.key);
    return { key, address: at, style: cascade.resolve(key, holder.style) };
  };
  const of = (
    element: FlowControlElement,
    timeline: TimelineManifest,
    start: Real,
    band: Holder,
  ): Gathered => {
    const at = add(start, coordinateValue(element.coordinate, timeline.number_type));
    const role = element.role;
    const type: ElementType | null = role === "jump_target" ? null : role;
    const holder =
      type === null
        ? { key: band.key, address: idAddress(element.id), style: band.style }
        : keyed(type, idAddress(element.id), timeline, band);
    return { element, timeline, start, at, play: (value) => value, holder, band };
  };
  const shownEntry = (entry: Entry) => entry.drawn && shown(entry.bands.flow_control.style);
  // Each timeline of the tree once, at its start as written: an unfolded card visits it once in
  // every piece it reaches into, and a switched card's root holds nothing of its own.
  const entries = new Map<TimelineManifest, Entry>();
  for (const entry of scope.entries) {
    if (!entries.has(entry.manifest)) entries.set(entry.manifest, entry);
  }
  const written =
    scope.member.ancestors.length === 0
      ? [...entries.values()]
          .filter(shownEntry)
          .flatMap((entry) =>
            entry.manifest.flow_control.map((element) =>
              of(element, entry.manifest, entry.written.start, entry.bands.flow_control),
            ),
          )
      : memberFlow(scope.manifest, scope.member).flatMap(({ element, timeline, start }) => {
          const entry = entries.get(timeline);
          if (entry !== undefined) {
            return shownEntry(entry)
              ? [of(element, timeline, start, entry.bands.flow_control)]
              : [];
          }
          return [of(element, timeline, start, own)];
        });
  // What the windows of a virtual card show, each in its piece (section 8.10, Windows).
  const windowed = scope.index.windows.filter(shownEntry).flatMap((entry) =>
    entry.manifest.flow_control.flatMap((element) => {
      const item = of(element, entry.manifest, entry.written.start, entry.bands.flow_control);
      const play = (value: Real) => scope.play(entry, value);
      const at = play(item.at);
      return at === undefined ? [] : [{ ...item, at, play }];
    }),
  );
  const { unfolding } = scope;
  if (unfolding === null) return [...written, ...windowed];
  return rootPieces(scope).flatMap(({ piece }) => {
    if (piece === null) return [];
    const play = (value: Real) => playedAt(unfolding, piece, value);
    return written.flatMap((item) => {
      const at = play(item.at);
      return at === undefined ? [] : [{ ...item, at, play }];
    });
  });
}

/**
 * The labels of an element's stack it draws (section 6.4, Flow labels):
 * those its cascaded `label-display` lists, of its name, its ID and its own
 * label, in that order, those whose text is null left out, each displayed.
 */
function stackOf(scope: Scope, item: Gathered): readonly { label: Part; text: Measured }[] {
  const words = item.holder.style["label-display"].split(" ");
  const { element, timeline, holder } = item;
  const texts = { name: element.name, id: element.id, label: element.label };
  return (["name", "id", "label"] as const).flatMap((word) => {
    const text = texts[word];
    if (!words.includes(word) || text === null || text === undefined) return [];
    const at = partAddress(idAddress(element.id), word);
    const key = elementKey("label", at, timeline, holder.key);
    const style = believedStyle(scope, scope.cascade.resolve(key, holder.style), element);
    if (!shown(style)) return [];
    const label = { key, address: at, style };
    return [{ label, text: scope.measured(label, text) }];
  });
}

/** A part of an element held by it: its symbol, its fork or its label, faded where it is rejected. */
function partOf(
  scope: Scope,
  item: Gathered,
  type: "symbol" | "fork" | "label",
  word: "symbol" | "fork" | "label",
): Part {
  const at = partAddress(idAddress(item.element.id), word);
  const key = elementKey(type, at, item.timeline, item.holder.key);
  const style = believedStyle(scope, scope.cascade.resolve(key, item.holder.style), item.element);
  return { key, address: at, style };
}

/** The sum of `values`, left to right, 0 for none. */
const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

/**
 * What the flow control band of a line draws that no length, spacing, margin
 * or elided axis changes (`flowSource`): its flow lines, the stacks of
 * labels it fits with their widths, its symbols, its forks and its arcs in
 * the order their first fit takes them, each with its parts' styles and
 * measured texts; the largest font sizes it lays out by; and the number of
 * elements drawing anything.
 */
export interface FlowSource {
  readonly lines: readonly FlowLine[];
  readonly stacked: readonly FlowStack[];
  readonly symbols: readonly FlowSymbol[];
  readonly forks: readonly FlowFork[];
  readonly sorted: readonly SortedArc[];
  /** The largest font size of its drawn arc and stack labels. */
  readonly size: number;
  readonly symbolSize: number;
  readonly forkSize: number;
  /** The most branches a fork has. */
  readonly N: number;
  readonly elements: number;
}

/** A displayed flow line: its element's drawing, its role, address and style. */
interface FlowLine {
  readonly item: Gathered;
  readonly role: FlowLineRole;
  readonly address: ElementAddress;
  readonly style: Style;
}

/** The stack of a displayed flow line or a jump: its labels measured and the widest one's width. */
interface FlowStack {
  readonly item: Gathered;
  readonly stack: readonly { label: Part; text: Measured }[];
  readonly width: number;
}

/** A symbol: its element's drawing, its part and its glyphs measured. */
interface FlowSymbol {
  readonly item: Gathered;
  readonly part: Part;
  readonly text: Measured;
}

/** A fork: its jump's drawing, its part and the text of each branch, measured. */
interface FlowFork {
  readonly item: Gathered;
  readonly part: Part;
  readonly branches: readonly { readonly text: Measured | null }[];
}

/** An arc of a displayed jump. */
interface Arc {
  readonly item: Gathered;
  readonly style: Style;
  readonly label: Part;
  readonly from: Real;
  readonly to: Real;
  readonly text: string | null;
}

/** An arc in the order of the jump rows' first fit, with its midpoint and its label measured. */
interface SortedArc {
  readonly arc: Arc;
  readonly middle: Real;
  readonly text: Measured | undefined;
}

/** The flow control band of a line whose band lays out nothing (`flowControlBand`). */
const IDLE_FLOW: PreparedBand = {
  facet: "flow_control",
  elements: 0,
  width: 0,
  extents: [],
  centred: [],
  draw: () => ({
    flowLines: [],
    jumps: [],
    forks: [],
    symbols: [],
    jumpLabels: [],
    jumpLeaders: [],
    stackLeaders: [],
    flowLineLabels: [],
  }),
};

/** What the flow control band of the line `line` draws (`FlowSource`), as `flowControlBand` lays it out. */
export function flowSource(scope: Scope, line: Entry): FlowSource {
  const { measured } = scope;
  const items = gathered(scope, line);

  // The flow lines.
  const lines = items.flatMap((item): FlowLine[] => {
    const role = FLOW_LINE_ROLES.find(
      (drawn): drawn is FlowLineRole => drawn === item.element.role,
    );
    if (role === undefined) return [];
    const style = believedStyle(scope, item.holder.style, item.element);
    return shown(style) ? [{ item, role, address: item.holder.address, style }] : [];
  });
  const drawnLines = new Set(lines.map(({ item }) => item));

  // The stacks of the displayed flow lines and of every jump.
  const stacked = items.flatMap((item): FlowStack[] => {
    if (item.element.role !== "jump" && !drawnLines.has(item)) return [];
    const stack = stackOf(scope, item);
    if (stack.length === 0) return [];
    return [{ item, stack, width: Math.max(...stack.map(({ text }) => text.width)) }];
  });

  // The symbols.
  const symbols = items.flatMap((item): FlowSymbol[] => {
    const glyphs = flowSymbols(item.element);
    if (glyphs.length === 0) return [];
    const part = partOf(scope, item, "symbol", "symbol");
    return shown(part.style) ? [{ item, part, text: measured(part, glyphs.join("")) }] : [];
  });

  // The forks, one per jump with a branch.
  const jumps = items.filter((item) => item.element.role === "jump");
  const forks = jumps.flatMap((item): FlowFork[] => {
    const placed = (item.element.targets ?? [])
      .flatMap((destination) => {
        if (destination.manifestation !== "volta") return [];
        const place = placeOf(scope, item.timeline, item.element, destination);
        return place === undefined ? [] : [{ place: add(item.start, place), destination }];
      })
      // Stable: branches of one place keep the canonical order of `targets`.
      .sort((left, right) => compareReal(left.place, right.place));
    if (placed.length === 0) return [];
    const part = partOf(scope, item, "fork", "fork");
    if (!shown(part.style)) return [];
    const branches = placed.map(({ destination: { passes } }) => ({
      text: passes === undefined ? null : measured(part, passesText(passes)),
    }));
    return [{ item, part, branches }];
  });

  // The arcs of the displayed jumps; in a member's card only those arriving on its stretch.
  const member = scope.member.ancestors.length > 0;
  const arcs = jumps.flatMap((item): Arc[] => {
    const style = believedStyle(scope, item.holder.style, item.element);
    if (!shown(style)) return [];
    const labelled = item.holder.style["label-display"].split(" ").includes("label");
    const label = partOf(scope, item, "label", "label");
    return (item.element.targets ?? []).flatMap((destination) => {
      // `by` 0 is going on, written where the source prints it: no jump, no arc.
      if (destination.by !== undefined && isZero(destination.by, item.timeline)) return [];
      // A volta destination is a branch of its jump's fork, which shows it.
      if (destination.manifestation === "volta") return [];
      const place = placeOf(scope, item.timeline, item.element, destination);
      if (place === undefined) return [];
      // On an unfolded card an arc is drawn only where its piece holds its to (section 8.10).
      const to = item.play(add(item.start, place));
      if (to === undefined || (member && !onStretch(scope, to))) return [];
      const text = labelled && shown(label.style) ? (destination.label ?? null) : null;
      return [{ item, style, label, from: item.at, to, text }];
    });
  });
  // By span, stably, as the jump rows' first fit takes them.
  const sorted = arcs
    .map((arc, index) => ({ arc, index, span: exactDistance(arc.to, arc.from) }))
    .sort((left, right) => left.span.compare(right.span) || left.index - right.index)
    .map(({ arc }): SortedArc => {
      const middle = midpoint(arc.from, arc.to);
      const text = arc.text === null ? undefined : measured(arc.label, arc.text);
      return { arc, middle, text };
    });

  // The elements drawing anything, each counted once (section 6.4, What a band holds).
  const drawing = new Set<Gathered>([
    ...lines.map(({ item }) => item),
    ...stacked.map(({ item }) => item),
    ...symbols.map(({ item }) => item),
    ...forks.map(({ item }) => item),
    ...arcs.map(({ item }) => item),
  ]);
  return {
    lines,
    stacked,
    symbols,
    forks,
    sorted,
    size: maxSize([
      ...sorted.flatMap(({ arc, text }) => (text === undefined ? [] : [arc.label])),
      ...stacked.flatMap(({ stack }) => stack.map(({ label }) => label)),
    ]),
    symbolSize: maxSize(symbols.map(({ part }) => part)),
    forkSize: maxSize(forks.map(({ part }) => part)),
    N: Math.max(0, ...forks.map(({ branches }) => branches.length)),
    elements: drawing.size,
  };
}

/**
 * The flow control band of the timeline drawn with the line `line` (section
 * 6.4, Gathering, Flow control, Flow labels, Symbols, Forks and Arcs):
 * present only for the root of the member drawing, whose band draws the
 * band's elements (`gathered`), in their order:
 *
 * - the **flow lines**, each displayed break, section break and barline;
 * - the **stacks** (`stackOf`) of the displayed flow lines and of every
 *   jump, placed by one first fit into the flow label tiers, each stack one
 *   item as many lines high as it has labels, with the extent `[L × u + 3 −
 *   1, L × u + 3 + w + 1]`, `w` its widest label; a tier is as many lines
 *   high as its highest stack, `T` the lines of all tiers;
 * - the **symbols** (core's `flowSymbols`), one text centred on its
 *   element's position on the symbol row, its text line starting 2 beyond
 *   the flow row, `Hs = 2 + h(zs) + 2` wide, so that no glyph meets a line;
 * - the **forks** (`forkOf`): one per jump with a branch, a destination
 *   whose `manifestation` is `volta` and whose place resolves, the branches
 *   by their places; each at its jump's `x` on the fork row, of one size on
 *   the canvas, never placed by first fit, `Hf = (h(zf) / 2 + 18 × sM) +
 *   h(zf) / 2` wide, `sM` the `sk` of `min(N − 1, 2)`, `N` the most
 *   branches a fork has;
 * - the **arcs** of each displayed jump, one per destination not `by` 0 and
 *   not `volta` whose place resolves (`placeOf`), in a member's card only where its to
 *   lies on the member's stretch, on an unfolded card only in a piece holding both its from
 *   and its to (section 8.10); sorted stably by span and placed by first
 *   fit, never widened by their labels, into the `K` jump rows; then each
 *   row's labels, in the order of its arcs, by one first fit of the row
 *   into its `Tk` label tiers (`Tk = 1` without a label), the row's pitch
 *   `pjk = 6 + S + Tk × h(9)`.
 *
 * Outwards from the band's start `c`: the flow label tiers, `T × h(9)`; the
 * flow row `f0 = c + T × h(9)`; the symbol row; the fork row; from `f1 =
 * f0 + Hs + Hf` the jump rows, row `k`'s apex `f1 + (4 + S) + (pj1 + … +
 * pj(k − 1))`. The band is `T × h(9) + Hs + Hf + (4 + S) + (pj1 + … +
 * pj(K − 1)) + 2 + TK × h(9)` wide for `K ≥ 1` jump rows and `T × h(9) + Hs
 * + Hf` for none, summed left to right, the pitches summed first; 9 is
 * the largest font size of its drawn arc and stack labels. A label in tier
 * `j ≥ 2` of a jump row, and the stack of a jump whose first line is not
 * line 1, is joined by a leader (section 6.6, Leaders). An element marking
 * a position in a gap is not drawn (section 6.6, Elisions): a flow line
 * with its stack, a jump's stack, a symbol, a fork whose jump's position
 * lies in one, and an arc whose from, to or the midpoint of the two does,
 * each with its label and its leader. A rejected element (some actor
 * believes it `false`) is drawn faded with everything it draws. `source` is
 * what the band draws (`flowSource`), found once where the line's
 * preparation is kept.
 */
export function flowControlBand(
  scope: Scope,
  line: Entry,
  source: FlowSource = flowSource(scope, line),
): PreparedBand {
  const { relativeX, S, h, a, d } = scope;
  const { lines, stacked, symbols, forks, sorted, size, symbolSize, forkSize, N } = source;
  // A band laying out nothing is 0 wide at every length: the band of every line but the root's.
  if (
    lines.length === 0 &&
    stacked.length === 0 &&
    symbols.length === 0 &&
    forks.length === 0 &&
    sorted.length === 0
  ) {
    return IDLE_FLOW;
  }

  // The stacks of the displayed flow lines and of every jump, by first fit into the label tiers.
  const tiers = new Rows();
  const extentsOf = stacked.map(({ item, width }): Extent => {
    const left = relativeX(item.at) + FLOW_LINE_LABEL_OFFSET;
    return [left - 1, left + width + 1];
  });
  const tierOf = extentsOf.map((extent) => tiers.place(extent));
  const heights = tiers.rows.map(() => 0);
  stacked.forEach(({ stack }, index) => {
    const tier = nth(tierOf, index) - 1;
    heights[tier] = Math.max(nth(heights, tier), stack.length);
  });
  const linesBefore = heights.map((_, tier) => sum(heights.slice(0, tier)));
  const T = sum(heights);
  const stacks = stacked.map((stack, index) => ({
    ...stack,
    extent: nth(extentsOf, index),
    tier: nth(tierOf, index),
    first: nth(linesBefore, nth(tierOf, index) - 1) + 1,
  }));

  // By span, then by first fit into the jump rows; each row's labels by one first fit of the row.
  const fitted = tieredFit(
    sorted.map(({ arc, middle, text }) => {
      const [xFrom, xTo] = [relativeX(arc.from), relativeX(arc.to)];
      return {
        extent: [Math.min(xFrom, xTo), Math.max(xFrom, xTo)] as Extent,
        label: text === undefined ? undefined : labelExtent(relativeX(middle), text.width),
      };
    }),
  );
  const labelledArcs = sorted.map((item, index) => ({
    ...item,
    row: nth(fitted.row, index),
    tier: fitted.tier[index] ?? 0,
  }));
  const K = fitted.tiers.length;
  const Tk = fitted.tiers;

  const Hs = symbols.length === 0 ? 0 : SYMBOL_GAP + h(symbolSize) + SYMBOL_GAP;
  // The lowest tip's distance beyond the row's start, plus half a text height.
  const sM = forks.length === 0 ? 0 : nth(forkDirections(N), N - 1)[1];
  const Hf = forks.length === 0 ? 0 : h(forkSize) / 2 + FORK_BRANCH * sM + h(forkSize) / 2;
  const pj = Tk.map((tiersOfRow) => JUMP_PITCH + S + tiersOfRow * h(size));
  // The pitches before row k, summed first.
  const pitchesBefore = (row: number) => sum(pj.slice(0, row - 1));
  const depth = JUMP_DEPTH + S;
  const inner = T * h(size) + Hs + Hf;
  const width =
    K === 0 ? inner : inner + depth + pitchesBefore(K) + LABEL_GAP + nth(Tk, K - 1) * h(size);

  return {
    facet: "flow_control",
    elements: source.elements,
    width,
    extents: [
      ...lines.map(({ item }): Extent => [relativeX(item.at), relativeX(item.at)]),
      ...stacks.map(({ extent }) => extent),
      ...symbols.map(({ item, text }) => labelExtent(relativeX(item.at), text.width)),
      // A fork counts as a symbol of width 16 on its jump's position (section 6.7).
      ...forks.map(({ item }) => labelExtent(relativeX(item.at), 2 * FORK_STEM)),
      ...labelledArcs.map(({ arc }): Extent => {
        const [xFrom, xTo] = [relativeX(arc.from), relativeX(arc.to)];
        return [Math.min(xFrom, xTo), Math.max(xFrom, xTo)];
      }),
    ],
    centred: [
      ...labelledArcs.flatMap(({ arc, middle, text }) => {
        // An arc leaving or arriving at a position in a gap is not drawn, nor is its label (section 6.6).
        const x = scope.drawnX(middle);
        const elided = [arc.from, arc.to].some((value) => scope.drawnX(value) === undefined);
        return text === undefined || x === undefined || elided ? [] : [{ width: text.width, x }];
      }),
      ...symbols.flatMap(({ item, text }) => {
        const x = scope.drawnX(item.at);
        return x === undefined ? [] : [{ width: text.width, x }];
      }),
      ...forks.flatMap(({ item }) => {
        const x = scope.drawnX(item.at);
        return x === undefined ? [] : [{ width: 2 * FORK_STEM, x }];
      }),
    ],
    draw: (start, side, at) => {
      const elided = (...values: Real[]) => values.some((value) => at.gap(value) !== undefined);
      const f0 = start + T * h(size);
      const yf = at.yAt(side, f0);
      const f1 = f0 + Hs + Hf;
      // The distance of a fork's stem from the root's line.
      const e = f0 + Hs + h(forkSize) / 2;
      const apex = (row: number) => f1 + depth + pitchesBefore(row);
      const shownArcs = labelledArcs.filter(({ arc, middle }) => !elided(arc.from, arc.to, middle));
      const shownStacks = stacks.filter(({ item }) => !elided(item.at));
      // The ordinate of line n of the flow label tiers, counted inwards from the flow row from 1.
      const lineAt = (n: number) => f0 - (n - 1) * h(size);
      return {
        flowLines: lines
          .filter(({ item }) => !elided(item.at))
          .map(({ item, role, address, style }) => ({
            type: role,
            address,
            style,
            x: at.x(item.at),
            y1: yf,
            y2: at.flowLineEnd(side),
          })),
        jumps: shownArcs.map(({ arc, row }) => {
          const ya = at.yAt(side, apex(row));
          const w = arc.style["stroke-width"];
          const xf = at.x(arc.from);
          const xt = at.xAfter(arc.to);
          const q = (xt - xf) / 4;
          const yc = yf + times(4n, 3n, ya - yf);
          const cx = xt - q;
          // The head points along the curve's direction at its end, from C2 to P3.
          const length = Math.sqrt((xt - cx) * (xt - cx) + (yf - yc) * (yf - yc));
          const ux = (xt - cx) / length;
          const uy = (yf - yc) / length;
          const base: Point = [xt - 4 * w * ux, yf - 4 * w * uy];
          const [nx, ny] = [-uy, ux];
          return {
            type: "jump",
            address: arc.item.holder.address,
            style: arc.style,
            start: [xf, yf],
            c1: [xf + q, yc],
            c2: [cx, yc],
            tip: [xt, yf],
            base,
            corners: [
              [base[0] - 2 * w * nx, base[1] - 2 * w * ny],
              [base[0] + 2 * w * nx, base[1] + 2 * w * ny],
            ],
          };
        }),
        forks: forks.flatMap(({ item, part, branches }) => {
          if (elided(item.at)) return [];
          const X = at.x(item.at);
          const yb = at.yAt(side, e);
          return [
            {
              type: "fork",
              address: part.address,
              style: part.style,
              stem: [X - FORK_STEM, yb],
              point: [X, yb],
              branches: forkDirections(branches.length).map((direction, index) =>
                forkBranch(
                  at,
                  side,
                  X,
                  e,
                  part.style,
                  direction,
                  nth(branches, index).text?.clean ?? null,
                  h,
                ),
              ),
            },
          ];
        }),
        symbols: symbols.flatMap(({ item, part, text }) =>
          elided(item.at)
            ? []
            : [
                {
                  type: "symbol",
                  address: part.address,
                  style: part.style,
                  x: at.x(item.at),
                  baseline: at.beyond(side, at.yAt(side, f0 + SYMBOL_GAP), part.style["font-size"]),
                  text: text.clean,
                },
              ],
        ),
        jumpLabels: shownArcs.flatMap(({ arc, middle, text, row, tier }) =>
          text === undefined
            ? []
            : [
                centredLabel(
                  arc.label,
                  at.x(middle),
                  at.beyond(side, at.yAt(side, apex(row) + LABEL_GAP + (tier - 1) * h(size)), size),
                  text,
                ),
              ],
        ),
        // A label in tier j ≥ 2 of a jump row, from the row's apex to its label's line.
        jumpLeaders: shownArcs.flatMap(({ arc, middle, text, row, tier }) => {
          if (text === undefined || tier < 2) return [];
          const leader = scope.leaderOf(arc.label);
          if (!shown(leader.style)) return [];
          const x = at.x(middle);
          return [
            {
              type: "leader",
              address: leader.address,
              style: believedStyle(scope, leader.style, arc.item.element),
              x1: x,
              y1: at.yAt(side, apex(row)),
              x2: x,
              y2: at.yAt(side, apex(row) + LABEL_GAP + (tier - 1) * h(size)),
            },
          ];
        }),
        // A jump's stack whose first line is not line 1, from the flow row to that line.
        stackLeaders: shownStacks.flatMap(({ item, stack, first }) => {
          const [head] = stack;
          if (item.element.role !== "jump" || first < 2 || head === undefined) return [];
          const leader = scope.leaderOf(head.label);
          if (!shown(leader.style)) return [];
          const x = at.x(item.at);
          return [
            {
              type: "leader",
              address: leader.address,
              style: believedStyle(scope, leader.style, item.element),
              x1: x,
              y1: yf,
              x2: x,
              y2: at.yAt(side, lineAt(first)),
            },
          ];
        }),
        flowLineLabels: shownStacks.flatMap(({ item, stack, first }) =>
          stack.map(({ label, text }, index) => {
            const fn = lineAt(first + index);
            return {
              type: "label",
              address: label.address,
              style: label.style,
              x: at.x(item.at) + FLOW_LINE_LABEL_OFFSET,
              baseline: side === "below" ? at.y + fn - d(size) : at.y - fn + a(size),
              anchor: "start",
              text: text.clean,
            };
          }),
        ),
      };
    },
  };
}

/** Whether a position on the member's axis lies on its stretch `[0, λ]` (section 6.4, Gathering). */
function onStretch(scope: Scope, value: Real): boolean {
  return (
    compareReal(value, zero(scope.root.number_type)) >= 0 && compareReal(value, scope.lambda) <= 0
  );
}

/**
 * A branch of a fork whose branch point lies at `X` and the distance `e` from the root's line
 * (section 6.4, Forks): its arrow, 18 long in its direction `(ck, sk)` (`forkDirections`), its
 * arrowhead `4w` long and `2w` wide each side, and its text starting 3
 * right of its tip, its line centred on the tip, starting at `(e + 18 × sk) − h(z) / 2`; each
 * product formed as written, each distance summed whole before it becomes an ordinate.
 */
function forkBranch(
  at: LinePosition,
  side: Side,
  X: number,
  e: number,
  style: Style,
  [ck, sk]: readonly [number, number],
  text: string | null,
  h: (size: number) => number,
): ForkBranch {
  const w = style["stroke-width"];
  const z = style["font-size"];
  const a = FORK_BRANCH - 4 * w;
  const xc = X + a * ck;
  const dc = e + a * sk;
  const tipX = X + FORK_BRANCH * ck;
  const tipDistance = e + FORK_BRANCH * sk;
  const t = tipDistance - h(z) / 2;
  return {
    tip: [tipX, at.yAt(side, tipDistance)],
    base: [xc, at.yAt(side, dc)],
    corners: [
      [xc + 2 * w * sk, at.yAt(side, dc - 2 * w * ck)],
      [xc - 2 * w * sk, at.yAt(side, dc + 2 * w * ck)],
    ],
    tx: tipX + FORK_TEXT_OFFSET,
    baseline: at.beyond(side, at.yAt(side, t), z),
    text,
  };
}

/**
 * A number rounded to ten decimal places and read as the double nearest that decimal: `toFixed`
 * rounds the double's exact value, and the decimal it prints parses to the nearest double.
 */
const tenPlaces = (value: number): number => Number(value.toFixed(10));

/**
 * The directions `(ck, sk)` of the `N` branches of a fork, along the axis and away from the root's
 * line (section 6.4, Forks): branch `k` (from 1) bends by `θk = min(35, 70 / (N − 1)) × (k − 1)`
 * degrees, 0 for one branch, and `(ck, sk)` are the cosine and sine of `(θk × π) / 180`, each
 * rounded to ten decimal places. For every `N` up to 200 no such cosine or sine lies within
 * 4e-15 of a halfway point between two decimals of ten places, so no tie is broken and an engine
 * whose `Math.sin` errs by a few units in the last place rounds every one alike.
 */
function forkDirections(N: number): readonly (readonly [number, number])[] {
  const step = N <= 1 ? 0 : Math.min(FORK_ANGLE, FORK_LARGEST_ANGLE / (N - 1));
  return Array.from({ length: N }, (_, index) => {
    const radians = (step * index * Math.PI) / 180;
    return [tenPlaces(Math.cos(radians)), tenPlaces(Math.sin(radians))] as const;
  });
}
