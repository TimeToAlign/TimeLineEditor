import type { NumberType } from "@timetoalign/timetoshare";
import { JsonFloat, jsonInteger } from "@timetoalign/timetoshare";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compareCodePoints, type PathSegment, showJson } from "../src/json.ts";
import { addressKey } from "../src/manifest/address.ts";
import { orderedChildren } from "../src/manifest/elements.ts";
import type { ChildTimeline, TimelineManifest } from "../src/manifest/types.ts";
import {
  axisCoordinate,
  CoordinateError,
  type CoordinateValue,
  readAxisValue,
} from "../src/number/coordinate.ts";
import { Rational } from "../src/number/rational.ts";
import { compareReal, fromFloat, realOf } from "../src/number/real.ts";
import { allFixtures, loadText } from "./support.ts";

// The definitions the fast implementations replaced, kept as the oracles.

function definedAddressKey(address: object): string {
  const members = Object.entries(address)
    .filter(([, value]) => value !== undefined)
    .sort(([left], [right]) => definedCompareCodePoints(left, right));
  return JSON.stringify(Object.fromEntries(members));
}

function definedCompareCodePoints(left: string, right: string): number {
  const a = Array.from(left, (character) => character.codePointAt(0) as number);
  const b = Array.from(right, (character) => character.codePointAt(0) as number);
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    const difference = (a[index] as number) - (b[index] as number);
    if (difference !== 0) return Math.sign(difference);
  }
  return Math.sign(a.length - b.length);
}

function definedFromFloat(value: number): Rational {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const sign = bits >> 63n === 1n ? -1n : 1n;
  const exponent = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & 0xfffffffffffffn;
  const mantissa = exponent === 0 ? fraction : fraction | (1n << 52n);
  const power = (exponent === 0 ? 1 : exponent) - 1075;
  return power >= 0
    ? Rational.fromParts(sign * mantissa * 2n ** BigInt(power), 1n)
    : Rational.fromParts(sign * mantissa, 2n ** BigInt(-power));
}

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

function definedReadAxisValue(
  data: unknown,
  numberType: NumberType,
  path: readonly PathSegment[] = [],
): CoordinateValue {
  const int64 = (value: bigint, label: string): bigint => {
    if (value < INT64_MIN || value > INT64_MAX) {
      throw new CoordinateError(`${label} ${value} does not fit in int64`, path);
    }
    return value;
  };
  const integer = (value: unknown): bigint | undefined => {
    if (typeof value === "bigint") return value;
    if (typeof value === "number" && Number.isInteger(value) && !Object.is(value, -0)) {
      return BigInt(value);
    }
    return undefined;
  };
  const float = (value: unknown): number | undefined => {
    if (value instanceof JsonFloat) return value.value;
    if (typeof value === "number" && Number.isFinite(value) && integer(value) === undefined) {
      return value;
    }
    return undefined;
  };
  const shown = showJson(data);
  const asInteger = integer(data);
  const asFloat = float(data);
  let read: CoordinateValue;
  if (asInteger !== undefined) {
    read = int64(asInteger, "integer");
  } else if (asFloat !== undefined) {
    read = asFloat;
  } else if (Array.isArray(data)) {
    if (data.length !== 2) {
      throw new CoordinateError(`invalid JSON Fraction ${shown}: expected two items`, path);
    }
    const numerator = jsonInteger(data[0]);
    const denominator = jsonInteger(data[1]);
    if (numerator === null || denominator === null) {
      throw new CoordinateError(
        `invalid JSON Fraction ${shown}: components must be integers`,
        path,
      );
    }
    if (denominator <= 0n) {
      throw new CoordinateError(
        `invalid JSON Fraction ${shown}: denominator must be strictly positive`,
        path,
      );
    }
    read = Rational.fromParts(int64(numerator, "numerator"), int64(denominator, "denominator"));
  } else {
    throw new CoordinateError(`invalid coordinate value ${shown}`, path);
  }
  if (numberType === "int") {
    if (typeof read === "bigint") return read;
    if (typeof read === "number" && Number.isInteger(read)) return int64(BigInt(read), "integer");
  } else if (numberType === "float") {
    if (typeof read === "number") return read;
    if (typeof read === "bigint" && BigInt(Number(read)) === read) return Number(read);
  } else if (read instanceof Rational) {
    return read;
  }
  throw new CoordinateError(
    `coordinate value ${shown} is not a ${numberType} representation`,
    path,
  );
}

function definedOrderedChildren(timeline: TimelineManifest): ChildTimeline[] {
  const offset = (child: ChildTimeline) => realOf(axisCoordinate(child.offset, timeline));
  return [...timeline.children].sort(
    (left, right) =>
      compareReal(offset(left), offset(right)) || definedCompareCodePoints(left.id, right.id),
  );
}

/** `addressKey` of any object: an address stating a member `undefined`, or more than an address. */
const keyOf = (value: object): string => addressKey(value as Parameters<typeof addressKey>[0]);

/** What a call returns, or the message and path of what it throws. */
function outcome(run: () => unknown): unknown {
  try {
    return { returned: run() };
  } catch (error) {
    if (!(error instanceof CoordinateError)) throw error;
    return { message: error.message, path: error.path, code: error.code };
  }
}

const text = fc.string({ unit: "binary", maxLength: 8 });

describe("addressKey", () => {
  // Each member absent, present as `undefined`, or stated.
  const present = <T>(value: fc.Arbitrary<T>) => fc.option(value, { nil: undefined });
  const part = fc.array(fc.oneof(text, fc.integer({ min: -3, max: 1000 })), { maxLength: 4 });

  it("writes the JSON of an address's stated members sorted by name", () => {
    fc.assert(
      fc.property(
        fc.record(
          { block: present(text), facet: present(text), id: present(text), part: present(part) },
          { requiredKeys: [] },
        ),
        (address) => {
          expect(keyOf(address)).toBe(definedAddressKey(address));
        },
      ),
      { numRuns: 2000 },
    );
  });

  it("lists the members of an object beyond an address's in their place", () => {
    fc.assert(
      fc.property(
        fc.dictionary(
          fc.constantFrom("block", "facet", "id", "part", "kind", "a", "zz", "é"),
          fc.option(text, { nil: undefined }),
        ),
        (members) => {
          expect(keyOf(members)).toBe(definedAddressKey(members));
        },
      ),
      { numRuns: 2000 },
    );
  });
});

describe("compareCodePoints", () => {
  it("compares any two strings of UTF-16 units as their code points", () => {
    fc.assert(
      fc.property(text, text, (left, right) => {
        expect(compareCodePoints(left, right)).toBe(definedCompareCodePoints(left, right));
      }),
      { numRuns: 5000 },
    );
  });

  it("compares strings sharing a prefix, and a string with its own prefix", () => {
    const units = fc.string({
      unit: fc.constantFrom("a", "\u{ffff}", "\ud800", "\udc00", "\u{10000}", ""),
      maxLength: 4,
    });
    fc.assert(
      fc.property(units, units, units, (prefix, left, right) => {
        for (const [a, b] of [
          [prefix + left, prefix + right],
          [prefix, prefix + right],
          [prefix + left, prefix],
        ] as const) {
          expect(compareCodePoints(a, b)).toBe(definedCompareCodePoints(a, b));
        }
      }),
      { numRuns: 5000 },
    );
  });
});

describe("readAxisValue", () => {
  const integers = fc.oneof(
    fc.integer(),
    fc.bigInt({ min: -(2n ** 70n), max: 2n ** 70n }),
    fc.constantFrom(0, -0, 2 ** 53, -(2 ** 63), 2 ** 63),
  );
  const numbers = fc.oneof(
    integers,
    fc.double(),
    fc
      .double({ noNaN: true, noDefaultInfinity: true })
      .map((value) => new JsonFloat(Math.trunc(value))),
  );
  const value = fc.oneof(
    numbers,
    fc.tuple(numbers, numbers),
    fc.array(numbers, { maxLength: 3 }),
    text,
    fc.boolean(),
    fc.constant(null),
    fc.dictionary(text, numbers, { maxKeys: 2 }),
  );

  it("returns or refuses every value as the definition did, by message and path", () => {
    fc.assert(
      fc.property(
        value,
        fc.constantFrom<NumberType>("int", "float", "fraction"),
        fc.array(fc.oneof(text, fc.nat({ max: 9 })), { maxLength: 3 }),
        (data, numberType, path) => {
          expect(outcome(() => readAxisValue(data, numberType, path))).toEqual(
            outcome(() => definedReadAxisValue(data, numberType, path)),
          );
        },
      ),
      { numRuns: 5000 },
    );
  });
});

describe("fromFloat", () => {
  const same = (value: number) => {
    const { numerator, denominator } = fromFloat(value);
    const defined = definedFromFloat(value);
    expect([numerator, denominator]).toEqual([defined.numerator, defined.denominator]);
  };

  it("gives every 64-bit pattern's value as the definition did", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 2n ** 64n - 1n }), (bits) => {
        const view = new DataView(new ArrayBuffer(8));
        view.setBigUint64(0, bits);
        same(view.getFloat64(0));
      }),
      { numRuns: 5000 },
    );
  });

  it("gives every double's value as the definition did, subnormals and zeros among them", () => {
    fc.assert(
      fc.property(fc.double(), (value) => same(value)),
      { numRuns: 5000 },
    );
    for (const value of [0, -0, 5e-324, -5e-324, 2 ** -1022, Number.MAX_VALUE, 1, 0.1, 2 ** 53]) {
      same(value);
    }
  });
});

describe("orderedChildren", () => {
  const timelines = allFixtures.flatMap(({ name, text: source }) => {
    const all: [string, TimelineManifest][] = [];
    const walk = (timeline: TimelineManifest) => {
      all.push([`${name}: ${timeline.id}`, timeline]);
      for (const child of timeline.children) walk(child);
    };
    for (const root of loadText(source, name).timelines) walk(root);
    return all;
  });

  it("orders every timeline's children of every fixture as the definition did, once per timeline", () => {
    for (const [, timeline] of timelines) {
      const ordered = orderedChildren(timeline);
      expect(ordered).toEqual(definedOrderedChildren(timeline));
      expect(orderedChildren(timeline)).toBe(ordered);
    }
  });
});
