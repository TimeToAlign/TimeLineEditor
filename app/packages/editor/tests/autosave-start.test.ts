/** A refused Web Lock; derived in `README.md` ("Autosave"). */

import { DEFAULT_USER } from "@timetoalign/tilie-core";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recoverWorkspace } from "../src/autosave.ts";
import type { AutosavingOptions } from "../src/autosaving.ts";
import { startAutosave } from "../src/autosaving.ts";
import type { MessageLevel } from "../src/messages.svelte.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { fixture } from "./support.ts";

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function sessionOf(): WorkspaceSession {
  return new WorkspaceSession({ post: () => undefined, author: () => DEFAULT_USER.name });
}

/** Add `bare` as block `000000000a` to `session`'s store. */
function addBlock(session: WorkspaceSession): void {
  expect(
    session.store.dispatch({
      type: "add",
      into: {},
      block: { id: "000000000a", manifest: fixture("bare"), x: 0, y: 0 },
    }),
  ).toBeNull();
}

/** Start autosaving `session` into `current`, with `ask` and `post` given. */
function start(
  session: WorkspaceSession,
  ask: AutosavingOptions["ask"],
  post: AutosavingOptions["post"] = () => undefined,
) {
  return startAutosave(session, { slot: "current", delayMs: 100, serverFolder: null, post, ask });
}

describe("a refused Web Lock", () => {
  it("settles, writes nothing and shows the failure once, as an error", async () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      userAgent: navigator.userAgent,
      locks: { request: () => Promise.reject(new Error("locks refused")) },
    });
    const posted: [MessageLevel, string][] = [];
    const session = sessionOf();
    const autosaving = start(
      session,
      async () => null,
      (level, text) => {
        posted.push([level, text]);
      },
    );
    await vi.waitFor(() => expect(posted.length).toBe(1));
    addBlock(session);
    await autosaving.flush();
    expect(await recoverWorkspace("current")).toBe(null);
    expect(posted).toEqual([
      ["error", "Autosave is not working, so unsaved changes cannot be recovered: locks refused"],
    ]);
    autosaving.stop();
    session.dispose();
  });
});
