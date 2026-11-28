/** The maps a timeline inherits from its ancestors; every number is derived in tests/README.md. */

import { type Manifest, sameAddress } from "@timetoalign/tilie-core";
import { manifestElements } from "@timetoalign/tilie-core/drawing";
import { compareReal, Rational } from "@timetoalign/tilie-core/numbers";
import type { Graphical } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  type DrawnAxis,
  type DrawnElement,
  draw,
  manifestLayer,
} from "../src/index.ts";
import {
  at,
  BLOCK,
  build,
  drawWithoutAncestorCards,
  HIDDEN_ANCESTOR_CARDS,
  linearMap,
  load,
  metrics,
  quarters,
  set,
  target,
} from "./support.ts";

/** The `add` command for an unlocked quarters child, which grows its parent where it reaches past. */
const unlocked = (parent: string, id: string, offset: number, length: number) => {
  const [timeline] = load("bare").timelines;
  return {
    type: "add",
    into: target(parent),
    child: {
      ...timeline,
      id,
      name: null,
      offset: quarters(offset),
      length: quarters(length),
      locked: false,
    },
  };
};

/** The `add` command for an unlocked quarters child of unknown length. */
const unknown = (parent: string, id: string, offset: number) => {
  const [timeline] = load("bare").timelines;
  return {
    type: "add",
    into: target(parent),
    child: { ...timeline, id, name: null, offset: quarters(offset), length: null, locked: false },
  };
};

/** The `add` command for a region of `timeline` over `[start, end]` quarters. */
const region = (timeline: string, id: string, start: number, end: number) => ({
  type: "add",
  into: target(timeline),
  region: { id, name: null, start: quarters(start), end: quarters(end), meta: {} },
});

/** The `add` command for `g`'s TableMap `gamma` "Gamma", quarters to seconds over `[0, 16]`. */
const GAMMA = {
  type: "add",
  into: target("g"),
  map: {
    type: "TableMap",
    id: "gamma",
    name: "Gamma",
    source_unit: "quarters",
    target_unit: "seconds",
    x_values: [0, 16],
    y_values: [0, 8],
  },
};

/**
 * `g` 16 holding `gamma`, its child `p` holding `beta`, `p`'s children `c` holding `alpha` and `d`;
 * adding `c` grows `p` to 10.
 */
const manifest = build(
  "g",
  16,
  GAMMA,
  unlocked("g", "p", 4, 8),
  linearMap("p", "beta", "Beta"),
  unlocked("p", "c", 2, 8),
  linearMap("c", "alpha", "Alpha"),
  unlocked("p", "d", 8, 2),
);

const drawn = (shown: Manifest, ...extra: Graphical[]): Drawing =>
  draw(shown, DEFAULT_PLACEMENT, [DEFAULT_LAYER, ...extra, manifestLayer(shown)], metrics);

/** The axis of the line of `id`, in the card of the item `item` where given. */
function axisOf(drawing: Drawing, id: string, item?: string): DrawnAxis {
  const found = drawing.axes.find(
    (axis) => sameAddress(axis.address, at(id)) && (item === undefined || axis.card.item === item),
  );
  if (found === undefined) throw new Error(`no line of ${id}`);
  return found;
}

/** The maps core lists under the conversion maps band of `id`'s line, keyed with `id`. */
const listed = (shown: Manifest, id: string) =>
  manifestElements(shown)
    .filter((key) => key.type === "map" && key.timeline === id && key.inside.at(-1) === "band")
    .map((key) => key.address.id);

/** The drawn maps, in descriptor order. */
const maps = (drawing: Drawing) =>
  drawing.elements.flatMap((item) => (item.type === "map" ? [item] : []));

describe("a timeline's inherited maps", () => {
  const drawing = drawn(manifest);
  const x0 = axisOf(drawing, "g").xStart;
  const y = (id: string) => axisOf(drawing, id).line;

  it("draws each line's own maps, then its parent's, then its grandparent's, over its span", () => {
    expect(maps(drawing).map((map) => [map.address.id, map.xs, map.xe, map.yc])).toEqual([
      ["gamma", x0, x0 + 400, y("g") - 5.5],
      ["beta", x0 + 100, x0 + 350, y("p") - 5.5],
      ["gamma", x0 + 100, x0 + 350, y("p") - 10.5],
      ["alpha", x0 + 150, x0 + 350, y("c") - 5.5],
      ["beta", x0 + 150, x0 + 350, y("c") - 10.5],
      ["gamma", x0 + 150, x0 + 350, y("c") - 15.5],
      ["beta", x0 + 300, x0 + 350, y("d") - 5.5],
      ["gamma", x0 + 300, x0 + 350, y("d") - 10.5],
    ]);
  });

  it("gives an inherited map its own address and a map's style, unfaded", () => {
    const gammas = maps(drawing).filter((map) => map.address.id === "gamma");
    expect(gammas.map((map) => map.address)).toEqual([
      at("gamma"),
      at("gamma"),
      at("gamma"),
      at("gamma"),
    ]);
    const [own, ...inherited] = gammas;
    for (const map of inherited) expect(map.style).toEqual(own?.style);
  });

  it("lists each inherited map on the line's axis with its holder and its exact offset", () => {
    const listed = axisOf(drawing, "c").maps.map((map) => [
      map.id,
      map.owner,
      map.holder,
      map.offset,
    ]);
    expect(listed.map(([id, owner, holder]) => [id, owner, holder])).toEqual([
      ["alpha", "c", "c"],
      ["beta", "c", "p"],
      ["gamma", "c", "g"],
    ]);
    const offsets = listed.map(([, , , offset]) => offset);
    expect(
      [0, 2, 6].map((value, index) => compareReal(offsets[index] as Rational, Rational.of(value))),
    ).toEqual([0, 0, 0]);
  });

  it("keeps a descendant's inherited maps where its ancestor's band is hidden", () => {
    const hidden = drawn(manifest, {
      rules: [
        {
          select: { addresses: [{ id: "p", facet: "conversion_maps" }] },
          set: { display: "none" },
        },
      ],
    } as Graphical);
    const lines = (id: string) => axisOf(hidden, id).maps.map((map) => map.id);
    expect([lines("p"), lines("c"), lines("d")]).toEqual([
      [],
      ["alpha", "beta", "gamma"],
      ["beta", "gamma"],
    ]);
  });

  it("is listed by core under each timeline's conversion maps band", () => {
    const of = (id: string) => listed(manifest, id);
    expect([of("g"), of("p"), of("c"), of("d")]).toEqual([
      ["gamma"],
      ["beta", "gamma"],
      ["alpha", "beta", "gamma"],
      ["beta", "gamma"],
    ]);
  });
});

describe("an inherited map's stretch", () => {
  // `p` at 12 and `q` at 16 in `g` (16), both of unknown length, reaching 8 and 4 by a region.
  const clipped = build(
    "g",
    16,
    GAMMA,
    unknown("g", "p", 12),
    region("p", "r", 0, 8),
    unknown("g", "q", 16),
    region("q", "s", 0, 4),
  );
  const drawing = drawn(clipped);
  const x0 = axisOf(drawing, "g").xStart;
  const y = (id: string) => axisOf(drawing, id).line;

  it("is clipped where the ancestor ends inside the line, and empty where it ends at its start", () => {
    expect(maps(drawing).map((map) => [map.address.id, map.xs, map.xe, map.yc])).toEqual([
      ["gamma", x0, x0 + 400, y("g") - 5.5],
      ["gamma", x0 + 300, x0 + 400, y("p") - 5.5],
    ]);
    const owned = (id: string) =>
      axisOf(drawing, id).maps.map((map) => [map.id, map.owner, map.holder, String(map.offset)]);
    expect([owned("p"), owned("q")]).toEqual([[["gamma", "p", "g", "12"]], []]);
    expect([listed(clipped, "p"), listed(clipped, "q")]).toEqual([["gamma"], []]);
  });
});

describe("an ancestor of unknown length above a member's root", () => {
  // `p` at 4 in `g` (8 long), `g`'s length then unknown, `p` the member of the group `pair`.
  const grouped = build("g", 16, GAMMA, unlocked("g", "p", 4, 8), set("g", { length: null }), {
    type: "add",
    into: { block: BLOCK },
    group: { id: "pair", members: ["p"] },
  });
  const drawing = drawn(grouped, HIDDEN_ANCESTOR_CARDS);
  const line = axisOf(drawing, "p", "pair");

  it("bounds nothing: the member inherits its maps over its whole line", () => {
    const own = drawing.elements.filter(
      (item) => item.type === "map" && item.yc === line.line - 5.5,
    );
    expect(own.map((map) => (map.type === "map" ? [map.address.id, map.xs, map.xe] : []))).toEqual([
      ["gamma", line.xStart, line.xStart + 400],
    ]);
    expect(line.maps.map((map) => [map.id, map.owner, map.holder, String(map.offset)])).toEqual([
      ["gamma", "p", "g", "4"],
    ]);
    const inFrame = manifestElements(grouped).filter(
      (key) => key.type === "map" && key.timeline === "p" && key.group === "pair",
    );
    expect(inFrame.map((key) => key.address.id)).toEqual(["gamma"]);
  });
});

describe("a group member that is a child", () => {
  const drawing = drawWithoutAncestorCards("bundles/bundle_mixed");
  const excerpt = (axes: readonly DrawnAxis[]) => {
    const found = axes.find((axis) => sameAddress(axis.address, at("excerpt")));
    if (found === undefined) throw new Error("excerpt's line is not drawn");
    return found;
  };

  it("draws its parent's map on its own line, and the ancestor line none", () => {
    const line = excerpt(drawing.axes);
    const onLine = (item: DrawnElement) =>
      item.type === "map" && (item.address.id === "cmap_5" || item.address.id === "cmap_6");
    expect(
      drawing.elements.filter(onLine).map((map) => {
        if (map.type !== "map") throw new Error("not a map");
        return [map.address.id, map.xs, map.xe, map.yc];
      }),
    ).toEqual([
      ["cmap_6", line.xStart, line.xStart + 400, line.line - 5.5],
      ["cmap_5", line.xStart, line.xStart + 400, line.line - 10.5],
    ]);
    const recording = drawing.axes.find((axis) => sameAddress(axis.address, at("recording")));
    expect(recording?.maps).toEqual([]);
  });
});
