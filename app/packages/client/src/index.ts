/**
 * @timetoalign/tilie-client: the editor's port to `tilie-server`. It holds
 * no editor state and draws nothing; it turns the server's routes into
 * typed calls.
 */

import type { MeasureKnot, MeasureKnots, QuarterPair } from "@timetoalign/tilie-core";
import { type ClaimEvents, eventsOf, eventsRequest, MALFORMED_EVENTS } from "./claimEvents.ts";
import {
  type ClaimProvenance,
  isParquet,
  isRecord,
  MALFORMED_BELIEF_ANSWER,
  MALFORMED_PROVENANCE,
  member,
  PARQUET_MEDIA_TYPE,
  parametersRequest,
  provenanceOf,
  type StatedBelief,
} from "./claimProvenance.ts";
import { type FileServer, fileCalls } from "./files.ts";
import {
  type FlowOptions,
  type Flows,
  flowsOf,
  flowsRequest,
  isManifestText,
  MALFORMED_FLOW_MAPS,
  MALFORMED_FLOWS,
  type WrittenFlowOptions,
} from "./flows.ts";
import {
  type DecodedMatchClaims,
  decodeMatchClaims,
  MALFORMED_MATCH_CLAIMS,
  type MatchClaimTable,
  matchClaimsRequest,
} from "./matchClaims.ts";
import {
  isZip,
  MALFORMED_PACKAGE,
  type PackageHeader,
  packageRequest,
  ZIP_MEDIA_TYPE,
} from "./packages.ts";
import { headerWarningsOf, type ServerAction, type ServerWarning, warningsOf } from "./warnings.ts";

export type { ClaimEvents, ClaimNode } from "./claimEvents.ts";
export type {
  BeliefWord,
  ClaimBelief,
  ClaimProvenance,
  ClaimProvenanceEntry,
  StatedBelief,
} from "./claimProvenance.ts";
export { PARQUET_MEDIA_TYPE } from "./claimProvenance.ts";
export type { FileServer, FolderEntry, FolderListing, WrittenFile } from "./files.ts";
export type {
  AtomicSection,
  Flow,
  FlowConvention,
  FlowFinding,
  FlowFindingCause,
  FlowFindingKind,
  FlowNumberType,
  FlowOptions,
  FlowRun,
  Flows,
  FlowValue,
  WrittenFlowOptions,
} from "./flows.ts";
export type { MatchClaimTable, NotShownClaim } from "./matchClaims.ts";
export type { ExportedManifest, ExportSource, PackageHeader } from "./packages.ts";
export { ZIP_MEDIA_TYPE } from "./packages.ts";
export type { ServerAction, ServerWarning } from "./warnings.ts";

/** The package's name. */
export const name = "@timetoalign/tilie-client" as const;

/** Where a server is and how to authenticate to it. */
export interface ConnectOptions {
  /** The base URL of the server's API, ending in `/`: `api/` for the page `tilie` serves. */
  readonly url: string;
  /** The run's token, sent as `Authorization: Bearer <token>`; `null` sends no header. */
  readonly token: string | null;
  /**
   * Called once after a successful answer of a computing route that lists
   * warnings, with that answer's list, in the order raised, and the call
   * that was answered; never for an empty list, a refusal or a failure.
   */
  readonly warned?: (warnings: readonly ServerWarning[], action: ServerAction) => void;
}

/** The body of `GET <url>health`. */
export interface Health {
  readonly name: string;
  readonly version: string;
  /** The version of timetoalign the server imports, `null` when it has none installed. */
  readonly timetoalign: string | null;
  /**
   * The version of the timetoshare package the server imports, `null` when it
   * imports none; absent from the answer of a server that does not name it.
   */
  readonly timetoshare?: string | null;
  /**
   * Whether the server offers the file routes (`folders` and `files`);
   * absent from the answer of a server that does not name it, which is read
   * as `true`.
   */
  readonly files?: boolean;
}

/**
 * One measure of an expanded measure map: every member of a decompressed
 * row of the Measure Map standard, as timetoalign expands it. It is core's
 * `MeasureKnot` (the members the measure views read) with the members the
 * route answers besides, and a `number` the route always states; `next`
 * lists the successors' counts.
 */
export interface MeasureRow extends MeasureKnot {
  readonly number: number;
  readonly time_signature: string | null;
  readonly start_repeat: boolean;
  readonly end_repeat: boolean;
  readonly next: readonly number[];
}

/** One entry of a manifest's `measure_maps`, expanded: core's `MeasureKnots` with every member of each row. */
export interface ExpandedMeasureMap extends MeasureKnots {
  readonly rows: readonly MeasureRow[];
}

/** Why a call failed: the server was `unreachable`, or its answer's `status` or body was not the route's. */
export type ServerErrorCode = "unreachable" | "status";

/**
 * One problem a table check found: its code, its row (`null` for the table),
 * its column's path; a package check's problem names besides its `file` in
 * the package, and its `column` is the path of the member at fault.
 */
export interface TableProblem {
  readonly code: string;
  readonly file?: string;
  readonly row: number | null;
  readonly column: readonly string[];
  readonly message: string;
}

/** A file or table folder an export needs and did not send: the index of its source and its path there, a folder's ending in `/`. */
export interface NeededFile {
  readonly source: number;
  readonly path: string;
}

/**
 * Why the server refused a request, as a route that explains itself answers
 * (`{"detail": {path, message, problems?, needed?}}`): the path of what it
 * refuses, its message, for a refused table every problem found in it, and
 * for a package's export lacking files it needs those files, a member only
 * the package route states.
 */
export interface Refusal {
  readonly path: readonly (string | number)[];
  readonly message: string;
  readonly problems: readonly TableProblem[];
  readonly needed?: readonly NeededFile[];
}

/**
 * A call the server did not answer: `unreachable` when the request failed
 * (no status), `status` when the answer's HTTP status is not 2xx or its body
 * is not what the route answers. `refusal` holds the server's reasons where
 * the route gives them.
 */
export class ServerError extends Error {
  readonly code: ServerErrorCode;
  readonly status: number | null;
  readonly refusal: Refusal | null;

  constructor(
    code: ServerErrorCode,
    status: number | null,
    message: string,
    cause?: unknown,
    refusal: Refusal | null = null,
  ) {
    super(message, { cause });
    this.name = "ServerError";
    this.code = code;
    this.status = status;
    this.refusal = refusal;
  }
}

/** One server, as `connect` returns it: its routes, the user's files among them (`FileServer`). */
export interface Server extends FileServer {
  /**
   * The server's health; rejects with a `ServerError` when it does not
   * answer, of code `unreachable` also when it takes the request and gives
   * no whole answer within 10 seconds.
   */
  health(): Promise<Health>;
  /**
   * The expanded rows of every measure map of a manifest, in the manifest's
   * order: one request for the manifest's JSON text, sent unchanged. Rejects
   * with a `ServerError` when the server does not answer them.
   */
  measureMaps(manifest: string): Promise<readonly ExpandedMeasureMap[]>;
  /**
   * The flows of the timeline `timeline` (its bare ID) of a manifest, as
   * timetoalign plays its flow control: one request for the manifest's
   * text, sent unchanged. Resolves to the timeline's atomic sections and,
   * for the convention asked for or for all three, the runs played, the
   * sections they cover and the findings, each with its cause where
   * timetoalign names one, the elements read as `options.reading` says. A
   * timeline without flow control is one section and one run. Rejects with a
   * `ServerError`, whose `refusal` says what the server refused (a
   * timeline the manifest lacks at `["timeline"]`, a manifest timetoalign
   * refuses at the place in it).
   */
  flows(manifest: string, timeline: string, options?: FlowOptions): Promise<Flows>;
  /**
   * The manifest with the flows of the timeline `timeline` written: its
   * atomic sections as Regions and its computed FlowMaps, as timetoalign
   * writes them. Resolves to a manifest file's text in JSON, as the server
   * answers it; nothing is stored on the server. Rejects with a
   * `ServerError`, whose `refusal` says what the server refused (at
   * `["timeline"]` also where timetoalign does not write the flows: of a
   * child timeline, or where an atomic section written before is none any
   * more and `options` names no `actor` to reject it).
   */
  withFlowMaps(manifest: string, timeline: string, options?: WrittenFlowOptions): Promise<string>;
  /**
   * A package's MatchClaim table, checked by the server against its
   * manifest: one request for the manifest's text and the table's files,
   * sent unchanged: its one file, or the Parquet files of the folder the
   * manifest names, in the folder's order, which the server reads as one
   * table. Resolves to the anchor index's columns and every row's
   * beliefs, each array a view into the answer; rejects with a
   * `ServerError`, whose `refusal` lists the check's problems where the
   * server refuses the table.
   */
  matchClaims(manifest: string, table: readonly Blob[]): Promise<MatchClaimTable>;
  /**
   * The provenance of the MatchClaims `claims` of a package's table, in
   * that order: one request for them, the manifest's text and the table's
   * files, the table checked by the server as `matchClaims` has it checked.
   * Rejects with a `ServerError`, whose `refusal` says what the server
   * refused (a MatchClaim the table lacks at `["claims", <index>]`).
   */
  matchClaimProvenance(
    manifest: string,
    table: readonly Blob[],
    claims: readonly string[],
  ): Promise<readonly ClaimProvenance[]>;
  /**
   * The table with `belief` recorded: the new `match_claims.parquet`, a
   * `Blob` of the Parquet media type, as the server wrote it after checking
   * it against the manifest and against `table` by the succession rule;
   * one file also for a table sent as several, holding their rows in the
   * order sent. Nothing is stored on the server. Rejects with a
   * `ServerError`, whose `refusal` says what the server refused.
   */
  believeMatchClaim(manifest: string, table: readonly Blob[], belief: StatedBelief): Promise<Blob>;
  /**
   * The events of the nodes of the MatchClaims `claims` of a package's
   * table, in that order: one request for them, the manifest's text and the
   * MatchClaim table's files, the table checked by the server against the
   * manifest as `matchClaims` has it checked. Rejects with a `ServerError`,
   * whose `refusal` says what the server refused (a MatchClaim the table
   * lacks at `["claims", <index>]`, the table's problems).
   */
  matchClaimEvents(
    manifest: string,
    table: readonly Blob[],
    claims: readonly string[],
  ): Promise<readonly ClaimEvents[]>;
  /**
   * The package of the manifests `header` lists and the tables they read,
   * composed by the server: one request for the header and `parts`, sent
   * unchanged, `parts[k]` being the part `k + 1` the header names. Resolves
   * to the zip the server answers, a `Blob` of the zip media type; nothing
   * is stored on the server. Rejects with a `ServerError`, whose `refusal`
   * says what the server refused (a member of the header at its path, the
   * package check's problems, each with its `file`).
   */
  exportPackage(header: PackageHeader, parts: readonly Blob[]): Promise<Blob>;
}

/**
 * The message of a health answer that is not `{name, version, timetoalign}`, the
 * first two strings and `timetoalign` a string or `null`, with a `timetoshare` string or `null` and a `files` boolean if any.
 */
const MALFORMED_HEALTH = "the health answer is not a name, a version and a timetoalign version";

/** How long `health()` waits for the whole answer before it reads the server as unreachable. */
const HEALTH_TIMEOUT_MS = 10_000;

/** The message of a health check the server took and never answered. */
const SILENT_HEALTH = "the server did not answer within 10 seconds";

/**
 * Whether `value` is a health answer: an object whose `name` and `version`
 * are strings, whose `timetoalign` is a string or `null`, whose `timetoshare`, where it has one, is a string or `null`,
 * and whose `files`, where it has one, is a boolean.
 */
function isHealth(value: unknown): value is Health {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string" &&
    "version" in value &&
    typeof value.version === "string" &&
    "timetoalign" in value &&
    (value.timetoalign === null || typeof value.timetoalign === "string") &&
    (!("timetoshare" in value) ||
      value.timetoshare === null ||
      typeof value.timetoshare === "string") &&
    (!("files" in value) || typeof value.files === "boolean")
  );
}

/** The message of a measure-maps answer that is not of the route's form. */
const MALFORMED_MEASURE_MAPS = "the measure-maps answer is not a list of expanded measure maps";

/** Whether `value` is a safe integer, which JSON parsing kept exact. */
function isInteger(value: unknown): value is number {
  return Number.isSafeInteger(value);
}

/** Whether `value` is a Fraction pair of safe integers with a positive denominator. */
function isQuarterPair(value: unknown): value is QuarterPair {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    isInteger(value[0]) &&
    isInteger(value[1]) &&
    value[1] > 0
  );
}

function isPairOrNull(value: unknown): value is QuarterPair | null {
  return value === null || isQuarterPair(value);
}

/** Whether `value` is the number of a pass: a safe integer from 1 on. */
function isPass(value: unknown): value is number {
  return isInteger(value) && value >= 1;
}

/** Whether `value` is a row's volta: a pass, or a non-empty list of distinct passes. */
function isVolta(value: unknown): value is number | readonly number[] {
  if (!Array.isArray(value)) return isPass(value);
  return value.length > 0 && value.every(isPass) && new Set(value).size === value.length;
}

/** Whether `value` is an expanded row: every member of its form, checked one by one. */
function isMeasureRow(value: unknown): value is MeasureRow {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const member = (key: keyof MeasureRow): unknown =>
    key in value ? Reflect.get(value, key) : undefined;
  const timeSignature = member("time_signature");
  const next = member("next");
  const volta = member("volta");
  return (
    typeof member("ID") === "string" &&
    isInteger(member("count")) &&
    isPairOrNull(member("qstamp")) &&
    isInteger(member("number")) &&
    typeof member("name") === "string" &&
    (timeSignature === null || typeof timeSignature === "string") &&
    isPairOrNull(member("nominal_length")) &&
    isPairOrNull(member("actual_length")) &&
    typeof member("start_repeat") === "boolean" &&
    typeof member("end_repeat") === "boolean" &&
    Array.isArray(next) &&
    next.every(isInteger) &&
    (volta === null || isVolta(volta)) &&
    isPairOrNull(member("offset_within_measure"))
  );
}

function isExpandedMeasureMap(value: unknown): value is ExpandedMeasureMap {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "rows" in value &&
    Array.isArray(value.rows) &&
    value.rows.every(isMeasureRow)
  );
}

/** Whether `value` is one problem of a table check. */
function isTableProblem(value: unknown): value is TableProblem {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof value.code === "string" &&
    "row" in value &&
    (value.row === null || isInteger(value.row)) &&
    "column" in value &&
    Array.isArray(value.column) &&
    value.column.every((part) => typeof part === "string") &&
    "message" in value &&
    typeof value.message === "string" &&
    (!("file" in value) || typeof value.file === "string")
  );
}

/** Whether `value` is a needed file, `{source, path}`. */
function isNeededFile(value: unknown): value is NeededFile {
  return (
    typeof value === "object" &&
    value !== null &&
    "source" in value &&
    isInteger(value.source) &&
    "path" in value &&
    typeof value.path === "string"
  );
}

/** The refusal a body states, `{"detail": {path, message, problems?, needed?}}`, or `null`. */
function refusalOf(body: unknown): Refusal | null {
  if (typeof body !== "object" || body === null || !("detail" in body)) return null;
  const detail = body.detail;
  if (typeof detail !== "object" || detail === null) return null;
  if (!("path" in detail) || !Array.isArray(detail.path)) return null;
  if (!detail.path.every((part) => typeof part === "string" || isInteger(part))) return null;
  if (!("message" in detail) || typeof detail.message !== "string") return null;
  const problems = "problems" in detail ? detail.problems : [];
  if (!Array.isArray(problems) || !problems.every(isTableProblem)) return null;
  const refusal = { path: detail.path, message: detail.message, problems };
  if (!("needed" in detail)) return refusal;
  const { needed } = detail;
  if (!Array.isArray(needed) || !needed.every(isNeededFile)) return null;
  return { ...refusal, needed };
}

/** The measure maps of a 2xx body of the measure-maps route, or `undefined`. */
function measureMapsOf(body: unknown): readonly ExpandedMeasureMap[] | undefined {
  if (typeof body !== "object" || body === null || !("measure_maps" in body)) return undefined;
  const maps = body.measure_maps;
  if (!Array.isArray(maps) || !maps.every(isExpandedMeasureMap)) return undefined;
  return maps;
}

/**
 * The server at `url`: one typed call per route, each sending the token,
 * when there is one.
 * Nothing is requested before a call is made; a call the server does not
 * answer as its route does rejects with a `ServerError`.
 */
export function connect({ url, token, warned }: ConnectOptions): Server {
  const headers: Record<string, string> =
    token === null ? {} : { Authorization: `Bearer ${token}` };

  /**
   * The 2xx answer to one request. With `explained`, an answer outside 2xx
   * whose body states a refusal rejects with the server's message and the
   * refusal; otherwise with `<status> <status text>`.
   */
  async function request(route: string, init: RequestInit, explained = false): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`${url}${route}`, init);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      throw new ServerError("unreachable", null, message, cause);
    }
    if (!response.ok) {
      let refusal: Refusal | null = null;
      if (explained) {
        try {
          refusal = refusalOf(await response.json());
        } catch {
          refusal = null;
        }
      }
      const message = refusal?.message ?? `${response.status} ${response.statusText}`.trim();
      throw new ServerError("status", response.status, message, undefined, refusal);
    }
    return response;
  }

  /** The JSON body of a 2xx answer, read by `read`; `malformed` when it is not of its form. */
  async function answer<T>(
    response: Response,
    read: (body: unknown) => T | undefined,
    malformed: string,
  ): Promise<T> {
    let body: unknown;
    try {
      body = await response.json();
    } catch (cause) {
      throw new ServerError("status", response.status, malformed, cause);
    }
    const value = read(body);
    if (value === undefined) throw new ServerError("status", response.status, malformed);
    return value;
  }

  /**
   * The JSON body of a 2xx answer of a computing route, read by `read`, and
   * the warnings it lists in its member `warnings`; `malformed` when the
   * body is not of its form or has no such list.
   */
  function computed<T>(
    response: Response,
    read: (body: unknown) => T | undefined,
    malformed: string,
  ): Promise<{ readonly value: T; readonly warnings: readonly ServerWarning[] }> {
    return answer(
      response,
      (body) => {
        if (!isRecord(body)) return undefined;
        const warnings = warningsOf(member(body, "warnings"));
        if (warnings === undefined) return undefined;
        const value = read(body);
        return value === undefined ? undefined : { value, warnings };
      },
      malformed,
    );
  }

  /** The warnings of a 2xx file answer, from its header; `malformed` without a readable list. */
  function fileWarnings(response: Response, malformed: string): readonly ServerWarning[] {
    const warnings = headerWarningsOf(response.headers);
    if (warnings === undefined) throw new ServerError("status", response.status, malformed);
    return warnings;
  }

  /**
   * `value`, once `warned` heard of the answer's `warnings`, if it lists
   * any. An error `warned` throws is dropped: failing to report a caveat
   * must not fail the call whose answer it is.
   */
  function reported<T>(value: T, warnings: readonly ServerWarning[], action: ServerAction): T {
    if (warnings.length > 0) {
      try {
        warned?.(warnings, action);
      } catch {
        // A reporting failure must not turn the successful call into a rejection.
      }
    }
    return value;
  }

  /** The server's health, its request aborted by `signal`. */
  async function checkHealth(signal: AbortSignal): Promise<Health> {
    const response = await request("health", { headers, signal });
    return answer(
      response,
      (body) => {
        if (!isHealth(body)) return undefined;
        const { name, version, timetoalign, timetoshare, files } = body;
        return {
          name,
          version,
          timetoalign,
          ...(timetoshare === undefined ? {} : { timetoshare }),
          ...(files === undefined ? {} : { files }),
        };
      },
      MALFORMED_HEALTH,
    );
  }

  return {
    ...fileCalls({
      headers,
      request,
      malformed: (status, message, cause) => new ServerError("status", status, message, cause),
    }),
    async health() {
      // A server that takes the request and never answers leaves the editor
      // waiting for it: after HEALTH_TIMEOUT_MS it is read as unreachable.
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const silent = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new ServerError("unreachable", null, SILENT_HEALTH));
          controller.abort();
        }, HEALTH_TIMEOUT_MS);
      });
      try {
        return await Promise.race([checkHealth(controller.signal), silent]);
      } finally {
        clearTimeout(timer);
      }
    },
    async measureMaps(manifest) {
      const response = await request(
        "measure-maps",
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: manifest,
        },
        true,
      );
      const { value, warnings } = await computed(response, measureMapsOf, MALFORMED_MEASURE_MAPS);
      return reported(value, warnings, "measure maps");
    },
    async flows(manifest, timeline, options = {}) {
      const response = await request(
        "flows",
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/octet-stream" },
          body: flowsRequest(timeline, options, manifest),
        },
        true,
      );
      const { value, warnings } = await computed(
        response,
        (body) => flowsOf(body, timeline, options.convention),
        MALFORMED_FLOWS,
      );
      return reported(value, warnings, "flow findings");
    },
    async withFlowMaps(manifest, timeline, { reading, actor, date } = {}) {
      const response = await request(
        "flows/flow-maps",
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/octet-stream" },
          body: flowsRequest(
            timeline,
            {
              ...(reading === undefined ? {} : { reading }),
              ...(actor === undefined ? {} : { actor }),
              ...(date === undefined ? {} : { date }),
            },
            manifest,
          ),
        },
        true,
      );
      let text: string;
      try {
        text = await response.text();
      } catch (cause) {
        throw new ServerError("status", response.status, MALFORMED_FLOW_MAPS, cause);
      }
      if (!isManifestText(text)) {
        throw new ServerError("status", response.status, MALFORMED_FLOW_MAPS);
      }
      return reported(text, fileWarnings(response, MALFORMED_FLOW_MAPS), "flow maps");
    },
    async matchClaims(manifest, table) {
      const response = await request(
        "match-claims",
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/octet-stream" },
          body: matchClaimsRequest(manifest, table),
        },
        true,
      );
      let decoded: DecodedMatchClaims | undefined;
      try {
        decoded = decodeMatchClaims(await response.arrayBuffer());
      } catch (cause) {
        throw new ServerError("status", response.status, MALFORMED_MATCH_CLAIMS, cause);
      }
      if (decoded === undefined) {
        throw new ServerError("status", response.status, MALFORMED_MATCH_CLAIMS);
      }
      return reported(decoded.table, decoded.warnings, "MatchClaim table");
    },
    async matchClaimProvenance(manifest, table, claims) {
      const asked = [...claims];
      const response = await request(
        "match-claims/provenance",
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/octet-stream" },
          body: parametersRequest({ claims: asked }, manifest, table),
        },
        true,
      );
      const { value, warnings } = await computed(
        response,
        (body) => provenanceOf(body, asked),
        MALFORMED_PROVENANCE,
      );
      return reported(value, warnings, "MatchClaim provenance");
    },
    async matchClaimEvents(manifest, table, claims) {
      const asked = [...claims];
      const response = await request(
        "match-claims/events",
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/octet-stream" },
          body: eventsRequest(asked, manifest, table),
        },
        true,
      );
      const { value, warnings } = await computed(
        response,
        (body) => eventsOf(body, asked),
        MALFORMED_EVENTS,
      );
      return reported(value, warnings, "MatchClaim events");
    },
    async exportPackage(header, parts) {
      const response = await request(
        "packages",
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/octet-stream" },
          body: packageRequest(header, parts),
        },
        true,
      );
      let zip: ArrayBuffer;
      try {
        zip = await response.arrayBuffer();
      } catch (cause) {
        throw new ServerError("status", response.status, MALFORMED_PACKAGE, cause);
      }
      if (!isZip(new Uint8Array(zip))) {
        throw new ServerError("status", response.status, MALFORMED_PACKAGE);
      }
      const warnings = fileWarnings(response, MALFORMED_PACKAGE);
      return reported(new Blob([zip], { type: ZIP_MEDIA_TYPE }), warnings, "package export");
    },
    async believeMatchClaim(manifest, table, { claim, actor, belief, date }) {
      const response = await request(
        "match-claims/belief",
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/octet-stream" },
          body: parametersRequest({ claim, actor, belief, date }, manifest, table),
        },
        true,
      );
      let file: ArrayBuffer;
      try {
        file = await response.arrayBuffer();
      } catch (cause) {
        throw new ServerError("status", response.status, MALFORMED_BELIEF_ANSWER, cause);
      }
      if (!isParquet(new Uint8Array(file))) {
        throw new ServerError("status", response.status, MALFORMED_BELIEF_ANSWER);
      }
      const warnings = fileWarnings(response, MALFORMED_BELIEF_ANSWER);
      return reported(new Blob([file], { type: PARQUET_MEDIA_TYPE }), warnings, "beliefs");
    },
  };
}
