<script lang="ts">
import type { Entry } from "@timetoalign/tilie-core";
import { isSessionEntry } from "@timetoalign/tilie-core";
import { SvelteSet } from "svelte/reactivity";
import type { JournalRow } from "./journal.ts";

let { rows }: { rows: readonly JournalRow[] } = $props();

const uid = $props.id();

/** The session rows shown expanded: view state of the panel, never stored. */
const expanded = new SvelteSet<Entry>();

function toggle(entry: Entry): void {
  if (expanded.has(entry)) expanded.delete(entry);
  else expanded.add(entry);
}

/** An id for a part of a session row; session ids are unique in the workspace. */
function idOf(entry: Entry, part: string): string | undefined {
  return isSessionEntry(entry) ? `${uid}-${part}-${entry.session}` : undefined;
}
</script>

{#snippet list(items: readonly JournalRow[], id: string | undefined)}
  <ol class="journal" {id} aria-label={id === undefined ? "Journal" : undefined}>
    {#each items as row (row.entry)}
      {@const open = expanded.has(row.entry)}
      <li data-undone={row.undone || undefined} data-earlier={row.earlier || undefined}>
        <div class="row">
          {#if row.children.length > 0}
            <button
              type="button"
              class="disclosure"
              aria-expanded={open}
              aria-controls={open ? idOf(row.entry, "changes") : undefined}
              aria-labelledby={idOf(row.entry, "text")}
              onclick={() => toggle(row.entry)}
            ></button>
          {/if}
          <time class="time">{row.time}</time>
          <span class="author">{row.author}</span>
          <span class="text" id={idOf(row.entry, "text")}>{row.text}</span>
          {#if row.undone}<span class="visually-hidden">undone</span>{/if}
        </div>
        {#if open}
          {@render list(row.children, idOf(row.entry, "changes"))}
        {/if}
      </li>
    {/each}
  </ol>
{/snippet}

{#if rows.length === 0}
  <p class="empty">No changes yet.</p>
{:else}
  {@render list(rows, undefined)}
{/if}

<style>
  .journal {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* A session's changes, under its row. */
  .journal .journal {
    padding-left: 1.25rem;
  }

  .empty {
    margin: 0;
    color: var(--tilie-text-muted);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--tilie-space-2);
    padding: var(--tilie-space-1) 0;
  }

  li + li {
    border-top: 1px solid var(--tilie-border);
  }

  /* The earlier session of the edited element, read only, set apart from the open one below it. */
  li[data-earlier] > .row {
    color: var(--tilie-text-muted);
  }

  li:not([data-earlier]) + li[data-earlier] {
    border-top: 2px solid var(--tilie-border);
  }

  /* Undone and not redone yet: muted and its sentence struck through; each row of a session on its own. */
  li[data-undone] > .row {
    color: var(--tilie-text-muted);
  }

  li[data-undone] > .row > .text {
    text-decoration: line-through;
  }

  .disclosure {
    width: 1.25rem;
    height: 1.25rem;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    align-self: center;
  }

  /* A triangle pointing right when collapsed, down when expanded. */
  .disclosure::before {
    content: "";
    display: inline-block;
    border-style: solid;
    border-width: 0.3rem 0 0.3rem 0.45rem;
    border-color: transparent transparent transparent currentColor;
    transition: transform 0.1s;
  }

  .disclosure[aria-expanded="true"]::before {
    transform: rotate(90deg);
  }

  @media (prefers-reduced-motion: reduce) {
    .disclosure::before {
      transition: none;
    }
  }

  .time {
    font-family: ui-monospace, "DejaVu Sans Mono", Menlo, Consolas, monospace;
    color: var(--tilie-text-muted);
  }

  .author {
    color: var(--tilie-text-muted);
  }

  .text {
    flex-basis: 100%;
  }

  /* Read by assistive technology, not shown: the struck-through sentence says it to the eye. */
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
