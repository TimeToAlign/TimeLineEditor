import { describe, expect, it } from "vitest";
import type { ContainerRef, PlaceKey, Places } from "../src/manifest/containers.ts";
import {
  blockKind,
  CARD_PLACE_MEMBERS,
  CONTAINER_KINDS,
  CONTAINERS,
  containersOf,
  holdingOf,
  ITEM_PLACE_MEMBERS,
  isMember,
  keptPlace,
  placeAt,
  placedContainer,
  placedElement,
  placeEntries,
  placeKeyText,
  placeMembersOf,
  samePlaceKey,
  withPlaceAt,
} from "../src/manifest/containers.ts";
import { memberDrawings } from "../src/manifest/files.ts";
import { resolveElement } from "../src/workspace/address.ts";
import { load } from "./support.ts";

const MIXED = "bundles/bundle_mixed.yaml";
const SHARED = "bundles/bundle_shared_parent.yaml";
const SHARED_MEMBER = "bundles/bundle_shared_member.yaml";

/** A frame or card as `[kind, its place key, the holder's place key]`, the block's written `null`. */
const row = (ref: ContainerRef) => [ref.kind, ref.key, ref.holder?.key ?? null];

/** The frames and cards of a listing in its order, bands left out. */
const items = (refs: Iterable<ContainerRef>) =>
  [...refs].filter((ref) => ref.kind !== "band").map(row);

/** The place keys of the cards holding every drawing of the band of `facet` of `timeline`. */
const holders = (
  bands: ReturnType<typeof containersOf>["bands"],
  timeline: string,
  facet: "children" | "conversion_maps" | "markers" | "regions" | "flow_control",
) => (bands.get(timeline)?.get(facet) ?? []).map((ref) => ref.holder?.key);

describe("the registry", () => {
  it("states each kind's level, style element and place members", () => {
    expect(CONTAINER_KINDS).toEqual(["block", "frame", "card", "band"]);
    expect(CONTAINERS).toEqual({
      block: { kind: "block", level: "bundle", element: "block", place: null },
      frame: {
        kind: "frame",
        level: "group",
        element: "frame",
        place: { block: ITEM_PLACE_MEMBERS, frame: [], ancestor: [] },
      },
      card: {
        kind: "card",
        level: "timeline",
        element: "card",
        place: { block: ITEM_PLACE_MEMBERS, frame: CARD_PLACE_MEMBERS, ancestor: [] },
      },
      band: { kind: "band", level: "facet", element: "band", place: null },
    });
  });
});

describe("the containers of a manifest", () => {
  it("lists frames and cards in drawing order, each with its holder", () => {
    // The ancestor cards; groups in name order ("Facsimile" `group_2` before "Performance"
    // `group_1`); members in display order (`graphical.order`); then the ungrouped roots.
    // `recording` holds the member `excerpt`, so it is drawn as an ancestor line and in its
    // ancestor card behind `group_2`, held by the block, and has no card of its own.
    expect(items(containersOf(load(MIXED)).all)).toEqual([
      ["card", { item: "group_2", member: "recording" }, null],
      ["frame", { item: "group_2" }, null],
      ["card", { item: "group_2", member: "page" }, { item: "group_2" }],
      ["card", { item: "group_2", member: "excerpt" }, { item: "group_2" }],
      ["frame", { item: "group_1" }, null],
      ["card", { item: "group_1", member: "score" }, { item: "group_1" }],
      ["card", { item: "group_1", member: "performance" }, { item: "group_1" }],
      ["card", { item: "annotations" }, null],
    ]);
  });

  it("addresses a frame by its group, a card by its timeline, and keys both by their place", () => {
    const { all, byKey, ancestorCards, frames, cards, block } = containersOf(load(MIXED));
    expect([...byKey.keys()]).toEqual([
      '["group_2"]',
      '["group_2","page"]',
      '["group_2","excerpt"]',
      '["group_1"]',
      '["group_1","score"]',
      '["group_1","performance"]',
      '["annotations"]',
    ]);
    expect(
      all.filter((ref) => ref.kind !== "band").map((ref) => [ref.address, ref.timeline]),
    ).toEqual([
      [{ id: "recording", part: ["card"] }, "recording"],
      [{ id: "group_2" }, null],
      [{ id: "page", part: ["card"] }, "page"],
      [{ id: "excerpt", part: ["card"] }, "excerpt"],
      [{ id: "group_1" }, null],
      [{ id: "score", part: ["card"] }, "score"],
      [{ id: "performance", part: ["card"] }, "performance"],
      [{ id: "annotations", part: ["card"] }, "annotations"],
    ]);
    expect(ancestorCards.map(({ ref }) => ref)).toEqual([all[0]]);
    expect(
      ancestorCards.map(({ card }) => [
        card.group.id,
        card.member.timeline.id,
        card.root.timeline.id,
      ]),
    ).toEqual([["group_2", "excerpt", "recording"]]);
    expect([...frames.keys()]).toEqual(["group_2", "group_1"]);
    expect([...cards.keys()]).toEqual([
      "recording",
      "page",
      "excerpt",
      "score",
      "performance",
      "annotations",
    ]);
    expect(block).toEqual({
      kind: "block",
      key: null,
      address: {},
      holder: null,
      timeline: null,
      facet: null,
    });
  });

  it("follows each card with its timeline's five bands", () => {
    const { all } = containersOf(load(MIXED));
    const at = all.findIndex((ref) => ref.kind === "card" && ref.timeline === "score");
    expect(all.slice(at, at + 6).map((ref) => [ref.kind, ref.address, ref.holder?.key])).toEqual([
      ["card", { id: "score", part: ["card"] }, { item: "group_1" }],
      ["band", { id: "score", facet: "children" }, { item: "group_1", member: "score" }],
      ["band", { id: "score", facet: "conversion_maps" }, { item: "group_1", member: "score" }],
      ["band", { id: "score", facet: "markers" }, { item: "group_1", member: "score" }],
      ["band", { id: "score", facet: "regions" }, { item: "group_1", member: "score" }],
      ["band", { id: "score", facet: "flow_control" }, { item: "group_1", member: "score" }],
    ]);
    expect(all[at + 1]).toMatchObject({ key: null, timeline: "score", facet: "children" });
  });

  it("gives no bands to a timeline drawn in no card of its own", () => {
    const { bands, cards } = containersOf(load(MIXED));
    expect(holders(bands, "excerpt", "regions")).toEqual([{ item: "group_2", member: "excerpt" }]);
    expect(bands.has("recording")).toBe(false);
    expect((cards.get("recording") ?? []).map(holdingOf)).toEqual(["ancestor"]);
  });

  it("holds a child's bands in the card of its nearest ancestor drawn in one", () => {
    // `score` holds the members `exposition` and `recapitulation` and is drawn
    // in no card; its descendants' bands lie in their member's card.
    const { all, bands } = containersOf(load(SHARED));
    const exposition = { item: "group_1", member: "exposition" };
    const recapitulation = { item: "group_2", member: "recapitulation" };
    expect(holders(bands, "exposition_first", "regions")).toEqual([exposition]);
    expect(holders(bands, "exposition", "children")).toEqual([exposition]);
    expect(holders(bands, "recapitulation_second_2", "markers")).toEqual([recapitulation]);
    expect(holders(bands, "recapitulation_first", "conversion_maps")).toEqual([recapitulation]);
    expect(holders(bands, "take_1_first", "children")).toEqual([
      { item: "group_1", member: "take_1" },
    ]);
    expect(bands.has("score")).toBe(false);
    expect(items(all)).toEqual([
      ["card", { item: "group_1", member: "score" }, null],
      ["card", { item: "group_2", member: "score" }, null],
      ["frame", { item: "group_1" }, null],
      ["card", exposition, { item: "group_1" }],
      ["card", { item: "group_1", member: "take_1" }, { item: "group_1" }],
      ["frame", { item: "group_2" }, null],
      ["card", recapitulation, { item: "group_2" }],
      ["card", { item: "group_2", member: "take_2" }, { item: "group_2" }],
      ["card", { item: "page" }, null],
    ]);
    // Fifteen timelines are drawn in a card: exposition with its two
    // segments, recapitulation with its two segment lines and their four
    // segments, take_1 with its two segments, take_2 and page; `score` in its two ancestor cards.
    expect(all.length).toBe(2 + 2 + 5 + 15 * 5);
    expect(bands.size).toBe(15);
  });

  it("draws a timeline in several groups in a card of each, all under one address", () => {
    const manifest = load(SHARED_MEMBER);
    const { all, byKey, cards } = containersOf(manifest);
    const g1t = { item: "g1", member: "t" };
    const g2t = { item: "g2", member: "t" };
    // "Page" `g2` comes before "Performance" `g1` in name order.
    expect(items(all)).toEqual([
      ["frame", { item: "g2" }, null],
      ["card", g2t, { item: "g2" }],
      ["card", { item: "g2", member: "v" }, { item: "g2" }],
      ["frame", { item: "g1" }, null],
      ["card", g1t, { item: "g1" }],
      ["card", { item: "g1", member: "u" }, { item: "g1" }],
    ]);
    expect([...byKey.keys()]).toEqual([
      '["g2"]',
      '["g2","t"]',
      '["g2","v"]',
      '["g1"]',
      '["g1","t"]',
      '["g1","u"]',
    ]);
    expect((cards.get("t") ?? []).map((card) => [card.key, card.address])).toEqual([
      [g2t, { id: "t", part: ["card"] }],
      [g1t, { id: "t", part: ["card"] }],
    ]);
    const { bands } = containersOf(manifest);
    for (const facet of ["children", "conversion_maps", "markers", "regions", "flow_control"]) {
      expect(holders(bands, "t", facet as "regions")).toEqual([g2t, g1t]);
    }
    expect(holders(bands, "u", "regions")).toEqual([{ item: "g1", member: "u" }]);
    expect(isMember(manifest, "t")).toBe(true);
    const shape = (id: string, more: object = {}) => {
      const found = resolveElement(manifest, { id, ...more });
      switch (found?.kind) {
        case "timeline":
        case "card":
          return [found.kind, found.cards.map((card) => card.key)];
        case "band":
          return [found.kind, found.containers.map((band) => band.holder?.key)];
        default:
          return found?.kind;
      }
    };
    expect([
      shape("t"),
      shape("t", { part: ["card"] }),
      shape("u", { part: ["card"] }),
      shape("t", { facet: "regions" }),
      shape("g1", { part: ["card"] }),
    ]).toEqual([
      ["timeline", [g2t, g1t]],
      ["card", [g2t, g1t]],
      ["card", [{ item: "g1", member: "u" }]],
      ["band", [g2t, g1t]],
      undefined,
    ]);
  });

  it("is memoised by manifest identity", () => {
    const manifest = load(MIXED);
    expect(containersOf(manifest)).toBe(containersOf(manifest));
  });
});

describe("place members by holding", () => {
  const manifest = load(MIXED);
  const { block, bands } = containersOf(manifest);
  const ref = (key: PlaceKey) => placedContainer(manifest, key) as ContainerRef;
  const [regions] = bands.get("score")?.get("regions") ?? [];

  it("lets a frame and a block-held card state a whole place, a frame-held card its size", () => {
    expect(
      [{ item: "group_1" }, { item: "annotations" }, { item: "group_1", member: "score" }].map(
        (key) => [holdingOf(ref(key)), placeMembersOf(ref(key))],
      ),
    ).toEqual([
      ["block", ITEM_PLACE_MEMBERS],
      ["block", ITEM_PLACE_MEMBERS],
      ["frame", CARD_PLACE_MEMBERS],
    ]);
    const band = regions as ContainerRef;
    expect([holdingOf(band), placeMembersOf(band)]).toEqual([null, []]);
    const [ancestor] = containersOf(manifest).ancestorCards.map(({ ref }) => ref);
    expect([holdingOf(ancestor as ContainerRef), placeMembersOf(ancestor as ContainerRef)]).toEqual(
      ["ancestor", []],
    );
    expect([holdingOf(block), placeMembersOf(block)]).toEqual([null, []]);
  });

  it("cuts a place to what its container may state", () => {
    const item = { x: 4, width: 120 };
    const member = { item: "group_1", member: "score" };
    expect(keptPlace(ref({ item: "annotations" }), item)).toBe(item);
    expect(keptPlace(ref(member), item)).toEqual({ width: 120 });
    expect(keptPlace(ref(member), { x: 4, scale: 2 })).toBeUndefined();
  });

  it("tells a group member by the frame holding its card", () => {
    expect(
      ["score", "excerpt", "annotations", "recording", "group_1"].map((id) =>
        isMember(manifest, id),
      ),
    ).toEqual([true, true, false, false, false]);
  });
});

describe("places", () => {
  const places: Places = {
    group_1: { x: 10, cards: { score: { width: 650 } } },
    annotations: { y: 4 },
    group_2: { cards: { page: { height: 80 } } },
  };

  it("write a place key as its item and member", () => {
    expect(placeKeyText({ item: "group_1" })).toBe('["group_1"]');
    expect(placeKeyText({ item: "group_1", member: "score" })).toBe('["group_1","score"]');
    expect(placeKeyText({ item: "a/b" })).not.toBe(placeKeyText({ item: "a", member: "b" }));
    expect(
      [
        [{ item: "g" }, { item: "g" }],
        [
          { item: "g", member: "t" },
          { item: "g", member: "t" },
        ],
        [{ item: "g" }, { item: "g", member: "t" }],
        [
          { item: "g", member: "t" },
          { item: "g", member: "u" },
        ],
      ].map(([left, right]) => samePlaceKey(left as PlaceKey, right as PlaceKey)),
    ).toEqual([true, true, false, false]);
  });

  it("read an item's own place without its cards, and a member's card's place", () => {
    expect(
      [
        { item: "group_1" },
        { item: "group_1", member: "score" },
        { item: "group_1", member: "performance" },
        { item: "group_2" },
        { item: "group_2", member: "page" },
        { item: "annotations" },
        { item: "annotations", member: "score" },
        { item: "nothing" },
        { item: "constructor" },
      ].map((key) => placeAt(places, key)),
    ).toEqual([
      { x: 10 },
      { width: 650 },
      undefined,
      undefined,
      { height: 80 },
      { y: 4 },
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("replace or remove one place, an item's own members before its cards", () => {
    const replaced = withPlaceAt(places, { item: "group_1" }, { length: 300 });
    expect(replaced).toEqual({
      group_1: { length: 300, cards: { score: { width: 650 } } },
      annotations: { y: 4 },
      group_2: { cards: { page: { height: 80 } } },
    });
    expect(Object.keys(replaced.group_1 ?? {})).toEqual(["length", "cards"]);
    expect(withPlaceAt(places, { item: "group_1" }, undefined)).toEqual({
      group_1: { cards: { score: { width: 650 } } },
      annotations: { y: 4 },
      group_2: { cards: { page: { height: 80 } } },
    });
    expect(withPlaceAt(places, { item: "group_1", member: "score" }, undefined)).toEqual({
      group_1: { x: 10 },
      annotations: { y: 4 },
      group_2: { cards: { page: { height: 80 } } },
    });
    expect(withPlaceAt(places, { item: "group_2", member: "page" }, undefined)).toEqual({
      group_1: { x: 10, cards: { score: { width: 650 } } },
      annotations: { y: 4 },
    });
    expect(withPlaceAt(places, { item: "group_1", member: "performance" }, { width: 1 })).toEqual({
      group_1: { x: 10, cards: { score: { width: 650 }, performance: { width: 1 } } },
      annotations: { y: 4 },
      group_2: { cards: { page: { height: 80 } } },
    });
    expect(withPlaceAt({}, { item: "g", member: "t" }, { width: 2 })).toEqual({
      g: { cards: { t: { width: 2 } } },
    });
    expect(withPlaceAt(places, { item: "annotations" }, undefined)).toEqual({
      group_1: { x: 10, cards: { score: { width: 650 } } },
      group_2: { cards: { page: { height: 80 } } },
    });
  });

  it("list every stated place with its key, an item's own before its cards", () => {
    expect(placeEntries(places)).toEqual([
      [{ item: "group_1" }, { x: 10 }],
      [{ item: "group_1", member: "score" }, { width: 650 }],
      [{ item: "annotations" }, { y: 4 }],
      [{ item: "group_2", member: "page" }, { height: 80 }],
    ]);
  });

  it("name the container and the element a place key places", () => {
    const manifest = load(MIXED);
    expect(placedContainer(manifest, { item: "group_1", member: "score" })).toMatchObject({
      kind: "card",
      timeline: "score",
    });
    expect(
      [
        { item: "group_1" },
        { item: "group_1", member: "score" },
        { item: "annotations" },
        { item: "score" },
        { item: "recording" },
        { item: "group_2", member: "score" },
        { item: "group_2", member: "recording" },
      ].map((key) => placedElement(manifest, key)),
    ).toEqual(["group_1", "score", "annotations", undefined, undefined, undefined, undefined]);
  });
});

describe("ancestor cards", () => {
  /** Each ancestor card as `[its group, its member, its root]`. */
  const cardsOf = (name: string) =>
    memberDrawings(load(name)).ancestorCards.map(({ group, member, root }) => [
      group.id,
      member.timeline.id,
      root.timeline.id,
    ]);

  it("gives a root one card behind each frame holding a member below it", () => {
    // `group_1` shows `exposition`, `take`, `system`, `audio`; `audio` is a root member.
    expect(cardsOf("groups/group_parents_mixed.yaml")).toEqual([
      ["group_1", "exposition", "sonata"],
      ["group_1", "take", "session"],
      ["group_1", "system", "page"],
    ]);
    expect(cardsOf(SHARED)).toEqual([
      ["group_1", "exposition", "score"],
      ["group_2", "recapitulation", "score"],
    ]);
    expect(cardsOf(SHARED_MEMBER)).toEqual([]);
  });

  it("lists them first, keyed by frame and root, addressed by the root, with no band", () => {
    const manifest = load("groups/group_parents_mixed.yaml");
    const { all, ancestorCards: entries, byKey, bands } = containersOf(manifest);
    const ancestorCards = entries.map(({ ref }) => ref);
    expect(ancestorCards).toEqual(all.slice(0, 3));
    // Each container is listed with the card `memberDrawings` gives, in the same order.
    expect(entries.map(({ card }) => card)).toEqual(memberDrawings(manifest).ancestorCards);
    expect(ancestorCards.map((ref) => [ref.kind, ref.key, ref.address, ref.holder?.kind])).toEqual(
      ["sonata", "session", "page"].map((root) => [
        "card",
        { item: "group_1", member: root },
        { id: root, part: ["card"] },
        "block",
      ]),
    );
    expect(ancestorCards.map((ref) => byKey.has(placeKeyText(ref.key as PlaceKey)))).toEqual([
      false,
      false,
      false,
    ]);
    for (const root of ["sonata", "session", "page"]) expect(bands.has(root)).toBe(false);
  });
});

describe("the block kind", () => {
  it("is derived from the manifest's name, id, roots and groups", () => {
    const mixed = load(MIXED);
    const { id: _id, ...unidentified } = mixed;
    const anonymous = { ...unidentified, name: null };
    const [root] = mixed.timelines;
    const [group] = mixed.groups;
    if (root === undefined || group === undefined)
      throw new Error("bundle_mixed has a root and a group");
    expect(mixed.groups).toHaveLength(2);
    expect(blockKind(mixed)).toBe("bundle");
    expect(blockKind({ ...anonymous, timelines: [root], groups: [] })).toBe("timeline");
    expect(blockKind({ ...anonymous, groups: [group] })).toBe("group");
    expect(blockKind(anonymous)).toBe("bundle");
    expect(blockKind({ ...anonymous, timelines: [], groups: [] })).toBe("bundle");
    expect(blockKind({ ...anonymous, id: "m", timelines: [root], groups: [] })).toBe("bundle");
  });
});
