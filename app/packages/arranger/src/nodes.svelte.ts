/**
 * The canvas's nodes: the projection of the view (one node per block), and
 * the nodes Svelte Flow shows, the projection with the block under a
 * gesture drawn as the gesture's preview, or else with the block of the
 * host's transient command (`TransientCommand`) drawn as that command
 * leaves it. A preview never projects the view again: only the previewed
 * block's node is replaced. A resize's motion preview (`previewMotion`)
 * draws nothing: it shows the very node of an earlier preview, so Svelte
 * Flow and the block node see no change, and only the resized box's bounds
 * follow the pointer (the resize strategy moves the node's element itself).
 */

import type { BlockId, Editing, Selection, View } from "@timetoalign/tilie-core";
import { samePlaceKey } from "@timetoalign/tilie-core";
import type { DrawnBox, LivePlacement, PaneSource } from "@timetoalign/tilie-layout";
import { arrangedOf, keyedBox, livePlacement } from "@timetoalign/tilie-layout";
import { descriptorsOf, drawingOf, nodePosition } from "@timetoalign/tilie-writers";
import type { FontMetrics } from "@timetoalign/timetoshare";
import type { Motion } from "./gestures/host.ts";
import { motionOf } from "./gestures/host.ts";
import type { Rect } from "./marquee.ts";
import { rectOnCanvas } from "./marquee.ts";
import type { BlockNode } from "./node.ts";
import { project } from "./project.ts";

/** What the projection reads. */
export interface Projected {
  readonly view: View;
  readonly selection: Selection;
  readonly metrics: FontMetrics;
  readonly editing: Editing | null;
  /** The pane of the canvas (`Pane.view`). */
  readonly pane: PaneSource | undefined;
  /** The canvas's Svelte Flow id, naming the element that describes blocks outside the editor. */
  readonly flow: string;
}

/** The block a gesture or a transient command previews, and the view its command gives. */
export interface Preview {
  readonly id: BlockId;
  readonly view: View;
}

/**
 * The node `node` drawn as `view` holds its block: a preview's; on a canvas
 * whose blocks are arranged it keeps its packed place.
 */
function drawnAt(
  node: BlockNode,
  view: View,
  metrics: FontMetrics,
  pane: PaneSource | undefined,
): BlockNode {
  const block = view.blocks[node.id];
  if (block === undefined) return node;
  const drawing = drawingOf(block, view.graphical, metrics, undefined, pane);
  const width = drawing.width * block.scale;
  const height = drawing.height * block.scale;
  return {
    ...node,
    position: arrangedOf(view, null) === null ? nodePosition(block, drawing) : node.position,
    width,
    height,
    measured: { width, height },
    data: { ...node.data, block, drawing, descriptors: descriptorsOf(drawing) },
  };
}

/** Whether `box` is the box `motion` resizes. */
function movedBox(motion: Motion, box: DrawnBox): boolean {
  const moved = motion.box;
  if (moved.kind !== box.kind) return false;
  return moved.key === null || box.key === null
    ? moved.key === box.key
    : samePlaceKey(moved.key, box.key);
}

/** The previewed block's node as shown (at a motion's `from` while it moves), and the motion. */
interface Shown {
  readonly node: BlockNode;
  readonly motion: Motion | null;
  /** Whether the canvas's blocks are arranged, so a block's node keeps its packed place. */
  readonly arranged: boolean;
}

/** A node drawn at a view, as `drawnAt` drew it last. */
interface Drawn {
  readonly node: BlockNode;
  readonly view: View;
  readonly metrics: FontMetrics;
  readonly pane: PaneSource | undefined;
  readonly drawn: BlockNode;
}

/** The nodes of a canvas, read from `input` whenever it changes. */
export class CanvasNodes {
  /** The last projection: `project` reuses the nodes of unchanged blocks. */
  #previous: BlockNode[] = [];
  /**
   * The node drawn last for a preview: a motion that starts from that
   * preview's view shows the same node object, so its block node draws
   * nothing again.
   */
  #drawn: Drawn | null = null;
  /** The placement `live` gave last and the node it read. */
  #live: { readonly node: BlockNode; readonly placement: LivePlacement } | null = null;
  readonly #input: () => Projected;
  readonly #transient: () => Preview | null;

  /** The block a gesture previews; shown, never stored, until the gesture ends. */
  preview: Preview | null = $state.raw(null);
  /**
   * Bumped to show the projection again although nothing it reads changed:
   * after Svelte Flow has set its nodes' `selected` flags itself.
   */
  resync = $state(0);

  /** One node per block of the view: re-run when the view, the selection or the editor changes. */
  readonly projected: readonly BlockNode[] = $derived.by(() => {
    const { view, selection, metrics, editing, pane, flow } = this.#input();
    this.#previous = project(view, selection, this.#previous, metrics, editing, pane, flow);
    return this.#previous;
  });

  /** The projected nodes by block id. */
  readonly byId: ReadonlyMap<string, BlockNode> = $derived(
    new Map(this.projected.map((node) => [node.id, node])),
  );

  /** The previewed block's node as shown, with the node it moves; `null` without a preview. */
  readonly #shown: Shown | null = $derived.by(() => {
    const preview = this.preview ?? this.#transient();
    const node = preview === null ? undefined : this.byId.get(preview.id);
    if (preview === null || node === undefined) return null;
    const { metrics, pane } = this.#input();
    const motion = motionOf(preview.view) ?? null;
    const arranged = arrangedOf(preview.view, null) !== null;
    if (motion === null) {
      return { node: this.#drawnAt(node, preview.view, metrics, pane), motion, arranged };
    }
    const { from } = motion;
    // Before the pointer has first rested, the motion starts from the block as stored.
    const base =
      from.blocks[node.id] === node.data.block ? node : this.#drawnAt(node, from, metrics, pane);
    return { node: base, motion, arranged };
  });

  /**
   * The previewed block's node, drawn at its preview: a gesture's, else the
   * transient command's; `null` without either. The same object for every
   * motion that starts from one preview, so the nodes are not renewed.
   */
  readonly previewed: BlockNode | null = $derived(this.#shown?.node ?? null);

  /**
   * The nodes Svelte Flow shows: the projection, the previewed block's node
   * replaced. Svelte Flow writes the dragged positions into this value
   * during a block drag; the next projection or preview replaces them.
   */
  nodes: BlockNode[] = $derived.by(() => {
    void this.resync;
    const shown = this.previewed;
    return shown === null
      ? [...this.projected]
      : this.projected.map((node) => (node.id === shown.id ? shown : node));
  });

  /** The node of block `id` as shown: its preview's while one is under way. */
  shown(id: BlockId): BlockNode | undefined {
    const shown = this.previewed;
    return shown?.id === id ? shown : this.byId.get(id);
  }

  /**
   * The rectangle on the canvas of `box` of block `id` as shown, its
   * preview's while one is under way: the node's for the block itself, a
   * frame's or a card's where the shown drawing draws it; `undefined` where
   * it is not shown.
   */
  boundsOf(id: BlockId, box: DrawnBox): Rect | undefined {
    const node = this.shown(id);
    if (node === undefined) return undefined;
    const previewed = this.#shown;
    const motion = previewed?.node.id === id ? previewed.motion : null;
    if (motion !== null && movedBox(motion, box)) {
      // A block's node keeps its packed place on an arranged canvas, wherever the pointer is.
      const packed = box.kind === "block" && previewed?.arranged === true;
      const { x, y } = packed ? node.position : motion.bounds;
      return { ...motion.bounds, x, y };
    }
    if (box.kind === "block") {
      const { x, y } = node.position;
      return { x, y, width: node.width ?? 0, height: node.height ?? 0 };
    }
    const shown = box.key === null ? undefined : keyedBox(node.data.drawing, box.key);
    return shown === undefined ? undefined : rectOnCanvas(node, shown);
  }

  /**
   * The placement of the previewed block, or else of block `dragged`, as
   * shown, with the drawing its node shows; `null` without either. While a
   * resize moves, the placement of the drawing it shows, the last laid out:
   * the same object for as long as that node is shown.
   */
  live(dragged: BlockId | null): LivePlacement | null {
    const id = this.preview?.id ?? dragged;
    const node = id === null ? undefined : this.shown(id);
    if (node === undefined) return null;
    if (this.#live?.node !== node) {
      const placement = livePlacement(node.data.block, node.position, {}, node.data.drawing);
      this.#live = { node, placement };
    }
    return this.#live.placement;
  }

  /** `drawnAt`, the same node again for the node and view it drew last. */
  #drawnAt(
    node: BlockNode,
    view: View,
    metrics: FontMetrics,
    pane: PaneSource | undefined,
  ): BlockNode {
    const last = this.#drawn;
    if (
      last !== null &&
      last.node === node &&
      last.view === view &&
      last.metrics === metrics &&
      last.pane === pane
    ) {
      return last.drawn;
    }
    const drawn = drawnAt(node, view, metrics, pane);
    this.#drawn = { node, view, metrics, pane, drawn };
    return drawn;
  }

  /**
   * The nodes of `input`; `transient` gives the preview of the host's
   * transient command, read apart from `input` so that a new one replaces
   * its block's node without projecting the view again.
   */
  constructor(input: () => Projected, transient: () => Preview | null) {
    this.#input = input;
    this.#transient = transient;
  }
}
