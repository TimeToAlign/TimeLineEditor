/** The workspace file's text written in parts; the cases are derived in `README.md` ("The workspace file's text, written in parts"). */

/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import * as timetoshare from "@timetoalign/timetoshare";
import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isLoadError } from "../src/errors.ts";
import { readWorkspace, writeWorkspace } from "../src/workspace/file.ts";
import { createIdMinter } from "../src/workspace/ids.ts";
import type { Workspace } from "../src/workspace/store.ts";
import { createStore } from "../src/workspace/store.ts";
import { createView, WORKSPACE_META } from "../src/workspace/view.ts";
import { commandFor, sequenceArbitrary } from "./generate.ts";
import { A, addBlock, allFixtures, B, loadText, testClock } from "./support.ts";

vi.mock("@timetoalign/timetoshare", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@timetoalign/timetoshare")>();
  return { ...actual, dumps: vi.fn(actual.dumps) };
});

const dumps = vi.mocked(timetoshare.dumps);

beforeEach(() => {
  dumps.mockClear();
});

/** The writer before the parts: `dumps` of the whole workspace. */
function oracle(workspace: Workspace): string {
  const { view, journal, sessions } = workspace;
  const { meta, name, settings, graphical, arrangement, blocks } = view;
  return timetoshare.dumps(
    {
      meta,
      name,
      settings,
      graphical,
      ...(arrangement === undefined ? {} : { arrangement }),
      blocks,
      journal,
      sessions,
    },
    { serialization: "json" },
  );
}

/** What `write` gives: its text, or the class and message of what it throws. */
function outcome(
  write: () => string,
): string | { readonly error: string; readonly message: string } {
  try {
    return write();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return { error: error.constructor.name, message: error.message };
  }
}

/** Write `workspace` twice: both outcomes equal the oracle's. */
function writesAsTheOracle(workspace: Workspace): void {
  const expected = outcome(() => oracle(workspace));
  expect(outcome(() => writeWorkspace(workspace))).toEqual(expected);
  expect(outcome(() => writeWorkspace(workspace))).toEqual(expected);
}

const APP = path.join(import.meta.dirname, "..", "..", "..");

/** The committed workspace files: the end-to-end ones, the Examples menu's and this package's. */
const FILES = [
  ...readdirSync(path.join(APP, "e2e", "fixtures"))
    .filter((name) => name.endsWith(".tle.json"))
    .sort()
    .map((name) => path.join(APP, "e2e", "fixtures", name)),
  path.join(APP, "packages", "editor", "examples", "timestamps.tle.json"),
  path.join(import.meta.dirname, "data", "before-locations.tle.json"),
];

/** Reading and writing `grid-900.tle.json` takes 1.5 s, and over 5 s at a load average of 16; about three times that. */
const FILE_TIMEOUT = 18_000;

describe("the committed workspaces", () => {
  it.each(FILES)("write as the oracle writes %s", { timeout: FILE_TIMEOUT }, (file) => {
    const text = readFileSync(file, "utf8");
    const workspace = readWorkspace(text);
    if (isLoadError(workspace)) throw new Error(`${file} is refused`);
    writesAsTheOracle(workspace);
    expect(oracle(workspace) === text).toBe(!file.endsWith("before-locations.tle.json"));
  });
});

describe("generated command sequences", () => {
  it.each(allFixtures.map((fixture) => [fixture.name, fixture.text] as const))(
    "write as the oracle writes after every command from %s",
    (_, source) => {
      fc.assert(
        fc.property(sequenceArbitrary, (seeds) => {
          const store = createStore(
            { view: createView(), journal: [], sessions: {} },
            { clock: testClock(), minter: createIdMinter({ seed: 20261011n }) },
          );
          const first = {
            type: "add",
            into: {},
            block: { id: A, manifest: loadText(source), x: 0, y: 0 },
          };
          expect(store.dispatch(first)).toBeNull();
          expect(store.dispatch(addBlock(B, "bare.yaml"))).toBeNull();
          let applied = 0;
          for (const seed of seeds) {
            if (store.dispatch(commandFor(store.view, [A, B], seed)) !== null) continue;
            applied += 1;
            writesAsTheOracle(store.snapshot());
          }
          for (let step = 0; step < applied + 2; step += 1) {
            store.undo();
            writesAsTheOracle(store.snapshot());
          }
        }),
        { numRuns: 5 },
      );
    },
  );
});

/** A key: short strings of any UTF-16 units, the writer's mark key among them. */
const keyArbitrary = fc.oneof(
  fc.constantFrom("\u0000", "id", "timelines", "children", "manifest"),
  fc.string({ unit: "binary", maxLength: 3 }),
);

/** Any JSON value, with the writer's marks and integers beyond 2^53 among the leaves. */
const { json } = fc.letrec((tie) => ({
  json: fc.oneof(
    { depthSize: "small", withCrossShrink: true },
    fc.constant(null),
    fc.boolean(),
    fc.integer(),
    fc.bigInt({ min: -(2n ** 70n), max: 2n ** 70n }),
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    fc.string({ unit: "binary", maxLength: 6 }),
    fc.constantFrom({ "\u0000": 0 }, { "\u0000": 1 }, [{ "\u0000": 0 }]),
    fc.array(tie("json"), { maxLength: 4 }),
    fc.dictionary(keyArbitrary, tie("json"), { maxKeys: 4 }),
  ),
}));

/** An object of any members. */
const objectArbitrary = fc.dictionary(keyArbitrary, json, { maxKeys: 4 });

const workspaceArbitrary = fc.record({
  settings: objectArbitrary,
  graphical: json,
  blocks: fc.dictionary(
    keyArbitrary,
    fc.record({ members: objectArbitrary, manifest: fc.oneof(objectArbitrary, json) }),
    { maxKeys: 3 },
  ),
  journal: fc.array(fc.oneof(objectArbitrary, json), { maxLength: 4 }),
  sessions: fc.dictionary(
    keyArbitrary,
    fc.record({
      target: json,
      entries: fc.array(fc.oneof(objectArbitrary, json), { maxLength: 3 }),
    }),
    { maxKeys: 2 },
  ),
});

/** What a generated workspace is made of: any JSON in each place. */
interface Parts {
  readonly settings: object;
  readonly graphical: unknown;
  readonly blocks: {
    readonly [id: string]: { readonly members: object; readonly manifest: unknown };
  };
  readonly journal: readonly unknown[];
  readonly sessions: object;
}

/** The workspace of generated parts; the writer reads no type, so any JSON stands in each place. */
function workspaceOf(parts: Parts, name = "w"): Workspace {
  const blocks = Object.fromEntries(
    Object.entries(parts.blocks).map(([id, { members, manifest }]) => [
      id,
      { ...members, manifest },
    ]),
  );
  return {
    view: {
      meta: WORKSPACE_META,
      name,
      settings: parts.settings,
      graphical: parts.graphical,
      blocks,
    },
    journal: parts.journal,
    sessions: parts.sessions,
  } as unknown as Workspace;
}

describe("any JSON in every place", () => {
  it("writes as the oracle writes, again, and after a manifest copied and an entry added", () => {
    fc.assert(
      fc.property(workspaceArbitrary, json, (parts, entry) => {
        const workspace = workspaceOf(parts);
        writesAsTheOracle(workspace);
        const [first] = Object.keys(parts.blocks);
        const held = first === undefined ? undefined : parts.blocks[first];
        const changed = workspaceOf({
          ...parts,
          blocks:
            first === undefined || held === undefined
              ? parts.blocks
              : { ...parts.blocks, [first]: { ...held, manifest: structuredClone(held.manifest) } },
          journal: [...parts.journal, entry],
        });
        writesAsTheOracle(changed);
      }),
      { numRuns: 300 },
    );
  });

  it("refuses a manifest nested beyond the depth dumps writes, as dumps does", () => {
    let manifest: unknown = { timelines: [] };
    for (let level = 0; level < 252; level += 1) manifest = { inner: manifest };
    const workspace = workspaceOf({
      settings: {},
      graphical: {},
      blocks: { [A]: { members: {}, manifest } },
      journal: [],
      sessions: {},
    });
    const refused = outcome(() => writeWorkspace(workspace));
    expect(refused).toEqual({
      error: "RangeError",
      message: "a value nested deeper than 256 levels cannot be written",
    });
    expect(outcome(() => oracle(workspace))).toEqual(refused);
  });

  it("refuses a NaN in an entry, as dumps does", () => {
    const workspace = workspaceOf({
      settings: {},
      graphical: {},
      blocks: {},
      journal: [{ command: { x: Number.NaN } }],
      sessions: {},
    });
    const refused = outcome(() => writeWorkspace(workspace));
    expect(refused).toMatchObject({ error: "RangeError" });
    expect(outcome(() => oracle(workspace))).toEqual(refused);
  });
});

/** A timeline of the chorale book's shape: `id`, the members every timeline states, and `children`. */
function timeline(id: string, offset: number, length: number, children: readonly object[]) {
  return {
    id,
    name: id,
    unit: "measure",
    number_type: "int",
    offset,
    length,
    locked: true,
    is_segment_line: false,
    meta: {},
    conversion_maps: [],
    regions: [],
    flow_control: [],
    children,
  };
}

/** Split `count` items over `holders` holders as evenly as can be: the size of each. */
function spread(count: number, holders: number): number[] {
  return Array.from(
    { length: holders },
    (_, at) => Math.floor((count * (at + 1)) / holders) - Math.floor((count * at) / holders),
  );
}

/** The chorale book's shape: one root, 2 parts, 158 pages, 560 accolades, 4,238 measures, 242 regions. */
function choraleBook() {
  let measure = 0;
  const accolades = spread(4238, 560).map((measures, at) => {
    const start = measure;
    const children = Array.from({ length: measures }, (_, index) =>
      timeline(`m${start + index}`, index, 1, []),
    );
    measure += measures;
    return timeline(`a${at}`, start, measures, children);
  });
  let accolade = 0;
  const pages = spread(560, 158).map((count, at) => {
    const children = accolades.slice(accolade, accolade + count);
    accolade += count;
    return timeline(`p${at}`, at, Math.max(count, 1), children);
  });
  const parts = [pages.slice(0, 12), pages.slice(12)].map((held, at) =>
    timeline(`part${at}`, 0, held.length, held),
  );
  const root = {
    ...timeline("book", 0, 4238, parts),
    regions: Array.from({ length: 242 }, (_, at) => ({
      id: `region_${at}`,
      name: `Chorale ${at}`,
      start: [at * 35, 2],
      end: [at * 35 + 35, 2],
    })),
  };
  return { timetoshare: "0.2.0", id: "book", name: "Anhalt", meta: {}, timelines: [root] };
}

/** A workspace of one block holding `manifest` and the `add` entry that added it. */
function bookWorkspace() {
  const manifest = choraleBook();
  const block = { id: A, manifest, x: 0, y: 0, index: "a0", parent: null, places: {} };
  const entry = {
    command: { type: "add", into: {}, block: { id: A, manifest, x: 0, y: 0 }, ids: [] },
    author: "Jo",
    time: "2026-11-29T00:00:00.000Z",
  };
  const view = { ...createView(), blocks: { [A]: block } };
  const workspace = { view, journal: [entry], sessions: {} } as unknown as Workspace;
  /** The workspace after a `set` of `values` on the block, the entry journaled. */
  const set = (
    after: Workspace,
    values: object,
    manifestOf = (held: object) => held,
  ): Workspace => {
    const held = after.view.blocks[A] as unknown as typeof block;
    return {
      view: {
        ...after.view,
        blocks: { [A]: { ...held, ...values, manifest: manifestOf(held.manifest) } },
      },
      journal: [
        ...after.journal,
        {
          command: { type: "set", changes: [{ target: { block: A }, values }] },
          author: "Jo",
          time: "2026-11-29T00:00:01.000Z",
        },
      ],
      sessions: {},
    } as unknown as Workspace;
  };
  return { manifest, workspace, set };
}

describe("a workspace of the chorale book's size", () => {
  it("writes as the oracle writes, moved and with its root renamed", () => {
    const { workspace, set } = bookWorkspace();
    writesAsTheOracle(workspace);
    const moved = set(workspace, { x: 10 });
    writesAsTheOracle(moved);
    const renamed = set(moved, {}, (manifest) => ({
      ...manifest,
      timelines: [{ ...(manifest as ReturnType<typeof choraleBook>).timelines[0], name: "Book" }],
    }));
    writesAsTheOracle(renamed);
  });

  it("writes again only the manifests and entries a change made", () => {
    const { workspace, set } = bookWorkspace();
    const calls = (written: Workspace) => {
      dumps.mockClear();
      writeWorkspace(written);
      return dumps.mock.calls.length;
    };
    expect(calls(workspace)).toBe(3);
    const moved = set(workspace, { x: 10 });
    expect(calls(moved)).toBe(2);
    const renamed = set(moved, {}, (manifest) => ({
      ...manifest,
      timelines: [{ ...(manifest as ReturnType<typeof choraleBook>).timelines[0], name: "Book" }],
    }));
    expect(calls(renamed)).toBe(3);
    expect(calls(renamed)).toBe(1);
  });
});
