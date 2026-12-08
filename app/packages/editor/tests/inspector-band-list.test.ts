/**
 * The band list of a selected timeline or bundle: which selection lists
 * bands, its rows in the band order, the `style`s a press of a row's own
 * box, of its tree's box or of the bundle's box journals, the mixed tree
 * and bundle, the hint of a box showing nothing now, which never disables
 * it, and a virtual timeline's switch "From the sources"; the expected
 * values are derived in `README.md` ("The band list").
 */

import { liveStore } from "@timetoalign/tilie-arranger";
import type { Address, ElementAddress, Store } from "@timetoalign/tilie-core";
import { selectionOf } from "@timetoalign/tilie-core";
import { drawingOf, resolveSelection } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import type { BandRow } from "../src/inspector/display.ts";
import { bandCommands, bandList, controlCommand } from "../src/inspector/display.ts";
import PropertiesPanel from "../src/inspector/PropertiesPanel.svelte";
import { PropertyDrafts } from "../src/inspector/propertyDrafts.svelte.ts";
import { selectedBlock } from "../src/inspector/selection.ts";
import { blockId, groupNamed, posting, providing, storeOf } from "./support.ts";

const A = blockId(0);

const subjectsOf = (store: Store, ...elements: ElementAddress[]) =>
  resolveSelection(
    store.view,
    selectionOf(elements.map((element): Address => ({ block: A, ...element }))),
    null,
    fontMetrics,
  );

/** The rows of the selection as `[label, checked]`; `null` without a list. */
const rowsOf = (store: Store, ...elements: ElementAddress[]) =>
  bandList(store.view, subjectsOf(store, ...elements))?.map((row) => [
    row.control.label,
    row.control.pressed,
  ]) ?? null;

/** The rows of the selection as `[label, hint]`; `null` without a list. */
const hintsOf = (store: Store, ...elements: ElementAddress[]) =>
  bandList(store.view, subjectsOf(store, ...elements))?.map((row) => [
    row.control.label,
    row.control.hint,
  ]) ?? null;

/** The row of `facet` in the band list of the timeline `timeline`. */
function rowOf(store: Store, timeline: string, facet: string): BandRow {
  const row = bandList(store.view, subjectsOf(store, { id: timeline }))?.find(
    (item: BandRow) => item.facet === facet,
  );
  if (row === undefined) throw new Error(`no band ${facet} of ${timeline}`);
  return row;
}

/** The own box (`[pressed, mixed]`) and the tree's (`null` without one) of `facet` of `timeline`. */
function boxesOf(store: Store, timeline: string, facet: string) {
  const { control, tree } = rowOf(store, timeline, facet);
  return {
    own: [control.pressed, control.mixed],
    tree: tree === null ? null : [tree.pressed, tree.mixed],
  };
}

/** Press the box of `reach` of `facet` of `timeline`: the commands it sends, each of which the store must accept. */
function press(store: Store, timeline: string, facet: string, reach: "own" | "tree" = "own") {
  const row = rowOf(store, timeline, facet);
  const control = reach === "own" ? row.control : row.tree;
  const block = store.view.blocks[A];
  if (control === null || block === undefined) throw new Error(`no ${reach} box of ${facet}`);
  const commands = bandCommands(store.view, block, control);
  for (const command of commands) expect(store.dispatchUnknown(command)).toBeNull();
  return commands;
}

/** A `style` of block `A` writing `display` in the rule `select`. */
const style = (select: object, display: string | null) => ({
  type: "style",
  select,
  set: { display },
  blocks: [A],
});

/** The full IRI of the class of an atomic section, which every manifest expands to itself. */
const ATOMIC = "https://timetoalign.github.io/timetoshare/ns#AtomicSection";

/** `unknown_length_child` with `movement`'s region `region_1` made an atomic section, as Op. 106's movements hold theirs. */
function atomicMovement(): Store {
  const store = storeOf("unknown_length_child");
  const made = store.dispatchUnknown({
    type: "set",
    changes: [{ target: { block: A, id: "region_1" }, values: { statements: { type: [ATOMIC] } } }],
  });
  expect(made).toBeNull();
  return store;
}

const card = (id: string): ElementAddress => ({ id, part: ["card"] });

/** The `style` of the band `facet` of `score`'s own `display`. */
const bandStyle = (facet: string, display: string | null) => ({
  type: "style",
  select: { element: "band", addresses: [{ id: "score", facet }] },
  set: { display },
  blocks: [A],
});

/** Change the own checkbox of `facet` of `score`: the one command it journals, which the store must accept. */
function change(store: Store, facet: string) {
  const [command, ...others] = press(store, "score", facet);
  expect(others).toEqual([]);
  return command;
}

const ALL_SHOWN = [
  ["Children", true],
  ["Markers", true],
  ["Conversion maps", true],
  ["Flow control", true],
  ["Regions", true],
];

/**
 * The rows of the child `a` of `score` in `styled_score_flow_inner`, holding nothing of its own,
 * its line hidden: every band displayed, each absent but its flow control band, which its
 * root's lays out.
 */
const EMPTY_CHILD = [
  ["Children", false],
  ["Markers", false],
  ["Conversion maps", false],
  ["Flow control", true],
  ["Regions", false],
];

describe("the selections listing bands", () => {
  it("are a timeline's card, its line or one of its bands, a child's and a virtual timeline's alike", () => {
    const store = storeOf("styled_score_flow_inner");
    expect(rowsOf(store, card("score"))).toEqual(ALL_SHOWN);
    expect(rowsOf(store, { id: "score" })).toEqual(ALL_SHOWN);
    expect(rowsOf(store, { id: "score", facet: "regions" })).toEqual(ALL_SHOWN);
    expect(rowsOf(store, card("score"), { id: "score" })).toEqual(ALL_SHOWN);
    // `b`'s conversion maps band draws `score`'s `ticks`, which it inherits (item 12).
    expect(rowsOf(store, { id: "b" })).toEqual([
      ["Children", false],
      ["Markers", false],
      ["Conversion maps", true],
      ["Flow control", true],
      ["Regions", false],
    ]);
    // A virtual timeline has the five bands of every timeline (drawing.md section 8.10).
    const virtual = storeOf("flow/virtual_cards");
    // In the default band order, every one displayed and empty, so absent.
    const bands = ["Children", "Conversion maps", "Markers", "Regions", "Flow control"].map(
      (band) => [band, false],
    );
    expect(rowsOf(virtual, { id: "allegro_by_hand" })).toEqual(bands);
    expect(rowsOf(virtual, card("allegro_by_hand"))).toEqual(bands);
    expect(rowsOf(virtual, { id: "allegro_by_hand", facet: "regions" })).toEqual(bands);
  });

  it("are no other", () => {
    const store = storeOf("styled_score_flow_inner");
    expect(bandList(store.view, [])).toBeNull();
    expect(
      bandList(
        store.view,
        resolveSelection(
          store.view,
          selectionOf([{ block: A }, { block: A, id: "score" }]),
          null,
          fontMetrics,
        ),
      ),
    ).toBeNull();
    expect(rowsOf(store, { id: "score", facet: "regions" }, { id: "intro" })).toBeNull();
    expect(rowsOf(store, { id: "intro" })).toBeNull();
    expect(rowsOf(store, { id: "score" }, { id: "b" })).toBeNull();
  });

  it("list a root's bands and a child member's, its flow control included, in the band order", () => {
    const store = storeOf("groups/group_child_member");
    // Each holds its named timestamps alone; a child's flow control band is its root's.
    expect(rowsOf(store, card("recording"))).toEqual([
      ["Children", false],
      ["Conversion maps", false],
      ["Markers", true],
      ["Regions", false],
      ["Flow control", false],
    ]);
    expect(rowsOf(store, card("second-half"))).toEqual([
      ["Children", false],
      ["Conversion maps", false],
      ["Markers", true],
      ["Regions", false],
      ["Flow control", true],
    ]);
  });
});

describe("a change", () => {
  it("writes the band's own rule, and removes it where the cascade then displays the band", () => {
    const store = storeOf("styled_score_flow_inner");
    const rules = store.view.blocks[A]?.manifest.graphical?.rules ?? [];
    expect(change(store, "regions")).toEqual(bandStyle("regions", "none"));
    expect(rowsOf(store, card("score"))).toEqual([
      ["Children", true],
      ["Markers", true],
      ["Conversion maps", true],
      ["Flow control", true],
      ["Regions", false],
    ]);
    expect(change(store, "regions")).toEqual(bandStyle("regions", null));
    expect(store.view.blocks[A]?.manifest.graphical?.rules ?? []).toEqual(rules);
    expect(rowsOf(store, card("score"))).toEqual(ALL_SHOWN);
  });

  it("states the band's own display over a rule hiding every regions band", () => {
    const store = storeOf("styled_score_flow_inner");
    const hidden = {
      type: "style",
      select: { facet: "regions" },
      set: { display: "none" },
      blocks: [A],
    } as const;
    expect(store.dispatchUnknown(hidden)).toBeNull();
    expect(rowsOf(store, card("score"))?.at(-1)).toEqual(["Regions", false]);
    expect(change(store, "regions")).toEqual(bandStyle("regions", "inline"));
    expect(rowsOf(store, card("score"))?.at(-1)).toEqual(["Regions", true]);
    expect(change(store, "regions")).toEqual(bandStyle("regions", null));
    expect(rowsOf(store, card("score"))?.at(-1)).toEqual(["Regions", false]);
  });

  describe("over the band's own rule already stating the value asked", () => {
    const SONATA = "flow/sonata_exposition";
    const unshown = [false, false, "None of the regions it holds is displayed."];
    const regions = (store: Store) => {
      const { control } = rowOf(store, "score", "regions");
      return [control.pressed, control.mixed, control.hint];
    };
    const shown = style({ element: "region", within: "score" }, "inline");

    it("keeps it where without it the band would lack", () => {
      const store = storeOf(SONATA);
      const hidden = style({ facet: "regions" }, "none");
      expect(store.dispatchUnknown(hidden)).toBeNull();
      expect(store.dispatchUnknown(bandStyle("regions", "inline"))).toBeNull();
      expect(regions(store)).toEqual(unshown);
      expect(press(store, "score", "regions")).toEqual([shown]);
      expect(regions(store)).toEqual([true, false, null]);
      expect(store.view.blocks[A]?.manifest.graphical?.rules).toEqual(
        [hidden, bandStyle("regions", "inline"), shown].map(({ select, set }) => ({ select, set })),
      );
    });

    it("removes it where the band lacks nothing either way", () => {
      const store = storeOf(SONATA);
      expect(store.dispatchUnknown(bandStyle("regions", "inline"))).toBeNull();
      expect(regions(store)).toEqual(unshown);
      expect(press(store, "score", "regions")).toEqual([bandStyle("regions", null), shown]);
      expect(regions(store)).toEqual([true, false, null]);
      expect(store.view.blocks[A]?.manifest.graphical?.rules).toEqual([
        { select: shown.select, set: shown.set },
      ]);
    });
  });
});

describe("showing a band", () => {
  it("shows its regions where none is displayed, and hiding it drops that rule", () => {
    const store = storeOf("flow/sonata_exposition");
    const regions = () => rowOf(store, "score", "regions").control;
    expect([regions().pressed, regions().inert, regions().hint]).toEqual([
      false,
      null,
      "None of the regions it holds is displayed.",
    ]);
    const shown = style({ element: "region", within: "score" }, "inline");
    expect(press(store, "score", "regions")).toEqual([shown]);
    expect([regions().pressed, regions().hint]).toEqual([true, null]);
    expect(press(store, "score", "regions")).toEqual([
      bandStyle("regions", "none"),
      style({ element: "region", within: "score" }, null),
    ]);
    expect(store.view.blocks[A]?.manifest.graphical?.rules).toEqual([
      {
        select: { element: "band", addresses: [{ id: "score", facet: "regions" }] },
        set: { display: "none" },
      },
    ]);
  });
});

describe("the tree's box", () => {
  const TREE = { element: "band", facet: "regions", within: "score" };
  const OWN = { element: "band", addresses: [{ id: "score", facet: "regions" }] };

  it("is offered where the timeline has descendants", () => {
    const store = storeOf("unknown_length_child");
    expect(
      bandList(store.view, subjectsOf(store, { id: "score" }))?.map((row) => row.tree !== null),
    ).toEqual([true, true, true, true, true]);
    expect(
      bandList(store.view, subjectsOf(store, { id: "movement" }))?.map((row) => row.tree),
    ).toEqual([null, null, null, null, null]);
    const regions = rowOf(store, "score", "regions");
    expect([regions.control.pressed, regions.control.hint]).toEqual([
      false,
      "Timeline 'score' holds no regions; its descendants hold some.",
    ]);
    expect([regions.tree?.pressed, regions.tree?.mixed, regions.tree?.hint]).toEqual([
      false,
      true,
      null,
    ]);
  });

  it("shows an empty band explicitly, its own box writing the band's rule", () => {
    const store = storeOf("unknown_length_child");
    expect(press(store, "score", "regions")).toEqual([style(OWN, "inline")]);
    expect(boxesOf(store, "score", "regions")).toEqual({ own: [true, false], tree: [true, false] });
    expect(press(store, "score", "regions")).toEqual([style(OWN, "none")]);
    expect(boxesOf(store, "score", "regions")).toEqual({
      own: [false, false],
      tree: [false, true],
    });
    expect(press(store, "score", "regions")).toEqual([style(OWN, "inline")]);
    expect(store.view.blocks[A]?.manifest.graphical?.rules).toEqual([
      { select: OWN, set: { display: "inline" } },
    ]);
  });

  it("writes the rule within the timeline, mixed while a band's own rule outranks it", () => {
    const store = storeOf("unknown_length_child");
    expect(press(store, "score", "regions", "tree")).toEqual([style(TREE, "inline")]);
    expect(boxesOf(store, "score", "regions")).toEqual({ own: [true, false], tree: [true, false] });
    expect(press(store, "score", "regions", "tree")).toEqual([style(TREE, "none")]);
    expect(boxesOf(store, "score", "regions")).toEqual({
      own: [false, false],
      tree: [false, false],
    });
    expect(boxesOf(store, "movement", "regions").own).toEqual([false, false]);
    expect(press(store, "score", "regions")).toEqual([style(OWN, "inline")]);
    expect(boxesOf(store, "score", "regions")).toEqual({ own: [true, false], tree: [false, true] });
    expect(press(store, "score", "regions", "tree")).toEqual([style(TREE, null)]);
    expect(boxesOf(store, "score", "regions")).toEqual({ own: [true, false], tree: [true, false] });
    expect(boxesOf(store, "movement", "regions").own).toEqual([true, false]);
  });

  it("shows the descendants' atomic sections with one press, and hides them with the next", () => {
    const store = atomicMovement();
    const movement = rowOf(store, "movement", "regions").control;
    expect([movement.pressed, movement.hint]).toEqual([
      false,
      "None of the regions it holds is displayed.",
    ]);
    expect(boxesOf(store, "score", "regions").tree).toEqual([false, false]);
    const regions = { element: "region", within: "score" };
    expect(press(store, "score", "regions", "tree")).toEqual([
      style(TREE, "inline"),
      style(regions, "inline"),
    ]);
    expect(boxesOf(store, "score", "regions").tree).toEqual([true, false]);
    expect(boxesOf(store, "movement", "regions").own).toEqual([true, false]);
    expect(press(store, "score", "regions", "tree")).toEqual([
      style(TREE, "none"),
      style(regions, null),
    ]);
    expect(boxesOf(store, "score", "regions").tree).toEqual([false, false]);
  });

  it("removes a deeper rule within a descendant before stating its own", () => {
    const store = storeOf("unknown_length_child");
    const deeper = { element: "band", facet: "regions", within: "movement" };
    expect(store.dispatchUnknown(style(deeper, "none"))).toBeNull();
    expect(boxesOf(store, "score", "regions")).toEqual({
      own: [false, false],
      tree: [false, false],
    });
    expect(boxesOf(store, "movement", "regions").own).toEqual([false, false]);
    expect(press(store, "score", "regions", "tree")).toEqual([
      style(deeper, null),
      style(TREE, "inline"),
    ]);
    expect(boxesOf(store, "score", "regions")).toEqual({ own: [true, false], tree: [true, false] });
    expect(boxesOf(store, "movement", "regions").own).toEqual([true, false]);
    expect(store.view.blocks[A]?.manifest.graphical?.rules).toEqual([
      { select: TREE, set: { display: "inline" } },
    ]);
  });

  it("leaves a child's own box showing its own regions alone", () => {
    const store = atomicMovement();
    expect(press(store, "movement", "regions")).toEqual([
      style({ element: "region", within: "movement" }, "inline"),
    ]);
    expect(boxesOf(store, "movement", "regions").own).toEqual([true, false]);
  });

  it("hints where neither the timeline nor a descendant holds anything of the band", () => {
    const flow = rowOf(storeOf("unknown_length_child"), "score", "flow_control");
    expect([flow.control.hint, flow.tree?.hint]).toEqual([
      "Timeline 'score' holds no flow-control elements.",
      "Neither timeline 'score' nor its descendants hold flow-control elements.",
    ]);
    expect([flow.control.inert, flow.tree?.inert]).toEqual([null, null]);
  });
});

describe("a hint", () => {
  it("is every band of a timeline whose line is hidden", () => {
    const hidden = "Timeline 'a' is hidden.";
    expect(hintsOf(storeOf("styled_score_flow_inner"), { id: "a" })).toEqual([
      ["Children", hidden],
      ["Markers", hidden],
      ["Conversion maps", hidden],
      ["Flow control", hidden],
      ["Regions", hidden],
    ]);
    expect(rowsOf(storeOf("styled_score_flow_inner"), { id: "a" })).toEqual(EMPTY_CHILD);
  });

  it("is a virtual timeline's band holding nothing", () => {
    const store = storeOf("flow/virtual_cards");
    // Its own bands hold nothing but its named timestamps; its chunks' windows are no part of
    // them, and no box is disabled for it.
    const holds = (what: string) => `Virtual timeline 'Allegro, practice' holds no ${what}.`;
    expect(hintsOf(store, { id: "allegro_by_hand" })).toEqual([
      ["Children", holds("children")],
      ["Conversion maps", holds("conversion maps")],
      ["Markers", holds("named timestamps")],
      ["Regions", holds("regions")],
      ["Flow control", holds("flow-control elements")],
    ]);
    expect(rowOf(store, "allegro_by_hand", "markers").tree).toBeNull();
  });

  it("is none of a timeline holding and showing all of its facets", () => {
    expect(
      hintsOf(storeOf("styled_score_flow_inner"), card("score"))?.map(([, hint]) => hint),
    ).toEqual([null, null, null, null, null]);
  });
});

/** `flow/virtual_cards` with `allegro_default` placed at (0, 200) and the region `motto` [100, 200] in `allegro`. */
function windowed(): Store {
  const store = storeOf("flow/virtual_cards");
  for (const command of [
    {
      type: "set",
      changes: [
        { target: { block: A, id: "allegro_default" }, values: { place: { x: 0, y: 200 } } },
      ],
    },
    {
      type: "add",
      into: { block: A, id: "allegro" },
      region: { id: "motto", name: "Motto", start: [100, 1], end: [200, 1] },
    },
  ]) {
    expect(store.dispatchUnknown(command)).toBeNull();
  }
  return store;
}

/** The rule of the switch "From the sources" of `facet` of `allegro_default`. */
const SOURCES = (facet: string) => ({ facet, inside: "chunk", within: "allegro_default" });

/** The IDs of the maps drawn at the line of `timeline` in block A of `store`, as its axes list them. */
function mapsOn(store: Store, timeline: string): string[] {
  const block = store.view.blocks[A];
  if (block === undefined) throw new Error("no block A");
  return drawingOf(block, store.view.graphical, fontMetrics)
    .axes.filter((axis) => axis.address.id === timeline && axis.ancestor === undefined)
    .flatMap((axis) => axis.maps.map((map) => map.id));
}

describe("a band holding inherited maps", () => {
  // `b` (offset 4, 4 long) holds no map of its own and inherits `score`'s `ticks` over its whole
  // span; `a`'s line is hidden. README "The band list", item 12.
  const FIXTURE = "styled_score_flow_inner";
  const ownMaps = (id: string) => ({
    element: "band",
    addresses: [{ id, facet: "conversion_maps" }],
  });
  const hintOf = (store: Store, timeline: string) =>
    rowOf(store, timeline, "conversion_maps").control.hint;

  it("is checked while one of them is displayed, its own rule hiding them on its line alone", () => {
    const store = storeOf(FIXTURE);
    const rules = store.view.blocks[A]?.manifest.graphical?.rules;
    expect([boxesOf(store, "b", "conversion_maps"), hintOf(store, "b")]).toEqual([
      { own: [true, false], tree: null },
      null,
    ]);
    expect([mapsOn(store, "score"), mapsOn(store, "b")]).toEqual([["ticks"], ["ticks"]]);
    expect(press(store, "b", "conversion_maps")).toEqual([style(ownMaps("b"), "none")]);
    expect([
      boxesOf(store, "b", "conversion_maps").own,
      boxesOf(store, "score", "conversion_maps").own,
    ]).toEqual([
      [false, false],
      [true, false],
    ]);
    expect([mapsOn(store, "score"), mapsOn(store, "b")]).toEqual([["ticks"], []]);
    expect(press(store, "b", "conversion_maps")).toEqual([style(ownMaps("b"), null)]);
    expect(boxesOf(store, "b", "conversion_maps").own).toEqual([true, false]);
    expect(store.view.blocks[A]?.manifest.graphical?.rules).toEqual(rules);
  });

  it("stay shown on a descendant's line where the ancestor's band is hidden", () => {
    const store = storeOf(FIXTURE);
    expect(press(store, "score", "conversion_maps")).toEqual([style(ownMaps("score"), "none")]);
    expect([
      boxesOf(store, "score", "conversion_maps"),
      boxesOf(store, "b", "conversion_maps").own,
    ]).toEqual([{ own: [false, false], tree: [false, true] }, [true, false]]);
    expect([mapsOn(store, "score"), mapsOn(store, "b")]).toEqual([[], ["ticks"]]);
  });

  it("read the map's own rule, which hides it on the ancestor and every descendant", () => {
    const store = storeOf(FIXTURE);
    expect(store.dispatchUnknown(style({ addresses: [{ id: "ticks" }] }, "none"))).toBeNull();
    const none = "None of the conversion maps it holds is displayed.";
    expect(
      ["score", "b"].map((id) => [boxesOf(store, id, "conversion_maps").own, hintOf(store, id)]),
    ).toEqual([
      [[false, false], none],
      [[false, false], none],
    ]);
    expect([mapsOn(store, "score"), mapsOn(store, "b")]).toEqual([[], []]);
  });

  it("are no map of the descendant's own: the ancestor's content rule is its tree's", () => {
    const store = storeOf(FIXTURE);
    expect(store.dispatchUnknown(style({ element: "map" }, "none"))).toBeNull();
    expect(boxesOf(store, "score", "conversion_maps").own).toEqual([false, false]);
    expect(press(store, "score", "conversion_maps")).toEqual([
      style({ element: "map", within: "score" }, "inline"),
    ]);
    expect([
      boxesOf(store, "score", "conversion_maps").own,
      boxesOf(store, "b", "conversion_maps").own,
    ]).toEqual([
      [true, false],
      [true, false],
    ]);
  });
});

describe("the switch From the sources", () => {
  /** Press the switch of `facet` of `timeline`: the one command it sends, which the store must accept. */
  function pressSources(store: Store, timeline: string, facet: string) {
    const control = rowOf(store, timeline, facet).sources;
    const block = store.view.blocks[A];
    if (control === null || block === undefined) throw new Error(`no switch of ${facet}`);
    const command = controlCommand(store.view, block, control);
    expect(store.dispatchUnknown(command)).toBeNull();
    return command;
  }
  const switches = (store: Store, timeline: string) =>
    bandList(store.view, subjectsOf(store, { id: timeline }))?.map((row) =>
      row.sources === null
        ? null
        : [row.sources.label, row.sources.pressed, row.sources.mixed, row.sources.hint],
    );

  it("is none for a timeline, and every band's for a virtual timeline placed or not", () => {
    expect(switches(windowed(), "allegro")).toEqual([null, null, null, null, null]);
    expect(switches(storeOf("flow/virtual_cards"), "allegro_by_hand")).toEqual([
      ["Children", false, false, "The chunks' sources hold no children."],
      ["Conversion maps", false, false, "The chunks' sources hold no conversion maps."],
      ["Markers", false, false, "The chunks' sources hold no named timestamps."],
      ["Regions", false, false, "The chunks' sources hold no regions."],
      ["Flow control", false, false, null],
    ]);
  });

  it("is one per band of a placed virtual timeline, off, hinted where the sources hold nothing", () => {
    expect(switches(windowed(), "allegro_default")).toEqual([
      ["Children", false, false, "The chunks' sources hold no children."],
      ["Conversion maps", false, false, "The chunks' sources hold no conversion maps."],
      ["Markers", false, false, "The chunks' sources hold no named timestamps."],
      ["Regions", false, false, null],
      ["Flow control", false, false, null],
    ]);
  });

  it("writes and removes its one rule, the same for every chunk", () => {
    const store = windowed();
    const rules = store.view.blocks[A]?.manifest.graphical?.rules ?? [];
    expect(pressSources(store, "allegro_default", "regions")).toEqual(
      style(SOURCES("regions"), "inline"),
    );
    expect(rowOf(store, "allegro_default", "regions").sources?.pressed).toBe(true);
    // The band draws `motto`, which the windows join to it: the drawing has it present.
    expect(rowOf(store, "allegro_default", "regions").control.pressed).toBe(true);
    expect(pressSources(store, "allegro_default", "regions")).toEqual(
      style(SOURCES("regions"), null),
    );
    expect(rowOf(store, "allegro_default", "regions").sources?.pressed).toBe(false);
    expect(rowOf(store, "allegro_default", "regions").control.pressed).toBe(false);
    expect(store.view.blocks[A]?.manifest.graphical?.rules ?? []).toEqual(rules);
  });

  it("is hinted, never disabled, while its virtual timeline's band is hidden", () => {
    const store = windowed();
    const own = { element: "band", addresses: [{ id: "allegro_default", facet: "regions" }] };
    // Empty, the band is absent: the first press shows it explicitly, the second hides it.
    expect(press(store, "allegro_default", "regions")).toEqual([style(own, "inline")]);
    expect(press(store, "allegro_default", "regions")).toEqual([style(own, "none")]);
    const { sources } = rowOf(store, "allegro_default", "regions");
    expect([sources?.hint, sources?.inert]).toEqual([
      "The regions band of virtual timeline 'Allegro, default' is hidden.",
      null,
    ]);
  });
});

describe("presence", () => {
  it("is the drawing's: a band present in its row of one band order, no rule naming it", () => {
    const store = storeOf("map_row_siblings");
    const regions = (timeline: string) => rowOf(store, timeline, "regions").control.pressed;
    const own = (id: string) => ({ element: "band", addresses: [{ id, facet: "regions" }] });
    expect([regions("ante"), regions("cons")]).toEqual([false, false]);
    expect(press(store, "ante", "regions")).toEqual([style(own("ante"), "inline")]);
    expect([regions("ante"), regions("cons")]).toEqual([true, true]);
    expect(press(store, "cons", "regions")).toEqual([style(own("cons"), "none")]);
    expect([regions("ante"), regions("cons")]).toEqual([true, false]);
  });
});

describe("the bundle's reach", () => {
  const SCORE = "https://example.org/piece/score";
  const TAKE = "perf/take 2";
  const FREE = "bundles/bundle_free_ids";

  /** The rows of the selected bundle. */
  const bundleRows = (store: Store): BandRow[] =>
    bandList(
      store.view,
      resolveSelection(store.view, selectionOf([{ block: A }]), null, fontMetrics),
    ) ?? [];

  /** The bundle's box of `facet` as `[pressed, mixed]`. */
  function bundleBox(store: Store, facet: string) {
    const row = bundleRows(store).find((item) => item.facet === facet);
    if (row === undefined) throw new Error(`no bundle row ${facet}`);
    return [row.control.pressed, row.control.mixed];
  }

  /** Press the bundle's box of `facet`: the commands it sends, each of which the store must accept. */
  function pressBundle(store: Store, facet: string) {
    const row = bundleRows(store).find((item) => item.facet === facet);
    const block = store.view.blocks[A];
    if (row === undefined || block === undefined) throw new Error(`no bundle row ${facet}`);
    const commands = bandCommands(store.view, block, row.control);
    for (const command of commands) expect(store.dispatchUnknown(command)).toBeNull();
    return commands;
  }

  const rulesOf = (store: Store) => store.view.blocks[A]?.manifest.graphical?.rules ?? [];
  const bundleOf = (facet: string) => ({ element: "band", facet });
  const ownOf = (id: string, facet: string) => ({ element: "band", addresses: [{ id, facet }] });

  it("lists every facet in the default band order, each box over every band the block draws", () => {
    const store = storeOf(FREE);
    expect(
      bundleRows(store).map((row) => [
        row.control.label,
        row.reach,
        row.timeline,
        row.control.pressed,
        row.control.mixed,
        row.control.hint,
        row.tree,
        row.sources,
      ]),
    ).toEqual([
      [
        "Children",
        "bundle",
        null,
        false,
        false,
        "Bundle 'Free IDs' holds no children.",
        null,
        null,
      ],
      [
        "Conversion maps",
        "bundle",
        null,
        false,
        false,
        "Bundle 'Free IDs' holds no conversion maps.",
        null,
        null,
      ],
      ["Markers", "bundle", null, true, false, null, null, null],
      ["Regions", "bundle", null, true, false, null, null, null],
      [
        "Flow control",
        "bundle",
        null,
        false,
        false,
        "Bundle 'Free IDs' holds no flow-control elements.",
        null,
        null,
      ],
    ]);
    expect(bundleRows(store).map((row) => row.control.select)).toEqual(
      ["children", "conversion_maps", "markers", "regions", "flow_control"].map(bundleOf),
    );
  });

  it("hides every timeline's regions with one rule, and removes it again", () => {
    const store = storeOf(FREE);
    const rules = rulesOf(store);
    expect(pressBundle(store, "regions")).toEqual([style(bundleOf("regions"), "none")]);
    expect(bundleBox(store, "regions")).toEqual([false, false]);
    expect(boxesOf(store, SCORE, "regions").own).toEqual([false, false]);
    expect(boxesOf(store, TAKE, "regions").own).toEqual([false, false]);
    expect(pressBundle(store, "regions")).toEqual([style(bundleOf("regions"), null)]);
    expect(bundleBox(store, "regions")).toEqual([true, false]);
    expect(rulesOf(store)).toEqual(rules);
  });

  it("is mixed while a timeline's own rule outranks it, a press removing that rule", () => {
    const store = storeOf(FREE);
    const rules = rulesOf(store);
    expect(store.dispatchUnknown(style(ownOf(TAKE, "regions"), "none"))).toBeNull();
    expect(bundleBox(store, "regions")).toEqual([false, true]);
    expect(pressBundle(store, "regions")).toEqual([style(ownOf(TAKE, "regions"), null)]);
    expect(bundleBox(store, "regions")).toEqual([true, false]);
    expect(rulesOf(store)).toEqual(rules);
  });

  it("is mixed while a tree's rule outranks it, a press removing that rule", () => {
    const store = storeOf(FREE);
    const tree = { element: "band", facet: "regions", within: TAKE };
    expect(store.dispatchUnknown(style(tree, "none"))).toBeNull();
    expect(bundleBox(store, "regions")).toEqual([false, true]);
    expect(pressBundle(store, "regions")).toEqual([style(tree, null)]);
    expect(bundleBox(store, "regions")).toEqual([true, false]);
  });

  it("reads no empty band, a press over none writing its one rule alone", () => {
    const store = storeOf(FREE);
    const rules = rulesOf(store);
    const maps = () => bundleRows(store).find((row) => row.facet === "conversion_maps")?.control;
    const hint = "Bundle 'Free IDs' holds no conversion maps.";
    expect([maps()?.pressed, maps()?.mixed, maps()?.hint]).toEqual([false, false, hint]);
    expect(pressBundle(store, "conversion_maps")).toEqual([
      style(bundleOf("conversion_maps"), "inline"),
    ]);
    expect([maps()?.pressed, maps()?.mixed, maps()?.hint]).toEqual([true, false, hint]);
    expect(boxesOf(store, SCORE, "conversion_maps").own).toEqual([false, false]);
    expect(boxesOf(store, TAKE, "conversion_maps").own).toEqual([false, false]);
    expect(pressBundle(store, "conversion_maps")).toEqual([
      style(bundleOf("conversion_maps"), null),
    ]);
    expect(rulesOf(store)).toEqual(rules);
  });

  describe("on bundle_mixed", () => {
    const MIXED = "bundles/bundle_mixed";

    it("switches the regions of the one band holding some, never an empty band's rule", () => {
      const store = storeOf(MIXED);
      expect(bundleBox(store, "regions")).toEqual([true, false]);
      const empty = style(ownOf("score", "regions"), "none");
      expect(store.dispatchUnknown(empty)).toBeNull();
      const rules = rulesOf(store);
      expect(bundleBox(store, "regions")).toEqual([true, false]);
      expect(pressBundle(store, "regions")).toEqual([style(bundleOf("regions"), "none")]);
      expect(bundleBox(store, "regions")).toEqual([false, false]);
      expect(pressBundle(store, "regions")).toEqual([style(bundleOf("regions"), null)]);
      expect(bundleBox(store, "regions")).toEqual([true, false]);
      expect(rulesOf(store)).toEqual(rules);
    });

    it("reads no band of a timeline drawn only in an ancestor card", () => {
      const store = storeOf(MIXED);
      const rules = rulesOf(store);
      expect(bundleBox(store, "conversion_maps")).toEqual([true, false]);
      expect(pressBundle(store, "conversion_maps")).toEqual([
        style(bundleOf("conversion_maps"), "none"),
      ]);
      expect(bundleBox(store, "conversion_maps")).toEqual([false, false]);
      expect(pressBundle(store, "conversion_maps")).toEqual([
        style(bundleOf("conversion_maps"), null),
      ]);
      expect(bundleBox(store, "conversion_maps")).toEqual([true, false]);
      expect(store.dispatchUnknown(style(ownOf("score", "conversion_maps"), "none"))).toBeNull();
      expect(bundleBox(store, "conversion_maps")).toEqual([false, true]);
      expect(pressBundle(store, "conversion_maps")).toEqual([
        style(ownOf("score", "conversion_maps"), null),
      ]);
      expect(bundleBox(store, "conversion_maps")).toEqual([true, false]);
      expect(rulesOf(store)).toEqual(rules);
    });

    it("offers children held only in an ancestor card with its hint, a press its one rule", () => {
      const store = storeOf(MIXED);
      const children = () => bundleRows(store).find((row) => row.facet === "children")?.control;
      expect([children()?.pressed, children()?.mixed, children()?.hint]).toEqual([
        false,
        false,
        "Only timelines drawn in ancestor cards hold children.",
      ]);
      expect(pressBundle(store, "children")).toEqual([style(bundleOf("children"), "inline")]);
    });
  });

  it("settles in one press where a removed rule brings forth a band that lacks in turn", () => {
    const store = storeOf("nested");
    const rules = rulesOf(store);
    expect(bundleBox(store, "children")).toEqual([true, false]);
    expect(store.dispatchUnknown(style(ownOf("clt_1", "children"), "none"))).toBeNull();
    expect(store.dispatchUnknown(style(ownOf("clt_3", "children"), "none"))).toBeNull();
    expect(bundleBox(store, "children")).toEqual([false, false]);
    expect(pressBundle(store, "children")).toEqual([
      style(ownOf("clt_1", "children"), null),
      style(ownOf("clt_3", "children"), null),
    ]);
    expect(bundleBox(store, "children")).toEqual([true, false]);
    expect(rulesOf(store)).toEqual(rules);
  });

  it("shows every atomic section with the regions' rule, and hides them with the bands'", () => {
    const store = storeOf("flow/sonata_exposition");
    const regions = bundleRows(store).find((row) => row.facet === "regions")?.control;
    expect([regions?.pressed, regions?.mixed, regions?.hint]).toEqual([false, false, null]);
    expect(pressBundle(store, "regions")).toEqual([style({ element: "region" }, "inline")]);
    expect(bundleBox(store, "regions")).toEqual([true, false]);
    expect(pressBundle(store, "regions")).toEqual([
      style(bundleOf("regions"), "none"),
      style({ element: "region" }, null),
    ]);
    expect(rulesOf(store)).toEqual([{ select: bundleOf("regions"), set: { display: "none" } }]);
  });
});

describe("the group's reach", () => {
  const MIXED = "bundles/bundle_mixed";
  const PERFORMANCE = groupNamed(MIXED, "Performance");
  const FACSIMILE = groupNamed(MIXED, "Facsimile");

  /** The rows of the selected frame of `group`. */
  const groupRows = (store: Store, group: string): BandRow[] =>
    bandList(store.view, subjectsOf(store, { id: group })) ?? [];

  /** The row of `facet` of the selected frame of `group`, or of the selected bundle (`null`). */
  function containerRow(store: Store, group: string | null, facet: string): BandRow {
    const rows =
      group === null
        ? bandList(
            store.view,
            resolveSelection(store.view, selectionOf([{ block: A }]), null, fontMetrics),
          )
        : groupRows(store, group);
    const row = rows?.find((item) => item.facet === facet);
    if (row === undefined) throw new Error(`no row ${facet} of ${group ?? "the bundle"}`);
    return row;
  }

  /** The box of `facet` of `group`'s frame (`null`: the bundle's) as `[pressed, mixed]`. */
  function boxOf(store: Store, group: string | null, facet: string) {
    const { control } = containerRow(store, group, facet);
    return [control.pressed, control.mixed];
  }

  /** Press the box of `facet` of `group`'s frame (`null`: the bundle's): the commands it sends, each of which the store must accept. */
  function pressBox(store: Store, group: string | null, facet: string) {
    const { control } = containerRow(store, group, facet);
    const block = store.view.blocks[A];
    if (block === undefined) throw new Error("no block");
    const commands = bandCommands(store.view, block, control);
    for (const command of commands) expect(store.dispatchUnknown(command)).toBeNull();
    return commands;
  }

  const rulesOf = (store: Store) => store.view.blocks[A]?.manifest.graphical?.rules ?? [];
  const groupOf = (group: string, facet: string) => ({ element: "band", facet, within: group });
  const ownOf = (id: string, facet: string) => ({ element: "band", addresses: [{ id, facet }] });

  /** `bundle_mixed` with the region "Theme" of `score`, a member of the group "Performance". */
  function withTheme() {
    const store = storeOf(MIXED);
    const theme = {
      type: "add",
      into: { block: A, id: "score" },
      region: { id: "theme", name: "Theme", start: [0, 1], end: [4, 1] },
    };
    expect(store.dispatchUnknown(theme)).toBeNull();
    return store;
  }

  it("lists every facet in the default band order, each box over the bands its frame holds", () => {
    const store = storeOf(MIXED);
    expect(
      groupRows(store, PERFORMANCE).map((row) => [
        row.control.label,
        row.reach,
        row.timeline,
        row.group,
        row.control.pressed,
        row.control.mixed,
        row.control.hint,
        row.tree,
        row.sources,
      ]),
    ).toEqual([
      [
        "Children",
        "group",
        null,
        PERFORMANCE,
        false,
        false,
        "Group 'Performance' holds no children.",
        null,
        null,
      ],
      ["Conversion maps", "group", null, PERFORMANCE, true, false, null, null, null],
      ["Markers", "group", null, PERFORMANCE, true, false, null, null, null],
      [
        "Regions",
        "group",
        null,
        PERFORMANCE,
        false,
        false,
        "Group 'Performance' holds no regions.",
        null,
        null,
      ],
      ["Flow control", "group", null, PERFORMANCE, true, false, null, null, null],
    ]);
    expect(groupRows(store, PERFORMANCE).map((row) => row.control.select)).toEqual(
      ["children", "conversion_maps", "markers", "regions", "flow_control"].map((facet) =>
        groupOf(PERFORMANCE, facet),
      ),
    );
  });

  it("hides the regions its frame holds with one rule, and none drawn elsewhere", () => {
    const store = withTheme();
    const rules = rulesOf(store);
    expect(boxOf(store, PERFORMANCE, "regions")).toEqual([true, false]);
    expect(pressBox(store, PERFORMANCE, "regions")).toEqual([
      style(groupOf(PERFORMANCE, "regions"), "none"),
    ]);
    expect(boxOf(store, PERFORMANCE, "regions")).toEqual([false, false]);
    expect(boxesOf(store, "score", "regions").own).toEqual([false, false]);
    expect(boxesOf(store, "annotations", "regions").own).toEqual([true, false]);
    expect(boxOf(store, null, "regions")).toEqual([false, true]);
    expect(pressBox(store, PERFORMANCE, "regions")).toEqual([
      style(groupOf(PERFORMANCE, "regions"), null),
    ]);
    expect(boxOf(store, PERFORMANCE, "regions")).toEqual([true, false]);
    expect(rulesOf(store)).toEqual(rules);
  });

  it("is outranked by a timeline's own and tree rule, a press removing them", () => {
    const store = storeOf(MIXED);
    const rules = rulesOf(store);
    const own = ownOf("score", "conversion_maps");
    expect(store.dispatchUnknown(style(own, "none"))).toBeNull();
    expect(boxOf(store, PERFORMANCE, "conversion_maps")).toEqual([false, true]);
    expect(pressBox(store, PERFORMANCE, "conversion_maps")).toEqual([style(own, null)]);
    expect(boxOf(store, PERFORMANCE, "conversion_maps")).toEqual([true, false]);
    const tree = { element: "band", facet: "conversion_maps", within: "performance" };
    expect(store.dispatchUnknown(style(tree, "none"))).toBeNull();
    expect(boxOf(store, PERFORMANCE, "conversion_maps")).toEqual([false, true]);
    expect(pressBox(store, PERFORMANCE, "conversion_maps")).toEqual([style(tree, null)]);
    expect(boxOf(store, PERFORMANCE, "conversion_maps")).toEqual([true, false]);
    expect(rulesOf(store)).toEqual(rules);
  });

  it("outranks the bundle's rule", () => {
    const store = withTheme();
    const bundle = { element: "band", facet: "regions" };
    expect(store.dispatchUnknown(style(bundle, "none"))).toBeNull();
    expect(boxOf(store, PERFORMANCE, "regions")).toEqual([false, false]);
    expect(pressBox(store, PERFORMANCE, "regions")).toEqual([
      style(groupOf(PERFORMANCE, "regions"), "inline"),
    ]);
    expect(boxOf(store, PERFORMANCE, "regions")).toEqual([true, false]);
    expect(boxesOf(store, "annotations", "regions").own).toEqual([false, false]);
    expect(boxOf(store, null, "regions")).toEqual([false, true]);
  });

  it("is removed by the bundle's press where it states otherwise", () => {
    const store = withTheme();
    const rules = rulesOf(store);
    expect(store.dispatchUnknown(style(groupOf(PERFORMANCE, "regions"), "none"))).toBeNull();
    expect(boxOf(store, null, "regions")).toEqual([false, true]);
    expect(pressBox(store, null, "regions")).toEqual([
      style(groupOf(PERFORMANCE, "regions"), null),
    ]);
    expect(boxOf(store, null, "regions")).toEqual([true, false]);
    expect(boxOf(store, PERFORMANCE, "regions")).toEqual([true, false]);
    expect(rulesOf(store)).toEqual(rules);
  });

  it("shows the hidden regions its frame holds with the regions' rule within the group", () => {
    const store = withTheme();
    const hidden = { element: "region" };
    expect(store.dispatchUnknown(style(hidden, "none"))).toBeNull();
    const content = { element: "region", within: PERFORMANCE };
    expect(boxOf(store, PERFORMANCE, "regions")).toEqual([false, false]);
    expect(pressBox(store, PERFORMANCE, "regions")).toEqual([style(content, "inline")]);
    expect(boxOf(store, PERFORMANCE, "regions")).toEqual([true, false]);
    expect(boxesOf(store, "annotations", "regions").own).toEqual([false, false]);
    expect(pressBox(store, PERFORMANCE, "regions")).toEqual([
      style(groupOf(PERFORMANCE, "regions"), "none"),
      style(content, null),
    ]);
    expect(rulesOf(store)).toEqual([
      { select: hidden, set: { display: "none" } },
      { select: groupOf(PERFORMANCE, "regions"), set: { display: "none" } },
    ]);
  });

  it("reads no empty band, a press over none writing its one rule alone", () => {
    const store = storeOf(MIXED);
    const rules = rulesOf(store);
    const regions = () => containerRow(store, FACSIMILE, "regions").control;
    const hint = "Group 'Facsimile' holds no regions.";
    expect([regions().pressed, regions().mixed, regions().hint]).toEqual([false, false, hint]);
    expect(pressBox(store, FACSIMILE, "regions")).toEqual([
      style(groupOf(FACSIMILE, "regions"), "inline"),
    ]);
    expect([regions().pressed, regions().mixed, regions().hint]).toEqual([true, false, hint]);
    expect(pressBox(store, FACSIMILE, "regions")).toEqual([
      style(groupOf(FACSIMILE, "regions"), null),
    ]);
    expect(rulesOf(store)).toEqual(rules);
  });

  /** The `add` of a region `id` named `name` of `timeline` over `[start, end]` of its own axis. */
  const regionOf = (timeline: string, id: string, name: string, start: number, end: number) => ({
    type: "add",
    into: { block: A, id: timeline },
    region: { id, name, start: [start, 1], end: [end, 1] },
  });
  /** A store of `fixture` the commands `commands` changed, each of which it must accept. */
  function edited(fixture: string, ...commands: object[]): Store {
    const store = storeOf(fixture);
    for (const command of commands) expect(store.dispatchUnknown(command)).toBeNull();
    return store;
  }
  const bundle = { element: "band", facet: "regions" };

  describe("on an ancestor line's bands", () => {
    const CHILD = "groups/group_child_member";
    const G = groupNamed(CHILD, "Second half");
    /** `group_child_member` with `piece`'s region "Cross" [4, 10] and the commands `more`. */
    const crossing = (...more: object[]) =>
      edited(CHILD, regionOf("piece", "cross", "Cross", 4, 10), ...more);
    const hint = (store: Store, group: string | null) =>
      containerRow(store, group, "regions").control.hint;

    it("reads the regions band of the ancestor line its frame holds", () => {
      const store = crossing();
      const rules = rulesOf(store);
      expect([boxOf(store, G, "regions"), hint(store, G)]).toEqual([[true, false], null]);
      expect([boxOf(store, null, "regions"), hint(store, null)]).toEqual([[true, false], null]);
      expect(pressBox(store, G, "regions")).toEqual([style(groupOf(G, "regions"), "none")]);
      expect(boxOf(store, G, "regions")).toEqual([false, false]);
      expect(boxOf(store, null, "regions")).toEqual([false, false]);
      expect(pressBox(store, G, "regions")).toEqual([style(groupOf(G, "regions"), null)]);
      expect(boxOf(store, G, "regions")).toEqual([true, false]);
      expect(rulesOf(store)).toEqual(rules);
      expect(pressBox(store, null, "regions")).toEqual([style(bundle, "none")]);
      expect([boxOf(store, G, "regions"), boxOf(store, null, "regions")]).toEqual([
        [false, false],
        [false, false],
      ]);
      expect(pressBox(store, null, "regions")).toEqual([style(bundle, null)]);
      expect(rulesOf(store)).toEqual(rules);
    });

    it("removes the ancestor's own rule hiding that band", () => {
      const own = ownOf("piece", "regions");
      const store = crossing(regionOf("second-half", "inner", "Inner", 0, 2));
      const rules = rulesOf(store);
      expect(store.dispatchUnknown(style(own, "none"))).toBeNull();
      expect([boxOf(store, G, "regions"), boxOf(store, null, "regions")]).toEqual([
        [false, true],
        [false, true],
      ]);
      expect(pressBox(store, G, "regions")).toEqual([style(own, null)]);
      expect([boxOf(store, G, "regions"), boxOf(store, null, "regions")]).toEqual([
        [true, false],
        [true, false],
      ]);
      expect(rulesOf(store)).toEqual(rules);
    });

    it("removes a rule within the ancestor's tree hiding that band", () => {
      const tree = { element: "band", facet: "regions", within: "piece" };
      const store = crossing(regionOf("second-half", "inner", "Inner", 0, 2));
      expect(store.dispatchUnknown(style(tree, "none"))).toBeNull();
      expect(boxOf(store, null, "regions")).toEqual([false, false]);
      expect(pressBox(store, null, "regions")).toEqual([style(tree, null)]);
      expect(boxOf(store, null, "regions")).toEqual([true, false]);
    });
  });

  describe("on a member's inherited maps", () => {
    const CHILD = "groups/group_child_member";
    const G = groupNamed(CHILD, "Second half");
    /** The unnamed LinearMap `tempo` (quarters to seconds) added to `piece`. */
    const tempo = {
      type: "add",
      into: { block: A, id: "piece" },
      map: {
        type: "LinearMap",
        id: "tempo",
        name: null,
        source_unit: "quarters",
        target_unit: "seconds",
        scalar: 1,
        offset: 0,
      },
    };
    const maps = (store: Store, group: string | null) => {
      const { control } = containerRow(store, group, "conversion_maps");
      return [control.pressed, control.mixed, control.hint];
    };

    it("reads the member's band drawing its ancestor's maps", () => {
      expect(maps(storeOf(CHILD), G)).toEqual([
        false,
        false,
        "Group 'Second half' holds no conversion maps.",
      ]);
      const store = edited(CHILD, tempo);
      const rules = rulesOf(store);
      expect([maps(store, G), maps(store, null)]).toEqual([
        [true, false, null],
        [true, false, null],
      ]);
      expect(mapsOn(store, "second-half")).toEqual(["tempo"]);
      expect(pressBox(store, G, "conversion_maps")).toEqual([
        style(groupOf(G, "conversion_maps"), "none"),
      ]);
      expect([boxOf(store, G, "conversion_maps"), boxOf(store, null, "conversion_maps")]).toEqual([
        [false, false],
        [false, false],
      ]);
      expect(mapsOn(store, "second-half")).toEqual([]);
      expect(pressBox(store, G, "conversion_maps")).toEqual([
        style(groupOf(G, "conversion_maps"), null),
      ]);
      expect(boxOf(store, G, "conversion_maps")).toEqual([true, false]);
      expect(rulesOf(store)).toEqual(rules);
    });

    it("keeps them where the ancestor's own band is hidden", () => {
      const store = edited(CHILD, tempo, style(ownOf("piece", "conversion_maps"), "none"));
      expect([maps(store, G), maps(store, null)]).toEqual([
        [true, false, null],
        [true, false, null],
      ]);
      expect(mapsOn(store, "second-half")).toEqual(["tempo"]);
    });
  });

  describe("on a member of two groups", () => {
    const SHARED = "bundles/bundle_groupstamp_shared_member";
    const P = groupNamed(SHARED, "Performance");
    const PAGE = groupNamed(SHARED, "Page");

    it("reads the member's band in each frame apart, a press removing the other frame's rule", () => {
      const store = edited(SHARED, regionOf("t", "motif", "Motif", 0, 2));
      const rules = rulesOf(store);
      expect(store.dispatchUnknown(style(groupOf(PAGE, "regions"), "none"))).toBeNull();
      expect([null, P, PAGE].map((group) => boxOf(store, group, "regions"))).toEqual([
        [false, true],
        [true, false],
        [false, false],
      ]);
      expect(store.dispatchUnknown(style(bundle, "none"))).toBeNull();
      expect(boxOf(store, null, "regions")).toEqual([false, false]);
      expect(pressBox(store, null, "regions")).toEqual([
        style(groupOf(PAGE, "regions"), null),
        style(bundle, null),
      ]);
      expect([null, P, PAGE].map((group) => boxOf(store, group, "regions"))).toEqual([
        [true, false],
        [true, false],
        [true, false],
      ]);
      expect(rulesOf(store)).toEqual(rules);
    });
  });
});

describe("the band list in the Properties tab", () => {
  let app: ReturnType<typeof mount> | undefined;
  let informed: string[] = [];

  afterEach(() => {
    if (app !== undefined) unmount(app);
    app = undefined;
    document.body.innerHTML = "";
  });

  function show(store: Store, element: ElementAddress): void {
    const live = liveStore(store);
    const subjects = () =>
      resolveSelection(live.view, selectionOf([{ block: A, ...element }]), null, fontMetrics);
    informed = [];
    app = mount(providing(PropertiesPanel), {
      target: document.body,
      context: posting(informed),
      props: {
        get view() {
          return live.view;
        },
        store,
        get block() {
          return selectedBlock(live.view, subjects());
        },
        get subjects() {
          return subjects();
        },
        editing: null,
        placement: null,
        drafts: new PropertyDrafts(),
      },
    });
    flushSync();
  }

  const table = () => document.querySelector<HTMLTableElement>('[data-testid="band-list"]');
  const boxes = () => [
    ...(table()?.querySelectorAll<HTMLInputElement>('input[name="band-visible"]') ?? []),
  ];
  const trees = () => [
    ...(table()?.querySelectorAll<HTMLInputElement>('input[name="band-visible-tree"]') ?? []),
  ];

  it("shows the bands below the form, and journals one style for a change", () => {
    const store = storeOf("styled_score_flow_inner");
    show(store, card("score"));
    expect(document.querySelector("form")?.compareDocumentPosition(table() as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(table()?.caption?.textContent).toBe("Bands");
    expect([...(table()?.tHead?.querySelectorAll("th") ?? [])].map((th) => th.textContent)).toEqual(
      ["Band", "Visible"],
    );
    expect(
      [...(table()?.tBodies[0]?.rows ?? [])].map((row) => [
        row.cells[0]?.textContent?.trim(),
        row.querySelector("input")?.getAttribute("aria-label"),
        row.querySelector("input")?.checked,
        row.querySelector("input")?.disabled,
      ]),
    ).toEqual([
      ["Children", "Children visible", true, false],
      ["Markers", "Markers visible", true, false],
      ["Conversion maps", "Conversion maps visible", true, false],
      ["Flow control", "Flow control visible", true, false],
      ["Regions", "Regions visible", true, false],
    ]);
    expect(
      trees().map((box) => [
        box.getAttribute("aria-label"),
        box.checked,
        box.indeterminate,
        box.disabled,
      ]),
    ).toEqual([
      // The bands of `a` and `b`, empty, are absent; their flow control bands are `score`'s.
      ["Children with its descendants visible", false, true, false],
      ["Markers with its descendants visible", false, true, false],
      ["Conversion maps with its descendants visible", false, true, false],
      ["Flow control with its descendants visible", true, false, false],
      ["Regions with its descendants visible", false, true, false],
    ]);
    const rules = store.view.blocks[A]?.manifest.graphical?.rules ?? [];
    const entries = store.listed.length;
    boxes()[4]?.click();
    flushSync();
    expect(store.listed.length).toBe(entries + 1);
    expect(store.listed.at(-1)?.entry).toMatchObject({ command: bandStyle("regions", "none") });
    expect(boxes()[4]?.checked).toBe(false);
    expect([trees()[4]?.checked, trees()[4]?.indeterminate]).toEqual([false, false]);
    trees()[4]?.click();
    flushSync();
    expect(store.listed.length).toBe(entries + 2);
    expect(store.listed.at(-1)?.changes).toBe(2);
    expect(store.view.blocks[A]?.manifest.graphical?.rules).toEqual([
      ...rules,
      {
        select: { element: "band", facet: "regions", within: "score" },
        set: { display: "inline" },
      },
    ]);
    expect([trees()[4]?.checked, trees()[4]?.indeterminate, boxes()[4]?.checked]).toEqual([
      true,
      false,
      true,
    ]);
    expect(informed).toEqual([]);
  });

  it("never disables a row, its hint beside its word", () => {
    show(storeOf("unknown_length_child"), { id: "score" });
    const hint = "Timeline 'score' holds no regions; its descendants hold some.";
    const regions = boxes().find((box) => box.value === "regions");
    expect(regions?.disabled).toBe(false);
    expect(regions?.title).toBe(hint);
    const described = document.getElementById(regions?.getAttribute("aria-describedby") ?? "");
    expect(described?.textContent).toBe(hint);
    expect(described?.closest("tr")?.contains(regions ?? null)).toBe(true);
    expect([...boxes(), ...trees()].some((box) => box.disabled)).toBe(false);
  });

  it("journals the commands of one press as one entry", () => {
    const store = atomicMovement();
    show(store, { id: "score" });
    const tree = () => trees().find((box) => box.value === "regions");
    const entries = store.listed.length;
    tree()?.click();
    flushSync();
    expect(store.listed.length).toBe(entries + 1);
    expect(tree()?.checked).toBe(true);
    tree()?.click();
    flushSync();
    expect(store.listed.length).toBe(entries + 2);
    expect(tree()?.checked).toBe(false);
    expect(informed).toEqual([]);
  });

  it.each([
    ["timeline editor of the timeline", { block: A, id: "score" }],
    ["bundle editor of its block", { block: A }],
  ] as const)("journals one press as one step inside the %s", (_, editor) => {
    const store = atomicMovement();
    expect(store.open(editor)).toBeNull();
    show(store, { id: "score" });
    const tree = () => trees().find((box) => box.value === "regions");
    tree()?.click();
    flushSync();
    expect(tree()?.checked).toBe(true);
    const entries = store.listed.length;
    const before = store.view;
    tree()?.click();
    flushSync();
    expect(store.listed.length).toBe(entries + 1);
    expect(store.listed.at(-1)?.changes).toBe(2);
    expect(tree()?.checked).toBe(false);
    store.undo();
    flushSync();
    expect(store.view).toBe(before);
    expect(tree()?.checked).toBe(true);
    expect(informed).toEqual([]);
  });

  it("shows the descendants' regions with one press inside the flow-control editor of the root", () => {
    const store = atomicMovement();
    expect(store.open({ block: A, id: "score" }, "flow")).toBeNull();
    show(store, { id: "score" });
    const tree = () => trees().find((box) => box.value === "regions");
    expect([tree()?.checked, tree()?.disabled]).toEqual([false, false]);
    const entries = store.listed.length;
    const before = store.view;
    tree()?.click();
    flushSync();
    expect(informed).toEqual([]);
    expect(store.listed.length).toBe(entries + 1);
    expect(store.listed.at(-1)?.changes).toBe(2);
    expect(store.view.blocks[A]?.manifest.graphical?.rules).toEqual([
      {
        select: { element: "band", facet: "regions", within: "score" },
        set: { display: "inline" },
      },
      { select: { element: "region", within: "score" }, set: { display: "inline" } },
    ]);
    expect(tree()?.checked).toBe(true);
    expect(boxesOf(store, "movement", "regions").own).toEqual([true, false]);
    store.undo();
    flushSync();
    expect(store.view).toBe(before);
    expect(tree()?.checked).toBe(false);
    expect(store.editing.map((editor) => editor.kind)).toEqual(["flow"]);
  });

  it("shows a virtual timeline's switches From the sources, a change journaling its rule", () => {
    const store = windowed();
    show(store, { id: "allegro_default" });
    expect([...(table()?.tHead?.querySelectorAll("th") ?? [])].map((th) => th.textContent)).toEqual(
      ["Band", "Visible", "From the sources"],
    );
    const sources = () => [
      ...(table()?.querySelectorAll<HTMLInputElement>('input[name="band-sources"]') ?? []),
    ];
    expect(
      sources().map((box) => [box.getAttribute("aria-label"), box.checked, box.disabled]),
    ).toEqual([
      ["Children from the sources visible", false, false],
      ["Conversion maps from the sources visible", false, false],
      ["Markers from the sources visible", false, false],
      ["Regions from the sources visible", false, false],
      ["Flow control from the sources visible", false, false],
    ]);
    const entries = store.listed.length;
    sources()[3]?.click();
    flushSync();
    expect(store.listed.length).toBe(entries + 1);
    expect(store.listed.at(-1)?.entry).toMatchObject({
      command: style(SOURCES("regions"), "inline"),
    });
    expect(sources()[3]?.checked).toBe(true);
    expect(informed).toEqual([]);
  });

  it("shows a bundle's facets, one box each, a change journaling the bundle's rule", () => {
    const store = storeOf("bundles/bundle_free_ids");
    show(store, {});
    expect([...(table()?.tHead?.querySelectorAll("th") ?? [])].map((th) => th.textContent)).toEqual(
      ["Band", "Visible"],
    );
    expect(trees()).toEqual([]);
    expect(
      boxes().map((box) => [box.getAttribute("aria-label"), box.checked, box.disabled]),
    ).toEqual([
      ["Children of every timeline visible", false, false],
      ["Conversion maps of every timeline visible", false, false],
      ["Markers of every timeline visible", true, false],
      ["Regions of every timeline visible", true, false],
      ["Flow control of every timeline visible", false, false],
    ]);
    const entries = store.listed.length;
    boxes()[3]?.click();
    flushSync();
    expect(store.listed.length).toBe(entries + 1);
    expect(store.listed.at(-1)?.entry).toMatchObject({
      command: style({ element: "band", facet: "regions" }, "none"),
    });
    expect(boxes()[3]?.checked).toBe(false);
    expect(informed).toEqual([]);
  });

  it("shows none for a region", () => {
    show(storeOf("styled_score_flow_inner"), { id: "intro" });
    expect(table()).toBeNull();
  });
});
