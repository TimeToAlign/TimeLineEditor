import type { ElementAddress, Part } from "@timetoalign/tilie-core";
import { addressKey, cardAddress, idAddress, TITLE_ADDRESS } from "@timetoalign/tilie-core";
import { manifestElements } from "@timetoalign/tilie-core/drawing";
import { describe, expect, it, vi } from "vitest";
import { affectedBy, prepareAffected } from "../src/affected.ts";
import { A, blockIn, CHILD_MEMBER, groupNamed, load, MPM, numbersView } from "./support.ts";

vi.mock("@timetoalign/tilie-core/drawing", async (original) => {
  const module = await original<typeof import("@timetoalign/tilie-core/drawing")>();
  return { ...module, manifestElements: vi.fn(module.manifestElements) };
});

/** The calls of core's `manifestElements`, the one pass over a manifest's elements `affectedBy` makes. */
const listings = vi.mocked(manifestElements);

/** The group of corpus_mpm's score timelines, whose ID the loader mints. */
const MPM_SCORE = groupNamed(MPM, "score");

/** The element address of `id`, with the part words `words` when given. */
const at = (id: string, ...words: Part[]): ElementAddress =>
  words.length === 0 ? idAddress(id) : { id, part: words };

/** The named timestamps `ids`, each with its coordinate label, all they draw in these fixtures. */
const stamps = (...ids: string[]) => ids.flatMap((id) => [at(id), at(id, "coordinate")]);

/** `addresses` as a selection's element addresses, by their keys. */
const selected = (addresses: readonly ElementAddress[]) =>
  new Map(addresses.map((address) => [addressKey(address), address]));

/** The keys of `addresses`. */
const keysOf = (addresses: readonly ElementAddress[]) => new Set(addresses.map(addressKey));

describe("affectedBy", () => {
  it.each<[string, ElementAddress[], ElementAddress[]]>([
    ["nested", [at("clt_3")], [at("clt_2"), at("clt_2", "name")]],
    ["nested", [at("clt_2")], []],
    ["nested", [at("clt_3", "name")], [at("clt_3"), at("clt_2"), at("clt_2", "name")]],
    [
      "nested",
      [at("clt_1")],
      [
        at("clt_3"),
        at("clt_3", "name"),
        at("clt_2"),
        at("clt_2", "name"),
        ...stamps("timestamp_1", "timestamp_2"),
      ],
    ],
    [
      "nested",
      [at("clt_1", "name")],
      [
        cardAddress("clt_1"),
        at("clt_1"),
        at("clt_3"),
        at("clt_3", "name"),
        at("clt_2"),
        at("clt_2", "name"),
        ...stamps("timestamp_1", "timestamp_2"),
      ],
    ],
    ["map", [at("timestamp_1", "coordinate")], [at("timestamp_1")]],
    ["map", [at("phrase")], [at("ticks")]],
    ["map", [at("tempo")], []],
    ["with_region", [at("region_1", "label")], [at("region_1")]],
    ["nested", [], []],
  ])("%s with %j selected affects %j", (fixture, chosen, expected) => {
    expect(affectedBy(load(fixture), selected(chosen), null)).toEqual(keysOf(expected));
  });

  it.each<[string, string, ElementAddress[], ElementAddress[]]>([
    ["nested", "clt_3", [at("clt_3")], []],
    ["nested", "clt_3", [at("clt_3", "name")], []],
    ["nested", "clt_1", [at("clt_1", "name")], []],
    ["nested", "clt_1", [at("clt_1", "name"), at("clt_3")], [at("clt_2"), at("clt_2", "name")]],
    [MPM, MPM_SCORE, [at(MPM_SCORE, "name")], []],
    [CHILD_MEMBER, "recording", [cardAddress("recording")], []],
  ])("%s with %s edited and %j selected affects %j", (fixture, edited, chosen, expected) => {
    expect(affectedBy(load(fixture), selected(chosen), edited)).toEqual(keysOf(expected));
  });

  it.each<[string, ElementAddress[], ElementAddress[]]>([
    ["numbers", [at("region_1", "label")], [at("region_1")]],
    ["numbers", [at("region_1")], []],
    [
      "numbers",
      [at("score")],
      [at("region_1"), at("region_1", "label"), ...stamps("timestamp_5", "timestamp_6")],
    ],
    [
      CHILD_MEMBER,
      [at("piece")],
      [
        cardAddress("second-half"),
        at("second-half"),
        at("second-half", "name"),
        ...stamps("timestamp_3", "timestamp_4"),
        at("timestamp_3", "line"),
        at("timestamp_4", "line"),
      ],
    ],
    [
      CHILD_MEMBER,
      [cardAddress("recording")],
      [at("recording"), at("recording", "name"), ...stamps("timestamp_1", "timestamp_2")],
    ],
    [MPM, [at(MPM_SCORE)], []],
    [MPM, [at(MPM_SCORE, "name")], [at(MPM_SCORE)]],
    [MPM, [TITLE_ADDRESS], []],
  ])("with several roots, %s with %j selected affects %j", (fixture, chosen, expected) => {
    const manifest = fixture === "numbers" ? blockIn(numbersView(), A).manifest : load(fixture);
    expect(affectedBy(manifest, selected(chosen), null)).toEqual(keysOf(expected));
  });
});

it("takes nothing away for a selected virtual card, which Delete hides", () => {
  expect(
    affectedBy(load("flow/virtual_cards"), selected([cardAddress("allegro_default")]), null),
  ).toEqual(new Set());
});

describe("what a selection takes away, prepared before the first selection", () => {
  it("lists the manifest's elements once, when prepared, and gives what it gives unprepared", () => {
    const chosen = selected([at("clt_1")]);
    const unprepared = affectedBy(load("nested"), chosen, null);
    const manifest = load("nested");
    listings.mockClear();
    prepareAffected(manifest);
    expect(listings.mock.calls.length).toBe(1);
    prepareAffected(manifest);
    expect(affectedBy(manifest, chosen, null)).toEqual(unprepared);
    expect(affectedBy(manifest, selected([at("clt_3")]), null)).toEqual(
      keysOf([at("clt_2"), at("clt_2", "name")]),
    );
    expect(listings.mock.calls.length).toBe(1);
  });
});
