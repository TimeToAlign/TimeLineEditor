/** The drawer's state without a component; the expected values are derived in `README.md` ("The drawer's state"). */

import type { LiveStore } from "@timetoalign/tilie-arranger";
import { liveStore } from "@timetoalign/tilie-arranger";
import type { Address, Pin, Store } from "@timetoalign/tilie-core";
import { namedPin, timelinePin } from "@timetoalign/tilie-layout";
import { drawingOf } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { flushSync } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import type { DrawerSource, DrawerState } from "../src/drawer.svelte.ts";
import type { MatchIndexes } from "../src/inspector/matchstamps.ts";
import { MatchClaimTables } from "../src/matchClaims.svelte.ts";
import { drawerStateOf } from "./drawer.svelte.ts";
import { follow } from "./follow.svelte.ts";
import { indexesOver, matchTable, q, tableManifest } from "./matches.ts";
import { storeOf } from "./support.ts";

const A = "0000000000";
const ORIGIN: Address = { block: A, id: "timestamp_9" };
const KEY = "tilie.test.drawer";

/** What ends after each test: the states' effect roots and the followings. */
let stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  localStorage.clear();
});

/**
 * An unnamed pin of `timeline` in block A at `position`, as a click on its
 * line reads it, by its group when `grouped`; by default the pin `P`:
 * `score` of `bundle_mixed` at 16/5, a member of a group.
 */
function unnamed(store: Store, timeline = "score", position = q(16, 5), grouped = true): Pin {
  const block = store.view.blocks[A];
  if (block === undefined) throw new Error("no block A");
  const drawing = drawingOf(block, store.view.graphical, fontMetrics);
  const pin = timelinePin(
    block.manifest,
    A,
    drawing,
    timeline,
    position,
    store.view.settings.granularity,
    "no_server",
    grouped,
    null,
    null,
  );
  if (pin === null) throw new Error(`no pin of ${timeline}`);
  return pin;
}

/** The arranger's pin of the named timestamp `ORIGIN` in `store`, read without a server. */
function origin(store: Store): Pin {
  const block = store.view.blocks[A];
  if (block === undefined) throw new Error("no block A");
  const drawing = drawingOf(block, store.view.graphical, fontMetrics);
  const pin = namedPin(
    block.manifest,
    A,
    drawing,
    "timestamp_9",
    store.view.settings.granularity,
    "no_server",
    null,
    null,
  );
  if (pin === null) throw new Error("no timestamp_9");
  return pin;
}

/** What a template reading the state shows: open or closed, the tab, the pin and the MatchStamp. */
interface Shown {
  readonly open: boolean;
  readonly tab: string;
  readonly pin: Pin | null;
  readonly match: DrawerState["shownMatch"];
}

/**
 * A state over `live`, made in an effect root of its own, and what a
 * template reading it last showed; every step flushes.
 */
function made(
  live: LiveStore,
  options: Partial<Omit<DrawerSource, "live">> = {},
): { readonly drawer: DrawerState; shown(): Shown } {
  const { drawer, stop } = drawerStateOf({
    live: () => live,
    indexesOf: () => null,
    storageKey: () => null,
    ...options,
  });
  const followed = follow(
    (): Shown => ({
      open: drawer.open,
      tab: drawer.picked.tab,
      pin: drawer.shownPin,
      match: drawer.shownMatch,
    }),
  );
  stops.push(followed.stop, stop);
  flushSync();
  return {
    drawer,
    shown() {
      flushSync();
      const last = followed.values.at(-1);
      if (last === undefined) throw new Error("nothing shown");
      return last;
    },
  };
}

describe("the drawer's state", () => {
  it("opens and closes, remembering the choice under its storage key", () => {
    const { drawer, shown } = made(liveStore(storeOf("bundles/bundle_mixed")));
    expect([shown(), drawer.picked]).toEqual([
      { open: false, tab: "properties", pin: null, match: null },
      { tab: "properties", openings: 0 },
    ]);
    drawer.setOpen(true);
    expect(shown().open).toBe(true);
    drawer.setOpen(false);
    expect([shown().open, shown().tab]).toEqual([false, "properties"]);

    localStorage.setItem(KEY, "true");
    const kept = made(liveStore(storeOf("bundles/bundle_mixed")), { storageKey: () => KEY });
    expect(kept.shown().open).toBe(true);
    kept.drawer.setOpen(false);
    expect([kept.shown().open, localStorage.getItem(KEY)]).toEqual([false, "false"]);
  });

  it("pins a timestamp, opening the drawer, and clears it again", () => {
    const store = storeOf("bundles/bundle_mixed");
    const { drawer, shown } = made(liveStore(store));
    const pin = unnamed(store);
    drawer.pinTimestamp(pin);
    expect(shown()).toEqual({ open: true, tab: "timestamp", pin, match: null });
    drawer.pinTimestamp(null);
    expect(shown()).toEqual({ open: true, tab: "properties", pin: null, match: null });
    drawer.pinTimestamp(pin);
    drawer.clickedAt(document.body);
    expect(shown()).toEqual({ open: true, tab: "properties", pin: null, match: null });
  });

  it("shows a selected named timestamp and clears only a named one for another selection", () => {
    const store = storeOf("bundles/bundle_mixed");
    const { drawer, shown } = made(liveStore(store));
    drawer.selected([ORIGIN]);
    expect(shown()).toEqual({ open: true, tab: "timestamp", pin: origin(store), match: null });
    drawer.selected([{ block: A }]);
    expect(shown()).toEqual({ open: true, tab: "properties", pin: null, match: null });
    const pin = unnamed(store);
    drawer.pinTimestamp(pin);
    drawer.selected([{ block: A }]);
    expect(shown()).toEqual({ open: true, tab: "timestamp", pin, match: null });
  });

  it("drops a pin once its block's manifest changes, and keeps it dropped after an undo", () => {
    const store = storeOf("bundles/bundle_mixed");
    const { drawer, shown } = made(liveStore(store));
    drawer.pinTimestamp(unnamed(store));
    const refused = store.dispatch({
      type: "set",
      changes: [{ target: { block: A, id: "score" }, values: { name: "Changed" } }],
    });
    expect(refused).toBe(null);
    expect(shown()).toEqual({ open: true, tab: "timestamp", pin: null, match: null });
    store.undo();
    expect(shown()).toEqual({ open: true, tab: "timestamp", pin: null, match: null });
  });

  it("pins a potential MatchStamp, opening the drawer, and lets it go", () => {
    const store = storeOf(tableManifest());
    const live = liveStore(store);
    const tables = new MatchClaimTables(null);
    tables.hold(A, {
      name: "match_claims.parquet",
      table: matchTable(),
      files: [new Blob([])],
      changed: false,
    });
    const indexesOf: (block: string) => MatchIndexes | null = indexesOver(live, tables);
    const index = indexesOf(A)?.shown;
    if (index === undefined) throw new Error("no index of block A");

    const without = made(live);
    without.drawer.pinMatchStamp({ block: A, matchStamp: 0 });
    expect(without.shown()).toEqual({ open: false, tab: "properties", pin: null, match: null });

    const { drawer, shown } = made(live, { indexesOf });
    drawer.pinMatchStamp({ block: A, matchStamp: 0 });
    expect(shown()).toEqual({
      open: true,
      tab: "matchstamp",
      pin: null,
      match: { kind: "potential", block: A, index, matchStamp: 0, before: "properties" },
    });
    drawer.pinMatchStamp(null);
    expect(shown()).toEqual({ open: true, tab: "properties", pin: null, match: null });
    const pin = unnamed(store, "clt_1", q(0), false);
    drawer.pinTimestamp(pin);
    expect([shown().pin, shown().tab]).toEqual([pin, "timestamp"]);
    drawer.pinMatchStamp({ block: A, matchStamp: 0 });
    expect([shown().pin, shown().tab]).toEqual([null, "matchstamp"]);
  });

  it("opens on the selection tab for a children editor, and changes nothing for a group editor", async () => {
    const { drawer, shown } = made(liveStore(storeOf("bundles/bundle_mixed")));
    const before = drawer.picked;
    await drawer.editorEntered("group");
    expect([drawer.picked, shown().open]).toEqual([before, false]);
    expect(drawer.picked).toBe(before);
    await drawer.editorEntered("children");
    expect([shown().open, shown().tab]).toEqual([true, "selection"]);
  });

  it("is one per editor: two states share nothing", () => {
    const first = storeOf("bundles/bundle_mixed");
    const second = storeOf("bundles/bundle_mixed");
    const one = made(liveStore(first));
    const other = made(liveStore(second));
    const pin = unnamed(first);
    one.drawer.pinTimestamp(pin);
    expect([one.shown(), other.shown()]).toEqual([
      { open: true, tab: "timestamp", pin, match: null },
      { open: false, tab: "properties", pin: null, match: null },
    ]);
    other.drawer.selected([ORIGIN]);
    expect([one.shown().pin, other.shown().pin]).toEqual([pin, origin(second)]);
  });
});
