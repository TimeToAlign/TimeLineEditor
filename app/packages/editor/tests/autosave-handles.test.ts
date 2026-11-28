/** Where a snapshot's file lies, kept in IndexedDB; the cases are derived in `README.md` ("Autosave"). */

import { DEFAULT_USER } from "@timetoalign/tilie-core";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAutosave, recoverWorkspace } from "../src/autosave.ts";
import { startAutosave } from "../src/autosaving.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { fixture } from "./support.ts";

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A file handle as IndexedDB can store one: data only. */
const STORABLE = { kind: "file", name: "w.tle.json" } as unknown as FileSystemFileHandle;
/** A handle IndexedDB cannot store: it holds a function. */
const UNSTORABLE = {
  kind: "file",
  name: "w.tle.json",
  getFile: () => undefined,
} as unknown as FileSystemFileHandle;

describe("a snapshot's handle", () => {
  it("is recovered with the snapshot", async () => {
    const autosave = createAutosave({ key: "w", delayMs: 100 });
    autosave.schedule({ text: "one", name: "w.tle.json", handle: STORABLE });
    await autosave.flush();
    expect(await recoverWorkspace("w")).toEqual({
      text: "one",
      name: "w.tle.json",
      handle: STORABLE,
    });
  });

  it("is left out where IndexedDB cannot store it", async () => {
    const autosave = createAutosave({ key: "w", delayMs: 100 });
    autosave.schedule({ text: "one", name: "w.tle.json", handle: UNSTORABLE });
    await autosave.flush();
    expect(await recoverWorkspace("w")).toEqual({ text: "one", name: "w.tle.json" });
  });

  it("is written by the editor's autosave beside the workspace's text", async () => {
    const session = new WorkspaceSession({
      post: () => undefined,
      author: () => DEFAULT_USER.name,
    });
    session.handle = STORABLE;
    const autosaving = startAutosave(session, {
      slot: "current",
      delayMs: 100,
      serverFolder: null,
      post: () => undefined,
      ask: async () => null,
    });
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).toBe(null));
    expect(
      session.store.dispatch({
        type: "add",
        into: {},
        block: { id: "000000000a", manifest: fixture("bare"), x: 0, y: 0 },
      }),
    ).toBeNull();
    await vi.waitFor(async () => {
      await autosaving.flush();
      expect((await recoverWorkspace("current"))?.handle).toEqual(STORABLE);
    });
    autosaving.stop();
    session.dispose();
  });
});

describe("a snapshot's path on the server", () => {
  it("is recovered with the snapshot", async () => {
    const autosave = createAutosave({ key: "w", delayMs: 100 });
    autosave.schedule({
      text: "one",
      name: "w.tle.json",
      path: "work/w.tle.json",
      folder: "LayerIt",
    });
    await autosave.flush();
    expect(await recoverWorkspace("w")).toEqual({
      text: "one",
      name: "w.tle.json",
      path: "work/w.tle.json",
      folder: "LayerIt",
    });
  });

  /** What the editor's autosave, started with the run's server folder `serverFolder`, writes of a workspace with a path. */
  async function written(serverFolder: string | null) {
    const session = new WorkspaceSession({
      post: () => undefined,
      author: () => DEFAULT_USER.name,
    });
    session.path = "work/w.tle.json";
    const autosaving = startAutosave(session, {
      slot: "current",
      delayMs: 100,
      serverFolder,
      post: () => undefined,
      ask: async () => null,
    });
    await vi.waitFor(async () => expect(await recoverWorkspace("current")).toBe(null));
    expect(
      session.store.dispatch({
        type: "add",
        into: {},
        block: { id: "000000000a", manifest: fixture("bare"), x: 0, y: 0 },
      }),
    ).toBeNull();
    const snapshot = await vi.waitFor(async () => {
      await autosaving.flush();
      const recovered = await recoverWorkspace("current");
      if (recovered === null) throw new Error("nothing is written yet");
      return recovered;
    });
    autosaving.stop();
    session.dispose();
    return { path: snapshot.path, folder: snapshot.folder };
  }

  it("is written by the editor's autosave beside the workspace's text, with the server's folder", async () => {
    expect(await written("LayerIt")).toEqual({ path: "work/w.tle.json", folder: "LayerIt" });
  });

  it("is not written in a run on no server folder", async () => {
    expect(await written(null)).toEqual({ path: undefined, folder: undefined });
  });

  /** The path a session restores the slot `current` holding `kept` with, in a run on `serverFolder`. */
  async function restored(
    kept: { path?: string; folder?: string },
    serverFolder: string | null,
  ): Promise<string | null> {
    const source = new WorkspaceSession({ post: () => undefined, author: () => DEFAULT_USER.name });
    expect(
      source.store.dispatch({
        type: "add",
        into: {},
        block: { id: "000000000a", manifest: fixture("bare"), x: 0, y: 0 },
      }),
    ).toBeNull();
    const autosave = createAutosave({ key: "current", delayMs: 100 });
    autosave.schedule({ text: source.text(), name: "w.tle.json", ...kept });
    await autosave.flush();
    const session = new WorkspaceSession({
      post: () => undefined,
      author: () => DEFAULT_USER.name,
    });
    let replaced = false;
    session.listen(() => {
      replaced = true;
    });
    const autosaving = startAutosave(session, {
      slot: "current",
      delayMs: 100,
      serverFolder,
      post: () => undefined,
      // The first answer offered is Restore.
      ask: async (_question, answers) => answers[0] ?? null,
    });
    await vi.waitFor(() => expect(replaced).toBe(true));
    autosaving.stop();
    const { path } = session;
    session.dispose();
    source.dispose();
    return path;
  }

  it("is restored only in a run on a server folder of the name it was saved with", async () => {
    const kept = { path: "w.tle.json", folder: "LayerIt" };
    expect(await restored(kept, "LayerIt")).toBe("w.tle.json");
    expect(await restored(kept, "Other")).toBe(null);
    expect(await restored(kept, null)).toBe(null);
    expect(await restored({ path: "w.tle.json" }, "LayerIt")).toBe(null);
  });
});
