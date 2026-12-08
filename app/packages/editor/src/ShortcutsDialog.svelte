<script lang="ts">
/**
 * The list of keyboard shortcuts, by group, on the editor's dialog shell
 * (`ModalDialog`): each line the labels of its keys and what they do. Close,
 * or Escape, closes it and gives the focus back to where it was.
 */
import type { Attachment } from "svelte/attachments";
import ModalDialog from "./ModalDialog.svelte";
import type { ShortcutGroup } from "./shortcuts.ts";

interface Props {
  groups: readonly ShortcutGroup[];
}

let { groups }: Props = $props();

const id = $props.id();
let shell: ReturnType<typeof ModalDialog> | undefined = $state();
/** The Close button, held by an attachment; not state. */
let closeButton: HTMLButtonElement | undefined;
const heldClose: Attachment<HTMLButtonElement> = (element) => {
  closeButton = element;
  return () => {
    closeButton = undefined;
  };
};

/** Show the list; resolves once it is closed, the focus back where it was. */
export async function open(): Promise<void> {
  const before = document.activeElement;
  await shell?.show(null, () => closeButton);
  if (before instanceof HTMLElement && before.isConnected) before.focus();
}
</script>

<ModalDialog bind:this={shell} labelledby="{id}-heading" wide>
  <h2 id="{id}-heading">Keyboard shortcuts</h2>
  {#each groups as group (group.title)}
    <section aria-labelledby="{id}-{group.title}">
      <h3 id="{id}-{group.title}">{group.title}</h3>
      <dl>
        {#each group.rows as row (row.keys)}
          <div class="row" data-testid="shortcut">
            <dt>
              {#each row.labels as label (label)}<kbd>{label}</kbd>{/each}
            </dt>
            <dd>{row.description}</dd>
          </div>
        {/each}
      </dl>
    </section>
  {/each}
  <div class="answers">
    <button type="button" {@attach heldClose} onclick={() => shell?.dismiss()}>Close</button>
  </div>
</ModalDialog>

<style>
  h2 {
    margin: 0 0 var(--tilie-space-2);
    font-size: var(--tilie-font-large);
  }

  h3 {
    margin: var(--tilie-space-3) 0 var(--tilie-space-1);
    font-size: var(--tilie-font-body);
  }

  dl {
    margin: 0;
  }

  .row {
    display: grid;
    grid-template-columns: 9rem 1fr;
    gap: var(--tilie-space-3);
    padding: var(--tilie-space-1) 0;
    border-top: 1px solid var(--tilie-border);
  }

  dt {
    display: flex;
    flex-wrap: wrap;
    gap: var(--tilie-space-1);
    align-content: flex-start;
  }

  dd {
    margin: 0;
  }

  kbd {
    padding: 0 var(--tilie-space-1);
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
    background: var(--tilie-background);
    font-family: inherit;
    font-size: var(--tilie-font-small);
  }

  .answers {
    margin-top: var(--tilie-space-3);
  }
</style>
