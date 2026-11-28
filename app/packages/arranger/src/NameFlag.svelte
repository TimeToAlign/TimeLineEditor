<svelte:options namespace="svg" />

<script lang="ts">
/*
 * A cut name shown whole while the pointer is on it (`nameFlag.ts`), as if
 * the name grew in place: its whole text on an unedged box filled as the
 * box holding the name is, covering what lies to its right. An overlay over
 * a block's drawing, drawn above the rest of it without an address and
 * letting the pointer through, never part of the drawing or its exports.
 */
import { attributeText } from "@timetoalign/tilie-writers";
import type { NameFlag } from "./nameFlag.ts";

let { flag }: { flag: NameFlag } = $props();
</script>

<g class="tilie-name-flag" data-testid="name-flag" pointer-events="none" aria-hidden="true">
  <rect
    class="tilie-name-flag-box"
    x={attributeText(flag.box.x)}
    y={attributeText(flag.box.y)}
    width={attributeText(flag.box.width)}
    height={attributeText(flag.box.height)}
    fill={flag.box.fill}
  />
  <text {...flag.attributes}>{flag.text}</text>
</g>
