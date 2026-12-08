import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { LosslessManifest, Validator } from "@timetoalign/timetoshare";
import {
  dumps,
  fileForm,
  isJsonObject,
  JsonFloat,
  loads,
  validate,
  withBareIds,
} from "@timetoalign/timetoshare";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { preview } from "../src/commands/preview.ts";
import { importedManifest } from "../src/commands/timestamps.ts";
import { ErrorCode, isCommandError, isLoadError, problem } from "../src/errors.ts";
import type { Json, PathSegment } from "../src/json.ts";
import { loadManifest, normalizeManifest, readManifestFile } from "../src/manifest/io.ts";
import type { Manifest } from "../src/manifest/types.ts";
import { parsedInteger } from "../src/number/coordinate.ts";
import { toJson } from "../src/values.ts";
import { createIdMinter } from "../src/workspace/ids.ts";
import { createStore } from "../src/workspace/store.ts";
import { createView } from "../src/workspace/view.ts";
import { skeletonText } from "./skeleton.ts";
import { A, allFixtures, fileFormText, fileText, fixtureText, rejections } from "./support.ts";

/** The checks of the validators `createValidator` made, counted. */
const validatorChecks = vi.fn();

vi.mock("@timetoalign/timetoshare", async (original) => {
  const actual = await original<typeof import("@timetoalign/timetoshare")>();
  return {
    ...actual,
    loads: vi.fn(actual.loads),
    validate: vi.fn(actual.validate),
    fileForm: vi.fn(actual.fileForm),
    createValidator: (): Validator => {
      const validator: Validator = actual.createValidator();
      return {
        validate(value: unknown): asserts value is LosslessManifest {
          validatorChecks(value);
          validator.validate(value);
        },
        withFileIds: (value) => validator.withFileIds(value),
      };
    },
  };
});

/**
 * A value's text in which every difference shows: each object's prototype
 * and own keys in their order, each number's kind (`-0`, a bigint, a
 * `JsonFloat`) and each list's length.
 */
function exactText(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") return Object.is(value, -0) ? "-0" : String(value);
  if (typeof value === "bigint") return `${value}n`;
  if (value instanceof JsonFloat) return `float(${exactText(value.value)})`;
  if (Array.isArray(value)) {
    return `[${Array.from({ length: value.length }, (_, at) => exactText(value[at])).join(",")}]`;
  }
  if (typeof value === "object") {
    const marker = Object.getPrototypeOf(value) === null ? "null-prototype" : "";
    const members = Object.entries(value).map(
      ([key, item]) => `${JSON.stringify(key)}:${exactText(item)}`,
    );
    return `${marker}{${members.join(",")}}`;
  }
  return `<${typeof value}>`;
}

/** `toJson` as it was written before it gave back what it was given: a new copy of every object and list. */
function copiedJson(value: unknown, at: readonly PathSegment[]): Json | ReturnType<typeof problem> {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "bigint") return parsedInteger(value);
  if (value instanceof JsonFloat) return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return problem(ErrorCode.nonFiniteNumber, `${value} is not a finite number`, at);
    }
    if (Object.is(value, -0)) return new JsonFloat(-0);
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
      return problem(
        ErrorCode.invalidValue,
        `${value} is beyond 2^53; pass an integer as a bigint`,
        at,
      );
    }
    return value;
  }
  if (Array.isArray(value)) {
    const items: Json[] = [];
    for (const [index, item] of value.entries()) {
      const converted = copiedJson(item, [...at, index]);
      if (isCommandError(converted)) return converted;
      items.push(converted);
    }
    return items;
  }
  if (typeof value === "object") {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      return problem(ErrorCode.invalidValue, "expected a plain JSON object", at);
    }
    const entries: [string, Json][] = [];
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) continue;
      const converted = copiedJson(item, [...at, key]);
      if (isCommandError(converted)) return converted;
      entries.push([key, converted]);
    }
    return Object.fromEntries(entries);
  }
  return problem(ErrorCode.invalidValue, `${typeof value} is not a JSON value`, at);
}

/** Values of every kind `toJson` reads or refuses, nested. */
const anyValue = fc.letrec((tie) => ({
  value: fc.oneof(
    { depthSize: "small" },
    fc.constant(null),
    fc.constant(undefined),
    fc.boolean(),
    fc.string(),
    fc.double(),
    fc.integer(),
    fc.constantFrom(-0, 2 ** 53, -(2 ** 60), Number.NaN, Number.POSITIVE_INFINITY),
    fc.bigInt(),
    fc.double({ noNaN: true, noDefaultInfinity: true }).map((x) => new JsonFloat(x)),
    fc.constantFrom(new Date(0), new Map(), () => 1, Symbol("s")),
    fc.array(tie("value"), { maxLength: 4 }),
    fc.dictionary(fc.string({ maxLength: 3 }), tie("value"), { maxKeys: 4 }),
    fc.dictionary(fc.string({ maxLength: 3 }), tie("value"), {
      maxKeys: 4,
      noNullPrototype: false,
    }),
  ),
})).value;

/**
 * The timeout of a case reading a manifest text several times: the edition skeleton's took 8.2 s
 * at a load average of 19 on 12 cores, beside the other test files (tests/README.md, "A manifest
 * read once").
 */
const READING_TIMEOUT = 30_000;

/** The manifest texts: every fixture and its twin, and the edition skeleton. */
const texts: readonly (readonly [string, string])[] = [
  ...allFixtures.flatMap(({ name, text, twin }) => [
    [name, text] as const,
    [name.replace(/\.yaml$/, ".minimal.yaml"), twin] as const,
  ]),
  ["the skeleton", skeletonText()],
];

describe("toJson gives back what is in JSON form already", () => {
  it("reads every value as the copying reader read it", () => {
    fc.assert(
      fc.property(anyValue, (value) => {
        const read = toJson(value, ["at"]);
        expect(exactText(read)).toBe(exactText(copiedJson(value, ["at"])));
        // Read again, the value it gave is given back itself.
        if (!isCommandError(read)) expect(toJson(read, ["at"])).toBe(read);
      }),
      { numRuns: 2000 },
    );
  });

  it("gives back a value that the copying reader copies unchanged, itself", () => {
    fc.assert(
      fc.property(anyValue, (value) => {
        const copy = copiedJson(value, []);
        if (isCommandError(copy) || exactText(copy) !== exactText(value)) return;
        if (typeof value === "object" && value !== null) {
          const prototypeKept = Array.isArray(value) || Object.getPrototypeOf(value) !== null;
          const nested = JSON.stringify(exactText(value)).includes("null-prototype");
          if (prototypeKept && !nested) expect(toJson(value, [])).toBe(value);
        }
      }),
      { numRuns: 2000 },
    );
  });

  it.each(texts)(
    "gives back the manifest read from %s itself",
    { timeout: READING_TIMEOUT },
    (name, text) => {
      const manifest = loadManifest(text);
      if (isLoadError(manifest)) throw new Error(`${name} is refused`);
      expect(toJson(manifest, [])).toBe(manifest);
    },
  );
});

describe("a manifest is normalized once", () => {
  it.each(texts)(
    "reads the manifest of %s as itself, equal to reading it anew",
    { timeout: READING_TIMEOUT },
    (name, text) => {
      const manifest = loadManifest(text);
      if (isLoadError(manifest)) throw new Error(`${name} is refused`);
      expect(normalizeManifest(manifest)).toBe(manifest);
      // A copy of its top level is a value never read: it is read anew, to the same bytes.
      const anew = normalizeManifest({ ...manifest });
      if (isLoadError(anew)) throw new Error(`${name} is refused when read anew`);
      expect(anew).not.toBe(manifest);
      expect(exactText(anew)).toBe(exactText(manifest));
    },
  );

  it.each(texts)(
    "reads a value of %s once, as itself again",
    { timeout: READING_TIMEOUT },
    (name, text) => {
      const value = withBareIds(loads(text));
      const first = normalizeManifest(value);
      if (isLoadError(first)) throw new Error(`${name} is refused`);
      expect(normalizeManifest(value)).toBe(first);
      expect(normalizeManifest(first)).toBe(first);
      const anew = normalizeManifest({ ...(value as object) });
      expect(exactText(anew)).toBe(exactText(first));
    },
  );

  it.each(rejections.map((rejection) => [rejection.name, rejection] as const))(
    "refuses %s each time as it did",
    (_, { text }) => {
      const value = loads(text);
      const first = normalizeManifest(value);
      expect(exactText(normalizeManifest(value))).toBe(exactText(first));
    },
  );
});

/** The texts of TimeToShare's file-form cases, which differ from the fixtures in their form. */
const formCases = readdirSync(
  path.join(
    path.dirname(fileURLToPath(import.meta.resolve("@timetoalign/timetoshare/package.json"))),
    "fixtures",
    "file_forms",
  ),
).filter((name) => !name.includes(".expected."));

describe("a manifest file is read once", () => {
  const cases: readonly (readonly [string, string])[] = [
    ...texts,
    ...formCases.map((name) => [name, fileFormText(name)] as const),
    ...texts.slice(0, 20).map(([name, text]) => {
      const value = loads(text);
      return [`${name} as RFC 8785 JSON`, fileText(value, { serialization: "jcs" })] as const;
    }),
  ];

  it.each(cases)(
    "reads %s as the manifest and the form read apart",
    { timeout: READING_TIMEOUT },
    (name, text) => {
      const read = readManifestFile(text);
      const manifest = loadManifest(text);
      if (isLoadError(read) || isLoadError(manifest)) throw new Error(`${name} is refused`);
      expect(exactText(read.manifest)).toBe(exactText(manifest));
      expect(read.file).toEqual(fileForm(text));
      const given = readManifestFile(text, loads(text));
      if (isLoadError(given)) throw new Error(`${name} is refused with its value`);
      expect(exactText(given)).toBe(exactText(read));
    },
  );

  it.each(rejections.map((rejection) => [rejection.name, rejection] as const))(
    "reads the rejection case %s as the manifest and the form read apart",
    (_, { text }) => {
      const manifest = loadManifest(text);
      const apart = exactText(
        isLoadError(manifest) ? manifest : { manifest, file: fileForm(text) },
      );
      expect(exactText(readManifestFile(text))).toBe(apart);
      expect(exactText(readManifestFile(text, loads(text)))).toBe(apart);
    },
  );

  it.each(["{", "a: [", "- 1\n-: :", "\t"])(
    "refuses the unreadable text %j as loadManifest does",
    (text) => {
      const refused = loadManifest(text);
      expect(isLoadError(refused)).toBe(true);
      expect(exactText(readManifestFile(text))).toBe(exactText(refused));
      expect(exactText(readManifestFile(text, undefined))).toBe(exactText(refused));
    },
  );
});

describe("an import reads its text once and checks its manifest", () => {
  /**
   * What the editor does on import: the file read with the value a scan read,
   * the manifest given its timestamps where it has no `graphical`, the add
   * previewed (where the block will lie) and dispatched; the calls of
   * TimeToShare's `loads`, `validate` and `fileForm` it makes.
   */
  function imported(text: string): {
    loads: number;
    validate: number;
    validator: number;
    fileForm: number;
  } {
    const value = loads(text);
    vi.mocked(loads).mockClear();
    vi.mocked(validate).mockClear();
    vi.mocked(fileForm).mockClear();
    validatorChecks.mockClear();
    const read = readManifestFile(text, value);
    if (isLoadError(read)) throw new Error("the manifest is refused");
    const manifest: Manifest = importedManifest(read.manifest, createIdMinter());
    const store = createStore({ view: createView(), journal: [], sessions: {} });
    const command = { type: "add", into: {}, block: { id: A, manifest, x: 0, y: 0 } } as const;
    expect(isCommandError(preview(store.view, command))).toBe(false);
    expect(store.dispatchUnknown(command)).toBeNull();
    expect(vi.mocked(fileForm).mock.calls).toEqual([[text, value]]);
    return {
      loads: vi.mocked(loads).mock.calls.length,
      validate: vi.mocked(validate).mock.calls.length,
      validator: validatorChecks.mock.calls.length,
      fileForm: vi.mocked(fileForm).mock.calls.length,
    };
  }

  it("checks a manifest stating its graphical object once", () => {
    const { text } = allFixtures.find(({ name }) => name === "bare.yaml") ?? {};
    if (text === undefined) throw new Error("bare.yaml is a fixture");
    expect(imported(text)).toEqual({ loads: 0, validate: 1, validator: 0, fileForm: 1 });
  });

  it("checks a manifest given its timestamps twice: as read and as given them", () => {
    expect(imported(skeletonText())).toEqual({
      loads: 0,
      validate: 1,
      validator: 1,
      fileForm: 1,
    });
  });
});

describe("a manifest is no refusal", () => {
  const bare = loads(fixtureText("bare.yaml"));
  const held = loadManifest(fixtureText("bare.yaml"));
  if (isLoadError(held) || !isJsonObject(bare)) throw new Error("bare.yaml is refused");

  const cases = [[], ["x"]].flatMap((problems) =>
    (["yaml", "json"] as const).map((serialization) => {
      const value = { ...bare, problems };
      return [
        JSON.stringify(problems),
        serialization,
        problems,
        dumps(value, { serialization }),
      ] as const;
    }),
  );

  it.each(cases)(
    "reads bare.yaml with problems %s as %s as a manifest",
    (_, __, problems, text) => {
      const loaded = loadManifest(text);
      const read = readManifestFile(text);
      const given = readManifestFile(text, loads(text));
      const normalized = normalizeManifest(withBareIds(loads(text)));
      for (const result of [loaded, read, given, normalized])
        expect(isLoadError(result)).toBe(false);
      if (
        isLoadError(loaded) ||
        isLoadError(read) ||
        isLoadError(given) ||
        isLoadError(normalized)
      ) {
        throw new Error("refused");
      }
      expect(exactText(sortedTop(loaded))).toBe(exactText(sortedTop({ ...held, problems })));
      for (const manifest of [read.manifest, given.manifest, normalized]) {
        expect(exactText(sortedTop(manifest))).toBe(exactText(sortedTop(loaded)));
      }
      const store = createStore({ view: createView(), journal: [], sessions: {} });
      const block = { id: A, manifest: loaded, x: 0, y: 0 };
      expect(store.dispatchUnknown({ type: "add", into: {}, block })).toBeNull();
      expect(exactText(Reflect.get(store.view.blocks[A]?.manifest ?? {}, "problems"))).toBe(
        exactText(problems),
      );
    },
  );

  it("still takes a refusal for one", () => {
    expect(isLoadError({ problems: [] })).toBe(true);
    expect(isLoadError(loadManifest("{"))).toBe(true);
    expect(isLoadError(loadManifest("timelines: 1"))).toBe(true);
    expect(isLoadError({ problems: [], timelines: [] })).toBe(false);
    expect(isLoadError({ problems: [], other: 1 })).toBe(false);
    expect(isLoadError({ problems: 1 })).toBe(false);
    expect(isLoadError([])).toBe(false);
  });
});

/** A manifest's top-level members in sorted order, so that where a key was written does not show. */
function sortedTop(manifest: object): object {
  return Object.fromEntries(
    Object.entries(manifest).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}
