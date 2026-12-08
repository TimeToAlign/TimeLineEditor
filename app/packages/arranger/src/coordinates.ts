/**
 * The coordinate flag on the canvas: where it and its pole stand, the
 * MeasureMaps a server expands for it, and the pointer moves it follows,
 * one per animation frame.
 */

import type { KnotsAbsence, Manifest, MeasureKnots } from "@timetoalign/tilie-core";
import { saveManifest } from "@timetoalign/tilie-core";

/** The width of the flag's pole in pixels. */
export const POLE_WIDTH = 1;
/** How far, in pixels, the flag's pole rises above what it marks. */
export const POLE_RISE = 22;

/** Where the flag and its pole lie, in pixels from the canvas's top-left corner. */
export interface FlagPlace {
  /** The pole: its abscissa (its centre), its top and its bottom, the line's ordinate. */
  readonly pole: { readonly x: number; readonly top: number; readonly bottom: number };
  /** The flag's left and top edges. */
  readonly left: number;
  readonly top: number;
}

/**
 * Where the flag of a reading starts: its pole stands at `x` from
 * `POLE_RISE` above `top` (the topmost of the line, its maps and its
 * cross-section line), held below the canvas's top edge, down to `y`, the
 * line; the flag hangs from the pole's top and opens to the right, its
 * left edge touching the pole's right side, so it never covers the pole
 * nor the abscissa it marks. It never changes sides: near a border it is
 * shifted by exactly what keeps it on screen (`onScreen`).
 */
export function flagPlace(at: {
  readonly x: number;
  readonly y: number;
  readonly top: number;
}): FlagPlace {
  const poleTop = Math.max(0, at.top - POLE_RISE);
  return {
    pole: { x: at.x, top: poleTop, bottom: at.y },
    left: at.x + POLE_WIDTH / 2,
    top: poleTop,
  };
}

/**
 * What a server answers for a manifest's text: its expanded MeasureMaps,
 * `unsupported` where the server cannot expand MeasureMaps, or
 * `unreachable` where no server answered the request.
 */
export type MeasureMapsAnswer = readonly MeasureKnots[] | "unsupported" | "unreachable";

/**
 * The expanded MeasureMaps of each manifest, asked of `fetch` with the
 * manifest's text once per manifest object (one version of a manifest)
 * that has MeasureMaps, and kept as the answer arrives; `changed` is
 * called then. `fetch` answers the rows or why there are none
 * (`MeasureMapsAnswer`); a request that fails otherwise leaves them
 * failed, with the rejection's message (the server's, where it gave one)
 * when it has one, else as the bare `failed`. Until the answer arrives they
 * are `pending`, so nothing waits for them. A failure or `unreachable` is
 * kept until `retry` forgets it; reading never asks again.
 */
export class MeasureKnotsSource {
  readonly #fetch: (manifest: string) => Promise<MeasureMapsAnswer>;
  readonly #changed: () => void;
  readonly #known = new WeakMap<Manifest, readonly MeasureKnots[] | KnotsAbsence>();

  constructor(fetch: (manifest: string) => Promise<MeasureMapsAnswer>, changed: () => void) {
    this.#fetch = fetch;
    this.#changed = changed;
  }

  /** The expanded MeasureMaps of `manifest`, or why they are not at hand; asks for them the first time. */
  readonly knotsOf = (manifest: Manifest): readonly MeasureKnots[] | KnotsAbsence | undefined => {
    if (manifest.measure_maps.length === 0) return undefined;
    const known = this.#known.get(manifest);
    if (known !== undefined) return known;
    this.#known.set(manifest, "pending");
    const settle = (answer: readonly MeasureKnots[] | KnotsAbsence) => {
      this.#known.set(manifest, answer);
      this.#changed();
    };
    Promise.resolve()
      .then(() => this.#fetch(saveManifest(manifest)))
      .then(settle, (error: unknown) => settle(failureOf(error)));
    return "pending";
  };

  /**
   * Forget that `manifest`'s MeasureMaps failed or that no server answered
   * for them, so the next `knotsOf` asks again; rows that arrived, a
   * server's answer that it cannot expand them (`unsupported`) and a
   * pending request are kept.
   */
  retry(manifest: Manifest): void {
    const known = this.#known.get(manifest);
    if (
      known === "failed" ||
      known === "unreachable" ||
      (typeof known === "object" && "failed" in known)
    ) {
      this.#known.delete(manifest);
    }
  }
}

/** The failure a rejected request leaves: with its message where it has one. */
function failureOf(error: unknown): KnotsAbsence {
  return error instanceof Error && error.message !== "" ? { failed: error.message } : "failed";
}

/**
 * Pointer moves coalesced into one call of `run` per animation frame, with
 * the last point given; `cancel` drops a pending one.
 */
export class FrameCoalescer<T> {
  readonly #run: (value: T) => void;
  #pending: { value: T } | null = null;
  #frame: number | null = null;

  constructor(run: (value: T) => void) {
    this.#run = run;
  }

  /** Run with `value` at the next animation frame, replacing any value still waiting. */
  push(value: T): void {
    this.#pending = { value };
    if (this.#frame !== null) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = null;
      const pending = this.#pending;
      this.#pending = null;
      if (pending !== null) this.#run(pending.value);
    });
  }

  cancel(): void {
    this.#pending = null;
    if (this.#frame !== null) cancelAnimationFrame(this.#frame);
    this.#frame = null;
  }
}
