/**
 * Sharing the parts of a manifest that did not change. Core never changes a
 * manifest in place: a command copies the path to what it changes and
 * shares everything else with the manifest before it. Reading a value into
 * its complete form and canonical order (`completeOrdered`) copies it whole;
 * `shared` gives the parts of the copy that equal the value's their places
 * back, so that every part a command did not change is the same object in
 * the manifest before and after it, and whatever remembers a part by
 * identity (the schema check, the drawing) finds it again.
 */

import { isJsonFloat, keysOf } from "@timetoalign/timetoshare";
import { isJsonObject } from "../json.ts";

/** Whether two values that are no array and no object are the same value, `2.0` never `2`. */
function sameLeaf(left: unknown, right: unknown): boolean {
  if (isJsonFloat(left)) return isJsonFloat(right) && Object.is(left.value, right.value);
  return !isJsonFloat(right) && Object.is(left, right);
}

/** The element's ID where it is an object holding a string `id`. */
function idOf(value: unknown): string | undefined {
  return isJsonObject(value) && typeof value.id === "string" ? value.id : undefined;
}

/**
 * The counterpart of the item at `index` of a list in `previous`: an item
 * with an ID the first item of `previous` with that ID (`byId`, made on
 * first need), any other item the one at its index.
 */
function counterpart(
  item: unknown,
  index: number,
  previous: readonly unknown[],
  byId: { map?: Map<string, unknown> },
): unknown {
  const id = idOf(item);
  const atIndex = previous[index];
  if (id === undefined || idOf(atIndex) === id) return atIndex;
  if (byId.map === undefined) {
    byId.map = new Map();
    for (const candidate of previous) {
      const key = idOf(candidate);
      if (key !== undefined && !byId.map.has(key)) byId.map.set(key, candidate);
    }
  }
  return byId.map.get(id);
}

/**
 * `next`, every part of it equal to its counterpart in `previous` replaced by
 * that counterpart: `previous` itself where the two are equal throughout,
 * else `next` with its equal parts replaced. Two values are equal when they
 * are the same JSON value as `loads` reads it: numbers of the same kind
 * (`2.0` is no `2`), objects with the same keys in the same order and equal
 * members, lists with equal items in the same order. The counterpart of a
 * member is the member of the same key, of a list's item the item of the
 * same ID where it has one, else of the same index. `next` must be a value
 * no one else holds, such as a fresh copy: its parts are replaced in place.
 */
export function shared<T>(next: T, previous: unknown): T {
  return sharedValue(next, previous) as T;
}

function sharedValue(next: unknown, previous: unknown): unknown {
  if (next === previous) return next;
  if (typeof next !== "object" || next === null) return Object.is(next, previous) ? previous : next;
  if (Array.isArray(next)) {
    if (!Array.isArray(previous)) return next;
    const byId = {};
    let same = next.length === previous.length;
    for (let index = 0; index < next.length; index += 1) {
      const item = sharedValue(next[index], counterpart(next[index], index, previous, byId));
      next[index] = item;
      if (!Object.is(item, previous[index])) same = false;
    }
    return same ? previous : next;
  }
  if (isJsonObject(next)) {
    if (!isJsonObject(previous)) return next;
    const keys = keysOf(next);
    const before = keysOf(previous);
    let same = keys.length === before.length;
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index] as string;
      const member = sharedValue(next[key], previous[key]);
      // `next` is a fresh copy no one else holds: its member is replaced in its place, key order kept.
      Reflect.set(next, key, member);
      if (key !== before[index] || !Object.is(member, previous[key])) same = false;
    }
    return same ? previous : next;
  }
  return sameLeaf(next, previous) ? previous : next;
}
