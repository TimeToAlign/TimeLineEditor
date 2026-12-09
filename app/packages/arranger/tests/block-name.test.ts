/**
 * The canvas library's texts about a block, worded for blocks: none of them says "node".
 * Derived in `README.md` ("The canvas library's texts about a block").
 */

import { mergeAriaLabelConfig } from "@xyflow/system";
import { describe, expect, it } from "vitest";
import { blockAriaLabels, outsideEditorHelpId, ownBlockHelp } from "../src/blockName.ts";

const MOVED = { direction: "up", x: 40, y: 80 };

/** Every text of Svelte Flow's configuration with ours merged in, a function's for `MOVED`. */
function textsOf(opens: boolean, moves: boolean): string[] {
  return Object.values(mergeAriaLabelConfig(blockAriaLabels(opens, moves))).map((text) =>
    typeof text === "function" ? text(MOVED) : text,
  );
}

describe("the canvas library's texts about a block", () => {
  it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ])("never say node (opens %s, moves %s)", (opens, moves) => {
    expect(textsOf(opens, moves).filter((text) => /\bnodes?\b/i.test(text))).toEqual([]);
  });

  it("announce a moved block and describe it by its help text", () => {
    const labels = mergeAriaLabelConfig(blockAriaLabels(true, true));
    expect(labels["node.a11yDescription.ariaLiveMessage"](MOVED)).toBe(
      "Moved the selected block up. New position, x: 40, y: 80",
    );
    const help = "Select with Space or Enter, then Enter opens it and the arrow keys move it.";
    expect(labels["node.a11yDescription.default"]).toBe(help);
    expect(labels["node.a11yDescription.keyboardDisabled"]).toBe(help);
    expect(
      mergeAriaLabelConfig(blockAriaLabels(false, false))["node.a11yDescription.default"],
    ).toBe("Select with Space or Enter.");
  });
});

describe("the help text of a block outside the open editor", () => {
  const OUTSIDE = "Outside the open editor. Escape leaves the editor.";

  it("is none without an open editor", () => {
    expect(ownBlockHelp(null, "a")).toBeNull();
  });

  it("is none for the edited block and the text for every other block", () => {
    const bundle = { target: { block: "a" }, kind: "bundle" } as const;
    const timeline = { target: { block: "a", id: "t" }, kind: "timeline" } as const;
    expect(ownBlockHelp(bundle, "a")).toBeNull();
    expect(ownBlockHelp(bundle, "b")).toBe(OUTSIDE);
    expect(ownBlockHelp(timeline, "a")).toBeNull();
    expect(ownBlockHelp(timeline, "b")).toBe(OUTSIDE);
  });

  it("is held by an element named after the canvas", () => {
    expect(outsideEditorHelpId("f1")).toBe("f1-outside-editor-help");
  });
});
