/** The flows of a timeline; the cases are derived in `README.md`, item 10. */

import { afterEach, describe, expect, it, vi } from "vitest";
import { connect, ServerError } from "../src/index.ts";
import { NO_WARNINGS, recorded, recordedAnswer, recordedFileAnswer } from "./recordings.ts";

const manifest = "name: Café\n";
const MALFORMED = "the flows answer is not the flows of the timeline asked for";
const NO_MANIFEST = "the flow-maps answer is not a manifest";
const EDITOR = "https://example.org/people/editor";
/** The editor's reading under the belief filter that keeps `true` alone. */
const READING = { believer: EDITOR, beliefs: ["true", "unlikely"] } as const;
/** The reading's parameters as sent. */
const READ = `"believer":"${EDITOR}","beliefs":["true","unlikely"]`;

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(answer: () => Promise<Response>) {
  const stub = vi.fn(async (_input: string, _init: RequestInit) => answer());
  vi.stubGlobal("fetch", stub);
  return stub;
}

async function rejection(promise: Promise<unknown>): Promise<ServerError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ServerError);
    return error as ServerError;
  }
  throw new Error("the promise resolved");
}

/** The bytes of a sent body. */
async function sent(init: RequestInit): Promise<number[]> {
  return Array.from(new Uint8Array(await (init.body as Blob).arrayBuffer()));
}

/** `parameters` behind their length, then the manifest: "Café\n" is twelve bytes. */
function expectedBody(parameters: string): number[] {
  const text = Array.from(new TextEncoder().encode(parameters));
  const file = Array.from(new TextEncoder().encode(manifest));
  expect(file.length).toBe(12);
  return [text.length, 0, 0, 0, ...text, ...file];
}

const server = () => connect({ url: "api/", token: "t" });

/** The flows TimeToShare expects of `flow/sonata_exposition`, its runs joined. */
const SONATA = {
  timeline: "score",
  number_type: "fraction",
  atomic_sections: [
    { name: "A", start: [0, 1], end: [12, 1] },
    { name: "B", start: [12, 1], end: [16, 1] },
    { name: "C", start: [16, 1], end: [24, 1] },
  ],
  conventions: {
    default: {
      runs: [
        [
          [0, 1],
          [16, 1],
        ],
        [
          [0, 1],
          [12, 1],
        ],
        [
          [16, 1],
          [24, 1],
        ],
      ],
      sections: ["A", "B", "A", "C"],
      findings: [],
    },
    single: {
      runs: [
        [
          [0, 1],
          [12, 1],
        ],
        [
          [16, 1],
          [24, 1],
        ],
      ],
      sections: ["A", "C"],
      findings: [
        {
          kind: "never_played",
          coordinate: [12, 1],
          end: [16, 1],
          cause: "single_playback",
          message:
            "The stretch [12, 16) quarters is never played: going through once leaves it out, the default flow plays it.",
        },
      ],
    },
    printed: {
      runs: [
        [
          [0, 1],
          [24, 1],
        ],
      ],
      sections: ["A", "B", "C"],
      findings: [],
    },
  },
  warnings: [],
};

/** An answer on an integer axis: 100 samples, one jump at 60 back to the start. */
const SAMPLES = {
  timeline: "take",
  number_type: "int",
  atomic_sections: [
    { name: "A", start: 0, end: 60 },
    { name: "B", start: 60, end: 100 },
  ],
  conventions: {
    default: {
      runs: [
        [0, 60],
        [0, 100],
      ],
      sections: ["A", "A", "B"],
      findings: [],
    },
    single: { runs: [[0, 100]], sections: ["A", "B"], findings: [] },
    printed: { runs: [[0, 100]], sections: ["A", "B"], findings: [] },
  },
  warnings: [],
};

/** An answer on a float axis, asked with one convention. */
const SECONDS = {
  timeline: "take",
  number_type: "float",
  atomic_sections: [
    { name: "A", start: 0, end: 2.5 },
    { name: "B", start: 2.5, end: 10 },
  ],
  conventions: { printed: { runs: [[0, 10]], sections: ["A", "B"], findings: [] } },
  warnings: [],
};

/** The flows an answer holds: the answer without its `warnings`, which ride in no return value. */
function flowsIn<T extends { warnings: unknown }>(body: T): Omit<T, "warnings"> {
  const { warnings: _warnings, ...flows } = body;
  return flows;
}

describe("flows", () => {
  it("posts the timeline, then the manifest's text", async () => {
    const stub = stubFetch(async () => Response.json(SONATA));
    await server().flows(manifest, "score");
    expect(stub.mock.calls.length).toBe(1);
    const [input, init] = stub.mock.calls[0] as [string, RequestInit];
    expect(input).toBe("api/flows");
    expect([init.method, init.headers]).toEqual([
      "POST",
      { Authorization: "Bearer t", "Content-Type": "application/octet-stream" },
    ]);
    expect(await sent(init)).toEqual(expectedBody('{"timeline":"score"}'));
  });

  it("sends the options given, in their order, and no other", async () => {
    const stub = stubFetch(async () =>
      Response.json({ ...SONATA, conventions: { single: SONATA.conventions.single } }),
    );
    await server().flows(manifest, "score", { reading: READING, convention: "single" });
    await server().flows(manifest, "score", { convention: "single" });
    const bodies = await Promise.all(stub.mock.calls.map(([, init]) => sent(init as RequestInit)));
    expect(bodies).toEqual([
      expectedBody(`{"timeline":"score","convention":"single",${READ}}`),
      expectedBody('{"timeline":"score","convention":"single"}'),
    ]);
  });

  it("sends no Authorization header for a null token", async () => {
    const stub = stubFetch(async () => Response.json(SONATA));
    await connect({ url: "api/", token: null }).flows(manifest, "score");
    const [, init] = stub.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toEqual({ "Content-Type": "application/octet-stream" });
  });

  it("reads the recorded answer: the sonata exposition's three flows", async () => {
    stubFetch(async () => recordedAnswer("flows"));
    expect(await server().flows(manifest, "score")).toStrictEqual(flowsIn(SONATA));
  });

  it("reads the recorded answer with findings, asked with one convention", async () => {
    stubFetch(async () => recordedAnswer("flows-findings"));
    const answer = await server().flows(manifest, "score", { convention: "default" });
    expect(answer).toStrictEqual({
      timeline: "score",
      number_type: "fraction",
      atomic_sections: [
        { name: "A", start: [0, 1], end: [4, 1] },
        { name: "B", start: [4, 1], end: [12, 1] },
        { name: "C", start: [12, 1], end: [16, 1] },
        { name: "D", start: [16, 1], end: [24, 1] },
      ],
      conventions: {
        default: {
          runs: [
            [
              [0, 1],
              [16, 1],
            ],
          ],
          sections: ["A", "B", "C"],
          findings: [
            {
              kind: "undetermined_target",
              coordinate: [4, 1],
              message: expect.stringContaining("'jump_1'"),
            },
            {
              kind: "flow_ends_at_break",
              coordinate: [16, 1],
              message: expect.stringContaining("'break_1'"),
            },
            {
              kind: "never_played",
              coordinate: [16, 1],
              end: [24, 1],
              message: expect.stringContaining("[16, 24)"),
            },
          ],
        },
      },
    });
  });

  it("reads an integer axis as integers", async () => {
    stubFetch(async () => Response.json(SAMPLES));
    expect(await server().flows(manifest, "take")).toStrictEqual(flowsIn(SAMPLES));
  });

  it("reads a float axis as numbers", async () => {
    stubFetch(async () => Response.json(SECONDS));
    const answer = await server().flows(manifest, "take", { convention: "printed" });
    expect(answer).toStrictEqual(flowsIn(SECONDS));
  });

  const { single: _single, ...withoutSingle } = SONATA.conventions;
  const withSection = (section: unknown) => ({
    ...SONATA,
    atomic_sections: [section, ...SONATA.atomic_sections.slice(1)],
  });
  const withDefault = (flow: unknown) => ({
    ...SONATA,
    conventions: { ...SONATA.conventions, default: flow },
  });
  const withFinding = (finding: unknown) =>
    withDefault({ ...SONATA.conventions.default, findings: [finding] });
  const withSample = (start: unknown) => ({
    ...SAMPLES,
    atomic_sections: [{ name: "A", start, end: 60 }, SAMPLES.atomic_sections[1]],
  });
  const FINDING = { kind: "never_played", coordinate: [16, 1], end: [24, 1], message: "…" };
  const { message: _message, ...withoutMessage } = FINDING;

  it.each([
    ["another timeline", "score", { ...SONATA, timeline: "other" }],
    ["an unknown number type", "score", { ...SONATA, number_type: "decimal" }],
    ["a convention missing", "score", { ...SONATA, conventions: withoutSingle }],
    ["a bare number under fraction", "score", withSection({ name: "A", start: 0, end: [12, 1] })],
    ["a denominator 0", "score", withSection({ name: "A", start: [0, 0], end: [12, 1] })],
    [
      "an integer beyond 2^53",
      "score",
      withSection({ name: "A", start: [0, 1], end: [2 ** 53, 1] }),
    ],
    ["a fractional number under int", "take", withSample(1.5)],
    ["a pair under int", "take", withSample([0, 1])],
    [
      "a run of three values",
      "score",
      withDefault({
        ...SONATA.conventions.default,
        runs: [
          [
            [0, 1],
            [12, 1],
            [16, 1],
          ],
        ],
      }),
    ],
    [
      "a section that is no atomic section",
      "score",
      withDefault({ ...SONATA.conventions.default, sections: ["A", "D"] }),
    ],
    [
      "no findings under single",
      "score",
      {
        ...SONATA,
        conventions: {
          ...SONATA.conventions,
          single: { runs: SONATA.conventions.single.runs, sections: ["A", "C"] },
        },
      },
    ],
    ["a finding of an unknown cause", "score", withFinding({ ...FINDING, cause: "chance" })],
    ["a finding of an unknown kind", "score", withFinding({ ...FINDING, kind: "lost" })],
    ["a finding with an unknown member", "score", withFinding({ ...FINDING, severity: 1 })],
    ["a finding without its message", "score", withFinding(withoutMessage)],
    ["an unknown member", "score", { ...SONATA, manifest: "flow/sonata_exposition" }],
    [
      "an unknown member of a section",
      "score",
      withSection({ name: "A", start: [0, 1], end: [12, 1], id: "region_1" }),
    ],
  ])("rejects an answer with %s", async (_case, timeline, body) => {
    stubFetch(async () => Response.json(body));
    const error = await rejection(server().flows(manifest, timeline));
    expect([error.code, error.status, error.message]).toEqual(["status", 200, MALFORMED]);
  });

  it("rejects a float answer holding a pair", async () => {
    const body = {
      ...SECONDS,
      atomic_sections: [{ name: "A", start: [0, 1], end: 2.5 }, SECONDS.atomic_sections[1]],
    };
    stubFetch(async () => Response.json(body));
    const error = await rejection(server().flows(manifest, "take", { convention: "printed" }));
    expect([error.code, error.status, error.message]).toEqual(["status", 200, MALFORMED]);
  });

  it("rejects an answer of another convention than the one asked", async () => {
    stubFetch(async () => Response.json(SONATA));
    const asked = server().flows(manifest, "score", { convention: "single" });
    const error = await rejection(asked);
    expect([error.code, error.status, error.message]).toEqual(["status", 200, MALFORMED]);
    stubFetch(async () =>
      Response.json({ ...SONATA, conventions: { printed: SONATA.conventions.printed } }),
    );
    const other = await rejection(server().flows(manifest, "score", { convention: "single" }));
    expect([other.code, other.status, other.message]).toEqual(["status", 200, MALFORMED]);
  });

  it("rejects text that is no JSON", async () => {
    stubFetch(async () => new Response("flows", { status: 200 }));
    const error = await rejection(server().flows(manifest, "score"));
    expect([error.code, error.status, error.message]).toEqual(["status", 200, MALFORMED]);
  });

  it("rejects a refusal with the server's path and message", async () => {
    const message = "the manifest has no timeline 'nothing'";
    stubFetch(async () =>
      Response.json({ detail: { path: ["timeline"], message } }, { status: 422 }),
    );
    const error = await rejection(server().flows(manifest, "nothing"));
    expect([error.status, error.message, error.refusal]).toEqual([
      422,
      message,
      { path: ["timeline"], message, problems: [] },
    ]);
  });
});

/** What the test reads of a written manifest. */
interface Written {
  readonly timelines: readonly {
    readonly regions: readonly { readonly id: string; readonly name: string }[];
  }[];
  readonly flow_maps: readonly {
    readonly convention: string;
    readonly chunks: readonly string[];
  }[];
}

describe("withFlowMaps", () => {
  it("posts the timeline, then the manifest's text", async () => {
    const stub = stubFetch(async () => Response.json({ timelines: [] }, { headers: NO_WARNINGS }));
    await server().withFlowMaps(manifest, "score");
    await server().withFlowMaps(manifest, "score", { reading: READING });
    await server().withFlowMaps(manifest, "score", { date: "2026-11-26", actor: EDITOR });
    await server().withFlowMaps(manifest, "score", {
      actor: EDITOR,
      reading: READING,
      date: "2026-11-26",
    });
    expect(stub.mock.calls.length).toBe(4);
    const [input, init] = stub.mock.calls[0] as [string, RequestInit];
    expect(input).toBe("api/flows/flow-maps");
    expect([init.method, init.headers]).toEqual([
      "POST",
      { Authorization: "Bearer t", "Content-Type": "application/octet-stream" },
    ]);
    expect(await sent(init)).toEqual(expectedBody('{"timeline":"score"}'));
    const [, believed] = stub.mock.calls[1] as [string, RequestInit];
    expect(await sent(believed)).toEqual(expectedBody(`{"timeline":"score",${READ}}`));
    const [, asked] = stub.mock.calls[2] as [string, RequestInit];
    expect(await sent(asked)).toEqual(
      expectedBody(`{"timeline":"score","actor":"${EDITOR}","date":"2026-11-26"}`),
    );
    const [, all] = stub.mock.calls[3] as [string, RequestInit];
    expect(await sent(all)).toEqual(
      expectedBody(`{"timeline":"score",${READ},"actor":"${EDITOR}","date":"2026-11-26"}`),
    );
  });

  it("reads the recorded answer: the manifest's text, unchanged", async () => {
    stubFetch(async () => recordedFileAnswer("flows-flow-maps"));
    const text = await server().withFlowMaps(manifest, "score");
    expect(text).toBe(new TextDecoder().decode(recorded("flows-flow-maps")));
    const written = JSON.parse(text) as Written;
    const regions = written.timelines[0]?.regions ?? [];
    expect(regions.map((region) => region.name)).toEqual(["A", "B"]);
    const names = new Map(regions.map((region) => [region.id, region.name]));
    // The manifest lists its FlowMaps by their IDs, which the server mints: read by convention.
    expect(
      written.flow_maps
        .map((flowMap) => [flowMap.convention, flowMap.chunks.map((chunk) => names.get(chunk))])
        .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
    ).toEqual([
      ["default", ["A", "B", "A"]],
      ["printed", ["A", "B"]],
      ["single", ["A", "B"]],
    ]);
  });

  it.each([
    ["a list", "[]"],
    ["an object without timelines", '{"flow_maps": []}'],
    ["timelines that are no list", '{"timelines": 1}'],
    ["text that is no JSON", "timelines: []\n"],
  ])("rejects an answer that is %s", async (_case, body) => {
    stubFetch(async () => new Response(body, { status: 200 }));
    const error = await rejection(server().withFlowMaps(manifest, "score"));
    expect([error.code, error.status, error.message]).toEqual(["status", 200, NO_MANIFEST]);
  });

  it("rejects a refusal with the server's path and message", async () => {
    const message = "the manifest has no timeline 'nothing'";
    stubFetch(async () =>
      Response.json({ detail: { path: ["timeline"], message } }, { status: 422 }),
    );
    const error = await rejection(server().withFlowMaps(manifest, "nothing"));
    expect([error.status, error.message, error.refusal]).toEqual([
      422,
      message,
      { path: ["timeline"], message, problems: [] },
    ]);
  });
});
