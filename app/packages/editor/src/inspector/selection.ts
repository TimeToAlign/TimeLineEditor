/**
 * What the inspector reads of the selection: the one block the resolved
 * selection lies in, and what the selection tab shows, its subjects and
 * the Arrange menu and manifest file that go with them.
 */

import type { Pane } from "@timetoalign/tilie-arranger";
import type { Block, Command, OpenEditor, Selection, View } from "@timetoalign/tilie-core";
import { editedSelection, selectionOf } from "@timetoalign/tilie-core";
import type { ArrangeMenuProps } from "@timetoalign/tilie-layout";
import { arrangeMenuOf } from "@timetoalign/tilie-layout";
import type { Subject } from "@timetoalign/tilie-writers";
import { resolveSelection } from "@timetoalign/tilie-writers";
import type { FontMetrics } from "@timetoalign/timetoshare";

/** The block every selected subject lies in, when it is exactly one; else `null`. */
export function selectedBlock(view: View, subjects: readonly Subject[]): Block | null {
  const [first] = subjects;
  if (first === undefined || subjects.some((subject) => subject.block !== first.block)) return null;
  return view.blocks[first.block] ?? null;
}

/** Whether two selections hold the same addresses, in any order. */
export function sameSelection(left: Selection, right: Selection): boolean {
  return left.size === right.size && [...left.keys()].every((key) => right.has(key));
}

/**
 * What the selection tab shows: its subjects (none: the workspace), and
 * the open editor whose target stands in for the selection, `null` when
 * the selection itself is shown or no editor is open.
 */
export interface EffectiveSelection {
  readonly subjects: readonly Subject[];
  readonly editor: OpenEditor | null;
}

/**
 * The selection the selection tab shows. `subjects` is `selection`
 * resolved (`resolveSelection`, as every panel reads it); while an editor
 * is open and it is empty, or it is what entering that editor selected
 * (`editedSelection`, the edited element itself), the innermost editor's
 * target stands in, resolved as a selection of that one address; with no
 * editor open, the selection's subjects, none being the workspace.
 */
export function effectiveSelection(
  view: View,
  selection: Selection,
  subjects: readonly Subject[],
  innermost: OpenEditor | undefined,
  metrics: FontMetrics,
  pane?: Pane,
): EffectiveSelection {
  if (
    innermost === undefined ||
    (subjects.length > 0 && !sameSelection(selection, editedSelection(view, innermost)))
  ) {
    return { subjects, editor: null };
  }
  const target = resolveSelection(view, selectionOf([innermost.target]), innermost, metrics, pane);
  return { subjects: target, editor: innermost };
}

/** Whether the selection tab shows the workspace: nothing selected and no editor open. */
export function showsWorkspace({ subjects, editor }: EffectiveSelection): boolean {
  return subjects.length === 0 && editor === null;
}

/** The one block the selection tab shows, alone (selected, or a bundle editor's); else `null`. */
export function shownBlock(view: View, { subjects }: EffectiveSelection): Block | null {
  const [only] = subjects;
  if (only === undefined || subjects.length > 1 || only.kind !== "block") return null;
  return view.blocks[only.block] ?? null;
}

/**
 * The Arrange menu of what the selection tab shows: the canvas's for the
 * workspace and for several blocks; for one block the arrangement of its
 * items, as its bundle editor shows it (`arrangeMenuOf` of a bundle
 * editing of that block, whether or not the editor is open); while an
 * editor stands in for the selection, that editor's (none in a group,
 * timeline, children or flow-control editor); `null` for anything else.
 */
export function arrangementOf(
  view: View,
  effective: EffectiveSelection,
  disabled: boolean,
  dispatch: (command: Command) => void,
): ArrangeMenuProps | null {
  const { subjects, editor } = effective;
  if (editor !== null) return arrangeMenuOf(view, editor, disabled, dispatch);
  if (subjects.length === 0) return arrangeMenuOf(view, null, disabled, dispatch);
  if (subjects.some((subject) => subject.kind !== "block")) return null;
  const [only] = subjects;
  if (only === undefined || subjects.length > 1) {
    return arrangeMenuOf(view, null, disabled, dispatch);
  }
  return arrangeMenuOf(view, { target: { block: only.block }, kind: "bundle" }, disabled, dispatch);
}
