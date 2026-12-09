/**
 * The long checkbox lists of the inspector: the search field, Select all
 * and Select none, and the label order of the MatchClaim filter's
 * Timelines; the expected values are derived in `README.md` ("Long
 * checkbox lists").
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { liveStore } from "@timetoalign/tilie-arranger";
import type { CommandEntry, ElementAddress, SetCommand, Store } from "@timetoalign/tilie-core";
import { createStore, isLoadError, readWorkspace, selectionOf } from "@timetoalign/tilie-core";
import { resolveSelection } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import type { CheckboxEntry } from "../src/inspector/checkboxList.ts";
import {
  isLong,
  searchSubject,
  selectedIds,
  shownEntries,
  unchangedReason,
} from "../src/inspector/checkboxList.ts";
import { groupsOf, membershipsCommand, membersOf } from "../src/inspector/groups.ts";
import PropertiesPanel from "../src/inspector/PropertiesPanel.svelte";
import { PropertyDrafts } from "../src/inspector/propertyDrafts.svelte.ts";
import { selectedBlock } from "../src/inspector/selection.ts";
import { filterTimelines, timelinesAfter } from "../src/inspector/stamps/claimFilter.ts";
import MatchClaimFilter from "../src/inspector/stamps/MatchClaimFilter.svelte";
import { MatchClaimTables } from "../src/matchClaims.svelte.ts";
import { posting } from "./support.ts";

const SONATA = "bshared000";
const MIXED = "bmixed0000";
const MANY = "manygroups";

/** Why `recording` and `excerpt` cannot both join `group_1`: one holds the other. */
const RECORDING_JOINS =
  "'recording' and 'excerpt', a member of group 'group_1', would hold one another";

/** The six "First theme" and "Second theme" timelines of Sonata. */
const THEMES = [
  "exposition_first",
  "exposition_second",
  "recapitulation_first",
  "recapitulation_second",
  "take_1_first",
  "take_1_second",
];

/** The other ten timelines of Sonata, in code-point order. */
const OTHERS = [
  "exposition",
  "page",
  "recapitulation",
  "recapitulation_first_1",
  "recapitulation_first_2",
  "recapitulation_second_1",
  "recapitulation_second_2",
  "score",
  "take_1",
  "take_2",
];

/** A store reading the end-to-end workspace `name`, the generator's output. */
function storeOf(name: "bundles" | "many-groups"): Store {
  const file = path.join(import.meta.dirname, "..", "..", "..", "e2e", "fixtures");
  const read = readWorkspace(readFileSync(path.join(file, `${name}.tle.json`), "utf8"));
  if (isLoadError(read)) throw new Error(`${name}.tle.json is refused`);
  return createStore(read);
}

/** The subjects `elements` of `block` name at the arranger. */
function subjectsOf(store: Store, block: string, elements: ElementAddress[]) {
  const selection = selectionOf(elements.map((element) => ({ block, ...element })));
  return resolveSelection(store.view, selection, null, fontMetrics);
}

/** A checkbox entry `id`, labelled by its ID. */
function entry(id: string, checked: boolean, mixed = false, enabled = true): CheckboxEntry {
  return { id, label: id, checked, mixed, enabled };
}

/** The `set` of each timeline's groups in `block`, in order. */
function groups(block: string, ...changes: [string, string[]][]): SetCommand {
  return {
    type: "set",
    changes: changes.map(([id, list]) => ({ target: { block, id }, values: { groups: list } })),
  };
}

const CARD = (id: string): ElementAddress => ({ id, part: ["card"] });

describe("long and short lists", () => {
  it("is long above ten entries", () => {
    expect([isLong(0), isLong(10), isLong(11)]).toEqual([false, false, true]);
  });

  it("shows the entries whose label holds the text, ignoring case, in a long list only", () => {
    const labels = ["Take 1", "Score", "take 2", "Retake", "A", "B", "C", "D", "E", "F", "G"];
    const eleven = labels.map((label) => ({ label }));
    expect(shownEntries(eleven, "TAKE").map((item) => item.label)).toEqual([
      "Take 1",
      "take 2",
      "Retake",
    ]);
    expect(shownEntries(eleven, "")).toHaveLength(11);
    expect(shownEntries(eleven.slice(0, 10), "take")).toHaveLength(10);
  });
});

describe("what Select all and Select none change", () => {
  const shown = [
    entry("a", true),
    entry("b", false),
    entry("c", false, true),
    entry("d", false, false, false),
    entry("e", true, false, false),
  ];

  it("changes every enabled entry not already so", () => {
    expect(selectedIds(shown, true)).toEqual(["b", "c"]);
    expect(selectedIds(shown, false)).toEqual(["a", "c"]);
    expect([unchangedReason(shown, true), unchangedReason(shown, false)]).toEqual([null, null]);
  });

  it("says why a button changes nothing", () => {
    expect(unchangedReason([], true)).toBe("No entry is shown.");
    expect(unchangedReason(shown.slice(3), false)).toBe("No entry shown can be changed.");
    expect([
      unchangedReason([entry("a", true)], true),
      unchangedReason([entry("a", true)], false),
    ]).toEqual(["Every entry shown is checked.", null]);
    expect([
      unchangedReason([entry("b", false)], false),
      unchangedReason([entry("b", false)], true),
    ]).toEqual(["No entry shown is checked.", null]);
  });
});

describe("the subject of a search", () => {
  it("is the same for the same selection and differs for another", () => {
    expect(searchSubject([{ block: "a", id: "x" }])).toBe(searchSubject([{ block: "a", id: "x" }]));
    expect(searchSubject([{ block: "a", id: "x" }])).not.toBe(
      searchSubject([{ block: "a", id: "y" }]),
    );
    expect(searchSubject([{ block: "a" }])).not.toBe(searchSubject([{ block: "b" }]));
    expect(searchSubject([{ block: "a", id: "x" }])).not.toBe(
      searchSubject([
        { block: "a", id: "x" },
        { block: "a", id: "y" },
      ]),
    );
  });
});

describe("the Timelines of the MatchClaim filter", () => {
  const manifest = storeOf("bundles").view.blocks[SONATA]?.manifest;
  if (manifest === undefined) throw new Error("no Sonata");

  it("lists every timeline in label order, then by ID", () => {
    const entries = filterTimelines(manifest, null);
    expect(entries.map((item) => item.label)).toEqual([
      "Exposition",
      "First theme",
      "First theme",
      "First theme",
      "Page",
      "Phrase 1",
      "Phrase 1",
      "Phrase 2",
      "Phrase 2",
      "Recapitulation",
      "Score",
      "Second theme",
      "Second theme",
      "Second theme",
      "Take 1",
      "Take 2",
    ]);
    expect(entries.filter((item) => item.label === "First theme").map((item) => item.id)).toEqual([
      "exposition_first",
      "recapitulation_first",
      "take_1_first",
    ]);
    expect(entries.every((item) => item.checked && item.enabled && !item.mixed)).toBe(true);
    expect(
      filterTimelines(manifest, ["score", "page"])
        .filter((item) => item.checked)
        .map((item) => item.id),
    ).toEqual(["page", "score"]);
  });

  it("stores the IDs listed in code-point order, none while every one is", () => {
    const entries = filterTimelines(manifest, null);
    expect(timelinesAfter(entries, THEMES, false)).toEqual(OTHERS);
    const cleared = filterTimelines(manifest, OTHERS);
    expect(timelinesAfter(cleared, THEMES, true)).toBe(null);
  });
});

describe("one command for memberships", () => {
  it("joins every group found by one command", () => {
    const store = storeOf("many-groups");
    const subjects = subjectsOf(store, MANY, [CARD("score")]);
    const shown = groupsOf(store.view, subjects, null);
    if (shown === null) throw new Error("no Groups");
    expect(shown.rows.map((row) => row.label)).toEqual([
      "Allegro",
      "Andante",
      "Cadenza",
      "Coda",
      "Development",
      "Exposition",
      "Introduction",
      "Recapitulation",
      "Take 1",
      "Take 2",
      "Take 3",
      "Trio",
    ]);
    expect(shown.rows.some((row) => row.checked || row.mixed)).toBe(false);
    const takes = shownEntries(
      shown.rows.map((row) => ({ ...row, enabled: row.refusal === null })),
      "take",
    ).map((row) => row.id);
    expect(takes).toEqual(["group_04", "group_02", "group_07"]);
    expect(membershipsCommand(store.view, subjects, shown, takes, true)).toEqual({
      command: groups(MANY, ["score", ["group_04", "group_02", "group_07"]]),
      refusal: null,
    });
    expect(membershipsCommand(store.view, subjects, shown, ["group_04"], false)).toBe(null);
  });

  it("leaves every group found by one command, keeping the others", () => {
    const store = storeOf("many-groups");
    expect(store.dispatch(groups(MANY, ["score", ["group_04", "group_09"]]))).toBe(null);
    const subjects = subjectsOf(store, MANY, [CARD("score")]);
    const shown = groupsOf(store.view, subjects, null);
    if (shown === null) throw new Error("no Groups");
    const takes = ["group_04", "group_02", "group_07"];
    expect(membershipsCommand(store.view, subjects, shown, takes, false)?.command).toEqual(
      groups(MANY, ["score", ["group_09"]]),
    );
  });

  it("puts every member in by one command, refused where one would hold another", () => {
    const store = storeOf("bundles");
    const subjects = subjectsOf(store, MIXED, [{ id: "group_1" }]);
    const shown = membersOf(store.view, subjects, null);
    if (shown === null) throw new Error("no Members");
    const ids = shown.rows.map((row) => row.id);
    expect(membershipsCommand(store.view, subjects, shown, ids, true)).toEqual({
      command: groups(
        MIXED,
        ["annotations", ["group_1"]],
        ["excerpt", ["group_2", "group_1"]],
        ["page", ["group_2", "group_1"]],
        ["recording", ["group_1"]],
      ),
      refusal: RECORDING_JOINS,
    });
  });
});

describe("the mounted lists", () => {
  let app: ReturnType<typeof mount> | undefined;

  afterEach(() => {
    if (app !== undefined) unmount(app);
    app = undefined;
    document.body.innerHTML = "";
  });

  /** The fieldset whose legend reads `legend`. */
  function fieldset(legend: string): HTMLFieldSetElement {
    const found = [...document.querySelectorAll("fieldset")].find(
      (item) => item.querySelector("legend")?.textContent === legend,
    );
    if (found === undefined) throw new Error(`no fieldset ${legend}`);
    return found;
  }

  /** The labels of the boxes `legend` shows, and whether each is checked. */
  function boxes(legend: string): [string, boolean][] {
    return [...fieldset(legend).querySelectorAll("label")].map((label) => [
      label.textContent?.trim() ?? "",
      label.querySelector("input")?.checked ?? false,
    ]);
  }

  /** The button `text` of `legend`, if it offers one. */
  function button(legend: string, text: string): HTMLButtonElement | undefined {
    return [...fieldset(legend).querySelectorAll("button")].find(
      (item) => item.textContent === text,
    );
  }

  /** Type `text` into the search field of `legend`. */
  function search(legend: string, text: string): void {
    const field = fieldset(legend).querySelector<HTMLInputElement>(
      `input[type=search][aria-label="Search ${legend}"]`,
    );
    if (field === null) throw new Error(`no search field in ${legend}`);
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
  }

  function press(legend: string, text: string): void {
    button(legend, text)?.click();
    flushSync();
  }

  function filterOf(store: Store, block: string): void {
    const live = liveStore(store);
    app = mount(MatchClaimFilter, {
      target: document.body,
      context: posting(),
      props: {
        live,
        blockId: block,
        manifest: store.view.blocks[block]?.manifest,
        tables: new MatchClaimTables(null),
      },
    });
    flushSync();
  }

  function propertiesOf(store: Store, block: string, elements: ElementAddress[]): void {
    const live = liveStore(store);
    const subjects = () =>
      resolveSelection(
        live.view,
        selectionOf(elements.map((element) => ({ block, ...element }))),
        null,
        fontMetrics,
      );
    app = mount(PropertiesPanel, {
      target: document.body,
      context: posting(),
      props: {
        get view() {
          return live.view;
        },
        store,
        get block() {
          return selectedBlock(live.view, subjects());
        },
        get subjects() {
          return subjects();
        },
        editing: null,
        placement: null,
        drafts: new PropertyDrafts(),
      },
    });
    flushSync();
  }

  it("clears the themes from the MatchClaim filter in one change of the settings", () => {
    const store = storeOf("bundles");
    filterOf(store, SONATA);
    expect(boxes("Timelines")).toHaveLength(16);
    const all = button("Timelines", "Select all");
    expect([all?.disabled, all?.title]).toEqual([true, "Every entry shown is checked."]);
    expect(button("Timelines", "Select none")?.disabled).toBe(false);
    const journal = store.journal.length;
    search("Timelines", "theme");
    expect(boxes("Timelines").map(([label]) => label)).toEqual([
      "First theme",
      "First theme",
      "First theme",
      "Second theme",
      "Second theme",
      "Second theme",
    ]);
    press("Timelines", "Select none");
    expect(boxes("Timelines").every(([, checked]) => !checked)).toBe(true);
    expect(store.view.settings.matchClaimFilters[SONATA]?.timelines).toEqual(OTHERS);
    expect(store.journal.length).toBe(journal);
    search("Timelines", "");
    const shown = boxes("Timelines");
    expect([shown.length, shown.filter(([, checked]) => checked).length]).toEqual([16, 10]);
  });

  it("offers neither search nor buttons for six timelines", () => {
    filterOf(storeOf("bundles"), MIXED);
    expect(boxes("Timelines")).toHaveLength(6);
    expect(fieldset("Timelines").querySelector("input[type=search]")).toBe(null);
    expect(fieldset("Timelines").querySelectorAll("button")).toHaveLength(0);
  });

  it("joins every group found by one command", () => {
    const store = storeOf("many-groups");
    propertiesOf(store, MANY, [CARD("score")]);
    search("Groups", "take");
    expect(boxes("Groups")).toEqual([
      ["Take 1", false],
      ["Take 2", false],
      ["Take 3", false],
    ]);
    const before = store.journal.length;
    press("Groups", "Select all");
    expect(store.journal.length).toBe(before + 1);
    expect((store.journal.at(-1) as CommandEntry | undefined)?.command).toEqual(
      groups(MANY, ["score", ["group_04", "group_02", "group_07"]]),
    );
    expect(boxes("Groups")).toEqual([
      ["Take 1", true],
      ["Take 2", true],
      ["Take 3", true],
    ]);
    expect(button("Groups", "Select all")?.disabled).toBe(true);
  });

  it("offers neither search nor buttons for two groups", () => {
    propertiesOf(storeOf("bundles"), MIXED, [CARD("score")]);
    expect(boxes("Groups").map(([label]) => label)).toEqual(["Facsimile", "Performance"]);
    expect(fieldset("Groups").querySelector("input[type=search]")).toBe(null);
    expect(fieldset("Groups").querySelectorAll("button")).toHaveLength(0);
  });
});
