<script lang="ts">
/**
 * The inspector drawer at the canvas's right edge: the `«` tab opens it, its
 * `»` button closes it, and the choice is remembered where the editor's
 * storage says. Beside its heading it names what is selected; below, the
 * inspector, rendered only while the drawer is open. It renders from the
 * editor's drawer state (`drawerOf`): open or closed, the tab chosen, the
 * pinned timestamp and the MatchStamp shown, and what selections, clicks
 * and editors entered do to them. What else the inspector holds between
 * showings (unapplied text, drafts, open blocks, the export's choices) is
 * kept here, so closing the drawer loses none of it. The editor gives the
 * drawer the MatchClaim tables, which the inspector reads.
 */
import type { LivePlacement, Selection } from "@timetoalign/tilie-arranger";
import type { Address } from "@timetoalign/tilie-core";
import { tick } from "svelte";
import { drawerOf } from "./drawer.svelte.ts";
import { ExportSettings } from "./inspector/export/settings.svelte.ts";
import Inspector from "./inspector/Inspector.svelte";
import { ManifestText } from "./inspector/manifestText.svelte.ts";
import { PropertyDrafts } from "./inspector/propertyDrafts.svelte.ts";
import { inspectedSubject } from "./inspector/words.ts";
import type { MatchClaimTables } from "./matchClaims.svelte.ts";

interface Props {
  selection: Selection;
  /** The placement a gesture on the canvas shows before release. */
  placement: LivePlacement | null;
  /** The MatchClaim tables of the workspace's blocks; none read without a server. */
  tables: MatchClaimTables;
  /** Select `addresses` on the canvas: a row of the Elisions tab, a jump's destination. */
  onselect?: (addresses: readonly Address[]) => void;
  /** Whether the canvas is locked: the selection tab's arrangement is then disabled, as the canvas's is. */
  locked?: boolean;
}

let { selection, placement, tables, onselect, locked = false }: Props = $props();

const id = $props.id();
/** The editor's drawer state, which this renders from. */
const drawer = drawerOf();

let tab: HTMLButtonElement | undefined = $state();
let close: HTMLButtonElement | undefined = $state();
/** What the selection names, shown beside the heading. */
const subject = $derived(inspectedSubject(drawer.live.view, selection));

/** The inspector's state between showings: its typed text, its drafts and the export's choices. */
const manifest = new ManifestText();
const drafts = new PropertyDrafts();
const exportSettings = new ExportSettings();

/** Open or close the drawer and move the focus to the control that undoes it. */
async function show(next: boolean): Promise<void> {
  drawer.setOpen(next);
  await tick();
  (next ? close : tab)?.focus();
}
</script>

{#if !drawer.open}
  <button
    type="button"
    class="tab"
    aria-expanded="false"
    aria-controls="{id}-drawer"
    aria-label="Open inspector"
    title="Open inspector"
    bind:this={tab}
    onclick={() => show(true)}>«</button
  >
{/if}
<aside
  id="{id}-drawer"
  class="inspector"
  data-testid="inspector"
  aria-labelledby="{id}-heading"
  aria-describedby={subject === null ? undefined : `${id}-subject`}
  hidden={!drawer.open}
>
  <div class="head">
    <div class="title">
      <h2 id="{id}-heading">Inspector</h2>
      {#if subject !== null}
        <p id="{id}-subject" class="subject" data-testid="inspector-subject">
          {#if subject.name !== null}
            {subject.words} {subject.name}
          {:else if subject.id !== null}
            {subject.words} <code>{subject.id}</code>
          {:else}
            {subject.words}
          {/if}
        </p>
      {/if}
    </div>
    <button
      type="button"
      aria-expanded={drawer.open}
      aria-controls="{id}-drawer"
      aria-label="Close inspector"
      title="Close inspector"
      bind:this={close}
      onclick={() => show(false)}>»</button
    >
  </div>
  {#if drawer.open}
    <Inspector
      bind:this={drawer.inspector}
      live={drawer.live}
      {selection}
      {placement}
      {manifest}
      {drafts}
      {exportSettings}
      bind:picked={drawer.picked}
      bind:pin={() => drawer.pin, drawer.hold}
      timestamp={drawer.shownPin}
      bind:match={() => drawer.shownMatch, drawer.holdMatch}
      {tables}
      indexesOf={drawer.indexesOf}
      knotsOf={drawer.knotsOf}
      {onselect}
      {locked}
    />
  {/if}
</aside>

<style>
  button {
    font: inherit;
    color: inherit;
    cursor: pointer;
  }

  /* The closed drawer's tab, protruding from the canvas's right edge near the top. */
  .tab {
    position: absolute;
    top: 0.75rem;
    right: 0;
    z-index: 10;
    padding: var(--tilie-space-2) var(--tilie-space-1);
    border: 1px solid var(--tilie-border);
    border-right: none;
    border-radius: var(--tilie-radius) 0 0 var(--tilie-radius);
    background: var(--tilie-surface);
    box-shadow: 0 0 2px 1px rgba(0, 0, 0, 0.08);
  }

  .tab:hover,
  .head button:hover {
    background: var(--tilie-tint);
  }

  /* A share of the editor's width; the arranger takes the rest. */
  /* Every number the inspector shows, coordinates, values and counts, in digits of one width,
     so a column of them lines up and a count does not shift as it changes. */
  .inspector {
    font-variant-numeric: tabular-nums;
    display: flex;
    flex: none;
    flex-direction: column;
    width: clamp(22rem, 32cqw, 40rem);
    max-width: 60cqw;
    border-left: 1px solid var(--tilie-border);
    background: var(--tilie-surface);
    overflow: auto;
  }

  .inspector[hidden] {
    display: none;
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--tilie-space-1) var(--tilie-space-2) var(--tilie-space-1) var(--tilie-space-3);
  }

  /* The heading, and beside it what is being inspected. */
  .title {
    display: flex;
    align-items: baseline;
    gap: var(--tilie-space-2);
    min-width: 0;
  }

  h2 {
    flex: none;
    margin: 0;
    font-size: var(--tilie-font-body);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--tilie-text-muted);
  }

  .subject {
    margin: 0;
    overflow: hidden;
    font-size: var(--tilie-font-small);
    color: var(--tilie-text);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .subject code {
    font-family: ui-monospace, "DejaVu Sans Mono", Menlo, Consolas, monospace;
  }

  .head button {
    padding: var(--tilie-space-1) var(--tilie-space-2);
    border: 1px solid transparent;
    border-radius: var(--tilie-radius);
    background: none;
  }
</style>
