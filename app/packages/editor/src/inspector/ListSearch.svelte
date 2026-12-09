<script lang="ts">
/**
 * Above the entries of a long checkbox list (`checkboxList.ts`): the
 * search field, named "Search <list>", whose text the list shows its
 * entries by, and the buttons Select all and Select none, each checking or
 * clearing every enabled entry shown at once (`onselect`). A button that
 * changes nothing, or whose change core refuses (`refusal`), is disabled
 * and says why in its title and its description.
 */
import { Button } from "@timetoalign/tilie-arranger";
import type { CheckboxEntry } from "./checkboxList.ts";
import { unchangedReason } from "./checkboxList.ts";

interface Props {
  /** The list's name, its legend: "Timelines", "Groups" or "Members". */
  name: string;
  /** The search text. */
  text: string;
  /** The entries shown under it. */
  shown: readonly CheckboxEntry[];
  /** Why core refuses the change of Select all (`checked`) or Select none, `null` while it takes it. */
  refusal?: (checked: boolean) => string | null;
  /** Check (`checked`) or clear every enabled entry shown. */
  onselect: (checked: boolean) => void;
}

let { name, text = $bindable(), shown, refusal = () => null, onselect }: Props = $props();

const uid = $props.id();

const buttons = $derived(
  [
    { label: "Select all", checked: true },
    { label: "Select none", checked: false },
  ].map((button) => ({
    ...button,
    reason: unchangedReason(shown, button.checked) ?? refusal(button.checked),
  })),
);
</script>

<div class="search">
  <input type="search" aria-label="Search {name}" bind:value={text} />
  {#each buttons as button (button.label)}
    <Button
      size="small"
      disabled={button.reason !== null}
      title={button.reason ?? undefined}
      aria-describedby={button.reason === null ? undefined : `${uid}-${button.checked}`}
      onclick={() => onselect(button.checked)}>{button.label}</Button
    >
    {#if button.reason !== null}
      <span class="visually-hidden" id="{uid}-{button.checked}">{button.reason}</span>
    {/if}
  {/each}
</div>

<style>
  .search {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--tilie-space-1);
    flex-basis: 100%;
  }

  input {
    flex: 1 1 8rem;
    min-width: 0;
    font: inherit;
  }

  /* Read by assistive technology, not shown: the button's title shows it to the pointer. */
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
