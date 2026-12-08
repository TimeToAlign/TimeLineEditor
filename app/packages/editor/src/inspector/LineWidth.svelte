<script lang="ts">
/**
 * The Line thickness of a selected timeline: a number field (step 0.5, from
 * 0) showing the `stroke-width` its line is drawn with (`lineWidthOf`). A
 * committed number (Enter, leaving the field, a spin button) sends one
 * `style` writing it in the rule addressed to that line alone
 * (`lineWidthCommand`); an emptied field, and Default, offered while that
 * rule states the width, remove it (`null`). A negative or unreadable entry
 * sends nothing and shows the drawn width again. The store's refusal is
 * posted to the message bar.
 */
import type { Store } from "@timetoalign/tilie-core";
import { dispatchCommand } from "../dispatch.ts";
import { postOf } from "../messages.svelte.ts";
import type { LineWidth } from "./lineWidth.ts";
import { LINE_WIDTH_STEP, lineWidthCommand } from "./lineWidth.ts";

let { store, line }: { store: Store; line: LineWidth } = $props();

const uid = $props.id();
const post = postOf();

function send(width: number | null): void {
  dispatchCommand(store, lineWidthCommand(line, width), post);
}

function onchange(event: Event & { currentTarget: HTMLInputElement }): void {
  const input = event.currentTarget;
  const text = input.value.trim();
  if (text === "") {
    if (line.stated) send(null);
    else input.value = String(line.value);
    return;
  }
  const width = Number(text);
  if (!Number.isFinite(width) || width < 0) {
    input.value = String(line.value);
    return;
  }
  if (width !== line.value) send(width);
}
</script>

<div class="line-width" data-testid="line-width">
  <label for="{uid}-width">Line thickness</label>
  <input
    id="{uid}-width"
    type="number"
    name="stroke-width"
    min="0"
    step={LINE_WIDTH_STEP}
    value={line.value}
    {onchange}
  />
  {#if line.stated}
    <button type="button" class="default" onclick={() => send(null)}>Default</button>
  {/if}
</div>

<style>
  .line-width {
    display: grid;
    grid-template-columns: max-content minmax(0, 6rem) max-content;
    align-items: center;
    gap: var(--tilie-space-2);
    margin-block: var(--tilie-space-2);
  }
</style>
