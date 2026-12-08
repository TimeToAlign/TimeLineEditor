import { describe, expect, it } from "vitest";
import { isLoadError } from "../src/errors.ts";
import { readWorkspace, writeWorkspace } from "../src/workspace/file.ts";
import type { Store } from "../src/workspace/store.ts";
import { createStore } from "../src/workspace/store.ts";
import { createView } from "../src/workspace/view.ts";
import { A, addBlock, block, key, load, testClock } from "./support.ts";

const hide = (hidden: unknown): unknown => ({
  type: "set",
  changes: [{ target: { block: A }, values: { hidden } }],
});

/** A store holding block `A` (the fixture `bare`), added in one entry. */
function bareStore(): Store {
  const store = createStore(
    { view: createView(), journal: [], sessions: {} },
    { clock: testClock() },
  );
  expect(store.dispatchUnknown(addBlock(A, "bare.yaml"))).toBeNull();
  return store;
}

/** The text of a workspace file with `edit` applied to block `A`'s value. */
function editedBlock(text: string, edit: (value: Record<string, unknown>) => void): string {
  const value = JSON.parse(text) as { blocks: { [id: string]: Record<string, unknown> } };
  const found = value.blocks[A];
  if (found === undefined) throw new Error("block A is missing");
  edit(found);
  return JSON.stringify(value, null, 2);
}

describe("a hidden block", () => {
  it("is set and cleared by `set`, one entry each", () => {
    const store = bareStore();
    const shown = block(store.view);
    expect(Object.hasOwn(shown, "hidden")).toBe(false);
    expect(store.dispatchUnknown(hide(true))).toBeNull();
    expect(block(store.view)).toEqual({ ...shown, hidden: true });
    expect(store.journal).toHaveLength(2);
    expect(store.dispatchUnknown(hide(false))).toBeNull();
    expect(block(store.view)).toEqual(shown);
    expect(Object.hasOwn(block(store.view), "hidden")).toBe(false);
    expect(store.journal).toHaveLength(3);
  });

  it("refuses a `set` to what it holds, changing nothing", () => {
    const store = bareStore();
    const nothing = (value: boolean) => {
      const before = store.view;
      const entries = store.journal.length;
      const refused = store.dispatchUnknown(hide(value));
      expect(
        refused && { code: refused.code, path: refused.path, message: refused.message },
      ).toEqual({
        code: "invalid_value",
        path: [key({ block: A }), "hidden"],
        message: "the command changes nothing",
      });
      expect(store.view).toBe(before);
      expect(store.journal).toHaveLength(entries);
    };
    nothing(false);
    expect(store.dispatchUnknown(hide(true))).toBeNull();
    nothing(true);
  });

  it("is undone and redone", () => {
    const store = bareStore();
    const shown = block(store.view);
    store.dispatchUnknown(hide(true));
    store.dispatchUnknown(hide(false));
    store.undo();
    expect(block(store.view)).toEqual({ ...shown, hidden: true });
    store.undo();
    expect(block(store.view)).toEqual(shown);
    expect(Object.hasOwn(block(store.view), "hidden")).toBe(false);
    store.redo();
    expect(block(store.view)).toEqual({ ...shown, hidden: true });
  });

  it("may be stated by the `add` of a block", () => {
    const added = (hidden: boolean) => {
      const store = createStore(
        { view: createView(), journal: [], sessions: {} },
        { clock: testClock() },
      );
      const refused = store.dispatchUnknown({
        type: "add",
        into: {},
        block: { id: A, manifest: load("bare.yaml"), x: 0, y: 0, hidden },
      });
      expect(refused).toBeNull();
      expect(store.journal).toHaveLength(1);
      return block(store.view);
    };
    expect(added(true).hidden).toBe(true);
    expect(Object.hasOwn(added(false), "hidden")).toBe(false);
  });

  it.each<[string, unknown]>([
    ["a string", "yes"],
    ["null", null],
  ])("refuses %s", (_, value) => {
    const store = bareStore();
    const refused = store.dispatchUnknown(hide(value));
    expect(refused && { code: refused.code, path: refused.path, message: refused.message }).toEqual(
      {
        code: "invalid_value",
        path: [key({ block: A }), "hidden"],
        message: "expected a boolean",
      },
    );
  });

  it("is never set by an element's editor, and is by the bundle's", () => {
    const store = bareStore();
    expect(store.open({ block: A, id: "bare" })).toBeNull();
    const refused = store.dispatchUnknown(hide(true));
    expect(refused && { code: refused.code, path: refused.path, message: refused.message }).toEqual(
      {
        code: "side_effect",
        path: [key({ block: A }), "hidden"],
        message:
          "the hidden of the anonymous bundle lies outside timeline 'Bare': an editor changes only what it edits",
      },
    );
    store.cancel();
    expect(store.open({ block: A })).toBeNull();
    expect(store.dispatchUnknown(hide(true))).toBeNull();
    expect(block(store.view).hidden).toBe(true);
  });
});

describe("hidden blocks in the workspace file", () => {
  it("round-trips a hidden block byte for byte", () => {
    const store = bareStore();
    store.dispatchUnknown(hide(true));
    const workspace = store.snapshot();
    const text = writeWorkspace(workspace);
    const read = readWorkspace(text);
    if (isLoadError(read)) throw new Error(JSON.stringify(read.problems));
    expect(read).toEqual(workspace);
    expect(writeWorkspace(read)).toBe(text);
    expect(
      (JSON.parse(text) as { blocks: { [id: string]: { hidden?: unknown } } }).blocks[A]?.hidden,
    ).toBe(true);
  });

  it("writes nothing for a shown block and reads `false` as shown", () => {
    const text = writeWorkspace(bareStore().snapshot());
    expect(text.includes('"hidden"')).toBe(false);
    const read = readWorkspace(
      editedBlock(text, (value) => {
        value.hidden = false;
      }),
    );
    if (isLoadError(read)) throw new Error(JSON.stringify(read.problems));
    expect(Object.hasOwn(block(read.view), "hidden")).toBe(false);
  });

  it("refuses a `hidden` that is no boolean", () => {
    const text = editedBlock(writeWorkspace(bareStore().snapshot()), (value) => {
      value.hidden = 1;
    });
    const read = readWorkspace(text);
    expect(isLoadError(read) ? read.problems : []).toEqual([
      { code: "invalid_value", message: "expected a boolean", path: ["blocks", A, "hidden"] },
    ]);
  });
});
