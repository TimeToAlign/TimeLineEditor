/**
 * The Elisions tab: the root's block, the group's block and the form of a
 * selected elision, each a collapsible block. The expected values are
 * derived in `README.md` ("The Elisions tab").
 */

import type { Subject } from "@timetoalign/tilie-arranger";
import {
  defaultsStored,
  liveStore,
  Pane,
  resolveSelection,
  stretchText,
} from "@timetoalign/tilie-arranger";
import type {
  Address,
  Block,
  Command,
  CommandEntry,
  Editing,
  ElementAddress,
  Selection,
  Store,
  TimelineManifest,
} from "@timetoalign/tilie-core";
import { findTimeline, selectionOf } from "@timetoalign/tilie-core";
import { virtualDrawing } from "@timetoalign/tilie-core/drawing";
import { Rational } from "@timetoalign/tilie-core/numbers";
import type { Drawing } from "@timetoalign/tilie-layout";
import { draw } from "@timetoalign/tilie-layout";
import { drawingOf, styleLayers } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import ElisionsPanel from "../src/inspector/ElisionsPanel.svelte";
import type { ElisionForm, GroupElisions, RootElisions } from "../src/inspector/elisions.ts";
import {
  blocksOf,
  elisionFormOf,
  fieldCommand,
  groupElisionsOf,
  NOT_DRAWN_FRAME,
  rootElisionsOf,
} from "../src/inspector/elisions.ts";
import Inspector from "../src/inspector/Inspector.svelte";
import PropertiesPanel from "../src/inspector/PropertiesPanel.svelte";
import { nameOf } from "../src/inspector/properties.ts";
import { PropertyDrafts } from "../src/inspector/propertyDrafts.svelte.ts";
import { selectedBlock } from "../src/inspector/selection.ts";
import { paneContext } from "../src/pane.ts";
import { holder } from "./holder.svelte.ts";
import { blockId, posting, providing, storeMints, storeOf, withElisionMode } from "./support.ts";

const B = blockId(0);
/** The arranger's entry as it is, `defaultsStored` answering as the arranger's until a test says otherwise. */
vi.mock("@timetoalign/tilie-arranger", async (actual) => {
  const arranger = await actual<typeof import("@timetoalign/tilie-arranger")>();
  return { ...arranger, defaultsStored: vi.fn(arranger.defaultsStored) };
});

const INSIDE = "groups/group_elided_inside";
const STORED = "bundles/bundle_elisions_stored";
const MEMBERS = "groups/group_elided_members";
const ARRANGED = "bundles/bundle_arranged_roots";

/** The fixture `name` opened under the workspace rule `auto` of its ancestor cards (`withElisionMode`). */
const opened = (name: string): Store => withElisionMode(storeOf(name), "auto");

function blockOf(store: Store): Block {
  const block = store.view.blocks[B];
  if (block === undefined) throw new Error(`no block ${B}`);
  return block;
}

function subjectsOf(store: Store, elements: readonly ElementAddress[]): Subject[] {
  const selection = selectionOf(elements.map((element) => ({ block: B, ...element })));
  return resolveSelection(store.view, selection, null, fontMetrics);
}

function drawn(store: Store) {
  return drawingOf(blockOf(store), store.view.graphical, fontMetrics);
}

function rootOf(store: Store, ...elements: ElementAddress[]): RootElisions | null {
  return rootElisionsOf(store.view, blockOf(store), subjectsOf(store, elements), drawn(store));
}

function groupOf(
  store: Store,
  edited: string | null,
  ...elements: ElementAddress[]
): GroupElisions | null {
  return groupElisionsOf(
    store.view,
    blockOf(store),
    subjectsOf(store, elements),
    drawn(store),
    edited,
  );
}

function formOf(store: Store, element: ElementAddress): ElisionForm | null {
  return elisionFormOf(blockOf(store), subjectsOf(store, [element]), drawn(store));
}

/**
 * What layout resolves `piece`'s `elision-display` to in `group_elided_inside`
 * (its initial value, drawing.md section 2.4): the oracle of every default
 * elision's display, which the editor never states itself.
 */
function layoutDisplay(store: Store): readonly string[] {
  return pieceExposure(drawn(store)).display;
}

/** The exposure of `piece`'s ancestor card in `drawing` of `group_elided_inside`. */
function pieceExposure(drawing: Drawing) {
  const exposure = drawing.elisions.find(
    (each) => each.kind === "ancestor_card" && each.key.member === "piece",
  );
  if (exposure === undefined) throw new Error("piece draws no ancestor card");
  return exposure;
}

/** Where `piece`'s card draws each of its gaps: its elision's address and its edges. */
const gapEdges = (drawing: Drawing) =>
  pieceExposure(drawing).gaps.map((gap) => [gap.address, gap.x1, gap.x2]);

const rowsOf = (rows: readonly { name: string; timeline: string; stretch: string }[]) =>
  rows.map((row) => [row.name, row.timeline, row.stretch]);

const rootRule = (root: string) => ({ addresses: [{ id: root, part: ["card"] }] });
const rootStyle = (root: string, set: object) => ({
  type: "style",
  select: rootRule(root),
  set,
  blocks: [B],
});
const at = (id: string): Address => ({ block: B, id });
/** The select of the block's rule of every ancestor card. */
const ANCESTOR_RULE = { element: "ancestor_card" };
/** The `style` stating `mode` on the block's rule of every ancestor card in `B`. */
const ancestorStyle = (mode: "auto" | "custom") => ({
  type: "style",
  select: ANCESTOR_RULE,
  set: { "elision-mode": mode },
  blocks: [B],
});
/** The `style` stating `mode` on the root `root`'s rule in `B`, as a command to dispatch. */
const modeRule = (root: string, mode: "full" | "proportional"): Command => ({
  type: "style",
  select: { addresses: [{ id: root, part: ["card"] }] },
  set: { "elision-mode": mode },
  blocks: [B],
});

/** `piece` of `group_elided_inside` made the one member of a new group "Whole". */
function insideWithPieceGrouped(): Store {
  const store = opened(INSIDE);
  const error = store.dispatch({
    type: "add",
    into: { block: B },
    group: { id: "group_2", name: "Whole", members: ["piece"] },
  });
  if (error !== null) throw new Error(error.message);
  return store;
}

describe("where the blocks are offered", () => {
  it.each<[ElementAddress[]]>([
    [[{ id: "excerpt", part: ["card"] }]],
    [[{ id: "first" }]],
    [[{ id: "piece" }]],
    [[{ id: "second", part: ["elision"] }]],
  ])("offers piece's block for %j", (elements) => {
    const root = rootOf(opened(INSIDE), ...elements);
    expect(root?.title).toBe('Parent timeline "Piece"');
    expect(root?.options.map((option) => option.mode)).toEqual(["full", "proportional", "custom"]);
    expect(root?.shown?.checked).toBe(true);
  });

  it.each<[ElementAddress[]]>([
    [[{ id: "recording" }]],
    [[{}]],
    [[{ id: "group_1" }]],
    [[{ id: "excerpt" }, { id: "recording" }]],
  ])("offers no root's block for %j", (elements) => {
    expect(rootOf(opened(INSIDE), ...elements)).toBe(null);
  });

  it("offers an ungrouped root's block with Full and Custom", () => {
    const root = rootOf(opened(STORED), { id: "page" });
    expect(root?.title).toBe('Elisions of "Page"');
    expect(root?.options.map((option) => option.mode)).toEqual(["full", "custom"]);
    expect(root?.shown).toBe(null);
  });

  it.each<[ElementAddress[]]>([
    [[{ id: "theme" }]],
    [[{ id: "group_1" }]],
    [[{ id: "elision_3" }]],
  ])("offers group_1's block for %j", (elements) => {
    const group = groupOf(opened(STORED), null, ...elements);
    expect(group?.title).toBe('Elisions in group "Theme"');
    expect(group?.drawn.checked).toBe(true);
  });

  it("offers group_1's block in its editor with nothing selected", () => {
    expect(groupOf(opened(STORED), "group_1")?.group).toBe("group_1");
    expect(groupOf(opened(STORED), null)).toBe(null);
  });

  it.each<[ElementAddress[]]>([[[{ id: "score" }]], [[{ id: "page" }]]])(
    "offers no group's block for %j",
    (elements) => {
      expect(groupOf(opened(STORED), null, ...elements)).toBe(null);
    },
  );

  it("offers no root's block for a group elision on a member root", () => {
    expect(rootOf(opened(STORED), { id: "elision_3" })).toBe(null);
  });
});

describe("what the blocks read", () => {
  it("reads piece's Proportional settings", () => {
    const store = opened(INSIDE);
    const root = rootOf(store, { id: "piece" });
    expect(root?.mode).toBe("proportional");
    expect(root?.proportional).toEqual({
      automatic: true,
      proportion: "0.142857",
      value: 0.14285714285714285,
      depthsAutomatic: true,
      depths: [
        { depth: 2, names: "First, Second", chosen: true },
        { depth: 1, names: "Piece", chosen: true },
      ],
      display: layoutDisplay(store),
    });
    expect(root?.custom).toBe(null);
  });

  it("reads score's stored card elisions", () => {
    const root = rootOf(opened(STORED), { id: "score" });
    expect(root?.mode).toBe("custom");
    expect(root?.proportional).toBe(null);
    expect(rowsOf(root?.custom?.rows ?? [])).toEqual([
      ["—", "Score", "0–16 ♩"],
      ["Development", "Score", "32–48 ♩"],
      ["—", "Score", "48–56 ♩"],
    ]);
    expect(root?.custom?.removeAll).toEqual({
      type: "remove",
      targets: ["elision_1", "elision_4", "elision_5", "elision_6"].map(at),
    });
    expect(root?.custom?.add).toEqual({
      type: "add",
      into: at("score"),
      elision: { start: [112, 3], end: [152, 3] },
    });
  });

  it("lists the gaps a card draws, each by what draws it, as layout records them", () => {
    const gapRows = (root: RootElisions | null) =>
      root?.gaps.map((gap) => [gap.origin, gap.timeline, gap.stretch, gap.between]);
    const stored = opened(STORED);
    expect(gapRows(rootOf(stored, { id: "score" }))).toEqual([
      ["stored", "Score", "0–16 ♩", null],
      ["carried from its group", "Recording", "0″–2″", null],
      ["stored", "Score", "32–48 ♩", null],
      ["stored", "Score", "48–56 ♩", null],
    ]);
    const inside = opened(INSIDE);
    const derived = rootOf(inside, { id: "piece" });
    expect(gapRows(derived)).toEqual([
      ["derived", "First", "0–8 ♩", null],
      ["derived", "First", "16–32 ♩", null],
      ["derived", "Second", "1–31 ♩", null],
    ]);
    expect(derived?.gaps.length).toBe(pieceExposure(drawn(inside)).gaps.length);
    const members = rootOf(opened(MEMBERS), { id: "piece" })?.gaps.map((gap) => gap.origin);
    expect([...(members ?? [])].sort()).toEqual([
      "carried from its group",
      "carried from its group",
      "derived",
      "derived",
    ]);
  });

  it("reads the Automatic switch from the cascaded mode", () => {
    const inside = opened(INSIDE);
    const piece = rootOf(inside, { id: "piece" })?.automatic;
    const [add, custom] = piece?.commands ?? [];
    expect([piece?.checked, (add as { type?: string } | undefined)?.type, custom]).toEqual([
      true,
      "add",
      rootStyle("piece", { "elision-mode": "custom" }),
    ]);
    expect(piece?.commands.length).toBe(2);
    const stored = opened(STORED);
    expect(rootOf(stored, { id: "score" })?.automatic).toEqual({
      checked: true,
      commands: [rootStyle("score", { "elision-mode": "custom" })],
      reason: null,
    });
    expect(rootOf(stored, { id: "session" })?.automatic).toEqual({
      checked: false,
      commands: [rootStyle("session", { "elision-mode": "auto" })],
      reason: null,
    });
  });

  it("reads session Full and page Custom", () => {
    const store = opened(STORED);
    expect(rootOf(store, { id: "session" })?.mode).toBe("full");
    const page = rootOf(store, { id: "page" });
    expect(page?.mode).toBe("custom");
    expect(rowsOf(page?.custom?.rows ?? [])).toEqual([["Appendix", "Page", "600–1 754 px"]]);
    expect(page?.custom?.add).toEqual({
      type: "add",
      into: at("page"),
      elision: { start: 585, end: 1169 },
    });
  });

  it("reads group_1's elisions", () => {
    const store = opened(STORED);
    const group = groupOf(store, null, { id: "theme" });
    expect(group?.drawn.checked).toBe(true);
    expect(group?.count).toBe("1 elision");
    expect(rowsOf(group?.rows ?? [])).toEqual([["—", "Recording", "0″–2″"]]);
    expect(group?.removeAll).toEqual({ type: "remove", targets: [at("elision_3")] });
    expect(group?.add).toEqual({
      type: "add",
      into: at("theme"),
      elision: { start: [8, 3], end: [16, 3] },
    });
    expect(groupOf(store, null, { id: "recording" })?.add).toEqual({
      type: "add",
      into: at("recording"),
      elision: { start: 3.3333333333333335, end: 6.666666666666667 },
    });
  });

  it("reads a frame's two elisions and adds into its first member", () => {
    const group = groupOf(opened(MEMBERS), null, { id: "group_1" });
    expect(group?.count).toBe("2 elisions");
    expect(rowsOf(group?.rows ?? [])).toEqual([
      ["Development", "Excerpt", "2–8 ♩"],
      ["—", "Phrase", "2–6 ♩"],
    ]);
    expect(group?.add).toEqual({
      type: "add",
      into: at("excerpt"),
      elision: { start: [16, 3], end: [32, 3] },
    });
  });

  it("disables Custom for a root whose elisions belong to its group", () => {
    const root = rootOf(insideWithPieceGrouped(), { id: "piece" });
    expect(root?.options.find((option) => option.mode === "custom")).toEqual({
      mode: "custom",
      commands: [],
      reason: 'its elisions belong to group "Whole"',
    });
  });
});

describe("a selected elision's form", () => {
  it("reads a card elision's stretch and no width", () => {
    const form = formOf(opened(STORED), { id: "elision_5" });
    expect(form?.title).toBe('Elision on "Score"');
    expect([form?.start, form?.end, form?.unit]).toEqual(["32", "48", "♩"]);
    expect(form?.also).toBe(null);
    expect(form === null ? [] : Object.keys(form).sort()).toEqual([
      "address",
      "also",
      "block",
      "display",
      "end",
      "manifest",
      "start",
      "stored",
      "timeline",
      "title",
      "unit",
    ]);
  });

  it("reads a group elision with what it also elides", () => {
    const form = formOf(opened(MEMBERS), { id: "elision_1" });
    expect(form?.title).toBe('Elision on "Excerpt"');
    expect(form?.also).toEqual([
      { timeline: "Piece", stretch: "18–24 ♩" },
      { timeline: "Voice", stretch: "3–12 ♩" },
      { timeline: "Sketch", stretch: "—" },
    ]);
    const seconds = formOf(opened(STORED), { id: "elision_3" });
    expect([seconds?.start, seconds?.end, seconds?.unit]).toEqual(["0.0", "2.0", "s"]);
    expect(seconds?.also).toEqual([
      { timeline: "Theme", stretch: "0–1 3/5 ♩" },
      { timeline: "Score", stretch: "16–17 3/5 ♩" },
      { timeline: "Take", stretch: "0″–5.1″" },
      { timeline: "Session", stretch: "30″–35.1″" },
    ]);
  });

  it("keeps a numerator past 2^53 whole", () => {
    const form = formOf(opened(STORED), { id: "elision_5" });
    if (form === null) throw new Error("no form");
    expect(fieldCommand(form, "start", "9007199254740993/2")).toEqual({
      ok: true,
      value: {
        type: "set",
        changes: [{ target: at("elision_5"), values: { start: [9007199254740993n, 2] } }],
      },
    });
  });

  it("names a stored elision and no default one", () => {
    const store = opened(STORED);
    expect(nameOf(store.view, subjectsOf(store, [{ id: "elision_5" }]), null)).toEqual({
      target: at("elision_5"),
      name: "Development",
      nullable: true,
      manifest: blockOf(store).manifest,
    });
    expect(nameOf(store.view, subjectsOf(store, [{ id: "elision_4" }]), null)?.name).toBe(null);
    const inside = opened(INSIDE);
    expect(
      nameOf(inside.view, subjectsOf(inside, [{ id: "second", part: ["elision"] }]), null),
    ).toBe(null);
  });

  it("reads a default elision read-only", () => {
    const form = formOf(opened(INSIDE), { id: "second", part: ["elision"] });
    expect(form?.title).toBe('Elision on "Second"');
    expect([form?.start, form?.end, form?.stored]).toEqual(["1", "31", null]);
  });

  it("is absent for anything but one elision", () => {
    expect(formOf(opened(INSIDE), { id: "piece" })).toBe(null);
  });
});

describe("the Elisions tab", () => {
  let app: ReturnType<typeof mount> | undefined;
  let selected: Address[] = [];
  /** The journal's length when the panel was mounted: the block's own `add` before it. */
  let base = 0;

  /** Unmount what is shown. */
  function hide(): void {
    if (app !== undefined) unmount(app);
    app = undefined;
    document.body.innerHTML = "";
  }

  afterEach(hide);

  /** Mount the tab's panel on `store` for `elements` of `B`, in `editing`, with `drafts`. */
  function show(
    store: Store,
    elements: ElementAddress[],
    editing: Editing | null = null,
    pane: Pane | null = null,
    drafts: PropertyDrafts = new PropertyDrafts(),
  ): void {
    const live = liveStore(store);
    const selection: Selection = selectionOf(elements.map((element) => ({ block: B, ...element })));
    const subjects = () =>
      resolveSelection(live.view, selection, editing, fontMetrics, pane ?? undefined);
    selected = [];
    base = store.journal.length;
    const context: Map<unknown, unknown> = posting([]);
    if (pane !== null) for (const [key, value] of paneContext(pane)) context.set(key, value);
    app = mount(ElisionsPanel, {
      target: document.body,
      context,
      props: {
        get view() {
          return live.view;
        },
        store,
        get block() {
          return selectedBlock(live.view, subjects());
        },
        get subjects() {
          return subjects();
        },
        editing,
        placement: null,
        drafts,
        onselect: (addresses: readonly Address[]) => selected.push(...addresses),
      },
    });
    flushSync();
  }

  const part = (testid: string) => document.querySelector(`[data-testid="${testid}"]`);
  const radio = (testid: string, word: string) =>
    [...(part(testid)?.querySelectorAll<HTMLInputElement>('.mode input[type="radio"]') ?? [])].find(
      (input) => input.parentElement?.textContent?.trim() === word,
    );
  const checked = (testid: string) =>
    [...(part(testid)?.querySelectorAll<HTMLInputElement>('.mode input[type="radio"]') ?? [])]
      .filter((input) => input.checked)
      .map((input) => input.value);
  const button = (text: string, within: Element | null = document.body) =>
    [...(within?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find(
      (found) => found.textContent?.trim() === text,
    );
  const input = (name: string, within: Element | null = document.body) =>
    within?.querySelector<HTMLInputElement>(`input[name="${name}"]`) ?? null;

  function click(found: HTMLElement | undefined | null): void {
    found?.click();
    flushSync();
  }

  function enter(field: HTMLInputElement | null, text: string): void {
    if (field === null) throw new Error("no field");
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    flushSync();
  }

  const commands = (store: Store) =>
    store.journal.map((entry) => (entry as CommandEntry | undefined)?.command);
  const last = (store: Store) => commands(store).at(-1);

  /** The disclosure button heading the block of `testid`. */
  const expander = (testid: string) =>
    document.querySelector<HTMLButtonElement>(`[data-testid="${testid}-expand"]`);
  /** Every block as [its test ID, its button's accessible name, aria-expanded, its region hidden]. */
  const blocks = () =>
    [...document.querySelectorAll<HTMLElement>("section.tile")].map((tile) => {
      const button = tile.querySelector("h3 button");
      const region = document.getElementById(button?.getAttribute("aria-controls") ?? "");
      return [
        tile.dataset.testid,
        button?.textContent?.replace(/\s+/g, " ").trim(),
        button?.getAttribute("aria-expanded"),
        region?.hidden,
      ];
    });

  it("holds the blocks the Properties panel no longer shows", () => {
    for (const [fixture, element] of [
      [INSIDE, { id: "excerpt", part: ["card"] }],
      [STORED, { id: "theme" }],
      [STORED, { id: "elision_5" }],
    ] as const) {
      const store = storeOf(fixture);
      const live = liveStore(store);
      const selection = selectionOf([{ block: B, ...element }]);
      const subjects = resolveSelection(live.view, selection, null, fontMetrics);
      const properties = mount(PropertiesPanel, {
        target: document.body,
        context: posting([]),
        props: {
          view: live.view,
          store,
          block: selectedBlock(live.view, subjects),
          subjects,
          editing: null,
          placement: null,
          drafts: new PropertyDrafts(),
        },
      });
      flushSync();
      expect(["elisions", "group-elisions", "elision-form"].map((testid) => part(testid))).toEqual([
        null,
        null,
        null,
      ]);
      unmount(properties);
      document.body.innerHTML = "";
    }
  });

  it("tells a timeline's block from a group's by their names, both collapsed", () => {
    show(opened(MEMBERS), [{ id: "excerpt" }]);
    expect(blocks()).toEqual([
      ["elisions", 'Timeline Parent timeline "Piece" Proportional, 4 gaps drawn', "false", true],
      ["group-elisions", 'Group Elisions in group "Theme" Custom, 2 elisions', "false", true],
    ]);
  });

  it("opens one block on a click, and closes it again", () => {
    show(opened(MEMBERS), [{ id: "excerpt" }]);
    click(expander("elisions"));
    expect(blocks().map(([testid, , expanded, hidden]) => [testid, expanded, hidden])).toEqual([
      ["elisions", "true", false],
      ["group-elisions", "false", true],
    ]);
    click(expander("elisions"));
    expect(blocks().map(([, , expanded]) => expanded)).toEqual(["false", "false"]);
  });

  it.each<[string, ElementAddress, unknown[]]>([
    [
      STORED,
      { id: "elision_5" },
      [
        ["elisions", 'Timeline Parent timeline "Score" Custom, 3 elisions', "true", false],
        ["elision-form", 'Elision Elision on "Score" 32–48 ♩', "true", false],
      ],
    ],
    [
      STORED,
      { id: "elision_3" },
      [
        ["group-elisions", 'Group Elisions in group "Theme" Custom, 1 elision', "true", false],
        ["elision-form", 'Elision Elision on "Recording" 0.0–2.0 s', "true", false],
      ],
    ],
    [
      INSIDE,
      { id: "second", part: ["elision"] },
      [
        ["elisions", 'Timeline Parent timeline "Piece" Proportional, 3 gaps drawn', "true", false],
        ["elision-form", 'Elision Elision on "Second" 1–31 ♩, automatic', "true", false],
      ],
    ],
  ])("opens the blocks of %s's %j without a click", (fixture, element, expected) => {
    show(opened(fixture), [element]);
    expect(blocks()).toEqual(expected);
  });

  it("keeps a block's state for the selected elision apart from its own", () => {
    const store = opened(STORED);
    const drafts = new PropertyDrafts();
    show(store, [{ id: "elision_5" }], null, null, drafts);
    click(expander("elisions"));
    expect(expander("elisions")?.getAttribute("aria-expanded")).toBe("false");
    hide();
    show(store, [{ id: "elision_5" }], null, null, drafts);
    expect(expander("elisions")?.getAttribute("aria-expanded")).toBe("false");
    hide();
    show(store, [{ id: "score" }], null, null, drafts);
    expect(expander("elisions")?.getAttribute("aria-expanded")).toBe("false");
    click(expander("elisions"));
    hide();
    show(store, [{ id: "score" }], null, null, drafts);
    expect(expander("elisions")?.getAttribute("aria-expanded")).toBe("true");
    hide();
    show(store, [{ id: "elision_5" }], null, null, drafts);
    expect(expander("elisions")?.getAttribute("aria-expanded")).toBe("false");
  });

  /** The timeline's block of `score` in `bundle_elisions_stored`, mounted for `score` with `drafts`. */
  function scoreBlock(store: Store, drafts: PropertyDrafts): ReturnType<typeof blocks> {
    hide();
    show(store, [{ id: "score" }], null, null, drafts);
    return blocks();
  }

  it.each<[string, () => HTMLElement | null | undefined, Command, string]>([
    [
      "the form's Delete",
      () => button("Delete elision", part("elision-form")),
      { type: "remove", targets: [at("elision_5")] },
      "Custom, 2 elisions",
    ],
    [
      "the × of its row",
      () =>
        part("elisions")?.querySelector<HTMLButtonElement>(
          '.rows .delete[aria-label="Delete the elision of Score, 32–48 ♩"]',
        ),
      { type: "remove", targets: [at("elision_5")] },
      "Custom, 2 elisions",
    ],
    [
      "Remove all",
      () => button("Remove all", part("elisions")),
      {
        type: "remove",
        targets: [at("elision_1"), at("elision_4"), at("elision_5"), at("elision_6")],
      },
      "Proportional, 3 gaps drawn",
    ],
  ])("keeps the block that held elision_5 open after %s", (_, control, command, summary) => {
    const store = opened(STORED);
    const drafts = new PropertyDrafts();
    show(store, [{ id: "elision_5" }], null, null, drafts);
    click(control());
    expect(last(store)).toEqual(command);
    expect(store.journal.length - base).toBe(1);
    expect(scoreBlock(store, drafts)).toEqual([
      ["elisions", `Timeline Parent timeline "Score" ${summary}`, "true", false],
    ]);
  });

  it("leaves a block never acted in collapsed", () => {
    const store = opened(MEMBERS);
    const drafts = new PropertyDrafts();
    show(store, [{ id: "elision_1" }], null, null, drafts);
    click(button("Remove all", part("group-elisions")));
    expect(last(store)).toEqual({
      type: "remove",
      targets: [at("elision_1"), at("elision_2")],
    });
    hide();
    show(store, [{ id: "excerpt" }], null, null, drafts);
    expect(blocks()).toEqual([
      ["elisions", 'Timeline Parent timeline "Piece" Proportional, 2 gaps drawn', "false", true],
      ["group-elisions", 'Group Elisions in group "Theme" Custom, 0 elisions', "true", false],
    ]);
  });

  it("respects a close after an action", () => {
    const store = opened(STORED);
    const drafts = new PropertyDrafts();
    show(store, [{ id: "elision_5" }], null, null, drafts);
    click(button("Delete elision", part("elision-form")));
    expect(scoreBlock(store, drafts).map(([, , expanded]) => expanded)).toEqual(["true"]);
    click(expander("elisions"));
    expect(scoreBlock(store, drafts)).toEqual([
      ["elisions", 'Timeline Parent timeline "Score" Custom, 2 elisions', "false", true],
    ]);
  });

  it.each<[string, () => void, unknown[], Address[], string]>([
    [
      "a mode change",
      () => click(radio("elisions", "Full")),
      [rootStyle("score", { "elision-mode": "full" })],
      [],
      "Full",
    ],
    [
      "Add elision",
      () => click(button("Add elision", part("elisions"))),
      [
        {
          type: "add",
          into: at("score"),
          elision: { start: [112, 3], end: [152, 3] },
          ids: storeMints("elision"),
        },
      ],
      [],
      "Custom, 4 elisions",
    ],
    [
      "a row's click",
      () => click(part("elisions")?.querySelectorAll<HTMLButtonElement>(".rows .row")[0]),
      [],
      [at("elision_4")],
      "Custom, 3 elisions",
    ],
  ])(
    "keeps the block that held elision_5 open after %s",
    (_, act, journal, rowsSelected, summary) => {
      const store = opened(STORED);
      const drafts = new PropertyDrafts();
      show(store, [{ id: "elision_5" }], null, null, drafts);
      act();
      expect([commands(store).slice(base), selected]).toEqual([journal, rowsSelected]);
      expect(scoreBlock(store, drafts)).toEqual([
        ["elisions", `Timeline Parent timeline "Score" ${summary}`, "true", false],
      ]);
    },
  );

  it.each<[string, () => void, unknown[], string]>([
    [
      "the × of elision_4's row",
      () => click(part("elisions")?.querySelectorAll<HTMLButtonElement>(".rows .delete")[0]),
      [{ type: "remove", targets: [at("elision_4")] }],
      "Custom, 2 elisions",
    ],
    [
      "a mode change",
      () => click(radio("elisions", "Full")),
      [rootStyle("score", { "elision-mode": "full" })],
      "Full",
    ],
  ])("keeps a close made while elision_5 is selected, after %s", (_, act, journal, summary) => {
    const store = opened(STORED);
    const drafts = new PropertyDrafts();
    show(store, [{ id: "elision_5" }], null, null, drafts);
    act();
    click(expander("elisions"));
    expect([
      commands(store).slice(base),
      expander("elisions")?.getAttribute("aria-expanded"),
    ]).toEqual([journal, "false"]);
    expect(scoreBlock(store, drafts)).toEqual([
      ["elisions", `Timeline Parent timeline "Score" ${summary}`, "false", true],
    ]);
  });

  it("keeps a close of the group's block made while elision_3 is selected", () => {
    const store = opened(STORED);
    const drafts = new PropertyDrafts();
    show(store, [{ id: "elision_3" }], null, null, drafts);
    click(input("frame-drawn", part("group-elisions")));
    click(expander("group-elisions"));
    expect(commands(store).slice(base)).toEqual([
      {
        type: "style",
        select: { addresses: [{ id: "group_1" }] },
        set: { "elision-mode": "full" },
        blocks: [B],
      },
    ]);
    hide();
    show(store, [{ id: "theme" }], null, null, drafts);
    expect(blocks()).toEqual([
      ["elisions", 'Timeline Parent timeline "Score" Custom, 3 elisions', "false", true],
      ["group-elisions", 'Group Elisions in group "Theme" Full, 1 elision', "false", true],
    ]);
  });

  it("keeps an opened block through a change of tab and a closed drawer", () => {
    const store = opened(INSIDE);
    const live = liveStore(store);
    const drafts = new PropertyDrafts();
    const selected = holder<Selection>(selectionOf([{ block: B, id: "piece" }]));
    const inspect = () => {
      app = mount(providing(Inspector), {
        target: document.body,
        context: posting([]),
        props: {
          live,
          get selection() {
            return selected.value;
          },
          drafts,
        },
      });
      flushSync();
    };
    const tab = (name: string) =>
      click(
        [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
          (each) => each.textContent?.trim() === name,
        ),
      );
    inspect();
    tab("Elisions");
    expect(expander("elisions")?.getAttribute("aria-expanded")).toBe("false");
    click(expander("elisions"));
    tab("Properties");
    expect(expander("elisions")).toBe(null);
    tab("Elisions");
    expect(expander("elisions")?.getAttribute("aria-expanded")).toBe("true");
    hide();
    inspect();
    tab("Elisions");
    expect(expander("elisions")?.getAttribute("aria-expanded")).toBe("true");
  });

  it("says what to select with nothing to configure", () => {
    for (const [store, elements] of [
      [opened(STORED), []],
      [opened("bare"), [{}]],
    ] as const) {
      show(store, [...elements]);
      expect(blocks()).toEqual([]);
      expect(document.body.textContent?.trim()).toBe(
        "Select one timeline, card or group frame to edit its elisions.",
      );
      hide();
    }
  });

  it("switches to Full and back by undo, one entry each", () => {
    const store = opened(INSIDE);
    show(store, [{ id: "piece" }]);
    expect(checked("elisions")).toEqual(["proportional"]);
    click(radio("elisions", "Full"));
    expect(store.journal.length - base).toBe(1);
    expect(last(store)).toEqual(rootStyle("piece", { "elision-mode": "full" }));
    expect(checked("elisions")).toEqual(["full"]);
    store.undo();
    flushSync();
    expect(checked("elisions")).toEqual(["proportional"]);
  });

  it("hides the card and shows it Proportional again, leaving no rule", () => {
    const store = opened(INSIDE);
    show(store, [{ id: "piece" }]);
    const shown = () => input("card-shown", part("elisions"));
    expect(shown()?.checked).toBe(true);
    click(shown());
    expect(last(store)).toEqual(rootStyle("piece", { display: "none" }));
    expect(drawn(store).boxes.filter((box) => box.ancestor !== undefined)).toEqual([]);
    expect([shown()?.checked, checked("elisions")]).toEqual([false, []]);
    expect(blocks()[0]?.[1]).toBe('Timeline Parent timeline "Piece" Hidden');
    click(shown());
    expect(store.journal.length - base).toBe(2);
    expect(last(store)).toEqual(rootStyle("piece", { display: null }));
    expect(checked("elisions")).toEqual(["proportional"]);
    expect(blockOf(store).manifest.graphical?.rules).toEqual([]);
  });

  it("stores the drawn defaults in one add and removes them all in one", () => {
    const store = opened(INSIDE);
    const display = layoutDisplay(store);
    show(store, [{ id: "piece" }]);
    click(radio("elisions", "Custom"));
    expect(store.journal.length - base).toBe(1);
    // The store's minter gives the three their IDs, in list order, which is canonical order.
    const ids = storeMints("elision", "elision", "elision");
    expect(last(store)).toEqual({
      type: "add",
      into: { block: B },
      ids,
      elision: [
        {
          timeline: "first",
          start: [0, 1],
          end: [8, 1],
          width: { canvas: 57.14285714285714 },
          display: [...display],
        },
        {
          timeline: "first",
          start: [16, 1],
          end: [32, 1],
          width: { canvas: 114.28571428571428 },
          display: [...display],
        },
        {
          timeline: "second",
          start: [1, 1],
          end: [31, 1],
          width: { canvas: 128.57142857142856 },
          display: [...display],
        },
      ],
    });
    expect(checked("elisions")).toEqual(["custom"]);
    expect(part("elisions")?.querySelectorAll(".rows li")).toHaveLength(3);
    click(button("Remove all", part("elisions")));
    expect(store.journal.length - base).toBe(2);
    expect(last(store)).toEqual({ type: "remove", targets: ids.map(at) });
    expect(checked("elisions")).toEqual(["proportional"]);
  });

  it("keeps stored elisions in the background through Full and Proportional", () => {
    const store = opened(STORED);
    show(store, [{ id: "score" }]);
    click(radio("elisions", "Full"));
    expect(last(store)).toEqual(rootStyle("score", { "elision-mode": "full" }));
    click(radio("elisions", "Custom"));
    expect(last(store)).toEqual(rootStyle("score", { "elision-mode": "custom" }));
    expect(checked("elisions")).toEqual(["custom"]);
    click(radio("elisions", "Proportional"));
    expect(last(store)).toEqual(rootStyle("score", { "elision-mode": "proportional" }));
    expect(store.journal.length - base).toBe(3);
  });

  it("starts Custom from full timelines with nothing stored", () => {
    const store = withElisionMode(storeOf(INSIDE), "custom");
    show(store, [{ id: "piece" }]);
    click(radio("elisions", "Full"));
    click(radio("elisions", "Custom"));
    expect(last(store)).toEqual(rootStyle("piece", { "elision-mode": "custom" }));
    expect(checked("elisions")).toEqual(["custom"]);
    expect(part("elisions")?.querySelectorAll(".rows li")).toHaveLength(0);
  });

  it("stores the defaults and states Custom where a rule states Proportional", () => {
    const store = opened(INSIDE);
    expect(store.dispatch(modeRule("piece", "proportional"))).toBeNull();
    show(store, [{ id: "piece" }]);
    click(radio("elisions", "Custom"));
    const [add, custom] = commands(store).slice(base);
    expect([(add as { type?: string } | undefined)?.type, custom]).toEqual([
      "add",
      rootStyle("piece", { "elision-mode": "custom" }),
    ]);
    expect(store.journal.length - base).toBe(2);
    expect(checked("elisions")).toEqual(["custom"]);
    expect(part("elisions")?.querySelectorAll(".rows li")).toHaveLength(3);
  });

  it("unticks Automatic: the drawn gaps stored where they are drawn, Custom stated, undone in two", () => {
    const store = opened(INSIDE);
    const before = gapEdges(drawn(store));
    const stretches = rootOf(store, { id: "piece" })?.gaps.map((gap) => [
      gap.timeline,
      gap.stretch,
    ]);
    show(store, [{ id: "piece" }]);
    const automatic = () => input("elision-automatic", part("elisions"));
    expect(automatic()?.checked).toBe(true);
    const ids = storeMints("elision", "elision", "elision");
    click(automatic());
    expect(store.journal.length - base).toBe(2);
    const [add, custom] = commands(store).slice(base);
    expect([(add as { type?: string; ids?: unknown } | undefined)?.ids, custom]).toEqual([
      ids,
      rootStyle("piece", { "elision-mode": "custom" }),
    ]);
    expect([automatic()?.checked, checked("elisions")]).toEqual([false, ["custom"]]);
    const after = rootOf(store, { id: "piece" });
    expect(after?.gaps.map((gap) => [gap.origin, gap.timeline, gap.stretch])).toEqual(
      (stretches ?? []).map(([timeline, stretch]) => ["stored", timeline, stretch]),
    );
    expect(rowsOf(after?.custom?.rows ?? [])).toEqual(
      (stretches ?? []).map(([timeline, stretch]) => ["—", timeline, stretch]),
    );
    expect(gapEdges(drawn(store)).map(([, x1, x2]) => [x1, x2])).toEqual(
      before.map(([, x1, x2]) => [x1, x2]),
    );
    click(part("elisions")?.querySelectorAll<HTMLButtonElement>(".rows .delete")[0]);
    expect(last(store)).toEqual({ type: "remove", targets: [at(ids[0] ?? "")] });
    expect(part("elisions")?.querySelectorAll(".rows li")).toHaveLength(2);
    store.undo();
    store.undo();
    store.undo();
    flushSync();
    expect([automatic()?.checked, checked("elisions")]).toEqual([true, ["proportional"]]);
    expect(rootOf(store, { id: "piece" })?.gaps.map((gap) => gap.origin)).toEqual([
      "derived",
      "derived",
      "derived",
    ]);
  });

  it("ticks Automatic again by stating auto, one entry", () => {
    const store = opened(STORED);
    show(store, [{ id: "session" }]);
    const automatic = () => input("elision-automatic", part("elisions"));
    expect(automatic()?.checked).toBe(false);
    const at0 = store.journal.length;
    click(automatic());
    expect(store.journal.length - at0).toBe(1);
    expect(last(store)).toEqual(rootStyle("session", { "elision-mode": "auto" }));
    expect(automatic()?.checked).toBe(true);
  });

  /** The block's switch, the rules of its select in `B`'s manifest, and `piece`'s exposure as layout records it. */
  function blockSwitch(store: Store) {
    const box = input("block-elision-automatic", part("block-elisions"));
    const rules = (blockOf(store).manifest.graphical?.rules ?? []).filter(
      (rule) => JSON.stringify(rule.select) === JSON.stringify(ANCESTOR_RULE),
    );
    const piece = pieceExposure(drawn(store));
    return {
      checked: box?.checked,
      rules: rules.map((rule) => rule.set),
      piece: [piece.mode, piece.drawn, piece.gaps.map((gap) => gap.origin)],
    };
  }

  it("unticks and ticks the block's switch, one rule and one entry each, storing nothing", () => {
    const store = opened(INSIDE);
    show(store, [{}]);
    expect(blocks()).toEqual([
      ["block-elisions", "Block Anonymous bundle Automatic", "true", false],
    ]);
    expect(part("block-elisions")?.querySelector("label.check")?.textContent?.trim()).toBe(
      "Automatic elisions on the faded tracks",
    );
    expect(part("block-elisions")?.querySelector(".hint")?.textContent).toBe(
      "Unticked, every faded track is drawn at true scale (Custom) and no derived gap is stored; a track's own Automatic outranks this switch.",
    );
    expect(blockSwitch(store)).toEqual({
      checked: true,
      rules: [],
      piece: ["auto", "proportional", ["default", "default", "default"]],
    });
    click(input("block-elision-automatic", part("block-elisions")));
    expect(store.journal.length - base).toBe(1);
    expect(last(store)).toEqual(ancestorStyle("custom"));
    expect(blockSwitch(store)).toEqual({
      checked: false,
      rules: [{ "elision-mode": "custom" }],
      piece: ["custom", "custom", []],
    });
    expect(blocks()[0]?.[1]).toBe("Block Anonymous bundle Custom");
    click(input("block-elision-automatic", part("block-elisions")));
    expect(store.journal.length - base).toBe(2);
    expect(last(store)).toEqual(ancestorStyle("auto"));
    expect(blockSwitch(store)).toEqual({
      checked: true,
      rules: [{ "elision-mode": "auto" }],
      piece: ["auto", "proportional", ["default", "default", "default"]],
    });
    store.undo();
    flushSync();
    expect(blockSwitch(store)).toEqual({
      checked: false,
      rules: [{ "elision-mode": "custom" }],
      piece: ["custom", "custom", []],
    });
    store.redo();
    flushSync();
    expect(blockSwitch(store)).toEqual({
      checked: true,
      rules: [{ "elision-mode": "auto" }],
      piece: ["auto", "proportional", ["default", "default", "default"]],
    });
  });

  it("ticks the block's switch under the initial custom by adding its one rule", () => {
    const store = storeOf(INSIDE);
    show(store, [{}]);
    expect(blockSwitch(store)).toEqual({
      checked: false,
      rules: [],
      piece: ["custom", "custom", []],
    });
    click(input("block-elision-automatic", part("block-elisions")));
    expect(store.journal.length - base).toBe(1);
    expect(last(store)).toEqual(ancestorStyle("auto"));
    expect(blockSwitch(store)).toEqual({
      checked: true,
      rules: [{ "elision-mode": "auto" }],
      piece: ["auto", "proportional", ["default", "default", "default"]],
    });
  });

  it("lets a root's own Automatic outrank the block's switch", () => {
    const store = opened(INSIDE);
    show(store, [{}]);
    click(input("block-elision-automatic", part("block-elisions")));
    hide();
    show(store, [{ id: "piece" }]);
    const automatic = () => input("elision-automatic", part("elisions"));
    expect(automatic()?.checked).toBe(false);
    click(automatic());
    expect(store.journal.length - base).toBe(1);
    expect(last(store)).toEqual(rootStyle("piece", { "elision-mode": "auto" }));
    hide();
    show(store, [{}]);
    expect(blockSwitch(store)).toEqual({
      checked: false,
      rules: [{ "elision-mode": "custom" }],
      piece: ["auto", "proportional", ["default", "default", "default"]],
    });
  });

  it("refuses unticking Automatic as a whole where the derived gaps cannot be stored", async () => {
    const { defaultsStored: real } = await vi.importActual<
      typeof import("@timetoalign/tilie-arranger")
    >("@timetoalign/tilie-arranger");
    const reason = "The automatic elisions cannot be stored.";
    vi.mocked(defaultsStored).mockImplementation(() => ({ refused: reason }));
    try {
      const store = opened(INSIDE);
      expect(rootOf(store, { id: "piece" })?.automatic).toEqual({
        checked: true,
        commands: [],
        reason,
      });
      show(store, [{ id: "piece" }]);
      const automatic = () => input("elision-automatic", part("elisions"));
      const at0 = store.journal.length;
      const sent = commands(store).length;
      click(automatic());
      expect(store.journal.length - at0).toBe(0);
      expect(commands(store).length - sent).toBe(0);
      expect([automatic()?.checked, checked("elisions")]).toEqual([true, ["proportional"]]);
      expect(rootOf(store, { id: "piece" })?.gaps.map((gap) => gap.origin)).toEqual([
        "derived",
        "derived",
        "derived",
      ]);
      expect(part("elisions")?.querySelector(".problem")?.textContent).toBe(reason);
    } finally {
      vi.mocked(defaultsStored).mockImplementation(real);
    }
  });

  it("switches whether a frame draws its elisions", () => {
    const store = storeOf(STORED);
    show(store, [{ id: "theme" }]);
    const frame = (set: object) => ({
      type: "style",
      select: { addresses: [{ id: "group_1" }] },
      set,
      blocks: [B],
    });
    const box = () => input("frame-drawn", part("group-elisions"));
    expect(box()?.checked).toBe(true);
    click(box());
    expect(last(store)).toEqual(frame({ "elision-mode": "full" }));
    expect(box()?.checked).toBe(false);
    click(box());
    // `session`'s rule states a mode too, so the frame's `custom` is stated.
    expect(last(store)).toEqual(frame({ "elision-mode": "custom" }));
    expect(box()?.checked).toBe(true);
    expect(store.journal.length - base).toBe(2);
  });

  it("shows the group's block in its editor with nothing selected", () => {
    show(opened(STORED), [], { kind: "group", target: { block: B, id: "group_1" } });
    expect(part("group-elisions")?.querySelector("h3 .title")?.textContent).toBe(
      'Elisions in group "Theme"',
    );
  });

  it("holds Custom with its reason where the root's elisions belong to its group", () => {
    const store = insideWithPieceGrouped();
    show(store, [{ id: "piece" }]);
    const custom = radio("elisions", "Custom");
    expect(custom?.getAttribute("aria-disabled")).toBe("true");
    const hint = document.getElementById(custom?.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe('Custom: its elisions belong to group "Whole"');
    click(custom);
    expect(store.journal.length - base).toBe(0);
    expect(checked("elisions")).toEqual(["proportional"]);
  });

  it("states the proportion, types it and gives it back to Automatic", () => {
    const store = opened(INSIDE);
    show(store, [{ id: "piece" }]);
    const section = part("elisions");
    const before = gapEdges(drawn(store));
    click(input("proportion-automatic", section));
    expect(last(store)).toEqual(rootStyle("piece", { "elision-proportion": 0.14285714285714285 }));
    expect(pieceExposure(drawn(store)).automatic).toBe(false);
    expect(gapEdges(drawn(store))).toEqual(before);
    expect(input("proportion-automatic", section)?.checked).toBe(false);
    expect(input("proportion", section)?.value).toBe("0.142857");
    enter(input("proportion", section), "0.5");
    expect(last(store)).toEqual(rootStyle("piece", { "elision-proportion": 0.5 }));
    enter(input("proportion", section), "2");
    expect(store.journal.length - base).toBe(2);
    expect(input("proportion", section)?.getAttribute("aria-invalid")).toBe("true");
    expect(section?.querySelector(".problem")?.textContent).toBe(
      "2 is no proportion: write a number above 0 and at most 1",
    );
    click(input("proportion-automatic", section));
    expect(last(store)).toEqual(rootStyle("piece", { "elision-proportion": null }));
    expect(store.journal.length - base).toBe(3);
  });

  it("reads the proportion the canvas draws at its pane", () => {
    const store = opened(INSIDE);
    const pane = new Pane();
    pane.measure(1100, 800);
    const block = blockOf(store);
    const canvas = pieceExposure(
      drawingOf(block, store.view.graphical, fontMetrics, undefined, pane),
    ).proportion;
    const paneless = pieceExposure(drawn(store)).proportion;
    expect(paneless).toBe(0.14285714285714285);
    expect(canvas).not.toBe(paneless);
    if (canvas === null) throw new Error("piece's card takes no proportion");
    show(store, [{ id: "piece" }], null, pane);
    const section = part("elisions");
    expect(input("proportion", section)?.value).toBe(String(Number(canvas.toFixed(6))));
    click(input("proportion-automatic", section));
    expect(last(store)).toEqual(rootStyle("piece", { "elision-proportion": canvas }));
  });

  it("chooses the rows by depth, never none", () => {
    const store = opened(INSIDE);
    show(store, [{ id: "piece" }]);
    const section = part("elisions");
    click(input("depths-automatic", section));
    expect(last(store)).toEqual(rootStyle("piece", { "elision-depths": "1 2" }));
    const depth = (n: number) =>
      section?.querySelector<HTMLInputElement>(`input[name="depth"][value="${n}"]`) ?? null;
    click(depth(2));
    expect(last(store)).toEqual(rootStyle("piece", { "elision-depths": "1" }));
    expect(depth(1)?.disabled).toBe(true);
    expect(store.journal.length - base).toBe(2);
  });

  it("toggles what every default elision shows", () => {
    const store = opened(INSIDE);
    show(store, [{ id: "piece" }]);
    const shown = layoutDisplay(store);
    const pressed = () =>
      [...(part("elisions")?.querySelectorAll<HTMLButtonElement>(".toggle") ?? [])]
        .filter((toggle) => toggle.getAttribute("aria-pressed") === "true")
        .map((toggle) => toggle.textContent?.trim());
    const LABELS: { [word: string]: string } = {
      ellipsis: "Ellipsis",
      name: "Name",
      coordinate: "Coordinate",
      continuation: "Lines",
    };
    expect(pressed()).toEqual(shown.map((word) => LABELS[word]));
    click(button("Lines", part("elisions")));
    expect(last(store)).toEqual(
      rootStyle("piece", { "elision-display": [...shown, "continuation"].join(" ") }),
    );
    store.dispatch({
      type: "style",
      select: { addresses: [{ id: "piece", part: ["card"] }] },
      set: { "elision-display": "ellipsis" },
      blocks: [B],
    });
    flushSync();
    expect(pressed()).toEqual(["Ellipsis"]);
    click(button("Ellipsis", part("elisions")));
    expect(last(store)).toEqual(rootStyle("piece", { "elision-display": "none" }));
  });

  it("selects a row and deletes one stored elision", () => {
    const store = opened(STORED);
    show(store, [{ id: "score" }]);
    const rows = part("elisions")?.querySelectorAll<HTMLButtonElement>(".rows .row");
    click(rows?.[1]);
    expect(selected).toEqual([at("elision_5")]);
    click(part("elisions")?.querySelectorAll<HTMLButtonElement>(".rows .delete")[0]);
    expect(last(store)).toEqual({ type: "remove", targets: [at("elision_4")] });
    expect(store.journal.length - base).toBe(1);
  });

  it("edits a stored elision exactly, one command each", () => {
    const store = opened(STORED);
    show(store, [{ id: "elision_5" }]);
    const form = () => part("elision-form");
    enter(input("start", form()), "33.5");
    expect(last(store)).toEqual({
      type: "set",
      changes: [{ target: at("elision_5"), values: { start: [67, 2] } }],
    });
    enter(input("start", form()), "x");
    expect(store.journal.length - base).toBe(1);
    expect(input("start", form())?.getAttribute("aria-invalid")).toBe("true");
    expect(form()?.querySelector(".problem")?.textContent).toBe(
      '"x" is no fraction value; write an integer, n/d, a b/c or a decimal',
    );
    expect(store.journal.length - base).toBe(1);
  });

  it("toggles a word and deletes, one command each, and offers no width", () => {
    const store = opened(STORED);
    show(store, [{ id: "elision_5" }]);
    const form = () => part("elision-form");
    expect(form()?.querySelectorAll('input[type="radio"]')).toHaveLength(0);
    expect(
      [...(form()?.querySelectorAll<HTMLInputElement>('input[type="text"]') ?? [])].map(
        (field) => field.name,
      ),
    ).toEqual(["start", "end"]);
    click(button("Ellipsis", form()));
    expect(last(store)).toEqual({
      type: "set",
      changes: [{ target: at("elision_5"), values: { display: ["ellipsis", "name"] } }],
    });
    click(button("Delete elision", form()));
    expect(last(store)).toEqual({ type: "remove", targets: [at("elision_5")] });
    expect(store.journal.length - base).toBe(2);
  });

  it("shows a default elision read-only", () => {
    show(opened(INSIDE), [{ id: "second", part: ["elision"] }]);
    const form = part("elision-form");
    expect(form?.querySelector("h3 .title")?.textContent).toBe('Elision on "Second"');
    expect([input("start", form)?.value, input("end", form)?.value]).toEqual(["1", "31"]);
    expect([input("start", form)?.disabled, input("end", form)?.disabled]).toEqual([true, true]);
    expect(form?.querySelector(".hint")?.textContent).toBe("Choose Custom to edit");
    expect(form?.querySelector(".width")).toBe(null);
    expect(button("Delete elision", form)).toBe(undefined);
  });
});

describe("a shared root drawn once", () => {
  /** The row the fixture is arranged in: `page`, then the groups by their stretches. */
  const ARRANGEMENT = {
    direction: "horizontal",
    order: ["page", "group_3", "group_1", "group_2"],
  } as const;

  /** The block of `store` drawn side by side, as layout draws the placement's arrangement. */
  function sideBySide(store: Store): Drawing {
    const block = blockOf(store);
    return draw(
      block.manifest,
      {
        length: block.length,
        spacing: block.spacing,
        margin: block.margin,
        width: block.width,
        height: block.height,
        places: block.places,
        arrangement: ARRANGEMENT,
      },
      styleLayers(store.view.graphical, block.manifest),
      fontMetrics,
    );
  }

  function arrangedRoot(store: Store, ...elements: ElementAddress[]): RootElisions | null {
    return rootElisionsOf(
      store.view,
      blockOf(store),
      subjectsOf(store, elements),
      sideBySide(store),
    );
  }

  function dispatched(...commands: Command[]): Store {
    const store = opened(ARRANGED);
    for (const command of commands) {
      const error = store.dispatch(command);
      if (error !== null) throw new Error(error.message);
    }
    return store;
  }

  const SESSION_ELISION: Command = {
    type: "add",
    into: at("session"),
    elision: { start: 50.0, end: 80.0 },
    ids: ["session_gap"],
  };

  const arrangedOf = (root: RootElisions | null) =>
    root?.gaps.flatMap((gap) =>
      gap.origin === "cut by the arrangement" ? [[gap.between, gap.stretch]] : [],
    );

  it("records one card per root, under the first group's key, behind every group", () => {
    const cards = sideBySide(opened(ARRANGED)).boxes.flatMap((box) =>
      box.ancestor === undefined ? [] : [[box.key, box.ancestor.groups]],
    );
    expect(cards).toEqual([
      [{ item: "group_1", member: "score" }, ["group_1", "group_2", "group_3"]],
      [{ item: "group_1", member: "session" }, ["group_1", "group_3"]],
    ]);
  });

  it.each<[ElementAddress, string]>([
    [{ id: "exposition" }, "score"],
    [{ id: "development" }, "score"],
    [{ id: "recapitulation" }, "score"],
    [{ id: "take_a" }, "session"],
    [{ id: "take_b" }, "session"],
  ])("reads the once card for %j, drawn once, with no mode", (element, root) => {
    const read = arrangedRoot(opened(ARRANGED), element);
    expect([read?.root, read?.mode, read?.options, read?.proportional]).toEqual([
      root,
      "once",
      [],
      null,
    ]);
  });

  it("lists the arrangement's gap read-only, and no seam", () => {
    const store = opened(ARRANGED);
    expect(arrangedOf(arrangedRoot(store, { id: "development" }))).toEqual([]);
    expect(arrangedOf(arrangedRoot(store, { id: "take_b" }))).toEqual([
      ['between "Exposition" and "Recapitulation"', "33″–44″"],
    ]);
    expect(arrangedOf(rootOf(store, { id: "development" }))).toEqual([]);
  });

  it("names a gap by the anchors its stretch separates, past a seam", () => {
    const store = dispatched({
      type: "set",
      changes: [
        { target: at("score"), values: { length: [56, 1] } },
        { target: at("recapitulation"), values: { offset: [40, 1] } },
      ],
    });
    const drawing = sideBySide(store);
    const exposure = drawing.elisions.find(
      (each) => each.kind === "ancestor_card" && each.key.member === "score",
    );
    const gaps = exposure?.gaps.filter((gap) => gap.origin === "arrangement") ?? [];
    expect(gaps.length).toBe(1);
    const [gap] = gaps;
    if (gap === undefined) throw new Error("no gap");
    const score = blockOf(store).manifest.timelines.find((timeline) => timeline.id === "score");
    if (score === undefined) throw new Error("no score");
    expect(arrangedOf(arrangedRoot(store, { id: "development" }))).toEqual([
      ['between "Development" and "Recapitulation"', stretchText(score, gap.start, gap.end)],
    ]);
  });

  it("offers no form for the address the arrangement's gaps share", () => {
    const store = opened(ARRANGED);
    const subjects = subjectsOf(store, [{ id: "score", part: ["elision"] }]);
    expect(elisionFormOf(blockOf(store), subjects, sideBySide(store))).toBe(null);
  });

  it("lists none of them as a card elision, and offers no mode to store them", () => {
    const root = arrangedRoot(opened(ARRANGED), { id: "development" });
    expect([root?.options, root?.custom?.rows, root?.custom?.removeAll]).toEqual([[], [], null]);
  });

  it("keeps a stored elision between two anchors, listed as not drawn", () => {
    const store = dispatched(SESSION_ELISION);
    const kept = [["—", "Session", "50″–1′20″", "not drawn while groups share it"]];
    const byDefault = rootOf(store, { id: "take_b" });
    expect([
      byDefault?.mode,
      byDefault?.custom?.rows.map((row) => [row.name, row.timeline, row.stretch, row.note]),
    ]).toEqual(["once", kept]);
    const arranged = arrangedRoot(store, { id: "take_b" });
    expect(arranged?.mode).toBe("once");
    expect(
      arranged?.custom?.rows.map((row) => [row.name, row.timeline, row.stretch, row.note]),
    ).toEqual(kept);
    expect(arranged?.custom?.rows[0]?.remove).toEqual({
      type: "remove",
      targets: [at("session_gap")],
    });
    expect(arranged?.custom?.removeAll).toEqual({ type: "remove", targets: [at("session_gap")] });
    expect(arranged?.custom?.add).toEqual({
      type: "add",
      into: at("session"),
      elision: { start: 63.333333333333336, end: 96.66666666666667 },
    });
  });

  it("shows the gap and the undrawn elision in the tab", () => {
    const store = dispatched(SESSION_ELISION, {
      type: "set",
      changes: [{ target: { block: B }, values: { arrangement: ARRANGEMENT } }],
    });
    const app = mount(ElisionsPanel, {
      target: document.body,
      props: {
        view: store.view,
        store,
        block: blockOf(store),
        subjects: subjectsOf(store, [{ id: "take_b" }]),
        editing: null,
        placement: null,
        drafts: new PropertyDrafts(),
        onselect: () => {},
      },
    });
    flushSync();
    try {
      const section = document.querySelector('[data-testid="elisions"]');
      const heading = section?.querySelector('[data-testid="elisions-expand"]')?.textContent;
      expect(heading?.replace(/\s+/g, " ").trim()).toBe(
        'Timeline Parent timeline "Session" Drawn once, 1 elision, 1 gap drawn',
      );
      expect(section?.querySelectorAll('input[type="radio"]').length).toBe(0);
      expect(section?.querySelector(".once")?.textContent).toBe(
        "Drawn once behind the groups that share it: the arrangement cuts its line between them, and its stored elisions are not drawn while two or more groups share it.",
      );
      expect(section?.querySelector('input[name="elision-automatic"]')).toBe(null);
      const gaps = [...(section?.querySelectorAll('[data-testid="drawn-gaps"] li') ?? [])];
      expect(gaps.map((gap) => gap.textContent?.replace(/\s+/g, " ").trim())).toEqual([
        'cut by the arrangement Session 33″–44″ between "Exposition" and "Recapitulation"',
      ]);
      expect(section?.querySelector(".count")?.textContent).toBe("1 elision");
      expect(section?.querySelector(".rows .note")?.textContent).toBe(
        "not drawn while groups share it",
      );
    } finally {
      unmount(app);
      document.body.innerHTML = "";
    }
  });

  it("shows no proportion, by default as arranged, the once card deriving none", () => {
    const store = dispatched({
      type: "add",
      into: at("development"),
      elision: { start: [4, 1], end: [12, 1] },
    });
    const byDefault = drawn(store).elisions.flatMap((exposure) =>
      exposure.kind === "ancestor_card" && exposure.key.member === "score"
        ? [[exposure.key.item, exposure.drawn, exposure.proportion]]
        : [],
    );
    expect(byDefault).toEqual([["group_1", "once", 1]]);
    for (const root of [
      rootOf(store, { id: "recapitulation" }),
      arrangedRoot(store, { id: "recapitulation" }),
    ]) {
      expect([root?.mode, root?.proportional]).toEqual(["once", null]);
    }
  });
});

describe("elisions on a virtual timeline", () => {
  const VIRTUAL = "allegro_default";
  const card = (id: string): ElementAddress => ({ id, part: ["card"] });
  /** `flow/virtual_cards` with the card of `allegro_default` placed. */
  function placed(): Store {
    const store = storeOf("flow/virtual_cards");
    const error = store.dispatch({
      type: "set",
      changes: [{ target: at(VIRTUAL), values: { place: { scale: 1 } } }],
    });
    if (error !== null) throw new Error(error.message);
    return store;
  }
  /** The virtual timeline `id` of the store's block, read as the timeline its axis is. */
  const axisOf = (store: Store, id: string): TimelineManifest => {
    const found = virtualDrawing(blockOf(store).manifest, id)?.timeline;
    if (found === undefined) throw new Error(`${id} is no virtual timeline`);
    return found;
  };
  const MIDDLE_THIRD = { start: [4241, 6], end: [4241, 3] };

  it.each<[ElementAddress]>([
    [card(VIRTUAL)],
    [{ id: VIRTUAL }],
    [{ id: VIRTUAL, facet: "regions" }],
  ])("offers a placed virtual card's block for %j", (element) => {
    const root = rootOf(placed(), element);
    expect(root?.title).toBe('Elisions of "Allegro, default"');
    expect(root?.options.map((option) => option.mode)).toEqual(["full", "custom"]);
    expect(root?.mode).toBe("custom");
    expect(root?.custom).toEqual({
      rows: [],
      add: { type: "add", into: at(VIRTUAL), elision: MIDDLE_THIRD },
      removeAll: null,
    });
    expect(root?.shown).toBe(null);
    expect(root?.options.find((option) => option.mode === "full")?.commands).toEqual([
      rootStyle(VIRTUAL, { "elision-mode": "full" }),
    ]);
  });

  it("gives Custom back by removing its own Full", () => {
    const store = placed();
    expect(store.dispatch(modeRule(VIRTUAL, "full"))).toBeNull();
    const root = rootOf(store, card(VIRTUAL));
    expect(root?.mode).toBe("full");
    expect(root?.options.find((option) => option.mode === "custom")?.commands).toEqual([
      rootStyle(VIRTUAL, { "elision-mode": null }),
    ]);
  });

  it("adds outside the run gap of the practice card, where the card draws", () => {
    const store = storeOf("flow/virtual_cards");
    const error = store.dispatch({
      type: "set",
      changes: [{ target: at("allegro_by_hand"), values: { place: { scale: 1 } } }],
    });
    if (error !== null) throw new Error(error.message);
    expect(rootOf(store, card("allegro_by_hand"))?.custom?.add).toEqual({
      type: "add",
      into: at("allegro_by_hand"),
      elision: { start: [6866, 3], end: [8014, 3] },
    });
  });

  it("offers no block for a virtual card that is not placed", () => {
    expect(rootOf(placed(), card("allegro_single"))).toBe(null);
  });

  it("adds, lists, removes and forms its elisions on its played axis", () => {
    const store = placed();
    const add = rootOf(store, card(VIRTUAL))?.custom?.add;
    if (add == null) throw new Error("no Add");
    const before = store.journal.length;
    expect(store.dispatch(add)).toBeNull();
    expect(store.journal.length).toBe(before + 1);
    const [stored, ...others] = blockOf(store).manifest.graphical?.elisions ?? [];
    if (stored === undefined) throw new Error("no elision stored");
    expect(others).toEqual([]);
    const root = rootOf(store, card(VIRTUAL));
    const third = (d: bigint) => Rational.fromParts(4241n, d);
    expect(rowsOf(root?.custom?.rows ?? [])).toEqual([
      ["—", "Allegro, default", stretchText(axisOf(store, VIRTUAL), third(6n), third(3n))],
    ]);
    expect(root?.custom?.removeAll).toEqual({ type: "remove", targets: [at(stored.id)] });
    const form = formOf(store, { id: stored.id });
    expect([form?.title, form?.unit, form?.start, form?.end]).toEqual([
      'Elision on "Allegro, default"',
      "♩",
      "4241/6",
      "4241/3",
    ]);
    const blocks = blocksOf(root, groupOf(store, null, { id: stored.id }), form);
    expect([blocks.root?.opened, blocks.group]).toEqual([true, null]);
  });

  it("makes one on a virtual member a group elision of its frame", () => {
    const store = storeOf("groups/virtual_member");
    const error = store.dispatch({
      type: "add",
      into: at(VIRTUAL),
      elision: { start: [500, 1], end: [1000, 1] },
      ids: ["gap"],
    });
    if (error !== null) throw new Error(error.message);
    const stretch = stretchText(
      axisOf(store, VIRTUAL),
      Rational.fromParts(500n, 1n),
      Rational.fromParts(1000n, 1n),
    );
    for (const element of [card(VIRTUAL), { id: "gap" }]) {
      const group = groupOf(store, null, element);
      expect([group?.title, group?.count]).toEqual([
        'Elisions in group "Performance"',
        "1 elision",
      ]);
      expect(rowsOf(group?.rows ?? [])).toEqual([["—", "Allegro, default", stretch]]);
      expect(group?.rows.map((row) => row.note)).toEqual([null]);
      expect(group?.removeAll).toEqual({ type: "remove", targets: [at("gap")] });
      expect(rootOf(store, element)).toBe(null);
    }
    expect(groupOf(store, null, card(VIRTUAL))?.add).toEqual({
      type: "add",
      into: at(VIRTUAL),
      elision: MIDDLE_THIRD,
    });
    const recording = findTimeline(blockOf(store).manifest, "recording");
    if (recording === undefined) throw new Error("no recording");
    const form = formOf(store, { id: "gap" });
    expect([form?.start, form?.end, form?.also]).toEqual([
      "500",
      "1000",
      [{ timeline: "Recording", stretch: stretchText(recording, 702500 / 4241, 1405000 / 4241) }],
    ]);
  });

  it("notes a group elision a switched frame does not draw", () => {
    const store = storeOf("groups/switched_frame");
    const add = groupOf(store, null, card("allegro"))?.add;
    if (add == null) throw new Error("no Add");
    expect(store.dispatch(add)).toBeNull();
    const group = groupOf(store, null, card("allegro"));
    expect([group?.drawn.checked, group?.rows.map((row) => row.note)]).toEqual([
      true,
      [NOT_DRAWN_FRAME],
    ]);
  });
});
