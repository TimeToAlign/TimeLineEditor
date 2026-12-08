import { describe, expect, it } from "vitest";
import { apply } from "../src/commands/apply.ts";
import { isCommandError, isLoadError, JournalMismatchError } from "../src/errors.ts";
import type { Anchor, ArrangementConflict, Column, Row } from "../src/manifest/arrangement.ts";
import {
  anchorsOf,
  arrangementInEffect,
  hasSharedRoot,
  itemOrder,
  rowOf,
  stackOf,
  stacksFromMatchClaims,
  structuresOf,
} from "../src/manifest/arrangement.ts";
import { manifestElements } from "../src/manifest/elements.ts";
import { memberDrawings } from "../src/manifest/files.ts";
import type { Manifest, Stack } from "../src/manifest/types.ts";
import { matchClaimColumns } from "../src/matches/columns.ts";
import { Rational } from "../src/number/rational.ts";
import type { Address } from "../src/workspace/address.ts";
import { readWorkspace, writeWorkspace } from "../src/workspace/file.ts";
import type { Workspace } from "../src/workspace/store.ts";
import { createStore } from "../src/workspace/store.ts";
import type { View } from "../src/workspace/view.ts";
import { columnsOf, createView } from "../src/workspace/view.ts";
import {
  A,
  block,
  changed,
  fileText,
  fixtureText,
  key,
  load,
  loadText,
  storeOf,
  testClock,
} from "./support.ts";

// ---------------------------------------------------------------- the builder

/** A child `[id, offset, length]` of a root, `null` for an unknown length. */
type Child = readonly [string, number, number | null];

interface Built {
  /** The roots by ID, each with its children; a root listed only as a member has none. */
  readonly roots?: { readonly [id: string]: readonly Child[] };
  /** The groups by ID, each with its members in display order. */
  readonly groups: { readonly [id: string]: readonly string[] };
  /** Roots holding no member and in no group. */
  readonly ungrouped?: readonly string[];
  /** Names given to groups and timelines by ID. */
  readonly names?: { readonly [id: string]: string };
  /** The manifest's item order, stated under its ID `arranged`. */
  readonly items?: readonly string[];
}

const pair = (value: number) => [value, 1];

/**
 * The manifest `Arranged`: roots of 200 quarters, fraction, their children as
 * given, every member that is no child a root of its own, and the groups,
 * each with its display order stated; with `items`, the ID `arranged` and
 * that item order stated under it.
 */
function built({ roots = {}, groups, ungrouped = [], names = {}, items }: Built): Manifest {
  const named = (id: string) => (names[id] === undefined ? {} : { name: names[id] });
  const timeline = (id: string, length: number | null, extra: object = {}) => ({
    id,
    ...named(id),
    unit: "quarters",
    number_type: "fraction",
    length: length === null ? null : pair(length),
    ...extra,
  });
  const children = new Set(Object.values(roots).flatMap((list) => list.map(([id]) => id)));
  const memberRoots = Object.values(groups)
    .flat()
    .filter((id) => !children.has(id) && !Object.hasOwn(roots, id));
  const child = ([id, offset, length]: Child) =>
    timeline(id, length, {
      offset: pair(offset),
      // A child of unknown length reaches 10 through one region.
      ...(length === null
        ? { regions: [{ id: `${id}_region`, start: pair(0), end: pair(10) }] }
        : {}),
    });
  const value = {
    timetoshare: "0.2.0",
    ...(items === undefined ? {} : { id: "arranged" }),
    name: "Arranged",
    timelines: [
      ...Object.entries(roots).map(([id, list]) =>
        timeline(id, 200, { children: list.map(child) }),
      ),
      ...[...new Set([...memberRoots, ...ungrouped])].map((id) => timeline(id, 200)),
    ],
    groups: Object.entries(groups).map(([id, members]) => ({ id, ...named(id), members })),
    // A group's members are held by ID; its display order is stated.
    graphical: {
      order: {
        ...Object.fromEntries(Object.entries(groups)),
        ...(items === undefined ? {} : { arranged: items }),
      },
    },
  };
  return loadText(fileText(value));
}

/** An exact quarter value. */
const q = (value: number) => Rational.of(BigInt(value));

const anchor = (group: string, root: string, member: string, start: number, end: number) => ({
  group,
  root,
  member,
  start: q(start),
  end: q(end),
});

/** `rowOf`, failing loudly on a conflict. */
function columned(manifest: Manifest, order: readonly string[]): Row {
  const found = rowOf(manifest, order);
  if ("reason" in found) throw new Error(found.reason);
  return found;
}

/**
 * `rowOf` where every item stands in a column of its own, which it asserts: the row without its
 * columns, those being its items one by one.
 */
function row(manifest: Manifest, order: readonly string[]): Omit<Row, "columns"> {
  const { columns, ...rest } = columned(manifest, order);
  expect(columns.map((column) => column.items)).toEqual(rest.row.map((id) => [id]));
  return rest;
}

/** A column's stretch on `root` from `start` to `end`, exact quarters. */
const stretch = (root: string, start: number, end: number) => ({
  root,
  start: q(start),
  end: q(end),
});

/** `rowOf`, failing loudly where the items stand side by side. */
function conflict(manifest: Manifest, order: readonly string[] = []): ArrangementConflict {
  const found = rowOf(manifest, order);
  if (!("reason" in found)) throw new Error(`no conflict: ${found.row.join(", ")}`);
  return found;
}

// ---------------------------------------------------------------- the manifests

const ITEMS = built({
  roots: { R: [["r1", 0, 10]] },
  groups: { G1: ["p1", "q1"], G2: ["r1"] },
  ungrouped: ["U"],
});
const FIRST_INSIDE = built({
  roots: {
    R: [
      ["r1", 0, 10],
      ["r2", 5, 10],
      ["r3", 20, 10],
    ],
  },
  groups: { G1: ["r1", "r2"], G2: ["r3"] },
});
const SPREAD = built({
  roots: {
    R: [
      ["r1", 0, 10],
      ["r2", 40, 10],
      ["r3", 80, 10],
    ],
  },
  groups: { G1: ["r1", "p1"], G2: ["r2", "p2"], G3: ["r3", "p3"] },
});
const OVERLAP = built({
  roots: {
    R: [
      ["r1", 0, 10],
      ["r2", 5, 10],
    ],
  },
  groups: { G1: ["r1"], G2: ["r2"] },
});
const TWO_ROOTS = built({
  roots: {
    R: [
      ["r1", 0, 10],
      ["r2", 20, 10],
    ],
    S: [
      ["s1", 0, 5],
      ["s2", 10, 5],
    ],
  },
  groups: { G1: ["r1", "x1", "s1"], G2: ["r2", "s2"] },
});

/** Case 14: the stretches order the groups in a cycle. */
const ROW_CYCLE = built({
  roots: {
    R: [
      ["r1", 0, 10],
      ["r2", 20, 10],
    ],
    S: [
      ["s1", 20, 10],
      ["s2", 0, 10],
    ],
  },
  groups: { G1: ["r1", "s1"], G2: ["r2", "s2"] },
});
/** Case 15: the groups order the roots in a cycle. */
const ROOT_CYCLE = built({
  roots: {
    R: [
      ["r1", 0, 10],
      ["r2", 20, 10],
    ],
    S: [
      ["s1", 0, 10],
      ["s2", 20, 10],
    ],
  },
  groups: { G1: ["r1", "s1"], G2: ["s2", "r2"] },
});

// ---------------------------------------------------------------- the rules

describe("the rules of items side by side", () => {
  it("lists the items and completes a stored order", () => {
    expect(itemOrder(ITEMS, [])).toEqual(["G1", "G2", "U"]);
    expect(itemOrder(ITEMS, ["U", "nope", "G2", "U"])).toEqual(["U", "G2", "G1"]);
  });

  it("lists the virtual timelines in no group as items, after the ungrouped roots", () => {
    // groups/virtual_member: the group performance (allegro_default, recording), the ungrouped
    // root allegro, the virtual timelines allegro_by_hand and allegro_single in no group.
    const manifest = load("groups/virtual_member.yaml");
    expect(itemOrder(manifest, [])).toEqual([
      "performance",
      "allegro",
      "allegro_by_hand",
      "allegro_single",
    ]);
    const order = ["allegro_single", "allegro_default", "allegro"];
    expect(itemOrder(manifest, order)).toEqual([
      "allegro_single",
      "allegro",
      "performance",
      "allegro_by_hand",
    ]);
    expect(row(manifest, order)).toEqual({
      row: ["allegro_single", "allegro", "performance", "allegro_by_hand"],
      roots: [],
      above: [],
      anchors: [],
    });
  });

  it("anchors a group on a root by its first member inside it", () => {
    const expected: Anchor[] = [anchor("G1", "R", "r1", 0, 10), anchor("G2", "R", "r3", 20, 30)];
    expect(anchorsOf(FIRST_INSIDE)).toEqual(expected);
    expect(row(FIRST_INSIDE, [])).toEqual({
      row: ["G1", "G2"],
      roots: ["R"],
      above: [],
      anchors: expected,
    });
  });

  it("sums the offsets down to a grandchild", () => {
    const manifest = loadText(
      fileText({
        timetoshare: "0.2.0",
        name: "Arranged",
        timelines: [
          {
            id: "R",
            unit: "quarters",
            number_type: "fraction",
            length: pair(200),
            children: [
              {
                id: "P",
                unit: "quarters",
                number_type: "fraction",
                length: pair(50),
                offset: pair(100),
                children: [
                  {
                    id: "m",
                    unit: "quarters",
                    number_type: "fraction",
                    length: pair(10),
                    offset: pair(5),
                  },
                ],
              },
              {
                id: "r2",
                unit: "quarters",
                number_type: "fraction",
                length: pair(10),
                offset: pair(50),
              },
            ],
          },
        ],
        groups: [
          { id: "G1", members: ["m"] },
          { id: "G2", members: ["r2"] },
        ],
      }),
    );
    expect(row(manifest, [])).toEqual({
      row: ["G2", "G1"],
      roots: ["R"],
      above: [],
      anchors: [anchor("G2", "R", "r2", 50, 60), anchor("G1", "R", "m", 105, 115)],
    });
  });

  it("takes no root member as an anchor", () => {
    const manifest = built({ roots: { R: [["r1", 0, 10]] }, groups: { G1: ["R"], G2: ["r1"] } });
    expect(anchorsOf(manifest)).toEqual([anchor("G2", "R", "r1", 0, 10)]);
    // One group hangs on R, so it is no shared root and is not drawn once.
    expect(row(manifest, [])).toEqual({ row: ["G1", "G2"], roots: [], above: [], anchors: [] });
  });

  it("ends a member of unknown length where it is drawn", () => {
    const manifest = built({
      roots: {
        R: [
          ["r1", 0, null],
          ["r2", 10, 10],
        ],
      },
      groups: { G1: ["r1"], G2: ["r2"] },
    });
    expect(row(manifest, ["G2", "G1"])).toEqual({
      row: ["G1", "G2"],
      roots: ["R"],
      above: [],
      anchors: [anchor("G1", "R", "r1", 0, 10), anchor("G2", "R", "r2", 10, 20)],
    });
  });

  it("orders the row by the stretches", () => {
    expect(row(SPREAD, ["G3", "G1", "G2"])).toEqual({
      row: ["G1", "G2", "G3"],
      roots: ["R"],
      above: [],
      anchors: [
        anchor("G1", "R", "r1", 0, 10),
        anchor("G2", "R", "r2", 40, 50),
        anchor("G3", "R", "r3", 80, 90),
      ],
    });
  });

  it("allows touching", () => {
    const manifest = built({
      roots: {
        R: [
          ["r1", 0, 10],
          ["r2", 10, 10],
        ],
      },
      groups: { G1: ["r1"], G2: ["r2"] },
    });
    expect(row(manifest, ["G2", "G1"])).toMatchObject({ row: ["G1", "G2"], roots: ["R"] });
  });

  it("stacks two roots by the groups", () => {
    expect(row(TWO_ROOTS, ["G2", "G1"])).toEqual({
      row: ["G1", "G2"],
      roots: ["R", "S"],
      above: [["R", "S"]],
      anchors: [
        anchor("G1", "R", "r1", 0, 10),
        anchor("G1", "S", "s1", 0, 5),
        anchor("G2", "R", "r2", 20, 30),
        anchor("G2", "S", "s2", 10, 15),
      ],
    });
    const apart = built({
      roots: {
        R: [
          ["r1", 0, 10],
          ["r2", 10, 10],
        ],
        S: [
          ["s1", 0, 5],
          ["s2", 30, 10],
        ],
      },
      groups: { G1: ["r1", "s1"], G2: ["r2", "s2"] },
    });
    expect(row(apart, ["G2", "G1"])).toMatchObject({ row: ["G1", "G2"], roots: ["R", "S"] });
  });

  it("keeps the stored order where the stretches leave it free", () => {
    const manifest = built({
      roots: {
        R: [
          ["r1", 20, 10],
          ["r2", 0, 10],
        ],
        S: [
          ["s1", 20, 10],
          ["s2", 50, 10],
        ],
      },
      groups: { G1: ["r1", "s1"], G2: ["r2"], G3: ["s2"] },
    });
    expect(row(manifest, ["G1", "G2", "G3"])).toMatchObject({
      row: ["G2", "G1", "G3"],
      roots: ["R", "S"],
    });
  });

  it("orders the shared roots by the anchors on shared roots alone", () => {
    const manifest = built({
      roots: {
        R: [
          ["r1", 0, 10],
          ["r2", 20, 10],
        ],
        S: [["s1", 0, 10]],
        T: [
          ["t1", 0, 10],
          ["t2", 20, 10],
        ],
      },
      groups: { G1: ["r1", "t1"], G2: ["r2", "s1", "t2"] },
    });
    // S hangs one group alone: no shared root, and G2's anchor on it orders nothing.
    expect(row(manifest, ["G2", "G1"])).toMatchObject({
      row: ["G1", "G2"],
      roots: ["R", "T"],
      above: [["R", "T"]],
    });
  });

  it("keeps the stored order of items hanging on no shared root", () => {
    // G2 alone hangs on R: R keeps its ancestor card behind G2's frame.
    expect(row(ITEMS, ["U", "G2", "G1"])).toEqual({
      row: ["U", "G2", "G1"],
      roots: [],
      above: [],
      anchors: [],
    });
  });

  it("starts the roots no group orders from the places of their first groups", () => {
    // R is shared by G2 and G4, S by G1 and G3; no group hangs on both. S's first group G1 stands
    // before R's first group G2, so S comes first, though R comes first by name.
    const manifest = built({
      roots: {
        R: [
          ["r1", 0, 10],
          ["r2", 20, 10],
        ],
        S: [
          ["s1", 0, 10],
          ["s2", 20, 10],
        ],
      },
      groups: { G1: ["s1"], G2: ["r1"], G3: ["s2"], G4: ["r2"] },
    });
    expect(row(manifest, [])).toMatchObject({
      row: ["G1", "G2", "G3", "G4"],
      roots: ["S", "R"],
      above: [],
    });
    expect(row(manifest, ["G2", "G1", "G4", "G3"])).toMatchObject({
      row: ["G2", "G1", "G4", "G3"],
      roots: ["R", "S"],
    });
  });

  it("takes the items in name order, then by ID", () => {
    // Groups by title, else ID; ungrouped roots by name, else ID; ties by ID.
    const manifest = built({
      groups: { G1: ["p1"], G2: ["p2"], G3: ["p3"], G4: ["p4"] },
      ungrouped: ["U1", "U2"],
      names: { G1: "Theme B", G2: "Theme A", G4: "Theme A", U1: "Zeta", U2: "Alpha" },
    });
    expect(itemOrder(manifest, [])).toEqual(["G3", "G2", "G4", "G1", "U2", "U1"]);
  });

  it("stands overlapping stretches in one column", () => {
    const one: Column = {
      items: ["G1", "G2"],
      anchors: [anchor("G1", "R", "r1", 0, 10)],
      stretches: [stretch("R", 0, 15)],
    };
    expect(columned(OVERLAP, [])).toEqual({
      row: ["G1", "G2"],
      columns: [one],
      roots: ["R"],
      above: [],
      anchors: [anchor("G1", "R", "r1", 0, 10), anchor("G2", "R", "r2", 5, 15)],
    });
    expect(columned(OVERLAP, ["G2", "G1"]).columns).toEqual([
      { items: ["G2", "G1"], anchors: [anchor("G2", "R", "r2", 5, 15)], stretches: one.stretches },
    ]);
  });

  it("joins columns whose stretches overlap, again and again", () => {
    const manifest = built({
      roots: {
        R: [
          ["r1", 0, 10],
          ["r2", 30, 10],
          ["r3", 15, 10],
        ],
        S: [
          ["s1", 0, 10],
          ["s2", 5, 10],
        ],
      },
      groups: { G1: ["r1", "s1"], G2: ["r2", "s2"], G3: ["r3"] },
    });
    const found = columned(manifest, []);
    expect(found.row).toEqual(["G1", "G2", "G3"]);
    expect(found.columns).toEqual([
      {
        items: ["G1", "G2", "G3"],
        anchors: [anchor("G1", "R", "r1", 0, 10), anchor("G1", "S", "s1", 0, 10)],
        stretches: [stretch("R", 0, 40), stretch("S", 0, 15)],
      },
    ]);
    expect(found.roots).toEqual(["R", "S"]);
    expect(found.above).toEqual([["R", "S"]]);
  });

  it("refuses stretches ordering the groups in a cycle", () => {
    const two = ROW_CYCLE;
    expect(conflict(two)).toEqual({
      groups: ["G1", "G2"],
      roots: ["R", "S"],
      reason: 'on "R" "G1" comes first, on "S" "G2"',
    });
    expect(conflict(two, ["G2", "G1"])).toEqual({
      groups: ["G2", "G1"],
      roots: ["S", "R"],
      reason: 'on "S" "G2" comes first, on "R" "G1"',
    });
    // G3 lies after both on R, so only follows the cycle.
    const followed = built({
      roots: {
        R: [
          ["r1", 0, 10],
          ["r2", 20, 10],
          ["r3", 50, 10],
        ],
        S: [
          ["s1", 20, 10],
          ["s2", 0, 10],
        ],
      },
      groups: { G1: ["r1", "s1"], G2: ["r2", "s2"], G3: ["r3"] },
    });
    expect(conflict(followed, ["G3", "G1", "G2"])).toEqual({
      groups: ["G1", "G2"],
      roots: ["R", "S"],
      reason: 'on "R" "G1" comes first, on "S" "G2"',
    });
    const three = built({
      roots: {
        R: [
          ["r1", 0, 10],
          ["r2", 20, 10],
        ],
        S: [
          ["s1", 0, 10],
          ["s2", 20, 10],
        ],
        T: [
          ["t1", 0, 10],
          ["t2", 20, 10],
        ],
      },
      groups: { G1: ["r1", "t2"], G2: ["r2", "s1"], G3: ["s2", "t1"] },
    });
    expect(conflict(three)).toEqual({
      groups: ["G1", "G2", "G3"],
      roots: ["R", "S", "T"],
      reason: 'on "R" "G1" comes before "G2", on "S" "G2" before "G3", on "T" "G3" before "G1"',
    });
  });

  it("refuses groups ordering the roots in a cycle", () => {
    const manifest = ROOT_CYCLE;
    const cycle = {
      groups: ["G1", "G2"],
      roots: ["R", "S"],
      reason: '"G1" holds "R" above "S", "G2" holds "S" above "R"',
    };
    expect(conflict(manifest)).toEqual(cycle);
    // A comes first by name and only follows the cycle: G3 holds R above it.
    const below = built({
      roots: {
        A: [
          ["a1", 0, 10],
          ["a2", 20, 10],
        ],
        R: [
          ["r1", 0, 10],
          ["r2", 20, 10],
          ["r3", 40, 10],
        ],
        S: [
          ["s1", 0, 10],
          ["s2", 20, 10],
        ],
      },
      groups: { G1: ["r1", "s1"], G2: ["s2", "r2"], G3: ["r3", "a1"], G4: ["a2"] },
    });
    expect(conflict(below)).toEqual(cycle);
  });
});

// ---------------------------------------------------------------- the fixtures

/** The bundle fixture `bundles/<name>.yaml`, read as core reads any manifest file. */
const bundle = (name: string) => loadText(fixtureText(`bundles/${name}.yaml`), name);

describe("the rules on the arranged fixtures", () => {
  it("arranges bundle_arranged_roots side by side", () => {
    const manifest = bundle("bundle_arranged_roots");
    // The score's values are exact fractions (`anchor`), the session's binary64 numbers: a
    // Rational never equals a number, so either kind on the wrong axis fails.
    const onSession = (group: string, member: string, start: number, end: number) => ({
      group,
      root: "session",
      member,
      start,
      end,
    });
    expect(row(manifest, ["page", "group_3", "group_1", "group_2"])).toEqual({
      row: ["page", "group_1", "group_2", "group_3"],
      roots: ["score", "session"],
      above: [["score", "session"]],
      anchors: [
        anchor("group_1", "score", "exposition", 0, 16),
        onSession("group_1", "take_a", 0, 30),
        anchor("group_2", "score", "development", 16, 32),
        anchor("group_3", "score", "recapitulation", 32, 48),
        onSession("group_3", "take_b", 100, 130),
      ],
    });
  });

  it("stands bundle_arranged_conflict's overlapping groups in one column", () => {
    const manifest = bundle("bundle_arranged_conflict");
    const spanned = [stretch("score", 0, 24)];
    expect(columned(manifest, [])).toEqual({
      row: ["group_1", "group_2"],
      columns: [
        {
          items: ["group_1", "group_2"],
          anchors: [anchor("group_1", "score", "theme_a", 0, 16)],
          stretches: spanned,
        },
      ],
      roots: ["score"],
      above: [],
      anchors: [
        anchor("group_1", "score", "theme_a", 0, 16),
        anchor("group_2", "score", "theme_b", 8, 24),
      ],
    });
    expect(columned(manifest, ["group_2", "group_1"]).columns).toEqual([
      {
        items: ["group_2", "group_1"],
        anchors: [anchor("group_2", "score", "theme_b", 8, 24)],
        stretches: spanned,
      },
    ]);
  });
});

describe("one under another", () => {
  it("is never refused: a column of every group linked through a shared root", () => {
    const [cycled] = stackOf(ROW_CYCLE, []);
    expect(cycled).toEqual({
      row: ["G1", "G2"],
      columns: [
        {
          items: ["G1", "G2"],
          anchors: [anchor("G1", "R", "r1", 0, 10), anchor("G1", "S", "s1", 20, 30)],
          stretches: [stretch("R", 0, 30), stretch("S", 0, 30)],
        },
      ],
      roots: ["R", "S"],
      above: [["R", "S"]],
      anchors: [
        anchor("G1", "R", "r1", 0, 10),
        anchor("G1", "S", "s1", 20, 30),
        anchor("G2", "R", "r2", 20, 30),
        anchor("G2", "S", "s2", 0, 10),
      ],
    });
    const stacked = stackOf(ROOT_CYCLE, []);
    expect(stacked.map(({ columns, roots }) => ({ columns, roots }))).toEqual([
      {
        columns: [
          {
            items: ["G1", "G2"],
            anchors: [anchor("G1", "R", "r1", 0, 10), anchor("G1", "S", "s1", 0, 10)],
            stretches: [stretch("R", 0, 30), stretch("S", 0, 30)],
          },
        ],
        roots: ["R", "S"],
      },
    ]);
  });

  it("stands an item linked to none alone, and two linked sets apart", () => {
    const withLoose = built({
      roots: {
        R: [
          ["r1", 0, 10],
          ["r2", 20, 10],
        ],
        S: [
          ["s1", 20, 10],
          ["s2", 0, 10],
        ],
      },
      groups: { G1: ["r1", "s1"], G2: ["r2", "s2"] },
      ungrouped: ["U"],
    });
    expect(stackOf(withLoose, []).map(({ row: items, roots }) => ({ items, roots }))).toEqual([
      { items: ["G1", "G2"], roots: ["R", "S"] },
      { items: ["U"], roots: [] },
    ]);
    const apart = built({
      roots: {
        R: [
          ["r1", 0, 10],
          ["r2", 20, 10],
        ],
        S: [
          ["s1", 0, 10],
          ["s2", 0, 5],
        ],
      },
      groups: { G1: ["r1"], G2: ["r2"], G3: ["s1"], G4: ["s2"] },
    });
    expect(stackOf(apart, []).map(({ row: items, roots }) => ({ items, roots }))).toEqual([
      { items: ["G1", "G2"], roots: ["R"] },
      { items: ["G3", "G4"], roots: ["S"] },
    ]);
  });
});

describe("the rules memoised", () => {
  it("decides once per manifest object and stored order, the order compared by value", () => {
    const stacked = stackOf(OVERLAP, []);
    expect(stackOf(OVERLAP, [])).toBe(stacked);
    expect(stackOf(OVERLAP, ["G2"])).toBe(stackOf(OVERLAP, ["G2"]));
    expect(rowOf(OVERLAP, ["G2"])).toBe(rowOf(OVERLAP, ["G2"]));
    const copy: Manifest = { ...OVERLAP };
    expect(stackOf(copy, [])).not.toBe(stacked);
    expect(stackOf(copy, [])).toEqual(stacked);
  });
});

describe("the arrangement in effect", () => {
  it("arranges a block stating none side by side where a root is shared", () => {
    const byDefault = { direction: "horizontal", order: [] };
    expect(hasSharedRoot(FIRST_INSIDE)).toBe(true);
    expect(arrangementInEffect(FIRST_INSIDE, null)).toEqual(byDefault);
    expect(arrangementInEffect(FIRST_INSIDE, undefined)).toEqual(byDefault);
    const stated = { direction: "vertical", order: ["G2"] } as const;
    expect(arrangementInEffect(FIRST_INSIDE, stated)).toBe(stated);
    expect(hasSharedRoot(ITEMS)).toBe(false);
    expect(arrangementInEffect(ITEMS, null)).toBeNull();
  });
});

describe("the manifest's item order", () => {
  const LOOSE = built({ groups: {}, ungrouped: ["C", "A", "B"] });
  const LOOSE_C = built({ groups: {}, ungrouped: ["C", "A", "B"], items: ["C"] });
  const MIXED = built({ groups: { G: ["p1"] }, ungrouped: ["A", "B", "C"], items: ["B", "C"] });

  it("draws the listed items first, then the others in name order", () => {
    expect(itemOrder(LOOSE, [])).toEqual(["A", "B", "C"]);
    expect(itemOrder(LOOSE_C, [])).toEqual(["C", "A", "B"]);
    expect(itemOrder(MIXED, [])).toEqual(["B", "C", "G", "A"]);
  });

  it("passes over a listed child timeline and an unknown ID", () => {
    // The reading validator refuses such an entry, so it is set on the manifest as read.
    const read = built({ roots: { R: [["r1", 0, 10]] }, groups: { G1: ["r1"] }, ungrouped: ["U"] });
    const order = { ...read.graphical?.order, arranged: ["r1", "nope", "U"] };
    const manifest = { ...read, id: "arranged", graphical: { ...read.graphical, order } };
    expect(itemOrder(manifest, [])).toEqual(["U", "G1"]);
  });

  it("orders the arrangement's columns", () => {
    expect(row(LOOSE_C, [])).toEqual({ row: ["C", "A", "B"], roots: [], above: [], anchors: [] });
    expect(stackOf(LOOSE_C, []).map((column) => column.row)).toEqual([["C"], ["A"], ["B"]]);
  });

  it("yields to a stored order, the items it leaves out following it", () => {
    expect(itemOrder(MIXED, ["A"])).toEqual(["A", "B", "C", "G"]);
  });

  describe("every reader of the block's items follows it", () => {
    const shape = {
      roots: { R: [["r1", 0, 10]], S: [["s1", 0, 10]] },
      groups: { G1: ["r1"], G2: ["s1"] },
      ungrouped: ["A", "B"],
    } as const;
    const UNSTATED = built(shape);
    const STATED = built({ ...shape, items: ["B", "G2"] });
    /** The groups of the drawing's frames and the timelines of its block-held cards, in order. */
    const drawn = (manifest: Manifest) => {
      const keys = manifestElements(manifest);
      return {
        frames: keys.filter((key) => key.type === "frame").map((key) => key.group),
        cards: keys
          .filter((key) => key.type === "card" || key.type === "ancestor_card")
          .filter((key) => key.inside.join() === "block")
          .map((key) => key.timeline),
      };
    };
    const ancestorCards = (manifest: Manifest) =>
      memberDrawings(manifest).ancestorCards.map(({ group, root, member }) => [
        group.id,
        root.timeline.id,
        member.timeline.id,
      ]);

    it("in the item order", () => {
      expect(itemOrder(UNSTATED, [])).toEqual(["G1", "G2", "A", "B"]);
      expect(itemOrder(STATED, [])).toEqual(["B", "G2", "G1", "A"]);
    });

    it("in the drawing's elements", () => {
      expect(drawn(UNSTATED)).toEqual({ frames: ["G1", "G2"], cards: ["R", "S", "A", "B"] });
      expect(drawn(STATED)).toEqual({ frames: ["G2", "G1"], cards: ["S", "R", "B", "A"] });
    });

    it("in the ancestor cards", () => {
      expect(ancestorCards(UNSTATED)).toEqual([
        ["G1", "R", "r1"],
        ["G2", "S", "s1"],
      ]);
      expect(ancestorCards(STATED)).toEqual([
        ["G2", "S", "s1"],
        ["G1", "R", "r1"],
      ]);
    });
  });
});

/** `manifest` with the stacks `stacks` in `graphical.stacks`, set on the manifest as read. */
function withStacks(manifest: Manifest, stacks: Stack[]): Manifest {
  return { ...manifest, graphical: { ...manifest.graphical, stacks } };
}

/** The items of each row's columns. */
const columnsIn = (rows: readonly Row[]) =>
  rows.map((each) => each.columns.map((column) => column.items));

/** A track `T` holding its excerpt `E`, `A [E]` hanging on it, `B`, `C`, `D` each holding a root of its own. */
const TRACK_SHAPE = {
  roots: { T: [["E", 10, 20]] },
  groups: { A: ["E"], B: ["b"], C: ["c"], D: ["d"] },
} as const;
const TRACK = built(TRACK_SHAPE);

describe("stacks and connected structures", () => {
  const STACKED = withStacks(TRACK, [["A", "B", "C"]]);

  it("draws a stack's items consecutively at its earliest item's place, in one column", () => {
    expect(itemOrder(STACKED, [])).toEqual(["A", "B", "C", "D"]);
    expect(
      itemOrder(withStacks(built({ ...TRACK_SHAPE, items: ["B", "D"] }), [["A", "B", "C"]]), []),
    ).toEqual(["A", "B", "C", "D"]);
    expect(itemOrder(STACKED, ["D", "B"])).toEqual(["D", "A", "B", "C"]);
    expect(stackOf(STACKED, []).map((each) => each.row)).toEqual([["A", "B", "C"], ["D"]]);
    expect(hasSharedRoot(STACKED)).toBe(false);
    expect(arrangementInEffect(STACKED, null)).toEqual({ direction: "horizontal", order: [] });
    expect(arrangementInEffect(TRACK, null)).toBeNull();
    const { rows, refused: conflict } = structuresOf(STACKED);
    expect(conflict).toBeUndefined();
    expect(columnsIn(rows)).toEqual([[["A", "B", "C"]], [["D"]]]);
    expect(rows.map((each) => each.roots)).toEqual([[], []]);
  });

  it("arranges unconnected tracks one under another, each on its own", () => {
    const tracks = withStacks(
      built({
        roots: { R1: [["r1", 0, 20]], R2: [["r2", 0, 20]] },
        groups: { G1: ["r1"], G2: ["r2"], H1: ["h1"], H2: ["h2"] },
      }),
      [
        ["G1", "H1"],
        ["G2", "H2"],
      ],
    );
    expect(columnsIn(structuresOf(tracks).rows)).toEqual([[["G1", "H1"]], [["G2", "H2"]]]);
    const shared = built({
      roots: {
        S1: [
          ["s1a", 0, 20],
          ["s1b", 10, 20],
        ],
        S2: [
          ["s2a", 0, 20],
          ["s2b", 10, 20],
        ],
      },
      groups: { P1: ["s1a"], Q1: ["s1b"], P2: ["s2a"], Q2: ["s2b"] },
    });
    const { rows } = structuresOf(shared);
    expect(columnsIn(rows)).toEqual([[["P1", "Q1"]], [["P2", "Q2"]]]);
    expect(rows.map((each) => each.roots)).toEqual([["S1"], ["S2"]]);
    const stated = columned(shared, []);
    expect(stated.row).toEqual(["P1", "Q1", "P2", "Q2"]);
    expect(stated.columns.map((column) => column.items)).toEqual([
      ["P1", "Q1"],
      ["P2", "Q2"],
    ]);
  });

  it("stands a stack's loose item under its hanging item, side by side along a shared root", () => {
    const manifest = withStacks(
      built({
        roots: {
          S: [
            ["a1", 0, 10],
            ["a2", 20, 10],
          ],
        },
        groups: { A1: ["a1"], A2: ["a2"], X: ["x"] },
      }),
      [["A1", "X"]],
    );
    const { rows } = structuresOf(manifest);
    expect(columnsIn(rows)).toEqual([[["A1", "X"], ["A2"]]]);
    expect(rows.map((each) => each.row)).toEqual([["A1", "X", "A2"]]);
  });

  it("draws the frames in the gathered order", () => {
    const manifest = withStacks(built({ ...TRACK_SHAPE, items: ["B", "D"] }), [["A", "B", "C"]]);
    const frames = manifestElements(manifest)
      .filter((key) => key.type === "frame")
      .map((key) => key.group);
    expect(frames).toEqual(["A", "B", "C", "D"]);
  });
});

describe("stacks from MatchClaims", () => {
  const timelines = ["E", "b", "c", "d", "T", "m"].map((id) => ({
    id,
    numberType: "fraction" as const,
  }));
  const claims = (...pairs: (readonly [number, number])[]) =>
    matchClaimColumns(
      timelines,
      pairs.map((pair, index) => ({ id: `claim_${index}`, timelines: pair })),
    );

  it("stacks the items claim-linked, the hanging ones first", () => {
    expect(stacksFromMatchClaims(TRACK, claims([0, 1], [0, 2]))).toEqual([["A", "B", "C"]]);
    expect(stacksFromMatchClaims(TRACK, claims([1, 2]))).toEqual([["B", "C"]]);
    expect(stacksFromMatchClaims(TRACK, claims())).toEqual([]);
    expect(stacksFromMatchClaims(TRACK, claims([4, 1]))).toEqual([["A", "B"]]);
  });

  it("draws an ancestor card in the one group it stands behind", () => {
    const midi = built({
      roots: { T: [["E", 10, 20]], m: [["s", 0, 20]] },
      groups: { A: ["E", "s"], B: ["b"], C: ["c"], D: ["d"] },
    });
    expect(stacksFromMatchClaims(midi, claims([5, 1], [5, 2]))).toEqual([["A", "B", "C"]]);
  });

  it("draws a root shared by two groups in neither", () => {
    const shared = built({
      roots: {
        T: [
          ["E", 10, 20],
          ["F", 0, 10],
        ],
      },
      groups: { A: ["E"], B: ["b", "F"], C: ["c"], D: ["d"] },
    });
    expect(stacksFromMatchClaims(shared, claims([4, 2], [4, 3], [4, 1]))).toEqual([]);
  });

  const STACKS_AT = [key({ block: A }), "stacks"];

  it("records stacks by a set, journaled and undone", () => {
    const store = storeOf(viewWith(TRACK));
    const before = store.journal.length;
    expect(store.dispatchUnknown(setBlock({ stacks: [["A", "B", "C"]] }))).toBeNull();
    expect(block(store.view).manifest.graphical?.stacks).toEqual([["A", "B", "C"]]);
    expect(store.journal.length).toBe(before + 1);
    store.undo();
    expect(Object.hasOwn(block(store.view).manifest.graphical ?? {}, "stacks")).toBe(false);
  });

  it("refuses stacks that are none", () => {
    const view = viewWith(TRACK);
    const of = (stacks: unknown) => refused(apply(view, setBlock({ stacks })));
    expect(of([["A"]])).toEqual({
      code: "invalid_value",
      path: STACKS_AT,
      message: "a stack holds at least two items",
    });
    expect(
      of([
        ["A", "B"],
        ["B", "C"],
      ]),
    ).toEqual({ code: "invalid_value", path: STACKS_AT, message: "'B' lies in two stacks" });
    expect(of([["A", "nope"]])).toEqual({
      code: "invalid_value",
      path: STACKS_AT,
      message: "'nope' is no item of the bundle",
    });
    const set = changed(view, setBlock({ stacks: [["A", "B"]] }));
    expect(refused(apply(set, setBlock({ stacks: [["A", "B"]] })))).toEqual({
      code: "invalid_value",
      path: STACKS_AT,
      message: "the command changes nothing",
    });
  });
});

// ---------------------------------------------------------------- the commands

/** A view whose block `A` holds `manifest`. */
const viewWith = (manifest: Manifest): View =>
  changed(createView(), { type: "add", into: {}, block: { id: A, manifest, x: 0, y: 0 } });

const setBlock = (values: object) => ({
  type: "set",
  changes: [{ target: { block: A }, values }],
});
const setWorkspace = (values: object) => ({ type: "set", changes: [{ target: {}, values }] });

/** The code, path and message of a refusal. */
function refused(result: unknown): { code: string; path: readonly unknown[]; message: string } {
  if (!isCommandError(result)) throw new Error("expected a refusal");
  return { code: result.code, path: result.path, message: result.message };
}

describe("the manifest's item order under the commands", () => {
  // `U1` stops being an item in each command: a member of a group, or a child.
  const view = () =>
    viewWith(built({ groups: { G: ["p1"] }, ungrouped: ["U1", "U2"], items: ["U1", "G", "U2"] }));
  const itemsAfter = (command: object): readonly string[] | undefined =>
    block(changed(view(), command)).manifest.graphical?.order?.arranged;
  const setU1 = (values: object) => ({
    type: "set",
    changes: [{ target: { block: A, id: "U1" }, values }],
  });

  it("takes a timeline that joins a group out of it", () => {
    expect(itemsAfter(setU1({ groups: ["G"] }))).toEqual(["G", "U2"]);
  });

  it("takes the member of an added group out of it", () => {
    const command = { type: "add", into: { block: A }, group: { id: "H", members: ["U1"] } };
    expect(itemsAfter(command)).toEqual(["G", "U2"]);
  });

  it("takes a root that becomes a child out of it", () => {
    expect(itemsAfter(setU1({ parent: { timeline: "U2", offset: [0, 1] } }))).toEqual(["G", "U2"]);
  });
});

describe("the stacks under the commands", () => {
  // `U1` stops being an item in each command: a member of a group, a child, or gone.
  const stacksAfter = (stacks: Stack[], command: object) =>
    block(
      changed(
        viewWith(
          withStacks(built({ groups: { G: ["p1"] }, ungrouped: ["U1", "U2", "U3"] }), stacks),
        ),
        command,
      ),
    ).manifest.graphical?.stacks;
  const setU1 = (values: object) => ({
    type: "set",
    changes: [{ target: { block: A, id: "U1" }, values }],
  });
  const expectPruned = (command: object) => {
    expect(stacksAfter([["U2", "U1", "U3"]], command)).toEqual([["U2", "U3"]]);
    expect(
      stacksAfter(
        [
          ["U1", "U2"],
          ["G", "U3"],
        ],
        command,
      ),
    ).toEqual([["G", "U3"]]);
  };

  it("takes a timeline that joins a group out of its stack", () => {
    expectPruned(setU1({ groups: ["G"] }));
  });

  it("takes the member of an added group out of its stack", () => {
    expectPruned({ type: "add", into: { block: A }, group: { id: "H", members: ["U1"] } });
  });

  it("takes a root that becomes a child out of its stack", () => {
    expectPruned(setU1({ parent: { timeline: "U2", offset: [0, 1] } }));
  });

  it("takes a removed root out of its stack", () => {
    expectPruned({ type: "remove", targets: [{ block: A, id: "U1" }] });
  });
});

const BLOCK_KEY = key({ block: A });
const HORIZONTAL = { direction: "horizontal", order: ["G1", "G2", "G3"] };

describe("a block's arrangement", () => {
  it("stores the row a horizontal set gives, in one journal entry", () => {
    const store = storeOf(viewWith(SPREAD));
    const before = store.journal.length;
    const command = setBlock({
      arrangement: { direction: "horizontal", order: ["G3", "G1", "G2"] },
    });
    expect(store.dispatchUnknown(command)).toBeNull();
    expect(block(store.view).arrangement).toEqual(HORIZONTAL);
    expect(store.journal.length).toBe(before + 1);
    expect(store.journal.at(-1)).toMatchObject({ command });
  });

  it("stores a vertical order as given and deletes on null", () => {
    let view = changed(
      viewWith(SPREAD),
      setBlock({ arrangement: { direction: "vertical", order: ["G2", "nope"] } }),
    );
    expect(block(view).arrangement).toEqual({ direction: "vertical", order: ["G2", "nope"] });
    const repeated = ["G2", "G1", "G2"];
    view = changed(view, setBlock({ arrangement: { direction: "vertical", order: repeated } }));
    expect(block(view).arrangement).toEqual({ direction: "vertical", order: repeated });
    expect(itemOrder(SPREAD, repeated)).toEqual(["G2", "G1", "G3"]);
    view = changed(view, setBlock({ arrangement: null }));
    expect(Object.hasOwn(block(view), "arrangement")).toBe(false);
    expect(refused(apply(view, setBlock({ arrangement: null })))).toEqual({
      code: "invalid_value",
      path: [BLOCK_KEY, "arrangement"],
      message: "the command changes nothing",
    });
  });

  it("refuses side by side where the rules refuse it", () => {
    expect(
      refused(
        apply(
          viewWith(ROW_CYCLE),
          setBlock({ arrangement: { direction: "horizontal", order: [] } }),
        ),
      ),
    ).toEqual({
      code: "arrangement_conflict",
      path: [BLOCK_KEY, "arrangement"],
      message: 'on "R" "G1" comes first, on "S" "G2"',
    });
    const view = changed(
      viewWith(OVERLAP),
      setBlock({ arrangement: { direction: "horizontal", order: ["G2"] } }),
    );
    expect(block(view).arrangement).toEqual({ direction: "horizontal", order: ["G2", "G1"] });
  });

  it("refuses a malformed arrangement", () => {
    const view = viewWith(SPREAD);
    const at = [BLOCK_KEY, "arrangement"];
    const of = (arrangement: unknown) => refused(apply(view, setBlock({ arrangement })));
    expect(of({ direction: "diagonal", order: [] })).toEqual({
      code: "invalid_value",
      path: [...at, "direction"],
      message: 'expected "vertical" or "horizontal"',
    });
    expect(of({ direction: "vertical" })).toEqual({
      code: "missing_member",
      path: [...at, "order"],
      message: "missing member order",
    });
    expect(of({ direction: "vertical", order: [], columns: 2 })).toEqual({
      code: "unknown_member",
      path: [...at, "columns"],
      message: "unknown member columns",
    });
    expect(of({ direction: "vertical", order: [1] })).toEqual({
      code: "invalid_value",
      path: [...at, "order"],
      message: "expected a list of item IDs",
    });
  });

  it("keeps a horizontal arrangement a later edit changes", () => {
    let view = changed(
      viewWith(SPREAD),
      setBlock({ arrangement: { direction: "horizontal", order: [] } }),
    );
    view = changed(view, {
      type: "set",
      changes: [{ target: { block: A, id: "r2" }, values: { offset: [5, 1] } }],
    });
    const { arrangement, manifest } = block(view);
    expect(arrangement).toEqual(HORIZONTAL);
    const found = columned(manifest, arrangement?.order ?? []);
    expect(found.row).toEqual(["G1", "G2", "G3"]);
    expect(found.columns.map((column) => column.items)).toEqual([["G1", "G2"], ["G3"]]);
  });
});

describe("the workspace's arrangement", () => {
  it("stores and deletes it", () => {
    let view = changed(
      createView(),
      setWorkspace({ arrangement: { direction: "matrix", columns: 3 } }),
    );
    expect(view.arrangement).toEqual({ direction: "matrix", columns: 3 });
    view = changed(view, setWorkspace({ arrangement: { direction: "matrix" } }));
    expect(view.arrangement).toEqual({ direction: "matrix" });
    view = changed(view, setWorkspace({ arrangement: { direction: "horizontal" } }));
    expect(view.arrangement).toEqual({ direction: "horizontal" });
    view = changed(view, setWorkspace({ arrangement: null }));
    expect(Object.hasOwn(view, "arrangement")).toBe(false);
  });

  it("gives a matrix its columns", () => {
    expect(columnsOf({ direction: "matrix" }, 5)).toBe(3);
    expect(columnsOf({ direction: "matrix" }, 0)).toBe(1);
    expect(columnsOf({ direction: "matrix", columns: 2 }, 5)).toBe(2);
  });

  it("refuses a malformed arrangement", () => {
    const at = [key({}), "arrangement"];
    const of = (arrangement: unknown) =>
      refused(apply(createView(), setWorkspace({ arrangement })));
    expect(of({ direction: "vertical", columns: 2 })).toEqual({
      code: "invalid_value",
      path: [...at, "columns"],
      message: "only a matrix has columns",
    });
    expect(of({ direction: "matrix", columns: 0 })).toEqual({
      code: "non_positive_number",
      path: [...at, "columns"],
      message: "the number must be positive",
    });
    expect(of({ direction: "matrix", columns: 2.5 })).toEqual({
      code: "invalid_value",
      path: [...at, "columns"],
      message: "expected a positive safe integer",
    });
    expect(of({ direction: "diagonal" })).toEqual({
      code: "invalid_value",
      path: [...at, "direction"],
      message: 'expected "vertical", "horizontal" or "matrix"',
    });
  });
});

// ---------------------------------------------------------------- the file

function read(text: string): Workspace {
  const workspace = readWorkspace(text);
  if (isLoadError(workspace)) throw new Error(JSON.stringify(workspace.problems));
  return workspace;
}

/** A workspace with block `A` holding `SPREAD`, after `commands`. */
function arranged(...commands: object[]): Workspace {
  const store = createStore(
    { view: createView(), journal: [], sessions: {} },
    { clock: testClock() },
  );
  expect(
    store.dispatchUnknown({
      type: "add",
      into: {},
      block: { id: A, manifest: SPREAD, x: 0, y: 0 },
    }),
  ).toBeNull();
  for (const command of commands) expect(store.dispatchUnknown(command)).toBeNull();
  return store.snapshot();
}

/** The text of a workspace file with `edit` applied to its value. */
function edited(text: string, edit: (value: Record<string, unknown>) => void): string {
  const value = JSON.parse(text) as Record<string, unknown>;
  edit(value);
  return JSON.stringify(value, null, 2);
}

describe("arrangements in the workspace file", () => {
  it("round-trips them byte for byte", () => {
    const workspace = arranged(
      setBlock({ arrangement: HORIZONTAL }),
      setWorkspace({ arrangement: { direction: "matrix", columns: 2 } }),
    );
    const text = writeWorkspace(workspace);
    const again = read(text);
    expect(again).toEqual(workspace);
    expect(writeWorkspace(again)).toBe(text);
    const value = JSON.parse(text) as {
      arrangement: unknown;
      blocks: { [id: string]: { arrangement: unknown } };
    };
    expect(value.arrangement).toEqual({ direction: "matrix", columns: 2 });
    expect(value.blocks[A]?.arrangement).toEqual(HORIZONTAL);
  });

  it("writes nothing for no arrangement and reads null as none", () => {
    const text = writeWorkspace(arranged());
    expect(text.includes('"arrangement"')).toBe(false);
    const stated = edited(text, (value) => {
      value.arrangement = null;
      (value.blocks as { [id: string]: Record<string, unknown> })[A] = {
        ...(value.blocks as { [id: string]: Record<string, unknown> })[A],
        arrangement: null,
      };
    });
    const { view } = read(stated);
    expect(Object.hasOwn(view, "arrangement")).toBe(false);
    expect(Object.hasOwn(block(view), "arrangement")).toBe(false);
  });

  it("reads a repeated ID as written", () => {
    const repeated = { direction: "vertical", order: ["G2", "G1", "G2"] };
    const workspace = arranged(setBlock({ arrangement: repeated }));
    const text = writeWorkspace(workspace);
    const again = read(text);
    expect(block(again.view).arrangement).toEqual(repeated);
    expect(writeWorkspace(again)).toBe(text);
  });

  it("refuses a malformed block arrangement", () => {
    const text = edited(writeWorkspace(arranged()), (value) => {
      const blocks = value.blocks as { [id: string]: Record<string, unknown> };
      blocks[A] = { ...blocks[A], arrangement: { direction: "vertical", order: [1] } };
    });
    const found = readWorkspace(text);
    expect(isLoadError(found) ? found.problems : []).toEqual([
      {
        code: "invalid_value",
        message: "expected a list of item IDs",
        path: ["blocks", A, "arrangement", "order"],
      },
    ]);
  });

  it("refuses a view arrangement the journal never set", () => {
    const workspace = arranged();
    const view = { ...workspace.view, arrangement: { direction: "vertical" as const } };
    expect(() => createStore({ ...workspace, view })).toThrow(JournalMismatchError);
    try {
      createStore({ ...workspace, view });
    } catch (error) {
      expect(error instanceof JournalMismatchError ? error.path : null).toEqual(["arrangement"]);
    }
  });
});

// ---------------------------------------------------------------- the guard

describe("arrangements and editors", () => {
  const group: Address = { block: A, id: "G1" };

  it("refuses both arrangements in an element's editor", () => {
    const store = storeOf(viewWith(SPREAD));
    expect(store.open(group)).toBeNull();
    expect(refused(store.dispatchUnknown(setBlock({ arrangement: HORIZONTAL })))).toEqual({
      code: "side_effect",
      path: [BLOCK_KEY, "arrangement"],
      message:
        "the arrangement of bundle 'Arranged' lies outside group 'G1': an editor changes only what it edits",
    });
    expect(
      refused(store.dispatchUnknown(setWorkspace({ arrangement: { direction: "vertical" } }))),
    ).toEqual({
      code: "side_effect",
      path: [key({}), "arrangement"],
      message:
        "the workspace's arrangement lies outside group 'G1': an editor changes only what it edits",
    });
  });

  it("arranges in the bundle's editor", () => {
    const store = storeOf(viewWith(SPREAD));
    expect(store.open({ block: A })).toBeNull();
    expect(store.dispatchUnknown(setBlock({ arrangement: HORIZONTAL }))).toBeNull();
    expect(block(store.view).arrangement).toEqual(HORIZONTAL);
  });
});
