/**
 * A cut name's flag: its whole text, found through its drawn element, on a
 * box starting where the name starts and filled as the box holding the
 * name. The expected values are derived in `README.md` ("A cut name's flag").
 */

import type { Address } from "@timetoalign/tilie-core";
import { sameAddress } from "@timetoalign/tilie-core";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  draw,
  manifestLayer,
  TextMeasure,
} from "@timetoalign/tilie-layout";
import type { Declaration, Graphical } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import {
  flagDismissed,
  focusedNameOf,
  hoveredNameAt,
  type NameDrawing,
  nameDrawingOf,
  nameFlagOf,
} from "../src/nameFlag.ts";
import { load, metrics } from "./support.ts";

const measure = new TextMeasure(metrics);
const ATTRIBUTES = { x: "16", y: "1", "font-size": "11", fill: "#000000" };
const LONG =
  "The second half of the piece, its performance, and the recording that the performance was taken from";

/** `fixture` drawn by layout with the defaults, the application's `extra` and its own layer. */
function drawn(fixture: string, extra: readonly Graphical[] = [], places = {}): Drawing {
  const manifest = load(fixture);
  return draw(
    manifest,
    { ...DEFAULT_PLACEMENT, places },
    [DEFAULT_LAYER, ...extra, manifestLayer(manifest)],
    metrics,
  );
}

/** The indices of the names drawn at `address` in `drawing`, in drawing order. */
function namesAt(drawing: Drawing, address: Address): number[] {
  return drawing.elements.flatMap((element, index) =>
    element.type === "name" && sameAddress(element.address, address) ? [index] : [],
  );
}

describe("a cut name's flag", () => {
  const drawing = drawn("flow/virtual_cards", [], { allegro_default: {} });

  it("shows a virtual card's whole name on its card's fill, from the name's start", () => {
    const [index] = namesAt(drawing, { id: "allegro_default", part: ["name"] });
    const name = index === undefined ? undefined : drawing.elements[index];
    if (index === undefined || name?.type !== "name")
      throw new Error("allegro_default draws no name");
    expect(name.text).toBe("Allegro, default · unfolded …");
    expect(name.x).toBe(16);
    expect(nameFlagOf(drawing, index, ATTRIBUTES, measure)).toEqual({
      text: "Allegro, default · unfolded from Allegro",
      box: {
        x: 16,
        y: name.baseline - 10.21044921875 - 2.75,
        width: 217.38427734375,
        height: 18.3046875,
        fill: "#FFFFFF",
      },
      attributes: ATTRIBUTES,
    });
  });

  it("gives none for a name drawn whole, a label or no element", () => {
    const [whole] = namesAt(drawing, { id: "allegro", part: ["name"] });
    if (whole === undefined) throw new Error("allegro draws no name");
    expect(nameFlagOf(drawing, whole, ATTRIBUTES, measure)).toBeNull();
    const label = drawing.elements.findIndex(
      (element) => element.type === "label" && element.address.id === "allegro_default",
    );
    const found = drawing.elements[label];
    expect(found?.type === "label" && found.text).toBe("A");
    expect(nameFlagOf(drawing, label, ATTRIBUTES, measure)).toBeNull();
    expect(nameFlagOf(drawing, drawing.elements.length, ATTRIBUTES, measure)).toBeNull();
  });
});

describe("every cut name's flag", () => {
  const layer = (memberCard: Declaration): Graphical => ({
    rules: [
      {
        select: {
          addresses: [
            { id: "second-half", part: ["name"] },
            { id: "piece", part: ["name"] },
          ],
        },
        set: { content: LONG },
      },
      { select: { element: "ancestor_card" }, set: { fill: "#E8F5E9" } },
      { select: { element: "frame" }, set: { fill: "#E3F2FD" } },
      { select: { addresses: [{ id: "second-half", part: ["card"] }] }, set: memberCard },
    ],
  });

  /** For each name drawn at `id`, its flag's whole text, box x (the name's own x), width, height and fill. */
  function flagsOf(drawing: Drawing, id: string) {
    return namesAt(drawing, { id, part: ["name"] }).map((index) => {
      const name = drawing.elements[index];
      const flag = nameFlagOf(drawing, index, ATTRIBUTES, measure);
      if (name?.type !== "name" || flag === null) throw new Error(`${id}'s name has no flag`);
      return [
        flag.text,
        flag.box.x === name.x,
        flag.box.width,
        flag.box.height,
        flag.box.fill,
      ] as const;
    });
  }

  it("flags each cut name on the fill of the box holding it", () => {
    const drawing = drawn("groups/group_child_member", [layer({ fill: "#FFF8E1" })]);
    expect(flagsOf(drawing, "piece")).toEqual([
      [LONG, true, 568.86865234375, 18.3046875, "#E8F5E9"],
      [LONG, true, 465.43798828125, 14.9765625, "#FFF8E1"],
    ]);
    expect(flagsOf(drawing, "second-half")).toEqual([
      [LONG, true, 568.86865234375, 18.3046875, "#E8F5E9"],
      [LONG, true, 568.86865234375, 18.3046875, "#FFF8E1"],
    ]);
  });

  it("flags a hidden or unfilled card's names on the frame's fill", () => {
    const unfilled: readonly Declaration[] = [{ display: "none" }, { fill: "none" }];
    for (const memberCard of unfilled) {
      const drawing = drawn("groups/group_child_member", [layer(memberCard)]);
      expect(flagsOf(drawing, "piece").map((flag) => flag[4])).toEqual(["#E8F5E9", "#E3F2FD"]);
      expect(flagsOf(drawing, "second-half").map((flag) => flag[4])).toEqual([
        "#E8F5E9",
        "#E3F2FD",
      ]);
    }
  });

  it("walks outward past every box filled none to the first colour, else the canvas's", () => {
    const unfilled = (...elements: ("frame" | "ancestor_card" | "block")[]): Graphical => ({
      rules: elements.map((element) => ({ select: { element }, set: { fill: "none" } })),
    });
    const fills = (...elements: ("frame" | "ancestor_card" | "block")[]) => {
      const drawing = drawn("groups/group_child_member", [
        layer({ fill: "none" }),
        unfilled(...elements),
      ]);
      return ["piece", "second-half"].map((id) => flagsOf(drawing, id).map((flag) => flag[4]));
    };
    expect(fills("frame")).toEqual([
      ["#E8F5E9", "#E8F5E9"],
      ["#E8F5E9", "#E8F5E9"],
    ]);
    expect(fills("frame", "ancestor_card")).toEqual([
      ["#F3F4F6", "#F3F4F6"],
      ["#F3F4F6", "#F3F4F6"],
    ]);
    expect(fills("frame", "ancestor_card", "block")).toEqual([
      ["#FFFFFF", "#FFFFFF"],
      ["#FFFFFF", "#FFFFFF"],
    ]);
  });
});

describe("a flag hoverable, dismissible and shown on focus", () => {
  const drawing = drawn("flow/virtual_cards", [], { allegro_default: {} });
  const [index] = namesAt(drawing, { id: "allegro_default", part: ["name"] });
  if (index === undefined) throw new Error("allegro_default draws no name");
  const name = drawing.elements[index];
  if (name?.type !== "name") throw new Error("allegro_default draws no name");
  const hovered = nameDrawingOf(drawing, index);
  const flag = nameFlagOf(drawing, index, ATTRIBUTES, measure);
  if (hovered === null || flag === null) throw new Error("allegro_default's name has no flag");
  const at = (x: number) => ({ x, y: name.baseline });

  it("keeps the hovered name while the pointer lies on its flag's box", () => {
    expect([flag.box.x + flag.box.width, flag.box.y + flag.box.height - name.baseline]).toEqual([
      233.38427734375, 5.34423828125,
    ]);
    expect(hoveredNameAt(hovered, flag, at(116), null)).toBe(hovered);
    expect(hoveredNameAt(hovered, flag, at(233.38427734375), null)).toBe(hovered);
    expect(hoveredNameAt(hovered, flag, at(233.5), null)).toBeNull();
    expect(hoveredNameAt(null, flag, at(116), null)).toBeNull();
    expect(hoveredNameAt(hovered, null, at(116), null)).toBeNull();
  });

  it("gives the focused name of the one selected element or its name part", () => {
    expect(focusedNameOf(drawing, { id: "allegro_default" }, true)).toEqual(hovered);
    expect(focusedNameOf(drawing, { id: "allegro_default", part: ["name"] }, true)).toEqual(
      hovered,
    );
    expect(focusedNameOf(drawing, { id: "allegro_default" }, false)).toBeNull();
    expect(focusedNameOf(drawing, { id: "allegro" }, true)).toBeNull();
    expect(focusedNameOf(drawing, { id: "allegro_default", part: ["card"] }, true)).toBeNull();
    expect(focusedNameOf(drawing, null, true)).toBeNull();
  });

  it("stays hidden by Escape until the hovered name or the selection changes", () => {
    const selection = new Map([["a", {}]]);
    const other: NameDrawing = { ...hovered, key: "other" };
    const dismissal = { hover: hovered, selection };
    expect(flagDismissed(dismissal, hovered, selection)).toBe(true);
    expect(flagDismissed(dismissal, hovered, new Map())).toBe(true);
    expect(flagDismissed(dismissal, hovered, new Map([["a", {}]]))).toBe(false);
    expect(flagDismissed(dismissal, other, selection)).toBe(false);
    expect(flagDismissed(dismissal, null, selection)).toBe(false);
    expect(flagDismissed(null, hovered, selection)).toBe(false);
  });
});
