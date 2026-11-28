/** A skeleton's levels and unit; derived in `README.md` ("A skeleton's levels and unit"). */

import { describe, expect, it } from "vitest";
import { namedByLevel, skeletonWords } from "../src/manifest/editionLevels.ts";
import type { Manifest, TimelineManifest } from "../src/manifest/types.ts";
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

/** `SKELETON` with `meta` of the root `id` set to `meta`. */
const withMeta = (meta: object, id = "book"): Manifest =>
  block(changed(SKELETON, { type: "set", changes: [{ target: at(id), values: { meta } }] }))
    .manifest;

/** Every timeline of `IDS` as `[id, level, unit]`, `null` where it is in no skeleton. */
const wordsOf = (manifest: Manifest) =>
  IDS.map((id) => {
    const words = skeletonWords(manifest, id);
    return [id, words === null ? null : [words.level, words.unit]];
  });

describe("a skeleton's levels and unit", () => {
  const manifest = block(SKELETON).manifest;

  it("reads each level at its depth, the unit from the first level whose items are all 1 long", () => {
    expect(wordsOf(manifest)).toEqual([
      ["bare", null],
      ["book", [null, "pages"]],
      ["front", ["part", "pages"]],
      ["front_p1", ["page", "pages"]],
      ["chorales", ["part", "pages"]],
      ["p129", ["page", "pages"]],
      ["p129_a1", ["accolade", "pages"]],
      ["m12", ["measure", "pages"]],
      ["m13", ["measure", "pages"]],
      ["p129_a2", ["accolade", "pages"]],
      ["m14", ["measure", "pages"]],
      ["p130", ["page", "pages"]],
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
      ["book", [null, "pages"]],
      ["front", ["part", "pages"]],
      ["front_p1", ["page", "pages"]],
      ["chorales", ["part", "pages"]],
      ["p129", ["page", "pages"]],
      ["p129_a1", [null, "pages"]],
      ["m12", [null, "pages"]],
      ["m13", [null, "pages"]],
      ["p129_a2", [null, "pages"]],
      ["m14", [null, "pages"]],
      ["p130", ["page", "pages"]],
    ]);
  });

  it("counts ordinals where no level's items are all 1 long", () => {
    const words = withMeta({ skeleton: ["part"] });
    expect([skeletonWords(words, "front"), skeletonWords(words, "p129")]).toEqual([
      { level: "part", unit: "ordinals" },
      { level: null, unit: "ordinals" },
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
