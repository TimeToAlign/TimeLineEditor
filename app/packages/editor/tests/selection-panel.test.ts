/** The selection tab; the expected values are derived in `README.md` ("The selection tab"). */

import { liveStore } from "@timetoalign/tilie-arranger";
import type { Address, Selection, Store } from "@timetoalign/tilie-core";
import {
  findTimeline,
  manifestFileOf,
  NOTHING_SELECTED,
  selectionOf,
} from "@timetoalign/tilie-core";
import { resolveSelection } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExportSettings } from "../src/inspector/export/settings.svelte.ts";
import { ManifestText } from "../src/inspector/manifestText.svelte.ts";
import SelectionPanel from "../src/inspector/SelectionPanel.svelte";
import { effectiveSelection } from "../src/inspector/selection.ts";
import { shownSelection } from "../src/inspector/words.ts";
import { holder } from "./holder.svelte.ts";
import { MIXED, mixedStore } from "./mixed.ts";
import { blockId, posting, storeMints, storeOf } from "./support.ts";

const A = blockId(0);

let app: ReturnType<typeof mount> | undefined;

afterEach(() => {
  if (app !== undefined) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

function show(
  store: Store,
  manifest = new ManifestText(),
  context = posting(),
  locked = false,
  selection: Selection | { value: Selection } = NOTHING_SELECTED,
  onselect: (addresses: readonly Address[]) => void = () => {},
): void {
  const live = liveStore(store);
  const held = "value" in selection ? selection : { value: selection };
  app = mount(SelectionPanel, {
    target: document.body,
    context,
    props: {
      store,
      manifest,
      locked,
      exportSettings: new ExportSettings(),
      get selection() {
        return held.value;
      },
      /** What the tab shows, read as the inspector reads it, again whenever the store or the selection changes. */
      get effective() {
        const innermost = live.editing.at(-1);
        const subjects = resolveSelection(live.view, held.value, innermost ?? null, fontMetrics);
        return effectiveSelection(live.view, held.value, subjects, innermost, fontMetrics);
      },
      onselect,
    },
  });
  flushSync();
}

/** Unmount the panel shown. */
function hide(): void {
  if (app !== undefined) unmount(app);
  app = undefined;
}

/** The panel's elements, each as its test ID or its tag. */
function contents(): string[] {
  return [...document.body.children]
    .filter((child) => child.tagName !== "STYLE")
    .map((child) => child.getAttribute("data-testid") ?? child.tagName.toLowerCase());
}

/** The arrangement toolbar's buttons as [label, pressed, disabled]. */
function choices(): unknown[] {
  return [...document.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')].map(
    (button) => [button.textContent, button.getAttribute("aria-pressed"), button.disabled],
  );
}

function press(testid: string): void {
  const button = document.querySelector<HTMLButtonElement>(`[data-testid="${testid}"]`);
  if (button === null) throw new Error(`no ${testid}`);
  button.click();
  flushSync();
}

function text(testid: string): string | null | undefined {
  return document.querySelector(`[data-testid="${testid}"]`)?.textContent;
}

function checkbox(testid: string): HTMLInputElement {
  const box = document.querySelector<HTMLInputElement>(`[data-testid="${testid}"]`);
  if (box === null) throw new Error(`no ${testid}`);
  return box;
}

/** The title line's text, read as one line. */
function titleText(): string | undefined {
  return text("selection-title")?.replace(/\s+/g, " ").trim();
}

/** The toolbar's accessible name: which arrangement the Arrangement area holds. */
function toolbar(): string | null | undefined {
  return document.querySelector('[role="toolbar"]')?.getAttribute("aria-label");
}

describe("what the tab shows", () => {
  const { A: MA, B: MB } = MIXED;
  const SCORE_CARD: Address = { block: MA, id: "score", part: ["card"] };
  const TITLE = "selection-title";
  const ARRANGEMENT = "selection-arrangement";
  const FILE = "selection-manifest-file";
  const EXPORT = "export";

  /** [title line, areas, toolbar] of the panel over `store`, `opened` editors open and `selected` selected. */
  function seen(store: Store, selected: readonly Address[]): unknown[] {
    hide();
    document.body.innerHTML = "";
    show(store, undefined, undefined, false, selectionOf(selected));
    return [titleText(), contents(), toolbar() ?? null];
  }

  it.each([
    [
      "nothing selected",
      [],
      ["Arranger untitled", [TITLE, ARRANGEMENT, EXPORT, "selection-blocks"], "Arrange the blocks"],
    ],
    [
      "block A",
      [{ block: MA }],
      ["Bundle Mixed", [TITLE, ARRANGEMENT, EXPORT, FILE], "Arrange the items"],
    ],
    [
      "blocks A and B",
      [{ block: MA }, { block: MB }],
      ["Selection 2 selected", [TITLE, ARRANGEMENT, EXPORT], "Arrange the blocks"],
    ],
    ["frame group_1", [{ block: MA, id: "group_1" }], ["Group Performance", [TITLE, EXPORT], null]],
    ["the card of score", [SCORE_CARD], ["Timeline Score", [TITLE, EXPORT], null]],
    ["the timeline score", [{ block: MA, id: "score" }], ["Timeline Score", [TITLE, EXPORT], null]],
    [
      "the markers band of score",
      [{ block: MA, id: "score", facet: "markers" }],
      ["Band Score", [TITLE, EXPORT], null],
    ],
    ["timestamp_9", [{ block: MA, id: "timestamp_9" }], ["Element origin", [TITLE, EXPORT], null]],
    [
      "block A and the card of score",
      [{ block: MA }, SCORE_CARD],
      ["Selection 2 selected", [TITLE, EXPORT], null],
    ],
  ] as const)("with no editor open and %s", (_case, selected, expected) => {
    expect(seen(mixedStore(), selected)).toEqual(expected);
  });

  it("in a bundle or group editor", () => {
    const store = mixedStore();
    expect(store.open({ block: MA })).toBeNull();
    expect([
      seen(store, []),
      seen(store, [{ block: MA }]),
      seen(store, [{ block: MA, id: "group_1" }]),
    ]).toEqual([
      ["Bundle Mixed", [TITLE, ARRANGEMENT, EXPORT, FILE], "Arrange the items"],
      ["Bundle Mixed", [TITLE, ARRANGEMENT, EXPORT, FILE], "Arrange the items"],
      ["Group Performance", [TITLE, EXPORT], null],
    ]);
    expect(store.open({ block: MA, id: "group_1" })).toBeNull();
    expect(seen(store, [])).toEqual(["Group Performance", [TITLE, EXPORT], null]);
  });

  it("in a children or flow-control editor, whose list stays whatever is selected", () => {
    const nested = storeOf("nested");
    expect(nested.open({ block: A, id: "clt_1" }, "children")).toBeNull();
    const children = [TITLE, EXPORT, "selection-children"];
    expect([
      seen(nested, []),
      seen(nested, [{ block: A, id: "clt_1", part: ["card"] }]),
      seen(nested, [{ block: A, id: "clt_3" }]),
    ]).toEqual([
      ["Children clt_1", children, null],
      ["Children clt_1", children, null],
      ["Timeline clt_3", children, null],
    ]);
    const flow = storeOf("flow/virtual_cards");
    expect(flow.open({ block: A, id: "allegro" }, "flow")).toBeNull();
    expect(seen(flow, [])).toEqual([
      "Flow control Allegro",
      [TITLE, EXPORT, "flow-control-add", "flow-control-elements"],
      null,
    ]);
  });

  it("keeps the Children list when one of its rows selects its child", () => {
    const store = storeOf("nested");
    expect(store.open({ block: A, id: "clt_1" }, "children")).toBeNull();
    const selected = holder<Selection>(NOTHING_SELECTED);
    show(store, undefined, undefined, false, selected, (next) => {
      selected.value = selectionOf(next);
    });
    document.querySelector<HTMLButtonElement>('[data-testid="child-row"] button')?.click();
    flushSync();
    expect([
      [...selected.value.values()],
      titleText(),
      contents(),
      document.querySelector('[data-testid="child-row"] button')?.getAttribute("aria-pressed"),
    ]).toEqual([
      [{ block: A, id: "clt_3" }],
      "Timeline clt_3",
      [TITLE, EXPORT, "selection-children"],
      "true",
    ]);
  });
});

describe("the Arranger tab", () => {
  it("holds the canvas's arrangement and stores each choice", () => {
    const store = storeOf("bare", "bundles/bundle_arranged_roots");
    show(store);
    expect(contents()).toEqual([
      "selection-title",
      "selection-arrangement",
      "export",
      "selection-blocks",
    ]);
    expect(document.querySelector('[role="toolbar"]')?.getAttribute("aria-label")).toBe(
      "Arrange the blocks",
    );
    expect(choices()).toEqual([
      ["Free", "true", false],
      ["Vertical", "false", false],
      ["Horizontal", "false", false],
      ["Matrix", "false", false],
    ]);
    expect([text("arrange-columns"), text("arrange-refused")]).toEqual([undefined, undefined]);

    const journal = store.journal.length;
    press("arrange-vertical");
    expect([store.view.arrangement, store.journal.length]).toEqual([
      { direction: "vertical" },
      journal + 1,
    ]);
    expect(choices()[1]).toEqual(["Vertical", "true", false]);

    press("arrange-matrix");
    expect([store.view.arrangement, text("arrange-columns")]).toEqual([
      { direction: "matrix", columns: 2 },
      "Columns 2",
    ]);
    press("arrange-columns-more");
    expect([store.view.arrangement, text("arrange-columns")]).toEqual([
      { direction: "matrix", columns: 3 },
      "Columns 3",
    ]);
    store.undo();
    flushSync();
    expect([text("arrange-columns"), choices()[3]]).toEqual([
      "Columns 2",
      ["Matrix", "true", false],
    ]);
    const before = store.journal.length;
    press("arrange-matrix");
    expect(store.journal.length).toBe(before);
    press("arrange-free");
    expect(store.view.arrangement).toBeUndefined();
  });
});

/** The Blocks area's rows as [name, shown, the checkbox's accessible name]. */
function blockRows(): [string | null | undefined, boolean, string | null][] {
  return [...document.querySelectorAll('[data-testid="block-row"]')].map((row) => {
    const box = row.querySelector<HTMLInputElement>("input[type=checkbox]");
    return [
      row.querySelector(".name")?.textContent,
      box?.checked ?? false,
      box?.getAttribute("aria-label") ?? null,
    ];
  });
}

describe("the Arranger tab's blocks", () => {
  it("lists every block with its Shown checkbox, which hides and shows it", () => {
    const store = storeOf("bare", "bundles/bundle_arranged_roots");
    const B = blockId(1);
    show(store);
    expect(blockRows()).toEqual([
      [A, true, `${A} shown`],
      ["Arranged", true, "Arranged shown"],
    ]);
    const journal = store.journal.length;
    const first = document.querySelector<HTMLInputElement>('[data-testid="block-row"] input');
    if (first === null) throw new Error("no checkbox");
    first.click();
    flushSync();
    expect([
      store.view.blocks[A]?.hidden,
      store.view.blocks[B]?.hidden,
      store.journal.length,
    ]).toEqual([true, undefined, journal + 1]);
    expect(blockRows()[0]?.[1]).toBe(false);
    store.undo();
    flushSync();
    expect([store.view.blocks[A]?.hidden, blockRows()[0]?.[1]]).toEqual([undefined, true]);
    store.redo();
    flushSync();
    expect(blockRows()[0]?.[1]).toBe(false);
    first.click();
    flushSync();
    expect([store.view.blocks[A]?.hidden, blockRows()[0]?.[1], store.journal.length]).toEqual([
      undefined,
      true,
      journal + 2,
    ]);
  });
});

describe("the Bundle tab", () => {
  it("holds the items' arrangement and the manifest file's switches", () => {
    const store = storeOf("bundles/bundle_arranged_conflict");
    expect(store.open({ block: A })).toBeNull();
    const manifest = new ManifestText();
    show(store, manifest);
    expect(contents()).toEqual([
      "selection-title",
      "selection-arrangement",
      "export",
      "selection-manifest-file",
    ]);
    expect(document.querySelector('[role="toolbar"]')?.getAttribute("aria-label")).toBe(
      "Arrange the items",
    );
    // Two groups hang on `score`, so the block, stating no arrangement, is arranged side by side,
    // the overlapping groups in one column: no Free, nothing refused.
    expect(choices()).toEqual([
      ["Vertical", "false", false],
      ["Horizontal", "true", false],
    ]);
    expect(text("arrange-refused")).toBe(undefined);
    expect([
      checkbox("manifest-file-styling").checked,
      checkbox("manifest-file-minimal").checked,
    ]).toEqual([true, true]);

    const entries = store.entries.length;
    const journal = store.journal.length;
    press("arrange-vertical");
    expect([store.view.blocks[A]?.arrangement, store.entries.length]).toEqual([
      { direction: "vertical", order: ["group_1", "group_2"] },
      entries + 1,
    ]);
    expect(choices()).toEqual([
      ["Vertical", "true", false],
      ["Horizontal", "false", false],
    ]);

    checkbox("manifest-file-minimal").click();
    flushSync();
    expect([
      manifestFileOf(store.view.settings, A),
      store.entries.length,
      store.journal.length,
    ]).toEqual([{ minimal: false, styling: true, serialization: "yaml" }, entries + 1, journal]);
    expect(checkbox("manifest-file-minimal").checked).toBe(false);

    expect(
      store.configure({
        manifests: { [A]: { minimal: true, styling: true, serialization: "yaml" } },
      }),
    ).toBeNull();
    flushSync();
    expect(checkbox("manifest-file-minimal").checked).toBe(true);

    manifest.text = "typed";
    flushSync();
    const boxes = [checkbox("manifest-file-styling"), checkbox("manifest-file-minimal")];
    expect(boxes.map((box) => box.disabled)).toEqual([true, true]);
    const hints = boxes.map(
      (box) => document.getElementById(box.getAttribute("aria-describedby") ?? "")?.textContent,
    );
    expect(hints).toEqual([
      "Apply or Revert the Manifest tab's text to switch",
      "Apply or Revert the Manifest tab's text to switch",
    ]);
  });
});

describe("a selected block", () => {
  it("holds its items' arrangement and its manifest file's switches, no editor open", () => {
    const store = storeOf("bundles/bundle_arranged_conflict");
    show(store, new ManifestText(), posting(), false, selectionOf([{ block: A }]));
    expect([contents(), toolbar(), choices(), text("arrange-refused")]).toEqual([
      ["selection-title", "selection-arrangement", "export", "selection-manifest-file"],
      "Arrange the items",
      [
        ["Vertical", "false", false],
        ["Horizontal", "true", false],
      ],
      undefined,
    ]);
  });
});

describe("the Group and Timeline tabs", () => {
  it("hold the title line and the export alone", () => {
    const store = mixedStore();
    expect(store.open({ block: MIXED.A, id: "group_1" })).toBeNull();
    show(store);
    expect(contents()).toEqual(["selection-title", "export"]);
    expect(store.open({ block: MIXED.A, id: "score" })).toBeNull();
    flushSync();
    expect(contents()).toEqual(["selection-title", "export"]);
  });
});

describe("the canvas lock", () => {
  /** The column buttons as [test ID, disabled]. */
  const columnButtons = () =>
    ["arrange-columns-fewer", "arrange-columns-more"].map((testid) => [
      testid,
      document.querySelector<HTMLButtonElement>(`[data-testid="${testid}"]`)?.disabled,
    ]);

  it("disables the arrangement while the canvas is locked, as on the canvas", () => {
    const store = storeOf("bare", "bundles/bundle_arranged_roots");
    expect(
      store.dispatch({
        type: "set",
        changes: [{ target: {}, values: { arrangement: { direction: "matrix" } } }],
      }),
    ).toBeNull();
    const journal = store.journal.length;
    show(store, new ManifestText(), posting(), true);
    expect(choices()).toEqual([
      ["Free", "false", true],
      ["Vertical", "false", true],
      ["Horizontal", "false", true],
      ["Matrix", "true", true],
    ]);
    expect(columnButtons()).toEqual([
      ["arrange-columns-fewer", true],
      ["arrange-columns-more", true],
    ]);
    press("arrange-vertical");
    expect([store.journal.length, store.view.arrangement]).toEqual([
      journal,
      { direction: "matrix" },
    ]);
    if (app !== undefined) unmount(app);
    document.body.innerHTML = "";
    show(store, new ManifestText(), posting(), false);
    expect(choices().map((choice) => (choice as unknown[])[2])).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(columnButtons()).toEqual([
      ["arrange-columns-fewer", false],
      ["arrange-columns-more", false],
    ]);
  });
});

describe("a refused choice", () => {
  it("is posted as information, and the panel shows none of its own", () => {
    const store = storeOf("bare", "bundles/bundle_arranged_roots");
    vi.spyOn(store, "dispatch").mockReturnValue({
      code: "invalid_value",
      message: "Refused here.",
      path: [],
    });
    const [info, warning, error]: string[][] = [[], [], []];
    show(store, new ManifestText(), posting(info, warning, error));
    press("arrange-vertical");
    expect([info, warning, error]).toEqual([["Refused here."], [], []]);
    // The export section's two status lines are always there, empty.
    const statuses = [...document.querySelectorAll("[role=status]")];
    expect(
      statuses.map((found) => [found.closest("[data-testid=export]") !== null, found.textContent]),
    ).toEqual([
      [true, ""],
      [true, ""],
    ]);
    expect(document.body.textContent).not.toContain("Refused here.");
    press("arrange-matrix");
    expect(info).toEqual(["Refused here.", "Refused here."]);
  });

  it("needs the message context", () => {
    expect(() =>
      mount(SelectionPanel, {
        target: document.body,
        props: {
          store: storeOf("bare"),
          manifest: new ManifestText(),
          locked: false,
          exportSettings: new ExportSettings(),
          selection: NOTHING_SELECTED,
          effective: { subjects: [], editor: null },
        },
      }),
    ).toThrow("no component above this one provides post");
  });
});

describe("the Children tab", () => {
  it("lists the edited timeline's children, each row selecting its child", () => {
    const store = storeOf("nested");
    expect(store.open({ block: A, id: "clt_1" }, "children")).toBeNull();
    const pressed: (readonly Address[])[] = [];
    show(store, undefined, undefined, false, NOTHING_SELECTED, (next) => pressed.push(next));
    expect(contents()).toEqual(["selection-title", "export", "selection-children"]);
    expect(text("selection-title")).toBe("Children clt_1");
    const rows = [...document.querySelectorAll('[data-testid="child-row"]')];
    expect(rows.map((row) => row.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "clt_3 at 4 ♩, 8 ♩ long",
    ]);
    rows[0]?.querySelector("button")?.click();
    expect(pressed).toEqual([[{ block: A, id: "clt_3" }]]);
  });

  it("marks a selected child, and says when there is none", () => {
    const store = storeOf("nested");
    expect(store.open({ block: A, id: "clt_1" }, "children")).toBeNull();
    show(store, undefined, undefined, false, selectionOf([{ block: A, id: "clt_3" }]));
    expect(
      document.querySelector('[data-testid="child-row"] button')?.getAttribute("aria-pressed"),
    ).toBe("true");
    hide();
    store.done();
    expect(store.open({ block: A, id: "clt_2" }, "children")).toBeNull();
    show(store);
    expect(text("selection-children")).toContain("No children.");
  });
});

describe("the Flow control tab", () => {
  /** The flow-control editor of `allegro`, `flow/virtual_cards` in block `A`. */
  function flowStore(): Store {
    const store = storeOf("flow/virtual_cards");
    expect(store.open({ block: A, id: "allegro" }, "flow")).toBeNull();
    return store;
  }

  function rows(): (string | undefined)[] {
    return [...document.querySelectorAll('[data-testid="flow-control-row"]')].map((row) =>
      row.textContent?.replace(/\s+/g, " ").trim(),
    );
  }

  function position(): HTMLInputElement {
    const input = document.querySelector<HTMLInputElement>(
      '[data-testid="flow-control-add"] input',
    );
    if (input === null) throw new Error("no position");
    return input;
  }

  function addAs(kind: string, at: string): void {
    const select = document.querySelector<HTMLSelectElement>(
      '[data-testid="flow-control-add"] select',
    );
    if (select === null) throw new Error("no element select");
    select.value = kind;
    select.dispatchEvent(new Event("change"));
    const input = position();
    input.value = at;
    input.dispatchEvent(new Event("input"));
    flushSync();
    document
      .querySelector<HTMLButtonElement>('[data-testid="flow-control-add"] button[type="submit"]')
      ?.click();
    flushSync();
  }

  function status(): string | null | undefined {
    return document.querySelector('[data-testid="flow-control-add"] [role="status"]')?.textContent;
  }

  function allegroFlow(store: Store) {
    const manifest = store.view.blocks[A]?.manifest;
    if (manifest === undefined) throw new Error("no block");
    return findTimeline(manifest, "allegro")?.flow_control ?? [];
  }

  it("offers the kinds and lists the tree's flow control", () => {
    show(flowStore());
    expect(contents()).toEqual([
      "selection-title",
      "export",
      "flow-control-add",
      "flow-control-elements",
    ]);
    const options = [...document.querySelectorAll('[data-testid="flow-control-add"] option')];
    expect(options.map((option) => option.textContent)).toEqual([
      "Repeat start",
      "Repeat end",
      "First and second ending",
      "Volta bracket start",
      "Break between volta brackets",
      "Da capo",
      "Da capo al fine",
      "Da capo al coda",
      "Dal segno",
      "Dal segno al fine",
      "Dal segno al coda",
      "To coda",
      "Ossia fork",
      "Segno",
      "Coda",
      "Fine",
      "Ossia sign",
      "Section break",
      "Double barline",
      "Final barline",
      "Jump",
      "Jump target",
      "Break",
      "Barline",
    ]);
    expect(
      [...document.querySelectorAll('[data-testid="flow-control-add"] optgroup')].map((group) =>
        group.getAttribute("label"),
      ),
    ).toEqual([
      "Repeats and endings",
      "Jumps",
      "Signs",
      "Sections and barlines",
      "Elements without a word",
    ]);
    expect(document.querySelectorAll('[data-testid="flow-control-add"] select').length).toBe(1);
    expect(position().value).toBe("");
    expect(rows()).toEqual([
      "Jump (volta, volta) volta_jump 953/2 ♩",
      "Jump (repeat end) repeat_end 500 ♩",
      "Jump target (volta) second_ending 500 ♩",
      "Break (volta) volta_break 500 ♩",
    ]);
  });

  it("proposes the selected element's position", () => {
    const store = flowStore();
    show(store, undefined, undefined, false, selectionOf([{ block: A, id: "repeat_end" }]));
    expect(position().value).toBe("500");
    hide();
    show(store, undefined, undefined, false, selectionOf([{ block: A, id: "section_a" }]));
    expect(position().value).toBe("0");
  });

  it("adds an element of the chosen kind and selects it", () => {
    const store = flowStore();
    const pressed: (readonly Address[])[] = [];
    show(store, undefined, undefined, false, NOTHING_SELECTED, (next) => pressed.push(next));
    const before = allegroFlow(store).map(({ id }) => id);
    addAs("repeat_start", "100");
    const added = allegroFlow(store).filter(({ id }) => !before.includes(id));
    expect(
      added.map(({ role, coordinate, manifestation }) => ({ role, coordinate, manifestation })),
    ).toEqual([{ role: "jump_target", coordinate: [100, 1], manifestation: "repeat_start" }]);
    expect(pressed).toEqual([[{ block: A, id: added[0]?.id }]]);
    expect(status()).toBe("");
    const known = allegroFlow(store).map(({ id }) => id);
    addAs("da_capo", "1000");
    const capo = allegroFlow(store).filter(({ id }) => !known.includes(id));
    expect(capo.map(({ role, coordinate, targets }) => ({ role, coordinate, targets }))).toEqual([
      {
        role: "jump",
        coordinate: [1000, 1],
        targets: [
          {
            to: "allegro",
            manifestation: "da_capo",
            repeat_count: 1,
            determined: true,
            reset: false,
            label: null,
          },
        ],
      },
    ]);
    expect(rows()).toHaveLength(6);
  });

  it("asks for a dal segno's segno and Fine, adds all three and selects them", () => {
    const store = flowStore();
    const pressed: (readonly Address[])[] = [];
    show(store, undefined, undefined, false, NOTHING_SELECTED, (next) => pressed.push(next));
    const kind = document.querySelector<HTMLSelectElement>(
      '[data-testid="flow-control-add"] select',
    );
    if (kind === null) throw new Error("no element select");
    kind.value = "dal_segno_al_fine";
    kind.dispatchEvent(new Event("change"));
    flushSync();
    const field = (label: string): HTMLInputElement | HTMLSelectElement => {
      const found = [...document.querySelectorAll('[data-testid="flow-control-add"] label')].find(
        (item) => item.querySelector("span")?.textContent === label,
      );
      const control = found?.querySelector<HTMLInputElement | HTMLSelectElement>("input, select");
      if (control === null || control === undefined) throw new Error(`no field ${label}`);
      return control;
    };
    const optionsOf = (label: string) =>
      [...(field(label) as HTMLSelectElement).options].map((option) => option.textContent);
    expect(optionsOf("Segno")).toEqual(["New segno"]);
    expect(optionsOf("Fine")).toEqual(["New Fine"]);
    for (const [label, value] of [
      ["Position", "1100"],
      ["New segno at", "600"],
      ["New Fine at", "1000"],
    ] as const) {
      const input = field(label);
      input.value = value;
      input.dispatchEvent(new Event("input"));
    }
    flushSync();
    document
      .querySelector<HTMLButtonElement>('[data-testid="flow-control-add"] button[type="submit"]')
      ?.click();
    flushSync();
    expect(status()).toBe("");
    const [segno, jump, fine] = storeMints("jump_target", "jump", "break");
    expect(pressed).toEqual([
      [
        { block: A, id: segno },
        { block: A, id: fine },
        { block: A, id: jump },
      ],
    ]);
    expect(rows()).toHaveLength(7);
  });

  it("refuses a position that is no value, and what the store refuses, storing nothing", () => {
    const store = flowStore();
    show(store);
    const entries = store.editing.length;
    const journal = JSON.stringify(store.snapshot());
    addAs("repeat_start", "");
    expect(status()).toBe("type the position of the new element");
    addAs("repeat_start", "x");
    expect(status()).toBe('"x" is no fraction value; write an integer, n/d, a b/c or a decimal');
    addAs("repeat_end", "500");
    const [refused] = storeMints("jump");
    expect(status()).toBe(
      `'repeat_end' is a second jump at coordinate [500, 1] of 'allegro', after '${refused}': several signs at one place are destinations of one jump`,
    );
    expect(JSON.stringify(store.snapshot())).toBe(journal);
    expect(store.editing.length).toBe(entries);
  });
});

describe("shownSelection", () => {
  const { A: MA, B: MB } = MIXED;

  /** The title `shownSelection` gives over `store` with `selected`, word and name joined. */
  function titled(store: Store, selected: readonly Address[]): string {
    const { title } = shownSelection(
      store.view,
      selectionOf(selected),
      store.editing.at(-1),
      fontMetrics,
    );
    return `${title.word} ${title.name}`;
  }

  it("titles the selection as the tab's title line does", () => {
    const mixed = mixedStore();
    expect([
      titled(mixed, []),
      titled(mixed, [{ block: MA }]),
      titled(mixed, [{ block: MA }, { block: MB }]),
      titled(mixed, [{ block: MA, id: "group_1" }]),
      titled(mixed, [{ block: MA, id: "score", part: ["card"] }]),
    ]).toEqual([
      "Arranger untitled",
      "Bundle Mixed",
      "Selection 2 selected",
      "Group Performance",
      "Timeline Score",
    ]);
    expect(mixed.open({ block: MA })).toBeNull();
    expect(titled(mixed, [])).toBe("Bundle Mixed");
    const nested = storeOf("nested");
    expect(nested.open({ block: A, id: "clt_1" }, "children")).toBeNull();
    expect(titled(nested, [])).toBe("Children clt_1");
  });

  it("answers the subjects and what the tab shows as the inspector reads them", () => {
    const store = mixedStore();
    expect(store.open({ block: MA })).toBeNull();
    const selection = selectionOf([{ block: MA, id: "score", part: ["card"] }]);
    const innermost = store.editing.at(-1);
    const shown = shownSelection(store.view, selection, innermost, fontMetrics);
    const subjects = resolveSelection(store.view, selection, innermost ?? null, fontMetrics);
    expect(shown.subjects.map(({ address }) => address)).toEqual(
      subjects.map(({ address }) => address),
    );
    expect(shown.effective).toEqual(
      effectiveSelection(store.view, selection, subjects, innermost, fontMetrics),
    );
  });
});
