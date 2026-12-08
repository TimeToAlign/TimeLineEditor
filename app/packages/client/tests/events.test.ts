/** The events of MatchClaims; the cases are derived in `README.md`, item 7. */

import { afterEach, describe, expect, it, vi } from "vitest";
import { connect, ServerError } from "../src/index.ts";
import { recordedAnswer } from "./recordings.ts";

const manifest = "name: Café\n";
const parquet = Uint8Array.of(80, 65, 82, 49, 0, 80, 65, 82, 49);
const MALFORMED = "the events answer is not the events of the MatchClaims asked for";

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

/** The body `matchClaims` sends for `manifest` and the one file `parquet`: "Café\n" is twelve bytes. */
const TABLE_BODY = [
  12,
  0,
  0,
  0,
  ...new TextEncoder().encode(manifest),
  parquet.length,
  0,
  0,
  0,
  ...parquet,
];

/** `parameters` behind their length, then the table's body. */
function expectedBody(parameters: string): number[] {
  const text = Array.from(new TextEncoder().encode(parameters));
  return [text.length, 0, 0, 0, ...text, ...TABLE_BODY];
}

/** A coordinate cell as the server answers it: in quarters, samples or seconds. */
const quarters = (numerator: number) => ({
  numerator,
  denominator: 1,
  value: null,
  unit: "quarters",
  number_type: "fraction",
});
const samples = (numerator: number) => ({
  numerator,
  denominator: null,
  value: null,
  unit: "samples",
  number_type: "int",
});
const seconds = (value: number) => ({
  numerator: null,
  denominator: null,
  value,
  unit: "seconds",
  number_type: "float",
});

/** A node as the server answers it: no end, no parse. */
function answered(timeline: string, event: string, name: string | null, start: object | null) {
  return {
    timeline_id: timeline,
    event_id: event,
    event_name: name,
    start,
    end: null,
    parse_id: null,
  };
}

/** A node as the client reads it: its cells are not kept. */
function read(timeline: string, event: string, name: string | null) {
  return { timeline_id: timeline, event_id: event, event_name: name, parse_id: null };
}

const ANSWERED_1 = {
  id: "claim_1",
  nodes: [
    answered("clt_1", "note_1", "C4", quarters(0)),
    answered("dpt_1", "projection_1", null, samples(0)),
  ],
  certainty: 1.0,
  is_synchronous: true,
};
const ANSWERED_11 = {
  id: "claim_11",
  nodes: [
    answered("dpt_1", "CHUNK_SENTINEL", "downbeat 3", samples(441000)),
    answered("cpt_1", "CHUNK_SENTINEL", null, seconds(10.0)),
  ],
  certainty: 1.0,
  is_synchronous: true,
};
const ANSWERED_12 = {
  id: "claim_12",
  nodes: [
    answered("clt_1", "note_10", "E5", null),
    answered("dpt_1", "NOMATCH_SENTINEL", null, null),
  ],
  certainty: 1.0,
  is_synchronous: false,
};
const CLAIM_1 = {
  ...ANSWERED_1,
  nodes: [read("clt_1", "note_1", "C4"), read("dpt_1", "projection_1", null)],
};
const CLAIM_11 = {
  ...ANSWERED_11,
  nodes: [read("dpt_1", "CHUNK_SENTINEL", "downbeat 3"), read("cpt_1", "CHUNK_SENTINEL", null)],
};
const CLAIM_12 = {
  ...ANSWERED_12,
  nodes: [read("clt_1", "note_10", "E5"), read("dpt_1", "NOMATCH_SENTINEL", null)],
};
/** The server's answer for `claim_1`, `claim_11` and `claim_12` of the table fixture. */
const ANSWER = { claims: [ANSWERED_1, ANSWERED_11, ANSWERED_12], warnings: [] };
const ASKED = ["claim_1", "claim_11", "claim_12"] as const;

describe("matchClaimEvents", () => {
  const call = (asked: readonly string[] = ASKED) =>
    connect({ url: "api/", token: "t" }).matchClaimEvents(manifest, [new Blob([parquet])], asked);

  it("posts the claims, then the table's request", async () => {
    const stub = stubFetch(async () => Response.json(ANSWER));
    await call();
    expect(stub.mock.calls.length).toBe(1);
    const [input, init] = stub.mock.calls[0] as [string, RequestInit];
    expect(input).toBe("api/match-claims/events");
    expect([init.method, init.headers]).toEqual([
      "POST",
      { Authorization: "Bearer t", "Content-Type": "application/octet-stream" },
    ]);
    expect(await sent(init)).toEqual(expectedBody('{"claims":["claim_1","claim_11","claim_12"]}'));
  });

  it("sends no claims as an empty list", async () => {
    const stub = stubFetch(async () => Response.json({ claims: [], warnings: [] }));
    expect(await call([])).toEqual([]);
    const [, init] = stub.mock.calls[0] as [string, RequestInit];
    expect(await sent(init)).toEqual(expectedBody('{"claims":[]}'));
  });

  it("reads the recorded answer: the events of the claims asked for, in their order", async () => {
    stubFetch(async () => recordedAnswer("match-claims-events"));
    expect(await call()).toEqual([CLAIM_1, CLAIM_11, CLAIM_12]);
  });

  const withClaim = (at: number, claim: unknown) => ({
    claims: ANSWER.claims.map((item, index) => (index === at ? claim : item)),
    warnings: [],
  });
  const { certainty: _certainty, ...withoutCertainty } = ANSWERED_1;
  const withNode = (claim: typeof ANSWERED_1, at: number, node: unknown) => ({
    ...claim,
    nodes: claim.nodes.map((item, index) => (index === at ? node : item)),
  });
  const [first] = ANSWERED_1.nodes as [ReturnType<typeof answered>];

  it.each([
    ["other IDs", withClaim(1, { ...ANSWERED_11, id: "claim_14" })],
    ["another order", { claims: [ANSWERED_11, ANSWERED_1, ANSWERED_12] }],
    ["a MatchClaim too few", { claims: [ANSWERED_1, ANSWERED_11] }],
    ["a member missing", withClaim(0, withoutCertainty)],
    ["an unknown member", withClaim(0, { ...ANSWERED_1, is_explicit: true })],
    ["the former two sides' members", withClaim(0, { ...ANSWERED_1, timeline_a_id: "clt_1" })],
    ["one node", withClaim(0, { ...ANSWERED_1, nodes: [first] })],
    [
      "a node's unknown member",
      withClaim(0, withNode(ANSWERED_1, 0, { ...first, projection: null })),
    ],
    [
      "an event ID that is a number",
      withClaim(0, withNode(ANSWERED_1, 0, { ...first, event_id: 1 })),
    ],
    [
      "an event ID that is null",
      withClaim(2, withNode(ANSWERED_12, 1, { ...first, event_id: null })),
    ],
    ["a start that is a number", withClaim(0, withNode(ANSWERED_1, 0, { ...first, start: 0 }))],
    ["a synchrony that is null", withClaim(0, { ...ANSWERED_1, is_synchronous: null })],
    ["a certainty that is text", withClaim(0, { ...ANSWERED_1, certainty: "1" })],
  ])("rejects an answer with %s", async (_case, body) => {
    stubFetch(async () => Response.json(body));
    const error = await rejection(call());
    expect([error.code, error.status, error.message]).toEqual(["status", 200, MALFORMED]);
  });

  it("rejects a refusal with the server's path and message", async () => {
    const message = "the MatchClaim table has no MatchClaim 'claim_99'";
    stubFetch(async () =>
      Response.json({ detail: { path: ["claims", 1], message } }, { status: 422 }),
    );
    const error = await rejection(call());
    expect([error.status, error.message, error.refusal]).toEqual([
      422,
      message,
      { path: ["claims", 1], message, problems: [] },
    ]);
  });
});
