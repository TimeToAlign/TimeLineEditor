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
  containerOf,
  type Drawing,
  type DrawingOf,
  draw,
  heldBy,
  manifestLayer,
  siblingsOf,
} from "../src/index.ts";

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

/** The drawing of each shown block of `view` at its own placement; none for a hidden block. */
function drawingsOf(view: View): DrawingOf {
  const drawn = new Map<string, Drawing>();
  return (id) => {
    const block = view.blocks[id];
    if (block === undefined || block.hidden === true) return undefined;
    let drawing = drawn.get(id);
    if (drawing === undefined) {
      const { length, spacing, margin, places } = block;
      drawing = draw(
        block.manifest,
        {
          length,
          spacing,
          margin,
          width: null,
          height: null,
          places,
          arrangement: block.arrangement ?? null,
        },
        [manifestLayer(block.manifest)],
        fontMetrics,
      );
      drawn.set(id, drawing);
    }
    return drawing;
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

describe("no siblings", () => {
  it("gives the edited element and a block under an editor none", () => {
    const view = viewOf("bundles");
    const drawingOf = drawingsOf(view);
    expect(siblingsOf(view, frame(SHARED, "g2"), drawingOf, groupEditor(SHARED, "g2"))).toBeNull();
    expect(siblingsOf(view, blockOf(SHARED), drawingOf, bundleEditor(SHARED))).toBeNull();
  });

  it("lists no element of a band", () => {
    const view = viewOf("bundles");
    const editing: Editing = { target: { block: MIXED, id: "annotations" }, kind: "timeline" };
    expect(heldBy(view, band(MIXED, "annotations", "regions"), drawingsOf(view), editing)).toEqual(
      [],
    );
  });
});
