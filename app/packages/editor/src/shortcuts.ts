/**
 * The editor's key shortcuts, one table read by the keys, the menus and the
 * list of shortcuts, and that list: the editor's shortcuts by group, then
 * the canvas's keys from the arranger's key table.
 */

import type { KeyRow } from "@timetoalign/tilie-arranger";
import { keyLabels } from "@timetoalign/tilie-arranger";

/** Whether the page runs on a Mac, whose keyboards name the modifiers by symbols. */
export const MAC = typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");

/** The menu a shortcut's action belongs to, the group the list shows it in. */
export type ShortcutGroupTitle = "File" | "Edit";

/** A key shortcut of the editor, without its action. */
export interface Shortcut {
  /** Its keys in `aria-keyshortcuts` form. */
  readonly keys: string;
  /** How the menus and the list show it on this platform. */
  readonly label: string;
  readonly group: ShortcutGroupTitle;
  /** What it does, as the list of shortcuts says. */
  readonly description: string;
  /** Whether it applies in a text field, which otherwise keeps the key for itself. */
  readonly inText: boolean;
}

/** The names of the editor's shortcuts, in the order a key is matched against them. */
export const SHORTCUT_NAMES = ["open", "save", "saveAs", "undo", "redo"] as const;

export type ShortcutName = (typeof SHORTCUT_NAMES)[number];

/** The editor's shortcuts, labelled for a Mac (`mac`) or another platform. */
export function editorShortcuts(mac: boolean): Readonly<Record<ShortcutName, Shortcut>> {
  return {
    open: {
      keys: "Control+O Meta+O",
      label: mac ? "⌘O" : "Ctrl+O",
      group: "File",
      description: "Open a workspace or manifests",
      inText: true,
    },
    save: {
      keys: "Control+S Meta+S",
      label: mac ? "⌘S" : "Ctrl+S",
      group: "File",
      description: "Save the workspace",
      inText: true,
    },
    saveAs: {
      keys: "Control+Shift+S Meta+Shift+S",
      label: mac ? "⇧⌘S" : "Ctrl+Shift+S",
      group: "File",
      description: "Save the workspace under another name",
      inText: true,
    },
    undo: {
      keys: "Control+Z Meta+Z",
      label: mac ? "⌘Z" : "Ctrl+Z",
      group: "Edit",
      description: "Undo the last change",
      inText: false,
    },
    redo: {
      keys: "Control+Shift+Z Meta+Shift+Z Control+Y",
      label: mac ? "⇧⌘Z" : "Ctrl+Y",
      group: "Edit",
      description: "Redo the last change undone",
      inText: false,
    },
  };
}

/** One line of the list of shortcuts: the labels of its keys and what they do. */
export interface ShortcutRow {
  readonly labels: readonly string[];
  /** Its keys in `aria-keyshortcuts` form. */
  readonly keys: string;
  readonly description: string;
}

/** A titled group of the list of shortcuts. */
export interface ShortcutGroup {
  readonly title: ShortcutGroupTitle | "Canvas";
  readonly rows: readonly ShortcutRow[];
}

/**
 * The list of shortcuts: the editor's `shortcuts` in the groups File and
 * Edit, with their labels, then the canvas's key table `canvas` in its
 * order, labelled for a Mac (`mac`) or another platform (`keyLabels`).
 */
export function shortcutGroups(
  shortcuts: Readonly<Record<ShortcutName, Shortcut>>,
  canvas: readonly Pick<KeyRow, "keys" | "description">[],
  mac: boolean,
): ShortcutGroup[] {
  const of = (title: ShortcutGroupTitle): ShortcutGroup => ({
    title,
    rows: SHORTCUT_NAMES.map((name) => shortcuts[name])
      .filter((shortcut) => shortcut.group === title)
      .map(({ label, keys, description }) => ({ labels: [label], keys, description })),
  });
  return [
    of("File"),
    of("Edit"),
    {
      title: "Canvas",
      rows: canvas.map(({ keys, description }) => ({
        labels: keyLabels(keys, mac),
        keys,
        description,
      })),
    },
  ];
}
