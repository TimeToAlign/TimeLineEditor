// @vitest-environment jsdom
/**
 * The resize toolbar (README, "The resize toolbar"): the modes and handles
 * the level allows for a block, a frame or a card of its drawing, and a
 * handle's gesture: a click stays a click, a drag shows the box at the
 * pointer at the next frame, previews the view its command gives once the
 * pointer rests and stores that command once, Escape through the canvas's
 * slot stores nothing. Mounted inside a Svelte Flow canvas of one node.
 */

import type { ElementAddress, View } from "@timetoalign/tilie-core";
import {
  addressKey,
  BUNDLE_ADDRESS,
  cardAddress,
  idAddress,
  isCommandError,
  preview,
} from "@timetoalign/tilie-core";
import type { DrawnBox } from "@timetoalign/tilie-layout";
import { boxOf } from "@timetoalign/tilie-layout";
import { drawingOf } from "@timetoalign/tilie-writers";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Level } from "../src/containers.ts";
import { LEVELS } from "../src/containers.ts";
import { motionOf } from "../src/gestures/host.ts";
import { REST } from "../src/gestures/resize.ts";
import { itemResizeCommand, itemResizeValues } from "../src/items.ts";
import type { ResizeMode } from "../src/resize.ts";
import { resize, resizeCommand } from "../src/resize.ts";
import type { Call } from "./dom.ts";
import { kinds, pointer, recordingActions, stubCanvasGlobals } from "./dom.ts";
import { A, blockIn, metrics, viewOf } from "./support.ts";
import Harness from "./ToolbarHarness.svelte";

const VIEW = viewOf({ id: A, fixture: "bundles/bundle_mixed" });
const BLOCK = blockIn(VIEW, A);
const DRAWING = drawingOf(BLOCK, VIEW.graphical, metrics);

/** The box of A's drawing at `address`; `{}` names the block. */
function box(address: ElementAddress): DrawnBox {
  const found = boxOf(DRAWING, address);
  if (found === undefined) throw new Error(`no box at ${addressKey(address)}`);
  return found;
}

let mounted: ReturnType<typeof mount> | undefined;

function clear(): void {
  if (mounted !== undefined) unmount(mounted);
  mounted = undefined;
  document.body.innerHTML = "";
}

beforeEach(() => {
  stubCanvasGlobals(() => false);
});

afterEach(() => {
  clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface Shown {
  readonly buttons: readonly string[];
  readonly pressed: readonly string[];
  readonly disabled: readonly string[];
  readonly handles: readonly string[];
}

/** Mount the toolbar on block A for the box at `address` and return the actions' calls. */
function mountOn(level: Level, mode: ResizeMode, address: ElementAddress, locked = false): Call[] {
  clear();
  const { actions, calls } = recordingActions(VIEW, { rules: LEVELS[level] });
  const toolbar = {
    block: BLOCK,
    box: box(address),
    level,
    bounds: { x: 0, y: 0, width: 100, height: 50 },
    zoom: 1,
    locked,
    mode,
  };
  mounted = mount(Harness, { target: document.body, props: { toolbar, actions } });
  flushSync();
  // The pane far around every point a case presses, so no resize pans the canvas.
  const pane = document.querySelector(".svelte-flow");
  if (pane === null) throw new Error("no canvas");
  vi.spyOn(pane, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: -1000, y: -1000, width: 3000, height: 3000 }),
  );
  return calls;
}

/** What the toolbar shows for the box at `address`. */
function show(level: Level, mode: ResizeMode, address: ElementAddress, locked = false): Shown {
  mountOn(level, mode, address, locked);
  const buttons = [...document.querySelectorAll("button[data-testid^='mode-']")];
  const label = (button: Element) => button.textContent ?? "";
  return {
    buttons: buttons.map(label),
    pressed: buttons.filter((b) => b.getAttribute("aria-checked") === "true").map(label),
    disabled: buttons.filter((b) => (b as HTMLButtonElement).disabled).map(label),
    handles: [...document.querySelectorAll("[data-testid^='handle-']")].map(
      (handle) => handle.getAttribute("data-testid")?.slice("handle-".length) ?? "",
    ),
  };
}

/** The titles of the mode buttons shown. */
function titles(): string[] {
  return [...document.querySelectorAll("button[data-testid^='mode-']")].map(
    (button) => button.getAttribute("title") ?? "",
  );
}

function handle(name: string): Element {
  const found = document.querySelector(`[data-testid="handle-${name}"]`);
  if (found === null) throw new Error(`no handle ${name}`);
  return found;
}

/** The view `command` gives. */
function after(view: View, command: Parameters<typeof preview>[1]): View {
  const shown = preview(view, command);
  if (isCommandError(shown)) throw new Error(shown.message);
  return shown;
}

const EIGHT = [
  "top-left",
  "top",
  "top-right",
  "right",
  "bottom-right",
  "bottom",
  "bottom-left",
  "left",
];
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
const THREE = ["Scale", "Box", "Stretch"];

describe("the modes and handles", () => {
  it("offers a block every mode on the arranger", () => {
    expect(show("arranger", "stretch", BUNDLE_ADDRESS)).toEqual({
      buttons: THREE,
      pressed: ["Stretch"],
      disabled: [],
      handles: EIGHT,
    });
    expect(show("arranger", "scale", BUNDLE_ADDRESS).handles).toEqual(CORNERS);
    expect(titles()[2]).toBe("Stretch: stretch lengths and distances (3)");
  });

  it("shows no handle and disables the modes while locked", () => {
    expect(show("arranger", "box", BUNDLE_ADDRESS, true)).toEqual({
      buttons: THREE,
      pressed: ["Box"],
      disabled: THREE,
      handles: [],
    });
  });

  it("offers a frame every mode on the arranger, scaled from its corners", () => {
    expect(show("arranger", "scale", idAddress("group_1"))).toEqual({
      buttons: THREE,
      pressed: ["Scale"],
      disabled: [],
      handles: CORNERS,
    });
    expect(titles()).toEqual([
      "Scale: scale everything, proportions kept (1)",
      "Box: resize the box, the content stays (2)",
      "Stretch: stretch lengths and distances (3)",
    ]);
  });

  it("offers the edited block and its cards every mode in the bundle editor", () => {
    expect(show("bundle", "box", BUNDLE_ADDRESS).handles).toEqual(EIGHT);
    expect(show("bundle", "stretch", cardAddress("annotations"))).toEqual({
      buttons: THREE,
      pressed: ["Stretch"],
      disabled: [],
      handles: EIGHT,
    });
  });

  it("offers the edited frame and its held cards every mode in the group editor", () => {
    expect(show("group", "box", idAddress("group_1")).handles).toEqual(EIGHT);
    expect(show("group", "stretch", idAddress("group_1")).handles).toEqual([
      "top",
      "top-right",
      "right",
      "bottom-right",
      "bottom",
    ]);
    expect(show("group", "scale", cardAddress("performance"))).toEqual({
      buttons: THREE,
      pressed: ["Scale"],
      disabled: [],
      handles: ["bottom-right"],
    });
    expect(titles()).toEqual([
      "Scale: scale the whole group (1)",
      "Box: resize the box, the content stays (2)",
      "Stretch: stretch every member's length, this card's distances (3)",
    ]);
    expect(show("group", "box", cardAddress("performance")).handles).toEqual([
      "right",
      "bottom-right",
      "bottom",
    ]);
  });

  it("offers the edited card every mode in the timeline editor", () => {
    expect(show("timeline", "box", cardAddress("annotations")).handles).toEqual(EIGHT);
    expect(show("timeline", "stretch", cardAddress("score")).handles).toEqual([
      "right",
      "bottom-right",
      "bottom",
    ]);
  });

  it("shows nothing where the level does not resize the box", () => {
    const nothing = { buttons: [], pressed: [], disabled: [], handles: [] };
    expect(show("group", "box", BUNDLE_ADDRESS)).toEqual(nothing);
    expect(show("timeline", "box", idAddress("group_1"))).toEqual(nothing);
  });
});

/** One animation frame, then Svelte's updates. */
function frame(): void {
  vi.advanceTimersByTime(16);
  flushSync();
}

/** The pointer at rest: the frame and the rest's timer run, then Svelte's updates. */
function rest(): void {
  vi.advanceTimersByTime(REST);
  flushSync();
}

describe("a handle's gesture", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resizes the block: the box follows at the next frame, the view its command gives at rest, the command stored once", () => {
    const calls = mountOn("arranger", "box", BUNDLE_ADDRESS);
    const right = handle("right");
    pointer(right, "pointerdown", 100, 25);
    pointer(right, "pointermove", 160, 25);
    expect(calls).toEqual([]);
    frame();
    // The motion: the block as stored, its box 60 wider at the pointer.
    const [moving] = calls;
    const view = moving !== undefined && "with" in moving ? moving.with?.view : undefined;
    if (view === undefined) throw new Error("no motion previewed");
    expect(motionOf(view)).toEqual({
      from: VIEW,
      box: box(BUNDLE_ADDRESS),
      bounds: { x: 0, y: 0, width: 160, height: 50 },
    });
    rest();
    pointer(right, "pointerup", 160, 25);
    const { values } = resize(BLOCK, VIEW.graphical, metrics, "box", "right", { dx: 60, dy: 0 });
    const command = resizeCommand(BLOCK, values);
    if (command === null) throw new Error("the resize changes nothing");
    expect(calls.slice(1)).toEqual([
      { preview: A, with: { view: after(VIEW, command) } },
      { dispatch: command },
      { preview: A, with: null },
    ]);
  });

  it("resizes a frame by the places its command states", () => {
    const calls = mountOn("arranger", "box", idAddress("group_1"));
    const right = handle("right");
    pointer(right, "pointerdown", 100, 25);
    pointer(right, "pointermove", 160, 25);
    rest();
    pointer(right, "pointerup", 160, 25);
    const places = itemResizeValues(
      VIEW,
      A,
      box(idAddress("group_1")),
      "arranger",
      "box",
      "right",
      { dx: 60, dy: 0 },
      metrics,
    );
    const command = itemResizeCommand(VIEW, A, places, "arranger", metrics);
    if (command === null) throw new Error("the resize changes nothing");
    // The frame's motion shows the drawing as stored, the exact view at rest.
    expect(calls.slice(1)).toEqual([
      { preview: A, with: { view: after(VIEW, command) } },
      { dispatch: command },
      { preview: A, with: null },
    ]);
  });

  it("is a click within the click distance, and stores nothing after Escape", () => {
    const calls = mountOn("arranger", "box", BUNDLE_ADDRESS);
    const right = handle("right");
    pointer(right, "pointerdown", 100, 25);
    pointer(right, "pointermove", 103, 25);
    pointer(right, "pointerup", 103, 25);
    expect(calls).toEqual([]);

    clear();
    const escaped = mountOn("arranger", "box", BUNDLE_ADDRESS);
    pointer(handle("right"), "pointerdown", 100, 25);
    pointer(handle("right"), "pointermove", 160, 25);
    frame();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    flushSync();
    rest();
    pointer(handle("right"), "pointerup", 160, 25);
    expect(kinds(escaped)).toEqual(["preview", "preview"]);
    expect(escaped[1]).toEqual({ preview: A, with: null });
  });
});
