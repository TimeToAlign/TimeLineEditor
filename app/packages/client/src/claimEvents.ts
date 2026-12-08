/**
 * The events of MatchClaims, as `tilie-server` reads them: the request of
 * `POST /api/match-claims/events` and the reader of its answer. The
 * repository's `decisions/0032-match-claim-events.md` fixes the route: the
 * parameters behind their length (as the provenance routes take them), then
 * the body of `POST /api/match-claims` (`matchClaimsRequest`) unchanged.
 */

import { isRecord, member, parametersRequest } from "./claimProvenance.ts";

/**
 * One node of a MatchClaim as the MatchClaim table states it: its timeline,
 * its event's ID and name (`null` where the event has none) and the parse of
 * the file it was read from (`null` for a node made by hand). A node naming
 * no event holds one of the table's two reserved strings as its event ID,
 * `NOMATCH_SENTINEL` or `CHUNK_SENTINEL`; the table's checks allow no null
 * event ID. The answer also carries the node's `start` and `end` cells,
 * which the client checks for form and does not keep: the editor reads
 * coordinates from the table route's columns.
 */
export interface ClaimNode {
  readonly timeline_id: string;
  readonly event_id: string;
  readonly event_name: string | null;
  readonly parse_id: string | null;
}

/**
 * The nodes of a MatchClaim, in the table's order, at least two (a claim of
 * more joins every timeline its nodes lie on, and two nodes may lie on one
 * timeline), with the MatchClaim's certainty and whether it states
 * synchrony; the table's checks allow no null synchrony.
 */
export interface ClaimEvents {
  readonly id: string;
  readonly nodes: readonly ClaimNode[];
  readonly certainty: number | null;
  readonly is_synchronous: boolean;
}

/** The message of an events answer that is not of the route's form. */
export const MALFORMED_EVENTS = "the events answer is not the events of the MatchClaims asked for";

/**
 * A request of the events route: the parameters `{claims}` behind their
 * length, then the table route's body for `manifest` and `table`.
 */
export function eventsRequest(
  claims: readonly string[],
  manifest: string,
  table: readonly Blob[],
): Blob {
  return parametersRequest({ claims: [...claims] }, manifest, table);
}

/** The members of an answered MatchClaim, every one required. */
const CLAIM_KEYS: readonly string[] = ["id", "nodes", "certainty", "is_synchronous"];

/** The members of an answered node, every one required. */
const NODE_KEYS: readonly string[] = [
  "timeline_id",
  "event_id",
  "event_name",
  "start",
  "end",
  "parse_id",
];

function hasExactly(value: object, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

/** The node `value` is, or `undefined`: every member of its form, no other. */
function nodeOf(value: unknown): ClaimNode | undefined {
  if (!isRecord(value) || !hasExactly(value, NODE_KEYS)) return undefined;
  const timeline = member(value, "timeline_id");
  const event = member(value, "event_id");
  const name = member(value, "event_name");
  const parse = member(value, "parse_id");
  const start = member(value, "start");
  const end = member(value, "end");
  if (
    typeof timeline !== "string" ||
    typeof event !== "string" ||
    !isStringOrNull(name) ||
    !isStringOrNull(parse) ||
    !(start === null || isRecord(start)) ||
    !(end === null || isRecord(end))
  ) {
    return undefined;
  }
  return { timeline_id: timeline, event_id: event, event_name: name, parse_id: parse };
}

/** The MatchClaim `value` is, asked as `id`, or `undefined`: every member of its form, no other. */
function claimOf(value: unknown, id: string): ClaimEvents | undefined {
  if (!isRecord(value) || !hasExactly(value, CLAIM_KEYS) || member(value, "id") !== id) {
    return undefined;
  }
  const listed = member(value, "nodes");
  const certainty = member(value, "certainty");
  const synchronous = member(value, "is_synchronous");
  if (
    !Array.isArray(listed) ||
    listed.length < 2 ||
    !(certainty === null || typeof certainty === "number") ||
    typeof synchronous !== "boolean"
  ) {
    return undefined;
  }
  const nodes: ClaimNode[] = [];
  for (const item of listed) {
    const node = nodeOf(item);
    if (node === undefined) return undefined;
    nodes.push(node);
  }
  return { id, nodes, certainty, is_synchronous: synchronous };
}

/**
 * The events of the MatchClaims `asked` that a 2xx body of the events route
 * holds, or `undefined` when the body is not of its form: `{"claims":
 * [...], "warnings": [...]}` (the warnings read by the caller) with one entry per ID asked, in that order, each of exactly the
 * members of `ClaimEvents`.
 */
export function eventsOf(
  body: unknown,
  asked: readonly string[],
): readonly ClaimEvents[] | undefined {
  if (!isRecord(body) || !hasExactly(body, ["claims", "warnings"])) return undefined;
  const claims = member(body, "claims");
  if (!Array.isArray(claims) || claims.length !== asked.length) return undefined;
  const read: ClaimEvents[] = [];
  for (const [at, item] of claims.entries()) {
    const claim = claimOf(item, asked[at] as string);
    if (claim === undefined) return undefined;
    read.push(claim);
  }
  return read;
}
