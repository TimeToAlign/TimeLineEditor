/** The canvas keys' walk through the drawing on the end-to-end workspaces. */

import { readFileSync } from "node:fs";
import path from "node:path";
import type { Address, Editing, View } from "@timetoalign/tilie-core";
import {
  bandAddress,
  cardAddress,
  createStore,
  isLoadError,
  readWorkspace,
} from "@timetoalign/tilie-core";
import { fontMetrics } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import {
  containerOf as containerIn,
  type DrawingOf,
  drawingOf,
  heldBy as heldIn,
  siblingsOf as siblingsIn,
} from "../src/index.ts";

/** The walk, measured with the schema package's font metrics as the canvas measures it. */
const siblingsOf = (view: View, address: Address, drawingOf: DrawingOf, editing: Editing | null) =>
  siblingsIn(view, address, drawingOf, editing, fontMetrics);
const heldBy = (view: View, address: Address, drawingOf: DrawingOf, editing: Editing | null) =>
  heldIn(view, address, drawingOf, editing, fontMetrics);
const containerOf = (view: View, address: Address, drawingOf: DrawingOf, editing: Editing | null) =>
  containerIn(view, address, drawingOf, editing, fontMetrics);

const MIXED = "bmixed0000";
const SONATA = "bshared000";
const SKETCHES = "bungroup00";
const SHARED = "btwogroups";
const STYLED = "gstyled000";

/** The view of the end-to-end workspace `name` (`e2e/fixtures/<name>.tle.json`). */
function viewOf(name: "bundles" | "groups"): View {
  const file = path.join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "e2e",
    "fixtures",
    `${name}.tle.json`,
  );
  const read = readWorkspace(readFileSync(file, "utf8"));
  if (isLoadError(read)) throw new Error(`${name}.tle.json is refused`);
  return createStore(read).view;
}

/** `view` with block `id` hidden. */
function hiding(view: View, id: string): View {
  const block = view.blocks[id];
  if (block === undefined) throw new Error(`no block ${id}`);
  return { ...view, blocks: { ...view.blocks, [id]: { ...block, hidden: true } } };
}

/** The drawing of each shown block of `view` as the canvas draws it (`drawingOf`); none for a hidden block. */
function drawingsOf(view: View): DrawingOf {
  return (id) => {
    const block = view.blocks[id];
    return block === undefined || block.hidden === true
      ? undefined
      : drawingOf(block, view.graphical, fontMetrics);
  };
}

const blockOf = (block: string): Address => ({ block });
const frame = (block: string, group: string): Address => ({ block, id: group });
const card = (block: string, timeline: string): Address => ({ block, ...cardAddress(timeline) });
const band = (
  block: string,
  timeline: string,
  facet: Parameters<typeof bandAddress>[1],
): Address => ({
  block,
  ...bandAddress(timeline, facet),
});
const bundleEditor = (block: string): Editing => ({ target: { block }, kind: "bundle" });
const groupEditor = (block: string, group: string): Editing => ({
  target: { block, id: group },
  kind: "group",
});

describe("blocks by index", () => {
  it("lists the shown blocks Mixed, Sonata, Sketches and Shared", () => {
    const view = viewOf("bundles");
    expect(siblingsOf(view, blockOf(SONATA), drawingsOf(view), null)).toEqual([
      blockOf(MIXED),
      blockOf(SONATA),
      blockOf(SKETCHES),
      blockOf(SHARED),
    ]);
  });

  it("leaves a hidden block out, which itself has none", () => {
    const view = hiding(viewOf("bundles"), SKETCHES);
    const drawingOf = drawingsOf(view);
    expect(siblingsOf(view, blockOf(SONATA), drawingOf, null)).toEqual([
      blockOf(MIXED),
      blockOf(SONATA),
      blockOf(SHARED),
    ]);
    expect(siblingsOf(view, blockOf(SKETCHES), drawingOf, null)).toBeNull();
    expect(heldBy(view, blockOf(SKETCHES), drawingOf, null)).toEqual([]);
  });

  it("gives a block no container", () => {
    const view = viewOf("bundles");
    expect(containerOf(view, blockOf(MIXED), drawingsOf(view), null)).toBeNull();
  });
});

describe("a block's items in its arrangement's order", () => {
  it("holds Mixed's frames and its ungrouped card", () => {
    const view = viewOf("bundles");
    const items = [frame(MIXED, "group_2"), frame(MIXED, "group_1"), card(MIXED, "annotations")];
    const drawingOf = drawingsOf(view);
    expect(heldBy(view, blockOf(MIXED), drawingOf, null)).toEqual(items);
    for (const item of items) {
      expect(containerOf(view, item, drawingOf, bundleEditor(MIXED))).toEqual(blockOf(MIXED));
      expect(siblingsOf(view, item, drawingOf, bundleEditor(MIXED))).toEqual(items);
    }
  });

  it("holds Sketches's cards in root order", () => {
    const view = viewOf("bundles");
    expect(heldBy(view, blockOf(SKETCHES), drawingsOf(view), null)).toEqual([
      card(SKETCHES, "pages"),
      card(SKETCHES, "recording"),
      card(SKETCHES, "score"),
    ]);
  });
});

describe("a frame's member cards top to bottom", () => {
  it("follows the graphical order of Mixed's frames", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    const editing = groupEditor(MIXED, "group_1");
    expect(heldBy(view, frame(MIXED, "group_1"), drawingOf, editing)).toEqual([
      card(MIXED, "score"),
      card(MIXED, "performance"),
    ]);
    expect(heldBy(view, frame(MIXED, "group_2"), drawingOf, bundleEditor(MIXED))).toEqual([
      card(MIXED, "page"),
      card(MIXED, "excerpt"),
    ]);
    expect(containerOf(view, card(MIXED, "performance"), drawingOf, editing)).toEqual(
      frame(MIXED, "group_1"),
    );
  });

  it("stacks Edition's cards Score, Page, Performance", () => {
    const view = viewOf("groups");
    const drawingOf = drawingsOf(view);
    const editing = groupEditor(STYLED, "group_1");
    const cards = [card(STYLED, "score"), card(STYLED, "page"), card(STYLED, "performance")];
    expect(heldBy(view, frame(STYLED, "group_1"), drawingOf, bundleEditor(STYLED))).toEqual(cards);
    expect(siblingsOf(view, card(STYLED, "page"), drawingOf, editing)).toEqual(cards);
    expect(containerOf(view, card(STYLED, "page"), drawingOf, editing)).toEqual(
      frame(STYLED, "group_1"),
    );
  });
});

describe("a card's bands top to bottom", () => {
  it("holds the present bands of the card's timeline", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    expect(heldBy(view, card(MIXED, "annotations"), drawingOf, bundleEditor(MIXED))).toEqual([
      band(MIXED, "annotations", "markers"),
      band(MIXED, "annotations", "regions"),
    ]);
    const bands = [
      band(SKETCHES, "score", "conversion_maps"),
      band(SKETCHES, "score", "markers"),
      band(SKETCHES, "score", "flow_control"),
    ];
    const editing: Editing = { target: { block: SKETCHES, id: "score" }, kind: "timeline" };
    expect(heldBy(view, card(SKETCHES, "score"), drawingOf, bundleEditor(SKETCHES))).toEqual(bands);
    expect(containerOf(view, bands[1] as Address, drawingOf, editing)).toEqual(
      card(SKETCHES, "score"),
    );
    expect(siblingsOf(view, bands[1] as Address, drawingOf, editing)).toEqual(bands);
  });
});

describe("a child timeline's bands", () => {
  it("are held by the child's timeline, which has no card", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    const child = { block: SONATA, id: "recapitulation_first" };
    const editing: Editing = { target: child, kind: "timeline" };
    const maps = band(SONATA, "recapitulation_first", "conversion_maps");
    expect(containerOf(view, maps, drawingOf, editing)).toEqual(child);
    expect(heldBy(view, child, drawingOf, editing)).toEqual([maps]);
    expect(siblingsOf(view, maps, drawingOf, editing)).toEqual([maps]);
  });
});

describe("a card shared by two frames", () => {
  it("holds the shared card first in the frame of g2 whichever editor is open", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    const members = [card(SHARED, "t"), card(SHARED, "v")];
    expect(heldBy(view, frame(SHARED, "g2"), drawingOf, bundleEditor(SHARED))).toEqual(members);
    expect(heldBy(view, frame(SHARED, "g2"), drawingOf, groupEditor(SHARED, "g2"))).toEqual(
      members,
    );
  });

  it("steps among the cards of the frame worked in", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    const shared = card(SHARED, "t");
    expect(siblingsOf(view, shared, drawingOf, groupEditor(SHARED, "g2"))).toEqual([
      shared,
      card(SHARED, "v"),
    ]);
    expect(siblingsOf(view, shared, drawingOf, groupEditor(SHARED, "g1"))).toEqual([
      shared,
      card(SHARED, "u"),
    ]);
    expect(containerOf(view, shared, drawingOf, groupEditor(SHARED, "g2"))).toEqual(
      frame(SHARED, "g2"),
    );
    expect(siblingsOf(view, shared, drawingOf, bundleEditor(SHARED))).toBeNull();
  });
});

const childrenEditor = (block: string, timeline: string): Editing => ({
  target: { block, id: timeline },
  kind: "children",
});

describe("the children in a timeline's children editor", () => {
  it("holds the edited timeline's children by start, the edited timeline their container", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    const editing = childrenEditor(SONATA, "exposition");
    const exposition = card(SONATA, "exposition");
    const children = [
      { block: SONATA, id: "exposition_first" },
      { block: SONATA, id: "exposition_second" },
    ];
    expect(heldBy(view, exposition, drawingOf, editing)).toEqual(children);
    expect(heldBy(view, element(SONATA, "exposition"), drawingOf, editing)).toEqual([]);
    for (const child of children) {
      expect(containerOf(view, child, drawingOf, editing)).toEqual(exposition);
      expect(siblingsOf(view, child, drawingOf, editing)).toEqual(children);
    }
    const pages = childrenEditor(SKETCHES, "pages");
    const leaves = ["page_1", "page_2", "page_3"].map((id) => element(SKETCHES, id));
    expect(heldBy(view, card(SKETCHES, "pages"), drawingOf, pages)).toEqual(leaves);
    for (const page of leaves) {
      expect(containerOf(view, page, drawingOf, pages)).toEqual(card(SKETCHES, "pages"));
    }
    expect(
      containerOf(view, children[0] as Address, drawingOf, timelineEditor(SONATA, "exposition")),
    ).toBeNull();
  });

  it("leaves the maps drawn on the children's lines out", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    const editing = childrenEditor(SONATA, "recapitulation");
    const recapitulation = card(SONATA, "recapitulation");
    const children = [
      { block: SONATA, id: "recapitulation_first" },
      { block: SONATA, id: "recapitulation_second" },
    ];
    expect(heldBy(view, recapitulation, drawingOf, editing)).toEqual(children);
    expect(containerOf(view, { block: SONATA, id: "cmap_4" }, drawingOf, editing)).toBeNull();
    expect(
      containerOf(
        view,
        children[0] as Address,
        drawingOf,
        timelineEditor(SONATA, "recapitulation"),
      ),
    ).toEqual(band(SONATA, "recapitulation", "children"));
  });
});

describe("no siblings", () => {
  it("gives the edited element and a block under an editor none", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    expect(siblingsOf(view, frame(SHARED, "g2"), drawingOf, groupEditor(SHARED, "g2"))).toBeNull();
    expect(siblingsOf(view, blockOf(SHARED), drawingOf, bundleEditor(SHARED))).toBeNull();
    expect(
      siblingsOf(view, card(SONATA, "exposition"), drawingOf, childrenEditor(SONATA, "exposition")),
    ).toBeNull();
  });
});

const timelineEditor = (block: string, timeline: string): Editing => ({
  target: { block, id: timeline },
  kind: "timeline",
});
const element = (block: string, id: string): Address => ({ block, id });

describe("a band's elements", () => {
  it("holds the regions Verse and Chorus by their start, without their labels", () => {
    const view = viewOf("bundles");
    expect(
      heldBy(
        view,
        band(MIXED, "annotations", "regions"),
        drawingsOf(view),
        timelineEditor(MIXED, "annotations"),
      ),
    ).toEqual([element(MIXED, "region_1"), element(MIXED, "region_2")]);
    const groups = viewOf("groups");
    expect(
      heldBy(
        groups,
        band(STYLED, "score", "regions"),
        drawingsOf(groups),
        timelineEditor(STYLED, "score"),
      ),
    ).toEqual([element(STYLED, "region_1")]);
  });

  it("holds each named timestamp once for its wedge and its label", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    expect(
      heldBy(
        view,
        band(MIXED, "annotations", "markers"),
        drawingOf,
        timelineEditor(MIXED, "annotations"),
      ),
    ).toEqual([element(MIXED, "timestamp_1"), element(MIXED, "timestamp_2")]);
    expect(
      heldBy(view, band(SHARED, "t", "markers"), drawingOf, timelineEditor(SHARED, "t")),
    ).toEqual([element(SHARED, "timestamp_1"), element(SHARED, "timestamp_2")]);
  });

  it("holds conversion maps that start together in drawing order, never an inherited one", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    expect(
      heldBy(
        view,
        band(MIXED, "score", "conversion_maps"),
        drawingOf,
        timelineEditor(MIXED, "score"),
      ),
    ).toEqual([element(MIXED, "cmap_1"), element(MIXED, "cmap_2")]);
    expect(
      heldBy(
        view,
        band(MIXED, "excerpt", "conversion_maps"),
        drawingOf,
        timelineEditor(MIXED, "excerpt"),
      ),
    ).toEqual([element(MIXED, "cmap_6")]);
  });

  it("holds the children's lines and the maps drawn on them", () => {
    const view = viewOf("bundles");
    expect(
      heldBy(
        view,
        band(SONATA, "recapitulation", "children"),
        drawingsOf(view),
        timelineEditor(SONATA, "recapitulation"),
      ),
    ).toEqual([
      element(SONATA, "recapitulation_first"),
      element(SONATA, "recapitulation_second"),
      element(SONATA, "cmap_4"),
    ]);
  });

  it("holds nothing where a press selects only parts", () => {
    const view = viewOf("bundles");
    expect(
      heldBy(
        view,
        band(MIXED, "score", "flow_control"),
        drawingsOf(view),
        timelineEditor(MIXED, "score"),
      ),
    ).toEqual([]);
    const groups = viewOf("groups");
    expect(
      heldBy(
        groups,
        band(STYLED, "score", "flow_control"),
        drawingsOf(groups),
        timelineEditor(STYLED, "score"),
      ),
    ).toEqual([]);
  });

  it("walks the regions in the timeline editor alone", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    const editing = timelineEditor(MIXED, "annotations");
    const regions = band(MIXED, "annotations", "regions");
    const verse = element(MIXED, "region_1");
    const chorus = element(MIXED, "region_2");
    expect(containerOf(view, chorus, drawingOf, editing)).toEqual(regions);
    expect(siblingsOf(view, verse, drawingOf, editing)).toEqual([verse, chorus]);
    expect(heldBy(view, regions, drawingOf, editing)[0]).toEqual(verse);
    expect(heldBy(view, verse, drawingOf, editing)).toEqual([]);
    expect(containerOf(view, verse, drawingOf, bundleEditor(MIXED))).toBeNull();
    expect(siblingsOf(view, verse, drawingOf, bundleEditor(MIXED))).toBeNull();
  });
});
