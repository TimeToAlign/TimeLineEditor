// @vitest-environment jsdom
/**
 * A resize lays nothing out while the pointer moves (README, "Layouts during
 * a resize"): layout's `draw` is counted through a passthrough mock while a
 * handle of block A is dragged on the canvas in each mode. Pointer moves and
 * the frames that show them draw nothing; a rest draws what the command of
 * the travel needs, once; a release where the pointer rested draws nothing
 * more. The node follows the pointer meanwhile: its box is the motion's.
 */

import type { Store } from "@timetoalign/tilie-core";
import { selectionOf } from "@timetoalign/tilie-core";
import { draw } from "@timetoalign/tilie-layout";
import { drawingOf } from "@timetoalign/tilie-writers";
import type { Viewport } from "@xyflow/svelte";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REST } from "../src/gestures/resize.ts";
import type { Handle, ResizeMode } from "../src/resize.ts";
import { resize } from "../src/resize.ts";
import Harness from "./CanvasHarness.svelte";
import { pointer, settle, stubCanvasGlobals } from "./dom.ts";
import { A, metrics, mixedView, storeOf, withoutAncestorCards } from "./support.ts";

vi.mock("@timetoalign/tilie-layout", async (importOriginal) => {
  const original = await importOriginal<typeof import("@timetoalign/tilie-layout")>();
  return { ...original, draw: vi.fn(original.draw) };
});

interface Mounted {
  select(next: ReturnType<typeof selectionOf>): void;
  showAt(next: Viewport): void;
}

let mounted: ReturnType<typeof mount> | undefined;
let store: Store;

beforeEach(() => {
  stubCanvasGlobals();
});

afterEach(() => {
  if (mounted !== undefined) unmount(mounted);
  mounted = undefined;
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** `bundle_mixed` alone at (40, 80), its ancestor card hidden, `{block: A}` selected in `mode`. */
async function show(mode: ResizeMode): Promise<void> {
  store = storeOf(withoutAncestorCards(mixedView()));
  const instance = mount(Harness, { target: document.body, props: { store, metrics } });
  mounted = instance;
  // `tsc` reads the harness through Svelte's generic module declaration, which leaves its exports untyped.
  const harness = instance as Mounted;
  await settle();
  harness.showAt({ x: 0, y: 0, zoom: 1 });
  await settle();
  harness.select(selectionOf([{ block: A }]));
  await settle();
  const button = document.querySelector<HTMLButtonElement>(`[data-testid="mode-${mode}"]`);
  if (button === null) throw new Error(`no ${mode} button`);
  button.click();
  await settle();
  // The pane far around every point pressed, so no resize pans the canvas.
  const pane = document.querySelector(".svelte-flow");
  if (pane === null) throw new Error("no canvas");
  vi.spyOn(pane, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: -1000, y: -1000, width: 3000, height: 3000 }),
  );
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"],
  });
}

function handle(name: Handle): Element {
  const found = document.querySelector(`[data-testid="handle-${name}"]`);
  if (found === null) throw new Error(`no handle ${name}`);
  return found;
}

/** The node of block A as the canvas shows it. */
function node(): HTMLElement {
  const found = document.querySelector<HTMLElement>(`.svelte-flow__node[data-id="${A}"]`);
  if (found === null) throw new Error("no node A");
  return found;
}

/** How many times layout has drawn since the last call. */
function draws(): number {
  const count = vi.mocked(draw).mock.calls.length;
  vi.mocked(draw).mockClear();
  return count;
}

/** One animation frame, then Svelte's updates. */
function frame(): void {
  vi.advanceTimersByTime(16);
  flushSync();
}

/** Five moves of `(dx, dy)` from `(x, y)`, each followed by a frame; the point reached. */
function moves(target: Element, x: number, y: number, dx: number, dy: number): [number, number] {
  let at: [number, number] = [x, y];
  for (let step = 1; step <= 5; step += 1) {
    at = [x + step * dx, y + step * dy];
    pointer(target, "pointermove", ...at);
    frame();
  }
  return at;
}

/** The pointer at rest: the rest's timer runs, then Svelte's updates. */
function rest(): void {
  vi.advanceTimersByTime(REST);
  flushSync();
}

const CASES: readonly {
  mode: ResizeMode;
  handle: Handle;
  step: readonly [number, number];
  /** The draws of the first rest, of the second, and of a release without a rest. */
  counts: readonly [number, number, number];
}[] = [
  { mode: "stretch", handle: "right", step: [12, 0], counts: [3, 2, 2] },
  { mode: "box", handle: "right", step: [12, 0], counts: [0, 0, 0] },
  { mode: "scale", handle: "bottom-right", step: [12, 6], counts: [0, 0, 0] },
];

describe("layouts during a resize", () => {
  for (const { mode, handle: name, step, counts } of CASES) {
    it(`${mode}: none while the pointer moves, ${counts.join(", ")} at the rests and a release`, async () => {
      await show(mode);
      const grip = handle(name);
      draws();
      pointer(grip, "pointerdown", 500, 300);
      let at = moves(grip, 500, 300, ...step);
      expect(draws()).toBe(0);
      rest();
      expect(draws()).toBe(counts[0]);
      at = moves(grip, ...at, ...step);
      expect(draws()).toBe(0);
      rest();
      expect(draws()).toBe(counts[1]);
      // Released where it rested: the command's drawings are drawn already.
      pointer(grip, "pointerup", ...at);
      expect(draws()).toBe(0);
      vi.useRealTimers();
      await settle();
      expect(draws()).toBe(0);
      // A second resize released without a rest draws its command once.
      vi.useFakeTimers({
        toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"],
      });
      const again = handle(name);
      pointer(again, "pointerdown", 500, 300);
      at = moves(again, 500, 300, ...step);
      expect(draws()).toBe(0);
      pointer(again, "pointerup", ...at);
      vi.useRealTimers();
      await settle();
      expect(draws()).toBe(counts[2]);
    });
  }

  it("shows the node scaled to the pointer during a Stretch, laid out when it rests", async () => {
    await show("stretch");
    const grip = handle("right");
    const width = Number.parseFloat(node().style.width);
    const svg = node().querySelector("svg");
    pointer(grip, "pointerdown", 500, 300);
    moves(grip, 500, 300, 12, 0);
    // 60 canvas units wider at zoom 1: scaled by (width + 60) / width along x, from x = 40.
    const sx = (width + 60) / width;
    expect(node().style.scale).toBe(`${sx} 1`);
    expect(node().style.translate).toBe(`${40 - sx * 40}px 0px`);
    expect(Number.parseFloat(node().style.width)).toBe(width);
    // The block node is the same: nothing it draws was drawn again.
    expect(node().querySelector("svg")).toBe(svg);
    rest();
    // At rest: the block as the command of the travel leaves it, drawn, unscaled.
    const block = store.view.blocks[A];
    if (block === undefined) throw new Error("no block A");
    const delta = { dx: 60, dy: 0 };
    const { values } = resize(block, store.view.graphical, metrics, "stretch", "right", delta);
    const exact = drawingOf({ ...block, ...values }, store.view.graphical, metrics);
    expect(node().style.scale).toBe("");
    expect(node().style.translate).toBe("");
    expect(Number.parseFloat(node().style.width)).toBe(exact.width * block.scale);
  });
});
