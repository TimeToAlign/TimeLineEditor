/**
 * The page of placed drawings and the one number format of the writers
 * (`docs/drawing.md` in TimeToShare, sections 7.1 and 7.3).
 */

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
  // A double this large is an integer, which `toFixed` would write with an exponent.
  if (Math.abs(value) >= 1e21) return BigInt(value).toString();
  // `toFixed` rounds the double's exact value to the nearest multiple of 1/10000, a tie away
  // from zero. A tie is a double `k + 1/2` ten-thousandths, an odd multiple of 1/32 (an odd
  // multiple of 1/20000 is a double only when its numerator holds 625), and its even neighbour
  // is the one with the last digit one less: away from zero gave an odd last digit.
  let text = value.toFixed(4);
  const thirtySeconds = value * 32;
  if (Number.isInteger(thirtySeconds) && thirtySeconds % 2 !== 0) {
    const last = text.charCodeAt(text.length - 1) - 48;
    if (last % 2 !== 0) text = `${text.slice(0, -1)}${last - 1}`;
  }
  let end = text.length;
  while (text.charCodeAt(end - 1) === 48) end -= 1;
  if (text.charCodeAt(end - 1) === 46) end -= 1;
  const written = text.slice(0, end);
  return written === "0" || written === "-0" ? "0" : written;
}
