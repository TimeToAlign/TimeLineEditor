import type { Granularity, Manifest, Pin } from "@timetoalign/tilie-core";
import type { Drawing, KnotsOf, MarkPlace, PlacedMarks, Reading } from "@timetoalign/tilie-layout";
import {
  pinnedPlace,
  placeText,
  raisedRoot,
  readingAt,
  readsGroup,
} from "@timetoalign/tilie-layout";
import type { MeasureMapsAnswer } from "./coordinates.ts";
import { MeasureKnotsSource } from "./coordinates.ts";
import { gapHoverAt } from "./gaps.ts";
import type { Point } from "./gesture.ts";
import type { CanvasNodes } from "./nodes.svelte.ts";
import type { ScreenFlagPlace, ViewTransform } from "./viewTransform.ts";
import { screenFlagPlace, toFlow } from "./viewTransform.ts";

/** What "Show coordinates" reads of the canvas holding it, each read when needed. */
export interface CoordinatesHost {
  readonly view: () => ViewTransform;
  readonly nodes: CanvasNodes;
  /** The device pixels per CSS pixel. */
  readonly ratio: () => number;
  readonly granularity: () => Granularity;
  readonly measureMaps: () => ((manifest: string) => Promise<MeasureMapsAnswer>) | undefined;
  /** The pointer over the canvas, in canvas pixels; `null` while it is elsewhere. */
  readonly hover: () => Point | null;
  /** Whether boxes are being moved, during which nothing is read. */
  readonly moving: () => boolean;
  /** The pinned timestamp. */
  readonly pinned: () => Pin | null;
}

/** What a click pins while "Show coordinates" is on: the pin, the line read on, what is announced. */
export interface CoordinatePinned {
  readonly pin: Pin | null;
  readonly line: string | null;
  readonly announced: string;
}

/**
 * "Show coordinates" on the canvas: whether it is on, what the pointer
 * reads, the flags and marks it draws, and the pin a click makes. Hovering a
 * line shows its coordinate and its maps' values, a click pins, and named
 * timestamps take no pointer.
 */
export class ShowCoordinates {
  /** Whether "Show coordinates" is on. */
  on = $state(false);

  /** The line a click last pinned on, so a pinned timestamp stays marked on that card's line. */
  pinnedLine: string | null = $state(null);

  readonly #host: CoordinatesHost;

  /** Bumped when a manifest's expanded MeasureMaps arrive, so the reading is made again with them. */
  #knotsArrived = $state(0);

  readonly #knots: MeasureKnotsSource | undefined = $derived.by(() => {
    const measureMaps = this.#host.measureMaps();
    return measureMaps === undefined
      ? undefined
      : new MeasureKnotsSource(measureMaps, () => this.#knotsArrived++);
  });

  /** What the pointer reads now; nothing while boxes move or "Show coordinates" is off. */
  readonly reading: Reading | null = $derived.by(() => {
    const hover = this.#host.hover();
    return !this.on || this.#host.moving() || hover === null ? null : this.readingOf(hover);
  });

  /**
   * The gap of an elision the pointer rests on while "Show coordinates" is
   * on: nothing is placed inside a gap (`readingAt` reads nothing there), and
   * its flag says what it elides (`gapHoverAt`).
   */
  readonly gapHover = $derived.by(() => {
    const hover = this.#host.hover();
    if (!this.on || this.#host.moving() || hover === null || this.reading !== null) return null;
    return gapHoverAt(this.#host.nodes.nodes, toFlow(this.#host.view(), hover));
  });

  /** The flag's place in canvas pixels, from the shown node of the read block. */
  readonly flag: ScreenFlagPlace | null = $derived.by(() => {
    const { reading } = this;
    const node = reading === null ? undefined : this.#host.nodes.shown(reading.block);
    if (reading === null || node === undefined) return null;
    const placed = { origin: node.position, scale: node.data.block.scale };
    return screenFlagPlace(this.#host.view(), reading.at, reading.top, placed);
  });

  /**
   * The marks drawn: the pinned unnamed timestamp's (`pinnedPlace`, the root
   * its node's editor raises, `raisedRoot`), then the hovered position's on
   * the hovered line, across the group's frame where the reading holds the
   * group (`readsGroup`), as a groupstamp's line is drawn.
   */
  readonly marks: readonly PlacedMarks[] = $derived.by(() => {
    const found: PlacedMarks[] = [];
    const mark = (
      kind: PlacedMarks["kind"],
      block: string,
      place: (drawing: Drawing, raised: string | null) => MarkPlace | null,
    ) => {
      const node = this.#host.nodes.nodes.find((shown) => shown.id === block);
      if (node === undefined) return;
      const { drawing, block: shown, editing } = node.data;
      const at = place(drawing, raisedRoot(shown, editing));
      if (at === null) return;
      found.push({ kind, ...at, drawing, origin: node.position, scale: shown.scale });
    };
    const pinned = this.#host.pinned();
    if (pinned !== null && pinned.named === null) {
      const pin = pinned;
      mark("pin", pin.spec.block, (drawing, raised) =>
        pinnedPlace(drawing, pin, this.pinnedLine, raised),
      );
    }
    const { reading } = this;
    if (reading !== null) {
      const { hit, at, pin } = reading;
      mark("hover", reading.block, () => ({ key: hit.key, x: at.x, group: readsGroup(pin) }));
    }
    return found;
  });

  constructor(host: CoordinatesHost) {
    this.#host = host;
  }

  /**
   * The expanded MeasureMaps of `manifest` as the readings take them: asked
   * of `measureMaps` once per manifest object and kept, `undefined` for a
   * manifest without MeasureMaps or without `measureMaps`. Read in a
   * reaction, it is read again when an answer arrives.
   */
  readonly knotsOf = (manifest: Manifest): ReturnType<KnotsOf> => {
    void this.#knotsArrived;
    return this.#knots?.knotsOf(manifest);
  };

  /**
   * `knotsOf` after forgetting a failure of `manifest`'s MeasureMaps, so the
   * block a new pin is read on asks the server again; only a pin reads it,
   * never a hover or a derived value, which would ask on every redraw.
   */
  readonly #retriedKnotsOf = (manifest: Manifest): ReturnType<KnotsOf> => {
    this.#knots?.retry(manifest);
    return this.knotsOf(manifest);
  };

  /**
   * The reading of the canvas pixel `point` (from the canvas's top-left
   * corner), or `null`; MeasureMaps from `knotsFor`.
   */
  readingOf(point: Point, knotsFor: KnotsOf = this.knotsOf): Reading | null {
    const view = this.#host.view();
    return readingAt(this.#host.nodes.nodes, toFlow(view, point), {
      zoom: view.zoom,
      ratio: this.#host.ratio(),
      granularity: this.#host.granularity(),
      knotsOf: knotsFor,
    });
  }

  /**
   * The pin of a click at the canvas pixel `point`: the timestamp of the
   * hovered line or map, read at the release itself (MeasureMaps that failed
   * for its block are asked again), and none anywhere else; remembers the
   * line read on.
   */
  pinAt(point: Point | null): CoordinatePinned {
    const read = point === null ? null : this.readingOf(point, this.#retriedKnotsOf);
    this.pinnedLine = read?.hit.key ?? null;
    return {
      pin: read?.pin ?? null,
      line: this.pinnedLine,
      announced: read === null ? "" : `Pinned ${placeText(read.pin.timestamp)}`,
    };
  }
}
