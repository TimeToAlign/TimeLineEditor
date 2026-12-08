<script lang="ts">
/**
 * The provenance of one thing, a Metadata pair or a MatchClaim, behind a
 * Provenance button: the button, named "Provenance of <subject>", and,
 * while it is pressed, the entry as both tabs show it (`ProvenanceDetails`:
 * the paradata, who believes it and how, the user's own belief), the
 * host's further actions after the belief buttons, and the host's words
 * after the entry (`children`). Collapsed at first; the host renders the
 * button where it belongs, the region follows it as the next sibling and
 * takes the whole width of a wrapping row. A host showing the beliefs
 * elsewhere (the Matchstamp tab's MatchClaims) opens the paradata alone
 * (`beliefs` false).
 */
import type { Belief } from "@timetoalign/timetoshare";
import type { Snippet } from "svelte";
import ProvenanceDetails from "./ProvenanceDetails.svelte";
import type { EntryLine } from "./provenance.ts";

let {
  subject,
  line,
  missing,
  mine,
  label,
  disabled,
  onbelieve,
  actions,
  children,
  beliefs = true,
}: {
  /** What the provenance is of, in words: the button's accessible name follows "Provenance of". */
  subject: string;
  /** The entry's line (`lineOf`); `null` where there is no entry. */
  line: EntryLine | null;
  /** What is said where there is no entry: who states the thing instead, or that nobody does. */
  missing: string;
  /** The user's own belief; `null` for none. */
  mine: Belief | null;
  /** The accessible name of the belief buttons' group. */
  label?: string;
  /** Whether the belief buttons wait (no server, a belief being recorded). */
  disabled?: boolean;
  onbelieve: (belief: Belief) => void;
  /** The host's further actions, after the belief buttons. */
  actions?: Snippet;
  /** The host's words after the entry. */
  children?: Snippet;
  /** Whether the beliefs and the belief buttons are shown with the paradata. */
  beliefs?: boolean;
} = $props();

const uid = $props.id();
/** Whether the entry is shown. */
let open = $state(false);
</script>

<button
  type="button"
  class="toggle"
  aria-label="Provenance of {subject}"
  aria-expanded={open}
  aria-controls={open ? `${uid}-provenance` : undefined}
  onclick={() => (open = !open)}>Provenance</button
>
{#if open}
  <div class="region" id="{uid}-provenance" data-testid="provenance">
    <ProvenanceDetails
      {line}
      {missing}
      {mine}
      {label}
      {disabled}
      {onbelieve}
      {actions}
      {beliefs}
    />
    {@render children?.()}
  </div>
{/if}

<style>
  .region {
    display: flex;
    flex-direction: column;
    flex-basis: 100%;
    gap: var(--tilie-space-1);
    margin: var(--tilie-space-1) 0 0.1rem;
    padding: 0.35rem var(--tilie-space-2);
    border-left: 3px solid var(--tilie-border);
    background: var(--tilie-background);
    font-size: var(--tilie-font-small);
  }

  .region :global(p) {
    margin: 0;
    color: var(--tilie-text-muted);
  }

  .toggle {
    padding: 0.1rem var(--tilie-space-2);
    border: 1px solid var(--tilie-control-edge);
    border-radius: var(--tilie-radius);
    background: var(--tilie-surface);
    font: inherit;
    font-size: var(--tilie-font-small);
    color: inherit;
    cursor: pointer;
  }
</style>
