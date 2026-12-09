<script lang="ts">
/**
 * Find in the editor's header: the field "Find timelines and groups" and
 * its list of what the text finds (`findEntries`), one group of options per
 * block, after the WAI-ARIA Authoring Practices "Combobox Pattern": the
 * focus stays in the field, which names the active option through
 * `aria-activedescendant`. The arrow keys move over the enabled options and
 * skip those of hidden blocks; Enter or a click chooses one (`onchoose`).
 * Choosing an entry and focusing the field through `focus` empty it;
 * Escape empties it and gives the focus back to where it came from, else to
 * `onleave`.
 */
import type { Address, FoundEntry, View } from "@timetoalign/tilie-core";
import { findEntries } from "@timetoalign/tilie-core";
import type { Attachment } from "svelte/attachments";
import { announcement } from "./combobox/keys.ts";

interface Props {
  /** The workspace whose blocks are searched. */
  view: View;
  /** Choose the group or timeline at `address` (`{block, id}`). */
  onchoose: (address: Address) => void;
  /** Take the focus where Escape finds no element it came from. */
  onleave: () => void;
}

let { view, onchoose, onleave }: Props = $props();

const LABEL = "Find timelines and groups";
/** What an entry of a hidden block states after its kind. */
const HIDDEN = ". Its block is hidden.";
const id = $props.id();
let text = $state("");
let open = $state(false);
/** The active option's index among `options`; `null` for none. */
let active: number | null = $state(null);
/** The element the focus came from, given back on Escape; not state. */
let returnTo: HTMLElement | null = null;
/** The field, held by an attachment for `focus`; not reactive. */
let input: HTMLInputElement | undefined;

const blocks = $derived(findEntries(view, text));
/** Every option in the order shown, each with its block's hidden flag. */
const options = $derived(
  blocks.flatMap(({ hidden, entries }) => entries.map((entry) => ({ entry, hidden }))),
);
const current = $derived(
  active !== null && active < options.length && !options[active]?.hidden ? active : null,
);
const expanded = $derived(open && text !== "");
const status = $derived(expanded ? announcement(options.length, false) : "");

/** Focus the field, emptied, as / reaches it. */
export function focus(): void {
  clear();
  input?.focus();
}

/** Empty the field and close its list. */
function clear(): void {
  text = "";
  open = false;
  active = null;
}

const held: Attachment<HTMLInputElement> = (element) => {
  input = element;
  return () => {
    input = undefined;
  };
};

/** Scroll option `index` into view whenever it becomes the active one. */
function shown(index: number): Attachment<HTMLElement> {
  return (element) => {
    if (current === index) element.scrollIntoView({ block: "nearest" });
  };
}

/** The words naming an entry's kind, and a child's parent. */
function kindOf(entry: FoundEntry): string {
  switch (entry.kind) {
    case "group":
      return "group";
    case "root":
      return "root timeline";
    case "virtual":
      return "virtual timeline";
    case "child":
      return `child timeline of ${entry.parent}`;
  }
}

/** The option's index for `entry`, counted over every block's entries before it. */
function indexOf(entry: FoundEntry): number {
  return options.findIndex((option) => option.entry === entry);
}

/** The next enabled option from `from` in direction `step` (1 or -1), wrapping; `null` for none. */
function nextEnabled(from: number | null, step: 1 | -1): number | null {
  const count = options.length;
  for (let moved = 1; moved <= count; moved += 1) {
    const start = from ?? (step === 1 ? -1 : count);
    const index = (((start + step * moved) % count) + count) % count;
    if (!options[index]?.hidden) return index;
  }
  return null;
}

function choose(index: number): void {
  const option = options[index];
  if (option === undefined || option.hidden) return;
  clear();
  onchoose(option.entry.address);
}

function oninput(): void {
  open = true;
  active = null;
}

function onfocus(event: FocusEvent): void {
  returnTo = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
}

function onkeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  switch (event.key) {
    case "ArrowDown":
    case "ArrowUp":
      open = true;
      active = nextEnabled(current, event.key === "ArrowDown" ? 1 : -1);
      break;
    case "Enter":
      if (current === null) return;
      choose(current);
      break;
    case "Escape": {
      clear();
      const back = returnTo;
      returnTo = null;
      if (back?.isConnected) back.focus({ preventScroll: true });
      else onleave();
      break;
    }
    default:
      return;
  }
  event.preventDefault();
  event.stopPropagation();
}

function onfocusout(event: FocusEvent & { currentTarget: HTMLDivElement }): void {
  const to = event.relatedTarget;
  if (!(to instanceof Node && event.currentTarget.contains(to))) {
    open = false;
    active = null;
  }
}

/** Pressing anywhere in the popup keeps the focus in the field. */
const keepFocus: Attachment<HTMLElement> = (element) => {
  const kept = (event: Event) => event.preventDefault();
  element.addEventListener("pointerdown", kept);
  element.addEventListener("mousedown", kept);
  return () => {
    element.removeEventListener("pointerdown", kept);
    element.removeEventListener("mousedown", kept);
  };
};
</script>

<div class="find" {onfocusout}>
  <input
    {@attach held}
    type="text"
    role="combobox"
    autocomplete="off"
    spellcheck="false"
    aria-label={LABEL}
    aria-autocomplete="list"
    aria-expanded={expanded}
    aria-controls="{id}-listbox"
    aria-activedescendant={expanded && current !== null ? `${id}-option-${current}` : undefined}
    placeholder="Find…"
    bind:value={text}
    {oninput}
    {onfocus}
    {onkeydown}
  />
  <!-- The options are chosen by pointer here and by keys in the field, which keeps the focus. -->
  <div class="popup" hidden={!expanded} {@attach keepFocus}>
    <div id="{id}-listbox" role="listbox" aria-label={LABEL} hidden={options.length === 0}>
      {#each blocks as found (found.block)}
        <div role="group" aria-labelledby="{id}-block-{found.block}">
          <div class="block" role="presentation" id="{id}-block-{found.block}">{found.label}</div>
          {#each found.entries as entry (entry.id)}
            {@const index = indexOf(entry)}
            <div
              {@attach shown(index)}
              id="{id}-option-{index}"
              role="option"
              tabindex="-1"
              aria-selected={index === current}
              aria-disabled={found.hidden ? true : undefined}
              class={{ active: index === current, disabled: found.hidden }}
              onpointerup={(event) => {
                if (event.button === 0) choose(index);
              }}
            >
              <span class="name">{entry.label}</span><span class="kind"
                >, {kindOf(entry)}{found.hidden ? HIDDEN : ""}</span
              >
            </div>
          {/each}
        </div>
      {/each}
    </div>
    {#if options.length === 0}
      <p class="empty">No timeline or group matches '{text}'.</p>
    {/if}
  </div>
  <div class="visually-hidden" role="status">{status}</div>
</div>

<style>
  .find {
    position: relative;
    width: 16rem;
    max-width: 30vw;
  }

  input {
    box-sizing: border-box;
    width: 100%;
    padding: 2px 0.4rem;
    border: 1px solid var(--tilie-control-edge);
    border-radius: var(--tilie-radius);
    font: inherit;
    font-size: var(--tilie-font-body);
    color: inherit;
    background: var(--tilie-surface);
  }

  /* Below the field, over the canvas. */
  .popup {
    position: absolute;
    top: calc(100% + 2px);
    left: 0;
    z-index: 100;
    box-sizing: border-box;
    min-width: 100%;
    width: max-content;
    max-width: 28rem;
    max-height: 60vh;
    overflow-y: auto;
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
    background: var(--tilie-surface);
    box-shadow: var(--tilie-shadow);
    font-size: var(--tilie-font-body);
  }

  .popup[hidden],
  [role="listbox"][hidden] {
    display: none;
  }

  [role="listbox"] {
    padding: var(--tilie-space-1) 0;
  }

  .block {
    padding: var(--tilie-space-1) var(--tilie-space-2);
    font-weight: bold;
  }

  [role="option"] {
    padding: var(--tilie-space-1) var(--tilie-space-2) var(--tilie-space-1) var(--tilie-space-4);
    cursor: pointer;
  }

  [role="option"]:hover {
    background: var(--tilie-tint);
  }

  [role="option"].active {
    background: var(--tilie-accent-tint);
    outline: 1px solid var(--tilie-selection);
    outline-offset: -1px;
  }

  [role="option"].disabled {
    color: var(--tilie-text-greyed);
    cursor: default;
  }

  [role="option"].disabled:hover {
    background: none;
  }

  .kind {
    color: var(--tilie-text-muted);
  }

  .empty {
    margin: 0;
    padding: 0.35rem var(--tilie-space-2);
    color: var(--tilie-text-muted);
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
