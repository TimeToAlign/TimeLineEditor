/**
 * The editor's shortcuts, the list of shortcuts and the Edit menu's items,
 * without a page. Derived in `README.md` ("The Edit menu and the keyboard
 * shortcuts").
 */

import { KEYS, keyLabels } from "@timetoalign/tilie-arranger";
import { describe, expect, it, vi } from "vitest";
import { editMenuItems } from "../src/editMenu.ts";
import { editorShortcuts, SHORTCUT_NAMES, shortcutGroups } from "../src/shortcuts.ts";

describe("editorShortcuts", () => {
  it("states each shortcut's keys, group, description and place in a text field", () => {
    const shortcuts = editorShortcuts(false);
    expect(
      SHORTCUT_NAMES.map((name) => {
        const { keys, group, description, inText } = shortcuts[name];
        return [name, keys, group, description, inText];
      }),
    ).toEqual([
      ["open", "Control+O Meta+O", "File", "Open a workspace or manifests", true],
      ["save", "Control+S Meta+S", "File", "Save the workspace", true],
      [
        "saveAs",
        "Control+Shift+S Meta+Shift+S",
        "File",
        "Save the workspace under another name",
        true,
      ],
      ["undo", "Control+Z Meta+Z", "Edit", "Undo the last change", false],
      [
        "redo",
        "Control+Shift+Z Meta+Shift+Z Control+Y",
        "Edit",
        "Redo the last change undone",
        false,
      ],
    ]);
  });

  it("labels them for a Mac and for other platforms", () => {
    const labels = (mac: boolean) => SHORTCUT_NAMES.map((name) => editorShortcuts(mac)[name].label);
    expect(labels(true)).toEqual(["⌘O", "⌘S", "⇧⌘S", "⌘Z", "⇧⌘Z"]);
    expect(labels(false)).toEqual(["Ctrl+O", "Ctrl+S", "Ctrl+Shift+S", "Ctrl+Z", "Ctrl+Y"]);
  });
});

describe("shortcutGroups", () => {
  for (const mac of [true, false]) {
    it(`lists File, Edit and the canvas's key table ${mac ? "on a Mac" : "elsewhere"}`, () => {
      const shortcuts = editorShortcuts(mac);
      const row = (name: (typeof SHORTCUT_NAMES)[number]) => ({
        labels: [shortcuts[name].label],
        keys: shortcuts[name].keys,
        description: shortcuts[name].description,
      });
      expect(shortcutGroups(shortcuts, KEYS, mac)).toEqual([
        { title: "File", rows: [row("open"), row("save"), row("saveAs")] },
        { title: "Edit", rows: [row("undo"), row("redo")] },
        {
          title: "Canvas",
          rows: KEYS.map(({ keys, description }) => ({
            labels: keyLabels(keys, mac),
            keys,
            description,
          })),
        },
      ]);
    });
  }
});

describe("editMenuItems", () => {
  const { undo, redo } = editorShortcuts(false);

  /** The items' label, shortcut, keys, whether disabled, and reason, for `canUndo`, `canRedo` and `editing`. */
  function shown(canUndo: boolean, canRedo: boolean, editing: boolean) {
    const actions = { step: vi.fn(), showShortcuts: vi.fn() };
    return editMenuItems({ canUndo, canRedo, editing }, undo, redo, actions).map((item) => [
      item.label,
      item.shortcut ?? null,
      item.keys ?? null,
      item.disabled ?? false,
      item.hint ?? null,
    ]);
  }

  it("disables Undo and Redo by what can be undone and redone, saying why", () => {
    const shortcuts = ["Keyboard shortcuts…", null, null, false, null];
    const undoItem = (disabled: boolean, hint: string | null) => [
      "Undo",
      "Ctrl+Z",
      "Control+Z Meta+Z",
      disabled,
      hint,
    ];
    const redoItem = (disabled: boolean, hint: string | null) => [
      "Redo",
      "Ctrl+Y",
      "Control+Shift+Z Meta+Shift+Z Control+Y",
      disabled,
      hint,
    ];
    expect(shown(false, false, false)).toEqual([
      undoItem(true, "Nothing to undo."),
      redoItem(true, "Nothing to redo."),
      shortcuts,
    ]);
    expect(shown(true, false, false)).toEqual([
      undoItem(false, null),
      redoItem(true, "Nothing to redo."),
      shortcuts,
    ]);
    expect(shown(false, true, false)).toEqual([
      undoItem(true, "Nothing to undo."),
      redoItem(false, null),
      shortcuts,
    ]);
    expect(shown(true, true, false)).toEqual([
      undoItem(false, null),
      redoItem(false, null),
      shortcuts,
    ]);
  });

  it("never disables an item because an editor is open", () => {
    expect(shown(true, true, true).map(([, , , disabled]) => disabled)).toEqual([
      false,
      false,
      false,
    ]);
    expect(shown(false, false, true).map(([label, , , , hint]) => [label, hint])).toEqual([
      ["Undo", "Nothing to undo in the open editor."],
      ["Redo", "Nothing to redo in the open editor."],
      ["Keyboard shortcuts…", null],
    ]);
  });

  it("steps back, forward, and opens the list", () => {
    const actions = { step: vi.fn(), showShortcuts: vi.fn() };
    for (const item of editMenuItems(
      { canUndo: true, canRedo: true, editing: false },
      undo,
      redo,
      actions,
    )) {
      item.run();
    }
    expect([actions.step.mock.calls, actions.showShortcuts.mock.calls.length]).toEqual([
      [[true], [false]],
      1,
    ]);
  });
});
