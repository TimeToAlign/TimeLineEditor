/**
 * A dialog loaded on demand: one load however many wait on it, a failed load
 * tried again, and an asking action reading a failed load as cancelled with
 * one error message. Derived in `README.md` ("Dialogs loaded on demand").
 */

import { describe, expect, it, vi } from "vitest";
import { OnDemand } from "../src/onDemand.svelte.ts";

/** The dialog's stand-in component and the handle its `bind:this` sets. */
const COMPONENT = { name: "dialog" };
const handle = { ask: () => "answered" as const };

/** A loader whose every call returns a promise the test settles, and the reports it posted. */
function controlled() {
  const settles: {
    resolve: (module: { default: typeof COMPONENT }) => void;
    reject: (error: unknown) => void;
  }[] = [];
  const load = vi.fn(
    () =>
      new Promise<{ default: typeof COMPONENT }>((resolve, reject) => {
        settles.push({ resolve, reject });
      }),
  );
  const reports: string[] = [];
  const dialog = new OnDemand(load, (text) => reports.push(text));
  return { dialog, load, settles, reports };
}

describe("OnDemand", () => {
  it("loads once for concurrent callers and answers at once after that", async () => {
    const { dialog, load, settles, reports } = controlled();
    expect(dialog.component).toBe(null);
    expect(load).toHaveBeenCalledTimes(0);

    const first = dialog.ready();
    const second = dialog.ready();
    expect(load).toHaveBeenCalledTimes(1);
    settles[0]?.resolve({ default: COMPONENT });
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(dialog.component).toBe(COMPONENT);

    expect(await dialog.ready()).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(reports).toEqual([]);
  });

  it("answers false to a failed load and loads again on the next call", async () => {
    const { dialog, load, settles, reports } = controlled();
    const failed = dialog.ready();
    settles[0]?.reject(new Error("offline"));
    expect(await failed).toBe(false);
    expect(dialog.component).toBe(null);
    expect(reports).toEqual(["The dialog could not be loaded: offline"]);

    const again = dialog.ready();
    expect(load).toHaveBeenCalledTimes(2);
    settles[1]?.resolve({ default: COMPONENT });
    expect(await again).toBe(true);
    expect(dialog.component).toBe(COMPONENT);
    expect(reports).toHaveLength(1);
  });
});

describe("an asking action through opened", () => {
  it("reads a failed load as cancelled, with one error message for two waiting actions", async () => {
    const { dialog, settles, reports } = controlled();
    const read = vi.fn(() => handle);
    const ask = async () => (await dialog.opened(read))?.ask() ?? null;

    const asked = [ask(), ask()];
    settles[0]?.reject(new Error("offline"));
    expect(await Promise.all(asked)).toEqual([null, null]);
    expect(reports).toEqual(["The dialog could not be loaded: offline"]);
    expect(read).not.toHaveBeenCalled();
  });

  it("answers the mounted dialog once the load succeeds", async () => {
    const { dialog, settles, reports } = controlled();
    const asked = (async () => (await dialog.opened(() => handle))?.ask() ?? null)();
    settles[0]?.resolve({ default: COMPONENT });
    expect(await asked).toBe("answered");
    expect(reports).toEqual([]);
  });
});
