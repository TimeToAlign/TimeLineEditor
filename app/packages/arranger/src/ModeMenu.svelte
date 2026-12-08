<script lang="ts" generics="Value extends string">
/*
 * A canvas's mode menu, centred above the box `bounds` on the canvas,
 * `MENU_GAP` screen pixels clear of its top at any zoom, placed by the rule
 * Svelte Flow's `NodeToolbar` uses (`getNodeToolbarTransform`) applied to
 * the box, so it follows the box through every pan, zoom and preview. A
 * single choice (`chosen`, the resize toolbar's modes) is the shared
 * segmented control, a radio group; toggles of which one or more may be on
 * (`pressed`, a selected elision's gap modes) are `ModeButtons`, which the
 * Arrange menu draws alone. What a press does is its owner's. What its
 * owner gives as `children` (the resize toolbar's flow switch) stands in the
 * same row, right of the buttons, joined to them as one panel; with no
 * entries the row holds that alone.
 */
import { useStore } from "@xyflow/svelte";
import { getNodeToolbarTransform, Position } from "@xyflow/system";
import type { Snippet } from "svelte";
import SegmentedControl from "./controls/SegmentedControl.svelte";
import type { ModeEntry } from "./ModeButtons.svelte";
import ModeButtons, { modeTitle } from "./ModeButtons.svelte";

interface Props {
  /** The toolbar's accessible name. */
  label: string;
  /** The buttons, in order. */
  entries: readonly ModeEntry<Value>[];
  /** For toggles, whether a value's button shows pressed; absent for a single choice. */
  pressed?: (value: Value) => boolean;
  /** For a single choice, the value chosen; absent for toggles. */
  chosen?: Value | undefined;
  /** While disabled no button takes a press. */
  disabled: boolean;
  /** The box the menu stands above, on the canvas. */
  bounds: { x: number; y: number; width: number; height: number };
  /** The prefix of each button's test ID, followed by its value. */
  testid: string;
  onpress: (value: Value) => void;
  /** What stands right of the buttons in the same row. */
  children?: Snippet;
}

let { label, entries, pressed, chosen, disabled, bounds, testid, onpress, children }: Props =
  $props();

/** The entries as the segments of a single choice, each titled and named for tests as a button is. */
const segments = $derived(
  entries.map((entry) => ({
    value: entry.value,
    label: entry.label,
    title: modeTitle(entry),
    testid: `${testid}-${entry.value}`,
    ...(entry.refused === undefined ? {} : { refused: entry.refused }),
  })),
);

/** How far above the box, in screen pixels, the menu sits: Svelte Flow's `NodeToolbar` default. */
const MENU_GAP = 10;

const flow = useStore();

const transform = $derived(
  getNodeToolbarTransform(bounds, flow.viewport, Position.Top, MENU_GAP, "center"),
);
</script>

<div class="mode-menu" style:transform>
  {#if entries.length > 0}
    {#if pressed !== undefined}
      <ModeButtons {label} {entries} {pressed} {disabled} {testid} {onpress} />
    {:else if chosen !== undefined}
      <SegmentedControl options={segments} value={chosen} {label} {disabled} onchoose={onpress} />
    {/if}
  {/if}
  {@render children?.()}
</div>

<style>
  /* Above the nodes' renderer (z-index 4), where Svelte Flow's panels lie. */
  .mode-menu {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 5;
    display: flex;
    align-items: stretch;
  }

  /* A segment is as large as a canvas menu's button, a target a finger can take. */
  .mode-menu {
    --tilie-segment-size: 32px;
  }

  /* Panels side by side in the row are drawn as one: one border between them, square inner corners. */
  .mode-menu > :global(.tilie-segments:has(+ .tilie-menu)),
  .mode-menu > :global(.tilie-menu:has(+ .tilie-menu)) {
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }

  .mode-menu > :global(.tilie-segments + .tilie-menu),
  .mode-menu > :global(.tilie-menu + .tilie-menu) {
    border-left: 0;
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
  }
</style>
