/**
 * The inspector drawer's state for one editor: whether the drawer is open,
 * the tab chosen, the timestamp pinned and the line it was read on, the
 * MatchStamp shown, and what a selection, a click and an editor entered do
 * to them. The editor makes one and gives it to the drawer through
 * component context (`provideDrawer`); the drawer renders from it, and the
 * canvas's marks read it through the editor.
 *
 * An editor opened while the drawer is closed has the selection tab shown
 * when it opens, and a timestamp pinned while it is closed opens it, as does
 * selecting exactly one named timestamp, or exactly one start or end mark
 * of a timeline, which pins that position. An unnamed pin is dropped, the
 * tab kept, once its block's manifest or the granularity changes or its
 * block is deleted; a named timestamp's pin is read anew from the view
 * after every change, and dropped once the timestamp is gone. A pin keeps
 * the line of the canvas it was read on, and so does the timestamp named
 * from it: both are read on that line while it is a place of their
 * position, as the flag read there (the arranger's `timelinePin`); a
 * timestamp selected or reloaded is read at its first place. An unnamed
 * pin held while an editor opens or closes is read again under the
 * ancestor card raised then and by the group a fresh reading then reads
 * (`heldPinOf`). A potential MatchStamp pinned on the canvas, or exactly
 * one named MatchStamp (or one of its anchors) selected, is shown in the
 * Matchstamp tab, opening the drawer; a potential one is shown while its
 * block's anchor index is the one it was read from (no longer once its
 * table, its filter or the user changed), a named one while it exists. A
 * selection changed to exactly one elision, stored or automatic, shows the
 * Elisions tab, as though it were chosen, without opening the drawer and
 * without going back once the selection leaves it.
 */

import type { LiveStore, Pane } from "@timetoalign/tilie-arranger";
import type { Address, Editing, EditorKind, Pin } from "@timetoalign/tilie-core";
import type { KnotsOf } from "@timetoalign/tilie-layout";
import type { MatchStampPin } from "@timetoalign/tilie-writers";
import { fontMetrics } from "@timetoalign/timetoshare";
import { createContext, tick } from "svelte";
import type { MatchIndexes } from "./inspector/matchstamps.ts";
import type { HeldMatch, Picked, ShownMatch, ShownPin, Tab } from "./inspector/tabs.ts";
import {
  elisionSelected,
  entered,
  heldOf,
  initialPick,
  matchOutlived,
  matchPinned,
  namedMatchStampOf,
  namesTimestamp,
  outlived,
  pinned,
  toggled,
} from "./inspector/tabs.ts";
import type { ReadOn } from "./inspector/timestamp.ts";
import {
  boundaryPinOf,
  heldPinOf,
  namedAddress,
  namedPinOf,
  raisedOf,
} from "./inspector/timestamp.ts";

/** What the drawer's state reads from the editor it belongs to. */
export interface DrawerSource {
  /** The editor's live store, read anew each time: the editor makes another when it opens a workspace. */
  readonly live: () => LiveStore;
  /**
   * The anchor indexes of block `block`'s table under its MatchClaim filter
   * and the user's beliefs (`blockIndexes`): the one the overlay draws and
   * the Matchstamp tab reads a potential MatchStamp from (`shown`), and the
   * one named MatchStamps are compared with; `null` while no table is loaded.
   */
  readonly indexesOf: (block: string) => MatchIndexes | null;
  /**
   * The expanded MeasureMaps of a manifest as the editor's canvas reads
   * them, which a named timestamp and the Matchstamp tab's coordinates are
   * read with, read again when they arrive; without it no server expands them.
   */
  readonly knotsOf?: KnotsOf | undefined;
  /** Where the open or closed state is remembered (`localStorage`); `null` remembers nothing. */
  readonly storageKey: () => string | null;
  /** The canvas's pane, which every block read here is drawn at; without it, layout's default view. */
  readonly pane?: Pane | undefined;
}

/** What the drawer's state asks of the inspector while it is shown. */
export interface InspectorView {
  /** Whether `target` lies in the tab list or the shown panel, where a click keeps a pinned timestamp. */
  holds(target: EventTarget | null): boolean;
  /** Move the focus to the button of tab `tab`. */
  focusTab(tab: Tab): void;
}

/** The remembered state; closed when nothing is remembered or storage is unavailable. */
function remembered(key: string | null): boolean {
  if (key === null) return false;
  try {
    return localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

/**
 * The inspector drawer's state for one editor. Made while a component is
 * made (it drops a pin that no longer holds in an effect), before the
 * editor's workspace is open: the tab first shown follows the editors open
 * when the pick is first read, not when the state is made.
 */
export class DrawerState {
  /** The pin held, with the tab shown before it; `null` for none. */
  pin: ShownPin | null = $state.raw(null);
  /**
   * The inspector while the drawer shows it, which a click outside the
   * canvas and an editor entered ask; `undefined` until it is first shown,
   * `null` once the drawer is closed (`bind:this` unsets it).
   */
  inspector: InspectorView | null | undefined = undefined;

  #source: DrawerSource;
  /** The tab chosen; `null` until one is set, the first pick standing for it. */
  #picked: Picked | null = $state.raw(null);
  /** The pick first read, from the editors open then; kept, so it never follows them later. */
  #firstPick: Picked | null = null;
  /** The viewer's own state, never written to the workspace; read from storage once, when made. */
  #open: boolean;
  /**
   * Where the pin held was read: the canvas's line (`null` where unknown, as
   * for a selected timestamp) and the root raised then. The line stays with
   * the timestamp named from the pin and with the pin moved or named in the
   * tab; another pin sets both.
   */
  #readOn: ReadOn = $state.raw({ line: null, raised: null });
  /** The MatchStamp last shown, with the tab shown before it; `null` for none. */
  #heldMatch: ShownMatch | null = $state.raw(null);

  /** The innermost open editor, whose raised ancestor cards the canvas shows; `null` on the arranger. */
  readonly #editing: Editing | null = $derived(this.live.editing.at(-1) ?? null);

  /** The MatchStamp the Matchstamp tab shows: the one held, while it holds in the view and the indexes. */
  readonly #match: ShownMatch | null = $derived.by(() => {
    const held = this.#heldMatch;
    if (held === null) return null;
    const index = this.#source.indexesOf(held.block)?.shown ?? null;
    return matchOutlived(held, this.live.view, index) ? null : held;
  });

  /**
   * The pin of the timestamp shown: an unnamed pin as held, read again once
   * the open editor raises another ancestor card or a fresh reading reads
   * the group otherwise (`heldPinOf`), a named timestamp's read anew from
   * the view with the canvas's MeasureMap rows, on the lines the canvas
   * shows under the open editor; both on the line they were read on while
   * it is a place of their position.
   */
  readonly #timestamp: Pin | null = $derived.by(() => {
    if (this.pin === null) return null;
    const { view } = this.live;
    const { pane, knotsOf } = this.#source;
    const address = namedAddress(this.pin.pin);
    if (address === null) {
      return heldPinOf(view, this.pin.pin, fontMetrics, this.#editing, this.#readOn, pane);
    }
    return namedPinOf(view, address, fontMetrics, knotsOf, this.#editing, this.#readOn.line, pane);
  });

  constructor(source: DrawerSource) {
    this.#open = $state(remembered(source.storageKey()));
    this.#source = source;
    // A pin is dropped, the tab kept, once it no longer holds: its values were read from another manifest or granularity.
    $effect(() => {
      if (this.pin !== null && outlived(this.pin, this.live.view)) this.pin = null;
    });
  }

  /** The tab chosen, and the tab shown before a pin or a MatchStamp chose another. */
  get picked(): Picked {
    if (this.#picked !== null) return this.#picked;
    if (this.#firstPick === null) {
      const live = this.live;
      this.#firstPick = initialPick(live.editing.length, live.openings);
    }
    return this.#firstPick;
  }

  set picked(next: Picked) {
    this.#picked = next;
  }

  /** The editor's live store. */
  get live(): LiveStore {
    return this.#source.live();
  }

  /** The anchor indexes of a block's table, as the editor reads them (`DrawerSource.indexesOf`). */
  get indexesOf(): (block: string) => MatchIndexes | null {
    return this.#source.indexesOf;
  }

  /** The expanded MeasureMaps of a manifest, as the editor's canvas reads them; `undefined` without. */
  get knotsOf(): KnotsOf | undefined {
    return this.#source.knotsOf;
  }

  /** Whether the drawer is open. */
  get open(): boolean {
    return this.#open;
  }

  /** The pin of the timestamp the Timestamp tab shows, which the canvas marks; `null` for none. */
  get shownPin(): Pin | null {
    return this.#timestamp;
  }

  /** The MatchStamp the Matchstamp tab shows; `null` for none. */
  get shownMatch(): ShownMatch | null {
    return this.#match;
  }

  /** The MatchStamp the inspector chose to show (a named one expanded) or let go (`null`). */
  holdMatch = (next: ShownMatch | null): void => {
    this.#heldMatch = next;
  };

  /**
   * Hold `next`, a pin the inspector derived from the one shown (moved or
   * named in the Timestamp tab) or `null`: a new pin keeps the line and is
   * read under the root raised now.
   */
  hold = (next: ShownPin | null): void => {
    if (next !== null && next.pin !== this.pin?.pin) {
      this.#readOn = {
        line: this.#readOn.line,
        raised: raisedOf(this.live.view, next.pin, this.#editing),
      };
    }
    this.pin = next;
  };

  /** Open or close the drawer and remember the choice; the focus stays where it is. */
  setOpen = (next: boolean): void => {
    if (next !== this.#open) this.picked = toggled(this.picked, this.live.openings, next);
    this.#open = next;
    const key = this.#source.storageKey();
    if (key === null) return;
    try {
      localStorage.setItem(key, String(next));
    } catch {
      // Without storage the choice holds until the editor goes.
    }
  };

  /**
   * An editor of `kind` was entered: a children or flow-control editor shows
   * the selection tab (`entered`), opening the drawer; a flow-control editor
   * also moves the focus to that tab, where its controls are, while a
   * children editor keeps it on the canvas, with its children band in view.
   * Any other editor changes nothing here.
   */
  editorEntered = async (kind: EditorKind): Promise<void> => {
    const next = entered(this.picked, kind, this.live.openings);
    if (next === this.picked) return;
    if (!this.#open) this.setOpen(true);
    this.picked = next;
    this.pin = null;
    this.#heldMatch = null;
    if (kind !== "flow") return;
    await tick();
    this.inspector?.focusTab("selection");
  };

  /**
   * Pin `next` in the Timestamp tab, read on the canvas's line keyed `line`
   * (`null` where it was not read on the canvas), opening the drawer and
   * selecting the tab, or clear the pin (`null`), showing again the tab
   * shown before the first pin.
   */
  pinTimestamp = (next: Pin | null, line: string | null = null): void => {
    const { view } = this.live;
    const held = next === null ? null : heldOf(view, next);
    if (held !== null && !this.#open) this.setOpen(true);
    if (held !== null) {
      this.#heldMatch = null;
      this.#readOn = { line, raised: raisedOf(view, held.pin, this.#editing) };
    }
    ({ picked: this.picked, pin: this.pin } = pinned({ picked: this.picked, pin: this.pin }, held));
  };

  /**
   * Pin the potential MatchStamp `pin` (its block and its number in that
   * block's shown index, `indexesOf`) in the Matchstamp tab, or let a pinned
   * one go (`null`).
   */
  pinMatchStamp = (pin: MatchStampPin | null): void => {
    const index = pin === null ? null : (this.#source.indexesOf(pin.block)?.shown ?? null);
    if (pin === null || index === null) {
      if (this.#match?.kind === "potential") this.#showMatch(null);
      return;
    }
    this.#showMatch({ kind: "potential", block: pin.block, index, matchStamp: pin.matchStamp });
  };

  /**
   * The selection changed to `addresses`: exactly one named timestamp is
   * shown in the Timestamp tab, opening the drawer, and exactly one start or
   * end mark of a timeline pins that position there, unnamed
   * (`boundaryPinOf`); any other selection clears a named timestamp shown, an
   * unnamed pin staying. A selection names addresses only, never the line a
   * drawn wedge was pressed on, so a timestamp selected is read at its first
   * place, but for the one shown, which keeps its line. Exactly one
   * elision, stored or automatic, selects the Elisions tab
   * (`elisionSelected`), as a choice of it would: the pin and the MatchStamp
   * shown are let go, so nothing brings back the tab shown before; the
   * drawer stays as it is, open or closed.
   */
  selected = (addresses: readonly Address[]): void => {
    const { view, openings } = this.live;
    const { pane, knotsOf } = this.#source;
    const [only, ...others] = addresses;
    const one = only !== undefined && others.length === 0 ? only : null;
    const shown =
      one === null
        ? null
        : namesTimestamp(view, one)
          ? namedPinOf(view, one, fontMetrics, knotsOf, this.#editing, null, pane)
          : boundaryPinOf(view, one, fontMetrics, knotsOf, this.#editing, pane);
    const matchStamp = one === null ? null : namedMatchStampOf(view, one);
    if (one !== null && one.block !== undefined && matchStamp !== null) {
      this.#showMatch({ kind: "named", block: one.block, id: matchStamp });
    } else if (this.#match !== null && this.#match.kind === "named") this.#showMatch(null);
    const pin = this.pin;
    const again =
      shown?.named !== undefined &&
      shown.named !== null &&
      shown.spec.block === pin?.pin.spec.block &&
      shown.named.id === pin.pin.named?.id;
    if (shown !== null) this.pinTimestamp(shown, again ? this.#readOn.line : null);
    else if (pin !== null && pin.pin.named !== null) this.pinTimestamp(null);
    const elided = elisionSelected(
      { picked: this.picked, pin: this.pin },
      view,
      addresses,
      openings,
    );
    if (elided.picked !== this.picked) {
      ({ picked: this.picked, pin: this.pin } = elided);
      this.#heldMatch = null;
    }
  };

  /** A click in the editor outside the canvas at `target`: clears the pin unless it lies in the tab list or the shown panel. */
  clickedAt = (target: EventTarget | null): void => {
    if (this.pin !== null && !(this.inspector?.holds(target) ?? false)) this.pinTimestamp(null);
  };

  /** Show `next` in the Matchstamp tab, opening the drawer and selecting the tab, or let it go (`null`). */
  #showMatch(next: HeldMatch | null): void {
    if (next !== null && !this.#open) this.setOpen(true);
    if (next !== null) this.pin = null;
    ({ picked: this.picked, match: this.#heldMatch } = matchPinned(
      { picked: this.picked, match: this.#match },
      next,
    ));
  }
}

/**
 * The editor's drawer state, which the editor provides and the drawer
 * renders from; `hasDrawer` says whether one is provided.
 */
export const [drawerOf, provideDrawer, hasDrawer] = createContext<DrawerState>();
