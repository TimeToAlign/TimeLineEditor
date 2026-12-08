/**
 * The one way an inspector panel sends a command to the store: dispatch it
 * and, where the panel reports refusals in the message bar, post the
 * refusal there as information (a refused change loses the user nothing
 * the store held).
 */

import type { Command, CommandError, Store } from "@timetoalign/tilie-core";
import type { Post } from "./messages.svelte.ts";

/**
 * Dispatch `command` to `store`. A refusal is posted through `post` as
 * information, its text the store's message; a panel that shows the
 * refusal beside its own fields gives no `post`. The store's refusal, or
 * `null` once the store has taken the command: a panel reverts its field
 * from it.
 */
export function dispatchCommand(store: Store, command: Command, post?: Post): CommandError | null {
  const refusal = store.dispatch(command);
  if (refusal !== null) post?.("info", refusal.message);
  return refusal;
}
