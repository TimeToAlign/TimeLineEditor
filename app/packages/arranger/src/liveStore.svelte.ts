/**
 * The store as Svelte state: each getter reads the store and registers the
 * reading effect or template with the store's subscription, so a component
 * re-reads after every change of the view, a level's entries or undo state,
 * or `editing`, and mirrors none of it.
 */

import type {
  Entry,
  ListedEntry,
  OpenEditor,
  Store,
  View,
  Workspace,
} from "@timetoalign/tilie-core";
import { createSubscriber } from "svelte/reactivity";

/**
 * The store's state, read live: each member but `store` is the store's member of the same name,
 * read on every access and tracked by the effect or template reading it.
 */
export interface LiveStore {
  readonly store: Store;
  readonly view: View;
  readonly editing: readonly OpenEditor[];
  readonly entries: readonly Entry[];
  readonly listed: readonly ListedEntry[];
  readonly journal: readonly Entry[];
  readonly sessions: Workspace["sessions"];
  readonly changes: number;
  /** How many times an editor has been opened since the store was created. */
  readonly openings: number;
  /** Whether the innermost level has a change to undo. */
  readonly canUndo: boolean;
  /** Whether the innermost level has an undone change to redo. */
  readonly canRedo: boolean;
}

/** `store` as a `LiveStore`, subscribed to the store while something reads it. */
export function liveStore(store: Store): LiveStore {
  const subscribe = createSubscriber((update) => store.subscribe(update));
  /** `read` of the store, tracked when read inside an effect or a template. */
  const tracked = <T>(read: (store: Store) => T): T => {
    subscribe();
    return read(store);
  };
  return {
    store,
    get view() {
      return tracked((s) => s.view);
    },
    get editing() {
      return tracked((s) => s.editing);
    },
    get entries() {
      return tracked((s) => s.entries);
    },
    get listed() {
      return tracked((s) => s.listed);
    },
    get journal() {
      return tracked((s) => s.journal);
    },
    get sessions() {
      return tracked((s) => s.sessions);
    },
    get changes() {
      return tracked((s) => s.changes);
    },
    get openings() {
      return tracked((s) => s.openings);
    },
    get canUndo() {
      return tracked((s) => s.canUndo);
    },
    get canRedo() {
      return tracked((s) => s.canRedo);
    },
  };
}
