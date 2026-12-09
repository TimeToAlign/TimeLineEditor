import { readFileSync } from "node:fs";
import path from "node:path";
import type { Store } from "@timetoalign/tilie-core";
import { createStore, isLoadError, readWorkspace } from "@timetoalign/tilie-core";
import { editorOf } from "@timetoalign/tilie-layout";
import { describe, expect, it } from "vitest";
import type { Opener } from "../src/find.ts";
import { openDownTo } from "../src/find.ts";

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
});
