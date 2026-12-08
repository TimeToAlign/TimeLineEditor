/**
 * The autosave of one editor: while the editor holds its slot's Web Lock it
 * keeps the slot in step with the open workspace and where its file lies
 * (`autosave.ts` writes it),
 * writes a pending snapshot at once when the page is hidden, and offers
 * what an earlier session left in the slot when it starts. While a pointer
 * is pressed on the page (a drag, a resize, any gesture under way) no
 * snapshot is written: one falling due waits until the last pointer is
 * released, then for the page to be idle (`autosave.ts`).
 */

import {
  emptyWorkspace,
  isLoadError,
  readWorkspace,
  sameView,
  writeWorkspace,
} from "@timetoalign/tilie-core";
import type { Snapshot } from "./autosave.ts";
import { AutosaveError, createAutosave, recoverWorkspace } from "./autosave.ts";
import { lastChanged } from "./files.ts";
import { messageOf, type Post } from "./messages.svelte.ts";
import type { WorkspaceSession } from "./workspaceSession.svelte.ts";

/** What `startAutosave` is given: the slot, the delay, and how to post messages and ask questions. */
export interface AutosavingOptions {
  /** The slot's name; the Web Lock is `tilie-autosave/<slot>`. */
  readonly slot: string;
  /** How long a change waits for a later one before it is written. */
  readonly delayMs: number;
  /**
   * The name of the folder the local server was started on in this run
   * (`tilie PATH`), `null` without one: a workspace's path on the server is
   * autosaved with it, and restored only in a run on a folder of that name.
   */
  readonly serverFolder: string | null;
  /** Show a message at its level (`Messages.post`). */
  readonly post: Post;
  /**
   * Ask `question` with `answers`, the focus on `focused`, `destructive` the
   * answer that destroys what the user made, if any: the answer chosen, `null`
   * when dismissed.
   */
  readonly ask: <const A extends string>(
    question: string,
    answers: readonly A[],
    focused: NoInfer<A>,
    options?: { readonly destructive?: NoInfer<A> },
  ) => Promise<A | null>;
}

/** A running autosave. */
export interface Autosaving {
  /** Write the pending snapshot now and wait for every write; a failure is shown, never thrown. */
  flush(): Promise<void>;
  /** Write the pending snapshot, give back the lock and follow the workspace no more. */
  stop(): void;
  /**
   * Settled once the restore question is: answered, or not asked (nothing to
   * restore, the slot's lock held elsewhere, the autosave failing or
   * stopped). Never rejects. What else the editor opens at its start waits
   * for it, so that a restore never replaces what was opened.
   */
  readonly settled: Promise<void>;
}

/** The Web Lock an editor holds on a slot while it autosaves into it. */
export function autosaveLock(slot: string): string {
  return `tilie-autosave/${slot}`;
}

/** Start autosaving `session` into `options.slot`. */
export function startAutosave(session: WorkspaceSession, options: AutosavingOptions): Autosaving {
  const { slot, delayMs, serverFolder, post, ask } = options;
  let failed = false;

  /** Show the first autosave failure; later ones would only repeat it. */
  function failure(error: unknown): void {
    if (failed) return;
    failed = true;
    const reason = error instanceof AutosaveError ? error.message : messageOf(error);
    post("error", `Autosave is not working, so unsaved changes cannot be recovered: ${reason}`);
  }

  const autosave = createAutosave({ key: slot, delayMs, onError: failure });
  /**
   * Whether this editor autosaves: it holds the slot's lock, or the browser
   * has no Web Locks. False until that is known, so nothing is written before.
   */
  let autosaving = false;
  /** Set once stopped: an autosave still starting then writes nothing. */
  let stopped = false;
  let releaseLock: (() => void) | undefined;

  /**
   * Keep the slot in step with the open workspace: while it is unsaved, its
   * text, written once the delay has passed; once it is saved (opened, new,
   * saved, or undone back to the saved view), nothing.
   */
  function track(): void {
    if (!autosaving || stopped) return;
    const current = session.store;
    if (sameView(current.view, session.savedView)) {
      autosave.discard();
      return;
    }
    const { fileName: name, handle, path } = session;
    autosave.schedule(() => ({
      text: writeWorkspace(current.snapshot()),
      name,
      ...(path === null || serverFolder === null ? {} : { path, folder: serverFolder }),
      ...(handle === null ? {} : { handle }),
    }));
  }

  /**
   * Hold the slot's lock until stopped: `"held"`, `"elsewhere"` when another
   * editor holds it, `"failed"` when the browser refused the request (the
   * failure shown).
   */
  function claim(): Promise<"held" | "elsewhere" | "failed"> {
    if (!("locks" in navigator) || navigator.locks === undefined) return Promise.resolve("held");
    const { locks } = navigator;
    return new Promise((resolve) => {
      let answered = false;
      const refused = (error: unknown) => {
        if (answered) return;
        answered = true;
        failure(error);
        resolve("failed");
      };
      try {
        locks
          .request(autosaveLock(slot), { ifAvailable: true }, (lock) => {
            answered = true;
            if (lock === null) {
              resolve("elsewhere");
              return undefined;
            }
            resolve("held");
            return new Promise<void>((release) => {
              releaseLock = release;
            });
          })
          .catch(refused);
      } catch (error) {
        refused(error);
      }
    });
  }

  /** Offer the autosaved workspace when it holds more than an empty new one. */
  async function offerRecovery(): Promise<void> {
    let snapshot: Snapshot | null;
    try {
      snapshot = await recoverWorkspace(slot);
    } catch (error) {
      failure(error);
      return;
    }
    if (stopped || snapshot === null || snapshot.text === writeWorkspace(emptyWorkspace())) {
      return;
    }
    const workspace = readWorkspace(snapshot.text);
    if (isLoadError(workspace)) {
      post("error", "The autosaved workspace cannot be restored.", workspace.problems);
      return;
    }
    const when = lastChanged(workspace.journal);
    const answer = await ask(
      `Restore the unsaved workspace${when === null ? "" : ` from ${when}`}?`,
      ["Restore", "Discard"],
      "Restore",
      { destructive: "Discard" },
    );
    if (stopped) return;
    if (answer === "Discard") autosave.discard();
    if (answer !== "Restore") return;
    // A restored workspace has its file's name and its path on the server or, where the
    // browser kept it, its handle: Save writes back into that file, and asks where only without one.
    // The path is the server folder's it was saved with: in a run on a folder of another name
    // (or on none) it would name another file, so the workspace is restored without it.
    const path =
      snapshot.path !== undefined &&
      snapshot.folder !== undefined &&
      snapshot.folder === serverFolder
        ? snapshot.path
        : null;
    const refusal = session.replace(workspace, snapshot.name, snapshot.handle ?? null, false, path);
    if (refusal !== null)
      post("error", "The autosaved workspace cannot be restored.", refusal.problems);
  }

  async function start(): Promise<void> {
    const claimed = await claim();
    if (stopped) {
      // A lock granted after the stop was not released with it.
      releaseLock?.();
      return;
    }
    if (claimed === "failed") return;
    if (claimed === "elsewhere") {
      post(
        "warning",
        "Autosave of this workspace is active elsewhere, so changes here are not autosaved.",
      );
      return;
    }
    autosaving = true;
    await offerRecovery();
    if (stopped) return;
    // Changes made meanwhile; a saved workspace leaves an unanswered slot alone.
    if (!sameView(session.store.view, session.savedView)) track();
  }

  function onvisibilitychange(): void {
    if (document.visibilityState === "hidden") autosave.flush().catch(failure);
  }

  /** The pointers pressed on the page: while any is, the autosave is held. */
  const pressed = new Set<number>();

  function onpointerdown(event: PointerEvent): void {
    pressed.add(event.pointerId);
    autosave.hold();
  }

  function onpointerup(event: PointerEvent): void {
    if (pressed.delete(event.pointerId) && pressed.size === 0) autosave.release();
  }

  /** A pointer moving with no button pressed was released where the page did not see it. */
  function onpointermove(event: PointerEvent): void {
    if (event.buttons === 0 && pressed.has(event.pointerId)) onpointerup(event);
  }

  /** The window lost the focus: a release may come where the page does not see it. */
  function onblur(): void {
    pressed.clear();
    autosave.release();
  }

  /** The window's listeners, in the capture phase, so no handler stopping an event hides it. */
  const listeners = [
    ["pointerdown", onpointerdown],
    ["pointerup", onpointerup],
    ["pointercancel", onpointerup],
    ["pointermove", onpointermove],
  ] as const;

  const unlisten = session.listen(track);
  document.addEventListener("visibilitychange", onvisibilitychange);
  for (const [type, listener] of listeners) window.addEventListener(type, listener, true);
  window.addEventListener("blur", onblur);
  let settle: () => void = () => undefined;
  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });
  start().then(settle, (error: unknown) => {
    failure(error);
    settle();
  });

  return {
    settled,
    flush: () => autosave.flush().catch(failure),
    stop() {
      if (stopped) return;
      stopped = true;
      settle();
      unlisten();
      document.removeEventListener("visibilitychange", onvisibilitychange);
      for (const [type, listener] of listeners) window.removeEventListener(type, listener, true);
      window.removeEventListener("blur", onblur);
      releaseLock?.();
      // Nothing is shown any more, so a failure here has nowhere to go.
      autosave.flush().catch(() => {});
    },
  };
}
