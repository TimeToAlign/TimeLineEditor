<script lang="ts">
/**
 * The Elisions tab (`elisions.ts`), up to four blocks, each a tile whose
 * heading is a disclosure button: the kind (Block, Timeline, Group,
 * Elision), the title and one line of essentials, the rest shown on a
 * click. The **block's** block, where the block itself is selected and
 * draws an ancestor card that reads a mode: one checkbox stating `auto` or
 * `custom` on the block's rule of every ancestor card, with a hint saying
 * that unticked the faded tracks draw at true scale and nothing is stored,
 * and that a track's own Automatic outranks it. The
 * **timeline's** block, wherever the selection lies wholly under one root
 * whose drawing carries elisions: its title naming the root; for an
 * ancestor card a checkbox drawing the root behind its groups; the mode
 * of its cards, the one radio group of the block (arrow keys move between
 * the options), each option its commands, an option that cannot be chosen
 * focusable with `aria-disabled` and a visible hint saying why; under
 * Proportional, grouped, the proportion (Automatic, or a number), the rows
 * by depth (Automatic, or the depths chosen) and what every derived
 * elision shows; under Custom the stored elisions the card draws, a click
 * selecting one, `[×]` deleting it, Add elision and Remove all. A shared
 * root, drawn once behind the groups that hang on it, offers no mode (its
 * card reads none): one line saying it is drawn once, cut by its
 * arrangement, and its stored elisions are not drawn while two or more
 * groups share it, and every stored elision of it, kept and not drawn,
 * each with a note saying so, Add elision and Remove all. Every root's
 * block lists, read-only, the gaps its card draws as layout records them,
 * each with what draws it (stored, derived, carried from its group, cut by
 * the arrangement), its timeline and its stretch; a card that reads a mode
 * has the Automatic switch, unticking which keeps the derived gaps as
 * stored elisions and states Custom: one click, two journal entries (the
 * store, then the mode), so two undos restore it; where the derived gaps
 * cannot be stored it sends nothing and shows why. The **group's** block
 * wherever the selection lies in a group's frame, or in its editor: a
 * checkbox drawing the group's elisions, its elisions, Add elision and
 * Remove all. The **elision's** block, the form of one selected elision:
 * its start and end in its timeline's unit, typed exactly, what it shows,
 * the other timelines a group elision elides, and Delete; a derived
 * elision's form is read-only. Every block is collapsed at first but the
 * one holding the selected elision and that elision's own; an action
 * taken in a block (a command, a row's click) first keeps it open, so that
 * it stays open once the selection leaves it, a Delete in the form keeping
 * open the block that held the elision, and a close by a timeline's or a
 * group's button holds there too; which blocks are open, the typed text
 * and the refusals are the inspector's `PropertyDrafts`, kept while
 * another tab is shown. Every action is one command, but unticking
 * Automatic: one `add` of the derived gaps, then one `style`. With nothing to
 * configure, one hint line.
 */

import type { Address, Block, Command, Editing, Store, View } from "@timetoalign/tilie-core";
import { addressKey, sameAddress } from "@timetoalign/tilie-core";
import type { LivePlacement } from "@timetoalign/tilie-layout";
import type { Subject } from "@timetoalign/tilie-writers";
import type { Snippet } from "svelte";
import { dispatchCommand } from "../dispatch.ts";
import { paneOf } from "../pane.ts";
import DisclosureButton from "./DisclosureButton.svelte";
import type {
  ElisionBlock,
  ElisionField,
  ElisionRow,
  ElisionWord,
  ModeOption,
  Toggle,
} from "./elisions.ts";
import {
  BLOCK_AUTOMATIC_HINT,
  BLOCK_AUTOMATIC_LABEL,
  blockElisionsOf,
  blocksOf,
  blockTileOf,
  DEFAULT_HINT,
  DEFAULT_WORDS,
  defaultsDisplayCommand,
  deleteCommand,
  depthCommand,
  depthsAutomaticCommand,
  ELISIONS_HINT,
  elisionDisplayCommand,
  elisionFormOf,
  fieldCommand,
  groupElisionsOf,
  KIND_WORDS,
  MODE_WORDS,
  ONCE_LINE,
  proportionAutomaticCommand,
  proportionCommand,
  rootElisionsOf,
  STORED_WORDS,
} from "./elisions.ts";
import { shownOf } from "./properties.ts";
import type { DraftField, FieldOwner, PropertyDrafts } from "./propertyDrafts.svelte.ts";
import DisplayToggles from "./stamps/DisplayToggles.svelte";

let {
  view,
  store,
  block,
  subjects,
  editing,
  placement,
  drafts,
  onselect,
}: {
  /** The workspace as the store holds it now. */
  view: View;
  store: Store;
  /** The block the whole selection lies in; `null` for no selection or one in several blocks. */
  block: Block | null;
  /** The selection, resolved. */
  subjects: readonly Subject[];
  /** The innermost open editor, `null` on the arranger: a group editor's group is read with nothing selected. */
  editing: Editing | null;
  /** The placement a canvas gesture shows before release; the blocks read its drawing for its block. */
  placement: LivePlacement | null;
  drafts: PropertyDrafts;
  /** Select the elision a row names on the canvas, as the one address selected. */
  onselect: (addresses: readonly Address[]) => void;
} = $props();

const uid = $props.id();
/** The canvas's pane, which every drawing read here is drawn at. */
const pane = paneOf();

/** The group whose editor is the innermost one open; `null` for none. */
const editedGroup = $derived(
  editing?.kind === "group" && editing.target.id !== undefined ? editing.target.id : null,
);

/**
 * The block and drawing the elisions are read in: the selection's, as the
 * canvas shows it, else, with nothing selected, the block of the group
 * editor open; `null` for neither.
 */
const elided = $derived.by(() => {
  if (block !== null) return { block, drawing: shownOf(view, block, placement, pane).drawing };
  if (subjects.length > 0 || editing === null || editedGroup === null) return null;
  const edited = view.blocks[editing.target.block ?? ""];
  return edited === undefined
    ? null
    : { block: edited, drawing: shownOf(view, edited, null, pane).drawing };
});

const root = $derived(
  elided === null ? null : rootElisionsOf(view, elided.block, subjects, elided.drawing),
);
const group = $derived(
  elided === null
    ? null
    : groupElisionsOf(view, elided.block, subjects, elided.drawing, editedGroup),
);
const form = $derived(
  elided === null ? null : elisionFormOf(elided.block, subjects, elided.drawing),
);
const blocks = $derived(blocksOf(root, group, form));
const whole = $derived(
  elided === null ? null : blockElisionsOf(view, elided.block, subjects, elided.drawing),
);
const wholeTile = $derived(blockTileOf(whole));
const wholeKey = $derived(whole === null ? "" : `block ${whole.block}`);
/** The keys the refusals of the three parts are kept under. */
const rootKey = $derived(root === null ? "" : `root ${root.root}`);
const groupKey = $derived(group === null ? "" : `group ${group.group}`);
const formKey = $derived(form === null ? "" : addressKey(form.address));

/** The store's refusal of the last command sent, and the part it was sent from. */
let refusal = $state<{ readonly key: string; readonly message: string } | null>(null);

/** The refusal shown in the part of `key`; `null` for none. */
function problemOf(key: string): string | null {
  return refusal !== null && refusal.key === key ? refusal.message : null;
}

/**
 * Keep open the block of the part of `key`, an action being taken in it,
 * under the key it keeps (`ElisionBlock.keeps`): it stays open once the
 * selection leaves it, unless the user closes it.
 */
function keepOpen(key: string): void {
  const acted =
    key === wholeKey
      ? wholeTile
      : key === rootKey
        ? blocks.root
        : key === groupKey
          ? blocks.group
          : key === formKey
            ? blocks.form
            : null;
  if (acted !== null) drafts.open(acted.keeps, true);
}

/**
 * Open or close `shown` by its disclosure button: under its key and, for a
 * timeline's or a group's block, under the key an action keeps it open by
 * (`ElisionBlock.keeps`, its own), so that a close made while it holds the
 * selected elision still holds once the selection leaves it. The form's
 * button writes its own key only: what it keeps is the holding block's.
 */
function disclose(shown: ElisionBlock, next: boolean): void {
  drafts.open(shown.key, next);
  if (shown.kind !== "elision") drafts.open(shown.keeps, next);
}

/**
 * Send `commands` in order, stopping at a refusal, which is kept to show in
 * the part of `key`, whose block is first kept open.
 */
function send(key: string, commands: readonly (Command | null)[]): void {
  keepOpen(key);
  let message: string | null = null;
  for (const command of commands) {
    if (command === null) continue;
    message = dispatchCommand(store, command)?.message ?? null;
    if (message !== null) break;
  }
  refusal = message === null ? null : { key, message };
}

/** Show `message` in the part of `key`, whose block is first kept open, sending nothing. */
function refuse(key: string, message: string): void {
  keepOpen(key);
  refusal = { key, message };
}

/**
 * Check the radio of `stored` in the group of `input` again: a radio shows
 * what is stored until the store has taken the command its choice sends.
 */
function restore(input: HTMLInputElement, stored: string): void {
  for (const radio of document.getElementsByName(input.name)) {
    if (radio instanceof HTMLInputElement) radio.checked = radio.value === stored;
  }
}

/** Whether `address` is the one selected subject. */
function isSelected(address: Address): boolean {
  const [subject, ...others] = subjects;
  return subject !== undefined && others.length === 0 && sameAddress(subject.address, address);
}

function onFieldKey(
  event: KeyboardEvent,
  owner: FieldOwner,
  field: DraftField,
  edit: (text: string) => ReturnType<typeof fieldCommand>,
): void {
  if (event.key === "Enter") {
    event.preventDefault();
    drafts.commitField(owner, field, store, edit);
  } else if (event.key === "Escape") {
    drafts.discardField(owner, field);
  }
}

/** A checkbox shows what is stored until the store has taken the command its click sends. */
function toggled(
  event: Event & { currentTarget: HTMLInputElement },
  stored: boolean,
  key: string,
  command: Command | null,
): void {
  event.currentTarget.checked = stored;
  send(key, [command]);
}
</script>

{#snippet modes(
  options: readonly ModeOption<string>[],
  mode: string,
  words: { readonly [word: string]: string },
  key: string,
)}
  <fieldset class="mode">
    <legend>Elisions</legend>
    {#each options as option (option.mode)}
      <label class={{ held: option.reason !== null }}>
        <input
          type="radio"
          name="{uid}-{key}-mode"
          value={option.mode}
          checked={mode === option.mode}
          aria-disabled={option.reason === null ? undefined : "true"}
          aria-describedby={option.reason === null ? undefined : `${uid}-${key}-held-${option.mode}`}
          onchange={(event) => {
            restore(event.currentTarget, mode);
            send(key, option.commands);
          }}
        />
        {words[option.mode]}
      </label>
    {/each}
  </fieldset>
  {#each options as option (option.mode)}
    {#if option.reason !== null}
      <p class="hint" id="{uid}-{key}-held-{option.mode}">{words[option.mode]}: {option.reason}</p>
    {/if}
  {/each}
{/snippet}

{#snippet checkbox(toggle: Toggle, name: string, label: string, key: string)}
  <label class="check">
    <input
      type="checkbox"
      {name}
      checked={toggle.checked}
      onchange={(event) => toggled(event, toggle.checked, key, toggle.command)}
    />
    {label}
  </label>
{/snippet}

{#snippet list(rows: readonly ElisionRow[], key: string)}
  {#if rows.length > 0}
    <ul class="rows">
      {#each rows as row (addressKey(row.address))}
        <li>
          <button
            type="button"
            class="row"
            aria-pressed={isSelected(row.address)}
            onclick={() => {
              keepOpen(key);
              onselect([row.address]);
            }}
          >
            <span>{row.name}</span>
            <span>{row.timeline}</span>
            <span>{row.stretch}</span>
            {#if row.note !== null}
              <span class="note">{row.note}</span>
            {/if}
          </button>
          <button
            type="button"
            class="delete"
            aria-label="Delete the elision of {row.timeline}, {row.stretch}"
            onclick={() => send(key, [row.remove])}>×</button
          >
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet actions(add: Command | null, removeAll: Command | null, key: string)}
  <div class="actions">
    <button type="button" disabled={add === null} onclick={() => send(key, [add])}>
      Add elision
    </button>
    <button type="button" disabled={removeAll === null} onclick={() => send(key, [removeAll])}>
      Remove all
    </button>
  </div>
{/snippet}

{#snippet problem(key: string)}
  {@const message = problemOf(key)}
  {#if message !== null}
    <p class="problem" role="status">{message}</p>
  {/if}
{/snippet}

{#snippet field(
  owner: FieldOwner,
  name: DraftField,
  label: string,
  unit: string,
  stored: string,
  disabled: boolean,
  edit: (text: string) => ReturnType<typeof fieldCommand>,
)}
  {@const fieldProblem = drafts.fieldProblem(owner, name)}
  <label class="value">
    <span>{label}</span>
    <input
      type="text"
      inputmode="decimal"
      {name}
      {disabled}
      value={drafts.fieldValue(owner, name, stored)}
      aria-invalid={fieldProblem !== undefined}
      aria-describedby={fieldProblem !== undefined ? `${uid}-problem-${name}` : undefined}
      oninput={(event) => drafts.typeField(owner, name, event.currentTarget.value)}
      onkeydown={(event) => onFieldKey(event, owner, name, edit)}
      onblur={() => drafts.commitField(owner, name, store, edit)}
    />
    {#if unit !== ""}<span class="unit">{unit}</span>{/if}
  </label>
  {#if fieldProblem !== undefined}
    <p class="problem" id="{uid}-problem-{name}">{fieldProblem}</p>
  {/if}
{/snippet}

{#snippet tile(shown: ElisionBlock, part: string, testid: string, body: Snippet)}
  {@const open = drafts.opened(shown.key, shown.opened)}
  <section
    class={["tile", shown.kind]}
    aria-labelledby="{uid}-{part}-heading"
    data-testid={testid}
  >
    <h3 id="{uid}-{part}-heading">
      <DisclosureButton
        bind:expanded={() => open, (next) => disclose(shown, next)}
        controls="{uid}-{part}-region"
        testid="{testid}-expand"
      >
        <span class="kind">{KIND_WORDS[shown.kind]}</span>
        <span class="title">{shown.title}</span>
        <span class="summary">{shown.summary}</span>
      </DisclosureButton>
    </h3>
    <div class="region" id="{uid}-{part}-region" hidden={!open}>
      {@render body()}
    </div>
  </section>
{/snippet}

{#snippet rootBody()}
  {#if root !== null}
    {@const shown = root}
    {#if shown.shown !== null}
      {@render checkbox(shown.shown, "card-shown", "Draw behind its groups", rootKey)}
    {/if}
    {#if shown.automatic !== null}
      {@const automatic = shown.automatic}
      <label class="check">
        <input
          type="checkbox"
          name="elision-automatic"
          checked={automatic.checked}
          onchange={(event) => {
            event.currentTarget.checked = automatic.checked;
            if (automatic.reason === null) send(rootKey, automatic.commands);
            else refuse(rootKey, automatic.reason);
          }}
        />
        Automatic
      </label>
    {/if}
    {#if shown.mode === "once"}
      <p class="once">{ONCE_LINE}</p>
    {:else if shown.mode !== null}
      {@render modes(shown.options, shown.mode, MODE_WORDS, rootKey)}
    {/if}
    {#if shown.gaps.length > 0}
      <div class="drawn" data-testid="drawn-gaps">
        <span class="label" id="{uid}-drawn">Gaps drawn</span>
        <ul aria-labelledby="{uid}-drawn">
          {#each shown.gaps as gap (gap.key)}
            <li>
              <span class="origin">{gap.origin}</span>
              <span>{gap.timeline}</span>
              <span>{gap.stretch}</span>
              {#if gap.between !== null}
                <span>{gap.between}</span>
              {/if}
            </li>
          {/each}
        </ul>
      </div>
    {/if}
    {#if shown.proportional !== null}
      {@const settings = shown.proportional}
      <fieldset class="group">
        <legend>Proportional</legend>
        <div class="setting" role="group" aria-labelledby="{uid}-proportion">
          <span class="label" id="{uid}-proportion">Proportion</span>
          <label>
            <input
              type="checkbox"
              name="proportion-automatic"
              checked={settings.automatic}
              onchange={(event) =>
                toggled(event, settings.automatic, rootKey, proportionAutomaticCommand(shown))}
            />
            Automatic
          </label>
          {@render field(shown, "proportion", "Proportion value", "", settings.proportion, settings.automatic, (text) =>
            proportionCommand(shown, text),
          )}
        </div>
        <div class="setting depths" role="group" aria-labelledby="{uid}-rows">
          <span class="label" id="{uid}-rows">Rows</span>
          <label>
            <input
              type="checkbox"
              name="depths-automatic"
              checked={settings.depthsAutomatic}
              onchange={(event) =>
                toggled(event, settings.depthsAutomatic, rootKey, depthsAutomaticCommand(shown))}
            />
            Automatic
          </label>
          {#each settings.depths as row (row.depth)}
            {@const command = depthCommand(shown, row.depth)}
            <label class="depth">
              <input
                type="checkbox"
                name="depth"
                value={row.depth}
                checked={row.chosen}
                disabled={settings.depthsAutomatic || command === null}
                onchange={(event) => toggled(event, row.chosen, rootKey, command)}
              />
              {row.names}
            </label>
          {/each}
        </div>
        <div class="setting" role="group" aria-labelledby="{uid}-show">
          <span class="label" id="{uid}-show">Show</span>
          <DisplayToggles
            words={DEFAULT_WORDS}
            display={settings.display}
            disabled={false}
            labelledby="{uid}-show"
            ontoggle={(word: ElisionWord) => send(rootKey, [defaultsDisplayCommand(shown, word)])}
          />
        </div>
      </fieldset>
    {/if}
    {#if shown.custom !== null}
      {@const custom = shown.custom}
      <p class="count">{custom.rows.length === 1 ? "1 elision" : `${custom.rows.length} elisions`}</p>
      {@render list(custom.rows, rootKey)}
      {@render actions(custom.add, custom.removeAll, rootKey)}
    {/if}
    {@render problem(rootKey)}
  {/if}
{/snippet}

{#snippet wholeBody()}
  {#if whole !== null}
    {@render checkbox(whole.automatic, "block-elision-automatic", BLOCK_AUTOMATIC_LABEL, wholeKey)}
    <p class="hint">{BLOCK_AUTOMATIC_HINT}</p>
    {@render problem(wholeKey)}
  {/if}
{/snippet}

{#snippet groupBody()}
  {#if group !== null}
    {@const shown = group}
    {@render checkbox(shown.drawn, "frame-drawn", "Draw the group's elisions", groupKey)}
    <p class="count">{shown.count}</p>
    {@render list(shown.rows, groupKey)}
    {@render actions(shown.add, shown.removeAll, groupKey)}
    {@render problem(groupKey)}
  {/if}
{/snippet}

{#snippet formBody()}
  {#if form !== null}
    {@const shown = form}
    {@const editable = shown.stored !== null}
    {@const remove = deleteCommand(shown)}
    {@const edit = (name: ElisionField) => (text: string) => fieldCommand(shown, name, text)}
    <div class="stretch">
      {@render field(shown, "start", "From", shown.unit, shown.start, !editable, edit("start"))}
      {@render field(shown, "end", "To", shown.unit, shown.end, !editable, edit("end"))}
    </div>
    {#if !editable}
      <p class="hint">{DEFAULT_HINT}</p>
    {:else}
      <div class="setting" role="group" aria-labelledby="{uid}-elision-show">
        <span class="label" id="{uid}-elision-show">Show</span>
        <DisplayToggles
          words={STORED_WORDS}
          display={shown.display}
          disabled={false}
          labelledby="{uid}-elision-show"
          ontoggle={(word: ElisionWord) => send(formKey, [elisionDisplayCommand(shown, word)])}
        />
      </div>
      {#if shown.also !== null}
        <div class="also" data-testid="also-elides">
          <span class="label">Also elides</span>
          <ul>
            {#each shown.also as other (other.timeline)}
              <li><span>{other.timeline}</span> <span>{other.stretch}</span></li>
            {/each}
          </ul>
        </div>
      {/if}
      <button type="button" disabled={remove === null} onclick={() => send(formKey, [remove])}>
        Delete elision
      </button>
    {/if}
    {@render problem(formKey)}
  {/if}
{/snippet}

{#if wholeTile !== null}
  {@render tile(wholeTile, "block", "block-elisions", wholeBody)}
{/if}
{#if blocks.root !== null}
  {@render tile(blocks.root, "root", "elisions", rootBody)}
{/if}
{#if blocks.group !== null}
  {@render tile(blocks.group, "group", "group-elisions", groupBody)}
{/if}
{#if blocks.form !== null}
  {@render tile(blocks.form, "form", "elision-form", formBody)}
{/if}
{#if wholeTile === null && blocks.root === null && blocks.group === null && blocks.form === null}
  <p class="hint">{ELISIONS_HINT}</p>
{/if}

<style>
  /* One block: a bordered tile, its kind told by its border and its badge's shape as well as its word. */
  .tile {
    padding: var(--tilie-space-1) var(--tilie-space-2);
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
    background: var(--tilie-surface);
  }

  /* A timeline's block: a solid bar at its left. */
  .tile.timeline {
    border-left: 4px solid var(--tilie-text-greyed);
  }

  /* A group's block: dashed all round, a double bar at its left, as a frame holds several cards. */
  .tile.group {
    border-style: dashed;
    border-left: 4px double var(--tilie-text-greyed);
  }

  h3 {
    margin: 0;
    font: inherit;
    font-weight: normal;
  }

  /* The kind word, a badge: square for a timeline, round for a group, dotted for an elision. */
  .kind {
    flex: none;
    padding: 0 var(--tilie-space-1);
    border: 1px solid var(--tilie-text-greyed);
    color: var(--tilie-text-muted);
    font-size: var(--tilie-font-small);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .tile.group .kind {
    border-radius: 999px;
  }

  .tile.elision .kind {
    border-style: dotted;
    border-radius: var(--tilie-radius);
  }

  .title {
    min-width: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .summary {
    color: var(--tilie-text-muted);
  }

  .region {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--tilie-space-1);
    margin-top: var(--tilie-space-1);
  }

  /* `display` above would otherwise show the region the button hides. */
  .region[hidden] {
    display: none;
  }

  fieldset {
    margin: 0;
    padding: 0;
    border: none;
  }

  .mode {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--tilie-space-3);
  }

  legend {
    padding: 0;
    color: var(--tilie-text-muted);
    font-weight: 600;
  }

  /* Proportional's settings: one group, indented under its legend. */
  .group {
    display: flex;
    flex-direction: column;
    gap: var(--tilie-space-1);
    padding-left: var(--tilie-space-3);
    border-left: 2px solid var(--tilie-border);
  }

  .group legend {
    margin-left: calc(-1 * var(--tilie-space-3));
  }

  /* Cannot be chosen: greyed, its reason in the hint below the group. */
  label.held {
    color: var(--tilie-text-muted);
    cursor: not-allowed;
  }

  .hint,
  .count,
  .once {
    margin: 0;
    color: var(--tilie-text-muted);
  }

  .setting {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--tilie-space-2);
  }

  .depths {
    align-items: flex-start;
    flex-direction: column;
    gap: 0.1rem;
  }

  .label {
    min-width: 5rem;
  }

  .rows,
  .also ul,
  .drawn ul {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    margin: 0;
    padding: 0;
    list-style: none;
    align-self: stretch;
  }

  .rows li {
    display: flex;
    gap: var(--tilie-space-1);
  }

  .row {
    display: grid;
    grid-template-columns: 2fr 2fr 2fr;
    flex: 1;
    gap: var(--tilie-space-2);
    text-align: start;
    font: inherit;
  }

  .row[aria-pressed="true"] {
    font-weight: 600;
  }

  .note {
    grid-column: 1 / -1;
    color: var(--tilie-text-muted);
  }
  .origin {
    color: var(--tilie-text-muted);
  }

  .actions {
    display: flex;
    gap: var(--tilie-space-2);
  }

  button {
    font: inherit;
  }

  .problem {
    margin: 0;
    color: var(--tilie-danger);
  }

  .stretch,
  .also,
  .drawn {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--tilie-space-2);
  }

  .value {
    display: flex;
    align-items: center;
    gap: var(--tilie-space-1);
  }

  .value input {
    width: 6rem;
    font: inherit;
  }

  .setting .value span:first-child {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
