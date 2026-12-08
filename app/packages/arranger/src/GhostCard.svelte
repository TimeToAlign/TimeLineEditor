<svelte:options namespace="svg" />

<script lang="ts">
/*
 * The copy of a held card that follows the pointer while it is reordered,
 * then settles: from where it was dropped, where it is drawn, to its card's
 * place (`settle`), after which the copy goes and the card shows.
 */
import type { Attachment } from "svelte/attachments";
import { ghostAttributesOf } from "./blockShapes.ts";
import type { Ghost } from "./gestures/host.ts";
import { settle } from "./motion.ts";

interface Props {
  ghost: Ghost;
  /** Called with the copy that settled, once its motion ends. */
  onsettled: (settled: Ghost) => void;
}

let { ghost, onsettled }: Props = $props();

/** The motion of a settling copy (`ghost.to` set); nothing for a copy that follows the pointer. */
function settling(settled: Ghost): Attachment<SVGGElement> | undefined {
  const { to } = settled;
  if (to === null) return undefined;
  return (element) => settle(element, settled.offset, to, () => onsettled(settled));
}
</script>

<g
  class="tilie-dragged"
  transform="translate({ghost.offset.x} {ghost.offset.y})"
  pointer-events="none"
  aria-hidden="true"
  {@attach settling(ghost)}
>
  {#each ghost.descriptors as descriptor (descriptor)}
    <svelte:element this={descriptor.tag} {...ghostAttributesOf(descriptor)}
      >{descriptor.text}</svelte:element
    >
  {/each}
</g>
