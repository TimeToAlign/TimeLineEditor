<svelte:options namespace="svg" />

<script lang="ts">
/*
 * The ribbons and the marks over a block's drawing (`nodeMarks.ts`), whose
 * widths and dashes are divided by the canvas zoom: it is set on their layer
 * alone, so a zoom step restyles them and no element of the drawing; no
 * layer where nothing is marked.
 */
import { addressKey } from "@timetoalign/tilie-core";
import type { Drawing } from "@timetoalign/tilie-layout";
import { radiusOf, shapeOf } from "./blockShapes.ts";
import type { Entry } from "./entries.svelte.ts";
import { isBoxShape } from "./entries.svelte.ts";
import type { BandMark, Mark } from "./nodeMarks.ts";
import Ribbons from "./Ribbons.svelte";
import type { LitChunk, Ribbon } from "./ribbons.ts";

interface Props {
  drawing: Drawing;
  zoom: number;
  ribbons: readonly Ribbon[];
  lit: readonly LitChunk[];
  holding: readonly Entry[];
  selection: readonly Mark[];
  hover: readonly Mark[];
  bands: readonly BandMark[];
}

let { drawing, zoom, ribbons, lit, holding, selection, hover, bands }: Props = $props();

/** Whether anything is marked over the drawing: a ribbon, a lit chunk, a box's, a boundary's or a band's mark. */
const marked = $derived(
  ribbons.length > 0 ||
    lit.length > 0 ||
    holding.length > 0 ||
    selection.length > 0 ||
    hover.length > 0 ||
    bands.length > 0,
);
</script>

{#if marked}
  <g class="tilie-marks" style:--tilie-zoom={zoom}>
    <Ribbons {ribbons} {lit} />
    {#each holding as entry (entry.key)}
      <rect
        {...shapeOf(entry)}
        class="tilie-mark"
        data-mark="holding"
        data-marks={entry.addressKey}
        data-box={entry.role}
        aria-hidden="true"
      />
    {/each}
    {#each [...selection, ...hover] as { entry, mark } (`${mark} ${entry.key}`)}
      <svelte:element
        this={entry.descriptor.tag}
        {...shapeOf(entry)}
        class="tilie-mark"
        data-mark={mark}
        data-marks={entry.addressKey}
        data-box={isBoxShape(entry.role) ? entry.role : undefined}
        aria-hidden="true"
      />
    {/each}
    {#each bands as { band, mark } (band)}
      <rect
        class="tilie-mark"
        data-mark={mark}
        data-marks={addressKey(band.address)}
        data-box="band"
        x={band.x}
        y={band.y}
        width={band.width}
        height={band.height}
        rx={radiusOf(drawing, band)}
        aria-hidden="true"
      />
    {/each}
  </g>
{/if}
