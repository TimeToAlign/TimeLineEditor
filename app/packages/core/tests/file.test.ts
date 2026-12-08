import { dumps, minimal, parseJson } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import { isLoadError } from "../src/errors.ts";
import { readWorkspace, writeWorkspace } from "../src/workspace/file.ts";
import type { Workspace } from "../src/workspace/store.ts";
import { createStore, replay } from "../src/workspace/store.ts";
import { createView } from "../src/workspace/view.ts";
import { A, addBlock, B, testClock } from "./support.ts";

/** How a workspace file is written: pretty JSON. */
const JSON_TEXT = { serialization: "json" } as const;

/** How block `A`'s manifest is written in the built workspace. */
const A_FILE = { minimal: false, styling: false, serialization: "json" } as const;
const A_FILTER = { timelines: ["melody"], beliefs: ["true"] } as const;

/** The workspace's `graphical`: one rule. */
const STYLED = {
  rules: [{ select: { element: "timeline" }, set: { stroke: "#0000FF" } }],
};

/** The refusal of a workspace of an older version `version`. */
function olderVersion(version: number): string {
  return `workspace version ${version} was written before IDs were journaled and must be imported again: import its manifests into a new workspace`;
}

const older7 = olderVersion(7);

function built(): Workspace {
  const store = createStore(
    { view: createView(), journal: [], sessions: {} },
    { clock: testClock() },
  );
  for (const command of [
    addBlock(A, "bare.yaml"),
    addBlock(B, "map.yaml"),
    { type: "set", changes: [{ target: { block: A }, values: { x: 128, y: 64 } }] },
    { type: "style", select: { element: "map" }, set: { stroke: "#C00000" } },
    { type: "set", changes: [{ target: {}, values: { graphical: STYLED } }] },
    { type: "set", changes: [{ target: { block: B }, values: { x: 0.5 } }] },
  ]) {
    expect(store.dispatchUnknown(command)).toBeNull();
  }
  store.undo();
  expect(store.configure({ grid: { size: 16, snap: false } })).toBeNull();
  expect(store.configure({ granularity: { denominator: 5 } })).toBeNull();
  expect(store.configure({ manifests: { [A]: A_FILE } })).toBeNull();
  expect(store.configure({ matchClaimFilters: { [A]: A_FILTER } })).toBeNull();
  return store.snapshot();
}

function read(text: string): Workspace {
  const workspace = readWorkspace(text);
  if (isLoadError(workspace)) throw new Error(JSON.stringify(workspace.problems));
  return workspace;
}

describe("the workspace file", () => {
  it("round-trips a workspace byte for byte", () => {
    const workspace = built();
    const text = writeWorkspace(workspace);
    const again = read(text);
    expect(again).toEqual(workspace);
    expect(writeWorkspace(again)).toBe(text);
    const value = parseJson(text) as { readonly [key: string]: unknown };
    expect(Object.keys(value).sort()).toEqual([
      "blocks",
      "graphical",
      "journal",
      "meta",
      "name",
      "sessions",
      "settings",
    ]);
    expect(Object.keys(value.settings as object).sort()).toEqual([
      "blockDefaults",
      "granularity",
      "grid",
      "manifests",
      "matchClaimFilters",
    ]);
    expect(value.settings).toEqual({
      grid: { size: 16, snap: false },
      blockDefaults: { scale: 1, length: 400, spacing: 8, margin: 0, width: null, height: null },
      granularity: { denominator: 5, decimals: 3 },
      manifests: { [A]: A_FILE },
      matchClaimFilters: { [A]: { beliefs: ["true"], timelines: ["melody"] } },
    });
    expect(value.graphical).toEqual(STYLED);
    expect(value.meta).toEqual({ format: "tilie-workspace", version: 8 });
    expect(value.name).toBe("untitled");
    expect((value.journal as unknown[]).length).toBe(5);
    expect(value.sessions).toEqual({});
  });

  it("replays its journal to its graphical and blocks, never its settings", () => {
    const workspace = read(writeWorkspace(built()));
    const replayed = replay(workspace.journal, workspace.sessions).at(-1);
    expect(replayed?.graphical).toEqual(workspace.view.graphical);
    expect(replayed?.blocks).toEqual(workspace.view.blocks);
    expect(replayed?.settings).toEqual(createView().settings);
    expect(workspace.view.settings.grid).toEqual({ size: 16, snap: false });
  });

  type Value = { [key: string]: unknown };
  const text = writeWorkspace(built());
  const edited = (change: (value: Value) => void): string => {
    const value = parseJson(text) as Value;
    change(value);
    return dumps(value, JSON_TEXT);
  };
  const blockOf = (value: Value) => (value.blocks as Value)[A] as Value;
  const entry = (value: Value) => (value.journal as Value[])[0] as Value;

  it.each([
    ["invalid JSON", "{", "invalid_json", []],
    [
      "another format",
      edited((value) => Object.assign(value.meta as Value, { format: "other" })),
      "unsupported_format",
      ["meta", "format"],
    ],
    [
      "a later version",
      edited((value) => Object.assign(value.meta as Value, { version: 9 })),
      "unsupported_version",
      ["meta", "version"],
    ],
    [
      "a block without a margin",
      edited((value) => {
        delete blockOf(value).margin;
      }),
      "missing_member",
      ["blocks", A, "margin"],
    ],
    [
      "a negative margin",
      edited((value) => Object.assign(blockOf(value), { margin: -1 })),
      "invalid_value",
      ["blocks", A, "margin"],
    ],
    [
      "block defaults without a margin",
      edited((value) => {
        delete ((value.settings as Value).blockDefaults as Value).margin;
      }),
      "missing_member",
      ["settings", "blockDefaults", "margin"],
    ],
    [
      "no top-level graphical",
      edited((value) => {
        delete value.graphical;
      }),
      "missing_member",
      ["graphical"],
    ],
    [
      "graphical among the settings",
      edited((value) => Object.assign(value.settings as Value, { graphical: {} })),
      "unknown_member",
      ["settings", "graphical"],
    ],
    [
      "a block's kind",
      edited((value) => Object.assign(blockOf(value), { blockKind: "timeline" })),
      "unknown_member",
      ["blocks", A, "blockKind"],
    ],
    [
      "an unknown member",
      edited((value) => Object.assign(value, { extra: 1 })),
      "unknown_member",
      ["extra"],
    ],
    [
      "an unknown meta member",
      edited((value) => Object.assign(value.meta as Value, { created: "today" })),
      "unknown_member",
      ["meta", "created"],
    ],
    [
      "an unknown settings member",
      edited((value) => Object.assign(value.settings as Value, { styles: {} })),
      "unknown_member",
      ["settings", "styles"],
    ],
    [
      "an unknown block member",
      edited((value) => Object.assign(blockOf(value), { overrides: {} })),
      "unknown_member",
      ["blocks", A, "overrides"],
    ],
    [
      "an unknown entry member",
      edited((value) => Object.assign(entry(value), { note: "" })),
      "unknown_member",
      ["journal", 0, "note"],
    ],
    [
      "a missing member",
      edited((value) => {
        delete value.journal;
      }),
      "missing_member",
      ["journal"],
    ],
    [
      "a missing sessions member",
      edited((value) => {
        delete value.sessions;
      }),
      "missing_member",
      ["sessions"],
    ],
    [
      "a block position as text",
      edited((value) => Object.assign(blockOf(value), { x: "0" })),
      "invalid_value",
      ["blocks", A, "x"],
    ],
    [
      "a manifest of another schema version",
      edited((value) => Object.assign(blockOf(value).manifest as Value, { timetoshare: "0.6.0" })),
      "schema_violation",
      ["blocks", A, "manifest", "timetoshare"],
    ],
    [
      "an entry time without milliseconds",
      edited((value) => Object.assign(entry(value), { time: "yesterday" })),
      "invalid_value",
      ["journal", 0, "time"],
    ],
    [
      "an entry command aimed at an address in the string form",
      edited((value) => Object.assign(entry(value).command as Value, { into: "workspace" })),
      "invalid_address",
      ["journal", 0, "command", "into"],
    ],
    [
      "an entry command of no known type",
      edited((value) => Object.assign(entry(value).command as Value, { type: "move" })),
      "invalid_command",
      ["journal", 0, "command", "type"],
    ],
  ] as [string, string, string, (string | number)[]][])("refuses %s", (_, input, code, path) => {
    const result = readWorkspace(input);
    expect(isLoadError(result) && result.problems.map((item) => [item.code, item.path])).toEqual([
      [code, path],
    ]);
  });

  it("refuses a workspace of version 7 for its version alone", () => {
    // Version 7 journaled a command without the IDs of what it created.
    const older = edited((value) => Object.assign(value.meta as Value, { version: 7 }));
    const result = readWorkspace(older);
    expect(isLoadError(result) && result.problems).toEqual([
      { code: "unsupported_version", message: older7, path: ["meta", "version"] },
    ]);
  });

  it("refuses a workspace of version 4 for its version alone", () => {
    // Version 4 wrote every address as a string: `workspace`, a block id, `<block>/<element>`.
    const older = edited((value) => {
      Object.assign(value.meta as Value, { version: 4 });
      for (const item of value.journal as Value[]) {
        const command = item.command as Value;
        if (command.type === "add") command.into = "workspace";
        if (command.type === "set") {
          for (const change of command.changes as Value[]) {
            change.target = (change.target as Value).block ?? "workspace";
          }
        }
      }
    });
    const result = readWorkspace(older);
    expect(isLoadError(result) && result.problems).toEqual([
      {
        code: "unsupported_version",
        message: olderVersion(4),
        path: ["meta", "version"],
      },
    ]);
  });

  it("refuses a workspace of version 5 for its version alone", () => {
    // Version 5 wrote no margin, on a block or among the block defaults.
    const older = edited((value) => {
      Object.assign(value.meta as Value, { version: 5 });
      delete ((value.settings as Value).blockDefaults as Value).margin;
      for (const item of Object.values(value.blocks as Value)) delete (item as Value).margin;
    });
    const result = readWorkspace(older);
    expect(isLoadError(result) && result.problems).toEqual([
      {
        code: "unsupported_version",
        message: olderVersion(5),
        path: ["meta", "version"],
      },
    ]);
  });

  it("reads a granularity of another shape as the default, and only the granularity", () => {
    const workspace = read(text);
    const shapes: unknown[] = [
      undefined,
      {
        fraction: { denominator: 5, refine: true },
        float: { step: "1", refine: true },
        int: { step: 1, refine: true },
      },
      { denominator: 0, decimals: 3 },
      { denominator: 5, decimals: 16 },
      { denominator: 5 },
      { denominator: 5, decimals: 3, refine: true },
    ];
    for (const shape of shapes) {
      const lenient = read(
        edited((value) => {
          const settings = value.settings as Value;
          if (shape === undefined) delete settings.granularity;
          else settings.granularity = shape;
        }),
      );
      expect(lenient.view.settings.granularity).toEqual({ denominator: 2520, decimals: 3 });
      expect({ ...lenient.view.settings, granularity: null }).toEqual({
        ...workspace.view.settings,
        granularity: null,
      });
      expect(lenient.view.blocks).toEqual(workspace.view.blocks);
      const written = parseJson(writeWorkspace(lenient)) as Value;
      expect((written.settings as Value).granularity).toEqual({ denominator: 2520, decimals: 3 });
    }
    for (const shape of [undefined, [], { [A]: { minimal: "yes" } }]) {
      const lenient = read(
        edited((value) => {
          const settings = value.settings as Value;
          if (shape === undefined) delete settings.manifests;
          else settings.manifests = shape;
        }),
      );
      expect(lenient.view.settings.manifests).toEqual({});
      expect({ ...lenient.view.settings, manifests: null }).toEqual({
        ...workspace.view.settings,
        manifests: null,
      });
    }
    const kept = read(
      edited((value) => {
        const files = { [A]: A_FILE, [B]: { minimal: "yes" }, A: A_FILE };
        (value.settings as Value).manifests = files;
      }),
    );
    expect(kept.view.settings.manifests).toEqual({ [A]: A_FILE });
    for (const shape of [undefined, []]) {
      const lenient = read(
        edited((value) => {
          const settings = value.settings as Value;
          if (shape === undefined) delete settings.matchClaimFilters;
          else settings.matchClaimFilters = shape;
        }),
      );
      expect(lenient.view.settings.matchClaimFilters).toEqual({});
      expect({ ...lenient.view.settings, matchClaimFilters: null }).toEqual({
        ...workspace.view.settings,
        matchClaimFilters: null,
      });
    }
    const filters = read(
      edited((value) => {
        const entries = { [A]: A_FILTER, [B]: { timelines: null, beliefs: ["maybe"] } };
        (value.settings as Value).matchClaimFilters = entries;
      }),
    );
    expect(filters.view.settings.matchClaimFilters).toEqual({ [A]: A_FILTER });
    const former = read(
      edited((value) => {
        const entries = { [A]: A_FILTER, [B]: { timelines: null, belief: "not_false" } };
        (value.settings as Value).matchClaimFilters = entries;
      }),
    );
    expect(former.view.settings.matchClaimFilters).toEqual({ [A]: A_FILTER });
    const strict = readWorkspace(
      edited((value) => {
        const settings = value.settings as Value;
        settings.granularity = { denominator: 0, decimals: 3 };
        Object.assign(settings.grid as Value, { size: 0 });
      }),
    );
    expect(
      isLoadError(strict) && strict.problems.map(({ code, path }) => ({ code, path })),
    ).toEqual([{ code: "non_positive_number", path: ["settings", "grid", "size"] }]);
  });

  it("refuses a workspace of version 6 for its version alone", () => {
    // Version 6 wrote the workspace's rules among the settings, and no granularity.
    const older = edited((value) => {
      Object.assign(value.meta as Value, { version: 6 });
      const settings = value.settings as Value;
      delete settings.granularity;
      settings.graphical = value.graphical;
      delete value.graphical;
    });
    const result = readWorkspace(older);
    expect(isLoadError(result) && result.problems).toEqual([
      {
        code: "unsupported_version",
        message: olderVersion(6),
        path: ["meta", "version"],
      },
    ]);
  });

  it("reads block manifests written in the minimal form as the complete form", () => {
    const short = edited((value) => {
      for (const block of Object.values(value.blocks as Value)) {
        (block as Value).manifest = minimal((block as Value).manifest);
      }
    });
    expect(short).not.toBe(text);
    expect(read(short)).toEqual(read(text));
  });

  it("refuses a manifest invariant at its location in the file", () => {
    const value = parseJson(writeWorkspace(built())) as Value;
    const [root] = (blockOf(value).manifest as Value).timelines as Value[];
    Object.assign(root as Value, { regions: [{ id: "region_1", start: [4, 1], end: [2, 1] }] });
    const result = readWorkspace(dumps(value, JSON_TEXT));
    expect(isLoadError(result) && result.problems.map((item) => [item.code, item.path])).toEqual([
      ["region_end_before_start", ["blocks", A, "manifest", "timelines", 0, "regions", 0, "end"]],
    ]);
  });

  it("reads places with a scale, spacing and margin and a member's card, and refuses a card beyond it", () => {
    const store = createStore(
      { view: createView(), journal: [], sessions: {} },
      { clock: testClock() },
    );
    for (const command of [
      addBlock(A, "bundles/bundle_mixed.yaml"),
      {
        type: "set",
        changes: [
          {
            target: { block: A, id: "group_1" },
            values: { place: { length: 300, scale: 1.25, spacing: 2, margin: 3 } },
          },
        ],
      },
      {
        type: "set",
        changes: [
          {
            target: { block: A, id: "score" },
            values: { place: { width: 650, spacing: 1.5, margin: 1 } },
          },
        ],
      },
    ]) {
      expect(store.dispatchUnknown(command)).toBeNull();
    }
    const placed = writeWorkspace(store.snapshot());
    const again = read(placed);
    expect(again).toEqual(store.snapshot());
    expect(writeWorkspace(again)).toBe(placed);
    expect(again.view.blocks[A]?.places).toEqual({
      group_1: {
        length: 300,
        scale: 1.25,
        spacing: 2,
        margin: 3,
        cards: { score: { width: 650, spacing: 1.5, margin: 1 } },
      },
    });
    const changedPlace = (where: readonly string[], values: Value) => {
      const value = parseJson(placed) as Value;
      const place = where.reduce(
        (item, step) => item[step] as Value,
        blockOf(value).places as Value,
      );
      Object.assign(place, values);
      return readWorkspace(dumps(value, JSON_TEXT));
    };
    const score = ["group_1", "cards", "score"];
    expect(changedPlace(score, { length: 300 })).toMatchObject({
      problems: [
        {
          code: "unknown_member",
          message: "'score' is a member: its card takes only width, height, spacing and margin",
          path: ["blocks", A, "places", ...score, "length"],
        },
      ],
    });
    for (const [where, member, value, code] of [
      [score, "spacing", -1, "invalid_value"],
      [score, "margin", -1, "invalid_value"],
      [["group_1"], "scale", 0, "non_positive_number"],
    ] as const) {
      const refused = changedPlace(where, { [member]: value });
      expect(
        isLoadError(refused) && refused.problems.map((item) => [item.code, item.path]),
      ).toEqual([[code, ["blocks", A, "places", ...where, member]]]);
    }
  });

  describe("with sessions", () => {
    const S = "session001";
    // A store's two entries, the second then moved into session S.
    const sessionText = (() => {
      const store = createStore(
        { view: createView(), journal: [], sessions: {} },
        { clock: testClock() },
      );
      expect(store.dispatchUnknown(addBlock(A, "bundles/bundle_mixed.yaml"))).toBeNull();
      const set = {
        type: "set",
        changes: [{ target: { block: A, id: "score" }, values: { name: "S" } }],
      };
      expect(store.dispatchUnknown(set)).toBeNull();
      const value = parseJson(writeWorkspace(store.snapshot())) as Value;
      const [added, command] = value.journal as Value[];
      value.journal = [added, { session: S, author: "Gerhardt", time: (command as Value).time }];
      value.sessions = { [S]: { target: { block: A, id: "group_1" }, entries: [command] } };
      return dumps(value, JSON_TEXT);
    })();
    const withSessions = (change: (value: Value) => void): string => {
      const value = parseJson(sessionText) as Value;
      change(value);
      return dumps(value, JSON_TEXT);
    };
    const sessionsOf = (value: Value) => value.sessions as Value;
    const sessionEntry = (value: Value) => (value.journal as Value[])[1] as Value;
    const named = (id: string, target: string) => ({
      target: { block: A, id: target },
      entries: [{ session: id, author: "Gerhardt", time: "2026-10-11T14:03:12.418Z" }],
    });

    it("reads them back to a journal that replays to the view", () => {
      const workspace = read(sessionText);
      expect(Object.keys(workspace.sessions)).toEqual([S]);
      expect(workspace.journal[1]).toEqual({
        session: S,
        author: "Gerhardt",
        time: "2026-10-11T14:03:13.418Z",
      });
      expect(replay(workspace.journal, workspace.sessions).at(-1)).toEqual(workspace.view);
      expect(writeWorkspace(workspace)).toBe(sessionText);
    });

    it.each([
      [
        "an entry naming no session",
        withSessions((value) => Object.assign(sessionEntry(value), { session: "0000000099" })),
        [
          ["unknown_session", ["journal", 1, "session"]],
          ["unreferenced_session", ["sessions", S]],
        ],
      ],
      [
        "a session nothing names",
        withSessions((value) =>
          Object.assign(sessionsOf(value), {
            "0000000098": {
              target: { block: A, id: "group_2" },
              entries: (sessionsOf(value)[S] as Value).entries,
            },
          }),
        ),
        [["unreferenced_session", ["sessions", "0000000098"]]],
      ],
      [
        "two sessions naming only each other",
        withSessions((value) =>
          Object.assign(sessionsOf(value), {
            "0000000097": named("0000000098", "group_1"),
            "0000000098": named("0000000097", "group_1"),
          }),
        ),
        [
          ["unreferenced_session", ["sessions", "0000000097"]],
          ["unreferenced_session", ["sessions", "0000000098"]],
        ],
      ],
      [
        "a session naming itself",
        withSessions((value) => {
          const session = sessionsOf(value)[S] as Value;
          session.entries = [...(session.entries as Value[]), ...named(S, "group_1").entries];
        }),
        [["session_referenced_twice", ["sessions", S, "entries", 1, "session"]]],
      ],
      [
        "an entry with a command and a session",
        withSessions((value) =>
          Object.assign(sessionEntry(value), {
            command: { type: "remove", targets: [{ block: A, id: "score" }] },
          }),
        ),
        [["unknown_member", ["journal", 1, "command"]]],
      ],
      [
        "an unknown session member",
        withSessions((value) => Object.assign(sessionsOf(value)[S] as Value, { note: "" })),
        [["unknown_member", ["sessions", S, "note"]]],
      ],
      [
        "a session without a target",
        withSessions((value) => {
          delete (sessionsOf(value)[S] as Value).target;
        }),
        [["missing_member", ["sessions", S, "target"]]],
      ],
      [
        "a session target that is no address",
        withSessions((value) =>
          Object.assign(sessionsOf(value)[S] as Value, { target: "nowhere" }),
        ),
        [["invalid_address", ["sessions", S, "target"]]],
      ],
      [
        "a session target in the string form",
        withSessions((value) =>
          Object.assign(sessionsOf(value)[S] as Value, { target: `${A}/group_1` }),
        ),
        [["invalid_address", ["sessions", S, "target"]]],
      ],
      [
        "a session target naming no block",
        withSessions((value) =>
          Object.assign(sessionsOf(value)[S] as Value, { target: { id: "group_1" } }),
        ),
        [["invalid_address", ["sessions", S, "target"]]],
      ],
      [
        "a session id in upper case",
        withSessions((value) => Object.assign(sessionEntry(value), { session: "Session001" })),
        [["invalid_value", ["journal", 1, "session"]]],
      ],
      [
        "a sessions key that is no session id",
        withSessions((value) => Object.assign(sessionsOf(value), { bad: sessionsOf(value)[S] })),
        [["invalid_value", ["sessions", "bad"]]],
      ],
      [
        "a session without entries",
        withSessions((value) => Object.assign(sessionsOf(value)[S] as Value, { entries: [] })),
        [["invalid_value", ["sessions", S, "entries"]]],
      ],
    ] as [string, string, [string, (string | number)[]][]][])(
      "refuses %s",
      (_, input, expected) => {
        const result = readWorkspace(input);
        expect(
          isLoadError(result) && result.problems.map((item) => [item.code, item.path]),
        ).toEqual(expected);
      },
    );

    it("names why a session without entries is refused", () => {
      const result = readWorkspace(
        withSessions((value) => Object.assign(sessionsOf(value)[S] as Value, { entries: [] })),
      );
      expect(isLoadError(result) && result.problems).toEqual([
        {
          code: "invalid_value",
          message: "a session holds at least one entry",
          path: ["sessions", S, "entries"],
        },
      ]);
    });
  });
});
