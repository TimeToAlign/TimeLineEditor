/**
 * The typed command surface: what `Store.dispatch` takes compiles from the
 * command types, what it refuses at run time is what `dispatchUnknown`
 * refuses. The `@ts-expect-error` lines are checked by `pnpm typecheck`
 * (`tests/tsconfig.json` includes this file); a line that stops being an
 * error fails it.
 */

import { describe, expect, it } from "vitest";
import type { Address } from "../src/workspace/address.ts";
import { A, B, key, storeOf, viewOf } from "./support.ts";

const BLOCK: Address = { block: A };

/** A store holding blocks `A` and `B`, both of `bare.yaml`. */
const twoBlocks = () => storeOf(viewOf([A, "bare.yaml"], [B, "bare.yaml"]));

describe("a property named on Object.prototype", () => {
  // A setter is looked up among the kind's own properties, so a name every
  // object inherits is no property of any target. `__proto__` is given as
  // JSON gives it, an own member, never as an object literal's prototype.
  for (const property of ["constructor", "toString", "hasOwnProperty", "__proto__"]) {
    it(`refuses ${property} on a block as unknown_property at its path`, () => {
      const store = twoBlocks();
      const values = JSON.parse(`{"${property}": 1}`);
      const error = store.dispatchUnknown({ type: "set", changes: [{ target: BLOCK, values }] });
      expect(error).toEqual({
        code: "unknown_property",
        message: `block has no property ${property}`,
        path: [key(BLOCK), property],
      });
    });
  }
});
