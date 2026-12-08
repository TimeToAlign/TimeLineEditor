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
    expect(store.dispatchUnknown(command)).toBeNull();
  }
  return store;
}

/** Run generated command sequences from `manifest`, each command dispatched, accepted or refused. */
function runSequences(manifest: Manifest, runs: number): void {
  fc.assert(
    fc.property(sequenceArbitrary, (seeds) => {
      const store = started(manifest);
      for (const seed of seeds) store.dispatchUnknown(commandFor(store.view, BLOCKS, seed));
    }),
    { numRuns: runs, seed: 20261129 },
  );
}

/**
 * The checks and the completions the generated sequences make from each manifest fixture, in
 * that order: fixed by the fixture, the generator and its seed, which make the same sequences
 * every run, and by how often a command checks and completes (`README.md`).
 */
const COUNTS: { readonly [fixture: string]: readonly [checks: number, completions: number] } = {
  "bare.yaml": [25, 28],
  "bundles/bundle_arranged_conflict.yaml": [23, 28],
  "bundles/bundle_arranged_roots.yaml": [26, 30],
  "bundles/bundle_elided_layerit.yaml": [28, 32],
  "bundles/bundle_elisions_stored.yaml": [22, 25],
  "bundles/bundle_free_ids.yaml": [26, 28],
  "bundles/bundle_groupstamp_shared_member.yaml": [23, 28],
  "bundles/bundle_matchstamp_cards.yaml": [29, 35],
  "bundles/bundle_matchstamp_groupstamp.yaml": [29, 35],
  "bundles/bundle_matchstamps.yaml": [23, 28],
  "bundles/bundle_metric_maps.yaml": [22, 25],
  "bundles/bundle_mixed.yaml": [24, 28],
  "bundles/bundle_resources.yaml": [22, 24],
  "bundles/bundle_shared_member.yaml": [24, 29],
  "bundles/bundle_shared_parent.yaml": [23, 28],
  "bundles/bundle_ungrouped.yaml": [22, 26],
  "bundles/corpus_ieee1599.yaml": [26, 30],
  "bundles/corpus_listen_here.yaml": [25, 27],
  "bundles/corpus_matchfile.yaml": [25, 27],
  "bundles/corpus_mpm.yaml": [24, 28],
  "bundles/corpus_parangonada.yaml": [25, 29],
  "bundles/corpus_tilia.yaml": [21, 24],
  "child_flow_control.yaml": [24, 26],
  "child_jumps.yaml": [24, 26],
  "contiguous.yaml": [28, 34],
  "continuous_graphical.yaml": [24, 29],
  "continuous_logical.yaml": [24, 29],
  "continuous_physical.yaml": [24, 29],
  "conversion_maps__maps_quarters.yaml": [28, 32],
  "conversion_maps__maps_samples.yaml": [29, 35],
  "conversion_maps__maps_seconds.yaml": [29, 35],
  "conversion_maps__maps_ticks.yaml": [29, 35],
  "conversion_maps__maps_whole_notes.yaml": [28, 33],
  "corpus_audio_audio.yaml": [27, 33],
  "corpus_midi_score_midi.yaml": [28, 33],
  "corpus_parangonar_parangonada__score_dlt_1.yaml": [27, 33],
  "corpus_score_ms3.yaml": [20, 25],
  "corpus_supra_iiif.yaml": [23, 26],
  "css_pixels.yaml": [24, 29],
  "discrete_graphical.yaml": [24, 29],
  "discrete_logical.yaml": [24, 29],
  "discrete_physical.yaml": [24, 29],
  "flow/da_capo_al_fine.yaml": [24, 27],
  "flow/dal_segno_al_coda.yaml": [22, 25],
  "flow/flow_map_by_hand.yaml": [22, 27],
  "flow/loop.yaml": [24, 27],
  "flow/ossia.yaml": [23, 25],
  "flow/repairs.yaml": [22, 25],
  "flow/repeat_end_and_dal_segno.yaml": [23, 26],
  "flow/sections.yaml": [22, 25],
  "flow/sonata_exposition.yaml": [24, 27],
  "flow/switched_card.yaml": [26, 30],
  "flow/virtual_cards.yaml": [26, 30],
  "flow/volta_passes.yaml": [23, 26],
  "flow_control.yaml": [24, 27],
  "groups/corpus_tilia.yaml": [21, 24],
  "groups/group_child_member.yaml": [23, 28],
  "groups/group_child_member_stamps.yaml": [24, 29],
  "groups/group_elided_inside.yaml": [24, 27],
  "groups/group_elided_members.yaml": [24, 27],
  "groups/group_grandchild.yaml": [26, 32],
  "groups/group_grandchild_parent_on_top.yaml": [26, 32],
  "groups/group_groupstamp.yaml": [28, 31],
  "groups/group_groupstamp_child_member.yaml": [24, 29],
  "groups/group_measure_map.yaml": [28, 31],
  "groups/group_number_types.yaml": [25, 30],
  "groups/group_parent_both.yaml": [24, 29],
  "groups/group_parent_exact.yaml": [23, 28],
  "groups/group_parent_right.yaml": [24, 29],
  "groups/group_parents_mixed.yaml": [25, 29],
  "groups/group_styled.yaml": [25, 30],
  "groups/group_unknown_length.yaml": [23, 25],
  "groups/switched_frame.yaml": [27, 30],
  "groups/virtual_member.yaml": [28, 31],
  "joint_rows.yaml": [26, 32],
  "label_float_rounding.yaml": [25, 28],
  "locked_root.yaml": [23, 25],
  "map.yaml": [28, 32],
  "map_band_order_subset.yaml": [28, 32],
  "map_child_band_order.yaml": [28, 32],
  "map_root_band_order.yaml": [28, 32],
  "map_row_moved.yaml": [24, 30],
  "map_row_siblings.yaml": [23, 27],
  "map_row_subslots.yaml": [23, 29],
  "named_without_id.yaml": [25, 28],
  "negative_offset.yaml": [25, 28],
  "nested.yaml": [23, 28],
  "segment_children.yaml": [20, 24],
  "segment_line.yaml": [19, 23],
  "segment_pages.yaml": [19, 22],
  "segment_pages_accolades.yaml": [18, 22],
  "segment_pages_locked.yaml": [19, 22],
  "segment_pages_mixed.yaml": [19, 23],
  "skeleton_ordinals.yaml": [18, 22],
  "styled__performance.yaml": [24, 26],
  "styled__score.yaml": [20, 25],
  "styled_score_flow_inner.yaml": [20, 25],
  "timestamp_wedge_rotation.yaml": [24, 26],
  "timestamps.yaml": [24, 26],
  "unknown_length.yaml": [24, 26],
  "unknown_length_child.yaml": [25, 27],
  "unknown_length_empty.yaml": [24, 27],
  "unknown_length_locked.yaml": [24, 26],
  "unknown_length_segments.yaml": [26, 32],
  "volta_run.yaml": [26, 29],
  "with_region.yaml": [24, 29],
};

/** The checks and the completions the 3 sequences make from the edition skeleton. */
const SKELETON_COUNTS = [4, 7] as const;

/** Generous for the edition skeleton, whose sequences check a manifest of 5,000 timelines whole. */
const SKELETON_TIMEOUT = 600_000;

describe("every check, against the whole check", () => {
  it("counts the checks and completions of every manifest fixture", () => {
    expect(Object.keys(COUNTS)).toEqual(allFixtures.map(({ name }) => name).sort());
  });

  it.each(allFixtures.map((fixture) => [fixture.name, fixture.text] as const))(
    "agrees from %s",
    { timeout: 120_000 },
    (name, text) => {
      runSequences(loadText(text, name), 10);
      expect(differences).toEqual([]);
      expect(completions).toEqual([]);
      expect([checks, completed]).toEqual(COUNTS[name]);
    },
  );

  it("agrees from the edition skeleton", { timeout: SKELETON_TIMEOUT }, () => {
    runSequences(loadText(skeletonText(), "the skeleton"), 3);
    expect(differences).toEqual([]);
    expect(completions).toEqual([]);
    expect([checks, completed]).toEqual(SKELETON_COUNTS);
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
      store.dispatchUnknown(command);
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
    expect(store.dispatchUnknown(command)).toBeNull();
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
