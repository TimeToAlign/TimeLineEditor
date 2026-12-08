<script lang="ts" generics="F extends string">
/**
 * The inspector's segmented format control: one radio group of formats,
 * each a segment of one bar, the chosen one filled. The Manifest and the
 * Timestamp tabs both choose their text's format with it.
 */
interface Props {
  /** The formats, in order, each with its word. */
  options: readonly { readonly value: F; readonly label: string }[];
  /** The chosen format. */
  value: F;
  /** The group's accessible name. */
  label: string;
  disabled?: boolean;
  /** The id of what describes the group (why it is disabled), if anything. */
  describedby?: string | undefined;
}

let { options, value = $bindable(), label, disabled = false, describedby }: Props = $props();

const uid = $props.id();
</script>

<div class="formats" role="radiogroup" aria-label={label} aria-describedby={describedby}>
  {#each options as option (option.value)}
    <label class={["segment", { checked: value === option.value }]}>
      <input type="radio" name="{uid}-format" value={option.value} bind:group={value} {disabled} />
      {option.label}
    </label>
  {/each}
</div>

<style>
  .formats {
    display: inline-flex;
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
    overflow: hidden;
  }

  .segment {
    position: relative;
    padding: 0.15rem var(--tilie-space-2);
    cursor: pointer;
  }

  .segment + .segment {
    border-left: 1px solid var(--tilie-border);
  }

  .segment.checked {
    background: var(--tilie-text);
    color: var(--tilie-surface);
  }

  /* The radio itself is invisible but stays focusable; the segment shows its state. */
  .segment input {
    position: absolute;
    opacity: 0;
    inset: 0;
    margin: 0;
    cursor: inherit;
  }

  .segment:has(input:focus-visible) {
    outline: var(--tilie-focus-ring);
    outline-offset: calc(-1 * var(--tilie-focus-offset));
  }

  /* Disabled: greyed, the checked format still filled. */
  .formats:has(input:disabled),
  .formats:has(input:disabled) .segment + .segment {
    border-color: var(--tilie-border);
  }

  .segment:has(input:disabled) {
    color: var(--tilie-text-muted);
    cursor: not-allowed;
  }

  .segment.checked:has(input:disabled) {
    background: var(--tilie-text-muted);
    color: var(--tilie-surface);
  }
</style>
