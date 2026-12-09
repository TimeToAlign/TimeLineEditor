// @vitest-environment jsdom
/**
 * The key table's own description: every row's keys are taken by that row
 * first, and their labels on a Mac and elsewhere. Derived in `README.md`
 * ("The key table's own description").
 */

import { describe, expect, it } from "vitest";
import { KEYS, keyLabels } from "../src/keys.ts";

/** The `event.key` of a combination's key; `Plus` and `Space` are names, not characters. */
const TYPED: { readonly [key: string]: string } = { Plus: "+", Space: " " };

/** The `event.code` the z-order row reads for the brackets. */
const CODES: { readonly [key: string]: string } = { "[": "BracketLeft", "]": "BracketRight" };

/** The `keydown` of `combination`, in `aria-keyshortcuts` form: its key, its modifiers and no other. */
function pressOf(combination: string): KeyboardEvent {
  const parts = combination.split("+");
  const key = parts.at(-1) ?? "";
  const held = new Set(parts.slice(0, -1));
  return new KeyboardEvent("keydown", {
    key: TYPED[key] ?? key,
    code: CODES[key] ?? "",
    ctrlKey: held.has("Control"),
    altKey: held.has("Alt"),
    shiftKey: held.has("Shift"),
    metaKey: held.has("Meta"),
  });
}

describe("the key table's rows", () => {
  it("each name keys and say what they do", () => {
    expect(KEYS.map((row) => row.keys.split(" ").length)).toEqual([
      4, 8, 8, 3, 2, 2, 2, 1, 2, 3, 1, 1, 1, 1,
    ]);
    expect(KEYS.filter((row) => row.description.trim() === "")).toEqual([]);
  });

  it("take every combination they name before any other row, and none holds Alt", () => {
    KEYS.forEach((row, index) => {
      for (const combination of row.keys.split(" ")) {
        expect(combination.split("+").includes("Alt"), combination).toBe(false);
        const event = pressOf(combination);
        expect(
          KEYS.findIndex((each) => each.match(event)),
          combination,
        ).toBe(index);
      }
    });
  });
});

describe("keyLabels", () => {
  it("writes the editor's own combinations for each platform", () => {
    expect(
      [
        "Control+O Meta+O",
        "Control+Shift+Z Meta+Shift+Z Control+Y",
        "Alt+ArrowLeft",
        "Control+Alt+Shift+Meta+K",
      ].map((keys) => [keyLabels(keys, true), keyLabels(keys, false)]),
    ).toEqual([
      [["⌘O"], ["Ctrl+O"]],
      [
        ["⇧⌘Z", "⌃Y"],
        ["Ctrl+Shift+Z", "Ctrl+Y"],
      ],
      [["⌥←"], ["Alt+←"]],
      [["⌃⌥⇧⌘K"], []],
    ]);
  });

  it("writes the table's rows on a Mac", () => {
    expect(KEYS.map((row) => keyLabels(row.keys, true))).toEqual([
      ["⌘↑", "⌘↓"],
      ["⌘]", "⌘[", "⇧⌘]", "⇧⌘["],
      ["←", "→", "↑", "↓", "⇧←", "⇧→", "⇧↑", "⇧↓"],
      ["1", "2", "3"],
      ["⌦", "⌫"],
      ["[", "]"],
      ["Tab", "⇧Tab"],
      ["⇧↩"],
      ["↩", "Space"],
      ["+", "-", "0"],
      ["L"],
      ["C"],
      ["M"],
      ["Esc"],
    ]);
  });

  it("writes the table's rows elsewhere", () => {
    expect(KEYS.map((row) => keyLabels(row.keys, false))).toEqual([
      ["Ctrl+↑", "Ctrl+↓"],
      ["Ctrl+]", "Ctrl+[", "Ctrl+Shift+]", "Ctrl+Shift+["],
      ["←", "→", "↑", "↓", "Shift+←", "Shift+→", "Shift+↑", "Shift+↓"],
      ["1", "2", "3"],
      ["Delete", "Backspace"],
      ["[", "]"],
      ["Tab", "Shift+Tab"],
      ["Shift+Enter"],
      ["Enter", "Space"],
      ["+", "-", "0"],
      ["L"],
      ["C"],
      ["M"],
      ["Esc"],
    ]);
  });
});
