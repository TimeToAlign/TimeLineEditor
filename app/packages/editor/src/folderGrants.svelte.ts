/**
 * The folders a workspace session reads its manifests' files from: those
 * the user granted, by the name the workspace's blocks name them by
 * (`ManifestFile.folder`; `""` the workspace's own folder), and the folder
 * the local server was started on, granted in every workspace of the run.
 */

import type { BlockId, View } from "@timetoalign/tilie-core";
import { compareCodePoints } from "@timetoalign/tilie-core";
import { SvelteMap } from "svelte/reactivity";
import { openFolder, openZip } from "./files.ts";
import type { BlockPlace } from "./matchClaims.svelte.ts";
import type { FolderSource } from "./sources.ts";

/** What `FolderGrants` is made with: the open view, and whom it tells of a folder granted. */
export interface FolderGrantsOptions {
  /** The open workspace's view, read when a name or a place is asked. */
  readonly view: () => View;
  /** Called with the name a folder was granted under, after it was. */
  readonly granted: (name: string) => void;
}

/**
 * The folders the user granted, by the name the workspace's blocks name
 * them by. A name names one folder: a source chosen while another is
 * granted under its name takes another (`nameFor`); only the
 * missing-folder question grants a source in place of a name (`grant`). A
 * new workspace starts with none but the run's server folder (`clear`).
 */
export class FolderGrants {
  readonly #granted = new SvelteMap<string, FolderSource>();
  /** The folder the local server was started on, granted in every workspace of the run; `null` while none. */
  #runFolder: FolderSource | null = null;
  /** The name a scan gave each source it read that was not granted (`nameFor`), which its import grants it under. */
  readonly #proposed = new WeakMap<FolderSource, string>();
  readonly #options: FolderGrantsOptions;

  constructor(options: FolderGrantsOptions) {
    this.#options = options;
  }

  /** Forget every folder granted but the run's: a workspace's folders are its own, granted anew. */
  clear(): void {
    this.#granted.clear();
    if (this.#runFolder !== null) this.#granted.set(this.#runFolder.name, this.#runFolder);
  }

  /** Take `source` as the folder the local server was started on, granted in every workspace from now on. */
  setRunFolder(source: FolderSource): void {
    this.#runFolder = source;
  }

  /** The source granted under the name `name`; `undefined` where none is. */
  get(name: string): FolderSource | undefined {
    return this.#granted.get(name);
  }

  /** Let the user choose a folder in the system's folder dialog (`openFolder`); `null` when they cancel. */
  chooseFolder(): Promise<FolderSource | null> {
    return openFolder();
  }

  /** Let the user choose a zip file packing a folder (`openZip`); `null` when they cancel. */
  chooseZip(): Promise<FolderSource | null> {
    return openZip();
  }

  /**
   * Grant `source` under the name `as`, in place of any source granted
   * under it (what the missing-folder question does, and the run's server
   * folder): the blocks whose manifest files name that folder read their
   * files through it from now on, and whoever waits for it is told
   * (`FolderGrantsOptions.granted`). A folder granted under a name stands
   * for the folder of that name, whatever its own; the workspace's own
   * folder is granted as `""`. A source the user hands over otherwise is
   * granted under a name of its own (`nameFor`).
   */
  grant(source: FolderSource, as: string): void {
    this.#granted.set(as, source);
    this.#options.granted(as);
  }

  /** Remember `name` as the name a scan gave `source`, which its import grants it under where still free (`granting`). */
  propose(source: FolderSource, name: string): void {
    this.#proposed.set(source, name);
  }

  /**
   * The name a source not granted is granted under: its own, where no
   * source is granted under it and `reserved` does not hold it (a folder
   * the blocks name that is missing is taken to be this one); else its own
   * followed by the first number free, `data (2)`, `data (3)`…, past every
   * name granted, named by a block's manifest file, or in `reserved`.
   */
  nameFor(source: FolderSource, reserved: ReadonlySet<string>): string {
    if (!this.#granted.has(source.name) && !reserved.has(source.name)) return source.name;
    const taken = new Set([...this.#granted.keys(), ...reserved]);
    for (const file of Object.values(this.#options.view().settings.manifests))
      if (file.path !== undefined) taken.add(file.folder ?? "");
    for (let number = 2; ; number += 1) {
      const name = `${source.name} (${number})`;
      if (!taken.has(name)) return name;
    }
  }

  /**
   * Grant `source` unless it is granted already, under the name its scan
   * gave it where that is still free, else under `nameFor`'s; the name it
   * is granted under.
   */
  granting(source: FolderSource): string {
    const granted = this.grantedAs(source);
    if (granted !== null) return granted;
    const proposed = this.#proposed.get(source);
    const name =
      proposed !== undefined && !this.#granted.has(proposed)
        ? proposed
        : this.nameFor(source, new Set());
    this.grant(source, name);
    return name;
  }

  /**
   * The names of the folders the open workspace's blocks name that are not
   * granted, by code point: a block's manifest file stating a `path` names
   * its `folder`, or, without one, the workspace's own folder, `""`.
   */
  missingFolders(): readonly string[] {
    const view = this.#options.view();
    const names = new Set<string>();
    for (const block of Object.keys(view.blocks)) {
      const file = view.settings.manifests[block];
      if (file?.path === undefined) continue;
      const name = file.folder ?? "";
      if (!this.#granted.has(name)) names.add(name);
    }
    return [...names].sort(compareCodePoints);
  }

  /** Where block `block`'s manifest file lies (`BlockPlace`): `null` where its file states no path. */
  placeOf(block: BlockId): BlockPlace | null {
    const file = this.#options.view().settings.manifests[block];
    if (file?.path === undefined) return null;
    const name = file.folder ?? "";
    const source = this.#granted.get(name);
    return source === undefined ? { missing: name, path: file.path } : { source, path: file.path };
  }

  /** The name `source` is granted under, else the one it would be granted under (`propose`, `nameFor`): the folder its candidates name. */
  folderName(source: FolderSource): string {
    return this.grantedAs(source) ?? this.#proposed.get(source) ?? this.nameFor(source, new Set());
  }

  /** The name `source` itself is granted under; `null` where it is not granted. */
  grantedAs(source: FolderSource): string | null {
    for (const [name, granted] of this.#granted) if (granted === source) return name;
    return null;
  }
}
