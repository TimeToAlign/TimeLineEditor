<script lang="ts">
/*
 * The Arrange menu: how the contents of a level are arranged, in the look
 * of the resize modes (`ModeButtons`). On the arranger it arranges the
 * blocks (Free, Vertical, Horizontal, Matrix and, for a matrix, its number
 * of columns); in a bundle editor the edited block's items (Free where
 * no root is shared, Vertical, Horizontal), the arrangement in effect
 * pressed, Horizontal refused with its reason where the items cannot
 * stand side by side. It reads nothing of the canvas, so the
 * canvas's controls and the inspector's selection tab draw it alike, both from
 * `arrangeMenuOf`, which says what is stated and what a choice stores.
 */
import type { ArrangeMenuProps } from "@timetoalign/tilie-layout";
import ModeButtons from "./ModeButtons.svelte";

let { level, chosen, free, columns, refused, disabled, onchoose, oncolumns }: ArrangeMenuProps =
  $props();

const what = $derived(level === "arranger" ? "blocks" : "items");

const entries = $derived([
  ...(free
    ? [{ value: "free" as const, label: "Free", hint: `each of the ${what} at its own place` }]
    : []),
  { value: "vertical" as const, label: "Vertical", hint: `the ${what} one under another` },
  {
    value: "horizontal" as const,
    label: "Horizontal",
    hint:
      level === "arranger"
        ? "the blocks side by side"
        : "the items side by side, each parent timeline shared by groups drawn once",
    ...(refused === null ? {} : { refused }),
  },
  ...(level === "arranger"
    ? [{ value: "matrix" as const, label: "Matrix", hint: "the blocks in rows and columns" }]
    : []),
]);
</script>

<div class="arrange-menu">
  <ModeButtons
    label="Arrange the {what}"
    {entries}
    pressed={(value) => chosen === value}
    {disabled}
    testid="arrange"
    onpress={onchoose}
  />
  {#if chosen === "matrix"}
    <div class="tilie-menu columns" role="group" aria-label="Columns">
      <span class="count" data-testid="arrange-columns">Columns {columns}</span>
      <button
        type="button"
        class="tilie-menu-item"
        data-testid="arrange-columns-fewer"
        aria-label="Fewer columns"
        disabled={disabled || columns <= 1}
        onclick={() => oncolumns(columns - 1)}>−</button
      >
      <button
        type="button"
        class="tilie-menu-item"
        data-testid="arrange-columns-more"
        aria-label="More columns"
        {disabled}
        onclick={() => oncolumns(columns + 1)}>+</button
      >
    </div>
  {/if}
  {#if refused !== null}
    <p class="refused" data-testid="arrange-refused">Horizontal: {refused}</p>
  {/if}
</div>

<style>
  .arrange-menu {
    display: flex;
    flex-direction: column;
    gap: var(--tilie-space-1, 4px);
    max-width: 22rem;
  }

  .columns {
    align-items: center;
  }

  .count {
    padding: 0 var(--tilie-space-2, 8px);
    font-size: var(--tilie-font-body, 0.85rem);
  }

  .refused {
    margin: 0;
    padding: var(--tilie-space-1, 4px) 6px;
    background: var(--tilie-surface, #fff);
    border: 1px solid var(--tilie-border, #c8c8c8);
    border-radius: var(--tilie-radius, 3px);
    font-size: var(--tilie-font-small, 12px);
    color: var(--tilie-text-muted, #595959);
  }
</style>
