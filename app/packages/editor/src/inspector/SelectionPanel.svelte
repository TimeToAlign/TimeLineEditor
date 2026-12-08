<script lang="ts">
/**
 * The selection tab's panel: the title line (the word of what it shows and
 * its name), then what applies to that. It shows the effective selection
 * (`effectiveSelection`): the canvas's selection, else the innermost open
 * editor's target, else the workspace, and changes with every change of
 * the selection. From the top: the Arrangement area wherever one applies
 * (`arrangementOf`: the canvas's for the workspace and for several blocks,
 * one block's items, an open bundle editor's), the canvas's Arrange menu
 * itself (`ArrangeMenu`), so both controls show one stored state and send
 * one command, disabled while the canvas is locked as the canvas's menu
 * is; for the workspace every block with a Shown checkbox (`set` of the
 * block's `hidden`; a hidden block is kept in the workspace and drawn
 * nowhere); for one block how its manifest is written to a file, the
 * Manifest tab's switches (`ManifestFileSwitches`), disabled, as there,
 * while that tab's text holds an unapplied edit. Below them, whatever is
 * selected, a children editor's children (`children.ts`), each row
 * selecting its child on the canvas, and a flow-control editor's panel,
 * which adds flow-control elements and lists those of the root's tree
 * (`FlowControlPanel`). A choice the store refuses is posted as
 * information, as the canvas's Arrange menu posts its refusals.
 */
import type { Selection } from "@timetoalign/tilie-arranger";
import { ArrangeMenu, blocksInOrder, liveStore } from "@timetoalign/tilie-arranger";
import type { Address, Command, Store } from "@timetoalign/tilie-core";
import { addressKey } from "@timetoalign/tilie-core";
import { dispatchCommand } from "../dispatch.ts";
import { postOf } from "../messages.svelte.ts";
import { childrenOf } from "./children.ts";
import ExportSection from "./export/ExportSection.svelte";
import type { ExportSettings } from "./export/settings.svelte.ts";
import FlowControlPanel from "./FlowControlPanel.svelte";
import { flowControlOf } from "./flowControl.ts";
import ManifestFileSwitches from "./ManifestFileSwitches.svelte";
import type { ManifestText } from "./manifestText.svelte.ts";
import type { EffectiveSelection } from "./selection.ts";
import { arrangementOf, shownBlock, showsWorkspace } from "./selection.ts";
import { selectionTitle } from "./words.ts";

let {
  store,
  manifest,
  locked,
  selection,
  effective,
  exportSettings,
  onselect = () => {},
}: {
  /** The open workspace's store. */
  store: Store;
  /** The canvas's selection, whose rows are marked. */
  selection: Selection;
  /** What the tab shows: the selection's subjects, or the editor standing in for them (`effectiveSelection`). */
  effective: EffectiveSelection;
  /** The export's choices, kept while another tab is shown. */
  exportSettings: ExportSettings;
  /** Select `addresses` on the canvas: a listed child or flow-control element. */
  onselect?: (addresses: readonly Address[]) => void;
  /** The Manifest tab's text, whose unapplied edit holds the file's switches. */
  manifest: ManifestText;
  /** Whether the canvas is locked, which disables the arrangement here as on the canvas. */
  locked: boolean;
} = $props();

const uid = $props.id();

/** The store, read as Svelte state. */
const live = $derived(liveStore(store));
const view = $derived(live.view);
/** The innermost open editor, whose children or flow control the tab lists. */
const innermost = $derived(live.editing.at(-1));
const title = $derived(selectionTitle(view, effective));

const post = postOf();

/** The selected addresses, in order. */
const selected = $derived([...selection.values()]);

/** A children editor's children; `null` at other levels. */
const children = $derived(childrenOf(view, innermost));

/** A flow-control editor's tree and its flow control; `null` at other levels. */
const flow = $derived(flowControlOf(view, innermost));

/** Store `command`; a refusal goes to the message bar as information. */
function send(command: Command): void {
  dispatchCommand(store, command, post);
}

/** The Arrange menu of what the tab shows: the canvas's blocks, one block's items, or none. */
const arrange = $derived(arrangementOf(view, effective, locked, send));

/** The workspace's blocks, in the canvas's order, each named by its manifest's name, else its ID; none for anything else. */
const blocks = $derived(
  showsWorkspace(effective)
    ? blocksInOrder(view).map((block) => ({
        id: block.id,
        name: block.manifest.name ?? block.id,
        shown: block.hidden !== true,
      }))
    : [],
);

/** Show or hide block `block` (`set` of its `hidden`, undoable). */
function setShown(block: string, shown: boolean): void {
  send({ type: "set", changes: [{ target: { block }, values: { hidden: !shown } }] });
}

/** The one block shown, whose manifest file the tab states; `null` for anything else. */
const bundle = $derived(shownBlock(view, effective));
</script>

<!-- A console field: the word of what the tab shows, then its name. -->
<p class="title-line" data-testid="selection-title">
  <span class="word">{title.word}</span>
  <span class="name">{title.name}</span>
</p>

{#if arrange !== null}
  <section class="area" aria-labelledby="{uid}-arrangement" data-testid="selection-arrangement">
    <h3 id="{uid}-arrangement" class="tilie-section-heading">Arrangement</h3>
    <ArrangeMenu {...arrange} />
  </section>
{/if}

<ExportSection {live} subjects={effective.subjects} settings={exportSettings} />

{#if blocks.length > 0}
  <section class="area" aria-labelledby="{uid}-blocks" data-testid="selection-blocks">
    <h3 id="{uid}-blocks" class="tilie-section-heading">Blocks</h3>
    <ul class="rows">
      {#each blocks as block (block.id)}
        <li class="block-row" data-testid="block-row">
          <span class="name">{block.name}</span>
          <label class="shown">
            <input
              type="checkbox"
              checked={block.shown}
              aria-label="{block.name} shown"
              onchange={(event) => setShown(block.id, event.currentTarget.checked)}
            />
            Shown
          </label>
        </li>
      {/each}
    </ul>
  </section>
{/if}

{#if bundle !== null}
  <section class="area" aria-labelledby="{uid}-file" data-testid="selection-manifest-file">
    <h3 id="{uid}-file" class="tilie-section-heading">Manifest file</h3>
    <ManifestFileSwitches
      block={bundle}
      {view}
      {store}
      disabled={manifest.dirty}
      describedby={manifest.dirty ? `${uid}-file-hint` : undefined}
    />
    {#if manifest.dirty}
      <p class="hint" id="{uid}-file-hint">Apply or Revert the Manifest tab's text to switch</p>
    {/if}
  </section>
{/if}

{#if children !== null}
  <section class="area" aria-labelledby="{uid}-children" data-testid="selection-children">
    <h3 id="{uid}-children" class="tilie-section-heading">Children</h3>
    {#if children.rows.length === 0}
      <p class="hint">No children.</p>
    {:else}
      <ul class="rows">
        {#each children.rows as row (row.id)}
          {@const pressed = selection.has(addressKey(row.address))}
          <li class={{ row: true, selected: pressed }} data-testid="child-row">
            <button
              type="button"
              class="select"
              aria-pressed={pressed}
              onclick={() => onselect([row.address])}
            >
              <span class="name">{row.name}</span>
              <span class="at">
                at {row.offset}{row.offsetUnit === "" ? "" : ` ${row.offsetUnit}`}{row.length === ""
                  ? ""
                  : `, ${row.length}${row.unit === "" ? "" : ` ${row.unit}`} long`}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

{#if flow !== null}
  <FlowControlPanel {store} shown={flow} {selected} {onselect} />
{/if}

<style>
  /* The title line's typewriter face, bundled so that it looks the same everywhere. */
  @font-face {
    font-family: "TiLiE Plex Mono";
    font-style: normal;
    font-weight: 400;
    font-display: swap;
    src: url("../../fonts/IBMPlexMono-Regular.woff2") format("woff2");
  }

  p {
    margin: 0;
  }

  /* A console field: an inset, recessed line set in the typewriter face. */
  .title-line {
    display: flex;
    align-items: baseline;
    gap: 1ch;
    min-width: 0;
    padding: var(--tilie-space-2) var(--tilie-space-3) var(--tilie-space-2);
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
    background: var(--tilie-background);
    box-shadow:
      inset 0 1px 3px rgba(40, 32, 16, 0.14),
      inset 0 0 0 1px rgba(255, 255, 255, 0.6);
    color: var(--tilie-text);
    font-family: "TiLiE Plex Mono", ui-monospace, monospace;
    line-height: 1.3;
  }

  /* The level's word: capitals, spaced out, quieter than the name. */
  .title-line .word {
    flex: none;
    color: var(--tilie-text-muted);
    font-size: var(--tilie-font-small);
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .title-line .name {
    overflow: hidden;
    font-size: var(--tilie-font-large);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .area {
    display: flex;
    flex-direction: column;
    gap: var(--tilie-space-1);
  }

  h3 {
    margin: 0;
  }

  .hint,
  .at {
    color: var(--tilie-text-muted);
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: var(--tilie-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* One child, barred at its left while selected. */
  .row {
    border: 1px solid var(--tilie-border);
    border-left: 3px solid transparent;
    border-radius: var(--tilie-radius);
  }

  .row.selected {
    border-left-color: var(--tilie-text);
  }

  .select {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--tilie-space-2);
    width: 100%;
    padding: var(--tilie-space-1) 0.4rem;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  /* One block: its name, then whether it is shown. */
  .block-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--tilie-space-2);
    padding: var(--tilie-space-1) 0.4rem;
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
  }

  .shown {
    flex: none;
    display: flex;
    align-items: baseline;
    gap: var(--tilie-space-1);
  }

  .select[aria-pressed="true"] .name {
    font-weight: 600;
  }

  .name {
    overflow-wrap: anywhere;
  }
</style>
