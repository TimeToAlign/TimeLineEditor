<script lang="ts">
/**
 * The pair of buttons that keeps or drops an edit, with the line saying that
 * the edit is not applied: the same look wherever an edit is kept or dropped
 * (Done and Cancel of an editor, Apply and Revert of the Manifest tab, Done
 * and Cancel of a FlowMap row). The button keeping the edit is the primary
 * button, the one dropping it a plain button, neither red nor green. The
 * line reads "n changes not applied" where the changes are counted and
 * "Changes not applied" where they are not (`notAppliedText`); nothing is
 * said while nothing is pending. What either press does, a question before
 * dropping included, is the owner's.
 */
import Button from "./Button.svelte";
import type { ButtonSize } from "./buttons.ts";
import { notAppliedText } from "./buttons.ts";

interface Props {
  /** The word of the button keeping the edit: Done, Apply. */
  keep: string;
  /** The word of the button dropping the edit: Cancel, Revert. */
  drop: string;
  onkeep: () => void;
  ondrop: () => void;
  /** Whether the keeping button takes no press. */
  keepDisabled?: boolean;
  /** Whether the dropping button takes no press. */
  dropDisabled?: boolean;
  /** The changes not applied: a count, `"uncounted"`, or `null` (or 0) where none are. */
  changes?: number | "uncounted" | null;
  size?: ButtonSize;
  /** The dropping button, for a question asked beside it and focus returned to it. */
  dropButton?: HTMLButtonElement | undefined;
}

let {
  keep,
  drop,
  onkeep,
  ondrop,
  keepDisabled = false,
  dropDisabled = false,
  changes = null,
  size = "regular",
  dropButton = $bindable(),
}: Props = $props();

const pending = $derived(notAppliedText(changes));
</script>

<span class="edit-pair">
  <Button variant="primary" {size} disabled={keepDisabled} onclick={onkeep}>{keep}</Button>
  <Button variant="plain" {size} disabled={dropDisabled} onclick={ondrop} bind:ref={dropButton}
    >{drop}</Button
  >
  {#if pending !== null}
    <span class="not-applied" data-testid="not-applied">{pending}</span>
  {/if}
</span>

<style>
  .edit-pair {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--tilie-space-2, 8px);
  }

  .not-applied {
    color: var(--tilie-text-muted, #595959);
    font-size: var(--tilie-font-small, 12px);
  }
</style>
