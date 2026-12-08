/**
 * How a workspace session loads the MatchClaim tables its blocks' manifests
 * name: picked beside a manifest or a workspace, named and loaded when Show
 * matches asks, for a block shown again, and once a folder they wait for is
 * granted; and the stacks a loaded table gives, recorded on its manifest.
 */

import { blocksInOrder, shownBlocksInOrder } from "@timetoalign/tilie-arranger";
import type { BlockId, Store, View } from "@timetoalign/tilie-core";
import { stacksFromMatchClaims, statesStacks } from "@timetoalign/tilie-core/drawing";
import type { Opened } from "./files.ts";
import { isMatchClaimTable } from "./files.ts";
import {
  fileNameOf,
  HOW_TO_START_A_SERVER,
  type LoadedTable,
  type MatchClaimTables,
  NO_MATCHES,
  namedTable,
  notShownMessage,
  type TableMessages,
} from "./matchClaims.svelte.ts";
import { messageOf, type Post } from "./messages.svelte.ts";

/** The IDs of the blocks of `before` that were hidden and are shown in `after`, in the canvas's order of blocks. */
function shownAgain(before: View, after: View): readonly BlockId[] {
  return blocksInOrder(after)
    .filter(({ id, hidden }) => hidden !== true && before.blocks[id]?.hidden === true)
    .map(({ id }) => id);
}

/** What a `TableLoader` reads of its session: the open store and the tables held for its blocks. */
export interface TableHost {
  readonly store: Store;
  readonly tables: MatchClaimTables;
}

/** What a `TableLoader` is made with: where it posts messages, and whether Show matches is on. */
export interface TableLoaderOptions {
  /** Show a message at its level (`Messages.post`). */
  readonly post: Post;
  /**
   * Whether Show matches is on now: a block shown again then has the table
   * its manifest names loaded; `undefined` where the session is not told,
   * and a block shown again loads its table at the next Show matches.
   */
  readonly matchesShown: () => boolean | undefined;
}

/** The loads of MatchClaim tables of one workspace session. */
export class TableLoader {
  readonly #host: TableHost;
  readonly #options: TableLoaderOptions;

  /** Whether a load of named tables is under way (`#loadTables`). */
  #loadingTables = false;
  /**
   * What was asked while a load was under way, run once it settles
   * (`#loadTables`): Show matches turned on (`all`), blocks shown again
   * (`ids`); `null` while nothing was.
   */
  #askedMeanwhile: { all: boolean; readonly ids: BlockId[] } | null = null;

  constructor(host: TableHost, options: TableLoaderOptions) {
    this.#host = host;
    this.#options = options;
  }

  /**
   * Read the MatchClaim tables that were waiting for the folder granted as
   * `as` (`MatchClaimTables.loadWaiting`), what they say posted (`#report`),
   * a failure posted as an error.
   */
  loadWaiting(as: string): void {
    this.#host.tables
      .loadWaiting(as, (block) => this.#host.store.view.blocks[block]?.manifest)
      .then(
        (messages) => this.#report(messages),
        (error: unknown) =>
          this.#options.post(
            "error",
            `The MatchClaim tables waiting for ${as === "" ? "the workspace's folder" : `the folder ${as}`} were not loaded: ${messageOf(error)}`,
          ),
      );
  }

  /**
   * Record on block `block`'s manifest the stacks its MatchClaims `loaded`
   * give (core's `stacksFromMatchClaims`), by one `set` of the block's
   * `stacks`, journaled and undoable, so that the drawing keeps them
   * without the table: only where the manifest states no stacks
   * (`statesStacks`; stated ones are kept as stated, never computed again)
   * and the MatchClaims give any.
   */
  recordStacks(block: string, loaded: LoadedTable): void {
    const manifest = this.#host.store.view.blocks[block]?.manifest;
    if (manifest === undefined || statesStacks(manifest)) return;
    const stacks = stacksFromMatchClaims(manifest, loaded.table.columns);
    if (stacks.length === 0) return;
    this.#host.store.dispatch({
      type: "set",
      changes: [{ target: { block }, values: { stacks } }],
    });
  }

  /**
   * Read the tables among `picked` as tables of `blocks`: every one is a
   * MatchClaim table, read through the server as the table of the block
   * whose manifest names a MatchClaim table of its file name, else of the
   * only block; a table no block takes is reported. A block whose table is
   * not among them says nothing: Show matches loads it.
   */
  async readTables(picked: readonly Opened[], blocks: readonly string[]): Promise<void> {
    const manifestOf = (block: string) => this.#host.store.view.blocks[block]?.manifest;
    const naming = (name: string) =>
      blocks.filter((block) => {
        const manifest = manifestOf(block);
        const url = manifest === undefined ? null : namedTable(manifest);
        return url !== null && fileNameOf(url) === name;
      });
    for (const opened of picked) {
      if (!isMatchClaimTable(opened.name)) continue;
      const named = naming(opened.name);
      const [block] = named.length > 0 ? named : blocks.length === 1 ? blocks : [];
      const manifest = block === undefined ? undefined : manifestOf(block);
      if (block === undefined || manifest === undefined) {
        this.#options.post(
          "warning",
          `${opened.name} was not loaded: no manifest picked with it names it.`,
        );
        continue;
      }
      const failure = await this.#host.tables.load(block, manifest, [opened.file], opened.name);
      if (failure !== null) this.#options.post("error", failure);
      const notShown = failure === null ? notShownMessage(this.#host.tables.of(block)) : null;
      if (notShown !== null) this.#options.post("info", notShown);
    }
  }

  /**
   * Load the MatchClaim table every block's manifest names where it is not
   * loaded (what turning Show matches on asks), block after block in
   * the canvas's one order of blocks (the arranger's `blocksInOrder`): from
   * the manifest's folder, silently, else as the user chooses it
   * (`MatchClaimTables.loadNamed`), a folder not granted asked for once
   * (the other blocks in it wait for it, `grant`); what each
   * load says is posted (`report`). Where no block holds a table then, the
   * message bar says so as information (`NO_MATCHES`). While no server can
   * read a table nothing is asked: where no block holds a table or a
   * block's manifest names one the block does not hold, the message bar
   * says as information that matches need a running server and how to
   * start one (`HOW_TO_START_A_SERVER`), in place of every question. While the
   * server given has not answered its health check yet
   * (`MatchClaimTables.waiting`) nothing is said: it may be slow rather
   * than missing, and the editor calls this again once it answers. A call
   * while a load is under way returns at once; once that load settles, it
   * is run, unless Show matches was turned off meanwhile (`matchesShown`).
   * It never rejects: what a load throws is posted as an error.
   */
  loadNamedTables(): Promise<void> {
    return this.#loadTables(true, []);
  }

  /**
   * Run one load of named tables: of every shown block (`all`, what Show
   * matches asks, `#loadShown`), else of the blocks `ids` (shown again).
   * While a load is under way it is kept for when that one settles
   * (`#askedMeanwhile`) and this resolves at once; the load under way then
   * runs it, while Show matches is still on. Each round belongs to the
   * workspace open when it began (the tables' `generation`): another
   * workspace opened meanwhile stops it at its next step, saying nothing
   * (`clear` drops what was asked for the old one meanwhile). What a load
   * throws is posted once as an error ("The MatchClaim tables were not
   * loaded: …"), so this never rejects.
   */
  async #loadTables(all: boolean, ids: readonly BlockId[]): Promise<void> {
    if (this.#loadingTables) {
      const meanwhile = this.#askedMeanwhile ?? { all: false, ids: [] };
      meanwhile.all ||= all;
      meanwhile.ids.push(...ids.filter((id) => !meanwhile.ids.includes(id)));
      this.#askedMeanwhile = meanwhile;
      return;
    }
    this.#loadingTables = true;
    try {
      let next: { readonly all: boolean; readonly ids: readonly BlockId[] } | null = { all, ids };
      while (next !== null) {
        const generation = this.#host.tables.generation;
        try {
          if (next.all) await this.#loadShown(generation);
          else await this.#loadTablesOf(next.ids, generation);
        } catch (error) {
          if (this.#host.tables.generation === generation)
            this.#options.post(
              "error",
              `The MatchClaim tables were not loaded: ${messageOf(error)}`,
            );
        }
        next = this.#askedMeanwhile;
        this.#askedMeanwhile = null;
        if (this.#options.matchesShown() === false) next = null;
      }
    } finally {
      this.#loadingTables = false;
      this.#askedMeanwhile = null;
    }
  }

  /**
   * What `loadNamedTables` does once no other load is under way, as a round
   * of the tables' `generation` `generation` (`#loadTablesOf`).
   */
  async #loadShown(generation: number): Promise<void> {
    if (this.#host.tables.unavailable !== null) {
      if (!this.#host.tables.waiting && (!this.#holdsTable() || this.#namesUnheldTable()))
        this.#options.post("info", HOW_TO_START_A_SERVER);
      return;
    }
    await this.#loadTablesOf(
      shownBlocksInOrder(this.#host.store.view).map(({ id }) => id),
      generation,
    );
    if (this.#host.tables.generation === generation && !this.#holdsTable())
      this.#options.post("info", NO_MATCHES);
  }

  /**
   * Load the tables the manifests of the blocks `ids` name, block after
   * block (`MatchClaimTables.loadNamed`), one question per folder not
   * granted; what each load says is posted. The blocks are those of the
   * workspace open under the tables' `generation` `generation`: once
   * another is opened the round stops, saying nothing more.
   */
  async #loadTablesOf(ids: readonly BlockId[], generation: number): Promise<void> {
    // One question per folder not granted: the blocks after the first in it wait for it.
    const asked = new Set<string>();
    for (const id of ids) {
      if (this.#host.tables.generation !== generation) return;
      const manifest = this.#host.store.view.blocks[id]?.manifest;
      if (manifest === undefined) continue;
      const messages = await this.#host.tables.loadNamed(id, manifest, asked);
      if (this.#host.tables.generation !== generation) return;
      this.#report(messages);
    }
  }

  /** Whether a shown block's manifest names a MatchClaim table the block does not hold. */
  #namesUnheldTable(): boolean {
    return shownBlocksInOrder(this.#host.store.view).some(
      (block) => namedTable(block.manifest) !== null && this.#host.tables.of(block.id) === null,
    );
  }

  /** Whether a block of the open workspace holds a MatchClaim table. */
  #holdsTable(): boolean {
    return Object.keys(this.#host.store.view.blocks).some(
      (id) => this.#host.tables.of(id) !== null,
    );
  }

  /** Post what a load of tables says: its information, then its failures as errors. */
  #report(messages: TableMessages): void {
    for (const text of messages.informed) this.#options.post("info", text);
    for (const text of messages.failed) this.#options.post("error", text);
  }

  /**
   * Load the tables of the blocks `ids`, shown again while Show matches is
   * on (`#loadTables`: once a load under way settles, if one is); nothing
   * while no server can read a table.
   */
  #loadShownAgain(ids: readonly BlockId[]): void {
    if (ids.length === 0 || this.#host.tables.unavailable !== null) return;
    void this.#loadTables(false, ids);
  }

  /** Forget what was asked while a load was under way: another workspace is opened, whose loads start afresh. */
  clear(): void {
    this.#askedMeanwhile = null;
  }

  /**
   * The open store's view changed from `before` to `after`: while Show
   * matches is on, the tables of the blocks shown again are loaded.
   */
  viewChanged(before: View, after: View): void {
    if (before !== after && this.#options.matchesShown() === true)
      this.#loadShownAgain(shownAgain(before, after));
  }
}
