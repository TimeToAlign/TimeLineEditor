/**
 * The editor's shortcuts, the list of shortcuts and the Edit menu's items,
 * without a page. Derived in `README.md` ("The Edit menu and the keyboard
 * shortcuts").
 */

import { KEYS, keyLabels } from "@timetoalign/tilie-arranger";
import { describe, expect, it, vi } from "vitest";
import { editMenuItems } from "../src/editMenu.ts";
import {
  editorShortcuts,
  isTextField,
  keepsKey,
  presses,
  SHORTCUT_NAMES,
  shortcutGroups,
} from "../src/shortcuts.ts";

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
      ["find", "/", "Edit", "Find timelines and groups", false],
    ]);
  });

  it("labels them for a Mac and for other platforms", () => {
    const labels = (mac: boolean) => SHORTCUT_NAMES.map((name) => editorShortcuts(mac)[name].label);
    expect(labels(true)).toEqual(["⌘O", "⌘S", "⇧⌘S", "⌘Z", "⇧⌘Z", "/"]);
    expect(labels(false)).toEqual(["Ctrl+O", "Ctrl+S", "Ctrl+Shift+S", "Ctrl+Z", "Ctrl+Y", "/"]);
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
        { title: "Edit", rows: [row("undo"), row("redo"), row("find")] },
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

describe("presses", () => {
  type Press = {
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
  };

  /** The rule every shortcut but / matched by: the key ignoring case, exactly the named modifiers held. */
  function formerly(keys: string, event: Press): boolean {
    return keys.split(" ").some((combination) => {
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

  /** `key` pressed with each of the 16 states of the four modifiers. */
  function everyState(key: string): Press[] {
    return Array.from({ length: 16 }, (_, bits) => ({
      key,
      ctrlKey: (bits & 1) !== 0,
      metaKey: (bits & 2) !== 0,
      shiftKey: (bits & 4) !== 0,
      altKey: (bits & 8) !== 0,
    }));
  }

  const press = (key: string, held: Partial<Press> = {}): Press => ({
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...held,
  });

  it("presses Find by the character /, with or without Shift, no other modifier held", () => {
    const { keys } = editorShortcuts(false).find;
    expect(presses(keys, press("/"))).toBe(true);
    expect(presses(keys, press("/", { shiftKey: true }))).toBe(true);
    expect(presses(keys, press("/", { ctrlKey: true }))).toBe(false);
    expect(presses(keys, press("/", { metaKey: true }))).toBe(false);
    expect(presses(keys, press("/", { altKey: true }))).toBe(false);
    expect(presses(keys, press("7", { shiftKey: true }))).toBe(false);
  });

  it("matches every other shortcut exactly as before", () => {
    const shortcuts = editorShortcuts(false);
    let compared = 0;
    for (const name of SHORTCUT_NAMES.filter((each) => each !== "find")) {
      const { keys } = shortcuts[name];
      for (const combination of keys.split(" ")) {
        const own = combination.split("+").at(-1) ?? "";
        for (const key of ["/", "7", "a", own.toLowerCase(), own.toUpperCase()]) {
          for (const event of everyState(key)) {
            expect([name, key, event, presses(keys, event)]).toEqual([
              name,
              key,
              event,
              formerly(keys, event),
            ]);
            compared += 1;
          }
        }
      }
    }
    expect(compared).toBe(11 * 5 * 16);
  });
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

describe("keepsKey", () => {
  /** An `input` of `type`. */
  function input(type: string): HTMLInputElement {
    const element = document.createElement("input");
    element.type = type;
    return element;
  }

  /** An editable `div`, its `isContentEditable` set since jsdom does not compute it. */
  function editable(): HTMLElement {
    const element = document.createElement("div");
    element.setAttribute("contenteditable", "true");
    Object.defineProperty(element, "isContentEditable", { value: true });
    return element;
  }

  const fields: [string, EventTarget][] = [
    ...["text", "search", "url", "tel", "email", "password", "number"].map(
      (type): [string, EventTarget] => [`input ${type}`, input(type)],
    ),
    ["textarea", document.createElement("textarea")],
    ["editable div", editable()],
  ];
  const controls: [string, EventTarget][] = [
    ["input checkbox", input("checkbox")],
    ["input radio", input("radio")],
    ["input button", input("button")],
    ["select", document.createElement("select")],
  ];
  const others: [string, EventTarget | null][] = [
    ["button", document.createElement("button")],
    ["div", document.createElement("div")],
    ["null", null],
  ];
  const shortcuts = editorShortcuts(false);

  it("keeps Find's / in a text field and nowhere else", () => {
    for (const [name, target] of fields) {
      expect([name, isTextField(target), keepsKey("find", shortcuts.find, target)]).toEqual([
        name,
        true,
        true,
      ]);
    }
    for (const [name, target] of [...controls, ...others]) {
      expect([name, isTextField(target), keepsKey("find", shortcuts.find, target)]).toEqual([
        name,
        false,
        false,
      ]);
    }
  });

  it("keeps Undo and Redo in every form control, as before", () => {
    for (const each of ["undo", "redo"] as const) {
      for (const [name, target] of [...fields, ...controls]) {
        expect([each, name, keepsKey(each, shortcuts[each], target)]).toEqual([each, name, true]);
      }
      for (const [name, target] of others) {
        expect([each, name, keepsKey(each, shortcuts[each], target)]).toEqual([each, name, false]);
      }
    }
  });

  it("never keeps Open, Save and Save as", () => {
    for (const each of ["open", "save", "saveAs"] as const) {
      for (const [name, target] of [...fields, ...controls, ...others]) {
        expect([each, name, keepsKey(each, shortcuts[each], target)]).toEqual([each, name, false]);
      }
    }
  });
});
