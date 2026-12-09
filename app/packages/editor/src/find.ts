/**
 * Choosing what Find found: the open editors closed as Done, the editors
 * from its block down to the level that shows it opened as a double-click
 * on each opens them (`openable`, `editorOf`, the store's `open`), then the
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
import type { PaneSource } from "@timetoalign/tilie-layout";
import { editorOf } from "@timetoalign/tilie-layout";
import { drawingOf, openable } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { tick } from "svelte";

/** The innermost open editor of `store` as the canvas draws it; `null` on the arranger. */
function innermostOf(store: Store): Editing | null {
  const innermost = store.editing.at(-1);
  return innermost === undefined ? null : { target: innermost.target, kind: innermost.kind };
}

/**
 * Close every open editor of `store` as Done, then open the editors that
 * lead from the block of `address` down to the level that shows it
 * (`editorsDownTo`), each as a double-click on what opens it would: the
 * target `openable` names for it, from its block's drawing at `pane`,
 * opened through `editorOf`. The refusal's words, or `null` once the level
 * is open.
 */
export function openDownTo(store: Store, address: Address, pane?: PaneSource): string | null {
  while (store.editing.length > 0) store.done();
  const steps = editorsDownTo(store.view, address);
  if (steps === null) return `${addressWords(store.view, address)} is not in the workspace.`;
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
    const opened = target === null ? null : editorOf(target);
    const error = opened === null ? null : store.open(opened.target, opened.kind);
    if (error !== null) return error.message;
    const innermost = innermostOf(store);
    if (opened === null || innermost === null || !sameAddress(innermost.target, step.target)) {
      return `${addressWords(view, step.target)} does not open.`;
    }
  }
  return null;
}

/** What choosing an entry acts on: the store, the selection, the canvas. */
export interface FindHost {
  store(): Store;
  /** Whether the canvas is read-only, where no editor opens. */
  readonly(): boolean;
  select(address: Address): void;
  /** The canvas's pane, which its drawings are drawn at. */
  pane(): PaneSource;
  /** The canvas's size in screen pixels. */
  size(): { readonly width: number; readonly height: number };
  setViewport(next: Viewport): void;
  focusCanvas(): void;
  refuse(text: string): void;
}

/**
 * Choose the entry of Find at `address` (a group's or a timeline's
 * `{block, id}`): open the editors down to the level that shows it
 * (`openDownTo`), select it there (`foundSelection`), give the canvas the
 * keyboard focus, and, once the page has settled with the editors open,
 * centre the view on it (`centringViewport`). On a read-only canvas, where
 * no editor opens, it is selected on the arranger and the view centred on
 * it, the editors and the focus left as they are. A refusal is reported and
 * leaves the selection and the view as they are.
 */
export async function chooseFound(host: FindHost, address: Address): Promise<void> {
  const store = host.store();
  if (!host.readonly()) {
    const refusal = openDownTo(store, address, host.pane());
    if (refusal !== null) {
      host.refuse(refusal);
      return;
    }
  }
  host.select(foundSelection(store.view, address));
  if (!host.readonly()) host.focusCanvas();
  await tick();
  const next = centringViewport(
    store.view,
    address,
    innermostOf(store),
    fontMetrics,
    host.size(),
    host.pane(),
  );
  if (next !== null) host.setViewport(next);
}
