import { readFileSync } from "node:fs";
import path from "node:path";
import type { Viewport } from "@timetoalign/tilie-arranger";
import { centringViewport } from "@timetoalign/tilie-arranger";
import type { Address, Store } from "@timetoalign/tilie-core";
import { createStore, isLoadError, readWorkspace } from "@timetoalign/tilie-core";
import { fontMetrics } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import { chooseFound, openDownTo } from "../src/find.ts";

const MIXED = "bmixed0000";
const SONATA = "bshared000";
const SKETCHES = "bungroup00";

/** A store over the end-to-end `bundles` workspace, nothing open. */
function plainStore(): Store {
  const text = readFileSync(
    path.join(import.meta.dirname, "..", "..", "..", "e2e", "fixtures", "bundles.tle.json"),
    "utf8",
  );
  const read = readWorkspace(text);
  if (isLoadError(read)) throw new Error("bundles.tle.json is refused");
  return createStore(read);
}

/** A store over the end-to-end `bundles` workspace, with Sonata's bundle editor and its `take_2` timeline editor open. */
function storeOf(): Store {
  const store = plainStore();
  expect(store.open({ block: SONATA })).toBeNull();
  expect(store.open({ block: SONATA, id: "take_2" })).toBeNull();
  return store;
}

/** The open editors, outermost first, as target and kind. */
function editors(store: Store) {
  return store.editing.map(({ target, kind }) => ({ target, kind }));
}

describe("openDownTo", () => {
  it("closes the open editors as Done and opens a group's bundle editor", () => {
    const store = storeOf();
    const journal = store.journal.length;
    expect(openDownTo(store, { block: MIXED, id: "group_1" })).toBeNull();
    expect(editors(store)).toEqual([{ target: { block: MIXED }, kind: "bundle" }]);
    expect(store.journal.length).toBe(journal);
  });

  it("opens a member's group editor inside the bundle editor", () => {
    const store = storeOf();
    expect(openDownTo(store, { block: MIXED, id: "score" })).toBeNull();
    expect(editors(store)).toEqual([
      { target: { block: MIXED }, kind: "bundle" },
      { target: { block: MIXED, id: "group_1" }, kind: "group" },
    ]);
  });

  it("opens an ungrouped root's bundle editor", () => {
    const store = storeOf();
    expect(openDownTo(store, { block: SKETCHES, id: "pages" })).toBeNull();
    expect(editors(store)).toEqual([{ target: { block: SKETCHES }, kind: "bundle" }]);
  });
});

describe("chooseFound", () => {
  it("on a read-only canvas selects on the arranger and centres the view, opening no editor", async () => {
    const store = plainStore();
    const size = { width: 800, height: 600 };
    const calls: string[] = [];
    const selected: Address[] = [];
    const viewports: Viewport[] = [];
    const score = { block: MIXED, id: "score" };
    await chooseFound(
      {
        store: () => store,
        readonly: () => true,
        select: (address) => selected.push(address),
        pane: () => ({ view: undefined }),
        size: () => size,
        setViewport: (next) => viewports.push(next),
        focusCanvas: () => calls.push("focus"),
        refuse: (text) => calls.push(text),
      },
      score,
    );
    expect(editors(store)).toEqual([]);
    expect(selected).toEqual([{ block: MIXED, id: "score", part: ["card"] }]);
    const centred = centringViewport(store.view, score, null, fontMetrics, size, {
      view: undefined,
    });
    expect(centred).not.toBeNull();
    expect(viewports).toEqual([centred]);
    expect(calls).toEqual([]);
  });
});
