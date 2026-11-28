import { describe, expect, it } from "vitest";
import type { ElementAddress, Facet, Part } from "../src/manifest/address.ts";
import { contains } from "../src/manifest/contains.ts";
import { manifestElements } from "../src/manifest/elements.ts";
import { load } from "./support.ts";

const mixed = load("bundles/bundle_mixed.yaml");

/** The addresses of the manifest's enumeration that `container` contains, in its order. */
const containedBy = (container: string) =>
  manifestElements(mixed)
    .map((key) => key.address)
    .filter((address) => contains(mixed, container, address));

const id = (value: string, ...part: Part[]): ElementAddress =>
  part.length === 0 ? { id: value } : { id: value, part };
const band = (timeline: string, facet: Facet): ElementAddress => ({ id: timeline, facet });

/**
 * The five bands of the timeline `timeline`, each followed by what it holds: its maps; the
 * wedges and coordinate labels of its named timestamps `origin` and `length`, `stamps`, each
 * followed by its line where they are groupstamps (`lined`), then the secondary coordinates
 * `crossing`.
 */
const bands = (
  timeline: string,
  maps: readonly string[],
  stamps: readonly string[],
  lined = false,
  crossing: readonly ElementAddress[] = [],
) => [
  band(timeline, "children"),
  band(timeline, "conversion_maps"),
  ...maps.map((map) => id(map)),
  band(timeline, "markers"),
  ...stamps.flatMap((stamp) => [
    id(stamp),
    id(stamp, "coordinate"),
    ...(lined ? [id(stamp, "line")] : []),
  ]),
  ...crossing,
  band(timeline, "regions"),
  band(timeline, "flow_control"),
];

// The named timestamps `origin` and `length` of `excerpt`, groupstamps (a child member's), and
// of `page`.
const EXCERPT = ["timestamp_3", "timestamp_4"];
const PAGE = ["timestamp_5", "timestamp_6"];

/**
 * The maps `excerpt`'s conversion maps band holds: its own `cmap_6`, then `recording`'s `cmap_5`,
 * which it inherits; where `inherited` is false, only those contained where `cmap_5` is not,
 * `cmap_5` belonging to `recording`, which holds it.
 */
const excerptMaps = (inherited: boolean) => (inherited ? ["cmap_6", "cmap_5"] : ["cmap_6"]);

/** `excerpt` drawn as a child of `recording` in the ancestor card behind `group_2`. */
const excerptRow = (inherited: boolean) => [
  id("excerpt"),
  id("excerpt", "name"),
  ...bands("excerpt", excerptMaps(inherited), EXCERPT, true),
];

/**
 * The secondary coordinates of `excerpt`'s `origin` and `length` on `recording`, which spans
 * them (`excerpt` lies at 44100 for 88200 samples of 441000): wedge and coordinate label each,
 * held by `recording`'s markers band in the ancestor card and by its ancestor line in `excerpt`'s
 * card, and contained where `excerpt` is, their timestamps being `excerpt`'s. The same keys mark
 * them on `page`, whose card in `group_2`'s frame the groupstamps cross.
 */
const EXCERPT_ON_RECORDING = EXCERPT.flatMap((stamp) => [id(stamp), id(stamp, "coordinate")]);

/** `excerpt` in its own card, then the lines of its groupstamps across `group_2`'s frame. */
const excerptCard = (inherited: boolean) => [
  id("excerpt"),
  id("excerpt", "name"),
  ...bands("excerpt", excerptMaps(inherited), EXCERPT, true),
];
const EXCERPT_FRAME_LINES = EXCERPT.map((stamp) => id(stamp, "line"));

describe("contains", () => {
  it("holds a group's frame, title and what its members hold, never their ancestors", () => {
    expect(containedBy("group_2")).toEqual([
      ...excerptRow(false),
      ...EXCERPT_ON_RECORDING,
      id("group_2"),
      id("group_2", "name"),
      id("page", "card"),
      id("page"),
      id("page", "name"),
      ...bands("page", ["cmap_4"], PAGE, false, EXCERPT_ON_RECORDING),
      id("excerpt", "card"),
      ...EXCERPT_ON_RECORDING,
      ...excerptCard(false),
      ...EXCERPT_FRAME_LINES,
    ]);
    expect(contains(mixed, "group_1", id("group_2"))).toBe(false);
    expect(contains(mixed, "group_1", id("annotations", "card"))).toBe(false);
  });

  it("holds in a root everything of its descendants, its ancestor line included", () => {
    expect(containedBy("recording")).toEqual([
      id("recording", "card"),
      id("recording"),
      id("recording", "name"),
      band("recording", "children"),
      ...excerptRow(true),
      band("recording", "conversion_maps"),
      id("cmap_5"),
      band("recording", "markers"),
      ...EXCERPT_ON_RECORDING,
      band("recording", "regions"),
      band("recording", "flow_control"),
      ...EXCERPT_ON_RECORDING,
      id("excerpt", "card"),
      id("recording"),
      id("recording", "name"),
      ...EXCERPT_ON_RECORDING,
      // The one band of its ancestor line; `cmap_5` is drawn on `excerpt`'s line, inherited.
      band("recording", "regions"),
      ...excerptCard(true),
      ...EXCERPT_FRAME_LINES,
    ]);
  });

  it("leaves an ancestor line and the ancestor's own map outside a child, inherited or not", () => {
    expect(containedBy("excerpt")).toEqual([
      ...excerptRow(false),
      ...EXCERPT_ON_RECORDING,
      ...EXCERPT_ON_RECORDING,
      id("excerpt", "card"),
      ...EXCERPT_ON_RECORDING,
      ...excerptCard(false),
      ...EXCERPT_FRAME_LINES,
    ]);
    expect(contains(mixed, "excerpt", id("cmap_5"))).toBe(false);
    expect(contains(mixed, "recording", id("cmap_5"))).toBe(true);
    expect(contains(mixed, "excerpt", band("recording", "regions"))).toBe(false);
    expect(contains(mixed, "recording", band("recording", "regions"))).toBe(true);
  });

  it("gives an entry to the timeline holding it", () => {
    const map = load("map.yaml");
    expect(contains(map, "phrase", id("ticks"))).toBe(true);
    expect(contains(map, "phrase", id("tempo"))).toBe(false);
    expect(contains(map, "melody", id("tempo"))).toBe(true);
    expect(contains(map, "melody", id("ticks"))).toBe(true);
    expect(contains(map, "melody", id("phrase", "name"))).toBe(true);
    expect(contains(map, "melody", id("ticks", "label"))).toBe(true);
  });

  it("contains nothing in anything else, and nothing holds the title or an unknown address", () => {
    const map = load("map.yaml");
    for (const container of ["tempo", "nothing"]) {
      expect(contains(map, container, id(container))).toBe(false);
      expect(contains(map, container, id("melody"))).toBe(false);
    }
    for (const container of ["melody", "phrase"]) {
      expect(contains(map, container, { part: ["name"] })).toBe(false);
      expect(contains(map, container, {})).toBe(false);
      expect(contains(map, container, id("nothing"))).toBe(false);
    }
    expect(contains(mixed, "group_1", { part: ["name"] })).toBe(false);
  });
});
