import type { ElementAddress, Manifest } from "@timetoalign/tilie-core";
import { placedElement, placeKeyText, samePlaceKey } from "@timetoalign/tilie-core";
import type { DrawnBox } from "@timetoalign/tilie-layout";
import type { Attachment } from "svelte/attachments";
import { isHeld, isItem } from "./boxes.ts";
import { LEVELS } from "./containers.ts";
import type { Editing } from "./editing.ts";
import type { GestureOptions } from "./gesture.ts";
import { pointerGesture } from "./gesture.ts";
import { heldGesture } from "./gestures/held.ts";
import type { NodeHost } from "./gestures/host.ts";
import { movedItemGesture } from "./gestures/item.ts";

/** What a block node's gestures read of it when a box asks for its gesture. */
export interface NodeGestureState {
  /** The open editor, `null` on the arranger. */
  readonly editing: Editing | null;
  /** What the editor edits in this block (`null`: the whole block), `undefined` without an editor on it. */
  readonly edited: ElementAddress | null | undefined;
  readonly manifest: Manifest;
}

/**
 * The gestures of a block node's boxes, made once per moved box: a redraw of
 * the block, a preview's included, finds the same attachment and leaves the
 * gesture in progress. The registry is a cache nothing reads reactively, so
 * it is a plain map.
 */
export class NodeGestures {
  readonly #host: NodeHost;
  readonly #options: GestureOptions;
  readonly #made = new Map<string, Attachment<Element>>();

  constructor(host: NodeHost, options: GestureOptions) {
    this.#host = host;
    this.#options = options;
  }

  #once(key: string, make: () => Attachment<Element>): Attachment<Element> {
    let found = this.#made.get(key);
    if (found === undefined) {
      found = make();
      this.#made.set(key, found);
    }
    return found;
  }

  /**
   * The gesture of `box` in this block's editor, on the box's own rectangle:
   * at a level that moves items (`LEVELS`, the bundle editor) every item (a
   * frame, an ungrouped root's card) moves, freely or to another place of its
   * block's arrangement (`movedItemGesture`); at a level that reorders (a
   * group's editor) the cards the edited frame holds reorder. What the canvas
   * allows at the moment of a press (the lock, read-only) is the strategy's
   * question (`rulesOf`), never the attachment's.
   */
  of(box: DrawnBox | undefined, state: NodeGestureState): Attachment<Element> | undefined {
    const { editing, edited, manifest } = state;
    if (box === undefined || box.key === null || edited === undefined || editing === null) {
      return undefined;
    }
    const offered = LEVELS[editing.kind];
    const { key } = box;
    if (offered.move && isItem(box)) {
      return this.#once(`item ${placeKeyText(key)}`, () =>
        pointerGesture(movedItemGesture(this.#host, key), this.#options),
      );
    }
    const member = placedElement(manifest, key);
    const group = edited?.id;
    const inEdited =
      group !== undefined && box.holder !== null && samePlaceKey(box.holder, { item: group });
    if (offered.reorder && inEdited && isHeld(box) && member) {
      return this.#once(`held ${placeKeyText(key)}`, () =>
        pointerGesture(heldGesture(this.#host, group, member), this.#options),
      );
    }
    return undefined;
  }
}
