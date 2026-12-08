/**
 * The Edit menu's items: Undo and Redo, each disabled exactly when nothing
 * can be undone or redone at the innermost level and saying why, and the
 * list of shortcuts.
 */

import type { MenuItem } from "./FileMenu.svelte";
import type { Shortcut } from "./shortcuts.ts";

/** What the innermost level of the open store allows. */
export interface UndoState {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Whether an editor is open, whose session undoes and redoes on its own. */
  readonly editing: boolean;
}

/** What the Edit menu's items do. */
export interface EditActions {
  /** Undo (`true`) or redo (`false`) one step. */
  step(back: boolean): void;
  /** Open the list of shortcuts. */
  showShortcuts(): void;
}

/** Why Undo does nothing. */
export function nothingToUndo(editing: boolean): string {
  return editing ? "Nothing to undo in the open editor." : "Nothing to undo.";
}

/** Why Redo does nothing. */
export function nothingToRedo(editing: boolean): string {
  return editing ? "Nothing to redo in the open editor." : "Nothing to redo.";
}

/**
 * The Edit menu's items in `state`, Undo and Redo labelled by the shortcuts
 * `undo` and `redo`; an item is disabled only by what can be undone or
 * redone, never because an editor is open.
 */
export function editMenuItems(
  state: UndoState,
  undo: Shortcut,
  redo: Shortcut,
  actions: EditActions,
): MenuItem[] {
  return [
    {
      label: "Undo",
      shortcut: undo.label,
      keys: undo.keys,
      disabled: !state.canUndo,
      ...(state.canUndo ? {} : { hint: nothingToUndo(state.editing) }),
      run: () => actions.step(true),
    },
    {
      label: "Redo",
      shortcut: redo.label,
      keys: redo.keys,
      disabled: !state.canRedo,
      ...(state.canRedo ? {} : { hint: nothingToRedo(state.editing) }),
      run: () => actions.step(false),
    },
    { label: "Keyboard shortcuts…", run: () => actions.showShortcuts() },
  ];
}
