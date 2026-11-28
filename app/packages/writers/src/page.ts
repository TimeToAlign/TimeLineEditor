/**
 * The page of placed drawings and the one number format of the writers
 * (`docs/drawing.md` in TimeToShare, sections 7.1 and 7.3).
 */

import { fromFloat } from "@timetoalign/tilie-core/numbers";
import type { Drawing } from "@timetoalign/tilie-layout";

/** One drawing placed at canvas position `(x, y)` and scaled by `scale`. */
export interface Placed {
  readonly drawing: Drawing;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** A placed drawing's position on the page. */
export interface OnPage extends Placed {
  readonly pageX: number;
  readonly pageY: number;
}

/** A rectangle in canvas units: the cut a writer draws, or the page rectangle it clips to. */
export interface Cut {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A page: its width and height, the drawings placed on it, and the page
 * rectangle everything outside of which is clipped (`null` without a cut).
 */
export interface Page {
  readonly width: number;
  readonly height: number;
  readonly drawings: readonly OnPage[];
  readonly clip: Cut | null;
}

/** The margin of the page on every side. */
export const MARGIN = 16;

/**
 * The bounding box of the placed blocks plus the margin on every side, or,
 * given a cut, the cut plus the margin, the drawings shifted so that the
 * cut's corner lies at `(MARGIN, MARGIN)`.
 *
 * @throws {RangeError} for an empty list, or a cut whose size is not finite
 *   and positive or whose position is not finite.
 */
export function page(placed: readonly Placed[], cut?: Cut): Page {
  if (placed.length === 0) throw new RangeError("a page holds at least one drawing");
  if (cut !== undefined) return cutPage(placed, cut);
  const left = Math.min(...placed.map((item) => item.x));
  const top = Math.min(...placed.map((item) => item.y));
  const right = Math.max(...placed.map((item) => item.x + item.drawing.width * item.scale));
  const bottom = Math.max(...placed.map((item) => item.y + item.drawing.height * item.scale));
  return {
    width: right - left + 2 * MARGIN,
    height: bottom - top + 2 * MARGIN,
    drawings: placed.map((item) => ({
      ...item,
      pageX: item.x - left + MARGIN,
      pageY: item.y - top + MARGIN,
    })),
    clip: null,
  };
}

function cutPage(placed: readonly Placed[], cut: Cut): Page {
  const { x, y, width, height } = cut;
  if (!(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0)) {
    throw new RangeError(`a cut of ${width} by ${height} has no finite positive size`);
  }
  if (!(Number.isFinite(x) && Number.isFinite(y))) {
    throw new RangeError(`a cut at (${x}, ${y}) has no finite position`);
  }
  return {
    width: width + 2 * MARGIN,
    height: height + 2 * MARGIN,
    drawings: placed.map((item) => ({
      ...item,
      pageX: item.x - x + MARGIN,
      pageY: item.y - y + MARGIN,
    })),
    clip: { x: MARGIN, y: MARGIN, width, height },
  };
}

/**
 * The exact value of a double rounded to the nearest multiple of 1/10000,
 * ties to the even multiple, in decimal without exponent or trailing zeros;
 * a value that rounds to zero is `0`.
 */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError(`${value} is not a finite number`);
  const exact = fromFloat(value);
  const scaled = exact.numerator * 10000n;
  const { denominator } = exact;
  let quotient = scaled / denominator;
  let remainder = scaled - quotient * denominator;
  if (remainder < 0n) {
    quotient -= 1n;
    remainder += denominator;
  }
  const twice = 2n * remainder;
  if (twice > denominator || (twice === denominator && quotient % 2n !== 0n)) quotient += 1n;
  if (quotient === 0n) return "0";
  const negative = quotient < 0n;
  const magnitude = negative ? -quotient : quotient;
  const whole = magnitude / 10000n;
  const fraction = (magnitude % 10000n).toString().padStart(4, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction === "" ? "" : `.${fraction}`}`;
}
