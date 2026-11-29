import type {
  CompleteManifest,
  Completer,
  LosslessManifest,
  Validator,
} from "@timetoalign/timetoshare";
import { JsonFloat, keysOf, loads, withBareIds } from "@timetoalign/timetoshare";
import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isLoadError } from "../src/errors.ts";
import { isJsonObject } from "../src/json.ts";
import { completeOrdered, loadManifest } from "../src/manifest/io.ts";
import type { Manifest, TimelineManifest } from "../src/manifest/types.ts";
import { createIdMinter } from "../src/workspace/ids.ts";
import type { Store } from "../src/workspace/store.ts";
import { createStore } from "../src/workspace/store.ts";
import { createView } from "../src/workspace/view.ts";
import { commandFor, sequenceArbitrary } from "./generate.ts";
import { skeletonPages, skeletonText } from "./skeleton.ts";
import {
  A,
  addBlock,
  allFixtures,
  B,
  load,
  loadText,
  NON_FINITE,
  rejections,
  testClock,
} from "./support.ts";

/** What a check gave: acceptance, or the error's class, code, path and message. */
type Outcome = string;

/** The outcomes of one check that differed: the validator's, then `validate`'s. */
const differences: [Outcome, Outcome][] = [];
let checks = 0;

/** The outcomes of one completion that differed: the completer's, then the oracle's. */
const completions: [Outcome, Outcome][] = [];
let completed = 0;

vi.mock("@timetoalign/timetoshare", async (original) => {
  const actual = await original<typeof import("@timetoalign/timetoshare")>();
  const outcome = (check: () => void): Outcome => {
    try {
      check();
      return "accepted";
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      const { code, path, detail } = error as Error & Record<string, unknown>;
      return JSON.stringify([error.name, code, path, detail, error.message]);
    }
  };
  return {
    ...actual,
    createValidator: (): Validator => {
      const validator: Validator = actual.createValidator();
      return {
        validate(value: unknown): asserts value is LosslessManifest {
          checks += 1;
          const remembered = outcome(() => validator.validate(value));
          const whole = outcome(() => actual.validate(value));
          if (remembered !== whole) differences.push([remembered, whole]);
          validator.validate(value);
        },
        withFileIds: (value) => validator.withFileIds(value),
      };
    },
    createCompleter: (): Completer => {
      const completer: Completer = actual.createCompleter();
      const read = (complete: () => unknown): Outcome => {
        try {
          return exactText(complete());
        } catch (error) {
          if (!(error instanceof TypeError)) throw error;
          return `TypeError: ${error.message}`;
        }
      };
      function counted(value: LosslessManifest): CompleteManifest;
      function counted<T>(value: T): T;
      function counted(value: unknown): unknown {
        completed += 1;
        const remembered = read(() => completer.completeOrdered(value));
        const whole = read(() => actual.canonicalOrder(actual.complete(value)));
        if (remembered !== whole) completions.push([remembered, whole]);
        return completer.completeOrdered(value);
      }
      return { completeOrdered: counted };
    },
  };
});

beforeEach(() => {
  differences.length = 0;
  checks = 0;
  completions.length = 0;
  completed = 0;
});

const BLOCKS = [A, B];

/** A store holding block `A` with the manifest of `text` and block `B` with `bare.yaml`. */
function started(manifest: Manifest): Store {
  const store = createStore(
    { view: createView(), journal: [], sessions: {} },
    { clock: testClock(), minter: createIdMinter({ seed: 20261129n }) },
  );
  const add = { type: "add", into: {}, block: { id: A, manifest, x: 0, y: 0 } };
  for (const command of [add, addBlock(B, "bare.yaml")]) {
    expect(store.dispatch(command)).toBeNull();
  }
  return store;
}

/** Run generated command sequences from `manifest`, each command dispatched, accepted or refused. */
function runSequences(manifest: Manifest, runs: number): void {
  fc.assert(
    fc.property(sequenceArbitrary, (seeds) => {
      const store = started(manifest);
      for (const seed of seeds) store.dispatch(commandFor(store.view, BLOCKS, seed));
    }),
    { numRuns: runs, seed: 20261129 },
  );
}

/** Generous for the edition skeleton, whose sequences check a manifest of 5,000 timelines whole. */
const SKELETON_TIMEOUT = 600_000;

describe("every check, against the whole check", () => {
  it.each(allFixtures.map((fixture) => [fixture.name, fixture.text] as const))(
    "agrees from %s",
    { timeout: 120_000 },
    (name, text) => {
      runSequences(loadText(text, name), 10);
      expect(differences).toEqual([]);
      expect(checks).toBeGreaterThan(10);
      expect(completions).toEqual([]);
      expect(completed).toBeGreaterThan(0);
    },
  );

  it("agrees from the edition skeleton", { timeout: SKELETON_TIMEOUT }, () => {
    runSequences(loadText(skeletonText(), "the skeleton"), 3);
    expect(differences).toEqual([]);
    expect(checks).toBeGreaterThan(3);
    expect(completions).toEqual([]);
    expect(completed).toBeGreaterThan(0);
  });
});

/** A rejection case's value, the non-finite number it names put at its path. */
function rejectedValue(rejection: (typeof rejections)[number]): unknown {
  const value = loads(rejection.text);
  if (rejection.nonFinite === undefined) return value;
  let owner: unknown = value;
  const [last, ...above] = [...rejection.path].reverse();
  for (const segment of above.reverse()) {
    owner = typeof owner === "object" && owner !== null ? Reflect.get(owner, segment) : undefined;
  }
  if (typeof owner !== "object" || owner === null || last === undefined) {
    throw new Error(`${rejection.name}: nothing at its path`);
  }
  Reflect.set(owner, last, NON_FINITE[rejection.nonFinite]);
  return value;
}

/** The value with bare IDs where its IDs read so, else as read. */
function bareWherePossible(value: unknown): unknown {
  try {
    return withBareIds(value);
  } catch {
    return value;
  }
}

describe("a rejected manifest put in a block", () => {
  it.each(rejections.map((rejection) => [rejection.name, rejection] as const))(
    "agrees on %s",
    (_name, rejection) => {
      const store = started(load("bare.yaml"));
      const manifest = bareWherePossible(rejectedValue(rejection));
      const command = { type: "set", changes: [{ target: { block: A }, values: { manifest } }] };
      store.dispatch(command);
      expect(differences).toEqual([]);
      expect(completions).toEqual([]);
    },
  );
});

/** A value's text in which every difference shows: each object's keys in their order, each number's kind. */
function exactText(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") return Object.is(value, -0) ? "-0" : String(value);
  if (typeof value === "bigint") return `${value}n`;
  if (value instanceof JsonFloat) return `float(${exactText(value.value)})`;
  if (Array.isArray(value)) return `[${value.map(exactText).join(",")}]`;
  if (isJsonObject(value)) {
    const members = keysOf(value).map((key) => `${JSON.stringify(key)}:${exactText(value[key])}`);
    return `{${members.join(",")}}`;
  }
  return `<${typeof value}>`;
}

describe("parts read once", () => {
  it("keeps every part of the skeleton a name set did not reach", { timeout: 120_000 }, () => {
    const store = started(loadText(skeletonText(), "the skeleton"));
    const before = store.view.blocks[A]?.manifest;
    if (before === undefined) throw new Error("block A holds the skeleton");
    const page = skeletonPages()[20] ?? "";
    const command = {
      type: "set",
      changes: [{ target: { block: A, id: page }, values: { name: "Renamed" } }],
    };
    expect(store.dispatch(command)).toBeNull();
    const after = store.view.blocks[A]?.manifest;
    if (after === undefined) throw new Error("block A holds the skeleton");
    const [rootBefore] = before.timelines;
    const [rootAfter] = after.timelines;
    if (rootBefore === undefined || rootAfter === undefined) throw new Error("a root");
    expect(rootAfter).not.toBe(rootBefore);
    const holds = (part: TimelineManifest) => part.children.some((child) => child.id === page);
    rootAfter.children.forEach((part, index) => {
      const earlier = rootBefore.children[index];
      if (holds(part)) {
        expect(part).not.toBe(earlier);
        part.children.forEach((child, at) => {
          const was = earlier?.children[at];
          if (child.id !== page) expect(child).toBe(was);
          else {
            expect(child).not.toBe(was);
            expect(child.name).toBe("Renamed");
            for (const key of keysOf(child)) {
              if (key !== "name")
                expect(child[key as keyof typeof child]).toBe(was?.[key as keyof typeof child]);
            }
          }
        });
      } else expect(part).toBe(earlier);
    });
    expect(rootAfter.regions).toBe(rootBefore.regions);
    expect(rootAfter.flow_control).toBe(rootBefore.flow_control);
    expect(completeOrdered(after)).toBe(after);
    expect(differences).toEqual([]);
  });

  it("completes a manifest core holds as itself", () => {
    for (const fixture of allFixtures) {
      const manifest = loadManifest(fixture.text);
      if (isLoadError(manifest)) throw new Error(`${fixture.name} is refused`);
      expect(completeOrdered(manifest)).toBe(manifest);
    }
  });
});
