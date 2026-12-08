/// <reference types="node" />
/**
 * Views built from the manifest fixtures of the installed
 * `@timetoalign/timetoshare` package through core's commands.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type {
  Block,
  Command,
  ElementAddress,
  Facet,
  Manifest,
  PlaceKey,
  Store,
  View,
} from "@timetoalign/tilie-core";
import {
  apply,
  BUNDLE_ADDRESS,
  bandAddress,
  cardAddress,
  createIdMinter,
  createStore,
  createView,
  emptyWorkspace,
  idAddress,
  inBlock,
  isCommandError,
  isLoadError,
  loadManifest,
  sameAddress,
  WORKSPACE,
} from "@timetoalign/tilie-core";
import type { Drawing, DrawnBox, DrawnElement } from "@timetoalign/tilie-layout";
import { INITIAL_STYLE } from "@timetoalign/tilie-layout";
import type { DescriptorSource } from "@timetoalign/tilie-writers";
import { dumps, fontMetrics, loads, SCHEMA_VERSION } from "@timetoalign/timetoshare";
import type { BandBox } from "../src/boxes.ts";
import { isBand } from "../src/boxes.ts";

export const metrics = fontMetrics;

const packageDir = path.dirname(
  createRequire(import.meta.url).resolve("@timetoalign/timetoshare/package.json"),
);

export const A = "0000000000";
export const B = "0000000001";
export const C = "0000000002";

/**
 * What mints the IDs of the elements `changed` creates beyond those its
 * command gives (`ids`): one minter of a fixed seed for the test file, so
 * the IDs are the same every run and never repeat in it. A test names only
 * the IDs its commands give, never one this minter gives.
 */
const MINTER = createIdMinter({ seed: 20261126n });

/** The seed of the minter of every store `storeOf` builds, another than `MINTER`'s. */
const STORE_SEED = 20261127n;

function fixtureText(name: string): string {
  return readFileSync(path.join(packageDir, "fixtures", SCHEMA_VERSION, `${name}.yaml`), "utf8");
}

function loadText(text: string, name: string): Manifest {
  const manifest = loadManifest(text);
  if (isLoadError(manifest)) throw new Error(`${name} refused: ${manifest.problems[0]?.message}`);
  return manifest;
}

/** A manifest fixture of the installed schema version, failing loudly if it is refused. */
export function load(name: string): Manifest {
  return loadText(fixtureText(name), name);
}

/**
 * A manifest fixture with the timelines `ids` stating `locked: false` in the
 * file itself, before it is read: the way to unlock a segment line whose
 * lock no command lifts (one that is a child, a segment or a group member).
 */
export function loadUnlocked(name: string, ...ids: string[]): Manifest {
  const unlock = (timeline: Record<string, unknown>): Record<string, unknown> => ({
    ...timeline,
    ...(ids.includes(timeline.id as string) ? { locked: false } : {}),
    children: ((timeline.children ?? []) as Record<string, unknown>[]).map(unlock),
  });
  const value = loads(fixtureText(name)) as Record<string, unknown>;
  const timelines = (value.timelines as Record<string, unknown>[]).map(unlock);
  return loadText(dumps({ ...value, timelines }), name);
}

/**
 * The view a command leaves, what it creates beyond its `ids` given the IDs
 * `MINTER` mints, failing loudly if it is refused.
 */
export function changed(view: View, command: Command | object | null): View {
  const result = apply(view, command, MINTER);
  if (isCommandError(result)) throw new Error(`${result.code} at ${JSON.stringify(result.path)}`);
  return result;
}

/**
 * A store whose journal builds `view`: from the empty workspace configured
 * with `view`'s settings, one `set` of the workspace's `graphical` when it
 * has one, then one `add` per block in index order, stating its placement
 * and places. A store verifies its journal, so a view is never handed to it
 * without one. The store mints with a minter of `STORE_SEED`.
 */
export function storeOf(view: View): Store {
  const store = createStore(emptyWorkspace(), {
    minter: createIdMinter({ seed: STORE_SEED }),
  });
  const configured = store.configure(view.settings);
  if (configured !== null) throw new Error(`${configured.code} at ${configured.path}`);
  const commands: object[] = [];
  if (JSON.stringify(view.graphical) !== JSON.stringify(createView().graphical)) {
    commands.push({
      type: "set",
      changes: [{ target: WORKSPACE, values: { graphical: view.graphical } }],
    });
  }
  const blocks = Object.values(view.blocks).sort((left, right) =>
    left.index < right.index ? -1 : left.index > right.index ? 1 : 0,
  );
  for (const { id, manifest, x, y, scale, length, spacing, width, height, places } of blocks) {
    const block = { id, manifest, x, y, scale, length, spacing, width, height, places };
    commands.push({ type: "add", into: WORKSPACE, block });
  }
  for (const command of commands) {
    const refused = store.dispatchUnknown(command);
    if (refused !== null) throw new Error(`${refused.code} at ${JSON.stringify(refused.path)}`);
  }
  return store;
}

export interface Placed {
  readonly id: string;
  readonly fixture: string;
  readonly x?: number;
  readonly y?: number;
  readonly scale?: number;
}

/** An empty view with the given blocks added in order, each at its position and scale. */
export function viewOf(...blocks: readonly Placed[]): View {
  return blocks.reduce((view, { id, fixture, x = 0, y = 0, scale }) => {
    const block = { id, manifest: load(fixture), x, y, ...(scale === undefined ? {} : { scale }) };
    return changed(view, { type: "add", into: WORKSPACE, block });
  }, createView());
}

export function blockIn(view: View, id: string): Block {
  const found = view.blocks[id];
  if (found === undefined) throw new Error(`block ${id} is missing`);
  return found;
}

/**
 * The rule hiding every ancestor card (section 8.8), which the defaults show:
 * `{select: {element: "ancestor_card"}, set: {display: "none"}}`.
 */
export const HIDDEN_ANCESTOR_CARDS = {
  select: { element: "ancestor_card" },
  set: { display: "none" },
} as const;

/**
 * The rule hiding every elision (section 8.9, Elided and full), which the
 * defaults draw on an ancestor card: `{select: {element: "elision"}, set:
 * {display: "none"}}`, the Full view, every ancestor card drawn whole.
 */
export const FULL_CARDS = {
  select: { element: "elision" },
  set: { display: "none" },
} as const;

/** `view` with `rule` appended to the workspace's rules by one `set` of its `graphical`. */
function withRule(view: View, rule: object): View {
  const rules = [...(view.graphical.rules ?? []), rule];
  return changed(view, {
    type: "set",
    changes: [{ target: WORKSPACE, values: { graphical: { ...view.graphical, rules } } }],
  });
}

/**
 * `view` with `HIDDEN_ANCESTOR_CARDS` appended to the workspace's rules: for
 * a test whose subject is not the ancestor card, so that its values, derived
 * without the cards, stand (the cards take no room, and the block's place
 * origin does not move for them).
 */
export function withoutAncestorCards(view: View): View {
  return withRule(view, HIDDEN_ANCESTOR_CARDS);
}

/**
 * `view` with `FULL_CARDS` appended to the workspace's rules: the Full view,
 * for a test of an ancestor card whose subject is not the elision, so that
 * its values, derived on whole cards, stand.
 */
export function withFullCards(view: View): View {
  return withRule(view, FULL_CARDS);
}

/**
 * The rule letting every ancestor card derive its elisions (section 8.9, Modes):
 * `{select: {element: "ancestor_card"}, set: {"elision-mode": "auto"}}`, the initial mode
 * `custom` deriving none.
 */
export const AUTO_ELISIONS = {
  select: { element: "ancestor_card" },
  set: { "elision-mode": "auto" },
} as const;

/**
 * `view` with `AUTO_ELISIONS` appended to the workspace's rules: for a test of derived
 * elisions, whose values the initial `custom` would not draw.
 */
export function withAutoElisions(view: View): View {
  return withRule(view, AUTO_ELISIONS);
}

/** The fixture paths of the manifests with groups the tests use. */
export const NUMBERS = "groups/group_number_types";
export const CHILD_MEMBER = "groups/group_child_member";
export const MPM = "bundles/corpus_mpm";

/** The one item of `items` that `matches`, failing loudly if there are none or several. */
function theOne<T>(items: readonly T[], matches: (item: T) => boolean, what: string): T {
  const found = items.filter(matches);
  if (found.length !== 1) throw new Error(`${found.length} ${what}, not one`);
  return found[0] as T;
}

/** The ID of the one group named `groupName` in a manifest fixture: how a test names a group whose ID a loader mints. */
export function groupNamed(name: string, groupName: string): string {
  return theOne(load(name).groups, (group) => group.name === groupName, `groups ${groupName}`).id;
}

/**
 * The ID of the one conversion map of type `type` that a timeline of a
 * manifest fixture holds directly (not one inside another map): how a test
 * names a map whose ID the library mints, as a MeasureMap's record map or a
 * loader's maps.
 */
export function conversionMapOf(name: string, type: string): string {
  type Tree = {
    readonly conversion_maps: readonly { readonly id: string; readonly type: string }[];
    readonly children: readonly Tree[];
  };
  const maps: Tree["conversion_maps"][number][] = [];
  const walk = (timeline: Tree): void => {
    maps.push(...timeline.conversion_maps);
    for (const child of timeline.children) walk(child);
  };
  for (const root of load(name).timelines) walk(root);
  return theOne(maps, (map) => map.type === type, `${type}s in ${name}`).id;
}

/**
 * Block `id` holding `group_number_types` with `region_1` (2 to 4 quarters,
 * named "A") added to its root `score`, as the README's `numbers`.
 */
export function numbersView(id: string = A): View {
  const region = { id: "region_1", name: "A", start: [2, 1], end: [4, 1], meta: {} };
  return changed(viewOf({ id, fixture: NUMBERS }), {
    type: "add",
    into: inBlock(id, idAddress("score")),
    region,
  });
}

/** The view with the grid set. */
/** `view` under a grid of `size`, snapping or not: a setting, which no command changes. */
export function withGrid(view: View, size: number, snap: boolean): View {
  return { ...view, settings: { ...view.settings, grid: { size, snap } } };
}

/** The fixture path of the bundle of two groups and an ungrouped root the editors' tests use. */
export const MIXED = "bundles/bundle_mixed";

/**
 * The view with `place` merged into the place a `set` aimed at the group or
 * timeline `element` of block `block` states.
 */
export function placed(view: View, block: string, element: string, place: object): View {
  return changed(view, {
    type: "set",
    changes: [{ target: inBlock(block, idAddress(element)), values: { place } }],
  });
}

/** A child in `ordinals` of the given `[n, d]` offset and length, with `children`. */
function ordinal(
  id: string,
  name: string,
  offset: readonly [number, number],
  length: readonly [number, number],
  children: readonly object[] = [],
) {
  return { id, name, unit: "ordinals", number_type: "fraction", offset, length, children };
}

/**
 * The skeleton of core's README ("A skeleton's levels and unit"): `book`
 * "Book" (3 long, levels part, page, accolade, measure) of the parts
 * `front` "Vorrede" (the page `front_p1` "I") and `chorales` "Choräle" at
 * 1 (the page `p129` "129" of the accolades `p129_a1` "1", measures `m12`
 * and `m13`, and `p129_a2` "2" at 1/2, the measure `m14`; the page `p130`
 * "130" at 1).
 */
export const SKELETON_BOOK = {
  id: "book",
  name: "Book",
  unit: "ordinals",
  number_type: "fraction",
  length: [3, 1],
  meta: { skeleton: ["part", "page", "accolade", "measure"] },
  children: [
    ordinal("front", "Vorrede", [0, 1], [1, 1], [ordinal("front_p1", "I", [0, 1], [1, 1])]),
    ordinal(
      "chorales",
      "Choräle",
      [1, 1],
      [2, 1],
      [
        ordinal(
          "p129",
          "129",
          [0, 1],
          [1, 1],
          [
            ordinal(
              "p129_a1",
              "1",
              [0, 1],
              [1, 2],
              [ordinal("m12", "12", [0, 1], [1, 4]), ordinal("m13", "13", [1, 4], [1, 4])],
            ),
            ordinal("p129_a2", "2", [1, 2], [1, 2], [ordinal("m14", "14", [0, 1], [1, 2])]),
          ],
        ),
        ordinal("p130", "130", [1, 1], [1, 1]),
      ],
    ),
  ],
} as const;

/**
 * Block A holding `bare` at (40, 80) with the root `SKELETON_BOOK` added
 * beside `bare`'s by one `add`, its `meta` replaced by `meta` when given.
 */
export function skeletonView(meta?: object): View {
  const view = changed(viewOf({ id: A, fixture: "bare", x: 40, y: 80 }), {
    type: "add",
    into: inBlock(A, {}),
    timeline: SKELETON_BOOK,
  });
  if (meta === undefined) return view;
  return changed(view, {
    type: "set",
    changes: [{ target: inBlock(A, idAddress("book")), values: { meta } }],
  });
}

/** A float child in `ordinals` at `offset`, `length` long, with `children`. */
function floatOrdinal(
  id: string,
  name: string,
  offset: number,
  length: number,
  children: readonly object[] = [],
) {
  return { id, name, unit: "ordinals", number_type: "float", offset, length, children };
}

/**
 * The float skeleton of the README ("The flag of a float skeleton"): `fbook`
 * "Floats" (float, 2.0 long, levels page, accolade) of the pages `fp1` "1"
 * (the accolades `fa1` "1", 0.1 long, and `fa2` "2" at 0.1, 0.9 long) and
 * `fp2` "2" at 1.0; block A holding `bare` at (40, 80) with it added beside
 * `bare`'s root by one `add`.
 */
export function floatSkeletonView(): View {
  return changed(viewOf({ id: A, fixture: "bare", x: 40, y: 80 }), {
    type: "add",
    into: inBlock(A, {}),
    timeline: {
      id: "fbook",
      name: "Floats",
      unit: "ordinals",
      number_type: "float",
      length: 2.0,
      meta: { skeleton: ["page", "accolade"] },
      children: [
        floatOrdinal("fp1", "1", 0.0, 1.0, [
          floatOrdinal("fa1", "1", 0.0, 0.1),
          floatOrdinal("fa2", "2", 0.1, 0.9),
        ]),
        floatOrdinal("fp2", "2", 1.0, 1.0),
      ],
    },
  });
}

/** Block A holding `bundle_mixed` at (40, 80). */
export function mixedPlain(): View {
  return viewOf({ id: A, fixture: MIXED, x: 40, y: 80 });
}

/**
 * `view` with `recording` made a member of `group_1` in block A's
 * `bundle_mixed`, by one `set` of the block's `manifest`: `group_1`'s
 * members `[performance, recording, score]`, displayed `[score,
 * performance, recording]`. `recording`'s card then draws its child
 * `excerpt`, which stays a member of `group_2`, as a child line.
 */
export function recordingInGroup1(view: View): View {
  const { manifest } = blockIn(view, A);
  const members = ["performance", "recording", "score"];
  return changed(view, {
    type: "set",
    changes: [
      {
        target: { block: A },
        values: {
          manifest: {
            ...manifest,
            groups: manifest.groups.map((group) =>
              group.id === "group_1" ? { ...group, members } : group,
            ),
            graphical: {
              ...manifest.graphical,
              order: {
                ...manifest.graphical?.order,
                group_1: ["score", "performance", "recording"],
              },
            },
          },
        },
      },
    ],
  });
}

/**
 * The README's `mixed`: block A holding `bundle_mixed` at (40, 80) with the
 * child `dlt_1` (samples, offset 0, length 44100) added to `excerpt`.
 */
export function mixedView(): View {
  return changed(mixedPlain(), {
    type: "add",
    into: inBlock(A, idAddress("excerpt")),
    child: { id: "dlt_1", offset: 0, unit: "samples", length: 44100 },
  });
}

/**
 * The view of the README's "Marquee inside an editor": `mixed` with the
 * region `region_3` (0 to 10 samples) added to `excerpt` and the map
 * `cmap_7` added to `dlt_1`.
 */
export function marqueeView(): View {
  const region = changed(mixedView(), {
    type: "add",
    into: inBlock(A, idAddress("excerpt")),
    region: { id: "region_3", name: "A", start: 0, end: 10 },
  });
  return changed(region, {
    type: "add",
    into: inBlock(A, idAddress("dlt_1")),
    map: {
      id: "cmap_7",
      type: "LinearMap",
      source_unit: "samples",
      target_unit: "seconds",
      scalar: [1, 44100],
    },
  });
}

/** A rectangle `[x, y, width, height]` in a drawing's units. */
type Rectangle = readonly [number, number, number, number];

/**
 * The record of the band drawing the facet `facet` of `timeline` at the
 * line `line`, its rectangle `rect`, held by the card under the place key
 * `holder` (the timeline's own, as an ungrouped root, unless named) and
 * drawing nothing.
 */
export function bandRecord(
  timeline: string,
  facet: Facet,
  level: number,
  line: number,
  [x, y, width, height]: Rectangle,
  elements = 1,
  holder: PlaceKey = { item: timeline },
): BandBox {
  return {
    kind: "band",
    key: null,
    address: bandAddress(timeline, facet),
    holder,
    x,
    y,
    width,
    height,
    range: { start: 0, end: 0 },
    displayed: false,
    band: { timeline, facet, level, elements, line },
  };
}

/**
 * The source of a descriptor drawing the first element of `drawing` that
 * carries `address` (`{}`: the block's background), of `type` when given,
 * as a press on it reports it.
 */
export function sourceOf(
  drawing: Drawing,
  address: ElementAddress,
  type?: DrawnElement["type"],
  role: DescriptorSource["role"] = "primary",
): DescriptorSource {
  const element = drawing.elements.findIndex(
    (drawn) => sameAddress(drawn.address, address) && (type === undefined || drawn.type === type),
  );
  const drawn = drawing.elements[element];
  if (drawn === undefined) throw new Error(`nothing is drawn at ${JSON.stringify(address)}`);
  return { element, type: drawn.type, address, role };
}

/** `drawing` with its band records replaced by `bands`. */
export function withBands(drawing: Drawing, bands: readonly BandBox[]): Drawing {
  return { ...drawing, boxes: [...drawing.boxes.filter((box) => !isBand(box)), ...bands] };
}

/** The band records of a drawing, in drawing order. */
export function bandsOf(drawing: Drawing): readonly BandBox[] {
  return drawing.boxes.filter(isBand);
}

/**
 * A drawing written by hand (the README's section "Bands"): `width` by
 * `height`, its background, the card of the ungrouped root `root` at
 * `card`, then `elements`; its boxes the block, the card, an item spanning
 * the card and the elements, and the records `bands`.
 */
function handDrawn(
  [width, height]: readonly [number, number],
  root: string,
  [x, y, cardWidth, cardHeight]: Rectangle,
  elements: readonly DrawnElement[],
  bands: readonly BandBox[],
): Drawing {
  const style = INITIAL_STYLE;
  const address = cardAddress(root);
  const end = 2 + elements.length;
  const block: DrawnBox = {
    kind: "block",
    key: null,
    address: BUNDLE_ADDRESS,
    holder: null,
    x: 0,
    y: 0,
    width,
    height,
    range: { start: 0, end },
    displayed: true,
    contentCount: 1,
  };
  const card: DrawnBox = {
    kind: "card",
    key: { item: root },
    address,
    holder: null,
    x,
    y,
    width: cardWidth,
    height: cardHeight,
    range: { start: 1, end },
    displayed: true,
    // Its root's row and its root's bands.
    contentCount: 1 + bands.filter((band) => band.band.timeline === root).length,
    item: {
      place: {
        x,
        y,
        length: 400,
        scale: 1,
        spacing: 1,
        margin: 0,
        width: cardWidth,
        height: cardHeight,
      },
      stated: {},
    },
    card: {
      size: { width: cardWidth, height: cardHeight },
      spacing: 1,
      margin: 0,
      stated: {},
    },
  };
  return {
    width,
    height,
    origin: { x: 0, y: 0 },
    boxes: [block, card, ...bands],
    axes: [],
    elisions: [],
    elements: [
      { type: "block", address: BUNDLE_ADDRESS, style, width, height },
      { type: "card", address, style, x, y, width: cardWidth, height: cardHeight, shadowOffset: 2 },
      ...elements,
    ],
    unmapped: [],
  };
}

function line(type: "timeline" | "child", id: string, xs: number, xe: number, y: number) {
  return {
    type,
    address: idAddress(id),
    style: INITIAL_STYLE,
    xs,
    xe,
    y,
    start: "circle",
    end: "arrowhead",
    cuts: [],
  } as const;
}

function map(id: string, xs: number, xe: number, yc: number) {
  const address = idAddress(id);
  return { type: "map", address, style: INITIAL_STYLE, xs, xe, yc, spacing: 2, cuts: [] } as const;
}

/** The fixture path of the manifest whose root states a band order of its own. */
export const ROOT_ORDER = "map_root_band_order";

/** The README's drawing S: `styled__score`'s timeline `score`, its five bands present. */
export const STYLED_DRAWN: Drawing = handDrawn(
  [600, 200],
  "score",
  [8, 8, 584, 184],
  [
    line("child", "b", 300, 500, 55),
    line("timeline", "score", 100, 500, 100),
    map("ticks", 100, 500, 105),
  ],
  [
    bandRecord("score", "children", 2, 100, [100, 40, 400, 30]),
    bandRecord("score", "markers", 1, 100, [100, 80, 400, 20], 2),
    bandRecord("score", "conversion_maps", -1, 100, [100, 100, 400, 10]),
    bandRecord("score", "regions", -2, 100, [100, 114, 400, 20]),
    bandRecord("score", "flow_control", -3, 100, [100, 138, 400, 22]),
  ],
);

/** The README's drawing M: `map`'s `melody` and its child `phrase`. */
export const MAP_DRAWN: Drawing = handDrawn(
  [600, 140],
  "melody",
  [8, 8, 584, 124],
  [
    map("ticks", 200, 400, 25),
    line("child", "phrase", 200, 400, 30),
    map("tempo", 100, 500, 63),
    line("timeline", "melody", 100, 500, 70),
  ],
  [
    bandRecord("melody", "children", 2, 70, [100, 16, 400, 20]),
    bandRecord("melody", "conversion_maps", 1, 70, [100, 56, 400, 14]),
    bandRecord("melody", "markers", -1, 70, [100, 70, 400, 16], 2),
    bandRecord("phrase", "conversion_maps", 1, 30, [200, 20, 200, 10], 1, { item: "melody" }),
  ],
);

/**
 * `view` with block A's `bundle_shared_parent` drawn as before its root was
 * shared, by one `set` of the block's `manifest`: `score` split into two
 * roots named "Score" alike, `score` holding `exposition` and a copy of
 * `recapitulation`'s tree, `score_b` a copy of `score`'s whole tree holding
 * the real `recapitulation` and a copy of `exposition`'s. Every copied ID
 * and every jump's target is renamed: a timeline's takes the suffix `_b`, a
 * generic one (`cmap_1`, `region_1`, `jump_1`) its number plus 100. Each root is then hung on by one group, so no root is
 * shared, the block is not arranged, and each frame keeps an ancestor card
 * of its own, laid out as the one root's two cards were.
 */
export function splitSharedParent(view: View): View {
  const { manifest } = blockIn(view, A);
  const [score] = manifest.timelines.filter((timeline) => timeline.id === "score");
  if (score === undefined) throw new Error("no score");
  // A generic ID `prefix_N` becomes `prefix_(N + 100)`, a timeline's own ID takes `_b`.
  const renamed = (id: string) =>
    /^[a-z]+_\d+$/.test(id) && !/^(take|timestamp)_/.test(id)
      ? id.replace(/\d+$/, (n) => String(Number(n) + 100))
      : `${id}_b`;
  // A copy of `value` whose IDs (of the keys `id` and `to`) are renamed, except in the subtree
  // of the timeline `kept` (none: every ID), which stays as it is.
  const copied = (value: unknown, kept: string | null): unknown => {
    if (Array.isArray(value)) return value.map((item) => copied(item, kept));
    if (value === null || typeof value !== "object") return value;
    const entries = Object.entries(value);
    if (entries.some(([key, item]) => key === "id" && item === kept)) return value;
    return Object.fromEntries(
      entries.map(([key, item]) => [
        key,
        (key === "id" || key === "to") && typeof item === "string"
          ? renamed(item)
          : copied(item, kept),
      ]),
    );
  };
  // The first root keeps its own IDs, a copy of `recapitulation`'s tree in place of it.
  const first = {
    ...score,
    children: score.children.map((child) =>
      child.id === "recapitulation" ? (copied(child, null) as typeof child) : child,
    ),
  };
  const second = copied(score, "recapitulation") as typeof score;
  return changed(view, {
    type: "set",
    changes: [
      {
        target: { block: A },
        values: {
          manifest: {
            ...manifest,
            timelines: manifest.timelines.flatMap((timeline) =>
              timeline.id === "score" ? [first, second] : [timeline],
            ),
          },
        },
      },
    ],
  });
}

/**
 * `view` with block A's manifest holding the group `kept` alone, by one `set`
 * of the block's `manifest`: every other group and its display order
 * dropped, so a root the groups shared is hung on by `kept` alone and no
 * longer shared, and the block, stating no arrangement, is not arranged.
 * A member of a dropped group that is a root becomes an ungrouped root; a
 * child is drawn where its root is; a GroupStamp on such a member becomes a
 * timestamp.
 */
export function withOnlyGroup(view: View, kept: string): View {
  const { manifest } = blockIn(view, A);
  const order = manifest.graphical?.order ?? {};
  const members = new Set(manifest.groups.find((group) => group.id === kept)?.members ?? []);
  // A GroupStamp needs its timeline in a group: one of a dropped group's member is a timestamp.
  const timestamps = (manifest.graphical?.timestamps ?? []).map((timestamp) => {
    if (!timestamp.groupstamp || members.has(timestamp.timeline)) return timestamp;
    const { groupstamp: _, ...rest } = timestamp;
    return rest;
  });
  return changed(view, {
    type: "set",
    changes: [
      {
        target: { block: A },
        values: {
          manifest: {
            ...manifest,
            groups: manifest.groups.filter((group) => group.id === kept),
            graphical: {
              ...manifest.graphical,
              order: Object.fromEntries(Object.entries(order).filter(([id]) => id === kept)),
              timestamps,
            },
          },
        },
      },
    ],
  });
}
