/** When the autosave's restore question is settled, and a refused lock; derived in `README.md` ("Autosave"). */

import type { View } from "@timetoalign/tilie-core";
import { DEFAULT_USER, isLoadError, readWorkspace } from "@timetoalign/tilie-core";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAutosave, recoverWorkspace } from "../src/autosave.ts";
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

/** Keep a workspace of one block in the slot `current`; its view. */
async function keepRecoverable(): Promise<View> {
  const source = sessionOf();
  addBlock(source);
  const text = source.text();
  source.dispose();
  const autosave = createAutosave({ key: "current", delayMs: 0 });
  autosave.schedule({ text, name: "untitled.tle.json" });
  await autosave.flush();
  const read = readWorkspace(text);
  if (isLoadError(read)) throw new Error("the kept workspace does not read");
  return read.view;
}

/** Start autosaving `session` into `current`, with `ask` and `post` given. */
function start(
  session: WorkspaceSession,
  ask: AutosavingOptions["ask"],
  post: AutosavingOptions["post"] = () => undefined,
) {
  return startAutosave(session, { slot: "current", delayMs: 100, serverFolder: null, post, ask });
}

/** Whether `promise` has settled after one task. */
async function settledYet(promise: Promise<void>): Promise<boolean> {
  let settled = false;
  void promise.then(() => {
    settled = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return settled;
}

describe("the restore question settled", () => {
  it("waits for the answer, and the restored workspace is open when it settles", async () => {
    const view = await keepRecoverable();
    const session = sessionOf();
    let respond: ((label: string) => void) | undefined;
    const ask: AutosavingOptions["ask"] = (_question, answers) =>
      new Promise((resolve) => {
        respond = (label) => resolve(answers.find((each) => each === label) ?? null);
      });
    const autosaving = start(session, ask);
    await vi.waitFor(() => expect(respond).toBeDefined());
    expect(await settledYet(autosaving.settled)).toBe(false);
    respond?.("Restore");
    await autosaving.settled;
    expect(session.store.view).toEqual(view);
    autosaving.stop();
    session.dispose();
  });

  it("settles without asking when nothing is to be restored", async () => {
    const session = sessionOf();
    const ask = vi.fn(async () => null);
    const autosaving = start(session, ask);
    await autosaving.settled;
    expect(ask).toHaveBeenCalledTimes(0);
    autosaving.stop();
    session.dispose();
  });
});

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
    await autosaving.settled;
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
