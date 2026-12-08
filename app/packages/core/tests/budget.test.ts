import { writeFileSync } from "node:fs";
import { dumps, loads } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import { preview } from "../src/commands/preview.ts";
import { importedManifest } from "../src/commands/timestamps.ts";
import { isCommandError, isLoadError } from "../src/errors.ts";
import { addressKey } from "../src/manifest/address.ts";
import { readManifestFile, schemaProblems } from "../src/manifest/io.ts";
import type { ConversionMap } from "../src/manifest/types.ts";
import { compileMap } from "../src/maps/compile.ts";
import { Rational } from "../src/number/rational.ts";
import type { Address } from "../src/workspace/address.ts";
import { readWorkspace, writeWorkspace } from "../src/workspace/file.ts";
import type { Store } from "../src/workspace/store.ts";
import { createStore } from "../src/workspace/store.ts";
import { createView } from "../src/workspace/view.ts";
import { SKELETON_ROOT, skeletonPages, skeletonText } from "./skeleton.ts";
import { allFixtures, loadText, testClock } from "./support.ts";

/** A store of `blocks` blocks (the fixtures of one root in turn) whose journal holds `entries` entries. */
function generated(blocks: number, entries: number): Store {
  const store = createStore(
    { view: createView(), journal: [], sessions: {} },
    { clock: testClock() },
  );
  const manifests = allFixtures
    .filter((fixture) => !fixture.name.includes("/"))
    .map((fixture) => loadText(fixture.text, fixture.name));
  const id = (n: number) => n.toString(36).padStart(10, "0");
  for (let n = 0; n < blocks; n += 1) {
    const manifest = manifests[n % manifests.length];
    const block = { id: id(n), manifest, x: (n % 20) * 480, y: Math.floor(n / 20) * 160 };
    expect(store.dispatchUnknown({ type: "add", into: {}, block })).toBeNull();
  }
  for (let n = blocks; n < entries; n += 1) {
    const move = { target: { block: id(n % blocks) }, values: { x: n * 8, y: n * 4 } };
    expect(store.dispatchUnknown({ type: "set", changes: [move] })).toBeNull();
  }
  return store;
}

/**
 * The shortest duration of `run` in milliseconds over 5 runs after one
 * warm-up run: the cost of the code, not of whatever else the machine runs.
 */
function fastest(run: () => void): number {
  run();
  const times: number[] = [];
  for (let n = 0; n < 5; n += 1) {
    const start = performance.now();
    run();
    times.push(performance.now() - start);
  }
  return Math.min(...times);
}

function measure(blocks: number, entries: number) {
  const store = generated(blocks, entries);
  const workspace = store.snapshot();
  const text = writeWorkspace(workspace);
  let moves = 0;
  return {
    megabytes: new TextEncoder().encode(text).length / 1e6,
    read: fastest(() => {
      if (isLoadError(readWorkspace(text))) throw new Error("the generated workspace is refused");
    }),
    write: fastest(() => writeWorkspace(workspace)),

    dispatch: fastest(() => {
      moves += 1;
      store.dispatchUnknown({
        type: "set",
        changes: [{ target: { block: "0000000000" }, values: { x: moves, y: 0 } }],
      });
    }),
  };
}

/** The budgets of reading the edition skeleton's file, in milliseconds. */
const SKELETON_READ_MS = { json: 1800, yaml: 4000 } as const;

/** The budget of importing the edition skeleton's file, in milliseconds. */
const SKELETON_IMPORT_MS = 4500;

/**
 * The budgets of one command on the edition skeleton, in milliseconds: its settling, and the
 * schema check of a manifest one change apart from the one checked before. A page's name set
 * settles in 22 to 28 ms (load average 4 to 6 on 12 cores), its completion and canonical order
 * reading only the page and the timelines above it, and is checked in 6 to 7.5 ms; the budgets
 * are about 2.25 and 2.5 times the shortest (`README.md`).
 */
const SKELETON_COMMAND_MS = { settle: 50, check: 15 } as const;

/** The budget of 10^5 address keys, in milliseconds. */
const ADDRESS_KEYS_MS = 120;

describe("budgets", () => {
  it("opens 300 blocks with 1,000 entries within 300 ms, saves them within 250 ms, a command within 1 ms", () => {
    const { read, write, dispatch } = measure(300, 1000);
    // Opening validates every block's manifest through TimeToShare. Its 0.2.0 manifests gained
    // `resources`, named MatchStamps, provenance beliefs and a context of 35 terms, which every
    // manifest carries and every check reads: about 260 ms where 235 ms were measured before,
    // so the budget is that figure with the anchor index's margin of about 15 %.
    expect.soft(read, `readWorkspace took ${read} ms`).toBeLessThanOrEqual(300);
    expect.soft(write, `writeWorkspace took ${write} ms`).toBeLessThanOrEqual(250);
    expect.soft(dispatch, `dispatch took ${dispatch} ms`).toBeLessThanOrEqual(1);
  });

  it("measures opening and verifying 300 blocks with 1,000 entries", { timeout: 60_000 }, () => {
    const text = writeWorkspace(generated(300, 1000).snapshot());
    const open = fastest(() => {
      const read = readWorkspace(text);
      if (isLoadError(read)) throw new Error("the generated workspace is refused");
      createStore(read);
    });
    // Measured and reported, not yet held to a budget.
    console.info(`readWorkspace and createStore took ${open} ms`);
  });

  it("evaluates a PiecewiseMap of 10^5 breaks 1,000 times within 50 ms", () => {
    const breaks = 100_000;
    const map: ConversionMap = {
      type: "PiecewiseMap",
      id: "pieces",
      name: null,
      source_unit: "quarters",
      target_unit: "seconds",
      breaks: [0, 1, ...Array.from({ length: breaks - 2 }, (_, n) => n + 2)],
      maps: Array.from({ length: breaks - 1 }, (_, n) => ({
        type: "LinearMap",
        id: `piece_${n}`,
        name: null,
        source_unit: "quarters",
        target_unit: "seconds",
        scalar: [n + 1, 7],
        offset: [-n, 3],
      })),
    };
    const evaluator = compileMap(map, {});
    const positions = Array.from({ length: 1000 }, (_, n) =>
      Rational.fromParts(BigInt(n * 299_969 + 1), 3000n),
    );
    const evaluations = fastest(() => {
      for (const position of positions) {
        if (evaluator.evaluate(position) === undefined) throw new Error("outside the map");
      }
    });
    expect(evaluations, `1,000 evaluations took ${evaluations} ms`).toBeLessThanOrEqual(50);
  });

  it(`writes 10^5 address keys within ${ADDRESS_KEYS_MS} ms`, () => {
    // The addresses a drawing of the edition skeleton keys: each page's line, its card, its
    // name and one band, in the skeleton's block, its IDs' lengths; 10^5 of them in turn.
    const kinds = (id: string): Address[] => [
      { block: "0000000000", id },
      { block: "0000000000", id, part: ["card"] },
      { block: "0000000000", id, part: ["name"] },
      { block: "0000000000", id, facet: "regions" as const },
    ];
    const pool = skeletonPages().flatMap(kinds);
    const addresses = Array.from(
      { length: 100_000 },
      (_, n) => pool[n % pool.length] ?? { block: "0000000000", id: SKELETON_ROOT },
    );
    let length = 0;
    const keys = fastest(() => {
      length = 0;
      for (const address of addresses) length += addressKey(address).length;
    });
    console.info(`10^5 address keys took ${keys.toFixed(2)} ms (${length} characters)`);
    expect(keys, `10^5 address keys took ${keys} ms`).toBeLessThanOrEqual(ADDRESS_KEYS_MS);
  });

  it(`reads the edition skeleton's file within ${SKELETON_READ_MS.json} ms as JSON and ${SKELETON_READ_MS.yaml} ms as YAML, and imports it within ${SKELETON_IMPORT_MS} ms`, () => {
    const json = skeletonText();
    const yaml = dumps(loads(json));
    const read = (text: string) => {
      const file = readManifestFile(text);
      if (isLoadError(file)) throw new Error("the skeleton is refused");
      return file;
    };
    const asJson = fastest(() => read(json));
    const asYaml = fastest(() => read(yaml));
    // An import as the editor makes it: the file read with the value read for its label, the
    // roots given their timestamps, the add previewed where it will lie and dispatched.
    const imported = fastest(() => {
      const { manifest } = read(json);
      const store = createStore({ view: createView(), journal: [], sessions: {} });
      const block = { id: "0000000000", manifest: importedManifest(manifest), x: 0, y: 0 };
      const command = { type: "add", into: {}, block } as const;
      if (isCommandError(preview(store.view, command))) throw new Error("the add is refused");
      if (store.dispatchUnknown(command) !== null) throw new Error("the add is refused");
    });
    console.info(
      `the skeleton's file read in ${asJson.toFixed(1)} ms as JSON (${json.length} characters), ${asYaml.toFixed(1)} ms as YAML (${yaml.length}); imported in ${imported.toFixed(1)} ms`,
    );
    expect.soft(asJson, `read as JSON in ${asJson} ms`).toBeLessThanOrEqual(SKELETON_READ_MS.json);
    expect.soft(asYaml, `read as YAML in ${asYaml} ms`).toBeLessThanOrEqual(SKELETON_READ_MS.yaml);
    expect.soft(imported, `imported in ${imported} ms`).toBeLessThanOrEqual(SKELETON_IMPORT_MS);
  }, 120_000);

  it(`settles a command on the edition skeleton within ${SKELETON_COMMAND_MS.settle} ms, its schema check within ${SKELETON_COMMAND_MS.check} ms`, () => {
    // The skeleton imported as the editor imports it, then a page's name set, again and again:
    // the command and its settling, the schema check of the manifest it leaves included.
    const read = readManifestFile(skeletonText());
    if (isLoadError(read)) throw new Error("the skeleton is refused");
    const store = createStore({ view: createView(), journal: [], sessions: {} });
    const block = { id: "0000000000", manifest: importedManifest(read.manifest), x: 0, y: 0 };
    expect(store.dispatchUnknown({ type: "add", into: {}, block })).toBeNull();
    const page = skeletonPages()[40] ?? SKELETON_ROOT;
    let names = 0;
    const settle = fastest(() => {
      names += 1;
      const target = { block: block.id, id: page };
      const command = { type: "set", changes: [{ target, values: { name: `Page ${names}` } }] };
      if (store.dispatchUnknown(command) !== null) throw new Error("the name is refused");
    });
    // The check alone: the manifest the store holds with one page renamed, its other parts its own.
    const check = fastest(() => {
      names += 1;
      const manifest = store.view.blocks[block.id]?.manifest;
      const [root] = manifest?.timelines ?? [];
      if (manifest === undefined || root === undefined) throw new Error("the skeleton is held");
      const parts = root.children.map((part) =>
        part.children.some((child) => child.id === page)
          ? {
              ...part,
              children: part.children.map((child) =>
                child.id === page ? { ...child, name: `Page ${names}` } : child,
              ),
            }
          : part,
      );
      const changed = { ...manifest, timelines: [{ ...root, children: parts }] };
      if (schemaProblems(changed).length > 0) throw new Error("the renamed skeleton is refused");
    });
    console.info(
      `a command on the skeleton settled in ${settle.toFixed(1)} ms, its schema check ${check.toFixed(2)} ms`,
    );
    expect.soft(settle, `settled in ${settle} ms`).toBeLessThanOrEqual(SKELETON_COMMAND_MS.settle);
    expect.soft(check, `checked in ${check} ms`).toBeLessThanOrEqual(SKELETON_COMMAND_MS.check);
  }, 120_000);

  const output = process.env.TILIE_MEASURE;
  it.runIf(output !== undefined)(
    "measures 300 and 10,000 blocks into a file",
    () => {
      const figures = { 300: measure(300, 1000), 10000: measure(10000, 10000) };
      writeFileSync(output as string, `${JSON.stringify(figures, null, 2)}\n`);
    },
    1_200_000,
  );
});
