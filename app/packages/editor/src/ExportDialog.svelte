<script module lang="ts">
/**
 * What Export package… offers: the file names the manifests of the whole
 * workspace and of the selected blocks want, in the package's order.
 */
export interface PackageOffer {
  readonly workspace: readonly string[];
  /** How many of the workspace's blocks are hidden. */
  readonly hidden: number;
  readonly selection: readonly string[];
}

/** `count` manifests, in words. */
export function manifestCount(count: number): string {
  return count === 1 ? "1 manifest" : `${count} manifests`;
}
</script>

<script lang="ts">
/**
 * The question of Export package…, on the editor's one dialog shell
 * (`ModalDialog`): export the whole workspace, its hidden blocks included,
 * or only the blocks the selection lies in (disabled, with its hint, while
 * nothing is selected). Where two manifests of the choice would take one
 * file name, the dialog says which names are numbered. `ask` resolves
 * the choice on Export (Enter), `null` on Cancel or Escape; the focus
 * starts on the chosen option, the whole workspace.
 */
import type { Attachment } from "svelte/attachments";
import ModalDialog from "./ModalDialog.svelte";
import { numberedFileNames } from "./packageExport.ts";
import type { PackageScope } from "./workspaceSession.svelte.ts";

const id = $props.id();
let shell: ReturnType<typeof ModalDialog> | undefined = $state();
/** The form, held by an attachment; not state. */
let form: HTMLFormElement | undefined;

const heldForm: Attachment<HTMLFormElement> = (element) => {
  form = element;
  return () => {
    form = undefined;
  };
};

let offer: PackageOffer = $state.raw({ workspace: [], hidden: 0, selection: [] });
let scope: PackageScope = $state("workspace");

/** The file names of the choice that are numbered. */
const numbered = $derived(numberedFileNames(scope === "workspace" ? offer.workspace : offer.selection));

/** The workspace option's count of hidden blocks, where it has any. */
const hiddenNote = $derived(offer.hidden > 0 ? `, ${offer.hidden} hidden` : "");
/** The selection option's count, where a block is selected. */
const selectionNote = $derived(
  offer.selection.length > 0 ? ` (${manifestCount(offer.selection.length)})` : "",
);

/** Show `next` and let the user choose what to export: the choice on Export, `null` when dismissed. */
export async function ask(next: PackageOffer): Promise<PackageScope | null> {
  offer = next;
  scope = "workspace";
  const answered = await shell?.show(
    null,
    () => form?.querySelector<HTMLElement>("input[type=radio]:checked") ?? undefined,
  );
  return answered ? scope : null;
}

function onsubmit(event: SubmitEvent): void {
  event.preventDefault();
  shell?.accept();
}
</script>

<ModalDialog bind:this={shell} labelledby="{id}-title" wide>
  <form {@attach heldForm} {onsubmit}>
    <h2 id="{id}-title">Export package</h2>
    <fieldset>
      <legend>Export</legend>
      <label>
        <input type="radio" name="{id}-scope" value="workspace" bind:group={scope} />
        <span
          >The whole workspace ({manifestCount(offer.workspace.length)}{hiddenNote})</span
        >
      </label>
      <label>
        <input
          type="radio"
          name="{id}-scope"
          value="selection"
          bind:group={scope}
          disabled={offer.selection.length === 0}
          aria-describedby={offer.selection.length === 0 ? `${id}-nothing` : undefined}
        />
        <span
          >The selected blocks{selectionNote}</span
        >
      </label>
      {#if offer.selection.length === 0}
        <p class="note" id="{id}-nothing">Select blocks on the canvas to export only them.</p>
      {/if}
    </fieldset>
    {#if numbered.length > 0}
      <p class="note" data-testid="numbered">
        Manifests whose file names are equal are numbered: {numbered.join(", ")}.
      </p>
    {/if}
    <div class="answers">
      <button type="submit">Export</button>
      <button type="button" onclick={() => shell?.dismiss()}>Cancel</button>
    </div>
  </form>
</ModalDialog>

<style>
  h2 {
    margin: 0 0 var(--tilie-space-2);
    font-size: var(--tilie-font-large);
  }

  fieldset {
    margin: 0 0 var(--tilie-space-3);
    padding: 0.4rem var(--tilie-space-3);
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
  }

  legend {
    padding: 0 var(--tilie-space-1);
    font-weight: 600;
  }

  label {
    display: flex;
    align-items: baseline;
    gap: var(--tilie-space-2);
  }

  .note {
    margin: 0 0 var(--tilie-space-3);
    color: var(--tilie-text-muted);
    font-size: var(--tilie-font-body);
  }

  fieldset .note {
    margin: 0.1rem 0 0 1.5rem;
  }
</style>
