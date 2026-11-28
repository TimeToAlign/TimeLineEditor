import { type Manifest, type Part, sameAddress } from "@timetoalign/tilie-core";
import type { Rule } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  type DrawnElement,
  draw,
  type LeaderElement,
  type LineElement,
  manifestLayer,
  type RegionElement,
  type TextElement,
} from "../src/index.ts";
import { at, build, child, loadFile, metrics, quarters, target } from "./support.ts";

const [BLACK, GREY] = ["#000000", "#595959"];

/** The `add` command of the region `id` on `timeline`, from `start` to `end`, labelled `name`. */
const region = (timeline: string, id: string, start: number, end: number, name = id): object => ({
  type: "add",
  into: target(timeline),
  region: { id, name, start: quarters(start), end: quarters(end), meta: {} },
});

/** `manifest` with `rules` as its own `graphical.rules`. */
const ruled = (manifest: Manifest, ...rules: Rule[]): Manifest => ({
  ...manifest,
  graphical: { ...manifest.graphical, rules: [...(manifest.graphical?.rules ?? []), ...rules] },
});

const drawn = (manifest: Manifest): Drawing =>
  draw(manifest, DEFAULT_PLACEMENT, [DEFAULT_LAYER, manifestLayer(manifest)], metrics);

function found<T extends DrawnElement>(
  drawing: Drawing,
  type: T["type"],
  id: string,
  part?: Part,
): T {
  const address = part === undefined ? at(id) : at(id, part);
  const element = drawing.elements.find(
    (candidate): candidate is T =>
      candidate.type === type && sameAddress(candidate.address, address),
  );
  if (element === undefined) throw new Error(`no ${type} at ${id}`);
  return element;
}

const brace = (drawing: Drawing, id: string) => found<RegionElement>(drawing, "region", id);
const label = (drawing: Drawing, id: string) => found<TextElement>(drawing, "label", id, "label");
const strokes = (drawing: Drawing, ids: readonly string[]) =>
  ids.map((id) => brace(drawing, id).style.stroke);
const fills = (drawing: Drawing, ids: readonly string[]) =>
  ids.map((id) => label(drawing, id).style.fill);

/** README case 1: `a` 0–4, `b` 4–8, `c` 8–12, touching. */
const adjacent = (): Manifest =>
  build(
    "score",
    16,
    region("score", "a", 0, 4),
    region("score", "b", 4, 8),
    region("score", "c", 8, 12),
  );
const ABC = ["a", "b", "c"] as const;

describe("adjacent braces alternate in tone", () => {
  it("strokes the second of three adjacent braces in one row grey, its label too", () => {
    const drawing = drawn(adjacent());
    expect(ABC.map((id) => brace(drawing, id).yb)).toEqual([53.37890625, 53.37890625, 53.37890625]);
    expect(strokes(drawing, ABC)).toEqual([BLACK, GREY, BLACK]);
    expect(fills(drawing, ABC)).toEqual([BLACK, GREY, BLACK]);
  });

  it("counts each row on its own, by the lower ends of its regions' extents", () => {
    const drawing = drawn(
      build(
        "score",
        16,
        region("score", "a", 0, 8),
        region("score", "b", 4, 12),
        region("score", "c", 12, 16),
      ),
    );
    expect(ABC.map((id) => brace(drawing, id).yb)).toEqual([53.37890625, 75.85546875, 53.37890625]);
    expect(strokes(drawing, ABC)).toEqual([BLACK, BLACK, GREY]);
    expect(fills(drawing, ABC)).toEqual([BLACK, BLACK, GREY]);
  });

  it("counts a row of one band order across its lines", () => {
    const drawing = drawn(
      build(
        "score",
        16,
        child("score", "c1", 0, 7),
        child("score", "c2", 8, 8),
        region("c1", "a", 0, 7),
        region("c2", "b", 0, 8),
      ),
    );
    expect(["a", "b"].map((id) => brace(drawing, id).yb)).toEqual([28.5, 28.5]);
    expect(strokes(drawing, ["a", "b"])).toEqual([BLACK, GREY]);
    expect(fills(drawing, ["a", "b"])).toEqual([BLACK, GREY]);
  });

  it("carries a region's place to its label's leader", () => {
    const manifest = build(
      "score",
      16,
      region("score", "a", 0, 2, "a long label for the first"),
      region("score", "b", 2, 4, "b long label for the second"),
    );
    const leader = (drawing: Drawing) => found<LeaderElement>(drawing, "leader", "b", "leader");
    const red = (alternate: boolean): Rule => ({
      select: { element: "leader", alternate },
      set: { stroke: "#D62728" },
    });
    expect(leader(drawn(manifest)).style.stroke).toBe("#9CA3AF");
    expect(leader(drawn(ruled(manifest, red(true)))).style.stroke).toBe("#D62728");
    expect(leader(drawn(ruled(manifest, red(false)))).style.stroke).toBe("#9CA3AF");
  });

  it("gives way to a manifest's rule by its layer", () => {
    const black = drawn(
      ruled(adjacent(), { select: { element: "region" }, set: { stroke: BLACK } }),
    );
    expect(strokes(black, ABC)).toEqual([BLACK, BLACK, BLACK]);
    expect(fills(black, ABC)).toEqual([BLACK, GREY, BLACK]);
    const wide = drawn(
      ruled(adjacent(), {
        select: { element: "region", alternate: false },
        set: { "stroke-width": 2 },
      }),
    );
    expect(ABC.map((id) => brace(wide, id).style["stroke-width"])).toEqual([2, 1, 2]);
  });

  it("ranks with class, facet and coordinates, above position", () => {
    const drawing = drawn(
      ruled(
        adjacent(),
        { select: { element: "region", alternate: true }, set: { stroke: "#D62728" } },
        { select: { element: "region" }, set: { stroke: BLACK } },
      ),
    );
    expect(strokes(drawing, ABC)).toEqual([BLACK, "#D62728", BLACK]);
  });

  it("only paints: a rule naming alternate neither hides nor sizes", () => {
    const plain = drawn(adjacent());
    const drawing = drawn(
      ruled(adjacent(), {
        select: { alternate: true },
        set: { display: "none", "font-size": 20, stroke: "#0050EF" },
      }),
    );
    expect(brace(drawing, "b").style.stroke).toBe("#0050EF");
    expect(label(drawing, "b").style["font-size"]).toBe(9);
    const placed = (from: Drawing) =>
      ABC.map((id) => {
        const { x1, x2, xm, yb, ya } = brace(from, id);
        const { x, baseline } = label(from, id);
        return [x1, x2, xm, yb, ya, x, baseline];
      });
    expect(placed(drawing)).toEqual(placed(plain));
  });

  it("counts a region an elision leaves out", () => {
    const elision = {
      type: "add",
      into: target("score"),
      elision: { start: quarters(5), end: quarters(7), width: { canvas: 8 } },
      ids: ["gap_1"],
    };
    const drawing = drawn(
      build(
        "score",
        16,
        region("score", "a", 0, 4),
        region("score", "b", 4, 8),
        region("score", "c", 8, 12),
        elision,
      ),
    );
    const regions = drawing.elements.filter((item) => item.type === "region");
    expect(regions.map((item) => item.address.id)).toEqual(["a", "c"]);
    expect(strokes(drawing, ["a", "c"])).toEqual([BLACK, BLACK]);
    expect(fills(drawing, ["a", "c"])).toEqual([BLACK, BLACK]);
  });

  it("counts a region drawn more than once at each of its drawings", () => {
    const source = loadFile("flow/switched_card");
    const byHand = source.flow_maps?.find((flowMap) => flowMap.id === "by_hand");
    if (byHand === undefined) throw new Error("switched_card has the FlowMap by_hand");
    const abca = {
      ...byHand,
      id: "abca",
      name: null,
      chunks: ["section_a", "section_b", "section_c", "section_a"],
    };
    const manifest = ruled(
      { ...source, flow_maps: [...(source.flow_maps ?? []), abca] },
      { select: { addresses: [{ id: "allegro", part: ["card"] }] }, set: { flow: "abca" } },
      { select: { element: "region" }, set: { display: "inline" } },
    );
    const drawing = drawn(manifest);
    const braces = drawing.elements.filter((item): item is RegionElement => item.type === "region");
    const labels = drawing.elements.filter(
      (item): item is TextElement =>
        item.type === "label" && item.address.id?.startsWith("section_") === true,
    );
    expect(new Set(braces.map((item) => item.yb)).size).toBe(1);
    expect(braces.map((item) => [item.address.id, item.style.stroke])).toEqual([
      ["section_a", BLACK],
      ["section_b", GREY],
      ["section_c", BLACK],
      ["section_a", GREY],
    ]);
    expect(labels.map((item) => [item.text, item.style.fill])).toEqual([
      ["A", BLACK],
      ["B", GREY],
      ["C", BLACK],
      ["A", GREY],
    ]);
  });

  it("matches no element that is no region's", () => {
    const drawing = drawn(
      ruled(adjacent(), { select: { alternate: false }, set: { stroke: "#0050EF" } }),
    );
    expect(strokes(drawing, ABC)).toEqual(["#0050EF", GREY, "#0050EF"]);
    expect(found<LineElement>(drawing, "timeline", "score").style.stroke).toBe("#00CC00");
  });
});
