/**
 * The autosave kept off the interaction path: a due write waits for an idle
 * moment, and for the end of every press; the cases are derived in
 * `README.md` ("Autosave during gestures and in idle time").
 */

import { DEFAULT_USER, writeWorkspace } from "@timetoalign/tilie-core";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAutosave, recoverWorkspace } from "../src/autosave.ts";
import { startAutosave } from "../src/autosaving.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { fixture } from "./support.ts";

/** The idle callbacks requested and not yet run or cancelled, and the options of every request. */
let idle: Map<number, () => void>;
let idleOptions: (IdleRequestOptions | undefined)[];
let puts: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  puts = vi.spyOn(IDBObjectStore.prototype, "put");
  idle = new Map();
  idleOptions = [];
  let handles = 0;
  vi.stubGlobal("requestIdleCallback", (work: () => void, options?: IdleRequestOptions) => {
    handles += 1;
    idle.set(handles, work);
    idleOptions.push(options);
    return handles;
  });
  vi.stubGlobal("cancelIdleCallback", (handle: number) => {
    idle.delete(handle);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Run every idle callback requested so far, as a browser does once the page is idle. */
function runIdle(): void {
  const due = [...idle.values()];
  idle.clear();
  for (const work of due) work();
}

/** A snapshot of `text` in the file `n.tle.json`. */
function snap(text: string) {
  return { text, name: "n.tle.json" };
}

describe("a due write", () => {
  it("waits for the idle callback, requested with a timeout of 2 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const autosave = createAutosave({ key: "w", delayMs: 100 });
    const made = vi.fn(() => snap("a"));
    autosave.schedule(made);
    vi.advanceTimersByTime(100);
    expect([made.mock.calls.length, idle.size]).toEqual([0, 1]);
    expect(idleOptions).toEqual([{ timeout: 2000 }]);

    runIdle();
    expect(made.mock.calls.length).toBe(1);
    await autosave.flush();
    expect(puts.mock.calls).toEqual([[snap("a"), "w"]]);
  });

  it("is cancelled by a later snapshot, whose delay starts again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const autosave = createAutosave({ key: "w", delayMs: 100 });
    const first = vi.fn(() => snap("first"));
    const second = vi.fn(() => snap("second"));
    autosave.schedule(first);
    vi.advanceTimersByTime(100);
    autosave.schedule(second);
    expect(idle.size).toBe(0);
    vi.advanceTimersByTime(99);
    expect(idle.size).toBe(0);
    vi.advanceTimersByTime(1);
    runIdle();
    await autosave.flush();
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 1]);
    expect(puts.mock.calls).toEqual([[snap("second"), "w"]]);
  });

  it("waits while held and is written at the next idle moment after the release", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const autosave = createAutosave({ key: "w", delayMs: 100 });
    const made = vi.fn(() => snap("a"));
    autosave.schedule(made);
    autosave.hold();
    for (let step = 0; step < 30; step += 1) {
      vi.advanceTimersByTime(100);
      runIdle();
    }
    expect([made.mock.calls.length, idle.size]).toEqual([0, 0]);

    autosave.release();
    expect([made.mock.calls.length, idle.size]).toEqual([0, 1]);
    runIdle();
    await autosave.flush();
    expect(made.mock.calls.length).toBe(1);
    expect(puts.mock.calls).toEqual([[snap("a"), "w"]]);

    // A release with nothing due requests nothing.
    autosave.hold();
    autosave.release();
    expect(idle.size).toBe(0);
  });

  it("is written at once by a flush, held or not", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const autosave = createAutosave({ key: "w", delayMs: 100 });
    autosave.schedule(snap("a"));
    autosave.hold();
    vi.advanceTimersByTime(100);
    runIdle();
    await autosave.flush();
    expect(puts.mock.calls).toEqual([[snap("a"), "w"]]);
  });
});

/** A press of pointer `pointerId`: `type` dispatched on the page, `buttons` pressed. */
function press(type: string, pointerId: number, buttons: number): void {
  document.body.dispatchEvent(
    new PointerEvent(type, { pointerId, buttons, bubbles: true, cancelable: true }),
  );
}

/**
 * An editor's autosave of a session whose added block it has written, then
 * one change of the block it has not: the autosaves the store makes from
 * then on are counted, the clock is faked.
 */
async function editing() {
  const session = new WorkspaceSession({ post: () => undefined, author: () => DEFAULT_USER.name });
  const change = (x: number) =>
    expect(
      session.store.dispatch(
        x === 0
          ? {
              type: "add",
              into: {},
              block: { id: "000000000a", manifest: fixture("bare"), x: 0, y: 0 },
            }
          : { type: "set", changes: [{ target: { block: "000000000a" }, values: { x, y: 0 } }] },
      ),
    ).toBeNull();
  change(0);
  const autosaving = startAutosave(session, {
    slot: "current",
    delayMs: 1000,
    serverFolder: null,
    post: () => undefined,
    ask: async () => null,
  });
  // Started: the change made before is written once the slot is claimed and read.
  await vi.waitFor(async () => {
    await autosaving.flush();
    expect(puts.mock.calls.length).toBe(1);
  });
  puts.mockClear();
  const snapshots = vi.spyOn(session.store, "snapshot");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  change(20);
  /** Advance the clock by 100 ms and let the page be idle. */
  const later = () => {
    vi.advanceTimersByTime(100);
    runIdle();
  };
  const done = async () => {
    await autosaving.flush();
    autosaving.stop();
    session.dispose();
  };
  return { session, autosaving, snapshots, change, later, done };
}

describe("a gesture", () => {
  it("of 30 moves writes nothing before its release and one snapshot after it", async () => {
    const { session, autosaving, snapshots, change, later, done } = await editing();
    press("pointerdown", 1, 1);
    for (let move = 0; move < 30; move += 1) {
      press("pointermove", 1, 1);
      later();
    }
    expect([snapshots.mock.calls.length, puts.mock.calls.length]).toEqual([0, 0]);

    // The release dispatches the gesture's command, as the canvas does.
    press("pointerup", 1, 0);
    change(40);
    for (let step = 0; step < 10; step += 1) later();
    await autosaving.flush();
    expect([snapshots.mock.calls.length, puts.mock.calls.length]).toEqual([1, 1]);
    expect(await recoverWorkspace("current")).toEqual({
      text: writeWorkspace(session.store.snapshot()),
      name: "untitled.tle.json",
    });
    await done();
  });

  it("with a second pointer is held until the last one is released or cancelled", async () => {
    const { autosaving, snapshots, later, done } = await editing();
    press("pointerdown", 1, 1);
    press("pointerdown", 2, 1);
    press("pointerup", 1, 0);
    for (let step = 0; step < 20; step += 1) later();
    expect(snapshots.mock.calls.length).toBe(0);
    press("pointercancel", 2, 0);
    later();
    await autosaving.flush();
    expect([snapshots.mock.calls.length, puts.mock.calls.length]).toEqual([1, 1]);
    await done();
  });

  it("ends with a move without buttons, where the page missed the release", async () => {
    const { autosaving, snapshots, later, done } = await editing();
    press("pointerdown", 1, 1);
    for (let step = 0; step < 20; step += 1) later();
    press("pointermove", 1, 0);
    later();
    await autosaving.flush();
    expect([snapshots.mock.calls.length, puts.mock.calls.length]).toEqual([1, 1]);
    await done();
  });

  it("ends when the window loses the focus", async () => {
    const { autosaving, snapshots, later, done } = await editing();
    press("pointerdown", 1, 1);
    for (let step = 0; step < 20; step += 1) later();
    window.dispatchEvent(new Event("blur"));
    later();
    await autosaving.flush();
    expect([snapshots.mock.calls.length, puts.mock.calls.length]).toEqual([1, 1]);
    await done();
  });

  it("leaves the page's hiding to write the pending snapshot at once", async () => {
    const { snapshots, done } = await editing();
    press("pointerdown", 1, 1);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(snapshots.mock.calls.length).toBe(1);
    await vi.waitFor(() => expect(puts.mock.calls.length).toBe(1));
    await done();
  });

  it("is no longer followed once the autosave stopped", async () => {
    const { snapshots, change, later, done } = await editing();
    await done();
    expect(snapshots.mock.calls.length).toBe(1);
    press("pointerdown", 1, 1);
    change(80);
    for (let step = 0; step < 20; step += 1) later();
    expect([snapshots.mock.calls.length, idle.size]).toEqual([1, 0]);
  });
});
