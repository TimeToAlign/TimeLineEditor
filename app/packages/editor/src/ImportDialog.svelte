<script module lang="ts">
import type { Candidate, ImportChoice } from "./workspaceSession.svelte.ts";

/** The candidates of `choice` the workspace does not hold yet: what an import may add. */
export function importable(choice: ImportChoice): Candidate[] {
  return [...choice.packages.flatMap(({ manifests }) => manifests), ...choice.loose].filter(
    ({ openAs }) => openAs === null,
  );
}

/**
 * `choice` without the candidates the workspace holds already: the dialog
 * shows those as open, so an import passes them over without a word.
 */
export function withoutOpen(choice: ImportChoice): ImportChoice {
  return {
    packages: choice.packages.map((found) => ({
      ...found,
      manifests: found.manifests.filter(({ openAs }) => openAs === null),
    })),
    loose: choice.loose.filter(({ openAs }) => openAs === null),
    problems: choice.problems,
  };
}
</script>

<script lang="ts">
/**
 * A native modal dialog listing what a folder, a zip, a dropped set of
 * files or the server's folder offers for import (`ImportChoice`), on the
 * editor's one dialog shell (`ModalDialog`): what could not be read first,
 * then each package under its name (else its path), its manifests in its
 * order, and the manifests outside any package under the name of the
 * folder they lie in. One checkbox per manifest, all checked to begin
 * with; a package's own checkbox checks or unchecks all its manifests
 * (mixed while some are checked). A package's unchecked manifests are
 * imported hidden, other unchecked manifests not at all; a manifest the
 * workspace holds already shows checked, disabled and "already open".
 * `ask` resolves the checked candidates on Import (Enter), `null` on
 * Cancel or Escape. The focus starts on the first checkbox that can be
 * changed.
 */
import { SvelteSet } from "svelte/reactivity";
import type { Attachment } from "svelte/attachments";
import ModalDialog from "./ModalDialog.svelte";
import { indeterminate } from "./inspector/indeterminate.ts";
import type { FolderSource } from "./sources.ts";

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

/** The choice shown; empty before the first is asked. */
let choice: ImportChoice = $state.raw({ packages: [], loose: [], problems: [] });
/** The candidates checked. */
const checked = new SvelteSet<Candidate>();

/** A group of loose manifests: those of one folder, or the files given alone (`source` `null`). */
interface LooseGroup {
  readonly source: FolderSource | null;
  readonly manifests: readonly Candidate[];
}

/** The loose manifests by the folder they lie in, in the order first met. */
const looseGroups: readonly LooseGroup[] = $derived.by(() => {
  const groups = new Map<FolderSource | null, Candidate[]>();
  for (const candidate of choice.loose) {
    const group = groups.get(candidate.source);
    if (group === undefined) groups.set(candidate.source, [candidate]);
    else group.push(candidate);
  }
  return [...groups].map(([source, manifests]) => ({ source, manifests }));
});

/** Whether anything can be imported: a candidate the workspace does not hold yet. */
const anything = $derived(importable(choice).length > 0);

/** The members of `manifests` the user can check or uncheck. */
function changeable(manifests: readonly Candidate[]): Candidate[] {
  return manifests.filter(({ openAs }) => openAs === null);
}

/** Whether a candidate shows checked: checked by the user, or open already. */
function isChecked(candidate: Candidate): boolean {
  return candidate.openAs !== null || checked.has(candidate);
}

/** What a package's own checkbox shows: all its changeable manifests checked, some, or none. */
function headerOf(manifests: readonly Candidate[]): { checked: boolean; mixed: boolean } {
  const members = changeable(manifests);
  const count = members.filter((candidate) => checked.has(candidate)).length;
  if (members.length === 0) return { checked: true, mixed: false };
  return { checked: count === members.length, mixed: count > 0 && count < members.length };
}

function toggle(candidate: Candidate, on: boolean): void {
  if (on) checked.add(candidate);
  else checked.delete(candidate);
}

/** Check every changeable member of a package where not all are, else uncheck them all. */
function toggleAll(manifests: readonly Candidate[]): void {
  const members = changeable(manifests);
  const on = !members.every((candidate) => checked.has(candidate));
  for (const candidate of members) toggle(candidate, on);
}

/** The first checkbox that can be changed, else the first button: where the focus starts. */
function firstControl(): HTMLElement | undefined {
  return (
    form?.querySelector<HTMLElement>("input[type=checkbox]:not(:disabled)") ??
    form?.querySelector<HTMLElement>("button:not(:disabled)") ??
    undefined
  );
}

/**
 * Show `next` and let the user check what to import: the checked
 * candidates on Import, `null` when dismissed. Every candidate the
 * workspace does not hold yet starts checked.
 */
export async function ask(next: ImportChoice): Promise<ReadonlySet<Candidate> | null> {
  choice = next;
  checked.clear();
  for (const candidate of importable(next)) checked.add(candidate);
  const answered = await shell?.show(null, firstControl);
  return answered ? new Set(checked) : null;
}

function onsubmit(event: SubmitEvent): void {
  event.preventDefault();
  if (anything) shell?.accept();
}

/** Enter on a checkbox imports, as it does on the Import button. */
function onkeydown(event: KeyboardEvent): void {
  if (event.key !== "Enter") return;
  event.preventDefault();
  form?.requestSubmit();
}

/** What could not be read, each said once. */
const problems = $derived([...new Set(choice.problems)]);
</script>

{#snippet item(candidate: Candidate)}
  <li>
    <label>
      <input
        type="checkbox"
        checked={isChecked(candidate)}
        disabled={candidate.openAs !== null}
        onchange={(event) => toggle(candidate, event.currentTarget.checked)}
        {onkeydown}
      />
      <span class="label">{candidate.label}</span>
      {#if candidate.openAs !== null}<span class="open">already open</span>{/if}
    </label>
  </li>
{/snippet}

<ModalDialog bind:this={shell} labelledby="{id}-title" wide>
  <form {@attach heldForm} {onsubmit}>
    <h2 id="{id}-title">Import manifests</h2>
    {#if problems.length > 0}
      <ul class="problems" aria-label="Not readable">
        {#each problems as problem (problem)}<li>{problem}</li>{/each}
      </ul>
    {/if}
    <div class="groups">
      {#each choice.packages as found (found)}
        {@const header = headerOf(found.manifests)}
        {@const title = found.name ?? `${found.source.name}/${found.path}`}
        <fieldset>
          <legend>
            <label>
              <input
                type="checkbox"
                checked={header.checked}
                disabled={changeable(found.manifests).length === 0}
                aria-label="All manifests of {title}"
                {@attach indeterminate(header.mixed)}
                onchange={() => toggleAll(found.manifests)}
                {onkeydown}
              />
              <span class="label">{title}</span>
            </label>
          </legend>
          <p class="note">Unchecked manifests are imported hidden.</p>
          <ul aria-label={title}>
            {#each found.manifests as candidate (candidate)}{@render item(candidate)}{/each}
          </ul>
        </fieldset>
      {/each}
      {#each looseGroups as group (group.source)}
        {@const title = group.source?.name ?? "Files"}
        <fieldset>
          <legend>{title}</legend>
          <p class="note">Unchecked manifests are not imported.</p>
          <ul aria-label={title}>
            {#each group.manifests as candidate (candidate)}{@render item(candidate)}{/each}
          </ul>
        </fieldset>
      {/each}
    </div>
    <div class="answers">
      <button type="submit" disabled={!anything}>Import</button>
      <button type="button" onclick={() => shell?.dismiss()}>Cancel</button>
    </div>
  </form>
</ModalDialog>

<style>
  h2 {
    margin: 0 0 var(--tilie-space-2);
    font-size: var(--tilie-font-large);
  }

  .problems {
    margin: 0 0 var(--tilie-space-3);
    padding-left: 1.25rem;
    color: var(--tilie-danger);
  }

  /* The list scrolls inside the dialog, the buttons stay in view. */
  .groups {
    max-height: 60vh;
    margin: 0 0 var(--tilie-space-3);
    overflow: auto;
  }

  fieldset {
    margin: 0 0 var(--tilie-space-2);
    padding: 0.4rem var(--tilie-space-3);
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
  }

  legend {
    padding: 0 var(--tilie-space-1);
    font-weight: 600;
  }

  .note {
    margin: 0 0 var(--tilie-space-1);
    color: var(--tilie-text-muted);
    font-size: var(--tilie-font-body);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  label {
    display: flex;
    align-items: baseline;
    gap: var(--tilie-space-2);
  }

  .label {
    overflow-wrap: anywhere;
  }

  .open {
    color: var(--tilie-text-muted);
    font-size: var(--tilie-font-body);
  }
</style>
