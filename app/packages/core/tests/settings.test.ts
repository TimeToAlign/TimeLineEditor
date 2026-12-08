import { readFileSync } from "node:fs";
import { parseJson } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import { apply } from "../src/commands/apply.ts";
import type { ParsedCommand, SetCommand } from "../src/commands/types.ts";
import { isCommandError, isLoadError } from "../src/errors.ts";
import { NEW_MANIFEST_FILE } from "../src/manifest/io.ts";
import { outsideLocations, readWorkspace, writeWorkspace } from "../src/workspace/file.ts";
import { isSessionEntry } from "../src/workspace/sessions.ts";
import type { SettingsChange, Store } from "../src/workspace/store.ts";
import { createStore, replay } from "../src/workspace/store.ts";
import type { View } from "../src/workspace/view.ts";
import {
  createView,
  DEFAULT_MATCH_CLAIM_FILTER,
  manifestFileOf,
  matchClaimFilterOf,
} from "../src/workspace/view.ts";
import { A, addBlock, B, testClock } from "./support.ts";

const empty = () => ({ view: createView(), journal: [], sessions: {} });
const move = (block: string, x: number): SetCommand => ({
  type: "set",
  changes: [{ target: { block }, values: { x, y: 0 } }],
});
const RULE = { select: { element: "map" as const }, set: { stroke: "#C00000" } };

/** A store holding three journalled commands, with the count of clock reads. */
function threeEntries(): { store: Store; reads: () => number } {
  const clock = testClock();
  let count = 0;
  const store = createStore(empty(), {
    clock: () => {
      count += 1;
      return clock();
    },
  });
  for (const command of [addBlock(A, "bare.yaml"), move(A, 8), move(A, 16)]) {
    expect(store.dispatchUnknown(command)).toBeNull();
  }
  return { store, reads: () => count };
}

/** The `block` value of a journalled `add`. */
function addedBlock(store: Store, index: number): unknown {
  const entry = store.journal[index];
  if (entry === undefined || isSessionEntry(entry)) throw new Error("a command entry");
  const command: ParsedCommand = entry.command;
  if (command.type !== "add") throw new Error("an add");
  return command.block;
}

describe("workspace settings", () => {
  it("changes outside the journal, and no undo, redo or Cancel reverts it", () => {
    const { store, reads } = threeEntries();
    const journal = store.journal;
    const before = store.view;
    const heard: View[] = [];
    store.subscribe((view) => heard.push(view));
    const clockReads = reads();
    expect(store.configure({ grid: { size: 16, snap: false } })).toBeNull();
    expect(store.journal).toEqual(journal);
    expect(store.journal.length).toBe(3);
    expect(store.journal.every((entry, index) => entry === journal[index])).toBe(true);
    expect(store.view.settings.grid).toEqual({ size: 16, snap: false });
    expect(store.view).not.toBe(before);
    expect(store.view.blocks).toBe(before.blocks);
    expect(heard).toEqual([store.view]);
    expect(reads()).toBe(clockReads);
    store.undo();
    expect(store.view.blocks[A]?.x).toBe(8);
    expect(store.view.settings.grid).toEqual({ size: 16, snap: false });
    store.redo();
    expect(store.view.blocks[A]?.x).toBe(16);
    expect(store.view.settings.grid).toEqual({ size: 16, snap: false });
    expect(store.open({ block: A })).toBeNull();
    expect(store.configure({ grid: { size: 4, snap: true } })).toBeNull();
    store.cancel();
    expect(store.view.settings.grid).toEqual({ size: 4, snap: true });
  });

  it("keeps a member the change leaves as it was the same object", () => {
    const { store } = threeEntries();
    const before = store.view.settings;
    expect(store.configure({ grid: { size: 16 } })).toBeNull();
    const after = store.view.settings;
    expect([
      after.grid === before.grid,
      after.blockDefaults === before.blockDefaults,
      after.granularity === before.granularity,
    ]).toEqual([false, true, true]);
    expect(store.configure({ granularity: { decimals: 6 } })).toBeNull();
    expect([
      store.view.settings.grid === after.grid,
      store.view.settings.granularity === after.granularity,
    ]).toEqual([true, false]);
    expect(store.view.settings.granularity).toEqual({ denominator: 2520, decimals: 6 });
  });

  it("journals the workspace's graphical, and undoes it", () => {
    const { store } = threeEntries();
    const settings = store.view.settings;
    expect(
      store.dispatchUnknown({
        type: "set",
        changes: [{ target: {}, values: { graphical: { rules: [RULE] } } }],
      }),
    ).toBeNull();
    expect(store.journal.length).toBe(4);
    expect(store.view.graphical).toEqual({ rules: [RULE] });
    expect(store.view.settings).toBe(settings);
    store.undo();
    expect(store.view.graphical).toEqual({});
    store.redo();
    expect(store.view.graphical).toEqual({ rules: [RULE] });
  });

  it("states every placement member in a journalled add, so a replay reads no setting", () => {
    const store = createStore(empty(), { clock: testClock() });
    expect(store.dispatchUnknown(addBlock(A, "bare.yaml"))).toBeNull();
    expect(store.configure({ blockDefaults: { length: 600 } })).toBeNull();
    expect(store.dispatchUnknown(addBlock(B, "bare.yaml"))).toBeNull();
    const placement = { scale: 1, spacing: 8, margin: 0, width: null, height: null };
    expect(addedBlock(store, 0)).toMatchObject({ ...placement, length: 400 });
    expect(addedBlock(store, 1)).toMatchObject({ ...placement, length: 600 });
    const replayed = replay(store.journal, store.sessions).at(-1);
    expect(replayed?.blocks).toEqual(store.view.blocks);
    expect(replayed?.blocks[A]?.length).toBe(400);
    expect(replayed?.blocks[B]?.length).toBe(600);
    expect(() => createStore(store.snapshot())).not.toThrow();
  });

  it("applies a journalled add under any block defaults to the same block", () => {
    const store = createStore(empty(), { clock: testClock() });
    expect(store.dispatchUnknown(addBlock(A, "bare.yaml"))).toBeNull();
    const entry = store.journal[0];
    if (entry === undefined || isSessionEntry(entry)) throw new Error("a command entry");
    const other = createView({
      ...createView().settings,
      blockDefaults: { scale: 3, length: 999, spacing: 1, margin: 5, width: 50, height: 60 },
    });
    const applied = apply(other, entry.command);
    if (isCommandError(applied)) throw new Error(applied.message);
    expect(applied.blocks[A]).toEqual(store.view.blocks[A]);
  });

  it("takes the view's block defaults for an add applied outside the store that leaves them out", () => {
    const other = createView({
      ...createView().settings,
      blockDefaults: { scale: 3, length: 999, spacing: 1, margin: 5, width: 50, height: 60 },
    });
    const applied = apply(other, addBlock(A, "bare.yaml"));
    if (isCommandError(applied)) throw new Error(applied.message);
    expect(applied.blocks[A]).toMatchObject({
      scale: 3,
      length: 999,
      spacing: 1,
      margin: 5,
      width: 50,
      height: 60,
    });
  });

  it("keeps a placement member the add states", () => {
    const store = createStore(empty(), { clock: testClock() });
    const add = addBlock(A, "bare.yaml");
    if (add.type !== "add") throw new Error("an add");
    const block = { ...(add.block as object), scale: 2 };
    expect(store.dispatchUnknown({ ...add, block })).toBeNull();
    expect(addedBlock(store, 0)).toMatchObject({ scale: 2, length: 400 });
    expect(store.view.blocks[A]?.scale).toBe(2);
  });

  type Refused = [SettingsChange, string, readonly (string | number)[]];
  it.each<Refused>([
    [{ grid: { size: 0 } }, "non_positive_number", ["settings", "grid", "size"]],
    ...[1.5, 2 ** 53].map(
      (denominator): Refused => [
        { granularity: { denominator } },
        "invalid_value",
        ["settings", "granularity", "denominator"],
      ],
    ),
    [
      { granularity: { denominator: 0 } },
      "non_positive_number",
      ["settings", "granularity", "denominator"],
    ],
    ...[-1, 16, 1.5].map(
      (decimals): Refused => [
        { granularity: { decimals } },
        "invalid_value",
        ["settings", "granularity", "decimals"],
      ],
    ),
  ])("refuses %j with %s at its path", (change, code, path) => {
    const { store } = threeEntries();
    const view = store.view;
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    const refused = store.configure(change);
    expect(refused && { code: refused.code, path: refused.path }).toEqual({ code, path });
    expect(store.view).toBe(view);
    expect(calls).toBe(0);
  });

  it("accepts a change to the values held, changing nothing", () => {
    const { store } = threeEntries();
    const view = store.view;
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    expect(store.configure({ grid: { size: 8, snap: true } })).toBeNull();
    expect(store.view).toBe(view);
    expect(calls).toBe(0);
  });

  it("is accepted inside an editor, and leaves its session's entries", () => {
    const { store } = threeEntries();
    expect(store.open({ block: A })).toBeNull();
    expect(store.dispatchUnknown(move(A, 24))).toBeNull();
    const entries = store.entries;
    expect(store.configure({ granularity: { denominator: 5, decimals: 0 } })).toBeNull();
    expect(store.entries).toEqual(entries);
    expect(store.view.settings.granularity).toEqual({ denominator: 5, decimals: 0 });
    expect(store.configure({ granularity: { decimals: 15 } })).toBeNull();
    expect(store.view.settings.granularity).toEqual({ denominator: 5, decimals: 15 });
  });
});

describe("how each block's manifest is written", () => {
  const JSON_FILE = { minimal: false, styling: false, serialization: "json" } as const;
  const NEW = { minimal: true, styling: true, serialization: "yaml" };

  it("holds no entry in a new workspace, a block without one written as a new manifest", () => {
    expect(createView().settings.manifests).toEqual({});
    expect(NEW_MANIFEST_FILE).toEqual(NEW);
    expect(manifestFileOf(createView().settings, A)).toBe(NEW_MANIFEST_FILE);
  });

  it("is set block by block outside the journal, each entry whole", () => {
    const { store } = threeEntries();
    const journal = store.journal;
    expect(store.configure({ manifests: { [A]: JSON_FILE } })).toBeNull();
    expect(store.journal).toEqual(journal);
    expect(manifestFileOf(store.view.settings, A)).toEqual(JSON_FILE);
    expect(manifestFileOf(store.view.settings, B)).toBe(NEW_MANIFEST_FILE);
    const entry = store.view.settings.manifests[A];
    const yamlFile = { minimal: true, styling: false, serialization: "yaml" } as const;
    expect(store.configure({ manifests: { [B]: yamlFile } })).toBeNull();
    expect(store.view.settings.manifests[A]).toEqual(entry);
    expect(manifestFileOf(store.view.settings, B)).toEqual(yamlFile);
  });

  it("outlives its block, which undo takes away and redo brings back", () => {
    const store = createStore(empty(), { clock: testClock() });
    expect(store.dispatchUnknown(addBlock(A, "bare.yaml"))).toBeNull();
    expect(store.configure({ manifests: { [A]: JSON_FILE } })).toBeNull();
    store.undo();
    expect(store.view.blocks[A]).toBeUndefined();
    expect(manifestFileOf(store.view.settings, A)).toEqual(JSON_FILE);
    store.redo();
    expect(store.view.blocks[A]).toBeDefined();
    expect(manifestFileOf(store.view.settings, A)).toEqual(JSON_FILE);
  });

  it.each<[string, unknown, readonly (string | number)[], string]>([
    [
      "a serialization of no manifest",
      { [A]: { ...JSON_FILE, serialization: "toml" } },
      ["settings", "manifests", A, "serialization"],
      "invalid_value",
    ],
    [
      "a form that is no boolean",
      { [A]: { ...JSON_FILE, minimal: "yes" } },
      ["settings", "manifests", A, "minimal"],
      "invalid_value",
    ],
    [
      "a key that is no block ID",
      { A: JSON_FILE },
      ["settings", "manifests", "A"],
      "invalid_block_id",
    ],
  ])("refuses %s at its path", (_, manifests, path, code) => {
    const { store } = threeEntries();
    const view = store.view;
    // The values are wrong on purpose: the store checks what an untyped caller gives.
    const refused = store.configure({ manifests } as SettingsChange);
    expect(refused && { code: refused.code, path: refused.path }).toEqual({ code, path });
    expect(store.view).toBe(view);
  });
});

describe("which file each block's manifest came from", () => {
  const DIGEST = "a".repeat(64);
  const PLACED = {
    folder: "LayerIt",
    minimal: true,
    path: "story/step1.tts.yaml",
    serialization: "yaml",
    sha256: DIGEST,
    styling: true,
  } as const;
  const FORM = { minimal: true, serialization: "yaml", styling: true } as const;

  /** Configure `entry` for `A`, write the workspace and read it back: the entry as read, the text written. */
  function roundTrip(entry: object): { read: unknown; text: string } {
    const { store } = threeEntries();
    // The entry is typed by the store's reader, which the test proves.
    expect(store.configure({ manifests: { [A]: entry } } as SettingsChange)).toBeNull();
    expect(store.view.settings.manifests[A]).toEqual(entry);
    expect(manifestFileOf(store.view.settings, A)).toEqual(entry);
    const text = writeWorkspace(store.snapshot());
    const written = parseJson(text) as { settings: { manifests: { [block: string]: unknown } } };
    expect(written.settings.manifests).toEqual({ [A]: entry });
    const read = readWorkspace(text);
    if (isLoadError(read)) throw new Error(JSON.stringify(read.problems));
    expect(writeWorkspace(read)).toBe(text);
    return { read: read.view.settings.manifests[A], text };
  }

  it("holds folder, path and digest exactly, and writes and reads them back", () => {
    expect(roundTrip(PLACED).read).toEqual(PLACED);
    const { folder: _, ...unfoldered } = PLACED;
    expect(roundTrip(unfoldered).read).toEqual(unfoldered);
  });

  it("writes an entry without them without the members", () => {
    const { text } = roundTrip(FORM);
    const written = parseJson(text) as { settings: { manifests: { [block: string]: object } } };
    expect(Object.keys(written.settings.manifests[A] ?? {}).sort()).toEqual([
      "minimal",
      "serialization",
      "styling",
    ]);
  });

  it.each<[string, string, unknown]>([
    ["an empty path", "path", ""],
    ["an absolute path", "path", "/home/x.yaml"],
    ["a scheme", "path", "file:x.yaml"],
    ["a drive", "path", "C:\\x.yaml"],
    ["a backslash", "path", "a\\b.yaml"],
    ["a . segment", "path", "a/./b.yaml"],
    ["a leading .. segment", "path", "../b.yaml"],
    ["a closing .. segment", "path", "a/.."],
    ["a number", "path", 5],
    ["an empty folder", "folder", ""],
    ["a folder holding a slash", "folder", "a/b"],
    ["a short digest", "sha256", "a".repeat(63)],
    ["an upper-case digest", "sha256", "A".repeat(64)],
  ])("refuses %s at its path", (_, member, value) => {
    const { store } = threeEntries();
    const view = store.view;
    // The values are wrong on purpose: the store checks what an untyped caller gives.
    const refused = store.configure({
      manifests: { [A]: { ...PLACED, [member]: value } },
    } as SettingsChange);
    expect(refused && { code: refused.code, path: refused.path }).toEqual({
      code: "invalid_value",
      path: ["settings", "manifests", A, member],
    });
    expect(store.view).toBe(view);
  });

  it("refuses a folder without a path, and a location", () => {
    const { store } = threeEntries();
    const { path: _, ...pathless } = PLACED;
    // The values are wrong on purpose: the store checks what an untyped caller gives.
    const refused = store.configure({ manifests: { [A]: pathless } } as SettingsChange);
    expect(refused && { code: refused.code, path: refused.path, message: refused.message }).toEqual(
      {
        code: "invalid_value",
        path: ["settings", "manifests", A, "folder"],
        message: "a folder is stated with the path in it",
      },
    );
    const located = store.configure({
      manifests: { [A]: { ...FORM, location: "../story/step1.yaml" } },
    } as SettingsChange);
    expect(located && { code: located.code, path: located.path }).toEqual({
      code: "unknown_member",
      path: ["settings", "manifests", A, "location"],
    });
  });

  it("reads a block of a workspace the editor saved before locations, its entry unchanged", () => {
    const text = readFileSync(new URL("./data/before-locations.tle.json", import.meta.url), "utf8");
    const read = readWorkspace(text);
    if (isLoadError(read)) throw new Error(JSON.stringify(read.problems));
    expect(read.view.settings.manifests).toEqual({ block00001: FORM });
    expect(Object.keys(read.view.blocks)).toEqual(["block00001"]);
    expect(createStore(read).view.blocks).toEqual(read.view.blocks);
    expect(outsideLocations(text)).toEqual([]);
  });

  /** The file `before-locations.tle.json` with its one entry's `location` `location`. */
  function located(location: string): string {
    const text = readFileSync(new URL("./data/before-locations.tle.json", import.meta.url), "utf8");
    const value = JSON.parse(text) as {
      settings: { manifests: { [block: string]: Record<string, unknown> } };
    };
    value.settings.manifests.block00001 = { ...FORM, location };
    return JSON.stringify(value, null, 2);
  }

  it("reads the location of a file written before folders as its path, and writes a path", () => {
    const text = located("./story/../story/step1.yaml");
    const read = readWorkspace(text);
    if (isLoadError(read)) throw new Error(JSON.stringify(read.problems));
    expect(read.view.settings.manifests).toEqual({
      block00001: { ...FORM, path: "story/step1.yaml" },
    });
    const again = writeWorkspace(read);
    expect(again.includes('"path": "story/step1.yaml"')).toBe(true);
    expect(again.includes('"location"')).toBe(false);
    expect(outsideLocations(text)).toEqual([]);
  });

  it.each(["../story/step1.yaml", "/story/step1.yaml"])(
    "reads the location %s, outside the workspace's folder, as no path, and names it",
    (location) => {
      const text = located(location);
      const read = readWorkspace(text);
      if (isLoadError(read)) throw new Error(JSON.stringify(read.problems));
      expect(read.view.settings.manifests).toEqual({ block00001: FORM });
      expect(outsideLocations(text)).toEqual([{ block: "block00001", location }]);
    },
  );

  it("names no location of a text that does not parse", () => {
    expect(outsideLocations('{"location": ')).toEqual([]);
  });
});

describe("which MatchClaims a block shows", () => {
  const FILTER = { timelines: ["take_1", "score"], beliefs: ["false", "true"] } as const;
  const HELD = { timelines: ["score", "take_1"], beliefs: ["true", "false"] };

  it("holds no entry in a new workspace, a block without one showing every MatchClaim not believed false", () => {
    expect(createView().settings.matchClaimFilters).toEqual({});
    expect(DEFAULT_MATCH_CLAIM_FILTER).toEqual({
      timelines: null,
      beliefs: ["true", "undecided", "unlikely"],
    });
    expect(matchClaimFilterOf(createView().settings, A)).toBe(DEFAULT_MATCH_CLAIM_FILTER);
  });

  it("is set block by block outside the journal, each entry whole, its timelines by code point and its states in order", () => {
    const { store } = threeEntries();
    const journal = store.journal;
    expect(store.configure({ matchClaimFilters: { [A]: FILTER } })).toBeNull();
    expect(store.journal).toEqual(journal);
    expect(matchClaimFilterOf(store.view.settings, A)).toEqual(HELD);
    expect(matchClaimFilterOf(store.view.settings, B)).toBe(DEFAULT_MATCH_CLAIM_FILTER);
    const entry = store.view.settings.matchClaimFilters[A];
    const other = { timelines: null, beliefs: [] } as const;
    expect(store.configure({ matchClaimFilters: { [B]: other } })).toBeNull();
    expect(store.view.settings.matchClaimFilters[A]).toEqual(entry);
    const settings = store.view.settings;
    const same = { timelines: ["score", "take_1"], beliefs: ["true", "false"] } as const;
    expect(store.configure({ matchClaimFilters: { [A]: same } })).toBeNull();
    expect(store.view.settings).toBe(settings);
    expect(matchClaimFilterOf(store.view.settings, B)).toEqual(other);
  });

  it.each<[string, unknown, readonly (string | number)[], string, string]>([
    [
      "a belief state it does not know",
      { [A]: { ...FILTER, beliefs: ["maybe"] } },
      ["settings", "matchClaimFilters", A, "beliefs", 0],
      "invalid_value",
      'expected a belief state ("true", "undecided", "unlikely", "false")',
    ],
    [
      "belief states that are no list",
      { [A]: { ...FILTER, beliefs: "true" } },
      ["settings", "matchClaimFilters", A, "beliefs"],
      "invalid_value",
      "expected a list of belief states",
    ],
    [
      "a belief state listed twice",
      { [A]: { ...FILTER, beliefs: ["true", "true"] } },
      ["settings", "matchClaimFilters", A, "beliefs", 1],
      "invalid_value",
      "'true' is listed twice",
    ],
    [
      "timelines that are no list",
      { [A]: { ...FILTER, timelines: "score" } },
      ["settings", "matchClaimFilters", A, "timelines"],
      "invalid_value",
      "expected null or a list of timeline IDs",
    ],
    [
      "a timeline listed twice",
      { [A]: { ...FILTER, timelines: ["score", "score"] } },
      ["settings", "matchClaimFilters", A, "timelines", 1],
      "invalid_value",
      "'score' is listed twice",
    ],
    [
      "an entry without its belief states",
      { [A]: { timelines: null } },
      ["settings", "matchClaimFilters", A, "beliefs"],
      "missing_member",
      "missing member beliefs",
    ],
    [
      "a key that is no block ID",
      { A: FILTER },
      ["settings", "matchClaimFilters", "A"],
      "invalid_block_id",
      "invalid block id 'A'",
    ],
  ])("refuses %s at its path", (_, matchClaimFilters, path, code, message) => {
    const { store } = threeEntries();
    const view = store.view;
    // The values are wrong on purpose: the store checks what an untyped caller gives.
    const refused = store.configure({ matchClaimFilters } as SettingsChange);
    expect(refused && { code: refused.code, message: refused.message, path: refused.path }).toEqual(
      { code, message, path },
    );
    expect(store.view).toBe(view);
  });
});
