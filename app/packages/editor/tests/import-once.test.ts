/** Each file read once on import; the cases are derived in `README.md` ("Opening folders and packages", item 13). */

import { DEFAULT_USER } from "@timetoalign/tilie-core";
import type { LosslessManifest, Validator } from "@timetoalign/timetoshare";
import { fontMetrics, loads, validate } from "@timetoalign/timetoshare";
import { describe, expect, it, vi } from "vitest";
import { skeletonText } from "../../core/tests/skeleton.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { fixtureText } from "./support.ts";

/** The checks of the validators `createValidator` made, counted. */
const validatorChecks = vi.fn();

vi.mock("@timetoalign/timetoshare", async (original) => {
  const actual = await original<typeof import("@timetoalign/timetoshare")>();
  return {
    ...actual,
    loads: vi.fn(actual.loads),
    validate: vi.fn(actual.validate),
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

const canvas = {
  visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
  focus: () => undefined,
};

/** The calls of `loads`, `validate` and the validator's `validate` that Import manifest… makes of the file `name` holding `text`, and the blocks it adds. */
async function imported(name: string, text: string) {
  const session = new WorkspaceSession({
    post: () => undefined,
    author: () => DEFAULT_USER.name,
    matchClaims: null,
    askTables: null,
    computes: () => true,
  });
  vi.mocked(loads).mockClear();
  vi.mocked(validate).mockClear();
  validatorChecks.mockClear();
  const choice = await session.importer.scan([], [new File([text], name)]);
  const blocks = await session.importer.importChosen(
    choice,
    new Set(choice.loose),
    canvas,
    fontMetrics,
  );
  return {
    loads: vi.mocked(loads).mock.calls.length,
    validate: vi.mocked(validate).mock.calls.length,
    validator: validatorChecks.mock.calls.length,
    blocks: blocks.length,
  };
}

/** An import of the edition skeleton took 12.0 s at a load average of 19 on 12 cores (README, item 13). */
const IMPORT_TIMEOUT = 30_000;

describe("an import", () => {
  it("reads a file stating its graphical object once and checks it once", async () => {
    expect(await imported("bare.yaml", fixtureText("bare"))).toEqual({
      loads: 1,
      validate: 1,
      validator: 0,
      blocks: 1,
    });
  });

  it("reads a file stating none once and checks it as read and as given its timestamps", {
    timeout: IMPORT_TIMEOUT,
  }, async () => {
    expect(await imported("skeleton.tts.json", skeletonText())).toEqual({
      loads: 1,
      validate: 1,
      validator: 1,
      blocks: 1,
    });
  });
});
