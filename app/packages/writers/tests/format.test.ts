import { fromFloat } from "@timetoalign/tilie-core/numbers";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { formatNumber } from "../src/index.ts";

/** The definition: the double's exact value rounded half to even to 1/10000, over BigInt. */
function definedFormat(value: number): string {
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

/** The double one unit in the last place beside `value`, towards `direction`'s sign. */
function beside(value: number, direction: 1 | -1): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const away = (value > 0 || Object.is(value, 0)) === direction > 0;
  view.setBigUint64(0, away ? bits + 1n : bits - 1n);
  return view.getFloat64(0);
}

describe("formatNumber", () => {
  it("rounds an exact tie to the even multiple of 1/10000", () => {
    expect(formatNumber(0.03125)).toBe("0.0312");
    expect(formatNumber(0.09375)).toBe("0.0938");
    expect(formatNumber(-0.03125)).toBe("-0.0312");
  });

  it("rounds the double's exact value, not its decimal spelling, near a tie", () => {
    expect(formatNumber(100.00495)).toBe("100.0049");
    expect(formatNumber(100.00705)).toBe("100.0071");
    expect(formatNumber(-100.00495)).toBe("-100.0049");
    expect(formatNumber(1.00005)).toBe("1.0001");
  });

  it("rounds exact dyadic values to the nearest multiple", () => {
    expect(formatNumber(41.5771484375)).toBe("41.5771");
    expect(formatNumber(14.40234375)).toBe("14.4023");
  });

  it("writes integers, zero and large values without exponent", () => {
    expect(formatNumber(3)).toBe("3");
    expect(formatNumber(0.5)).toBe("0.5");
    expect(formatNumber(-0.00001)).toBe("0");
    expect(formatNumber(-0)).toBe("0");
    expect(formatNumber(1e21)).toBe("1000000000000000000000");
  });

  it("writes every double as the definition does", () => {
    const same = (value: number): void => {
      expect(formatNumber(value)).toBe(definedFormat(value));
    };
    fc.assert(fc.property(fc.double({ noNaN: true, noDefaultInfinity: true }), same), {
      numRuns: 20000,
    });
    const odd = fc.integer({ min: -(2 ** 44), max: 2 ** 44 }).map((n) => 2 * n + 1);
    fc.assert(
      fc.property(odd, fc.constantFrom<1 | -1>(1, -1), (n, direction) => {
        // An odd multiple of 1/32 is a tie; one ulp beside it is none.
        same(n / 32);
        same(beside(n / 32, direction));
      }),
      { numRuns: 20000 },
    );
    fc.assert(
      fc.property(fc.integer({ min: -(10 ** 12), max: 10 ** 12 }), (n) => {
        same(n / 10000);
      }),
      { numRuns: 20000 },
    );
    fc.assert(
      fc.property(
        fc.double({ min: 1e21, max: Number.MAX_VALUE, noNaN: true }),
        fc.boolean(),
        (value, negative) => {
          same(negative ? -value : value);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it("refuses a non-finite value", () => {
    expect(() => formatNumber(Number.NaN)).toThrow(RangeError);
    expect(() => formatNumber(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
