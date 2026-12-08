import { afterEach, describe, expect, it, vi } from "vitest";
import { connect, type ServerError } from "../src/index.ts";
import { recorded } from "./recordings.ts";

// README.md, item 12: the warnings every computing route answers.

afterEach(() => {
  vi.unstubAllGlobals();
});

const manifest = "name: Café\n";
const table = () => [new Blob([Uint8Array.of(80, 65, 82, 49, 0, 80, 65, 82, 49)])];
const belief = {
  claim: "claim_6",
  actor: "https://orcid.org/0000-0002-1825-0097",
  belief: "false",
  date: "2026-11-22",
} as const;
const header = { name: null, manifests: [], sources: [] };

const TWO = [
  { category: "UserWarning", message: "first" },
  { category: "RuntimeWarning", message: "second" },
];

/** The recorded JSON answer `name` with its member `warnings` replaced by `warnings`, or removed for `undefined`. */
function jsonAnswer(name: string, warnings: unknown): Response {
  const body = JSON.parse(new TextDecoder().decode(recorded(name)));
  if (warnings === undefined) delete body.warnings;
  else body.warnings = warnings;
  return Response.json(body);
}

/** The bytes of a JSON header before the arrays, padded to 8 bytes, as the MatchClaim answer lays them out. */
function aligned(length: number): number {
  return Math.ceil((4 + length) / 8) * 8;
}

/**
 * The recorded MatchClaim table answer with its header's `warnings`
 * replaced (removed for `undefined`): the header written again, the arrays
 * after it unchanged, their offsets counting from the first array.
 */
function tableAnswer(warnings: unknown): Response {
  const bytes = recorded("match-claims");
  const view = new DataView(bytes.buffer);
  const length = view.getUint32(0, true);
  const parsed = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length)));
  const edited: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (key === "warnings") {
      if (warnings !== undefined) edited[key] = warnings;
    } else edited[key] = value;
  }
  const text = new TextEncoder().encode(JSON.stringify(edited));
  const arrays = bytes.subarray(aligned(length));
  const out = new Uint8Array(aligned(text.length) + arrays.length);
  new DataView(out.buffer).setUint32(0, text.length, true);
  out.set(text, 4);
  out.set(arrays, aligned(text.length));
  return new Response(out, { status: 200 });
}

/** The recorded file answer `name` with the header `Tilie-Warnings` set to `text`, or absent for `null`. */
function fileAnswer(name: string, text: string | null): Response {
  return new Response(recorded(name), {
    status: 200,
    headers: text === null ? {} : { "Tilie-Warnings": text },
  });
}

/** One computing call: how to ask it, its answer for a list of warnings, its own malformed message. */
interface Case {
  readonly action: string;
  readonly ask: (server: ReturnType<typeof connect>) => Promise<unknown>;
  /** The answer carrying `warnings` (a JSON value), or none for `undefined`. */
  readonly answer: (warnings: unknown) => Response;
  readonly malformed: string;
}

const json = (name: string) => (warnings: unknown) => jsonAnswer(name, warnings);
const file = (name: string) => (warnings: unknown) =>
  fileAnswer(name, warnings === undefined ? null : JSON.stringify(warnings));

const CASES: readonly Case[] = [
  {
    action: "measure maps",
    ask: (server) => server.measureMaps(manifest),
    answer: json("measure-maps"),
    malformed: "the measure-maps answer is not a list of expanded measure maps",
  },
  {
    action: "flow findings",
    ask: (server) => server.flows(manifest, "score"),
    answer: json("flows"),
    malformed: "the flows answer is not the flows of the timeline asked for",
  },
  {
    action: "flow maps",
    ask: (server) => server.withFlowMaps(manifest, "score"),
    answer: file("flows-flow-maps"),
    malformed: "the flow-maps answer is not a manifest",
  },
  {
    action: "MatchClaim table",
    ask: (server) => server.matchClaims(manifest, table()),
    answer: tableAnswer,
    malformed: "the match-claims answer is not of the tilie-match-claims layout",
  },
  {
    action: "MatchClaim provenance",
    ask: (server) =>
      server.matchClaimProvenance(manifest, table(), ["claim_6", "claim_15", "claim_1"]),
    answer: json("match-claims-provenance"),
    malformed: "the provenance answer is not the provenance of the MatchClaims asked for",
  },
  {
    action: "MatchClaim events",
    ask: (server) =>
      server.matchClaimEvents(manifest, table(), ["claim_1", "claim_11", "claim_12"]),
    answer: json("match-claims-events"),
    malformed: "the events answer is not the events of the MatchClaims asked for",
  },
  {
    action: "beliefs",
    ask: (server) => server.believeMatchClaim(manifest, table(), belief),
    answer: file("match-claims-belief"),
    malformed: "the belief answer is not a Parquet file",
  },
  {
    action: "package export",
    ask: (server) => server.exportPackage(header, []),
    answer: file("packages"),
    malformed: "the package answer is not a zip",
  },
];

/** What a call resolves to, made comparable: a blob's type and bytes, any other value as it is. */
async function comparable(value: unknown): Promise<unknown> {
  if (value instanceof Blob) return [value.type, new Uint8Array(await value.arrayBuffer())];
  return value;
}

async function rejection(promise: Promise<unknown>): Promise<ServerError> {
  try {
    await promise;
  } catch (error) {
    return error as ServerError;
  }
  throw new Error("the call resolved");
}

const MALFORMED_LISTS: readonly (readonly [string, unknown])[] = [
  ["not a list", {}],
  ["an entry that is no object", ["w"]],
  ["an entry without its message", [{ category: "UserWarning" }]],
  ["a category that is no string", [{ category: 1, message: "m" }]],
  ["an entry with a third member", [{ category: "UserWarning", message: "m", line: 3 }]],
];

describe.each(CASES)("the warnings of the $action", ({ action, ask, answer, malformed }) => {
  /** A server whose calls report to a fresh `warned`, and that `warned`. */
  const warnedServer = () => {
    const warned = vi.fn();
    return { server: connect({ url: "api/", token: "t", warned }), warned };
  };

  it("resolve with a list to exactly the value without one, warned once with the list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer([])),
    );
    const quiet = warnedServer();
    const without = await comparable(await ask(quiet.server));
    expect(quiet.warned).not.toHaveBeenCalled();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(TWO)),
    );
    const loud = warnedServer();
    const withTwo = await comparable(await ask(loud.server));
    expect(withTwo).toEqual(without);
    expect(loud.warned.mock.calls).toEqual([[TWO, action]]);
  });

  it("resolve the same without warned", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer([])),
    );
    const without = await comparable(await ask(connect({ url: "api/", token: "t" })));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(TWO)),
    );
    expect(await comparable(await ask(connect({ url: "api/", token: "t" })))).toEqual(without);
  });

  it("resolve the same when warned throws", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer([])),
    );
    const without = await comparable(await ask(connect({ url: "api/", token: "t" })));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(TWO)),
    );
    const warned = vi.fn(() => {
      throw new Error("cannot report");
    });
    const server = connect({ url: "api/", token: "t", warned });
    expect(await comparable(await ask(server))).toEqual(without);
    expect(warned).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "a refusal",
      async () => Response.json({ detail: { path: [], message: "m" } }, { status: 422 }),
    ],
    [
      "a malformed answer",
      async () =>
        new Response("x", { status: 200, headers: { "Tilie-Warnings": JSON.stringify(TWO) } }),
    ],
    [
      "an unreachable server",
      async (): Promise<Response> => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ])("are never reported for %s", async (_case, answering) => {
    vi.stubGlobal("fetch", vi.fn(answering));
    const { server, warned } = warnedServer();
    await rejection(ask(server));
    expect(warned).not.toHaveBeenCalled();
  });

  it("are part of the answer's form: an answer without them is malformed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(undefined)),
    );
    const error = await rejection(ask(connect({ url: "api/", token: "t" })));
    expect([error.code, error.status, error.message]).toEqual(["status", 200, malformed]);
  });

  it.each(MALFORMED_LISTS)("make an answer malformed with %s", async (_case, list) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(list)),
    );
    const error = await rejection(ask(connect({ url: "api/", token: "t" })));
    expect([error.code, error.status, error.message]).toEqual(["status", 200, malformed]);
  });
});

describe("the header of a file answer", () => {
  it("is malformed when it is no JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => fileAnswer("packages", "[")),
    );
    const error = await rejection(connect({ url: "api/", token: "t" }).exportPackage(header, []));
    expect([error.code, error.status, error.message]).toEqual([
      "status",
      200,
      "the package answer is not a zip",
    ]);
  });
});
