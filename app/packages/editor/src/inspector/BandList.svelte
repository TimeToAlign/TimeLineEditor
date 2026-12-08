<script lang="ts">
/**
 * The band list of a selected timeline, group or bundle in the Properties tab
 * (`display.ts` `bandList`), every timeline alike (a root's, a child's, a
 * virtual timeline's): a table "Bands", one row per band in the timeline's
 * band order, its word and its Visible control (`ReachToggle`): the band's
 * own box, and where the timeline has descendants the tree's box beside it,
 * the same display `within` the timeline, mixed while its bands differ. A
 * bundle's rows are one per facet, each one box reaching every band of the
 * facet holding something whose bands its block lays out, mixed while they
 * differ. A group's rows are the bundle's, each box reaching the bands of
 * its facet that the group's frame holds.
 * A virtual timeline's list has the column "From the sources": per band
 * one box showing that band of every chunk's window (`BandRow.sources`),
 * a press sending its one `style` (`controlCommand`).
 * No box is ever disabled: a band showing nothing now has its hint under
 * its word. A change of either box sends the press's `style`s
 * (`bandCommands`, read on the block drawn at the canvas's pane, or
 * `controlCommand`) the one way, as one step, atomic (`Store.edit`): in
 * the innermost open editor, else in the timeline's editor, a virtual
 * timeline's included, else, for a group's row, in the group's, else in
 * the bundle's; a refusal is posted as information.
 */
import type { Address, Block, Store, StyleCommand, View } from "@timetoalign/tilie-core";
import { editorKindOf, isCommandError } from "@timetoalign/tilie-core";
import { postOf } from "../messages.svelte.ts";
import { paneOf } from "../pane.ts";
import type { BandRow, Control, Reach } from "./display.ts";
import { bandCommands, controlCommand } from "./display.ts";
import ReachToggle from "./ReachToggle.svelte";

let {
  view,
  store,
  block,
  rows,
}: {
  view: View;
  store: Store;
  /** The block the timeline lies in. */
  block: Block;
  rows: readonly BandRow[];
} = $props();

const uid = $props.id();
const post = postOf();
/** The canvas's pane, which the block is drawn at where a press reads what is present. */
const pane = paneOf();

/**
 * Send `commands`, a press of a box of `row`, as one step: in the innermost
 * open editor, else in the timeline's or the group's editor, else in its
 * block's.
 */
function send(row: BandRow, commands: readonly StyleCommand[]): void {
  const open = store.editing.at(-1);
  const bundle: Address = { block: block.id };
  const id = row.timeline ?? row.group;
  const owner: Address | null = id === null ? null : { ...bundle, id };
  const target =
    open?.target ?? (owner === null || isCommandError(editorKindOf(view, owner)) ? bundle : owner);
  const refusal = store.edit(target, commands, open?.kind);
  if (refusal !== null) post("info", refusal.message);
}

/** Send the press of `row`'s first box (its own, the group's or the bundle's), or of its tree's. */
function press(row: BandRow, box: Reach): void {
  const control = box === "tree" ? row.tree : row.control;
  if (control !== null) send(row, bandCommands(view, block, control, pane));
}

/** The ID of the hint of `row`'s box of `reach`, or of its "From the sources" box. */
const hintId = (row: BandRow, reach: Reach | "sources"): string => `${uid}-${row.facet}-${reach}`;

/** Whether the list shows the column "From the sources": a virtual timeline's rows hold its switch. */
const fromSources = $derived(rows.some((row) => row.sources !== null));

/** Send the press of `row`'s "From the sources" box `control`: its one `style`. */
function pressSources(row: BandRow, control: Control): void {
  send(row, [controlCommand(view, block, control)]);
}

/** The "From the sources" box of `row` as `ReachToggle` takes it. */
function sourcesBox(row: BandRow, control: Control) {
  const label = `${control.label} from the sources visible`;
  return {
    pressed: control.pressed,
    mixed: control.mixed,
    label,
    describedby: control.hint === null ? undefined : hintId(row, "sources"),
    title: control.hint ?? label,
  };
}

/** The accessible name of a box reaching as `reach` over bands of the word `word`. */
const LABELS: { readonly [reach in Reach]: (word: string) => string } = {
  own: (word) => `${word} visible`,
  tree: (word) => `${word} with its descendants visible`,
  group: (word) => `${word} of every timeline in the group visible`,
  bundle: (word) => `${word} of every timeline visible`,
};

/** A box of `row` as `ReachToggle` takes it. */
function box(row: BandRow, control: Control, reach: Reach) {
  const label = LABELS[reach](control.label);
  return {
    pressed: control.pressed,
    mixed: control.mixed,
    label,
    describedby: control.hint === null ? undefined : hintId(row, reach),
    title: control.hint ?? (reach === "own" ? undefined : label),
  };
}
</script>

{#if rows.length > 0}
  <table class="bands" data-testid="band-list">
    <caption>Bands</caption>
    <thead>
      <tr>
        <th scope="col">Band</th>
        <th scope="col">Visible</th>
        {#if fromSources}
          <th scope="col">From the sources</th>
        {/if}
      </tr>
    </thead>
    <tbody>
      {#each rows as row (row.facet)}
        {@const own = row.control}
        {@const tree = row.tree}
        {@const sources = row.sources}
        <tr>
          <th scope="row">
            {own.label}
            {#if own.hint !== null}
              <span class="reason" id={hintId(row, row.reach)}>{own.hint}</span>
            {/if}
            {#if tree !== null && tree.hint !== null}
              <span class="reason" id={hintId(row, "tree")}>With its descendants: {tree.hint}</span>
            {/if}
            {#if sources !== null && sources.hint !== null}
              <span class="reason" id={hintId(row, "sources")}>From the sources: {sources.hint}</span>
            {/if}
          </th>
          <td>
            <ReachToggle
              name="band-visible"
              value={row.facet}
              own={box(row, own, row.reach)}
              tree={tree === null ? null : box(row, tree, "tree")}
              onpress={(reach) => press(row, reach)}
            />
          </td>
          {#if fromSources}
            <td>
              {#if sources !== null}
                {@const control = sources}
                <ReachToggle
                  name="band-sources"
                  value={row.facet}
                  own={sourcesBox(row, control)}
                  tree={null}
                  onpress={() => pressSources(row, control)}
                />
              {/if}
            </td>
          {/if}
        </tr>
      {/each}
    </tbody>
  </table>
{/if}

<style>
  .bands {
    margin-top: var(--tilie-space-2);
    border-collapse: collapse;
  }

  caption {
    color: var(--tilie-text-muted);
    text-align: start;
  }

  th,
  td {
    padding: 0.1rem var(--tilie-space-3) 0.1rem 0;
    font-weight: normal;
    text-align: start;
    vertical-align: baseline;
  }

  thead th {
    color: var(--tilie-text-muted);
  }

  /* A band showing nothing now: its hint under its word, greyed text that stays readable. */
  .reason {
    display: block;
    color: var(--tilie-text-greyed);
    font-size: var(--tilie-font-small);
    overflow-wrap: anywhere;
  }
</style>
