/**
 * The typed command surface: what `Store.dispatch` takes compiles from the
 * command types, what it refuses at run time is what `dispatchUnknown`
 * refuses. The `@ts-expect-error` lines are checked by `pnpm typecheck`
 * (`tests/tsconfig.json` includes this file); a line that stops being an
 * error fails it.
 */

import { describe, expect, it } from "vitest";
import type { Command } from "../src/commands/types.ts";
import type { Address } from "../src/workspace/address.ts";
import { A, addBlock, B, block, key, refusal, storeOf, viewOf } from "./support.ts";

const BLOCK: Address = { block: A };
const BARE: Address = { block: A, id: "bare" };

/** A store holding blocks `A` and `B`, both of `bare.yaml`. */
const twoBlocks = () => storeOf(viewOf([A, "bare.yaml"], [B, "bare.yaml"]));

describe("the typed command entry", () => {
  it("takes a valid command of each type through dispatch", () => {
    const store = storeOf(viewOf([A, "bare.yaml"]));
    const commands: Command[] = [
      addBlock(B, "bare.yaml"),
      { type: "add", into: BARE, timestamp: { name: "Entry", coordinate: [4, 1] }, ids: ["entry"] },
      { type: "set", changes: [{ target: BLOCK, values: { x: 40, hidden: false } }] },
      { type: "set", changes: [{ target: { block: A, id: "entry" }, values: { name: "Start" } }] },
      { type: "style", select: { element: "timeline" }, set: { "stroke-width": 2 }, blocks: [A] },
      { type: "remove", targets: [{ block: B }] },
    ];
    expect(commands.map((command) => store.dispatch(command))).toEqual(commands.map(() => null));
    const { manifest, x } = block(store.view);
    expect([x, Object.keys(store.view.blocks)]).toEqual([40, [A]]);
    expect(manifest.graphical?.timestamps?.find((stamp) => stamp.id === "entry")?.name).toBe(
      "Start",
    );
    expect(manifest.graphical?.rules).toEqual([
      { select: { element: "timeline" }, set: { "stroke-width": 2 } },
    ]);
  });

  it("refuses at run time what the types refuse to compile", () => {
    const store = twoBlocks();
    const misspelled = store.dispatch({
      type: "set",
      // @ts-expect-error `hiden` is no property of any target.
      changes: [{ target: BLOCK, values: { hiden: true } }],
    });
    const wrongType = store.dispatch({
      type: "set",
      // @ts-expect-error A block's `x` is a number.
      changes: [{ target: BLOCK, values: { x: "1" } }],
    });
    // @ts-expect-error `move` is no command.
    const unknownType = store.dispatch({ type: "move", targets: [BLOCK] });
    // @ts-expect-error `colour` is nothing `add` puts into a target.
    const unknownKind = store.dispatch({ type: "add", into: BARE, colour: { name: "red" } });
    expect([misspelled, wrongType, unknownType, unknownKind].map(refusal)).toEqual([
      { code: "unknown_property", path: [key(BLOCK), "hiden"] },
      { code: "invalid_value", path: [key(BLOCK), "x"] },
      { code: "invalid_command", path: ["type"] },
      { code: "invalid_command", path: ["colour"] },
    ]);
  });

  it("compiles a change mixing the values of two kinds, and refuses it when it applies", () => {
    // An address names its target's kind only once it resolves, so a change's
    // values are any kind's (`SetValues`): this compiles.
    const store = twoBlocks();
    const mixed: Command = {
      type: "set",
      changes: [{ target: BLOCK, values: { x: 1, chunks: ["bare"] } }],
    };
    const error = store.dispatch(mixed);
    expect(error).toEqual({
      code: "wrong_target_kind",
      message: "chunks is a property of flow_map, not of block",
      path: [key(BLOCK), "chunks"],
    });
    expect(block(store.view).x).toBe(0);
  });
});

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
