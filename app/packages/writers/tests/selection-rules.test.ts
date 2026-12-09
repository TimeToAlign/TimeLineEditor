/**
 * The editor Enter and the inspector's Edit button open on a selected band
 * (`openable`), drawn or not; the expected values are derived in
 * `README.md` ("Opening the selected band").
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import type { Address, Editing, Facet, View } from "@timetoalign/tilie-core";
import { createStore, isLoadError, readWorkspace, selectionOf } from "@timetoalign/tilie-core";
import { boxOf, type Drawing, editorOf } from "@timetoalign/tilie-layout";
import { fontMetrics } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import { drawingOf, openable } from "../src/index.ts";

/** The block Sketches, whose root `pages` is a segment line. */
const S = "bungroup00";

/** The view of the end-to-end `bundles` workspace, the generator's output. */
function viewOf(): View {
  const text = readFileSync(
    path.join(import.meta.dirname, "..", "..", "..", "e2e", "fixtures", "bundles.tle.json"),
    "utf8",
  );
  const read = readWorkspace(text);
  if (isLoadError(read)) throw new Error("bundles.tle.json is refused");
  return createStore(read).view;
}

function band(id: string, facet: Facet): Address {
  return { block: S, id, facet };
}

function timelineEditor(id: string): Editing {
  return { target: { block: S, id }, kind: "timeline" };
}

/** What Enter opens on the one selected `address`, read from Sketches's drawing. */
function opened(view: View, address: Address, editing: Editing | null): Address | null {
  const block = view.blocks[S];
  if (block === undefined) throw new Error("no block Sketches");
  const drawing: Drawing = drawingOf(block, view.graphical, fontMetrics);
  return openable(view, selectionOf([address]), () => drawing, editing);
}

describe("a band the drawing does not record", () => {
  it("is absent from Sketches's drawing: pages draws only its conversion_maps and markers bands", () => {
    const view = viewOf();
    const block = view.blocks[S];
    if (block === undefined) throw new Error("no block Sketches");
    const drawing = drawingOf(block, view.graphical, fontMetrics);
    const facets = drawing.boxes
      .filter((box) => box.kind === "band" && box.band?.timeline === "pages")
      .map((box) => box.band?.facet);
    expect(facets).toEqual(["conversion_maps", "markers"]);
    expect(boxOf(drawing, { id: "pages", facet: "children" })).toBeUndefined();
    expect(boxOf(drawing, { id: "pages", facet: "flow_control" })).toBeUndefined();
  });

  it("opens the children editor of pages from its children band", () => {
    const view = viewOf();
    const target = opened(view, band("pages", "children"), timelineEditor("pages"));
    expect(target).toEqual(band("pages", "children"));
    expect(target === null ? null : editorOf(target)).toEqual({
      target: { block: S, id: "pages" },
      kind: "children",
    });
  });

  it("opens the flow-control editor of pages from its flow control band", () => {
    const view = viewOf();
    const target = opened(view, band("pages", "flow_control"), timelineEditor("pages"));
    expect(target).toEqual(band("pages", "flow_control"));
    expect(target === null ? null : editorOf(target)).toEqual({
      target: { block: S, id: "pages" },
      kind: "flow",
    });
  });

  it("names the children band on the arranger too", () => {
    expect(opened(viewOf(), band("pages", "children"), null)).toEqual(band("pages", "children"));
  });
});

describe("a band the drawing records", () => {
  it("opens the flow-control editor of score from its flow control band", () => {
    const view = viewOf();
    expect(opened(view, band("score", "flow_control"), timelineEditor("score"))).toEqual(
      band("score", "flow_control"),
    );
  });

  it("opens nothing from pages's markers band in pages's own timeline editor", () => {
    expect(opened(viewOf(), band("pages", "markers"), timelineEditor("pages"))).toBeNull();
  });
});

describe("nothing opens", () => {
  it("inside a flow-control editor", () => {
    const editing: Editing = { target: { block: S, id: "score" }, kind: "flow" };
    expect(opened(viewOf(), band("pages", "children"), editing)).toBeNull();
  });

  it("for an address naming no band", () => {
    expect(opened(viewOf(), band("nosuch", "children"), timelineEditor("pages"))).toBeNull();
  });

  it("without the block's drawing", () => {
    const view = viewOf();
    const selection = selectionOf([band("pages", "children")]);
    expect(openable(view, selection, () => undefined, timelineEditor("pages"))).toBeNull();
  });
});
