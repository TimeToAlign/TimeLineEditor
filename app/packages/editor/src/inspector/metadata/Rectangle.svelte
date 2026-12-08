<script lang="ts">
/**
 * One tile of the Metadata tab: one verb about one thing, collapsed to its
 * sentence (the verb in words and the thing's label, with the thumbnail of
 * the first of its things the lookup finds an image for; for the first tile, `sentence`: what the element
 * is). One click on the expand button (`DisclosureButton`) shows its pairs, property and value
 * as the file writes them, IRIs as slugs with the full IRI as their title,
 * each a separate row, each value a link out where it is a web address,
 * each with a Provenance button opening its paradata, its beliefs and the
 * actions on it (`Provenance`); then "＋ Add vocabulary". The empty "is a"
 * tile offers "State what it is". A pair without an entry is stated by the
 * manifest. Believing a stated pair false records the belief and leaves
 * the pair stated, so Remove stays an action of its own.
 */
import { canonicalText } from "@timetoalign/tilie-core";
import type { Belief } from "@timetoalign/timetoshare";
import { userOf } from "../../user.svelte.ts";
import DisclosureButton from "../DisclosureButton.svelte";
import Provenance from "../Provenance.svelte";
import { beliefOf } from "../provenance.ts";
import type { Frame, Pair, RectangleView } from "./frame.ts";
import { thumbnailsOf } from "./thumbnails.svelte.ts";

let {
  rectangle,
  frame,
  sentence,
  onbelieve,
  onremove,
  onvocabulary,
  onstate,
}: {
  rectangle: RectangleView;
  /** The element the rectangle is stated of. */
  frame: Frame;
  /** The first tile's sentence, in place of the verb and the label. */
  sentence?: string | undefined;
  onbelieve: (pair: Pair, belief: Belief) => void;
  onremove: (pair: Pair) => void;
  onvocabulary: () => void;
  /** The empty "is a" tile's "State what it is". */
  onstate?: () => void;
} = $props();

const uid = $props.id();
const thumbnails = thumbnailsOf();
const user = userOf();

/** Whether the pairs are shown. */
let expanded = $state(false);

const empty = $derived(rectangle.pairs.length === 0);
const keys = $derived(rectangle.pairs.map((pair) => canonicalText(pair)));
/** Whether any of its things is looked up, so that a thumbnail may show. */
const resolvable = $derived(thumbnails.resolvable(rectangle.things));
const image = $derived(thumbnails.imageOf(rectangle.things));
</script>

<div
  role="group"
  aria-labelledby="{uid}-heading"
  tabindex="-1"
  data-key={rectangle.key}
  class="rectangle"
  data-testid="metadata-rectangle"
  data-frame={frame.key}
>
  <h3 id="{uid}-heading" data-testid="metadata-heading">
    {#if empty}
      <span class="sentence">{sentence ?? rectangle.heading}</span>
    {:else}
      <DisclosureButton bind:expanded controls="{uid}-pairs" testid="metadata-expand">
        {#if resolvable}
          <span class="thumbnail" {@attach thumbnails.load(rectangle.things)}>
            {#if image !== null}<img src={image} alt="" width="28" height="28" />{/if}
          </span>
        {/if}
        {#if sentence !== undefined}
          <span class="sentence">{sentence}</span>
        {:else}
          <span class="words">
            <span class="verb">{rectangle.heading}</span>
            {#if rectangle.label !== null}
              <strong data-testid="metadata-label">{rectangle.label}</strong>
            {/if}
          </span>
        {/if}
      </DisclosureButton>
    {/if}
  </h3>
  {#if empty}
    <button type="button" data-testid="metadata-state" onclick={() => onstate?.()}
      >State what it is</button
    >
  {:else}
    <div id="{uid}-pairs" class="pairs" hidden={!expanded}>
      <ul data-testid="metadata-vocabulary">
        {#each rectangle.rows as row, index (keys[index])}
          {@const pair = rectangle.pairs[index]}
          {@const line = rectangle.entries[index] ?? null}
          <li>
            <span class="pair">
              <code class="property" title={row.property.iri ?? undefined}>{row.property.text}</code>
              {#if row.href !== null}
                <a href={row.href} title={row.value.iri ?? undefined} rel="noreferrer" target="_blank"
                  >{row.value.text} ↗</a
                >
              {:else}
                <code title={row.value.iri ?? undefined}>{row.value.text}</code>
              {/if}
            </span>
            {#if pair !== undefined}
              <Provenance
                subject="{row.property.text} {row.value.text}"
                {line}
                missing="No provenance entry: the manifest states it."
                mine={beliefOf(line, user.state.user)}
                onbelieve={(belief) => onbelieve(pair, belief)}
              >
                {#snippet actions()}
                  <button type="button" onclick={() => onremove(pair)}>Remove</button>
                {/snippet}
              </Provenance>
            {/if}
          </li>
        {/each}
      </ul>
      {#if rectangle.addable.length > 0}
        <button type="button" data-testid="metadata-add-vocabulary" onclick={onvocabulary}
          >＋ Add vocabulary</button
        >
      {/if}
    </div>
  {/if}
</div>

<style>
  .rectangle {
    padding: var(--tilie-space-1) var(--tilie-space-2);
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
    background: var(--tilie-surface);
  }

  h3 {
    margin: 0;
    font-size: var(--tilie-font-body);
    font-weight: normal;
  }

  .thumbnail:empty {
    display: none;
  }

  img {
    display: block;
    object-fit: cover;
    border-radius: var(--tilie-radius);
  }

  .pairs {
    margin-top: var(--tilie-space-1);
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: var(--tilie-space-1);
    margin: 0 0 var(--tilie-space-1);
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--tilie-space-1) 0.4rem;
    padding: var(--tilie-space-1) 0.35rem;
    border: 1px solid var(--tilie-border);
    border-radius: var(--tilie-radius);
    background: var(--tilie-background);
    overflow-wrap: anywhere;
  }

  .pair {
    flex: 1 1 auto;
    min-width: 0;
    color: var(--tilie-text-muted);
  }

  .property {
    color: var(--tilie-text-muted);
  }

  code,
  a {
    font-family: ui-monospace, "DejaVu Sans Mono", Menlo, Consolas, monospace;
    font-size: var(--tilie-font-small);
  }

  a {
    color: var(--tilie-accent-text);
  }

  button {
    padding: 0.1rem var(--tilie-space-2);
    border: 1px solid var(--tilie-control-edge);
    border-radius: var(--tilie-radius);
    background: var(--tilie-surface);
    font: inherit;
    font-size: var(--tilie-font-small);
    color: inherit;
    cursor: pointer;
  }

  [hidden] {
    display: none;
  }
</style>
