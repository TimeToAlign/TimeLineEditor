/**
 * Coordinates: a value on one axis, the axis being a unit and a number type.
 *
 * A value on its timeline's own axis is written bare (`readAxisValue`,
 * `toAxisValue`), following timetoalign's `number_to_json` /
 * `number_from_json`: an `int` value is a JSON
 * integer, a `float` value a JSON number, a `fraction` value a `[numerator,
 * denominator]` pair, and every integer is int64-bounded.
 */

import type { NumberType, TimeUnit } from "@timetoalign/timetoshare";
import { JsonFloat, jsonInteger } from "@timetoalign/timetoshare";
import { assertNever } from "../errors.ts";
import type { PathSegment } from "../json.ts";
import { showJson } from "../json.ts";
import type { AxisValue } from "../manifest/types.ts";
import { Rational } from "./rational.ts";

/** A coordinate's value: `bigint` for `int`, `number` for `float`, `Rational` for `fraction`. */
export type CoordinateValue = bigint | number | Rational;

/**
 * A value on one axis: its unit, its number type and the value in the
 * representation that number type selects, `bigint` for `int`, `number` for
 * `float` and `Rational` for `fraction`; no other pairing is a coordinate.
 */
export type Coordinate =
  | { readonly unit: TimeUnit; readonly numberType: "int"; readonly value: bigint }
  | { readonly unit: TimeUnit; readonly numberType: "float"; readonly value: number }
  | { readonly unit: TimeUnit; readonly numberType: "fraction"; readonly value: Rational };

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;
const SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** A coordinate dict the library would refuse to read. `path` is relative to the dict. */
export class CoordinateError extends Error {
  readonly code = "invalid_coordinate";
  readonly path: readonly PathSegment[];

  constructor(message: string, path: readonly PathSegment[]) {
    super(message);
    this.name = "CoordinateError";
    this.path = path;
  }
}

/** Arithmetic or comparison across two axes. */
export class AxisMismatchError extends Error {
  readonly code = "axis_mismatch";

  constructor(left: Coordinate, right: Coordinate) {
    super(
      `coordinates on different axes: ${left.unit}/${left.numberType} and ${right.unit}/${right.numberType}`,
    );
    this.name = "AxisMismatchError";
  }
}

function int64(value: bigint, label: string, path: readonly PathSegment[]): bigint {
  if (value < INT64_MIN || value > INT64_MAX) {
    throw new CoordinateError(`${label} ${value} does not fit in int64`, path);
  }
  return value;
}

/** A JSON integer as `parse` reads it: a bigint, or an integral plain number. */
function integer(value: unknown): bigint | undefined {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isInteger(value) && !Object.is(value, -0)) {
    return BigInt(value);
  }
  return undefined;
}

/** A JSON float as `parse` reads it: a `JsonFloat`, or a plain number that is no integer. */
function float(value: unknown): number | undefined {
  if (value instanceof JsonFloat) return value.value;
  if (typeof value === "number" && Number.isFinite(value) && integer(value) === undefined) {
    return value;
  }
  return undefined;
}

/**
 * Read a value under its axis's number type, as `number_from_json` does: an
 * `int` value reads a JSON integer, or an integral JSON number as that
 * integer; a `float` value reads a JSON number, or an integer as the float it
 * equals exactly; a `fraction` value reads only a pair of integers with a
 * positive denominator, each member any JSON integer or integral JSON number
 * (TimeToShare's `jsonInteger`), in any terms.
 *
 * @throws {CoordinateError} at `path`.
 */
export function readAxisValue(
  data: unknown,
  numberType: NumberType,
  path: readonly PathSegment[] = [],
): CoordinateValue {
  // The value's text serves only an error's message, so it is written only when one is thrown.
  const shown = () => showJson(data);
  const asInteger = integer(data);
  const asFloat = float(data);
  let read: CoordinateValue;
  if (asInteger !== undefined) {
    read = int64(asInteger, "integer", path);
  } else if (asFloat !== undefined) {
    read = asFloat;
  } else if (Array.isArray(data)) {
    if (data.length !== 2) {
      throw new CoordinateError(`invalid JSON Fraction ${shown()}: expected two items`, path);
    }
    // A member is any JSON integer, an integral float included (`[1, 8.0]` is 1/8), as
    // TimeToShare reads it: the number type fixes the form, the spelling within it is free.
    const numerator = jsonInteger(data[0]);
    const denominator = jsonInteger(data[1]);
    if (numerator === null || denominator === null) {
      throw new CoordinateError(
        `invalid JSON Fraction ${shown()}: components must be integers`,
        path,
      );
    }
    if (denominator <= 0n) {
      throw new CoordinateError(
        `invalid JSON Fraction ${shown()}: denominator must be strictly positive`,
        path,
      );
    }
    read = Rational.fromParts(
      int64(numerator, "numerator", path),
      int64(denominator, "denominator", path),
    );
  } else {
    throw new CoordinateError(`invalid coordinate value ${shown()}`, path);
  }
  if (numberType === "int") {
    if (typeof read === "bigint") return read;
    if (typeof read === "number" && Number.isInteger(read)) {
      return int64(BigInt(read), "integer", path);
    }
  } else if (numberType === "float") {
    if (typeof read === "number") return read;
    if (typeof read === "bigint" && BigInt(Number(read)) === read) return Number(read);
  } else if (read instanceof Rational) {
    return read;
  }
  throw new CoordinateError(
    `coordinate value ${shown()} is not a ${numberType} representation`,
    path,
  );
}

/** An integer as `parse` represents it: a plain number when safe, a bigint beyond. */
export function parsedInteger(value: bigint): number | bigint {
  return value >= -SAFE && value <= SAFE ? Number(value) : value;
}

/** A float as `parse` represents it: a `JsonFloat` when integral, a plain number otherwise. */
export function parsedFloat(value: number): JsonFloat | number {
  return Number.isInteger(value) || Object.is(value, -0) ? new JsonFloat(value) : value;
}

/**
 * The coordinate of `value` on the axis of `unit` and `numberType`, a pair
 * that comes from data: `value` must be the representation `numberType`
 * selects (`bigint` for `int`, `number` for `float`, `Rational` for
 * `fraction`).
 *
 * @throws {CoordinateError} at `path` when it is not.
 */
export function checkedCoordinate(
  unit: TimeUnit,
  numberType: NumberType,
  value: CoordinateValue,
  path: readonly PathSegment[] = [],
): Coordinate {
  if (numberType === "int" && typeof value === "bigint") return { unit, numberType, value };
  if (numberType === "float" && typeof value === "number") return { unit, numberType, value };
  if (numberType === "fraction" && value instanceof Rational) return { unit, numberType, value };
  const kind = value instanceof Rational ? "Rational" : typeof value;
  throw new CoordinateError(
    `a ${kind} value is not the representation of number type ${numberType}`,
    path,
  );
}

/**
 * Read a bare value on an axis (`readAxisValue`) as a coordinate there.
 *
 * @throws {CoordinateError} at `path`.
 */
export function axisCoordinate(
  value: unknown,
  axis: { readonly unit: TimeUnit; readonly number_type: NumberType },
  path: readonly PathSegment[] = [],
): Coordinate {
  return checkedCoordinate(
    axis.unit,
    axis.number_type,
    readAxisValue(value, axis.number_type, path),
    path,
  );
}

/** A coordinate's bare value as a manifest writes it on its own axis, numbers as `parse` reads them. */
export function toAxisValue(coordinate: Coordinate): AxisValue {
  return axisValueOf(coordinate.value);
}

/** An exact value as a manifest writes it on its own axis (`toAxisValue`). */
export function axisValueOf(value: CoordinateValue): AxisValue {
  return value instanceof Rational
    ? [parsedInteger(value.numerator), parsedInteger(value.denominator)]
    : typeof value === "bigint"
      ? parsedInteger(value)
      : parsedFloat(value);
}

/** Whether two coordinates share unit and number type. */
export function sameAxis(left: Coordinate, right: Coordinate): boolean {
  return left.unit === right.unit && left.numberType === right.numberType;
}

/** The values of two coordinates on one axis, paired under its number type. */
type SameAxisValues =
  | { readonly numberType: "int"; readonly left: bigint; readonly right: bigint }
  | { readonly numberType: "float"; readonly left: number; readonly right: number }
  | { readonly numberType: "fraction"; readonly left: Rational; readonly right: Rational };

/** @throws {AxisMismatchError} when the two axes differ. */
function sameAxisValues(left: Coordinate, right: Coordinate): SameAxisValues {
  if (left.unit === right.unit) {
    if (left.numberType === "int" && right.numberType === "int") {
      return { numberType: "int", left: left.value, right: right.value };
    }
    if (left.numberType === "float" && right.numberType === "float") {
      return { numberType: "float", left: left.value, right: right.value };
    }
    if (left.numberType === "fraction" && right.numberType === "fraction") {
      return { numberType: "fraction", left: left.value, right: right.value };
    }
  }
  throw new AxisMismatchError(left, right);
}

function ordered<T extends bigint | number>(a: T, b: T): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** `-1`, `0` or `1`; both coordinates must be on one axis. */
export function compareCoordinates(left: Coordinate, right: Coordinate): -1 | 0 | 1 {
  const values = sameAxisValues(left, right);
  switch (values.numberType) {
    case "int":
      return ordered(values.left, values.right);
    case "float":
      return ordered(values.left, values.right);
    case "fraction":
      return values.left.compare(values.right);
    default:
      return assertNever(values);
  }
}

/** Whether two coordinates on one axis have equal values. */
export function coordinatesEqual(left: Coordinate, right: Coordinate): boolean {
  return compareCoordinates(left, right) === 0;
}

function combine(left: Coordinate, right: Coordinate, sign: 1 | -1): Coordinate {
  const values = sameAxisValues(left, right);
  const unit = left.unit;
  switch (values.numberType) {
    case "int": {
      const { left: a, right: b } = values;
      return { unit, numberType: "int", value: sign === 1 ? a + b : a - b };
    }
    case "float": {
      const { left: a, right: b } = values;
      return { unit, numberType: "float", value: sign === 1 ? a + b : a - b };
    }
    case "fraction": {
      const { left: a, right: b } = values;
      return { unit, numberType: "fraction", value: sign === 1 ? a.add(b) : a.subtract(b) };
    }
    default:
      return assertNever(values);
  }
}

/**
 * The sum of two coordinates on one axis, exact in their number type.
 *
 * @throws {AxisMismatchError} when their axes differ.
 */
export function addCoordinates(left: Coordinate, right: Coordinate): Coordinate {
  return combine(left, right, 1);
}

/**
 * `left` minus `right`, two coordinates on one axis, exact in their number type.
 *
 * @throws {AxisMismatchError} when their axes differ.
 */
export function subtractCoordinates(left: Coordinate, right: Coordinate): Coordinate {
  return combine(left, right, -1);
}
