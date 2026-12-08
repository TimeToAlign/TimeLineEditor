/**
 * The warnings every computing route answers: the Python warnings the
 * library raised while the server computed, in the order raised, `[]` when
 * none was. A JSON answer holds them as its member `warnings`, the
 * MatchClaim table answer as the member `warnings` of its JSON header, a
 * file answer in the response header `Tilie-Warnings`, the list as JSON.
 */

/** One warning the library raised while the server computed an answer. */
export interface ServerWarning {
  /** The warning's class, `UserWarning` for instance. */
  readonly category: string;
  readonly message: string;
}

/** What was asked of the server, named for the user: the call a warning came from. */
export type ServerAction =
  | "measure maps"
  | "flow findings"
  | "flow maps"
  | "MatchClaim table"
  | "MatchClaim provenance"
  | "MatchClaim events"
  | "beliefs"
  | "package export";

/** The response header holding the warnings of a file answer. */
export const WARNINGS_HEADER = "Tilie-Warnings";

function isWarning(value: unknown): value is ServerWarning {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.length === 2 &&
    "category" in value &&
    typeof value.category === "string" &&
    "message" in value &&
    typeof value.message === "string"
  );
}

/**
 * The warnings `value` lists, or `undefined` when it is not a list of
 * objects of exactly the two string members `category` and `message`.
 */
export function warningsOf(value: unknown): readonly ServerWarning[] | undefined {
  if (!Array.isArray(value) || !value.every(isWarning)) return undefined;
  return value.map(({ category, message }) => ({ category, message }));
}

/**
 * The warnings of a file answer, read from its `Tilie-Warnings` header, or
 * `undefined` when the header is missing, is no JSON or not such a list.
 */
export function headerWarningsOf(headers: Headers): readonly ServerWarning[] | undefined {
  const text = headers.get(WARNINGS_HEADER);
  if (text === null) return undefined;
  try {
    return warningsOf(JSON.parse(text));
  } catch {
    return undefined;
  }
}
