/**
 * Which members a timestamp crosses, found through the span index; the
 * strategy is `README.md`'s ("The members a position crosses, by their
 * spans").
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CrossSectionMember, CrossSectionSpec, TimelineAxis } from "../src/maps/timestamp.ts";
import {
  crossingCandidates,
  nearestDouble,
  shiftedMembers,
  spanEnd,
  timestampAt,
} from "../src/maps/timestamp.ts";
import { Rational } from "../src/number/rational.ts";
import type { Real } from "../src/number/real.ts";
import { compareReal, toFloat, toRational } from "../src/number/real.ts";

const q = (n: bigint | number, d: bigint | number = 1n) => Rational.fromParts(BigInt(n), BigInt(d));
const ZERO = q(0);
const RUNS = 3000;

/** A timeline axis of quarters as fractions, without maps. */
const axisNamed = (timeline: string, length: Real | null): TimelineAxis => ({
  timeline,
  name: timeline,
  unit: "quarters",
  numberType: "fraction",
  length,
  maps: [],
});

/**
 * The definition the span index replaced, kept as the oracle: a member is
 * crossed where its own coordinate `(position − offset) × scale` lies on
 * `[0, bound]`, `bound` its length, else its reach, else unbounded above.
 */
function oracleCrosses(member: CrossSectionMember, position: Rational): boolean {
  const shifted = position.subtract(toRational(member.offset));
  const own = member.scale === undefined ? shifted : shifted.multiply(toRational(member.scale));
  const bound = member.length ?? member.reach ?? null;
  return own.numerator >= 0n && (bound === null || compareReal(own, bound) <= 0);
}

/** The timelines of the timestamp at `position` as the definition lists them: the anchor, then each member crossed. */
const oracleTimelines = (spec: CrossSectionSpec, position: Rational): string[] => [
  spec.anchor.timeline,
  ...spec.members.filter((member) => oracleCrosses(member, position)).map((m) => m.timeline),
];

/** Rationals over a wide range of magnitudes: small fractions, near 2^53, far beyond the doubles' range and below the normal doubles. */
const rational: fc.Arbitrary<Rational> = fc.oneof(
  fc
    .tuple(fc.integer({ min: -2000, max: 2000 }), fc.integer({ min: 1, max: 64 }))
    .map(([n, d]) => q(n, d)),
  fc
    .tuple(fc.bigInt({ min: -(2n ** 60n), max: 2n ** 60n }), fc.bigInt({ min: 1n, max: 2n ** 60n }))
    .map(([n, d]) => q(n, d)),
  fc
    .tuple(fc.bigInt({ min: -(2n ** 1100n), max: 2n ** 1100n }), fc.integer({ min: 0, max: 1200 }))
    .map(([n, shift]) => q(n, 1n << BigInt(shift))),
  fc
    .tuple(fc.bigInt({ min: 1n, max: 2n ** 20n }), fc.integer({ min: 1000, max: 1100 }))
    .map(([n, shift]) => q(n, 1n << BigInt(shift))),
);

/** A `Real`: an exact value, or a finite double. */
const real: fc.Arbitrary<Real> = fc.oneof(
  rational,
  fc.double({ noNaN: true, noDefaultInfinity: true }),
);

/** A member of random offset, length (or unknown with or without a reach) and scale (absent, positive, zero, negative, tiny). */
const member: fc.Arbitrary<CrossSectionMember> = fc
  .record({
    offset: real,
    length: fc.option(real, { nil: null }),
    reach: fc.option(real, { nil: undefined }),
    scale: fc.option(
      fc.oneof(
        rational.filter((value) => value.numerator > 0n),
        rational,
        fc.constant(ZERO),
        fc.double({ noNaN: true, noDefaultInfinity: true }),
      ),
      { nil: undefined },
    ),
  })
  .map(({ offset, length, reach, scale }) => ({
    ...axisNamed("member", length),
    offset,
    ...(reach === undefined ? {} : { reach }),
    ...(scale === undefined ? {} : { scale }),
  }));

/** Each member's own boundaries on the anchor's axis, exact, where a scale gives them: where the index is tested hardest. */
function boundariesOf(member: CrossSectionMember): Rational[] {
  const offset = toRational(member.offset);
  const scale = member.scale === undefined ? q(1) : toRational(member.scale);
  const bound = member.length ?? member.reach ?? null;
  if (scale.numerator === 0n || bound === null) return [offset];
  return [offset, toRational(bound).divide(scale).add(offset)];
}

describe("the double nearest to an exact value", () => {
  it("equals toFloat for every rational", () => {
    fc.assert(fc.property(rational, (value) => Object.is(nearestDouble(value), toFloat(value))));
  });

  it("equals toFloat at the edge of the fast path", () => {
    for (const n of [2n ** 53n - 1n, 2n ** 53n, 2n ** 53n + 1n, -(2n ** 53n), -(2n ** 53n) - 1n]) {
      for (const d of [1n, 3n, 2n ** 53n - 1n, 2n ** 53n, 2n ** 53n + 1n]) {
        expect(nearestDouble(q(n, d))).toBe(toFloat(q(n, d)));
      }
    }
  });
});

describe("a span's end as a double", () => {
  it("bounds the double nearest to the exact end from above, or says that no double does", () => {
    fc.assert(
      fc.property(rational, rational, rational, (offset, length, scale) => {
        const [o, l, s] = [offset, length, scale].map(nearestDouble) as [number, number, number];
        const end = spanEnd(o, l, s);
        if (!(s >= 2 ** -1022 && s < Number.POSITIVE_INFINITY)) return end === null;
        // Null only where the double sum is no number or negative infinity.
        if (end === null) return !(o + Math.max(l, 2 ** -1022) / s > Number.NEGATIVE_INFINITY);
        return nearestDouble(length.divide(scale).add(offset)) <= end;
      }),
      { numRuns: RUNS },
    );
  }, 120_000);

  it("refuses a scale that is no finite normal positive double", () => {
    const scales = [0, -1, 2 ** -1023, Number.MIN_VALUE, Number.NaN, Number.POSITIVE_INFINITY];
    expect(scales.map((s) => spanEnd(0, 1, s))).toEqual([null, null, null, null, null, null]);
  });
});

describe("the members a position crosses", () => {
  it("are those the definition crosses, on random members and positions", () => {
    fc.assert(
      fc.property(
        fc.array(member, { maxLength: 24 }),
        fc.array(rational, { maxLength: 6 }),
        (drawn, extra) => {
          const members = drawn.map((each, at) => ({ ...each, timeline: `member_${at}` }));
          const spec: CrossSectionSpec = {
            block: "0000000000",
            granularity: { denominator: 2520, decimals: 3 },
            anchor: axisNamed("anchor", null),
            members,
          };
          const positions = [...extra, ...members.flatMap(boundariesOf)];
          for (const position of positions) {
            const crossed = members.flatMap((each, at) =>
              oracleCrosses(each, position) ? [at] : [],
            );
            const candidates = crossingCandidates(members, position);
            // Every crossed member is a candidate, and the candidates are ascending and distinct.
            expect(crossed.filter((at) => !candidates.includes(at))).toEqual([]);
            expect(candidates).toEqual([...new Set(candidates)].sort((l, r) => l - r));
            const listed = timestampAt(spec, position).parts.map((part) => part.timeline);
            expect(listed).toEqual(oracleTimelines(spec, position));
          }
        },
      ),
      { numRuns: 100 },
    );
  }, 60_000);
});

/**
 * A skeleton's whole-card cross-section: an anchor root of `parts × pages ×
 * accolades × measures` measures of one quarter each, its parts, pages,
 * accolades and measures as members, contiguous, in traversal order.
 */
function skeleton(parts: number, pages: number, accolades: number, measures: number) {
  const members: CrossSectionMember[] = [];
  const add = (timeline: string, offset: number, length: number) =>
    members.push({ ...axisNamed(timeline, q(length)), offset: q(offset) });
  const accolade = measures;
  const page = accolades * accolade;
  const part = pages * page;
  for (let p = 0; p < parts; p += 1) {
    add(`part_${p}`, p * part, part);
    for (let g = 0; g < pages; g += 1) {
      const pageStart = p * part + g * page;
      add(`page_${p}_${g}`, pageStart, page);
      for (let a = 0; a < accolades; a += 1) {
        const start = pageStart + a * accolade;
        add(`accolade_${p}_${g}_${a}`, start, accolade);
        for (let m = 0; m < measures; m += 1) add(`measure_${p}_${g}_${a}_${m}`, start + m, 1);
      }
    }
  }
  const spec: CrossSectionSpec = {
    block: "0000000000",
    granularity: { denominator: 2520, decimals: 3 },
    anchor: axisNamed("root", q(parts * part)),
    members,
  };
  return { spec, measures: parts * part, accolade, page, part };
}

describe("a position on a skeleton of 5,000 members", () => {
  // 2 parts × 20 pages × 4 accolades × 30 measures: 2 + 40 + 160 + 4,800 = 5,002 members.
  const { spec, measures, accolade, page, part } = skeleton(2, 20, 4, 30);

  it("holds 5,002 members", () => {
    expect(spec.members).toHaveLength(5002);
  });

  it("is checked exactly on the members whose span holds it alone", () => {
    for (let m = 0; m < measures; m += 1) {
      // Inside a measure: its part, page, accolade and the measure.
      expect(crossingCandidates(spec.members, q(2 * m + 1, 2))).toHaveLength(4);
      // At a measure's start: the measure and the one before share it; where an accolade, page
      // or part starts, the one before it shares it too.
      const before = m === 0 ? 0 : 1;
      const shared =
        before *
        (1 + (m % accolade === 0 ? 1 : 0) + (m % page === 0 ? 1 : 0) + (m % part === 0 ? 1 : 0));
      expect(crossingCandidates(spec.members, q(m))).toHaveLength(4 + shared);
    }
    // The root's end: the last part, page, accolade and measure.
    expect(crossingCandidates(spec.members, q(measures))).toHaveLength(4);
    // Outside the root: none.
    expect(crossingCandidates(spec.members, q(-1, 7))).toHaveLength(0);
    expect(crossingCandidates(spec.members, q(measures * 7 + 1, 7))).toHaveLength(0);
  });

  it("crosses what the definition crosses at every quarter of the first accolade and of the accolades meeting at the parts' seam, and at every 389th quarter", () => {
    const quarters = new Set<number>();
    for (let k = 0; k <= 4 * accolade; k += 1) quarters.add(k);
    for (let k = 4 * (part - accolade); k <= 4 * (part + accolade); k += 1) quarters.add(k);
    for (let k = 0; k <= 4 * measures; k += 389) quarters.add(k);
    quarters.add(4 * measures);
    for (const k of quarters) {
      const position = q(k, 4);
      expect(timestampAt(spec, position).parts.map((part) => part.timeline)).toEqual(
        oracleTimelines(spec, position),
      );
    }
  }, 60_000);
});

/** The definition of `shiftedMembers`, kept as the oracle: `base` but `own`, each offset less `zero`, then `rest`. */
const oracleShifted = (
  base: readonly CrossSectionMember[],
  zero: Rational,
  own: number,
  rest: readonly CrossSectionMember[],
): CrossSectionMember[] => [
  ...base.flatMap((each, at) =>
    at === own ? [] : [{ ...each, offset: toRational(each.offset).subtract(zero) }],
  ),
  ...rest,
];

describe("the members of an anchor shifted from a common axis", () => {
  it("equal the definition and are crossed as it crosses them, on random members, anchors and positions", () => {
    fc.assert(
      fc.property(
        fc.array(member, { minLength: 1, maxLength: 24 }),
        fc.array(member, { maxLength: 3 }),
        fc.integer({ min: -1, max: 24 }),
        rational,
        fc.array(rational, { maxLength: 6 }),
        (drawn, extra, chosen, shift, positions) => {
          const base = drawn.map((each, at) => ({ ...each, timeline: `member_${at}` }));
          const rest = extra.map((each, at) => ({ ...each, timeline: `ancestor_${at}` }));
          // The anchor: one of `base` (its zero its offset there), or none (zero `shift`).
          const own = chosen < base.length ? chosen : -1;
          const anchor = base[own];
          const zero = anchor === undefined ? shift : toRational(anchor.offset);
          const members = shiftedMembers(base, zero, own, rest);
          const expected = oracleShifted(base, zero, own, rest);
          expect(members).toEqual(expected);
          const spec: CrossSectionSpec = {
            block: "0000000000",
            granularity: { denominator: 2520, decimals: 3 },
            anchor: axisNamed("anchor", null),
            members,
          };
          for (const position of [...positions, ...expected.flatMap(boundariesOf)]) {
            const crossed = expected.flatMap((each, at) =>
              oracleCrosses(each, position) ? [at] : [],
            );
            const candidates = crossingCandidates(members, position);
            expect(crossed.filter((at) => !candidates.includes(at))).toEqual([]);
            expect(candidates).toEqual([...new Set(candidates)].sort((l, r) => l - r));
            expect(timestampAt(spec, position).parts.map((part) => part.timeline)).toEqual(
              oracleTimelines(spec, position),
            );
          }
        },
      ),
      { numRuns: 200 },
    );
  }, 120_000);

  it("read a skeleton's card through one index for every anchor, checking the members holding a position alone", () => {
    // The members on the root's axis, the root itself first at its zero 0.
    const { spec, measures, accolade } = skeleton(2, 20, 4, 30);
    const base = [{ ...spec.anchor, offset: q(0) }, ...spec.members];
    // Each anchor: the root (index 0), the first part, a page, an accolade and a measure.
    for (const own of [0, 1, 2, 3, 4, base.length - 1]) {
      const anchor = base[own] as CrossSectionMember;
      const zero = toRational(anchor.offset);
      const members = shiftedMembers(base, zero, own);
      expect(members).toHaveLength(5002);
      const shifted: CrossSectionSpec = { ...spec, anchor, members };
      // `3/2` on the root's axis lies inside the first accolade's second measure: the root, the
      // first part, page and accolade and that measure hold it, less the anchor where it is one of
      // them (the root, the part, the page, the accolade: indices 0 to 3; the first measure, at 4,
      // and the last are not).
      const inside = q(3, 2).subtract(zero);
      expect(crossingCandidates(members, inside)).toHaveLength(own <= 3 ? 4 : 5);
      for (const k of [0, 1, 4 * accolade, 4 * measures - 1, 4 * measures]) {
        const position = q(k, 4).subtract(zero);
        expect(timestampAt(shifted, position).parts.map((part) => part.timeline)).toEqual(
          oracleTimelines(shifted, position),
        );
      }
    }
  });
});
