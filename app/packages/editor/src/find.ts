/**
 * Choosing what Find found: the open editors closed as Done, the editors
 * from its block down to the level that shows it opened as a double-click
 * on each opens them (`openable`, then the canvas's opening), then the
 * element selected, centred and the canvas focused.
 */

import type { Viewport } from "@timetoalign/tilie-arranger";
import { centringViewport } from "@timetoalign/tilie-arranger";
import type { Address, Editing, Store } from "@timetoalign/tilie-core";
import {
  addressWords,
  editorsDownTo,
  foundSelection,
  sameAddress,
  selectionOf,
} from "@timetoalign/tilie-core";
import type { Opening, PaneSource } from "@timetoalign/tilie-layout";
import { drawingOf, openable } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { tick } from "svelte";

/** The innermost open editor of `store` as the canvas draws it; `null` on the arranger. */
function innermostOf(store: Store): Editing | null {
  const innermost = store.editing.at(-1);
  return innermost === undefined ? null : { target: innermost.target, kind: innermost.kind };
}

/** What opens the editors down to a found element, and where what it reports goes. */
export interface Opener {
  /**
   * Open the editor `opening` asks for as a double-click on its address
   * does: the canvas's one opening (its `openEditor`). Whether it opened; a
   * refusal is reported by the opening itself.
   */
  open(opening: Opening): boolean;
  /** Post `text` as information in the message bar. */
  inform(text: string): void;
}

/**
 * Close every open editor of `store` as Done, then open the editors that
 * lead from the block of `address` down to the level that shows it
 * (`editorsDownTo`), each as a double-click on what opens it would: the
 * target `openable` names for it, from its block's drawing at `pane`,
 * opened through `opener`. Whether the level is open; else what stopped it
 * is reported, an opening's refusal by the opening, an element that opens
 * no editor or not the one expected as "<it> does not open.".
 */
export function openDownTo(
  store: Store,
  address: Address,
  opener: Opener,
  pane?: PaneSource,
): boolean {
  while (store.editing.length > 0) store.done();
  const steps = editorsDownTo(store.view, address);
  if (steps === null) {
    opener.inform(`${addressWords(store.view, address)} is not in the workspace.`);
    return false;
  }
  for (const step of steps) {
    const { view } = store;
    const target = openable(
      view,
      selectionOf([step.pressed]),
      (id) => {
        const block = view.blocks[id];
        return block === undefined
          ? undefined
          : drawingOf(block, view.graphical, fontMetrics, undefined, pane);
      },
      innermostOf(store),
    );
    if (target !== null && !opener.open({ target, from: step.pressed })) return false;
    const innermost = innermostOf(store);
    if (target === null || innermost === null || !sameAddress(innermost.target, step.target)) {
      opener.inform(`${addressWords(view, step.target)} does not open.`);
      return false;
    }
  }
  return true;
}

/** What choosing an entry acts on: the store, the selection, the canvas. */
export interface FindHost extends Opener {
  store(): Store;
  select(address: Address): void;
  /** The canvas's pane, which its drawings are drawn at. */
  pane(): PaneSource;
  /** The canvas's size in screen pixels. */
  size(): { readonly width: number; readonly height: number };
  setViewport(next: Viewport): void;
  focusCanvas(): void;
}

/**
 * Choose the entry of Find at `address` (a group's or a timeline's
 * `{block, id}`): open the editors down to the level that shows it
 * (`openDownTo`), select it there (`foundSelection`), give the canvas the
 * keyboard focus, and, once the page has settled with the editors open,
 * centre the view on it (`centringViewport`). A refusal is reported and
 * leaves the selection and the view as they are; an element the view
 * cannot be centred on (its block hidden, or the element not drawn) is
 * reported as "The view could not be centred on <it>." and leaves the view as it is.
 */
export async function chooseFound(host: FindHost, address: Address): Promise<void> {
  const store = host.store();
  if (!openDownTo(store, address, host, host.pane())) return;
  host.select(foundSelection(store.view, address));
  host.focusCanvas();
  await tick();
  const next = centringViewport(
    store.view,
    address,
    innermostOf(store),
    fontMetrics,
    host.size(),
    host.pane(),
  );
  if (next === null) {
    host.inform(`The view could not be centred on ${addressWords(store.view, address)}.`);
  } else host.setViewport(next);
}
