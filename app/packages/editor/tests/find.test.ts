import { readFileSync } from "node:fs";
import path from "node:path";
import type { Viewport } from "@timetoalign/tilie-arranger";
import type { Address, Store } from "@timetoalign/tilie-core";
import { createStore, isLoadError, readWorkspace } from "@timetoalign/tilie-core";
import { editorOf } from "@timetoalign/tilie-layout";
import { describe, expect, it } from "vitest";
import type { Opener } from "../src/find.ts";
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

/**
 * The canvas's opening (its `openEditor`) as these openings use it: the
 * editor `editorOf` names opened in `store`, its refusal posted to `posted`;
 * none of them opens a window's or a chunk's editor, whose chosen focus the
 * canvas adds.
 */
function openerOf(store: Store, posted: string[]): Opener {
  return {
    open: ({ target }) => {
      const opened = editorOf(target);
      const error = store.open(opened.target, opened.kind);
      if (error !== null) posted.push(error.message);
      return error === null;
    },
    inform: (text) => posted.push(text),
  };
}

/** The open editors, outermost first, as target and kind. */
function editors(store: Store) {
  return store.editing.map(({ target, kind }) => ({ target, kind }));
}

describe("openDownTo", () => {
  it("closes the open editors as Done and opens a group's bundle editor", () => {
    const store = storeOf();
    const posted: string[] = [];
    const journal = store.journal.length;
    expect(openDownTo(store, { block: MIXED, id: "group_1" }, openerOf(store, posted))).toBe(true);
    expect(editors(store)).toEqual([{ target: { block: MIXED }, kind: "bundle" }]);
    expect(store.journal.length).toBe(journal);
    expect(posted).toEqual([]);
  });

  it("opens a member's group editor inside the bundle editor", () => {
    const store = storeOf();
    const posted: string[] = [];
    expect(openDownTo(store, { block: MIXED, id: "score" }, openerOf(store, posted))).toBe(true);
    expect(editors(store)).toEqual([
      { target: { block: MIXED }, kind: "bundle" },
      { target: { block: MIXED, id: "group_1" }, kind: "group" },
    ]);
    expect(posted).toEqual([]);
  });

  it("opens an ungrouped root's bundle editor", () => {
    const store = storeOf();
    const posted: string[] = [];
    expect(openDownTo(store, { block: SKETCHES, id: "pages" }, openerOf(store, posted))).toBe(true);
    expect(editors(store)).toEqual([{ target: { block: SKETCHES }, kind: "bundle" }]);
    expect(posted).toEqual([]);
  });

  it("opens a child's parent's timeline editor and its children editor", () => {
    const store = storeOf();
    const posted: string[] = [];
    expect(openDownTo(store, { block: SKETCHES, id: "page_1" }, openerOf(store, posted))).toBe(
      true,
    );
    expect(editors(store)).toEqual([
      { target: { block: SKETCHES }, kind: "bundle" },
      { target: { block: SKETCHES, id: "pages" }, kind: "timeline" },
      { target: { block: SKETCHES, id: "pages" }, kind: "children" },
    ]);
    expect(posted).toEqual([]);
  });
});

describe("chooseFound", () => {
  it("reports an element the view cannot be centred on and leaves the view", async () => {
    const store = plainStore();
    const posted: string[] = [];
    const calls: string[] = [];
    const selected: Address[] = [];
    const viewports: Viewport[] = [];
    await chooseFound(
      {
        ...openerOf(store, posted),
        store: () => store,
        select: (address) => selected.push(address),
        pane: () => ({ view: undefined }),
        size: () => ({ width: 800, height: 600 }),
        setViewport: (next) => viewports.push(next),
        focusCanvas: () => {
          calls.push("focus");
          // The block hidden once its editors are open: the view has nothing to centre on.
          const error = store.dispatch({
            type: "set",
            changes: [{ target: { block: SKETCHES }, values: { hidden: true } }],
          });
          if (error !== null) calls.push(error.message);
        },
      },
      { block: SKETCHES, id: "pages" },
    );
    expect(editors(store)).toEqual([{ target: { block: SKETCHES }, kind: "bundle" }]);
    expect(selected).toEqual([{ block: SKETCHES, id: "pages", part: ["card"] }]);
    expect(calls).toEqual(["focus"]);
    expect(viewports).toEqual([]);
    expect(posted).toEqual([
      "The view could not be centred on timeline 'Pages' in bundle 'Sketches'.",
    ]);
  });
});
