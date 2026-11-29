/** The synthetic edition skeleton the budgets read (`skeleton.ts`); derived in `README.md`. */

import { beforeAll, describe, expect, it } from "vitest";
import { isLoadError } from "../src/errors.ts";
import { loadManifest, manifestWarnings, unknownKeys } from "../src/manifest/io.ts";
import type { Manifest, TimelineManifest } from "../src/manifest/types.ts";
import { Rational } from "../src/number/rational.ts";
import {
  SKELETON,
  SKELETON_PAGES,
  SKELETON_ROOT,
  SKELETON_TIMELINES,
  skeletonManifest,
  skeletonPages,
  skeletonText,
} from "./skeleton.ts";

function loaded(): Manifest {
  const manifest = loadManifest(skeletonText());
  if (isLoadError(manifest)) throw new Error(JSON.stringify(manifest.problems));
  return manifest;
}

/** The timelines of each level below `timeline`, from its children down. */
function levels(timeline: TimelineManifest): TimelineManifest[][] {
  const below: TimelineManifest[][] = [];
  let at: readonly TimelineManifest[] = timeline.children;
  while (at.length > 0) {
    below.push([...at]);
    at = at.flatMap((child) => child.children);
  }
  return below;
}

/** `value`, a Fraction `[numerator, denominator]` as every skeleton coordinate is, exactly. */
function exact(value: unknown): Rational {
  if (!Array.isArray(value) || value.length !== 2) throw new Error(`${value} is no Fraction`);
  const [numerator, denominator] = value as [number, number];
  return Rational.fromParts(BigInt(numerator), BigInt(denominator));
}

/** `value` exactly, as text (`n/d`), to compare and collect. */
const textOf = (value: unknown): string => exact(value).toString();

describe("the edition skeleton", () => {
  // Read once: a read of 4,960 timelines takes a second or more on a busy machine.
  let manifest: Manifest;
  beforeAll(() => {
    manifest = loaded();
  }, 60_000);

  it("is a manifest the schema reads without warnings or unknown keys, the same on each call", {
    timeout: 30_000,
  }, () => {
    expect(manifestWarnings(manifest)).toEqual([]);
    expect(unknownKeys(manifest)).toEqual([]);
    expect(skeletonManifest()).toEqual(skeletonManifest());
    expect(skeletonManifest()).not.toBe(skeletonManifest());
  });

  it("holds its counts on its four levels, its pages in their order", () => {
    const [root] = manifest.timelines;
    if (root === undefined) throw new Error("no root");
    expect(root.id).toBe(SKELETON_ROOT);
    expect(root.meta).toEqual({ skeleton: ["part", "page", "accolade", "measure"] });
    expect(exact(root.length).equals(Rational.fromParts(BigInt(SKELETON_PAGES), 1n))).toBe(true);
    const [parts = [], pages = [], accolades = [], measures = []] = levels(root);
    expect(parts.map((part) => part.children.length)).toEqual([...SKELETON.parts]);
    expect(pages.map((page) => page.id)).toEqual(skeletonPages());
    expect(pages.filter((page) => page.children.length > 0)).toHaveLength(SKELETON.accoladePages);
    expect(accolades).toHaveLength(SKELETON.accolades);
    expect(measures).toHaveLength(SKELETON.measures);
    expect(1 + parts.length + pages.length + accolades.length + measures.length).toBe(
      SKELETON_TIMELINES,
    );
    // 560 accolades on 142 pages: 134 pages of 4 and 8 of 3; 4,238 measures: 7 or 8 each.
    const perPage = pages.filter((page) => page.children.length > 0).map((p) => p.children.length);
    expect([perPage.filter((n) => n === 4).length, perPage.filter((n) => n === 3).length]).toEqual([
      134, 8,
    ]);
    const perAccolade = accolades.map((accolade) => accolade.children.length);
    expect([...new Set(perAccolade)].sort()).toEqual([7, 8]);
    // Every child fills its parent: lengths sum to the parent's, each starting where the last ends.
    for (const parent of [root, ...parts, ...pages, ...accolades]) {
      let end = Rational.fromParts(0n, 1n);
      for (const child of parent.children) {
        expect(exact(child.offset).toString()).toBe(end.toString());
        end = end.add(exact(child.length));
      }
      if (parent.children.length > 0) expect(end.toString()).toBe(textOf(parent.length));
    }
  });

  it("starts each of its regions on an accolade, with a section break there", () => {
    const [root] = manifest.timelines;
    if (root === undefined) throw new Error("no root");
    expect(root.regions).toHaveLength(SKELETON.regions);
    expect(root.flow_control).toHaveLength(SKELETON.regions);
    const starts = root.regions.map((region) => textOf(region.start));
    expect(root.flow_control.map((element) => element.role)).toEqual(
      Array(SKELETON.regions).fill("section_break"),
    );
    expect(root.flow_control.map((element) => textOf(element.coordinate))).toEqual(starts);
    // Each region ends where the next starts; the last at the end of the last page with accolades.
    expect(root.regions.map((region) => textOf(region.end))).toEqual([
      ...starts.slice(1),
      textOf([SKELETON.parts[0] + SKELETON.accoladePages, 1]),
    ]);
    const accoladeStarts = new Set(
      root.children.flatMap((part) =>
        part.children.flatMap((page) =>
          page.children.map((accolade) =>
            exact(part.offset).add(exact(page.offset)).add(exact(accolade.offset)).toString(),
          ),
        ),
      ),
    );
    expect(starts.every((start) => accoladeStarts.has(start))).toBe(true);
  });
});
