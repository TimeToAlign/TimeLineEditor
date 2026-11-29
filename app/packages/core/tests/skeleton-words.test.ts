/** A skeleton's levels and unit; derived in `README.md` ("A skeleton's levels and unit"). */

import { describe, expect, it } from "vitest";
import { apply } from "../src/commands/apply.ts";
import { isCommandError } from "../src/errors.ts";
import {
  countedValue,
  namedByLevel,
  skeletonWords,
  uncountedValue,
} from "../src/manifest/editionLevels.ts";
import type { Manifest, TimelineManifest } from "../src/manifest/types.ts";
import { Rational } from "../src/number/rational.ts";
import { fromFloat } from "../src/number/real.ts";
import { createIdMinter } from "../src/workspace/ids.ts";
import type { View } from "../src/workspace/view.ts";
import { A, at, block, changed, viewOf } from "./support.ts";

/** A child in `ordinals` of `[n, d]` length at `[n, d]` offset. */
const item = (
  id: string,
  name: string,
  offset: readonly [number, number],
  length: readonly [number, number],
  children: readonly object[] = [],
) => ({ id, name, unit: "ordinals", number_type: "fraction", offset, length, children });

const BOOK = {
  id: "book",
  name: "Book",
  unit: "ordinals",
  number_type: "fraction",
  length: [3, 1],
  meta: { skeleton: ["part", "page", "accolade", "measure"] },
  children: [
    item("front", "Vorrede", [0, 1], [1, 1], [item("front_p1", "I", [0, 1], [1, 1])]),
    item(
      "chorales",
      "Choräle",
      [1, 1],
      [2, 1],
      [
        item(
          "p129",
          "129",
          [0, 1],
          [1, 1],
          [
            item(
              "p129_a1",
              "1",
              [0, 1],
              [1, 2],
              [item("m12", "12", [0, 1], [1, 4]), item("m13", "13", [1, 4], [1, 4])],
            ),
            item("p129_a2", "2", [1, 2], [1, 2], [item("m14", "14", [0, 1], [1, 2])]),
          ],
        ),
        item("p130", "130", [1, 1], [1, 1]),
      ],
    ),
  ],
};

const IDS = [
  "bare",
  "book",
  "front",
  "front_p1",
  "chorales",
  "p129",
  "p129_a1",
  "m12",
  "m13",
  "p129_a2",
  "m14",
  "p130",
] as const;

/** Block A of `bare.yaml` with the skeleton `book` added beside `bare`. */
const SKELETON: View = changed(viewOf([A, "bare.yaml"]), {
  type: "add",
  into: { block: A },
  timeline: BOOK,
});

/** `SKELETON` with `values` set on the timeline `id`. */
const withValues = (values: object, id: string): Manifest =>
  block(changed(SKELETON, { type: "set", changes: [{ target: at(id), values }] })).manifest;

/** `SKELETON` with `meta` of the root `id` set to `meta`. */
const withMeta = (meta: object, id = "book"): Manifest => withValues({ meta }, id);

/** `n/d` as a rational. */
const q = (n: bigint, d = 1n) => Rational.fromParts(n, d);

/**
 * Every timeline of `IDS` as `[id, [level, unit, item length]]`, the item
 * length as `n/d` text; `null` where it is in no skeleton.
 */
const wordsOf = (manifest: Manifest) =>
  IDS.map((id) => {
    const words = skeletonWords(manifest, id);
    return [
      id,
      words === null ? null : [words.level, words.unit, words.itemLength?.toString() ?? null],
    ];
  });

describe("a skeleton's levels and unit", () => {
  const manifest = block(SKELETON).manifest;

  it("reads each level at its depth, the unit from the first level whose items are all 1 long", () => {
    expect(wordsOf(manifest)).toEqual([
      ["bare", null],
      ["book", [null, "pages", null]],
      ["front", ["part", "pages", null]],
      ["front_p1", ["page", "pages", null]],
      ["chorales", ["part", "pages", null]],
      ["p129", ["page", "pages", null]],
      ["p129_a1", ["accolade", "accolades", "1/2"]],
      ["m12", ["measure", "measures", "1/4"]],
      ["m13", ["measure", "measures", "1/4"]],
      ["p129_a2", ["accolade", "accolades", "1/2"]],
      ["m14", ["measure", "measures", "1/2"]],
      ["p130", ["page", "pages", null]],
    ]);
    expect(skeletonWords(manifest, "nothing")).toBe(null);
    expect([
      namedByLevel("129", skeletonWords(manifest, "p129")),
      namedByLevel("Book", skeletonWords(manifest, "book")),
      namedByLevel("bare", skeletonWords(manifest, "bare")),
    ]).toEqual(["page 129", "Book", "bare"]);
  });

  it("names no level below a shorter list, keeping the unit", () => {
    expect(wordsOf(withMeta({ skeleton: ["part", "page"] })).slice(1)).toEqual([
      ["book", [null, "pages", null]],
      ["front", ["part", "pages", null]],
      ["front_p1", ["page", "pages", null]],
      ["chorales", ["part", "pages", null]],
      ["p129", ["page", "pages", null]],
      ["p129_a1", [null, "pages", null]],
      ["m12", [null, "pages", null]],
      ["m13", [null, "pages", null]],
      ["p129_a2", [null, "pages", null]],
      ["m14", [null, "pages", null]],
      ["p130", ["page", "pages", null]],
    ]);
  });

  it("counts ordinals where no level's items are all 1 long", () => {
    const words = withMeta({ skeleton: ["part"] });
    expect([skeletonWords(words, "front"), skeletonWords(words, "p129")]).toEqual([
      { level: "part", unit: "ordinals", itemLength: null },
      { level: null, unit: "ordinals", itemLength: null },
    ]);
    expect(IDS.map((id) => skeletonWords(words, id)?.itemLength ?? null)).toEqual(
      IDS.map(() => null),
    );
  });

  it("counts pages on a lower level's timeline of unknown or zero length", () => {
    const unknown = withValues({ length: null }, "p129_a1");
    expect(wordsOf(unknown).slice(6, 9)).toEqual([
      ["p129_a1", ["accolade", "pages", null]],
      ["m12", ["measure", "measures", "1/4"]],
      ["m13", ["measure", "measures", "1/4"]],
    ]);
    expect(skeletonWords(withValues({ length: [0, 1] }, "m14"), "m14")).toEqual({
      level: "measure",
      unit: "pages",
      itemLength: null,
    });
  });

  it("divides a value by the item length in its number type, keeping it where there is none", () => {
    expect([
      countedValue(q(1n, 8n), "fraction", q(1n, 2n)),
      countedValue(q(3n, 8n), "fraction", q(1n, 2n)),
      countedValue(q(1n, 8n), "fraction", q(1n, 4n)),
      countedValue(q(5n, 8n), "fraction", null),
      countedValue(3n, "int", null),
      countedValue(0.375, "float", 0.5),
      countedValue(0.07, "float", 0.1),
      countedValue(0.30000000000000004, "float", 0.1),
      countedValue(0.07, "float", null),
    ]).toEqual([
      { value: q(1n, 4n), numberType: "fraction" },
      { value: q(3n, 4n), numberType: "fraction" },
      { value: q(1n, 2n), numberType: "fraction" },
      { value: q(5n, 8n), numberType: "fraction" },
      { value: 3n, numberType: "int" },
      { value: 0.75, numberType: "float" },
      { value: 0.7000000000000001, numberType: "float" },
      { value: 3.0000000000000004, numberType: "float" },
      { value: 0.07, numberType: "float" },
    ]);
  });

  it("multiplies a typed count back by the item length in its number type", () => {
    const beyond = uncountedValue(q(10n ** 400n), "float", 0.1);
    expect([
      uncountedValue(q(3n, 4n), "fraction", q(1n, 2n)),
      uncountedValue(q(5n, 8n), "fraction", null),
      uncountedValue(q(7n, 10n), "float", 0.1),
      uncountedValue(q(1n, 2n), "float", 0.5),
      uncountedValue(q(7n, 10n), "float", null),
      beyond instanceof Rational ? beyond : [beyond.code, beyond.message],
    ]).toEqual([
      q(3n, 8n),
      q(5n, 8n),
      fromFloat(0.06999999999999999),
      q(1n, 4n),
      q(7n, 10n),
      ["invalid_value", `${q(10n ** 400n)} items of 0.1 lie beyond every float`],
    ]);
  });

  it("keeps a float skeleton's item length as its axis stores it, and admits no int skeleton", () => {
    const float = (id: string, offset: number, length: number, children: object[] = []) => ({
      id,
      unit: "ordinals",
      number_type: "float",
      offset,
      length,
      children,
    });
    const floats = changed(viewOf([A, "bare.yaml"]), {
      type: "add",
      into: { block: A },
      timeline: {
        ...float("fbook", 0, 2.0, [float("fp1", 0.0, 1.0, [float("fa1", 0.0, 0.1)])]),
        meta: { skeleton: ["page", "accolade"] },
      },
    });
    expect(skeletonWords(block(floats).manifest, "fa1")).toEqual({
      level: "accolade",
      unit: "accolades",
      itemLength: 0.1,
    });
    const ints = apply(
      viewOf([A, "bare.yaml"]),
      {
        type: "add",
        into: { block: A },
        timeline: { ...BOOK, number_type: "int", length: 3, children: [] },
      },
      createIdMinter(),
    );
    expect(isCommandError(ints) ? [ints.code, ints.message] : ints).toEqual([
      "schema_violation",
      "'int' is not one of ['float', 'fraction']",
    ]);
  });

  it.each([
    ["no list", {}, "book"],
    ["a string", { skeleton: "part" }, "book"],
    ["an empty list", { skeleton: [] }, "book"],
    ["an empty name", { skeleton: ["part", ""] }, "book"],
    ["a number", { skeleton: ["part", 3] }, "book"],
    ["a root in quarters", { skeleton: ["page"] }, "bare"],
  ])("names nothing for %s", (_, meta, id) => {
    const stated = withMeta(meta, id);
    const ids = id === "bare" ? ["bare"] : IDS.slice(1);
    expect(ids.map((one) => skeletonWords(stated, one))).toEqual(ids.map(() => null));
  });
});

/** `timeline` and its tree copied, a getter on each `children` counting its reads in `reads`. */
function counted<T extends TimelineManifest>(timeline: T, reads: { count: number }): T {
  const children = timeline.children.map((child) => counted(child, reads));
  const copy = { ...timeline };
  Object.defineProperty(copy, "children", {
    get() {
      reads.count += 1;
      return children;
    },
    enumerable: true,
  });
  return copy;
}

describe("a skeleton's levels, found", () => {
  it("once per root object", () => {
    const reads = { count: 0 };
    const plain = block(SKELETON).manifest;
    const manifest = { ...plain, timelines: plain.timelines.map((root) => counted(root, reads)) };
    const ask = (asked: Manifest) => {
      for (const id of [...IDS, "nothing"]) skeletonWords(asked, id);
    };
    ask(manifest);
    expect(reads.count).toBe(23);
    ask(manifest);
    expect(reads.count).toBe(23);
    ask({ ...manifest });
    expect(reads.count).toBe(35);
  });
});
