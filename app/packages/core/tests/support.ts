/**
 * The manifests the tests read: the fixtures shipped by the installed
 * `@timetoalign/timetoshare` package, read from disk; nothing here writes
 * files or reaches the network.
 */

import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { DumpsOptions, NumberType } from "@timetoalign/timetoshare";
import { dumps, loads, SCHEMA_VERSION, withBareIds, withFileIds } from "@timetoalign/timetoshare";
import { apply } from "../src/commands/apply.ts";
import type { Command } from "../src/commands/types.ts";
import { isCommandError, isLoadError } from "../src/errors.ts";
import type { JsonObject, PathSegment } from "../src/json.ts";
import { canonicalText, compareCodePoints } from "../src/json.ts";
import { addressKey } from "../src/manifest/address.ts";
import { loadManifest } from "../src/manifest/io.ts";
import type { Manifest } from "../src/manifest/types.ts";
import type { Address } from "../src/workspace/address.ts";
import type { Block } from "../src/workspace/blocks.ts";
import { emptyWorkspace } from "../src/workspace/file.ts";
import type { IdMinter } from "../src/workspace/ids.ts";
import { createIdMinter } from "../src/workspace/ids.ts";
import type { Store, StoreOptions } from "../src/workspace/store.ts";
import { createStore } from "../src/workspace/store.ts";
import type { View } from "../src/workspace/view.ts";
import { createView } from "../src/workspace/view.ts";

const packageDir = path.dirname(
  createRequire(import.meta.url).resolve("@timetoalign/timetoshare/package.json"),
);
const fixturesDir = path.join(packageDir, "fixtures");

export interface Fixture {
  readonly name: string;
  readonly text: string;
}

/** The YAML files directly in `dir`, by name. */
function yamlFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".yaml"))
    .sort();
}

/** A fixture with the text of its minimal twin (`<name>.minimal.yaml`). */
export interface FixtureWithTwin extends Fixture {
  readonly twin: string;
}

/** The fixtures directly in `fixtures/<version>/<subdirectory>`, named by their path below `fixtures/<version>/`. */
function fixturesIn(subdirectory = ""): FixtureWithTwin[] {
  const dir = path.join(fixturesDir, SCHEMA_VERSION, subdirectory);
  const read = (name: string) => readFileSync(path.join(dir, name), "utf8");
  return yamlFiles(dir)
    .filter((name) => !name.endsWith(".minimal.yaml"))
    .map((name) => ({
      name: subdirectory === "" ? name : `${subdirectory}/${name}`,
      text: read(name),
      twin: read(name.replace(/\.yaml$/, ".minimal.yaml")),
    }));
}

/** Every manifest fixture of the installed schema version, its own, `groups/…`, `bundles/…` and `flow/…`, each with its twin. */
export const allFixtures: readonly FixtureWithTwin[] = [
  ...fixturesIn(),
  ...fixturesIn("groups"),
  ...fixturesIn("bundles"),
  ...fixturesIn("flow"),
];

/** A text of the schema package's `fixtures/file_forms/`, the cases of a manifest file's form, its line ends kept. */
export function fileFormText(name: string): string {
  return readFileSync(path.join(fixturesDir, "file_forms", name), "utf8");
}

export interface Rejection {
  readonly name: string;
  readonly text: string;
  readonly path: readonly PathSegment[];
  /** A non-finite number the case substitutes at `path`, which JSON cannot carry. */
  readonly nonFinite?: NonFinite;
}

/** The names a rejection case gives a non-finite number, as the schema package's reader knows them. */
export const NON_FINITE = {
  Infinity: Number.POSITIVE_INFINITY,
  NaN: Number.NaN,
  "-Infinity": Number.NEGATIVE_INFINITY,
} as const;
export type NonFinite = keyof typeof NON_FINITE;

function isNonFinite(value: unknown): value is NonFinite {
  return typeof value === "string" && Object.hasOwn(NON_FINITE, value);
}

/**
 * A row of the schema package's acceptance table of own-axis values
 * (`fixtures/acceptances/<version>/numbers.yaml`): a value under a number
 * type, and what every reader reads, or that every reader refuses it.
 */
export interface NumberAcceptance {
  readonly number_type: NumberType;
  readonly value: unknown;
  readonly read?: unknown;
  readonly refused?: "representation";
}

/** Every row of the acceptance table of own-axis values, in its order. */
export const numberAcceptances: readonly NumberAcceptance[] = loads(
  readFileSync(path.join(fixturesDir, "acceptances", SCHEMA_VERSION, "numbers.yaml"), "utf8"),
) as NumberAcceptance[];

/** Every shared rejection case of the installed schema version, its value rendered as text. */
export const rejections: readonly Rejection[] = (() => {
  const dir = path.join(fixturesDir, "rejections", SCHEMA_VERSION);
  return yamlFiles(dir).map((name) => {
    const entry = loads(readFileSync(path.join(dir, name), "utf8")) as JsonObject;
    // The rejected value may be anything; its compact text keeps every
    // value and every array position, which is all a pinned path needs.
    return {
      name,
      text: canonicalText(entry.manifest ?? entry.document),
      path: entry.path as (string | number)[],
      ...(isNonFinite(entry.non_finite) ? { nonFinite: entry.non_finite } : {}),
    };
  });
})();

/** The manifest fixture named by its path below `fixtures/<version>/`, e.g. `groups/group_styled.yaml`. */
export function fixture(name: string): FixtureWithTwin {
  const found = allFixtures.find((item) => item.name === name);
  if (found === undefined) throw new Error(`no manifest fixture ${name}`);
  return found;
}

/** The text of a manifest fixture, in the complete form. */
export function fixtureText(name: string): string {
  return fixture(name).text;
}

/** Load a manifest from its text, failing loudly if it is refused. */
export function loadText(text: string, name = "the manifest"): Manifest {
  const manifest = loadManifest(text);
  if (isLoadError(manifest)) throw new Error(`${name} refused: ${JSON.stringify(manifest)}`);
  return manifest;
}

/** Load a manifest fixture, failing loudly if it is refused. */
export function load(name: string): Manifest {
  return loadText(fixtureText(name), name);
}

/** The one item of `items` that `matches`, failing loudly if there are none or several. */
function theOne<T>(items: readonly T[], matches: (item: T) => boolean, what: string): T {
  const found = items.filter(matches);
  if (found.length !== 1) throw new Error(`${found.length} ${what}, not one`);
  return found[0] as T;
}

/**
 * The ID of the one region named `regionName` in the timeline tree of a
 * manifest fixture: what a test names an element by whose ID the library
 * mints, as the sections it computes ("A", "B", …).
 */
export function regionNamed(name: string, regionName: string): string {
  type Tree = { readonly regions: readonly { id: string; name?: string | null }[] };
  const regions: Tree["regions"][number][] = [];
  const walk = (timeline: Tree & { readonly children: readonly unknown[] }): void => {
    regions.push(...timeline.regions);
    for (const child of timeline.children) walk(child as typeof timeline);
  };
  for (const root of load(name).timelines) walk(root);
  return theOne(regions, (region) => region.name === regionName, `regions ${regionName} in ${name}`)
    .id;
}

/**
 * The ID of the one conversion map of type `type` that a timeline of a
 * manifest fixture holds directly (not one inside another map): what a test
 * names a map by whose ID the library mints, as the record maps of a
 * MeasureMap.
 */
export function conversionMapOf(name: string, type: string): string {
  type Tree = {
    readonly conversion_maps: readonly { id: string; type: string }[];
    readonly children: readonly unknown[];
  };
  const maps: Tree["conversion_maps"][number][] = [];
  const walk = (timeline: Tree): void => {
    maps.push(...timeline.conversion_maps);
    for (const child of timeline.children) walk(child as Tree);
  };
  for (const root of load(name).timelines) walk(root as Tree);
  return theOne(maps, (map) => map.type === type, `${type}s in ${name}`).id;
}

/** The ID of the one group named `groupName` in a manifest fixture: how a test names a group whose ID a loader mints. */
export function groupNamed(name: string, groupName: string): string {
  return theOne(
    load(name).groups,
    (group) => group.name === groupName,
    `groups ${groupName} in ${name}`,
  ).id;
}

/**
 * The ID of the one member of the one group named `groupName` in a manifest
 * fixture: what a test names a group member by whose ID a loader mints.
 */
export function memberOf(name: string, groupName: string): string {
  const group = theOne(
    load(name).groups,
    (item) => item.name === groupName,
    `groups ${groupName} in ${name}`,
  );
  return theOne(group.members, () => true, `members of ${groupName} in ${name}`);
}

/** The ID of the one FlowMap of a manifest fixture under `convention`, a FlowMap the library computes. */
export function flowMapUnder(name: string, convention: string): string {
  return theOne(
    load(name).flow_maps ?? [],
    (flowMap) => flowMap.convention === convention,
    `FlowMaps under ${convention} in ${name}`,
  ).id;
}

/**
 * The value of a manifest fixture's text, losslessly and with its IDs bare,
 * as core holds them, to change before writing it again (`fileText`).
 */
export function manifestValue(name: string): Record<string, unknown> {
  return withBareIds(loads(fixtureText(name)) as Record<string, unknown>);
}

/** The text of a manifest file holding `value`, a manifest with bare IDs: every ID written `#id`. */
export function fileText(value: unknown, options?: DumpsOptions): string {
  return dumps(withFileIds(value), options);
}

/** Freeze a value deeply, so any mutation of it throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
}

export const A = "0000000000";
export const B = "0000000001";
export const C = "0000000002";

/**
 * The address of the element with ID `id` in block `block` (`A` unless
 * given), with the part words `part` when given.
 */
export function at(
  id: string,
  part?: readonly ("start" | "end" | "name" | "label" | "card")[],
  block = A,
): Address {
  return part === undefined ? { block, id } : { block, id, part };
}

/** The first segment of a path or the name in a message for `address`: its address key. */
export function key(address: Address): string {
  return addressKey(address);
}

/**
 * The view a command leaves, failing loudly if it is refused. The IDs of
 * what it creates past its own `ids` are minted by `minter`, a fresh random
 * one by default, as a store mints them: a test reads them from the view,
 * or gives the command `ids` of its own.
 */
export function changed(
  view: View,
  command: Command | object,
  minter: IdMinter = createIdMinter(),
): View {
  const result = apply(view, command, minter);
  if (isCommandError(result)) throw new Error(`${result.code} at ${JSON.stringify(result.path)}`);
  return result;
}

/** The `add` command of a block holding a manifest fixture at (0, 0). */
export function addBlock(id: string, name: string): Command {
  return { type: "add", into: {}, block: { id, manifest: load(name), x: 0, y: 0 } };
}

/** An empty view with one block per `[id, name]` pair of a manifest fixture, added in that order. */
export function viewOf(...blocks: (readonly [string, string])[]): View {
  return blocks.reduce((view, [id, name]) => changed(view, addBlock(id, name)), createView());
}

/**
 * A view with block `A` holding a manifest fixture whose timelines `ids`
 * state `locked: false` before it is read, which reading keeps where no
 * command could lift the lock (a segment line that is a child, a segment or
 * a group member).
 */
export function unlockedView(name: string, ...ids: string[]): View {
  const unlock = (timeline: Record<string, unknown>): Record<string, unknown> => ({
    ...timeline,
    ...(ids.includes(timeline.id as string) ? { locked: false } : {}),
    children: (timeline.children as Record<string, unknown>[]).map(unlock),
  });
  const value = manifestValue(name);
  const manifest = loadText(
    fileText({ ...value, timelines: (value.timelines as Record<string, unknown>[]).map(unlock) }),
    name,
  );
  return changed(createView(), {
    type: "add",
    into: {},
    block: { id: A, manifest, x: 0, y: 0 },
  });
}

export function block(view: View, id = A): Block {
  const found = view.blocks[id];
  if (found === undefined) throw new Error(`block ${id} is missing`);
  return found;
}

/** A clock from 2026-10-11T14:03:12.418Z on, one second later at every call. */
export function testClock(): () => Date {
  let calls = 0;
  return () => new Date(Date.UTC(2026, 9, 11, 14, 3, 12 + calls++, 418));
}

/** The code and path of a refusal, failing loudly if there was none. */
export function refusal(result: unknown): { code: string; path: readonly (string | number)[] } {
  if (!isCommandError(result)) throw new Error("expected a refusal");
  return { code: result.code, path: result.path };
}

/**
 * A store whose journal reproduces `view`: it adds each block of `view`, in
 * index order, with its manifest, placement and places, as `viewOf` does.
 */
export function storeOf(view: View, options: StoreOptions = {}): Store {
  const store = createStore(emptyWorkspace(), options);
  const blocks = Object.values(view.blocks).sort((a, b) => compareCodePoints(a.index, b.index));
  for (const {
    id,
    manifest,
    places,
    x,
    y,
    scale,
    length,
    spacing,
    margin,
    width,
    height,
  } of blocks) {
    const block = { id, manifest, places, x, y, scale, length, spacing, margin, width, height };
    const refused = store.dispatchUnknown({ type: "add", into: {}, block });
    if (refused !== null) throw new Error(`${refused.code} at ${JSON.stringify(refused.path)}`);
  }
  return store;
}
