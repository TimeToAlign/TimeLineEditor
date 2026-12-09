import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isLoadError } from "../src/errors.ts";
import { compareByLabel } from "../src/manifest/files.ts";
import { readWorkspace } from "../src/workspace/file.ts";
import { editorsDownTo, findEntries, foundSelection } from "../src/workspace/find.ts";
import type { Store } from "../src/workspace/store.ts";
import { createStore } from "../src/workspace/store.ts";
import type { View } from "../src/workspace/view.ts";

const MIXED = "bmixed0000";
const SONATA = "bshared000";
const SKETCHES = "bungroup00";
const SHARED = "btwogroups";

/** A store over the end-to-end `bundles` workspace, the generator's output. */
function bundlesStore(): Store {
  const text = readFileSync(
    path.join(import.meta.dirname, "..", "..", "..", "e2e", "fixtures", "bundles.tle.json"),
    "utf8",
  );
  const read = readWorkspace(text);
  if (isLoadError(read)) throw new Error("bundles.tle.json is refused");
  return createStore(read);
}

/** The view of the end-to-end `bundles` workspace. */
function bundles(): View {
  return bundlesStore().view;
}

/** What Find lists for `text`, reduced to block, hidden flag and each entry's kind, ID, label and parent. */
function listed(view: View, text: string) {
  return findEntries(view, text).map(({ block, hidden, entries }) => ({
    block,
    hidden,
    entries: entries.map(({ kind, id, label, parent }) => ({ kind, id, label, parent })),
  }));
}

describe("compareByLabel", () => {
  it("orders by code points, then by ID", () => {
    const items = [
      { label: "Take 2", id: "a" },
      { label: "𝒜", id: "b" },
      { label: "ｚ", id: "c" },
      { label: "Take 10", id: "d" },
      { label: "Take 2", id: "0" },
    ];
    expect([...items].sort(compareByLabel).map(({ id }) => id)).toEqual(["d", "0", "a", "c", "b"]);
  });
});

describe("findEntries", () => {
  const view = bundles();

  it("lists the matching groups and timelines by block, ignoring case", () => {
    const perf = [
      {
        block: MIXED,
        hidden: false,
        entries: [
          { kind: "group", id: "group_1", label: "Performance", parent: null },
          { kind: "root", id: "performance", label: "Performance", parent: null },
        ],
      },
      {
        block: SHARED,
        hidden: false,
        entries: [
          { kind: "group", id: "g1", label: "Performance", parent: null },
          { kind: "root", id: "u", label: "Performance", parent: null },
        ],
      },
    ];
    expect(listed(view, "perf")).toEqual(perf);
    expect(listed(view, "PERF")).toEqual(perf);
  });

  it("names a child's parent", () => {
    expect(listed(view, "first theme")).toEqual([
      {
        block: SONATA,
        hidden: false,
        entries: [
          { kind: "child", id: "exposition_first", label: "First theme", parent: "Exposition" },
          {
            kind: "child",
            id: "recapitulation_first",
            label: "First theme",
            parent: "Recapitulation",
          },
          { kind: "child", id: "take_1_first", label: "First theme", parent: "Take 1" },
        ],
      },
    ]);
  });

  it("finds nothing for a text no name holds, or no text", () => {
    expect(findEntries(view, "xyz")).toEqual([]);
    expect(findEntries(view, "")).toEqual([]);
  });

  it("lists a hidden block's entries, marked hidden", () => {
    const store = bundlesStore();
    const error = store.dispatch({
      type: "set",
      changes: [{ target: { block: SKETCHES }, values: { hidden: true } }],
    });
    expect(error).toBeNull();
    expect(listed(store.view, "pages")).toEqual([
      {
        block: SKETCHES,
        hidden: true,
        entries: [{ kind: "root", id: "pages", label: "Pages", parent: null }],
      },
    ]);
  });
});

describe("editorsDownTo and foundSelection", () => {
  const view = bundles();

  it("shows a group in its block's bundle editor, selecting its frame", () => {
    const group = { block: MIXED, id: "group_1" };
    expect(editorsDownTo(view, group)).toEqual([
      { pressed: { block: MIXED }, target: { block: MIXED }, kind: "bundle" },
    ]);
    expect(foundSelection(view, group)).toEqual(group);
  });

  it("shows a member in the group editor of its first group, selecting its card", () => {
    const score = { block: MIXED, id: "score" };
    expect(editorsDownTo(view, score)).toEqual([
      { pressed: { block: MIXED }, target: { block: MIXED }, kind: "bundle" },
      {
        pressed: { block: MIXED, id: "group_1" },
        target: { block: MIXED, id: "group_1" },
        kind: "group",
      },
    ]);
    expect(foundSelection(view, score)).toEqual({ block: MIXED, id: "score", part: ["card"] });
    expect(editorsDownTo(view, { block: SHARED, id: "t" })?.at(-1)).toEqual({
      pressed: { block: SHARED, id: "g1" },
      target: { block: SHARED, id: "g1" },
      kind: "group",
    });
  });

  it("shows an ungrouped root in the bundle editor, selecting its card", () => {
    const pages = { block: SKETCHES, id: "pages" };
    expect(editorsDownTo(view, pages)).toEqual([
      { pressed: { block: SKETCHES }, target: { block: SKETCHES }, kind: "bundle" },
    ]);
    expect(foundSelection(view, pages)).toEqual({ block: SKETCHES, id: "pages", part: ["card"] });
  });

  it("selects the ancestor card of a root drawn only as ancestor cards, as a press does", () => {
    const recording = { block: MIXED, id: "recording" };
    expect(editorsDownTo(view, recording)).toEqual([
      { pressed: { block: MIXED }, target: { block: MIXED }, kind: "bundle" },
    ]);
    expect(foundSelection(view, recording)).toEqual({
      block: MIXED,
      id: "recording",
      part: ["card"],
    });
  });

  it("shows an ungrouped child in its parent's children editor", () => {
    const page = { block: SKETCHES, id: "page_1" };
    const pages = { block: SKETCHES, id: "pages" };
    expect(editorsDownTo(view, page)).toEqual([
      { pressed: { block: SKETCHES }, target: { block: SKETCHES }, kind: "bundle" },
      { pressed: pages, target: pages, kind: "timeline" },
      { pressed: { ...pages, facet: "children" }, target: pages, kind: "children" },
    ]);
    expect(foundSelection(view, page)).toEqual(page);
    const exposition = { block: SONATA, id: "exposition" };
    expect(editorsDownTo(view, { block: SONATA, id: "exposition_first" })).toEqual([
      { pressed: { block: SONATA }, target: { block: SONATA }, kind: "bundle" },
      {
        pressed: { block: SONATA, id: "group_1" },
        target: { block: SONATA, id: "group_1" },
        kind: "group",
      },
      { pressed: exposition, target: exposition, kind: "timeline" },
      { pressed: { ...exposition, facet: "children" }, target: exposition, kind: "children" },
    ]);
  });

  it("names no level for an ID no block holds", () => {
    expect(editorsDownTo(view, { block: MIXED, id: "nowhere" })).toBeNull();
  });
});
