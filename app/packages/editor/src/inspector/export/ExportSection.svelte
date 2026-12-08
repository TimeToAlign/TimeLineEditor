<script lang="ts">
/**
 * The export section: what is selected, or the whole canvas, written as an
 * SVG file, a PNG image or TikZ, in the browser alone. A format switch, the
 * file's name, the chosen format's options, then Export (a download) and
 * Copy (the clipboard). The choices live in `settings`, which a host keeps
 * so that they survive the section leaving the page. Nothing is written
 * until Export or Copy is pressed; the PNG size shown needs only the page's.
 */
import type { LiveStore, Subject } from "@timetoalign/tilie-arranger";
import { SegmentedControl } from "@timetoalign/tilie-arranger";
import { assertNever } from "@timetoalign/tilie-core";
import { fontMetrics } from "@timetoalign/timetoshare";
import { download } from "../../files.ts";
import { messageOf, postOf } from "../../messages.svelte.ts";
import { paneOf } from "../../pane.ts";
import { BUNDLED_FONTS } from "./fonts.ts";
import { copyExport, type ExportFormat, exportFile, extensionOf, pageOf } from "./output.ts";
import { type ExportScope, exportScope } from "./scope.ts";
import { ExportSettings } from "./settings.svelte.ts";
import {
  isScale,
  pngSize,
  scaleForDpi,
  scaleForHeight,
  scaleForWidth,
  sizeVerdict,
} from "./size.ts";

let {
  live,
  subjects,
  settings = new ExportSettings(),
}: {
  /** The open workspace's store, read as Svelte state. */
  live: LiveStore;
  /** The selection resolved by the arranger; none for the whole canvas. */
  subjects: readonly Subject[];
  /** The choices, kept by the host while the section is not shown. */
  settings?: ExportSettings;
} = $props();

const uid = $props.id();
const post = postOf();
const pane = paneOf();

const FORMATS: readonly { readonly value: ExportFormat; readonly label: string }[] = [
  { value: "svg", label: "SVG" },
  { value: "png", label: "PNG" },
  { value: "tikz", label: "TikZ" },
];

/** The quick scales of the PNG image. */
const QUICK_SCALES = [1, 2, 4] as const;

/** The PNG fields linked through the scale. */
type SizeField = "scale" | "width" | "height" | "dpi";

const scope = $derived(
  exportScope(live.view, subjects, fontMetrics, pane, live.editing.at(-1) ?? null),
);
const sheet = $derived(scope === null ? null : pageOf(scope));
const size = $derived(sheet === null ? null : pngSize(sheet.width, sheet.height, settings.scale));
const verdict = $derived(size === null ? null : sizeVerdict(size));
const extension = $derived(extensionOf(settings));
/** The PNG size's warning, said under the options; empty when there is none. */
const warning = $derived(
  settings.format === "png" && verdict?.level === "warning" ? `Warning: ${verdict.text}` : "",
);

/** Why nothing can be exported or copied now; `null` when it can. */
const reason = $derived.by(() => {
  if (scope === null) {
    return Object.keys(live.view.blocks).length === 0
      ? "Nothing to export: the workspace holds no block."
      : "Nothing to export: every block is hidden.";
  }
  if (settings.format === "png" && verdict?.level === "refused") return verdict.text;
  return null;
});

/** Whether an export or a copy is under way. */
let busy = $state(false);

/** The PNG field being typed into and its text, kept as typed; `null` while none is. */
let typing: { readonly field: SizeField; readonly text: string } | null = $state(null);

/** The TikZ writer's refusal of the font directory, until the directory changes. */
let directoryError: string | null = $state(null);

const round = (value: number, places: number) => String(Number(value.toFixed(places)));

/** The scale the text `text` typed into `field` asks for; `null` where it asks for none. */
function scaleFrom(field: SizeField, text: string): number | null {
  const value = text.trim() === "" ? Number.NaN : Number(text);
  if (sheet === null) return null;
  switch (field) {
    case "scale":
      return isScale(value) ? value : null;
    case "width":
      return scaleForWidth(sheet.width, value);
    case "height":
      return scaleForHeight(sheet.height, value);
    case "dpi":
      return scaleForDpi(value);
    default:
      return assertNever(field);
  }
}

/** What the field `field` shows: the text typed into it, else its value at the scale. */
function shown(field: SizeField): string {
  if (typing?.field === field) return typing.text;
  if (size === null) return "";
  switch (field) {
    case "scale":
      return round(settings.scale, 4);
    case "width":
      return String(size.width);
    case "height":
      return String(size.height);
    case "dpi":
      return round(size.dpi, 2);
    default:
      return assertNever(field);
  }
}

function typed(field: SizeField, text: string): void {
  typing = { field, text };
  const scale = scaleFrom(field, text);
  if (scale !== null) settings.scale = scale;
}

function quick(scale: number): void {
  typing = null;
  settings.scale = scale;
}

const SIZE_FIELDS: readonly {
  readonly field: SizeField;
  readonly label: string;
  readonly min: string;
  readonly step: string;
}[] = [
  { field: "scale", label: "Scale (×)", min: "0", step: "any" },
  { field: "width", label: "Width (px)", min: "1", step: "1" },
  { field: "height", label: "Height (px)", min: "1", step: "1" },
  { field: "dpi", label: "Resolution (dpi)", min: "1", step: "any" },
];

/**
 * Run `action` on `scope`, the section busy meanwhile; a press while busy,
 * or with nothing to export, does nothing. `action` is called at once,
 * within the press, so a copy still counts as asked for by it. A failure is
 * posted as an error, after `failed`.
 */
async function working(
  failed: string,
  action: (scope: ExportScope) => Promise<void>,
): Promise<void> {
  if (busy || scope === null || reason !== null) return;
  busy = true;
  try {
    await action(scope);
  } catch (error) {
    post("error", `${failed}: ${messageOf(error)}`);
  } finally {
    busy = false;
  }
}

function exported(): Promise<void> {
  return working("The file was not exported", async (at) => {
    const result = await exportFile(at, settings, BUNDLED_FONTS);
    if ("refused" in result) {
      directoryError = result.refused;
      return;
    }
    download(result.blob, result.name, result.blob.type);
  });
}

function copied(): Promise<void> {
  return working("Nothing was copied", async (at) => {
    const result = await copyExport(at, settings, BUNDLED_FONTS);
    if ("refused" in result) directoryError = result.refused;
    else if ("failed" in result) post("info", result.failed);
    else post("info", result.copied);
  });
}
</script>

<section class="area" aria-labelledby="{uid}-heading" aria-busy={busy} data-testid="export">
  <h3 id="{uid}-heading">Export</h3>
  <SegmentedControl options={FORMATS} bind:value={settings.format} label="Format" />
  <div class="line">
    <label for="{uid}-stem">File name</label>
    <span class="name">
      <input
        id="{uid}-stem"
        type="text"
        value={settings.stem ?? ""}
        placeholder={scope?.stem ?? ""}
        oninput={(event) => {
          const { value } = event.currentTarget;
          settings.stem = value === "" ? null : value;
        }}
      />
      <span class="extension">{extension}</span>
    </span>
  </div>
  {#if settings.format === "png"}
    <div class="sizes">
      {#each SIZE_FIELDS as { field, label, min, step } (field)}
        <label class="size">
          <span>{label}</span>
          <input
            type="number"
            {min}
            {step}
            value={shown(field)}
            aria-invalid={typing?.field === field && scaleFrom(field, typing.text) === null}
            oninput={(event) => typed(field, event.currentTarget.value)}
            onchange={() => (typing = null)}
          />
        </label>
      {/each}
    </div>
    <div class="quick" role="group" aria-label="Quick scales">
      {#each QUICK_SCALES as scale (scale)}
        <button type="button" aria-pressed={settings.scale === scale} onclick={() => quick(scale)}
          >{scale}×</button
        >
      {/each}
    </div>
    <div class="choices" role="radiogroup" aria-label="Background">
      <label
        ><input
          type="radio"
          name="{uid}-background"
          value="transparent"
          bind:group={settings.background}
        /> Transparent</label
      >
      <label
        ><input type="radio" name="{uid}-background" value="white" bind:group={settings.background} />
        White</label
      >
    </div>
  {:else if settings.format === "svg"}
    <div class="option">
      <label
        ><input
          type="checkbox"
          bind:checked={settings.embedFonts}
          aria-describedby="{uid}-embed-hint"
        /> Embed fonts</label
      >
      <p class="hint" id="{uid}-embed-hint">about 1 MB; looks the same in every viewer</p>
    </div>
  {:else}
    <div class="choices" role="radiogroup" aria-label="TikZ output">
      <label
        ><input type="radio" name="{uid}-tikz" value={true} bind:group={settings.standalone} /> Standalone
        LaTeX document</label
      >
      <label
        ><input type="radio" name="{uid}-tikz" value={false} bind:group={settings.standalone} /> tikzpicture
        only</label
      >
    </div>
    {#if settings.standalone}
      <label class="option"
        ><input type="checkbox" bind:checked={settings.includeFonts} /> Include the font files (ZIP)</label
      >
      {#if !settings.includeFonts}
        <div class="line">
          <label for="{uid}-directory">Font directory</label>
          <input
            id="{uid}-directory"
            type="text"
            value={settings.fontDirectory}
            aria-invalid={directoryError !== null}
            aria-describedby={directoryError === null ? undefined : `${uid}-directory-error`}
            oninput={(event) => {
              settings.fontDirectory = event.currentTarget.value;
              directoryError = null;
            }}
          />
        </div>
        {#if directoryError !== null}
          <p class="error" id="{uid}-directory-error">{directoryError}</p>
        {/if}
      {/if}
    {/if}
  {/if}
  <!-- A refused size is the reason below the buttons; a warning is said here. Both
       stay mounted, empty when there is nothing to say, so that a change is announced. -->
  <p class="hint" role="status" data-testid="export-size">{warning}</p>
  <div class="actions">
    <!-- Busy, a button is marked and ignores presses but stays enabled, so it keeps the focus. -->
    <button
      type="button"
      disabled={reason !== null}
      aria-disabled={busy}
      aria-describedby={reason === null ? undefined : `${uid}-reason`}
      onclick={exported}>Export</button
    >
    <button
      type="button"
      disabled={reason !== null}
      aria-disabled={busy}
      aria-describedby={reason === null ? undefined : `${uid}-reason`}
      onclick={copied}>Copy</button
    >
  </div>
  <p class="hint" id="{uid}-reason" role="status" data-testid="export-reason">{reason ?? ""}</p>
</section>

<style>
  p {
    margin: 0;
  }

  .area {
    display: flex;
    flex-direction: column;
    gap: var(--tilie-space-1);
  }

  h3 {
    margin: 0;
    font-size: var(--tilie-font-body);
    font-weight: 600;
  }

  .hint {
    color: var(--tilie-text-muted);
  }

  /* An empty status line takes no place in the column, and stays in the accessibility tree. */
  [role="status"]:empty {
    position: absolute;
  }

  button[aria-disabled="true"] {
    cursor: progress;
  }

  .error {
    color: var(--tilie-danger);
  }

  .line,
  .name,
  .actions,
  .quick,
  .choices {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--tilie-space-1) var(--tilie-space-2);
  }

  .name {
    flex: 1;
    flex-wrap: nowrap;
    min-width: 0;
  }

  .name input {
    flex: 1;
    min-width: 0;
  }

  .extension {
    color: var(--tilie-text-muted);
  }

  .sizes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
    gap: 0.35rem var(--tilie-space-2);
  }

  .size {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .size input {
    min-width: 0;
  }

  input[aria-invalid="true"] {
    border-color: var(--tilie-danger);
  }

  .quick button[aria-pressed="true"] {
    font-weight: 600;
  }
</style>
