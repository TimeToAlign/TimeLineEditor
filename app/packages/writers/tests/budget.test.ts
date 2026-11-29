/**
 * The writers' timing budget: `formatNumber`, which writes every number of
 * every drawn element's attributes, of 10^5 doubles. Derived in `README.md`
 * ("Budget"); run alone (`vitest.budget.config.ts`), never in the default run.
 */

import { describe, expect, it } from "vitest";
import { formatNumber } from "../src/index.ts";

/** The doubles formatted. */
const COUNT = 100_000;
/** The budget of formatting them all, in milliseconds. */
const FORMAT_MS = 50;

/**
 * `COUNT` doubles in [0, 1000), as a drawing's coordinates lie: the
 * multiplicative hash of `k` scaled there (a full mantissa each), and in its
 * place for every 32nd `k = 32j` the odd multiple `(2j + 1)/32`, a tie
 * `formatNumber` moves to its even neighbour.
 */
const doubles = Array.from({ length: COUNT }, (_, k) =>
  k % 32 === 0 ? (2 * (k / 32) + 1) / 32 : ((Math.imul(k, 2654435761) >>> 0) / 2 ** 32) * 1000,
);

/** Whether `value` is a tie of the format: an odd multiple of 1/32. */
const isTie = (value: number) => Number.isInteger(value * 32) && (value * 32) % 2 !== 0;

describe("budget", () => {
  it(`formats ${COUNT} doubles within ${FORMAT_MS} ms`, () => {
    // The input is what the derivation says: all in [0, 1000), 3,125 of them ties.
    expect(doubles.every((value) => value >= 0 && value < 1000)).toBe(true);
    expect(doubles.filter(isTie)).toHaveLength(COUNT / 32);
    let written = 0;
    const run = () => {
      written = 0;
      for (const value of doubles) written += formatNumber(value).length;
    };
    run();
    let best = Number.POSITIVE_INFINITY;
    for (let n = 0; n < 5; n += 1) {
      const start = performance.now();
      run();
      best = Math.min(best, performance.now() - start);
    }
    console.info(`formatNumber of ${COUNT} doubles: ${best.toFixed(2)} ms, ${written} characters`);
    expect(best, `formatting took ${best} ms`).toBeLessThanOrEqual(FORMAT_MS);
  });
});
