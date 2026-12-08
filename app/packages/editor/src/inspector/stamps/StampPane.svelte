<script lang="ts">
/**
 * The pane of a stamp tab (Timestamp, Matchstamp): its sections one below
 * the other, and the look they share, held here once: an area's column and
 * heading, a hint, a refusal, a status line, an action button, a code
 * text. Only the classes below are styled, so that a component a section
 * holds (the format switch, the provenance details, a question) keeps its
 * own look.
 */
import type { Snippet } from "svelte";

let { children }: { children: Snippet } = $props();
</script>

<div class="pane">
  {@render children()}
</div>

<style>
  .pane {
    position: relative;
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    gap: var(--tilie-space-3);
  }

  .pane :global {
    .area {
      display: flex;
      flex-direction: column;
      gap: var(--tilie-space-2);
    }

    .area > h3,
    .area h4 {
      margin: 0;
      color: var(--tilie-text-muted);
      font-size: var(--tilie-font-small);
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
    }

    .area h4 {
      margin-top: var(--tilie-space-1);
      font-size: var(--tilie-font-small);
    }

    p.hint,
    p.problem,
    p.status {
      margin: 0;
    }

    .hint {
      color: var(--tilie-text-muted);
    }

    .problem {
      color: var(--tilie-danger);
    }

    /*
     * A live region (a refusal or a status line, `role="status"`) is always
     * rendered, so that a screen reader hears the text arriving in it; while
     * empty it takes no room and stays in the accessibility tree, never
     * `display: none`.
     */
    .problem:empty,
    .status:empty {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .stamp-code {
      font-family: ui-monospace, "DejaVu Sans Mono", Menlo, Consolas, monospace;
    }

    button.action {
      padding: 0.1rem var(--tilie-space-2);
      border: 1px solid var(--tilie-border);
      border-radius: var(--tilie-radius);
      background: var(--tilie-surface);
      font: inherit;
      font-size: var(--tilie-font-small);
      cursor: pointer;
    }

    button.action:hover:enabled {
      border-color: var(--tilie-selection);
    }

    button.action:disabled {
      cursor: not-allowed;
      opacity: 0.6;
    }
  }
</style>
