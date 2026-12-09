// @vitest-environment jsdom
/**
 * The Delete key inside an editor: the edited element, or a part standing
 * for it, is never removed; the rest of a selection is. A deletion taking
 * virtual timelines along asks first. Derived in `README.md` ("Deleting").
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import type { Address, Command, Editing, EditorKind, Store } from "@timetoalign/tilie-core";
import {
  bandAddress,
  cardAddress,
  createStore,
  DEFAULT_GRANULARITY,
  deleteQuestion,
  findTimeline,
  idAddress,
  inBlock,
  isLoadError,
  NOTHING_SELECTED,
  partAddress,
  readWorkspace,
  rootHidden,
  type Selection,
  selectionOf,
} from "@timetoalign/tilie-core";
import { DEFAULT_GAP_MODES } from "@timetoalign/tilie-layout";
import { type DrawingOf, drawingOf, openable, rulesOf } from "@timetoalign/tilie-writers";
import { describe, expect, it } from "vitest";
import {
  focusOnCanvas,
  handleKey,
  hidesNameFlag,
  inArrowControl,
  type KeyContext,
  keyboardFocusOnCanvas,
} from "../src/keys.ts";
import { A, blockIn, metrics, mixedView, storeOf } from "./support.ts";
import { virtualView } from "./virtualCards.ts";

const REFUSED = "Close its editor to delete the edited element.";

/** What a Delete did: the refusals shown, the commands sent, the selection after. */
interface Pressed {
  readonly refused: string[];
  readonly dispatched: Command[];
  readonly selection: Selection;
}

/** The store of `mixed` with the editor of `target` open, or none. */
function storeIn(target: Address | null): Store {
  const store = storeOf(mixedView());
  if (target !== null) {
    const refusal = store.open(target);
    if (refusal !== null) throw new Error(refusal.message);
  }
  return store;
}

/** A host asked no deletion question: asking one fails the test. */
const NO_QUESTION: KeyContext["confirmDelete"] = () => {
  throw new Error("no deletion question expected");
};

/** The innermost editor open in `store`, as the canvas reads it; `null` on the arranger. */
function editingIn(store: Store): Editing | null {
  const innermost = store.editing.at(-1);
  return innermost === undefined ? null : { target: innermost.target, kind: innermost.kind };
}

/**
 * The canvas of `store` as a key pressed on it sees it, with `selection`
 * selected: `select` and `focusBlock` recorded, the store's own `open` and
 * `done`, and the fields `overrides` gives.
 */
function contextIn(
  store: Store,
  selection: Selection,
  overrides: Partial<KeyContext> = {},
): KeyContext & { readonly selected: () => Selection; readonly focused: string[] } {
  const editing = editingIn(store);
  let selected = selection;
  const focused: string[] = [];
  return {
    view: store.view,
    selection,
    editing,
    rules: rulesOf(editing, { locked: false, readonly: false }),
    metrics,
    pane: undefined,
    granularity: DEFAULT_GRANULARITY,
    gapModes: DEFAULT_GAP_MODES,
    toggleGapMode: () => {},
    gapEdge: "end",
    chooseGapEdge: () => {},
    editors: store.editing.length,
    select: (next) => {
      selected = next;
    },
    dispatch: (command) => store.dispatch(command) === null,
    refuse: () => {},
    confirmDelete: NO_QUESTION,
    setMode: () => {},
    toggleLock: () => {},
    toggleCoordinates: () => {},
    toggleMatches: () => {},
    zoomIn: () => {},
    zoomOut: () => {},
    fit: () => {},
    abortGesture: () => false,
    done: () => store.done(),
    open: (target) => store.open(target) === null,
    openable: () => null,
    pressed: () => null,
    onDrawing: true,
    drawingOf: () => undefined,
    focusBlock: (block) => focused.push(block),
    ...overrides,
    selected: () => selected,
    focused,
  };
}

/** Delete pressed on the canvas of `store` with `addresses` selected, `confirm` its host's question. */
function deleteWith(
  confirm: KeyContext["confirmDelete"],
  store: Store,
  ...addresses: Address[]
): Pressed & { readonly selected: () => Selection } {
  const pressed = { refused: [] as string[], dispatched: [] as Command[] };
  const context = contextIn(store, selectionOf(addresses), {
    dispatch: (command) => {
      pressed.dispatched.push(command);
      return store.dispatch(command) === null;
    },
    refuse: (message) => pressed.refused.push(message),
    confirmDelete: confirm,
    done: () => {},
    open: () => true,
  });
  const taken = handleKey(context, new KeyboardEvent("keydown", { key: "Delete" }));
  expect(taken).toBe(true);
  return { ...pressed, selection: context.selected(), selected: context.selected };
}

/** Delete pressed on the canvas of `store` with `addresses` selected, asking nothing. */
function deleteIn(store: Store, ...addresses: Address[]): Pressed {
  const { selected: _, ...pressed } = deleteWith(NO_QUESTION, store, ...addresses);
  return pressed;
}

describe("Delete inside an editor", () => {
  const group = inBlock(A, idAddress("group_1"));
  const score = inBlock(A, idAddress("score"));
  it.each([
    [{ block: A }, [{ block: A }]],
    [group, [group]],
    [group, [inBlock(A, partAddress(idAddress("group_1"), "name"))]],
    [score, [inBlock(A, cardAddress("score"))]],
    [score, [inBlock(A, partAddress(idAddress("score"), "name"))]],
  ])("in the editor of %j refuses to delete %j, the edited element", (target, addresses) => {
    const store = storeIn(target);
    const [view, entries] = [store.view, store.journal.length];
    const pressed = deleteIn(store, ...addresses);
    expect(pressed).toEqual({
      refused: [REFUSED],
      dispatched: [],
      selection: selectionOf(addresses),
    });
    expect(store.view).toBe(view);
    expect(store.journal).toHaveLength(entries);
  });

  it("removes the rest of a selection that holds the edited element", () => {
    const store = storeIn(inBlock(A, idAddress("excerpt")));
    const dlt = inBlock(A, idAddress("dlt_1"));
    const pressed = deleteIn(store, inBlock(A, cardAddress("excerpt")), dlt);
    expect(pressed).toEqual({
      refused: [],
      dispatched: [{ type: "remove", targets: [dlt] }],
      selection: NOTHING_SELECTED,
    });
    const { manifest } = blockIn(store.view, A);
    expect(findTimeline(manifest, "dlt_1")).toBeUndefined();
    expect(findTimeline(manifest, "excerpt")?.children).toEqual([]);
  });

  it("leaves an ancestor card alone, and removes the rest of the selection", () => {
    // `recording` holds the member `excerpt`: its one card is its ancestor card behind `group_2`.
    const card = inBlock(A, cardAddress("recording"));
    const store = storeIn(null);
    const view = store.view;
    expect(deleteIn(store, card)).toEqual({
      refused: [],
      dispatched: [],
      selection: selectionOf([card]),
    });
    expect(store.view).toBe(view);
    const dlt = inBlock(A, idAddress("dlt_1"));
    expect(deleteIn(store, card, dlt)).toEqual({
      refused: [],
      dispatched: [{ type: "remove", targets: [dlt] }],
      selection: NOTHING_SELECTED,
    });
    const alone = storeIn(null);
    deleteIn(alone, dlt);
    expect(blockIn(store.view, A).manifest).toEqual(blockIn(alone.view, A).manifest);
  });

  it("removes the block on the arranger", () => {
    const store = storeIn(null);
    const pressed = deleteIn(store, { block: A });
    expect(pressed).toEqual({
      refused: [],
      dispatched: [{ type: "remove", targets: [{ block: A }] }],
      selection: NOTHING_SELECTED,
    });
    expect(Object.keys(store.view.blocks)).toEqual([]);
  });
});

describe("Delete taking virtual timelines along", () => {
  const allegro = inBlock(A, idAddress("allegro"));
  const question = (store: Store) => {
    const asked = deleteQuestion(store.view, { type: "remove", targets: [allegro] });
    if (asked === null || asked.hide === null) throw new Error("no question");
    return asked;
  };

  it.each([
    ["Delete all", "remove"],
    ["Hide instead", "hide"],
  ] as const)("asks first, then stores %s", async (_, answer) => {
    const store = storeOf(virtualView());
    const expected = question(store);
    const asked: unknown[] = [];
    let answerNow = () => {};
    const chosen = new Promise<void>((resolve) => {
      answerNow = resolve;
    });
    const card = inBlock(A, cardAddress("allegro"));
    const pressed = deleteWith(
      (shown) => {
        asked.push(shown);
        return chosen.then(() => shown[answer]);
      },
      store,
      card,
    );
    expect([asked, pressed.dispatched, pressed.selected()]).toEqual([
      [expected],
      [],
      selectionOf([card]),
    ]);
    answerNow();
    await chosen;
    await Promise.resolve();
    expect([pressed.dispatched, pressed.selected()]).toEqual([
      [expected[answer]],
      NOTHING_SELECTED,
    ]);
    const { manifest } = blockIn(store.view, A);
    expect(manifest.timelines.map((timeline) => timeline.id)).toEqual(
      answer === "remove" ? [] : ["allegro"],
    );
    expect(rootHidden(manifest, "allegro")).toBe(answer === "hide");
  });

  it("stores nothing on Cancel", async () => {
    const store = storeOf(virtualView());
    const card = inBlock(A, cardAddress("allegro"));
    const answered = Promise.resolve(null);
    const pressed = deleteWith(() => answered, store, card);
    await answered;
    await Promise.resolve();
    expect([pressed.dispatched, pressed.selected()]).toEqual([[], selectionOf([card])]);
    expect(blockIn(store.view, A).manifest.timelines.map((timeline) => timeline.id)).toEqual([
      "allegro",
    ]);
  });

  it("asks nothing where the block goes whole", () => {
    const store = storeOf(virtualView());
    expect(deleteIn(store, { block: A })).toEqual({
      refused: [],
      dispatched: [{ type: "remove", targets: [{ block: A }] }],
      selection: NOTHING_SELECTED,
    });
  });
});

describe("keyboard focus on the canvas, for a cut name's flag", () => {
  /** `element` answering `:focus-visible` as a browser does for keyboard focus. */
  function focusVisible(element: Element): void {
    const matches = element.matches.bind(element);
    Object.defineProperty(element, "matches", {
      value: (selector: string) => selector === ":focus-visible" || matches(selector),
    });
  }

  it("counts only focus the browser reads as keyboard focus", () => {
    const root = document.createElement("div");
    root.className = "tilie-canvas";
    root.tabIndex = 0;
    const field = document.createElement("input");
    const outside = document.createElement("button");
    root.append(field);
    document.body.append(root, outside);
    root.focus();
    expect(keyboardFocusOnCanvas(root, root)).toBe(false);
    focusVisible(root);
    focusVisible(field);
    focusVisible(outside);
    expect(keyboardFocusOnCanvas(root, root)).toBe(true);
    expect(keyboardFocusOnCanvas(root, field)).toBe(false);
    expect(keyboardFocusOnCanvas(root, outside)).toBe(false);
    root.remove();
    outside.remove();
  });
});

describe("arrow keys a control in the canvas reads itself", () => {
  /** Whether `key` pressed on `target` is left to the control `target` lies in. */
  function left(target: Element, key: string): boolean {
    const event = new KeyboardEvent("keydown", { key, bubbles: true });
    let answer = false;
    target.addEventListener("keydown", (pressed) => {
      answer = inArrowControl(pressed as KeyboardEvent);
    });
    target.dispatchEvent(event);
    return answer;
  }

  it.each(["toolbar", "radiogroup"])("leaves arrows, Home and End to a %s", (role) => {
    const control = document.createElement("div");
    control.setAttribute("role", role);
    const button = document.createElement("button");
    control.append(button);
    document.body.append(control);
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]) {
      expect(left(button, key)).toBe(true);
    }
    expect(left(button, "Delete")).toBe(false);
    expect(left(button, "1")).toBe(false);
    control.remove();
  });

  it("keeps the arrows of every other element", () => {
    const group = document.createElement("div");
    group.setAttribute("role", "group");
    const button = document.createElement("button");
    group.append(button);
    document.body.append(group);
    expect(left(button, "ArrowRight")).toBe(false);
    group.remove();
  });
});

describe("the canvas's drawing holding the focus, and Escape hiding a name's flag", () => {
  /** The canvas with a block's node and a control in it, a button, a field and a dialog outside. */
  function page() {
    const root = document.createElement("div");
    root.className = "tilie-canvas";
    const block = document.createElement("div");
    block.className = "svelte-flow__node";
    const control = document.createElement("button");
    const radios = document.createElement("div");
    radios.setAttribute("role", "radiogroup");
    const radio = document.createElement("button");
    radio.setAttribute("role", "radio");
    radios.append(radio);
    root.append(block, control, radios);
    const outside = document.createElement("button");
    const field = document.createElement("input");
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const inDialog = document.createElement("button");
    dialog.append(inDialog);
    document.body.append(root, outside, field, dialog);
    const remove = () => {
      for (const item of [root, outside, field, dialog]) item.remove();
    };
    return { root, block, control, radio, outside, field, inDialog, remove };
  }

  /** Whether `key` pressed on `target` hides the flag on `root`. */
  function hides(root: Element, target: Element, init: KeyboardEventInit): boolean {
    let answer = false;
    target.addEventListener("keydown", (event) => {
      answer = hidesNameFlag(root, event as KeyboardEvent);
    });
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
    return answer;
  }

  it("counts the canvas's own tab stop and a block's node, never a control in it", () => {
    const { root, block, control, radio, outside, remove } = page();
    expect(focusOnCanvas(root, root)).toBe(true);
    expect(focusOnCanvas(root, block)).toBe(true);
    expect(focusOnCanvas(root, control)).toBe(false);
    expect(focusOnCanvas(root, radio)).toBe(false);
    expect(focusOnCanvas(root, outside)).toBe(false);
    remove();
  });

  it("hides on a plain Escape anywhere but a text field or an open dialog", () => {
    const { root, block, control, outside, field, inDialog, remove } = page();
    for (const target of [root, block, control, outside]) {
      expect(hides(root, target, { key: "Escape" })).toBe(true);
    }
    expect(hides(root, field, { key: "Escape" })).toBe(false);
    expect(hides(root, inDialog, { key: "Escape" })).toBe(false);
    expect(hides(root, outside, { key: "Escape", ctrlKey: true })).toBe(false);
    expect(hides(root, outside, { key: "Escape", altKey: true })).toBe(false);
    expect(hides(root, root, { key: "Enter" })).toBe(false);
    remove();
  });
});

describe("walking the drawing by keys", () => {
  const bundle = { block: A };
  const group1 = inBlock(A, idAddress("group_1"));
  const group2 = inBlock(A, idAddress("group_2"));
  const annotations = inBlock(A, cardAddress("annotations"));
  const score = inBlock(A, cardAddress("score"));
  const regions = inBlock(A, bandAddress("annotations", "regions"));
  const verse = inBlock(A, idAddress("region_1"));

  /** `key` pressed on the canvas of `store` with `selected` selected, the drawings as the canvas draws them. */
  function press(
    store: Store,
    selected: readonly Address[],
    init: KeyboardEventInit,
    overrides: Partial<KeyContext> = {},
  ) {
    const { view } = store;
    const drawings: DrawingOf = (id) => {
      const block = view.blocks[id];
      return block === undefined ? undefined : drawingOf(block, view.graphical, metrics);
    };
    const selection = selectionOf(selected);
    const editing = editingIn(store);
    const context = contextIn(store, selection, {
      drawingOf: drawings,
      openable: () => openable(view, selection, drawings, editing),
      ...overrides,
    });
    const taken = handleKey(context, new KeyboardEvent("keydown", init));
    return {
      taken,
      selection: context.selected(),
      focused: context.focused,
      editing: store.editing.map(({ target, kind }) => ({ target, kind })),
    };
  }

  const TAB = { key: "Tab" };
  const SHIFT_TAB = { key: "Tab", shiftKey: true };
  const ENTER = { key: "Enter" };
  const SHIFT_ENTER = { key: "Enter", shiftKey: true };

  it("leaves Tab, Shift+Tab, Shift+Enter and Enter to a control in the canvas", () => {
    for (const init of [TAB, SHIFT_TAB, SHIFT_ENTER, ENTER]) {
      const store = storeIn(null);
      expect(press(store, [annotations], init, { onDrawing: false })).toEqual({
        taken: false,
        selection: selectionOf([annotations]),
        focused: [],
        editing: [],
      });
    }
  });

  it("steps by Tab to the next item and never past either end", () => {
    const store = storeIn(bundle);
    const editing = [{ target: bundle, kind: "bundle" }];
    expect(press(store, [group2], TAB)).toEqual({
      taken: true,
      selection: selectionOf([group1]),
      focused: [A],
      editing,
    });
    for (const [selected, init] of [
      [[group2], SHIFT_TAB],
      [[annotations], TAB],
      [[], TAB],
    ] as const) {
      expect(press(store, selected, init)).toEqual({
        taken: false,
        selection: selectionOf(selected),
        focused: [],
        editing,
      });
    }
  });

  it("goes by Enter into a block, a frame, a card and a band", () => {
    const store = storeIn(null);
    expect(press(store, [bundle], ENTER)).toEqual({
      taken: true,
      selection: selectionOf([group2]),
      focused: [A],
      editing: [{ target: bundle, kind: "bundle" }],
    });
    expect(press(store, [group1], ENTER)).toEqual({
      taken: true,
      selection: selectionOf([score]),
      focused: [A],
      editing: [
        { target: bundle, kind: "bundle" },
        { target: group1, kind: "group" },
      ],
    });
    expect(press(store, [score], ENTER)).toEqual({
      taken: true,
      selection: selectionOf([inBlock(A, bandAddress("score", "conversion_maps"))]),
      focused: [A],
      editing: [
        { target: bundle, kind: "bundle" },
        { target: group1, kind: "group" },
        { target: inBlock(A, idAddress("score")), kind: "timeline" },
      ],
    });
    const timeline = storeIn(inBlock(A, idAddress("annotations")));
    expect(press(timeline, [regions], ENTER)).toEqual({
      taken: true,
      selection: selectionOf([verse]),
      focused: [A],
      editing: [{ target: inBlock(A, idAddress("annotations")), kind: "timeline" }],
    });
  });

  /** A store over the end-to-end workspace `bundles.tle.json`, the editors of `opened` open in turn. */
  function bundlesStore(...opened: readonly (readonly [Address, EditorKind?])[]): Store {
    const read = readWorkspace(
      readFileSync(
        path.join(import.meta.dirname, "..", "..", "..", "e2e", "fixtures", "bundles.tle.json"),
        "utf8",
      ),
    );
    if (isLoadError(read)) throw new Error("bundles.tle.json is refused");
    const store = createStore(read);
    for (const [target, kind] of opened) {
      const refusal = store.open(target, kind);
      if (refusal !== null) throw new Error(refusal.message);
    }
    return store;
  }

  it("leaves a child's timeline editor by Shift+Enter on its band, selecting the timeline", () => {
    const store = bundlesStore();
    const child = { block: "bshared000", id: "recapitulation_first" };
    expect(store.open(child)).toBeNull();
    const maps = { block: "bshared000", ...bandAddress("recapitulation_first", "conversion_maps") };
    expect(press(store, [maps], SHIFT_ENTER)).toEqual({
      taken: true,
      selection: selectionOf([child]),
      focused: ["bshared000"],
      editing: [],
    });
  });

  it("steps by Tab among the children in a children editor and leaves it by Shift+Enter", () => {
    const exposition = { block: "bshared000", id: "exposition" };
    const first = { block: "bshared000", id: "exposition_first" };
    const second = { block: "bshared000", id: "exposition_second" };
    const opened = (): Store => bundlesStore([exposition], [exposition, "children"]);
    const both = [
      { target: exposition, kind: "timeline" },
      { target: exposition, kind: "children" },
    ];
    expect(press(opened(), [first], TAB)).toEqual({
      taken: true,
      selection: selectionOf([second]),
      focused: ["bshared000"],
      editing: both,
    });
    expect(press(opened(), [second], TAB)).toEqual({
      taken: false,
      selection: selectionOf([second]),
      focused: [],
      editing: both,
    });
    expect(press(opened(), [first], SHIFT_ENTER)).toEqual({
      taken: true,
      selection: selectionOf([{ block: "bshared000", ...cardAddress("exposition") }]),
      focused: ["bshared000"],
      editing: [{ target: exposition, kind: "timeline" }],
    });
    expect(press(opened(), [], ENTER)).toEqual({
      taken: true,
      selection: selectionOf([first]),
      focused: ["bshared000"],
      editing: both,
    });
  });

  it("goes by Shift+Enter twice from a child to the timeline drawn in a card, then out", () => {
    const sketches = { block: "bungroup00" };
    const pages = { block: "bungroup00", id: "pages" };
    const card = { block: "bungroup00", ...cardAddress("pages") };
    const store = bundlesStore([sketches], [pages], [pages, "children"]);
    expect(press(store, [{ block: "bungroup00", id: "page_1" }], SHIFT_ENTER)).toEqual({
      taken: true,
      selection: selectionOf([card]),
      focused: ["bungroup00"],
      editing: [
        { target: sketches, kind: "bundle" },
        { target: pages, kind: "timeline" },
      ],
    });
    for (const init of [TAB, SHIFT_TAB]) {
      expect(press(store, [card], init)).toEqual({
        taken: false,
        selection: selectionOf([card]),
        focused: [],
        editing: [
          { target: sketches, kind: "bundle" },
          { target: pages, kind: "timeline" },
        ],
      });
    }
    expect(press(store, [card], SHIFT_ENTER)).toEqual({
      taken: true,
      selection: selectionOf([card]),
      focused: ["bungroup00"],
      editing: [{ target: sketches, kind: "bundle" }],
    });
  });

  it("takes Shift+Enter and changes nothing where the selection has no container", () => {
    for (const selected of [[{ block: A }], []]) {
      expect(press(storeIn(null), selected, SHIFT_ENTER)).toEqual({
        taken: true,
        selection: selectionOf(selected),
        focused: [],
        editing: [],
      });
    }
  });

  it("goes by Enter from a card shared by two frames to its first band", () => {
    const g1 = { block: "btwogroups", id: "g1" };
    const store = bundlesStore([{ block: "btwogroups" }], [g1]);
    const shared = { block: "btwogroups", ...cardAddress("t") };
    expect(press(store, [shared], ENTER)).toEqual({
      taken: true,
      selection: selectionOf([{ block: "btwogroups", ...bandAddress("t", "markers") }]),
      focused: ["btwogroups"],
      editing: [
        { target: { block: "btwogroups" }, kind: "bundle" },
        { target: g1, kind: "group" },
        { target: { block: "btwogroups", id: "t" }, kind: "timeline" },
      ],
    });
  });

  it("selects nothing by Enter in an editor that refused to open", () => {
    const store = storeIn(null);
    expect(press(store, [bundle], ENTER, { open: () => false })).toEqual({
      taken: true,
      selection: selectionOf([bundle]),
      focused: [],
      editing: [],
    });
  });

  it("goes by Shift+Enter to the container, leaving the editor as Done at the edited element", () => {
    const store = storeIn(inBlock(A, idAddress("annotations")));
    const editing = [{ target: inBlock(A, idAddress("annotations")), kind: "timeline" }];
    expect(press(store, [verse], SHIFT_ENTER)).toEqual({
      taken: true,
      selection: selectionOf([regions]),
      focused: [A],
      editing,
    });
    expect(press(store, [regions], SHIFT_ENTER)).toEqual({
      taken: true,
      selection: selectionOf([annotations]),
      focused: [A],
      editing: [],
    });
    const group = storeIn(group1);
    expect(press(group, [score], SHIFT_ENTER)).toEqual({
      taken: true,
      selection: selectionOf([group1]),
      focused: [A],
      editing: [],
    });
  });
});
