import { idAddress, inBlock } from "@timetoalign/tilie-core";
import { describe, expect, it } from "vitest";
import { centringViewport } from "../src/centring.ts";
import { focusViewport } from "../src/focus.ts";
import { A, changed, metrics, mixedView, withoutAncestorCards } from "./support.ts";

const SIZE = { width: 1000, height: 800 };

describe("centringViewport", () => {
  const view = withoutAncestorCards(mixedView());

  it("frames a group's frame as an editor's opening frames its element", () => {
    const frame = { x: 48, y: 302.0625, width: 561.052001953125, height: 166.7265625 };
    const viewport = centringViewport(view, inBlock(A, idAddress("group_1")), null, metrics, SIZE);
    expect(viewport).toEqual(focusViewport(frame, SIZE, 0, null));
    if (viewport === null) throw new Error("no viewport");
    expect((frame.x + frame.width / 2) * viewport.zoom + viewport.x).toBe(500);
    expect((frame.y + frame.height / 2) * viewport.zoom + viewport.y).toBe(400);
  });

  it("gives nothing for a hidden block or an element not drawn", () => {
    const hidden = changed(view, {
      type: "set",
      changes: [{ target: { block: A }, values: { hidden: true } }],
    });
    expect(
      centringViewport(hidden, inBlock(A, idAddress("group_1")), null, metrics, SIZE),
    ).toBeNull();
    expect(
      centringViewport(view, inBlock(A, idAddress("nowhere")), null, metrics, SIZE),
    ).toBeNull();
  });
});
