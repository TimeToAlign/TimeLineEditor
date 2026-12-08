<script module lang="ts">
/** One entry of the menu. */
export interface MenuItem {
  readonly label: string;
  /** The shortcut as shown, e.g. `Ctrl+S`. */
  readonly shortcut?: string;
  /** The shortcut in `aria-keyshortcuts` form, e.g. `Control+S`. */
  readonly keys?: string;
  readonly disabled?: boolean;
  /** Why a disabled item does nothing, shown under its label and describing it. */
  readonly hint?: string;
  readonly run: () => void;
}
</script>

<script lang="ts">
/**
 * A menu button (the WAI-ARIA menu button pattern): a click, Enter, Space
 * or ArrowDown open the menu on its first item, ArrowUp on its last; arrows,
 * Home and End move between the items, Escape closes and returns the focus
 * to the button, Tab or a press elsewhere closes. A disabled item takes the
 * focus but does nothing; its hint, where it has one, says why.
 */
import { tick } from "svelte";

interface Props {
  label: string;
  items: readonly MenuItem[];
}

let { label, items }: Props = $props();

let open = $state(false);
let button: HTMLButtonElement | undefined = $state();
let menu: HTMLElement | undefined = $state();
const id = $props.id();

function entries(): HTMLElement[] {
  return menu === undefined ? [] : [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

async function show(at: "first" | "last"): Promise<void> {
  open = true;
  await tick();
  const all = entries();
  (at === "first" ? all[0] : all.at(-1))?.focus();
}

function close(refocus: boolean): void {
  open = false;
  if (refocus) button?.focus();
}

function choose(item: MenuItem): void {
  if (item.disabled) return;
  close(true);
  item.run();
}

function onbuttonkeydown(event: KeyboardEvent): void {
  // Enter and Space press the button, whose click opens the menu on its first item.
  if (event.key === "ArrowDown") {
    event.preventDefault();
    void show("first");
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    void show("last");
  }
}

function onmenukeydown(event: KeyboardEvent): void {
  const all = entries();
  const at = all.indexOf(document.activeElement as HTMLElement);
  const focus = (index: number) => all[(index + all.length) % all.length]?.focus();
  switch (event.key) {
    case "ArrowDown":
      focus(at + 1);
      break;
    case "ArrowUp":
      focus(at - 1);
      break;
    case "Home":
      focus(0);
      break;
    case "End":
      focus(all.length - 1);
      break;
    case "Escape":
      close(true);
      break;
    case "Tab":
      close(false);
      return;
    default:
      return;
  }
  event.preventDefault();
  event.stopPropagation();
}

/** A press outside the button and the menu closes it. */
function onwindowpointerdown(event: PointerEvent): void {
  if (!open || !(event.target instanceof Node)) return;
  if (button?.contains(event.target) || menu?.contains(event.target)) return;
  close(false);
}
</script>

<svelte:window onpointerdown={onwindowpointerdown} />

<div class="menu-button">
  <button
    type="button"
    id="{id}-button"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-controls="{id}-menu"
    bind:this={button}
    onclick={() => (open ? close(true) : show("first"))}
    onkeydown={onbuttonkeydown}>{label}</button
  >
  <ul
    id="{id}-menu"
    role="menu"
    aria-labelledby="{id}-button"
    hidden={!open}
    bind:this={menu}
    onkeydown={onmenukeydown}
  >
    {#each items as item, index (item.label)}
      {@const hint = item.disabled ? item.hint : undefined}
      <li role="none">
        <button
          type="button"
          role="menuitem"
          tabindex="-1"
          class={{ hinted: hint !== undefined }}
          aria-disabled={item.disabled ? "true" : undefined}
          aria-keyshortcuts={item.keys}
          aria-label={hint === undefined ? undefined : item.label}
          aria-describedby={hint === undefined ? undefined : `${id}-hint-${index}`}
          onclick={() => choose(item)}
        >
          <span>{item.label}</span>
          {#if item.shortcut}<kbd>{item.shortcut}</kbd>{/if}
          {#if hint !== undefined}<span class="hint" id="{id}-hint-{index}">{hint}</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
</div>

<style>
  .menu-button {
    position: relative;
  }

  button {
    font: inherit;
    color: inherit;
    cursor: pointer;
  }

  [aria-haspopup] {
    padding: 0.1rem var(--tilie-space-2);
    border: 1px solid transparent;
    border-radius: var(--tilie-radius);
    background: none;
    font-size: var(--tilie-font-body);
  }

  [aria-haspopup]:hover,
  [aria-expanded="true"] {
    background: var(--tilie-tint);
  }

  ul {
    position: absolute;
    top: calc(100% + 2px);
    left: 0;
    z-index: 30;
    min-width: 15rem;
    margin: 0;
    padding: var(--tilie-space-1) 0;
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
    background: var(--tilie-surface);
    box-shadow: var(--tilie-shadow);
    list-style: none;
  }

  ul[hidden] {
    display: none;
  }

  [role="menuitem"] {
    display: flex;
    justify-content: space-between;
    gap: 1.5rem;
    width: 100%;
    padding: var(--tilie-space-1) var(--tilie-space-3);
    border: none;
    background: none;
    font-size: var(--tilie-font-body);
    text-align: left;
  }

  [role="menuitem"]:hover,
  [role="menuitem"]:focus {
    background: var(--tilie-accent-tint);
  }

  [role="menuitem"][aria-disabled="true"] {
    color: var(--tilie-text-greyed);
    cursor: default;
  }

  kbd {
    font-family: inherit;
    color: var(--tilie-text-muted);
  }

  .hinted {
    flex-wrap: wrap;
  }

  .hint {
    flex-basis: 100%;
    max-width: 15rem;
    color: var(--tilie-text-muted);
    font-size: var(--tilie-font-small);
  }
</style>
