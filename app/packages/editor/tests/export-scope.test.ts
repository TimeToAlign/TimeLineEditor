/** What a graphic export draws; the expected values are derived in `README.md` ("Graphic export"). */

import type { Subject } from "@timetoalign/tilie-arranger";
import {
  boxOf,
  drawingOf,
  nodePosition,
  resolveSelection,
  selectionOf,
} from "@timetoalign/tilie-arranger";
import type { Address, Block, Store } from "@timetoalign/tilie-core";
import type { Cut, Placed } from "@timetoalign/tilie-writers";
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

  it("takes the whole drawing for a subject without a box", () => {
    const target = store();
    const origin = target.view.blocks[A]?.manifest.graphical?.timestamps?.find(
      (timestamp) => timestamp.name === "origin",
    );
    if (origin === undefined) throw new Error("no timestamp origin");
    const subjects = subjectsOf(target, [{ block: A, id: origin.id }]);
    expect(subjects.map((subject) => subject.box)).toEqual([null]);
    expect(exportScope(target.view, subjects, fontMetrics, undefined)).toEqual({
      placed: [placedOf(target, A)],
      cut: wholeRectangle(target, A),
      stem: "origin",
    });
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

describe("file stems", () => {
  it("keep letters, digits, -, _ and ., every other run one -, trimmed", () => {
    expect(
      ["Op. 106 / sketch", "Anonymous bundle", "Étude Nr. 3", "  ..a//b..  ", "///", ""].map(
        fileStem,
      ),
    ).toEqual(["Op.-106-sketch", "Anonymous-bundle", "Étude-Nr.-3", "a-b", "export", "export"]);
  });
});
