<script lang="ts">
/**
 * The editing bar, shown while an editor is open: Done and Cancel for the
 * innermost editor (`EditPair`, saying how many changes are not applied),
 * and the editing path, the open editors' names in
 * opening order, a flow-control editor's as the flow control of its
 * timeline (`editorTitle`). Cancel asks first, just below itself, when the
 * editor holds a change.
 */
import type { LiveStore } from "@timetoalign/tilie-arranger";
import { EditPair } from "@timetoalign/tilie-arranger";
import ConfirmDialog from "../ConfirmDialog.svelte";
import { editorTitle } from "./words.ts";

/** The open workspace's store, read as Svelte state. */
let { live }: { live: LiveStore } = $props();

/** The editing path, the view its names are read from, and Cancel's count. */
const editing = $derived(live.editing);
const view = $derived(live.view);
const changes = $derived(live.changes);

let cancelButton: HTMLButtonElement | undefined = $state();
let confirm: ConfirmDialog | undefined = $state();

/** Close the innermost editor without its changes; with a change, only after Yes. */
async function cancel(): Promise<void> {
  if (changes === 0) {
    live.store.cancel();
    return;
  }
  const question = `Are you sure you want to discard ${changes} ${changes === 1 ? "change" : "changes"}?`;
  if (
    (await confirm?.ask(question, ["Yes", "No"], "No", {
      anchor: cancelButton ?? null,
      destructive: "Yes",
    })) === "Yes"
  ) {
    live.store.cancel();
  }
}
</script>

{#if editing.length > 0}
  <div class="editing" role="group" aria-label="Editing">
    <EditPair
      keep="Done"
      drop="Cancel"
      onkeep={() => live.store.done()}
      ondrop={cancel}
      {changes}
      bind:dropButton={cancelButton}
    />
    <span class="label">Editing:</span>
    <ol aria-label="Editing path">
      {#each editing as editor (editor.session)}
        <li>{editorTitle(view, editor)}</li>
      {/each}
    </ol>
    <ConfirmDialog bind:this={confirm} />
  </div>
{/if}

<style>
  .editing {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--tilie-space-2);
    padding: 0.35rem var(--tilie-space-3);
    border-bottom: 1px solid var(--tilie-border);
    font-size: var(--tilie-font-body);
  }

  .label {
    color: var(--tilie-text-muted);
  }

  ol {
    display: flex;
    flex-wrap: wrap;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* The separator is drawn, not read: assistive technology reads the list. */
  li + li::before {
    content: " > ";
    content: " > " / "";
    white-space: pre;
    color: var(--tilie-text-muted);
  }
</style>
