<script lang="ts">
/**
 * The Coordinates area of both stamp tabs, a bordered panel: a hint while
 * no stamp is shown, else the format switch and the stamp's values, in
 * Editor one group per timeline (a timestamp's crossed timelines, a
 * MatchStamp's timestamps), each value an exact text field beside its
 * pretty unit with three Copy columns (the value, the raw text with its
 * unit written out, the pretty text), else its text in JSON, YAML or TOML
 * with one Copy. With `edit` a value field commits on Enter or leaving it;
 * without, every field is disabled and greyed. A copy is confirmed in the
 * message bar; a refusal shows at its field. A group that says how its
 * timeline takes part (`through`, the Matchstamp tab's) carries a caption
 * under its heading; the primary coordinate (`primary`, the one the
 * stamp's wedge and labels mark) and the coordinate its MatchClaims state
 * (`claimed`) are set apart: the row bold and its group marked by a bar on
 * the left.
 */
import { Button, SegmentedControl } from "@timetoalign/tilie-arranger";
import { postOf } from "../../messages.svelte.ts";
import type { Format, Text } from "../formats.svelte.ts";
import { FORMAT_LABELS, FORMATS, isLoaded, loadCodec } from "../formats.svelte.ts";
import type { StampGroup, Through } from "../matchstampLines.ts";
import type { Result } from "../problems.ts";
import type { Copies, TimelineRows, ValueRow } from "../timestamp.ts";
import type { StampDrafts } from "./drafts.svelte.ts";

/** How the values are edited: the drafts typed into them, and the commit of one row's. */
export interface CoordinateEdit {
  readonly drafts: StampDrafts<unknown>;
  readonly commit: (row: ValueRow) => void;
}

interface Props {
  /** Which tab's Coordinates: their hint's test ID is `<kind>-hint`, their words the tab's. */
  kind: "timestamp" | "matchstamp";
  /**
   * The groups of the stamp shown; `null` while none is, the hint shown
   * instead. A MatchStamp's say how each timeline takes part.
   */
  groups: readonly (TimelineRows | StampGroup)[] | null;
  /** What to do to show a stamp. */
  hint: string;
  /** The stamp as text in `format` (its codec loaded); `null` while none is shown. */
  textOf: (format: Format) => Result<Text> | null;
  /** How the values are edited; without it they are shown disabled. */
  edit?: CoordinateEdit | undefined;
}

let { kind, groups, hint, textOf, edit }: Props = $props();

const uid = $props.id();
const post = postOf();

const READ_ONLY = "This value cannot be solved for a position, so it cannot be edited.";

/** How a group's timeline takes part, in words, under its heading; `null` for a plain group. */
function captionOf(group: TimelineRows | StampGroup): string | null {
  if (!("through" in group)) return null;
  const words: { readonly [through in Through]: string } = {
    claimed: "stated by MatchClaims",
    ancestor: "ancestor",
    crossed: "crossed by its line",
    group: `through ${group.groups.length === 1 ? "group" : "groups"} ${group.groups
      .map((name) => `'${name}'`)
      .join(", ")}`,
  };
  return words[group.through];
}

/** The words of each tab: what its format switch is called, and its stamp in a text's label. */
const WORDS = {
  timestamp: { format: "Timestamp format", stamp: "The timestamp" },
  matchstamp: { format: "MatchStamp format", stamp: "The MatchStamp" },
} as const;
const words = $derived(WORDS[kind]);

/** The Copy columns: what each copies, its heading and its buttons' title, which their label extends with the row. */
const COPY_COLUMNS: readonly {
  readonly copies: keyof Copies;
  readonly heading: string;
  readonly label: string;
}[] = [
  { copies: "value", heading: "value", label: "Copy the value" },
  { copies: "raw", heading: "value + unit", label: "Copy the value with its unit written out" },
  { copies: "pretty", heading: "pretty", label: "Copy the value with symbols" },
];

/** What the area shows: the values, or the stamp's text in a format. */
type Shown = "editor" | Format;
const SHOWN: readonly { readonly value: Shown; readonly label: string }[] = [
  { value: "editor", label: "Editor" },
  ...FORMATS.map((value) => ({ value, label: FORMAT_LABELS[value] })),
];

let shown: Shown = $state("editor");
/** Why the chosen format's codec could not be loaded; `null` while nothing failed. */
let loadFailure: string | null = $state(null);

function choose(next: Shown): void {
  shown = next;
  loadFailure = null;
  if (next === "editor" || isLoaded(next)) return;
  loadCodec(next).catch((error: unknown) => {
    if (shown === next) loadFailure = `Loading ${FORMAT_LABELS[next]} failed: ${String(error)}`;
  });
}

/** The stamp as text in the chosen format, or why it cannot be written; `null` while its codec loads. */
const text = $derived.by(() => {
  if (shown === "editor" || !isLoaded(shown)) return null;
  const written = textOf(shown);
  if (written === null) return null;
  return written.ok
    ? { ok: true as const, text: written.value.text }
    : { ok: false as const, message: written.problems.map((item) => item.message).join(" ") };
});

/**
 * The text's status line, always rendered under the format switch so that a
 * screen reader hears what arrives in it: "Loading …" while the chosen
 * format's codec loads, the refusal when the stamp cannot be written in it,
 * else empty.
 */
const status = $derived.by(() => {
  if (shown === "editor" || loadFailure !== null) return { text: "", refused: false };
  if (text === null) return { text: `Loading ${FORMAT_LABELS[shown]}…`, refused: false };
  return text.ok ? { text: "", refused: false } : { text: text.message, refused: true };
});

const drafts = $derived(edit?.drafts.drafts ?? {});
const problems = $derived(edit?.drafts.problems ?? {});

/** Enter commits a field, Escape shows what is stored again. */
function onFieldKey(event: KeyboardEvent, row: ValueRow): void {
  if (edit === undefined) return;
  if (event.key === "Enter") {
    event.preventDefault();
    edit.commit(row);
  } else if (event.key === "Escape") edit.drafts.settled(row.key);
}

/** Copy `copied`, confirming with `what` in the message bar. */
async function copy(copied: string, what: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(copied);
    post("info", `Copied ${what}.`);
  } catch {
    post("info", `Copying ${what} failed; select its text to copy it.`);
  }
}
</script>

{#snippet copyIcon()}
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
    <rect x="5.5" y="5.5" width="8" height="9" rx="1" />
    <path d="M3.5 10.5h-1v-8a1 1 0 0 1 1-1h7v1" />
  </svg>
{/snippet}

<section class="area coordinates" aria-labelledby="{uid}-coordinates">
  <h3 id="{uid}-coordinates" class="tilie-section-heading">Coordinates</h3>
  {#if groups === null}
    <p class="hint" data-testid="{kind}-hint">{hint}</p>
  {:else}
    <SegmentedControl options={SHOWN} bind:value={() => shown, choose} label={words.format} />
    <p class={["status", status.refused ? "problem text-problem" : "hint"]} role="status"
      >{status.text}</p
    >

    {#if shown === "editor"}
      <span class="visually-hidden" id="{uid}-read-only">{READ_ONLY}</span>
      <table>
        <thead>
          <tr>
            <th scope="col"><span class="visually-hidden">Label</span></th>
            <th scope="col"><span class="visually-hidden">Value</span></th>
            {#each COPY_COLUMNS as column (column.copies)}
              <th scope="col" class="copy">{column.heading}</th>
            {/each}
          </tr>
        </thead>
        {#each groups as group, g (group.key)}
          {@const through = "through" in group ? group.through : undefined}
          {@const caption = captionOf(group)}
          <tbody
            data-timeline={group.timeline}
            data-through={through}
            data-primary={group.primary === true ? "" : undefined}
          >
            <tr>
              <th colspan={2 + COPY_COLUMNS.length} scope="colgroup">{group.name}</th>
            </tr>
            {#if caption !== null}
              <tr class="through">
                <td colspan={2 + COPY_COLUMNS.length}>{caption}</td>
              </tr>
            {/if}
            {#each group.rows as row, r (row.key)}
              {@const locked = edit !== undefined && row.numberType !== null && !row.editable}
              {@const problem = `${uid}-${g}-${r}-problem`}
              {@const named = `${row.label} of ${group.name}`}
              {@const claimed = through === "claimed" && row.row.map === null}
              {@const primary = group.primary === true && row.row.map === null}
              <tr data-row={row.key} class={{ claimed, primary }}>
                <th
                  scope="row"
                  title={row.row.map ?? undefined}
                  aria-describedby={row.row.map === null ? undefined : `${uid}-${g}-${r}-id`}
                  >{row.label}</th
                >
                <td class="value" title={locked ? READ_ONLY : undefined}>
                  {#if row.numberType === null}
                    <span class="text">{row.text}</span>
                  {:else}
                    <input
                      type="text"
                      size="10"
                      value={drafts[row.key] ?? row.text}
                      readonly={locked}
                      disabled={edit === undefined}
                      title={locked ? READ_ONLY : undefined}
                      aria-label={named}
                      aria-invalid={problems[row.key] !== undefined}
                      aria-describedby={locked ? `${problem} ${uid}-read-only` : problem}
                      oninput={(event) => edit?.drafts.draft(row.key, event.currentTarget.value)}
                      onkeydown={(event) => onFieldKey(event, row)}
                      onblur={() => edit?.commit(row)}
                    />
                    {#if row.unit !== null}<span class="unit">{row.unit}</span>{/if}
                  {/if}
                  <span class="problem" id={problem} role="status">{problems[row.key] ?? ""}</span>
                </td>
                {#each COPY_COLUMNS as column (column.copies)}
                  {@const copied = row.copies?.[column.copies] ?? null}
                  <td class="copy">
                    {#if copied !== null}
                      <button
                        type="button"
                        class="action icon"
                        aria-label="{column.label} of {named}"
                        title={column.label}
                        onclick={() => copy(copied, copied)}>{@render copyIcon()}</button
                      >
                    {/if}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        {/each}
      </table>
      <!-- A map's ID, its row heading's description (hidden; a title reaches no keyboard). -->
      <div hidden>
        {#each groups as group, g (group.key)}
          {#each group.rows as row, r (row.key)}
            {#if row.row.map !== null}<span id="{uid}-{g}-{r}-id">ID {row.row.map}</span>{/if}
          {/each}
        {/each}
      </div>
    {:else}
      {@const label = FORMAT_LABELS[shown]}
      {#if loadFailure !== null}
        <p class="problem" role="alert">{loadFailure}</p>
      {:else if text?.ok}
        {@const written = text.text}
        <div class="text-head">
          <Button size="small" onclick={() => copy(written, `the ${label}`)}>Copy</Button>
        </div>
        <pre aria-label="{words.stamp} as {label}">{written}</pre>
      {/if}
    {/if}
  {/if}
</section>

<style>
  /* The values: a bordered panel of their own. */
  .coordinates {
    padding: var(--tilie-space-2) 0.6rem 0.6rem;
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
  }

  input[type="text"] {
    font: inherit;
    font-variant-numeric: tabular-nums;
  }

  .value .problem {
    display: block;
    font-size: var(--tilie-font-small);
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }

  thead th {
    color: var(--tilie-text-muted);
    font-size: var(--tilie-font-small);
    font-weight: normal;
  }

  th[scope="colgroup"] {
    padding: var(--tilie-space-2) 0 var(--tilie-space-1);
    color: var(--tilie-text);
    font-weight: 600;
    text-align: left;
  }

  th[scope="row"] {
    color: var(--tilie-text-muted);
    font-weight: normal;
    text-align: left;
  }

  td,
  th[scope="row"] {
    padding: var(--tilie-space-1) 0;
    border-top: 1px solid var(--tilie-border);
  }

  .value {
    padding-left: var(--tilie-space-2);
  }

  /* How the timeline takes part: a muted caption under its heading. */
  tr.through td {
    padding: 0 0 var(--tilie-space-1);
    border-top: none;
    color: var(--tilie-text-muted);
    font-size: var(--tilie-font-small);
    font-style: italic;
  }

  /*
   * The primary coordinate and the coordinate the MatchClaims state: the group barred on the left,
   * the row bold.
   */
  tbody[data-primary] > tr > :first-child,
  tbody[data-through="claimed"] > tr > :first-child {
    padding-left: var(--tilie-space-2);
    border-left: 3px solid var(--tilie-text);
  }

  tr.primary th[scope="row"],
  tr.primary .value input,
  tr.claimed th[scope="row"],
  tr.claimed .value input {
    color: var(--tilie-text);
    font-weight: 600;
  }

  .value input {
    width: 9em;
    text-align: right;
  }

  /* Read only or not editable here: shown, copied, never edited. */
  .value input[readonly],
  .value input:disabled {
    border: 1px solid var(--tilie-border);
    background: var(--tilie-tint);
    color: var(--tilie-text-greyed);
    cursor: default;
  }

  /*
   * The editor's face, then the bundled Noto Music the canvas declares, so
   * that a pretty unit no system face maps (the whole note) is drawn alike
   * on every host.
   */
  .unit {
    margin-left: var(--tilie-space-1);
    color: var(--tilie-text-muted);
    font-family: system-ui, "TiLiE Noto Music", sans-serif;
  }

  .copy {
    width: 1%;
    padding-left: var(--tilie-space-2);
    text-align: center;
    white-space: nowrap;
  }

  button.icon {
    display: inline-flex;
    padding: var(--tilie-space-1);
    line-height: 0;
  }

  button.icon svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.2;
  }

  .text-head {
    display: flex;
    justify-content: flex-end;
  }

  pre {
    margin: 0;
    padding: var(--tilie-space-2);
    overflow-x: auto;
    border-radius: var(--tilie-radius);
    background: var(--tilie-background);
    font-family: ui-monospace, "DejaVu Sans Mono", Menlo, Consolas, monospace;
    font-size: var(--tilie-font-small);
    user-select: all;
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
