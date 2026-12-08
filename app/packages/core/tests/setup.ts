/**
 * Every test file's setup: a store's `dispatch`, `dispatchUnknown` and `edit` deep-freeze each
 * command they are given before the store reads it. The store keeps the
 * values of an accepted command as they were given, so a value given to it
 * must never be changed afterwards; a test that does so throws in strict
 * mode.
 */

import { vi } from "vitest";
import type { MadeCommand } from "../src/workspace/store.ts";

/** Freeze a value deeply, so any later change of it throws in strict mode. */
function frozen<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) frozen(item);
  }
  return value;
}

vi.mock("../src/workspace/store.ts", async (original) => {
  const actual = await original<typeof import("../src/workspace/store.ts")>();
  return {
    ...actual,
    createStore: (...args: Parameters<typeof actual.createStore>) => {
      const store = actual.createStore(...args);
      const { dispatch, dispatchUnknown, edit } = store;
      store.dispatch = (command) => dispatch(frozen(command));
      store.dispatchUnknown = (input) => dispatchUnknown(frozen(input));
      store.edit = (target, commands, kind) =>
        edit(
          target,
          commands.map((command) =>
            typeof command === "function"
              ? (made: readonly MadeCommand[]) => frozen(command(made))
              : frozen(command),
          ),
          kind,
        );
      return store;
    },
  };
});
