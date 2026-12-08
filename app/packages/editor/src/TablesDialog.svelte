<script lang="ts">
/**
 * A native modal dialog asking, once, for what the MatchClaim table a
 * manifest names is read from, as the question says (`TableQuestion`): the
 * folder the manifest's file lies in, where it is not granted, or the
 * table's file, located by the question (Locate…), which answers at once:
 * the folder in the system's folder dialog, the file in the browser's
 * picker; a folder may also be given as the zip file packing it (Locate zip
 * file…). A URL of the table may be entered instead (a relative URL is read
 * relative to the page). `ask` resolves what they chose, or `null` when the dialog is
 * dismissed (Cancel, Escape). It is the editor's one dialog shell
 * (`ModalDialog`) holding a form.
 */
import type { Attachment } from "svelte/attachments";
import ModalDialog from "./ModalDialog.svelte";
import type { TableChoice, TableQuestion, TableRequest } from "./matchClaims.svelte.ts";
import { messageOf } from "./messages.svelte.ts";

const id = $props.id();
let shell: ReturnType<typeof ModalDialog> | undefined = $state();
/** The first button, held by an attachment; not state. */
let first: HTMLButtonElement | undefined;

const heldFirst: Attachment<HTMLButtonElement> = (element) => {
  first = element;
  return () => {
    first = undefined;
  };
};

let manifest = $state("");
/** Where the manifest names its table; `null` where it names none. */
let named: string | null = $state(null);
/** The question shown; `null` before the first is asked. */
let question = $state.raw<TableQuestion | null>(null);
/** The URL entered. */
let url = $state("");
/** Why locating failed; empty while it has not. */
let problem = $state("");
/** What answered the question shown. */
let answer: TableChoice | null = null;

/** The choice the form holds: the URL where one is entered. */
const choice: TableChoice | null = $derived.by(() => {
  const entered = url.trim();
  return entered === "" ? null : { url: entered };
});

/** The dialog's title, which names what is asked for. */
const title = $derived.by(() => {
  if (question?.kind === "folder") {
    return question.name === ""
      ? "Choose the workspace's folder"
      : `Choose the folder ${question.name}`;
  }
  if (question?.kind === "table" && question.missing !== null && named !== null) {
    return `${named} is not beside ${manifest}, at ${question.missing}`;
  }
  return `Load the MatchClaim table of ${manifest}`;
});

/** What the hint says the dialog wants. */
const hint = $derived(
  question?.kind === "folder"
    ? `Locate the folder ${manifest}'s file lies in, or the zip file packing it: its MatchClaim table is read from beside it, and so is every file of the workspace's blocks in that folder. Or enter the table's URL; a relative URL is read relative to this page.`
    : "Locate the MatchClaim table's file, or enter its URL; a relative URL is read relative to this page.",
);

/** Ask `request`'s question; a question asked while another is open dismisses that one. */
export async function ask(request: TableRequest): Promise<TableChoice | null> {
  manifest = request.manifest;
  named = request.table.url;
  question = request.question;
  url = "";
  problem = "";
  answer = null;
  const answered = await shell?.show(null, () => first);
  return answered ? answer : null;
}

/** Close the dialog answered with `value`. */
function finish(value: TableChoice): void {
  answer = value;
  shell?.accept();
}

/**
 * Let the user locate what is asked for, which answers the question: with
 * `zip`, a folder as the zip file packing it; cancelled, it stays open.
 */
async function locate(zip: boolean): Promise<void> {
  if (question === null) return;
  try {
    const located =
      zip && question.kind === "folder" ? await question.locateZip() : await question.locate();
    if (located !== null) finish(located);
  } catch (error) {
    problem = `The file could not be located: ${messageOf(error)}`;
  }
}

function onsubmit(event: SubmitEvent): void {
  event.preventDefault();
  if (choice !== null) finish(choice);
}
</script>

<ModalDialog bind:this={shell} labelledby="{id}-title" wide>
  <form {onsubmit}>
    <h2 id="{id}-title">{title}</h2>
    <p class="hint">{hint}</p>
    <div class="line">
      <button type="button" {@attach heldFirst} onclick={() => locate(false)}>Locate…</button>
      {#if question?.kind === "folder"}
        <button type="button" onclick={() => locate(true)}>Locate zip file…</button>
      {/if}
    </div>
    <fieldset>
      <legend>MatchClaim table {#if named !== null}<code>{named}</code>{/if}</legend>
      <label class="line">
        <span>URL</span>
        <input
          type="text"
          inputmode="url"
          autocomplete="url"
          bind:value={url}
          aria-label="URL of the MatchClaim table"
        />
      </label>
    </fieldset>
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
    <div class="answers">
      <button type="submit" disabled={choice === null}>Load</button>
      <button type="button" onclick={() => shell?.dismiss()}>Cancel</button>
    </div>
  </form>
</ModalDialog>

<style>
  h2 {
    margin: 0 0 var(--tilie-space-2);
    font-size: var(--tilie-font-large);
  }

  .hint {
    margin: 0 0 var(--tilie-space-3);
    color: var(--tilie-text-muted);
  }

  fieldset {
    margin: 0 0 var(--tilie-space-3);
    padding: var(--tilie-space-2) var(--tilie-space-3);
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
  }

  legend {
    padding: 0 var(--tilie-space-1);
  }

  code {
    font-size: 0.85em;
  }

  .line {
    display: flex;
    align-items: center;
    gap: var(--tilie-space-2);
    margin: var(--tilie-space-1) 0;
  }

  input {
    flex: 1;
    min-width: 0;
    font: inherit;
  }

  .problem {
    margin: 0 0 var(--tilie-space-3);
    color: var(--tilie-danger);
  }
</style>
