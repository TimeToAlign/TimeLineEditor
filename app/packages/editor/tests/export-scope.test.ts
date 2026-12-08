/** What a graphic export draws; the expected values are derived in `README.md` ("Graphic export"). */

import type { Subject } from "@timetoalign/tilie-arranger";
import { resolveSelection } from "@timetoalign/tilie-arranger";
import type { Address, Block, CanvasArrangement, Store } from "@timetoalign/tilie-core";
import { selectionOf } from "@timetoalign/tilie-core";
import { boxOf } from "@timetoalign/tilie-layout";
import type { Cut, Placed } from "@timetoalign/tilie-writers";
import { drawingOf, nodePosition } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import { exportScope, fileStem } from "../src/inspector/export/scope.ts";
import { blockId, storeOf } from "./support.ts";

const A = blockId(0);
const B = blockId(1);
const CARD = { id: "bare", part: ["card"] } as const;

function store(): Store {
  return storeOf("bare", "bundles/bundle_arranged_roots");
}

function set(target: Store, block: string, values: Partial<Block>): void {
  const refused = target.dispatch({ type: "set", changes: [{ target: { block }, values }] });
  if (refused !== null) throw new Error(refused.code);
}

/** Arrange the workspace's blocks as `arrangement` says. */
function arrange(target: Store, arrangement: CanvasArrangement): void {
  const refused = target.dispatch({
    type: "set",
    changes: [{ target: {}, values: { arrangement } }],
  });
  if (refused !== null) throw new Error(refused.code);
}

/** The gap between two arranged blocks, as the arranger's README states it. */
const GAP = 32;

function subjectsOf(target: Store, addresses: readonly Address[]): Subject[] {
  return resolveSelection(target.view, selectionOf(addresses), null, fontMetrics, undefined);
}

/** The canvas's drawing and position of `block`: the oracle. */
function placedOf(target: Store, block: string): Placed {
  const found = target.view.blocks[block];
  if (found === undefined) throw new Error(`no block ${block}`);
  const drawing = drawingOf(found, target.view.graphical, fontMetrics, undefined, undefined);
  return { drawing, ...nodePosition(found, drawing), scale: found.scale };
}

/** The rectangle of the card of `bare` on the canvas. */
function cardRectangle(target: Store): Cut {
  const { drawing, x, y, scale } = placedOf(target, A);
  const box = boxOf(drawing, CARD);
  if (box === undefined) throw new Error("no card");
  return {
    x: x + box.x * scale,
    y: y + box.y * scale,
    width: box.width * scale,
    height: box.height * scale,
  };
}

/** The whole drawing of `block` on the canvas. */
function wholeRectangle(target: Store, block: string): Cut {
  const { drawing, x, y, scale } = placedOf(target, block);
  return { x, y, width: drawing.width * scale, height: drawing.height * scale };
}

describe("what is exported", () => {
  it("is every shown block whole with nothing selected, named after the workspace", () => {
    const target = store();
    expect(exportScope(target.view, [], fontMetrics, undefined)).toEqual({
      placed: [placedOf(target, A), placedOf(target, B)],
      cut: null,
      stem: "untitled",
    });
    set(target, B, { hidden: true });
    expect(exportScope(target.view, [], fontMetrics, undefined)).toEqual({
      placed: [placedOf(target, A)],
      cut: null,
      stem: "untitled",
    });
    set(target, A, { hidden: true });
    expect(exportScope(target.view, [], fontMetrics, undefined)).toBe(null);
  });

  it("is the selected blocks whole, in canvas order", () => {
    const target = store();
    expect(
      exportScope(target.view, subjectsOf(target, [{ block: B }]), fontMetrics, undefined),
    ).toEqual({
      placed: [placedOf(target, B)],
      cut: null,
      stem: "Arranged",
    });
    const both = subjectsOf(target, [{ block: B }, { block: A }]);
    expect(exportScope(target.view, both, fontMetrics, undefined)).toEqual({
      placed: [placedOf(target, A), placedOf(target, B)],
      cut: null,
      stem: "selection",
    });
  });

  it("cuts a selected card out of its block, at any scale", () => {
    const target = store();
    const card = [{ block: A, ...CARD }];
    const scope = exportScope(target.view, subjectsOf(target, card), fontMetrics, undefined);
    expect(scope).toEqual({
      placed: [placedOf(target, A)],
      cut: cardRectangle(target),
      stem: "Bare",
    });
    expect([scope?.cut?.width, scope?.cut?.height]).toEqual([458.5771484375, 49.37890625]);
    set(target, A, { scale: 2 });
    const scaled = exportScope(target.view, subjectsOf(target, card), fontMetrics, undefined);
    expect(scaled).toEqual({
      placed: [placedOf(target, A)],
      cut: cardRectangle(target),
      stem: "Bare",
    });
    expect([scaled?.cut?.width, scaled?.cut?.height]).toEqual([917.154296875, 98.7578125]);
  });

  it("cuts an element without a box to the card of its timeline", () => {
    const target = store();
    const origin = target.view.blocks[A]?.manifest.graphical?.timestamps?.find(
      (timestamp) => timestamp.name === "origin",
    );
    if (origin === undefined) throw new Error("no timestamp origin");
    const subjects = subjectsOf(target, [{ block: A, id: origin.id }]);
    expect(subjects.map((subject) => subject.box)).toEqual([null]);
    expect(exportScope(target.view, subjects, fontMetrics, undefined)).toEqual({
      placed: [placedOf(target, A)],
      cut: cardRectangle(target),
      stem: "origin",
    });
  });

  it("cuts a region to its timeline's card, and what no card holds to its whole block", () => {
    const target = storeOf("with_region", "conversion_maps__maps_whole_notes");
    const C = blockId(0);
    const M = blockId(1);
    const region = target.view.blocks[C]?.manifest.timelines[0]?.regions?.find(
      (found) => found.name === "theme",
    );
    if (region === undefined) throw new Error("no region theme");
    const subjects = subjectsOf(target, [{ block: C, id: region.id }]);
    expect(subjects.map((subject) => subject.box)).toEqual([null]);
    const { drawing, x, y, scale } = placedOf(target, C);
    const card = boxOf(drawing, { id: "clt_1", part: ["card"] });
    if (card === undefined) throw new Error("no card");
    expect(exportScope(target.view, subjects, fontMetrics, undefined)).toEqual({
      placed: [placedOf(target, C)],
      cut: {
        x: x + card.x * scale,
        y: y + card.y * scale,
        width: card.width * scale,
        height: card.height * scale,
      },
      stem: "theme",
    });
    const map = target.view.blocks[M]?.manifest.measure_maps?.[0];
    if (map === undefined) throw new Error("no MeasureMap");
    const mapped = subjectsOf(target, [{ block: M, id: map.id }]);
    expect(mapped.map((subject) => [subject.kind, subject.box])).toEqual([["element", null]]);
    expect(exportScope(target.view, mapped, fontMetrics, undefined)?.cut).toEqual(
      wholeRectangle(target, M),
    );
  });

  it("cuts the union of several subjects in several blocks", () => {
    const target = store();
    const card = cardRectangle(target);
    const whole = wholeRectangle(target, B);
    const left = Math.min(card.x, whole.x);
    const top = Math.min(card.y, whole.y);
    const right = Math.max(card.x + card.width, whole.x + whole.width);
    const bottom = Math.max(card.y + card.height, whole.y + whole.height);
    const subjects = subjectsOf(target, [{ block: A, ...CARD }, { block: B }]);
    expect(exportScope(target.view, subjects, fontMetrics, undefined)).toEqual({
      placed: [placedOf(target, A), placedOf(target, B)],
      cut: { x: left, y: top, width: right - left, height: bottom - top },
      stem: "selection",
    });
  });
});

describe("an arranged workspace", () => {
  /** `placed` moved to `(x, y)`. */
  const at = (placed: Placed, x: number, y: number): Placed => ({ ...placed, x, y });
  const width = ({ drawing, scale }: Placed) => drawing.width * scale;
  const height = ({ drawing, scale }: Placed) => drawing.height * scale;

  it("is placed where a horizontal canvas packs the blocks, and cut there", () => {
    const target = store();
    set(target, A, { x: 200, y: 100 });
    set(target, B, { x: 40, y: 300 });
    const [a, b] = [placedOf(target, A), placedOf(target, B)];
    arrange(target, { direction: "horizontal" });
    // The packing origin: the least x and the least y of the stated places.
    const origin = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) };
    const packedA = at(a, origin.x, origin.y);
    const packedB = at(b, origin.x + width(a) + GAP, origin.y);
    expect(exportScope(target.view, [], fontMetrics, undefined)).toEqual({
      placed: [packedA, packedB],
      cut: null,
      stem: "untitled",
    });
    const box = boxOf(a.drawing, CARD);
    if (box === undefined) throw new Error("no card");
    const subjects = subjectsOf(target, [{ block: A, ...CARD }]);
    expect(exportScope(target.view, subjects, fontMetrics, undefined)).toEqual({
      placed: [packedA],
      cut: {
        x: origin.x + box.x * a.scale,
        y: origin.y + box.y * a.scale,
        width: box.width * a.scale,
        height: box.height * a.scale,
      },
      stem: "Bare",
    });
  });

  it("is placed where a matrix packs the blocks, cell by cell", () => {
    const target = storeOf("bare", "bundles/bundle_arranged_roots", "with_region");
    const C = blockId(2);
    set(target, A, { x: 300, y: 50 });
    set(target, B, { x: 10, y: 400 });
    set(target, C, { x: 500, y: 700 });
    const [a, b, c] = [placedOf(target, A), placedOf(target, B), placedOf(target, C)];
    arrange(target, { direction: "matrix", columns: 2 });
    // Two columns: A and B in the first row, C below A; each at its cell's top left.
    const origin = { x: Math.min(a.x, b.x, c.x), y: Math.min(a.y, b.y, c.y) };
    const firstColumn = Math.max(width(a), width(c));
    const firstRow = Math.max(height(a), height(b));
    expect(exportScope(target.view, [], fontMetrics, undefined)?.placed).toEqual([
      at(a, origin.x, origin.y),
      at(b, origin.x + firstColumn + GAP, origin.y),
      at(c, origin.x, origin.y + firstRow + GAP),
    ]);
  });
});

describe("file stems", () => {
  it("keep letters, digits, -, _ and ., every other run one -, trimmed", () => {
    expect(
      ["Op. 106 / sketch", "Anonymous bundle", "Étude Nr. 3", "  ..a//b..  ", "///", ""].map(
        fileStem,
      ),
    ).toEqual(["Op.-106-sketch", "Anonymous-bundle", "Étude-Nr.-3", "a-b", "export", "export"]);
  });
});
