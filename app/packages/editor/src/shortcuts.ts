/**
 * The editor's key shortcuts, one table read by the keys, the menus and the
 * list of shortcuts, and that list: the editor's shortcuts by group, then
 * the canvas's keys from the arranger's key table.
 */

import type { KeyRow } from "@timetoalign/tilie-arranger";
import { isTextInput, keyLabels } from "@timetoalign/tilie-arranger";
import { assertNever } from "@timetoalign/tilie-core";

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
  /**
   * The focused elements that keep its key for themselves (`keepsKey`): a text field
   * (`isTextField`), any form control (`isTextInput`), or none where it applies everywhere.
   */
  readonly keptIn: KeptIn;
}

/** The focused elements that keep a shortcut's key for themselves; `null` for none. */
export type KeptIn = "text-field" | "text-input" | null;

/** The names of the editor's shortcuts, in the order a key is matched against them. */
export const SHORTCUT_NAMES = ["open", "save", "saveAs", "undo", "redo", "find"] as const;

export type ShortcutName = (typeof SHORTCUT_NAMES)[number];

/** The editor's shortcuts, labelled for a Mac (`mac`) or another platform. */
export function editorShortcuts(mac: boolean): Readonly<Record<ShortcutName, Shortcut>> {
  return {
    open: {
      keys: "Control+O Meta+O",
      label: mac ? "⌘O" : "Ctrl+O",
      group: "File",
      description: "Open a workspace or manifests",
      keptIn: null,
    },
    save: {
      keys: "Control+S Meta+S",
      label: mac ? "⌘S" : "Ctrl+S",
      group: "File",
      description: "Save the workspace",
      keptIn: null,
    },
    saveAs: {
      keys: "Control+Shift+S Meta+Shift+S",
      label: mac ? "⇧⌘S" : "Ctrl+Shift+S",
      group: "File",
      description: "Save the workspace under another name",
      keptIn: null,
    },
    undo: {
      keys: "Control+Z Meta+Z",
      label: mac ? "⌘Z" : "Ctrl+Z",
      group: "Edit",
      description: "Undo the last change",
      keptIn: "text-input",
    },
    redo: {
      keys: "Control+Shift+Z Meta+Shift+Z Control+Y",
      label: mac ? "⇧⌘Z" : "Ctrl+Y",
      group: "Edit",
      description: "Redo the last change undone",
      keptIn: "text-input",
    },
    find: {
      keys: "/",
      label: "/",
      group: "Edit",
      description: "Find timelines and groups",
      keptIn: "text-field",
    },
  };
}

/**
 * The keys a combination names alone that match by the character typed,
 * whatever Shift is: on many layouts (Swiss, German) / is Shift+7.
 */
const SHIFT_FREE: ReadonlySet<string> = new Set(["/"]);

/**
 * Whether `event` presses one of the combinations of `keys`, exactly these
 * modifiers held; a key of `SHIFT_FREE` named alone matches with or without
 * Shift, no other modifier held.
 */
export function presses(
  keys: string,
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">,
): boolean {
  return keys.split(" ").some((combination) => {
    if (SHIFT_FREE.has(combination)) {
      return event.key === combination && !event.ctrlKey && !event.metaKey && !event.altKey;
    }
    const parts = combination.split("+");
    return (
      event.key.toLowerCase() === parts.at(-1)?.toLowerCase() &&
      event.ctrlKey === parts.includes("Control") &&
      event.metaKey === parts.includes("Meta") &&
      event.shiftKey === parts.includes("Shift") &&
      event.altKey === parts.includes("Alt")
    );
  });
}

/** The types of an `input` that text is typed into, where / types a /. */
const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  "text",
  "search",
  "url",
  "tel",
  "email",
  "password",
  "number",
]);

/**
 * Whether `target` is a text field: an `input` of a type text is typed into
 * (`TEXT_INPUT_TYPES`), a `textarea` or an editable element; a checkbox, a
 * radio button, a button or a `select` is none.
 */
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(target.type);
  return target instanceof HTMLTextAreaElement || target.isContentEditable === true;
}

/**
 * Whether the focused `target` keeps the key of `shortcut` for itself, as
 * its row states (`keptIn`): never for a shortcut applying everywhere
 * (`null`); in a text field alone (`isTextField`, where Find's / is typed);
 * in any form control (`isTextInput`: every `input`, `textarea`, `select`
 * and editable element, where the browser's own undo and redo apply).
 */
export function keepsKey(shortcut: Pick<Shortcut, "keptIn">, target: EventTarget | null): boolean {
  switch (shortcut.keptIn) {
    case null:
      return false;
    case "text-field":
      return isTextField(target);
    case "text-input":
      return isTextInput(target);
    default:
      return assertNever(shortcut.keptIn);
  }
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
