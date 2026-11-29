/**
 * Values combined and compared across number types, as Python does.
 *
 * A child has its parent's unit and number type, but values of different
 * number types still meet: the members of a group, a map's values, a
 * position read exactly from a float. Where timetoalign adds or compares
 * them, Python's numeric tower decides: an int or a Fraction is exact, a sum
 * with a float is a float (each exact operand correctly rounded first), and
 * a comparison between a float and an exact value is exact. These values
 * serve comparisons and derived positions (a child's place on its root's axis
 * in the layout, a page coordinate in the writers); a stored coordinate is
 * never re-expressed through them.
 */

import type { NumberType, TimeUnit } from "@timetoalign/timetoshare";
import type { Coordinate, CoordinateValue } from "./coordinate.ts";
import { Rational, roundHalfEven } from "./rational.ts";

/** An exact value (int or Fraction) or a float. */
export type Real = Rational | number;

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

function bitLength(value: bigint): number {
  return value === 0n ? 0 : (value < 0n ? -value : value).toString(2).length;
}

function floorLog2Ratio(numerator: bigint, denominator: bigint): number {
  let exponent = bitLength(numerator) - bitLength(denominator);
  const below =
    exponent >= 0
      ? numerator < denominator * 2n ** BigInt(exponent)
      : numerator * 2n ** BigInt(-exponent) < denominator;
  if (below) exponent -= 1;
  return exponent;
}

/** Round `numerator / denominator × 2^shift` to an integer, ties to even. */
function roundedScaled(numerator: bigint, denominator: bigint, shift: number): bigint {
  return roundHalfEven(
    shift >= 0 ? numerator * 2n ** BigInt(shift) : numerator,
    shift < 0 ? denominator * 2n ** BigInt(-shift) : denominator,
  );
}

/** The double nearest to an exact value, ties to even, as Python's `float(Fraction)`. */
export function toFloat(value: Rational): number {
  const { numerator, denominator } = value;
  if (numerator === 0n) return 0;
  const negative = numerator < 0n;
  const magnitude = negative ? -numerator : numerator;
  let exponent = floorLog2Ratio(magnitude, denominator);
  let result: number;
  if (exponent < -1022) {
    if (exponent < -1075) result = 0;
    else result = Number(roundedScaled(magnitude, denominator, 1074)) * 2 ** -1074;
  } else if (exponent > 1023) {
    result = Number.POSITIVE_INFINITY;
  } else {
    let significand = roundedScaled(magnitude, denominator, 52 - exponent);
    if (significand === 2n ** 53n) {
      significand = 2n ** 52n;
      exponent += 1;
    }
    result =
      exponent > 1023 ? Number.POSITIVE_INFINITY : Number(significand) * 2 ** (exponent - 52);
  }
  return negative ? -result : result;
}

const BITS = new DataView(new ArrayBuffer(8));
const ZERO = Rational.of(0n);

/** The number of trailing zero bits of a nonzero 32-bit integer. */
function trailingZeros(bits: number): number {
  return 31 - Math.clz32(bits & -bits);
}

/**
 * The exact value of a double, as Python's `Fraction(float)`. For arithmetic
 * that must be exact on a float's value (a page transform); a coordinate is
 * never re-expressed through it.
 */
export function fromFloat(value: number): Rational {
  BITS.setFloat64(0, value);
  const high = BITS.getUint32(0);
  const low = BITS.getUint32(4);
  const exponent = (high >>> 20) & 0x7ff;
  // The significand's upper 21 bits (the implicit one included) and its lower 32.
  const upper = exponent === 0 ? high & 0xfffff : (high & 0xfffff) | 0x100000;
  if (upper === 0 && low === 0) return ZERO;
  // The value is significand × 2^power; dividing out the significand's trailing zero bits leaves
  // an odd significand over a power of two, which is in lowest terms.
  const zeros = low === 0 ? 32 + trailingZeros(upper) : trailingZeros(low);
  let power = (exponent === 0 ? 1 : exponent) - 1075;
  const shift = power >= 0 ? 0 : Math.min(zeros, -power);
  power += shift;
  // At most 53 bits, so the significand is exact as a double.
  const magnitude = (upper * 2 ** 32 + low) / 2 ** shift;
  const significand = BigInt(high >>> 31 === 1 ? -magnitude : magnitude);
  return power >= 0
    ? Rational.of(power === 0 ? significand : significand << BigInt(power))
    : Rational.fromParts(significand, 1n << BigInt(-power));
}

/**
 * The exact value of a coordinate value or a `Real`: a Fraction as it is, an
 * int as the Fraction `n/1`, a float by its exact binary value (`fromFloat`).
 */
export function toRational(value: CoordinateValue): Rational {
  if (typeof value === "number") return fromFloat(value);
  return typeof value === "bigint" ? Rational.fromParts(value, 1n) : value;
}

/**
 * `x` rounded to `places` decimal places as Python's `round(x, places)`:
 * the exact value of the double times `10^places`, rounded to an integer
 * half to even, and the double nearest to that integer over `10^places`.
 * The sign of a zero result is `x`'s; an infinity or NaN is returned as
 * given.
 *
 * @throws {TypeError} if `places` is not a safe integer.
 */
export function roundFloat(x: number, places: number): number {
  if (!Number.isFinite(x)) return x;
  if (!Number.isSafeInteger(places)) throw new TypeError(`${places} places is not an integer`);
  const { numerator, denominator } = fromFloat(x);
  const power = 10n ** BigInt(Math.abs(places));
  const magnitude = (numerator < 0n ? -numerator : numerator) * (places >= 0 ? power : 1n);
  const rounded = roundHalfEven(magnitude, denominator * (places >= 0 ? 1n : power));
  const result = toFloat(
    places >= 0 ? Rational.fromParts(rounded, power) : Rational.fromParts(rounded * power, 1n),
  );
  return x < 0 || Object.is(x, -0) ? -result : result;
}

/** A coordinate's value as Python holds it. */
export function realOf(coordinate: Coordinate): Real {
  const { value } = coordinate;
  if (value instanceof Rational || typeof value === "number") return value;
  return Rational.fromParts(value, 1n);
}

/** `left + right`: exact when both are exact, otherwise a float. */
export function addReal(left: Real, right: Real): Real {
  if (left instanceof Rational && right instanceof Rational) return left.add(right);
  const a = left instanceof Rational ? toFloat(left) : left;
  const b = right instanceof Rational ? toFloat(right) : right;
  return a + b;
}

/** `left − right`, as `left + (−right)`: exact when both are exact, otherwise a float. */
export function subtractReal(left: Real, right: Real): Real {
  return addReal(left, typeof right === "number" ? -right : Rational.of(0n).subtract(right));
}

/** `-1`, `0` or `1`; a float and an exact value compare exactly. */
export function compareReal(left: Real, right: Real): -1 | 0 | 1 {
  if (typeof left === "number" && typeof right === "number") {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  return toRational(left).compare(toRational(right));
}

/**
 * A value as a coordinate on an axis, only when the axis's number type holds
 * it exactly (and within int64); otherwise `undefined`.
 */
export function exactCoordinate(
  value: Real,
  unit: TimeUnit,
  numberType: NumberType,
): Coordinate | undefined {
  const exact = toRational(value);
  const fits = (n: bigint) => n >= INT64_MIN && n <= INT64_MAX;
  if (numberType === "float") {
    const float = value instanceof Rational ? toFloat(value) : value;
    return fromFloat(float).equals(exact) ? { unit, numberType, value: float } : undefined;
  }
  if (!fits(exact.numerator) || !fits(exact.denominator)) return undefined;
  if (numberType === "fraction") return { unit, numberType, value: exact };
  return exact.denominator === 1n ? { unit, numberType, value: exact.numerator } : undefined;
}
