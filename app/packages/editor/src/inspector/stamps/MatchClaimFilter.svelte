<script lang="ts">
/**
 * The Matchstamp tab's MatchClaim filter, at the pane's bottom: the block's
 * table (Load MatchClaims…, the table's manual route: the user chooses the
 * MatchClaim table, read through the server; once a belief changed it,
 * Save MatchClaims… saves
 * the new file, never the workspace; Load MatchClaims… over a changed table
 * first asks to save it; while the block's table is read, Load
 * MatchClaims… is disabled and says which file is read), its timelines
 * and the belief filter, one toggle per belief state (true, undecided,
 * unlikely, false; the Timestamp tab's toggles), stored per block in the
 * workspace's settings.
 */
import type { LiveStore } from "@timetoalign/tilie-arranger";
import type { BeliefState, Manifest, TimelineManifest } from "@timetoalign/tilie-core";
import { BELIEF_STATES, matchClaimFilterOf } from "@timetoalign/tilie-core";
import ConfirmDialog from "../../ConfirmDialog.svelte";
import type { MatchClaimTables } from "../../matchClaims.svelte.ts";
import { saveFailure, unsavedQuestion } from "../../matchClaims.svelte.ts";
import { messageOf, postOf } from "../../messages.svelte.ts";
import DisplayToggles from "./DisplayToggles.svelte";

interface Props {
  /** The open workspace's store, read as Svelte state. */
  live: LiveStore;
  /** The block whose MatchClaims are filtered; `null` while none is. */
  blockId: string | null;
  /** Its manifest. */
  manifest: Manifest | undefined;
  /** The MatchClaim tables of the workspace's blocks. */
  tables: MatchClaimTables;
}

let { live, blockId, manifest, tables }: Props = $props();

const uid = $props.id();
const post = postOf();

/** The belief filter's toggles, one per state, in the order of `BELIEF_STATES`. */
const LABELS: Readonly<Record<BeliefState, string>> = {
  true: "True",
  undecided: "Undecided",
  unlikely: "Unlikely",
  false: "False",
};
const BELIEF_TOGGLES = BELIEF_STATES.map((word) => ({ word, label: LABELS[word] }));

const loaded = $derived(blockId === null ? null : tables.of(blockId));
/** Why no server can read a table now, `null` while one can: Load MatchClaims… is disabled, saying why. */
const unavailable = $derived(tables.unavailable);
/** The file of the block's table being read now, `null` while none is: Load MatchClaims… is disabled, saying so. */
const pending = $derived(blockId === null ? null : tables.pending(blockId));
/** What the status paragraph says of the read under way, `null` while none is (or no server can read). */
const reading = $derived(unavailable === null && pending !== null ? `Reading ${pending}…` : null);
/** The paragraph saying why Load MatchClaims… is disabled, `null` while it is not (or only while its own load runs). */
const disabledBy = $derived(
  unavailable !== null ? `${uid}-why` : reading !== null ? `${uid}-reading` : null,
);
const filter = $derived(blockId === null ? null : matchClaimFilterOf(live.view.settings, blockId));

/** Every timeline of `manifest`, roots and their children in order. */
function timelinesOf(manifest: Manifest): TimelineManifest[] {
  const walk = (timelines: readonly TimelineManifest[]): TimelineManifest[] =>
    timelines.flatMap((timeline) => [timeline, ...walk(timeline.children ?? [])]);
  return walk(manifest.timelines);
}

const timelines = $derived(manifest === undefined ? [] : timelinesOf(manifest));

/** Store `change` in the block's filter; a refusal is shown in the message bar. */
function configure(change: {
  timelines?: readonly string[] | null;
  beliefs?: readonly BeliefState[];
}): void {
  if (blockId === null || filter === null) return;
  const next = { ...filter, ...change };
  const refusal = live.store.configure({ matchClaimFilters: { [blockId]: next } });
  if (refusal !== null) post("info", `The MatchClaim filter was not changed: ${refusal.message}`);
}

/** Whether the filter shows the MatchClaims of `timeline`. */
function listed(timeline: string): boolean {
  return filter?.timelines == null || filter.timelines.includes(timeline);
}

/** Show or leave out the MatchClaims of `timeline`; every timeline listed is stated as none (`null`). */
function toggleTimeline(timeline: string): void {
  const all = timelines.map((item) => item.id);
  const current = filter?.timelines ?? all;
  const next = current.includes(timeline)
    ? current.filter((item) => item !== timeline)
    : [...current, timeline];
  configure({ timelines: all.every((item) => next.includes(item)) ? null : [...next].sort() });
}

/** Keep or leave out the MatchClaims whose state for the user is `state`; the states held in their order. */
function toggleBelief(state: BeliefState): void {
  const current = filter?.beliefs ?? [];
  configure({
    beliefs: BELIEF_STATES.filter((item) => (item === state) !== current.includes(item)),
  });
}

let loading = $state(false);
let loadButton: HTMLButtonElement | undefined = $state();
let confirm: ConfirmDialog | undefined = $state();

/** Save block `id`'s changed table, offered under its file's name; whether it was saved. */
async function saveTableOf(id: string): Promise<boolean> {
  try {
    const name = await tables.save(id);
    if (name === null) return false;
    post("info", `Saved the MatchClaims as ${name}.`);
    return true;
  } catch (error) {
    post("error", saveFailure(error));
    return false;
  }
}

/** Save the block's changed table. */
async function saveTable(): Promise<void> {
  if (blockId !== null) await saveTableOf(blockId);
}

/**
 * Whether block `id`'s table may be replaced: it is not changed, or the
 * viewer saves it (and the save is made) or discards it, asked below Load
 * MatchClaims….
 */
async function mayReplaceTable(id: string): Promise<boolean> {
  const held = tables.of(id);
  if (held === null || !held.changed) return true;
  const answer = await confirm?.ask(
    unsavedQuestion(null, [held.name]),
    ["Save", "Discard", "Cancel"],
    "Cancel",
    { anchor: loadButton ?? null, destructive: "Discard" },
  );
  if (answer === "Discard") return true;
  if (answer !== "Save") return false;
  return saveTableOf(id);
}

/**
 * Let the viewer choose the tables of the block's manifest (`choose`) and
 * read them through the server, saying what the load says.
 */
async function loadTable(): Promise<void> {
  if (blockId === null || manifest === undefined) return;
  const id = blockId;
  const held = manifest;
  if (!(await mayReplaceTable(id))) return;
  loading = true;
  try {
    const { informed, failed } = await tables.choose(id, held);
    for (const text of informed) post("info", text);
    for (const text of failed) post("error", text);
  } catch (error) {
    post("error", `The MatchClaim table could not be loaded: ${messageOf(error)}`);
  } finally {
    loading = false;
  }
}
</script>

<section class="area filter" aria-labelledby="{uid}-filter">
  <h3 id="{uid}-filter" class="tilie-section-heading">MatchClaim filter</h3>
  {#if blockId === null || filter === null}
    <p class="hint">Select a block to load its MatchClaims and set their filter.</p>
  {:else}
    <div class="table-line">
      {#if loaded === null}
        <span class="hint" data-testid="matchclaims-status">No MatchClaim table loaded.</span>
      {:else}
        <span data-testid="matchclaims-status"
          >{loaded.name}: {loaded.table.columns.rows} MatchClaims{#if loaded.changed}, changed{/if}</span
        >
        {#if loaded.changed}
          <button type="button" class="action" onclick={saveTable}>Save MatchClaims…</button>
        {/if}
      {/if}
      <button
        type="button"
        class="action"
        bind:this={loadButton}
        disabled={disabledBy !== null || loading}
        aria-describedby={disabledBy ?? undefined}
        onclick={loadTable}>Load MatchClaims…</button
      >
    </div>
    {#if unavailable !== null}
      <p class="hint" id="{uid}-why">{unavailable}</p>
    {/if}
  {/if}
  <!-- Mounted for the filter's whole life, only its text changing: a live region inserted with its text is not announced by every screen reader. -->
  <p class="hint" id="{uid}-reading" role="status">{reading ?? ""}</p>
  {#if blockId !== null && filter !== null}
    <fieldset>
      <legend>Timelines</legend>
      {#each timelines as timeline (timeline.id)}
        <label class="choice">
          <input
            type="checkbox"
            checked={listed(timeline.id)}
            onchange={() => toggleTimeline(timeline.id)}
          />
          {timeline.name ?? timeline.id}
        </label>
      {/each}
    </fieldset>
    <div class="beliefs">
      <span class="legend" id="{uid}-beliefs">Beliefs</span>
      <DisplayToggles
        words={BELIEF_TOGGLES}
        display={filter.beliefs}
        disabled={false}
        labelledby="{uid}-beliefs"
        ontoggle={toggleBelief}
      />
    </div>
  {/if}
  <ConfirmDialog bind:this={confirm} />
</section>

<style>
  /* At the pane's bottom. */
  .filter {
    position: sticky;
    bottom: 0;
    margin-top: auto;
    padding: var(--tilie-space-1) 0;
    border-top: 1px solid var(--tilie-border);
    background: var(--tilie-surface);
    font-size: var(--tilie-font-small);
  }

  .table-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--tilie-space-1) var(--tilie-space-3);
  }

  fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: var(--tilie-space-1) var(--tilie-space-3);
    margin: 0;
    padding: var(--tilie-space-1) 0 0;
    border: none;
  }

  legend,
  .legend {
    padding: 0;
    color: var(--tilie-text-muted);
  }

  .beliefs {
    display: flex;
    flex-direction: column;
    gap: var(--tilie-space-1);
    padding: var(--tilie-space-1) 0 0;
  }

  .choice {
    display: inline-flex;
    align-items: baseline;
    gap: var(--tilie-space-1);
  }
</style>
