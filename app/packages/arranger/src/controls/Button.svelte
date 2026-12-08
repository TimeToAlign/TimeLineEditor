<script lang="ts">
/**
 * The one button of the editor and the arranger, in three variants: `primary`
 * for the action that keeps or carries out (Done, Apply), `plain` for every
 * other action, and `danger` for a destructive one alone (Discard); in two
 * sizes, `regular` and `small` (a button standing inline in a row), and
 * optionally as wide as its container. Every colour, size and the focus ring
 * come from the editor's tokens, each with its fallback for a canvas mounted
 * without the editor. Every other attribute (`aria-*`, `disabled`, `title`,
 * `data-testid`, handlers) is passed to the `<button>` as given.
 */
import type { Snippet } from "svelte";
import type { HTMLButtonAttributes } from "svelte/elements";
import type { ButtonSize, ButtonVariant } from "./buttons.ts";

interface Props extends HTMLButtonAttributes {
  /** What the button does: primary, plain or destructive; plain by default. */
  variant?: ButtonVariant;
  /** Regular by default; small for a button inline in a row. */
  size?: ButtonSize;
  /** Whether the button fills its container's width. */
  wide?: boolean;
  /** The button element, for a caller that returns focus to it. */
  ref?: HTMLButtonElement | undefined;
  children: Snippet;
}

let {
  variant = "plain",
  size = "regular",
  wide = false,
  ref = $bindable(),
  type = "button",
  class: className,
  children,
  ...rest
}: Props = $props();
</script>

<button
  bind:this={ref}
  {type}
  class={["tilie-button", variant, size, { wide }, className]}
  data-variant={variant}
  {...rest}>{@render children()}</button
>

<style>
  .tilie-button {
    box-sizing: border-box;
    padding: var(--tilie-space-1, 4px) var(--tilie-space-3, 12px);
    border: 1px solid var(--tilie-control-edge, #8a8a8a);
    border-radius: var(--tilie-radius, 3px);
    background: var(--tilie-surface, #fff);
    color: var(--tilie-text, #1a1a1a);
    font: inherit;
    font-size: var(--tilie-font-body, 0.85rem);
    line-height: 1.3;
    cursor: pointer;
  }

  /* A small button's padding follows its own size, so that it scales where its size does. */
  .tilie-button.small {
    padding: 0.1em 0.5em;
    font-size: var(--tilie-font-small, 12px);
  }

  .tilie-button.wide {
    width: 100%;
  }

  .tilie-button:hover:not(:disabled) {
    background: var(--tilie-tint, #ececec);
  }

  /* The primary button takes the accent's darker shade, white on it 6.5:1. */
  .tilie-button.primary {
    border-color: var(--tilie-accent-text, #0b57d0);
    background: var(--tilie-accent-text, #0b57d0);
    color: var(--tilie-surface, #fff);
  }

  .tilie-button.primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--tilie-accent-text, #0b57d0) 85%, black);
  }

  .tilie-button.danger {
    border-color: var(--tilie-danger, #b00020);
    background: var(--tilie-danger, #b00020);
    color: var(--tilie-surface, #fff);
  }

  .tilie-button.danger:hover:not(:disabled) {
    background: color-mix(in srgb, var(--tilie-danger, #b00020) 85%, black);
  }

  .tilie-button:focus-visible {
    outline: var(--tilie-focus-ring, 2px solid #0a84ff);
    outline-offset: var(--tilie-focus-offset, 2px);
  }

  /* A busy button ignores presses but stays enabled, so that it keeps the focus. */
  .tilie-button[aria-disabled="true"] {
    cursor: progress;
  }

  /* Only a disabled control is faded (the editor's rule for greyed text). */
  .tilie-button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
