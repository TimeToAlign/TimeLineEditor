import type { Granularity, View } from "@timetoalign/tilie-core";
import { groupScoped, HIT_TOLERANCE, raisedRoot } from "@timetoalign/tilie-layout";
import type {
  MatchHit,
  MatchLayer,
  MatchOverlayInput,
  MatchPaint,
  MatchStampPin,
  Screen,
} from "@timetoalign/tilie-writers";
import {
  matchFlag,
  matchHitAt,
  matchLinesOf,
  NO_PAINT,
  namedGroupstamps,
  namedPaint,
  overlayOf,
  pinnedOverlays,
  stampOverlay,
} from "@timetoalign/tilie-writers";
import type { Point } from "./gesture.ts";
import type { CanvasNodes } from "./nodes.svelte.ts";
import type { ViewTransform } from "./viewTransform.ts";
import { drawingPointOf, screenFlagPlace, toFlow } from "./viewTransform.ts";

/** What "Show matches" reads of the canvas holding it, each read when needed. */
export interface MatchesHost {
  readonly view: () => ViewTransform;
  readonly nodes: CanvasNodes;
  /** The canvas's size in pixels: what "Show matches" draws follows the view. */
  readonly size: () => { readonly width: number; readonly height: number };
  /** The device pixels per CSS pixel. */
  readonly ratio: () => number;
  readonly workspace: () => View;
  readonly granularity: () => Granularity;
  /** What "Show matches" draws: one entry per block with a loaded MatchClaim table. */
  readonly matches: () => readonly MatchOverlayInput[];
  /** The pinned potential MatchStamp; `null` for none. */
  readonly pinned: () => MatchStampPin | null;
  /** The pointer over the canvas, in canvas pixels; `null` while it is elsewhere. */
  readonly hover: () => Point | null;
  /** Whether boxes are being moved, during which nothing is hovered. */
  readonly moving: () => boolean;
}

/** A potential MatchStamp hovered, with the block it is hovered in. */
export interface BlockMatchHit {
  readonly block: string;
  readonly hit: MatchHit;
}

/**
 * "Show matches" on the canvas: whether it is on, the potential MatchStamps
 * drawn, the one the pointer hovers and its flag, the pin a click makes, and
 * how each block's named MatchStamps are painted in either mode.
 */
export class ShowMatches {
  /** Whether "Show matches" is on. */
  on = $state(false);

  readonly #host: MatchesHost;

  /** The match input of each block holding a table, by the block's ID. */
  readonly #inputs: ReadonlyMap<string, MatchOverlayInput> = $derived.by(
    () => new Map(this.#host.matches().map((input) => [input.block, input])),
  );

  /** The canvas as seen, for what "Show matches" draws. */
  readonly #screen: Screen = $derived.by(() => {
    const { x, y, zoom } = this.#host.view();
    const { width, height } = this.#host.size();
    return { x, y, zoom, width, height, ratio: this.#host.ratio() };
  });

  /**
   * How each block's named MatchStamps are painted (`namedPaint`): by the
   * user's beliefs, all red where out of date; for every block with a table,
   * in either mode, none without one.
   */
  readonly #paintByBlock: ReadonlyMap<string, MatchPaint> = $derived.by(
    () =>
      new Map(
        this.#host.matches().flatMap(({ block, named, beliefs }) => {
          const manifest = this.#host.workspace().blocks[block]?.manifest;
          const paint = manifest === undefined ? NO_PAINT : namedPaint(manifest, named, beliefs);
          return paint.size === 0 ? [] : [[block, paint] as const];
        }),
      ),
  );

  /** Per shown block with a table drawing a timeline of it, its index, its lines and what it draws in view. */
  readonly #blocks = $derived.by(() => {
    if (!this.on) return [];
    return this.#host.nodes.nodes.flatMap((node) => {
      const { block, drawing, editing } = node.data;
      const input = this.#inputs.get(block.id);
      if (input === undefined) return [];
      const { index } = input;
      const lines = matchLinesOf(drawing, index, raisedRoot(block, editing));
      if (lines.all.length === 0) return [];
      const placed = { origin: node.position, scale: block.scale };
      return [
        { node, index, lines, placed, overlay: overlayOf(index, lines, placed, this.#screen) },
      ];
    });
  });

  /** The potential MatchStamp the pointer hovers, with the block it is hovered in; nothing while boxes move. */
  readonly hovered: BlockMatchHit | null = $derived.by(() => {
    const hover = this.#host.hover();
    return !this.on || this.#host.moving() || hover === null ? null : this.hitOf(hover);
  });

  /**
   * The hovered potential MatchStamp and its block, apart from where the
   * pointer is on it: what depends on these alone is made again only when
   * another MatchStamp is hovered, never on every pointer frame.
   */
  readonly #hoveredBlock: string | null = $derived(this.hovered?.block ?? null);
  readonly #hoveredStamp: number | null = $derived(this.hovered?.hit.stamp ?? null);

  /**
   * The overlays of the hovered and the pinned MatchStamp, per block that has
   * either, each drawn as naming it in the block's manifest would draw it, its
   * groupstamps across their frames; the hovered one not where it is pinned.
   */
  readonly #stampLayers: ReadonlyMap<string, Pick<MatchLayer, "hovered" | "pinned">> = $derived.by(
    () => {
      const pinnedStamp = this.#host.pinned();
      return new Map(
        this.#blocks.flatMap(({ node, index, lines }) => {
          const block = node.data.block.id;
          const hovered = this.#hoveredBlock === block ? this.#hoveredStamp : null;
          const pinned = pinnedStamp?.block === block ? pinnedStamp.matchStamp : null;
          if (hovered === null && pinned === null) return [];
          const beliefs = this.#inputs.get(block)?.beliefs;
          const groupstamps = namedGroupstamps(node.data.block.manifest, index);
          const layer = {
            hovered:
              hovered === null || hovered === pinned
                ? null
                : stampOverlay(index, lines, hovered, groupstamps),
            pinned:
              pinned === null
                ? []
                : pinnedOverlays(index, stampOverlay(index, lines, pinned, groupstamps), beliefs),
          };
          return [[block, layer] as const];
        }),
      );
    },
  );

  /** What the overlay draws: per block the potential MatchStamps, the hovered and the pinned one. */
  readonly layers: readonly MatchLayer[] = $derived.by(() =>
    this.#blocks.map(({ node, placed, overlay }) => {
      const block = node.data.block.id;
      const stamps = this.#stampLayers.get(block);
      return {
        block,
        width: node.data.drawing.width,
        height: node.data.drawing.height,
        origin: placed.origin,
        scale: placed.scale,
        potential: overlay,
        hovered: stamps?.hovered ?? null,
        pinned: stamps?.pinned ?? [],
      };
    }),
  );

  /**
   * The hovered MatchStamp's flag groups, made again only when another
   * MatchStamp is hovered: its groupstamps read across their groups above a
   * timeline editor (`groupScoped`), its own coordinates alone inside one.
   */
  readonly #flagGroups = $derived.by(() => {
    const hoveredBlock = this.#hoveredBlock;
    const hoveredStamp = this.#hoveredStamp;
    if (hoveredBlock === null || hoveredStamp === null) return null;
    const shown = this.#blocks.find(({ node }) => node.data.block.id === hoveredBlock);
    if (shown === undefined) return null;
    const { node, index, lines } = shown;
    const { block, editing } = node.data;
    const read = this.#host.granularity();
    const groups = groupScoped(editing)
      ? {
          block: block.id,
          granularity: read,
          groupstampAt: namedGroupstamps(block.manifest, index),
        }
      : null;
    return matchFlag(index, block.manifest, lines, hoveredStamp, read.decimals, groups);
  });

  /** The hovered MatchStamp's flag: its groups and its place in canvas pixels, which follows the pointer. */
  readonly flag = $derived.by(() => {
    const hovered = this.hovered;
    const groups = this.#flagGroups;
    if (hovered === null || groups === null) return null;
    const shown = this.#blocks.find(({ node }) => node.data.block.id === hovered.block);
    if (shown === undefined) return null;
    const { at } = hovered.hit;
    return { groups, ...screenFlagPlace(this.#host.view(), at, at.top, shown.placed) };
  });

  constructor(host: MatchesHost) {
    this.#host = host;
  }

  /** How block `block`'s named MatchStamps are painted over their style. */
  paintOf(block: string): MatchPaint {
    return this.#paintByBlock.get(block) ?? NO_PAINT;
  }

  /**
   * What the canvas pixel `point` hovers among the potential MatchStamps:
   * of every block's hit (`matchHitAt`, `HIT_TOLERANCE` device pixels around),
   * the nearest in device pixels, a later block on a tie; `null` where none.
   */
  hitOf(point: Point): BlockMatchHit | null {
    const view = this.#host.view();
    const canvas = toFlow(view, point);
    let found: { block: string; hit: MatchHit; devicePixels: number } | null = null;
    for (const { node, index, lines, placed, overlay } of this.#blocks) {
      const devicePixels = view.zoom * placed.scale * this.#screen.ratio;
      const local = drawingPointOf(placed, canvas);
      const hit = matchHitAt(index, lines, overlay.connectors, local, HIT_TOLERANCE / devicePixels);
      if (
        hit !== null &&
        (found === null || hit.distance * devicePixels <= found.hit.distance * found.devicePixels)
      ) {
        found = { block: node.data.block.id, hit, devicePixels };
      }
    }
    return found === null ? null : { block: found.block, hit: found.hit };
  }

  /**
   * The pin of a click at the canvas pixel `point`: the potential MatchStamp
   * under it, read at the release itself, and none anywhere else; `undefined`
   * (pins nothing, clears nothing) without a table.
   */
  pinAt(point: Point | null): { readonly pin: MatchStampPin | null } | undefined {
    if (this.#host.matches().length === 0) return undefined;
    const read = point === null ? null : this.hitOf(point);
    return { pin: read === null ? null : { block: read.block, matchStamp: read.hit.stamp } };
  }
}
