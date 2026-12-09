/**
 * The workspace's name and the names of a manifest's elements; the cases
 * are derived in `README.md` ("Names").
 */

import { parseJson } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import { apply } from "../src/commands/apply.ts";
import { isLoadError, JournalMismatchError } from "../src/errors.ts";
import { addressKey } from "../src/manifest/address.ts";
import { compareByLabel, compareByName } from "../src/manifest/files.ts";
import type { Address } from "../src/workspace/address.ts";
import { readWorkspace, writeWorkspace } from "../src/workspace/file.ts";
import { createStore } from "../src/workspace/store.ts";
import type { View } from "../src/workspace/view.ts";
import { createView } from "../src/workspace/view.ts";
import {
  A,
  block,
  changed,
  deepFreeze,
  load,
  refusal,
  storeOf,
  testClock,
  viewOf,
} from "./support.ts";

const at = (id: string): Address => ({ block: A, id });
const BLOCK: Address = { block: A };
const set = (target: Address, values: object) => ({ type: "set", changes: [{ target, values }] });
const rename = (name: unknown) => set({}, { name });
const nothing = (target: Address, property: string) => ({
  code: "invalid_value",
  message: "the command changes nothing",
  path: [addressKey(target), property],
});

function rejected(view: View, command: object) {
  return refusal(apply(deepFreeze(view), command));
}

function refusedWith(view: View, command: object) {
  const result = apply(deepFreeze(view), command);
  if (!("code" in result)) throw new Error("expected a refusal");
  const { code, message, path } = result;
  return { code, message, path };
}

/** A store holding `bare.yaml` in block `A`, then renamed. */
function renamed() {
  const store = storeOf(viewOf([A, "bare.yaml"]), { clock: testClock() });
  expect(store.dispatchUnknown(rename("Eroica sketches"))).toBe(null);
  return store;
}

describe("the workspace's name", () => {
  it("is untitled in a new view", () => {
    expect(createView().name).toBe("untitled");
  });

  it("is written between meta and sessions and read back", () => {
    const store = renamed();
    const text = writeWorkspace(store.snapshot());
    expect(Object.keys(parseJson(text) as object)).toEqual([
      "blocks",
      "graphical",
      "journal",
      "meta",
      "name",
      "sessions",
      "settings",
    ]);
    expect(text).toContain('\n  "name": "Eroica sketches",\n');
    const read = readWorkspace(text);
    if (isLoadError(read)) throw new Error("refused");
    expect(read.view.name).toBe("Eroica sketches");
    expect(writeWorkspace(read)).toBe(text);
  });

  it("is untitled for a file stating none, verified by its journal and written once it is read", () => {
    const text = writeWorkspace(storeOf(viewOf([A, "bare.yaml"])).snapshot());
    const without = text.replace('  "name": "untitled",\n', "");
    expect(without).not.toBe(text);
    const read = readWorkspace(without);
    if (isLoadError(read)) throw new Error("refused");
    expect(read.view.name).toBe("untitled");
    expect(createStore(read).view.name).toBe("untitled");
    expect(writeWorkspace(read)).toBe(text);
  });

  it("is reproduced after a rename, saved and reopened, and undone to untitled", () => {
    const again = readWorkspace(writeWorkspace(renamed().snapshot()));
    if (isLoadError(again)) throw new Error("refused");
    const reopened = createStore(again);
    expect(reopened.view.name).toBe("Eroica sketches");
    reopened.undo();
    expect(reopened.view.name).toBe("untitled");
  });

  it("is reproduced after a rename back to untitled, saved and reopened", () => {
    const store = renamed();
    expect(store.dispatchUnknown(rename("untitled"))).toBe(null);
    const text = writeWorkspace(store.snapshot());
    expect(text).toContain('\n  "name": "untitled",\n');
    const again = readWorkspace(text);
    if (isLoadError(again)) throw new Error("refused");
    const reopened = createStore(again);
    expect(reopened.view.name).toBe("untitled");
    reopened.undo();
    expect(reopened.view.name).toBe("Eroica sketches");
  });

  it("is untitled where the journal starts, so a name no command gave is refused", () => {
    const text = writeWorkspace(storeOf(viewOf([A, "bare.yaml"])).snapshot());
    const read = readWorkspace(text.replace('"name": "untitled"', '"name": "sketches"'));
    if (isLoadError(read)) throw new Error("refused");
    expect(() => createStore(read)).toThrow(JournalMismatchError);
    try {
      createStore(read);
    } catch (error) {
      expect(error instanceof JournalMismatchError ? [error.entry, error.path] : null).toEqual([
        1,
        ["name"],
      ]);
    }
  });

  it.each([[""], [3]])("refuses a file naming it %j", (name) => {
    const text = writeWorkspace(storeOf(viewOf([A, "bare.yaml"])).snapshot());
    const value = parseJson(text) as { [key: string]: unknown };
    const read = readWorkspace(JSON.stringify({ ...value, name }));
    expect(
      isLoadError(read) ? read.problems.map(({ code, path }) => ({ code, path })) : [],
    ).toEqual([{ code: "invalid_value", path: ["name"] }]);
  });

  it("is set by a command that changes nothing else", () => {
    const view = viewOf([A, "bare.yaml"]);
    const next = changed(deepFreeze(view), rename("Eroica sketches"));
    expect(next.name).toBe("Eroica sketches");
    expect(next.settings).toBe(view.settings);
    expect(next.blocks).toBe(view.blocks);
  });

  it.each([[""], [null], [3]])("refuses the name %j", (name) => {
    expect(rejected(viewOf([A, "bare.yaml"]), rename(name))).toEqual({
      code: "invalid_value",
      path: ["{}", "name"],
    });
  });

  it("refuses the name it has as changing nothing", () => {
    expect(refusedWith(createView(), rename("untitled"))).toEqual(nothing({}, "name"));
  });

  it("is reproduced by the journal", () => {
    const store = renamed();
    const workspace = { view: store.view, journal: store.journal, sessions: store.sessions };
    expect(createStore(workspace).view.name).toBe("Eroica sketches");
    const other = { ...workspace, view: { ...store.view, name: "other" } };
    expect(() => createStore(other)).toThrow(JournalMismatchError);
    try {
      createStore(other);
    } catch (error) {
      expect(error instanceof JournalMismatchError ? error.path : null).toEqual(["name"]);
    }
  });

  it("is not changed by an editor", () => {
    const store = storeOf(viewOf([A, "bare.yaml"]));
    expect(store.open(BLOCK)).toBe(null);
    const refused = store.dispatchUnknown(rename("Eroica sketches"));
    expect(refused === null ? null : { ...refused }).toEqual({
      code: "side_effect",
      message:
        "the workspace name lies outside the anonymous bundle: an editor changes only what it edits",
      path: ["{}", "name"],
    });
    expect(store.view.name).toBe("untitled");
  });
});

describe("names in a manifest", () => {
  const mixed = () => viewOf([A, "bundles/bundle_mixed.yaml"]);

  it("sets the manifest's own name on its block", () => {
    const view = mixed();
    const before = block(view).manifest;
    expect(before.name).toBe("Mixed");
    const named = block(changed(view, set(BLOCK, { name: "Op. 35" }))).manifest;
    expect(named).toEqual({ ...before, name: "Op. 35" });
    expect(block(changed(view, set(BLOCK, { name: null }))).manifest).toEqual({
      ...before,
      name: null,
    });
    expect(refusedWith(view, set(BLOCK, { name: "Mixed" }))).toEqual(nothing(BLOCK, "name"));
  });

  it("sets a group's name", () => {
    const view = mixed();
    const before = block(view).manifest;
    const [first, second] = before.groups;
    if (first === undefined || second === undefined) throw new Error("two groups");
    const named = block(changed(view, set(at("group_1"), { name: "Duo" }))).manifest;
    expect(named).toEqual({ ...before, groups: [{ ...first, name: "Duo" }, second] });
    const unnamed = block(changed(view, set(at("group_1"), { name: null }))).manifest;
    expect(unnamed).toEqual({ ...before, groups: [{ ...first, name: null }, second] });
    expect(rejected(view, set(at("group_1"), { name: 3 }))).toEqual({
      code: "invalid_value",
      path: [addressKey(at("group_1")), "name"],
    });
    expect(refusedWith(view, set(at("group_1"), { name: "Performance" }))).toEqual(
      nothing(at("group_1"), "name"),
    );
  });

  it("sets a conversion map's name", () => {
    const view = viewOf([A, "map.yaml"]);
    const before = block(view).manifest;
    const [melody] = before.timelines;
    const [tempo, ...maps] = melody?.conversion_maps ?? [];
    if (melody === undefined || tempo === undefined) throw new Error("the map tempo");
    const named = block(changed(view, set(at("tempo"), { name: "Beat" }))).manifest;
    expect(named.timelines[0]?.conversion_maps).toEqual([{ ...tempo, name: "Beat" }, ...maps]);
    expect(refusedWith(view, set(at("tempo"), { name: tempo.name }))).toEqual(
      nothing(at("tempo"), "name"),
    );
  });

  it("takes no name in a block's value", () => {
    const command = {
      type: "add",
      into: {},
      block: { id: A, manifest: load("bare.yaml"), x: 0, y: 0, name: "Bare" },
    };
    expect(rejected(createView(), command)).toEqual({
      code: "unknown_property",
      path: [addressKey({}), "block", "name"],
    });
  });
});

describe("the order of lists by label", () => {
  it("orders by label, then by ID, each by code point", () => {
    const entries = [
      { label: "Take 2", id: "t2" },
      { label: "take 1", id: "t1b" },
      { label: "Take 1", id: "t1" },
      { label: "Score", id: "s" },
      { label: "Take 1", id: "t0" },
      { label: "Ångström", id: "a" },
      { label: "𝄞 Clef", id: "c" },
      { label: "～", id: "w" },
    ];
    expect([...entries].sort(compareByLabel).map((entry) => entry.id)).toEqual([
      "s",
      "t0",
      "t1",
      "t2",
      "t1b",
      "a",
      "w",
      "c",
    ]);
  });

  it("orders by name, else ID, as by label", () => {
    const named = [{ id: "c" }, { id: "a", name: "c" }, { id: "b" }];
    expect([...named].sort(compareByName).map((entry) => entry.id)).toEqual(["b", "a", "c"]);
  });
});
