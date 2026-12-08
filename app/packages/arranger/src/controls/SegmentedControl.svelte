<script lang="ts" generics="Value extends string">
/**
 * One choice among a few, each a segment of one bar, the chosen one filled
 * (WAI-ARIA Authoring Practices, "Radio Group"): a `radiogroup` of buttons
 * with the role `radio`, `aria-checked` on the chosen one. The group is one
 * tab stop, the chosen segment (the first enabled one where the chosen one is
 * refused);
 * Left and Up choose the previous enabled segment, Right and Down the next,
 * wrapping around, Home and End the first and the last, and focus follows
 * the choice. A refused segment is disabled and says why in its title.
 */
import type { ButtonSize, Segment } from "./buttons.ts";

interface Props {
  /** The segments, in order. */
  options: readonly Segment<Value>[];
  /** The chosen value. */
  value: Value;
  /** The group's accessible name. */
  label: string;
  /** While disabled no segment can be chosen; the chosen one stays shown. */
  disabled?: boolean;
  /** The id of what describes the group (why it is disabled), if anything. */
  describedby?: string | undefined;
  size?: ButtonSize;
  /** Called with the value chosen, after `value` took it. */
  onchoose?: (value: Value) => void;
}

let {
  options,
  value = $bindable(),
  label,
  disabled = false,
  describedby,
  size = "regular",
  onchoose,
}: Props = $props();

const enabled = $derived(options.filter((option) => option.refused === undefined));
/** The segment holding the tab stop: the chosen one, else the first enabled one. */
const stop = $derived(
  enabled.find((option) => option.value === value)?.value ?? enabled[0]?.value ?? null,
);

function choose(next: Value): void {
  value = next;
  onchoose?.(next);
}

/** A segment's keys: the arrows, Home and End choose another segment and focus it. */
function onkeydown(event: KeyboardEvent & { currentTarget: HTMLButtonElement }): void {
  if (disabled || enabled.length === 0 || event.altKey || event.ctrlKey || event.metaKey) return;
  const at = enabled.findIndex((option) => option.value === stop);
  const count = enabled.length;
  let index: number;
  switch (event.key) {
    case "ArrowLeft":
    case "ArrowUp":
      index = (at - 1 + count) % count;
      break;
    case "ArrowRight":
    case "ArrowDown":
      index = (at + 1) % count;
      break;
    case "Home":
      index = 0;
      break;
    case "End":
      index = count - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  const next = enabled[index];
  if (next === undefined) return;
  choose(next.value);
  const position = options.indexOf(next);
  event.currentTarget.parentElement
    ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    [position]?.focus();
}
</script>

<div
  class={["tilie-segments", size]}
  role="radiogroup"
  aria-label={label}
  aria-describedby={describedby}
  aria-disabled={disabled || undefined}
>
  {#each options as option (option.value)}
    <button
      type="button"
      role="radio"
      class="segment"
      value={option.value}
      aria-checked={value === option.value}
      tabindex={option.value === stop ? 0 : -1}
      title={option.refused === undefined ? option.title : `${option.label}: ${option.refused}`}
      data-testid={option.testid}
      disabled={disabled || option.refused !== undefined}
      {onkeydown}
      onclick={() => choose(option.value)}>{option.label}</button
    >
  {/each}
</div>

<style>
  .tilie-segments {
    display: inline-flex;
    border: 1px solid var(--tilie-control-edge, #8a8a8a);
    border-radius: var(--tilie-radius, 3px);
    background: var(--tilie-surface, #fff);
    overflow: hidden;
  }

  /* A host sets the least size of a segment (a canvas menu's, which a finger takes). */
  .segment {
    min-width: var(--tilie-segment-size, auto);
    min-height: var(--tilie-segment-size, auto);
    margin: 0;
    padding: 0.15rem var(--tilie-space-2, 8px);
    border: 0;
    background: transparent;
    color: var(--tilie-text, #1a1a1a);
    font: inherit;
    font-size: var(--tilie-font-body, 0.85rem);
    cursor: pointer;
  }

  .small .segment {
    font-size: var(--tilie-font-small, 12px);
  }

  .segment + .segment {
    border-left: 1px solid var(--tilie-control-edge, #8a8a8a);
  }

  .segment:hover:not(:disabled) {
    background: var(--tilie-tint, #ececec);
  }

  /* The chosen segment is filled with the accent's darker shade, white on it 6.4:1. */
  .segment[aria-checked="true"] {
    background: var(--tilie-accent-text, #0b57d0);
    color: var(--tilie-surface, #fff);
  }

  /*
   * The keyboard focus is shown twice. The group is ringed outside its edge (it clips its
   * segments, so a segment's own ring could not leave it), the ring's blue on the surface
   * around it 3.6:1; and the focused segment is ringed inside, in the ring's blue on an
   * unfilled segment, in white on the chosen one's fill (6.4:1), on which the blue would be
   * 1.75:1. The roving tab stop puts the focus on the chosen segment.
   */
  .tilie-segments:has(.segment:focus-visible) {
    outline: var(--tilie-focus-ring, 2px solid #0a84ff);
    outline-offset: var(--tilie-focus-offset, 2px);
  }

  .segment:focus-visible {
    outline: var(--tilie-focus-ring, 2px solid #0a84ff);
    outline-offset: calc(-1 * var(--tilie-focus-offset, 2px));
  }

  .segment[aria-checked="true"]:focus-visible {
    outline-color: var(--tilie-surface, #fff);
  }

  /* Only a disabled control is faded; the chosen segment stays filled. */
  .segment:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
