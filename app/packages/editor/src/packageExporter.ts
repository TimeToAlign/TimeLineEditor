/**
 * What the open workspace exports: the manifest of the block the selection
 * lies in, and packages of blocks composed through the server.
 */

import type { LiveStore, Selection } from "@timetoalign/tilie-arranger";
import { blockOf, blocksInOrder } from "@timetoalign/tilie-arranger";
import type { NeededFile, Server } from "@timetoalign/tilie-client";
import { ServerError } from "@timetoalign/tilie-client";
import type { BlockId, Store } from "@timetoalign/tilie-core";
import { manifestFileOf, saveManifest, UNTITLED_WORKSPACE } from "@timetoalign/tilie-core";
import { manifestFileKind, manifestFileName, saveFile, ZIP_FILE, zipFileName } from "./files.ts";
import type { MatchClaimTables } from "./matchClaims.svelte.ts";
import { messageOf, type Post } from "./messages.svelte.ts";
import { exportRequest, fileStem, packageFileNames, wantedFileName } from "./packageExport.ts";
import type { FolderSource } from "./sources.ts";

/** HTTP 501: the server cannot export packages. */
const NOT_IMPLEMENTED = 501;

/**
 * What the message bar says of an export that failed with `error`: why,
 * as the server's refusal says it, and for a package its check refused
 * every problem, each led by its file (and row), as a refused table's
 * problems are said.
 */
function exportFailure(error: unknown): string {
  const failed = "The package was not exported";
  if (!(error instanceof ServerError)) return `${failed}: ${messageOf(error)}`;
  if (error.code === "unreachable")
    return `${failed}: the server did not answer (${error.message}).`;
  if (error.status === NOT_IMPLEMENTED) return `${failed}: this server cannot export packages.`;
  const listed = (error.refusal?.problems ?? []).map((problem) => {
    const where = [problem.file, problem.row === null ? undefined : `row ${problem.row}`]
      .filter((part) => part !== undefined)
      .join(", ");
    return where === "" ? problem.message : `${where}: ${problem.message}`;
  });
  const reasons = listed.length > 0 ? listed.join("; ") : (error.refusal?.message ?? error.message);
  return `${failed}: ${reasons}`;
}

/** What exporting a package needs of a server: its package route. */
export type PackageServer = Pick<Server, "exportPackage">;

/** What Export package… exports: every block of the workspace, or those the selection lies in. */
export type PackageScope = "workspace" | "selection";

/** What an export reads of the open workspace: its store, its view as Svelte state, the selection, its folders and its tables. */
export interface ExportedWorkspace {
  readonly store: Store;
  readonly live: LiveStore;
  readonly selection: Selection;
  readonly folders: { get(name: string): FolderSource | undefined };
  readonly tables: Pick<MatchClaimTables, "of">;
}

/** What a `PackageExporter` is made with: where it posts messages, and the server exporting packages. */
export interface PackageExporterOptions {
  /** Show a message at its level (`Messages.post`). */
  readonly post: Post;
  /**
   * The server exporting packages as far as it does now (`null`: none is
   * given, or it has not answered its health check yet): without one, no
   * package is exported.
   */
  readonly server: () => PackageServer | null;
}

/** The exports of one workspace session: Export manifest… and Export package…. */
export class PackageExporter {
  readonly #host: ExportedWorkspace;
  readonly #options: PackageExporterOptions;

  constructor(host: ExportedWorkspace, options: PackageExporterOptions) {
    this.#host = host;
    this.#options = options;
  }

  /** The block the whole selection lies in, if it lies in exactly one. */
  get exportable(): string | null {
    const blocks = new Set([...this.#host.selection.values()].map(blockOf));
    const [only] = blocks;
    return blocks.size === 1 &&
      only !== undefined &&
      this.#host.live.view.blocks[only] !== undefined
      ? only
      : null;
  }

  /**
   * Export the manifest of the block the selection lies in as the block's
   * manifest file says (`manifestFileOf`): in its form, with or without its
   * styling, in its serialization, under the file name of that
   * serialization.
   */
  async exportManifest(): Promise<void> {
    const id = this.exportable;
    const block = id === null ? undefined : this.#host.store.view.blocks[id];
    if (id === null || block === undefined) return;
    const file = manifestFileOf(this.#host.store.view.settings, id);
    try {
      const text = saveManifest(block.manifest, file);
      await saveFile(
        text,
        manifestFileKind(file.serialization),
        manifestFileName(block.manifest, file.serialization),
      );
    } catch (error) {
      this.#options.post("error", `The manifest could not be exported: ${messageOf(error)}`);
    }
  }

  /** The blocks the selection lies in, in the canvas's order of blocks (the arranger's `blocksInOrder`). */
  get #selectedBlocks(): readonly BlockId[] {
    const blocks = new Set([...this.#host.selection.values()].map(blockOf));
    return blocksInOrder(this.#host.live.view)
      .map(({ id }) => id)
      .filter((id) => blocks.has(id));
  }

  /** The file names the blocks `ids` want in a package, in their order (`wantedFileName`). */
  wantedFileNames(ids: readonly BlockId[]): readonly string[] {
    const { view } = this.#host.live;
    return ids.flatMap((id) => {
      const block = view.blocks[id];
      return block === undefined
        ? []
        : [wantedFileName(block.manifest, manifestFileOf(view.settings, id))];
    });
  }

  /**
   * The blocks Export package… exports for `scope`, in the canvas's order
   * of blocks: every block of the workspace, hidden ones included, or the
   * blocks the selection lies in.
   */
  exportedBlocks(scope: PackageScope): readonly BlockId[] {
    return scope === "workspace"
      ? blocksInOrder(this.#host.live.view).map(({ id }) => id)
      : this.#selectedBlocks;
  }

  /**
   * Export the blocks of `scope` as one package through the server
   * (`exportRequest`): each block's manifest with its manifest file's
   * folder where it is granted, and the table it holds. The whole
   * workspace is called by the workspace's name unless that is the default
   * one; a selection is called nothing (a source package keeps its name).
   * The zip the server answers is saved (`saveFile`) as `<workspace
   * name>.zip`, or for a selection `<first manifest's file name>.zip`
   * without `.tts.yaml` or `.tts.json`. A server naming files the request
   * lacks (the tables a registry locates, the source files of parses: the
   * editor cannot read them off their tables) is asked again with every
   * file it named so far (`exportRequest` given them `needed`), as long as
   * it names new ones; one naming only files named before is refused. A
   * refusal, the editor's or the server's (each problem of the
   * package check with its file, `exportFailure`), is posted as an error.
   * Nothing without a server exporting packages.
   */
  async exportPackage(scope: PackageScope): Promise<void> {
    const server = this.#options.server() ?? null;
    const { view } = this.#host.store;
    const ids = this.exportedBlocks(scope);
    if (server === null || ids.length === 0) return;
    const blocks = ids.flatMap((id) => {
      const block = view.blocks[id];
      if (block === undefined) return [];
      const file = manifestFileOf(view.settings, id);
      const source =
        file.path === undefined ? null : (this.#host.folders.get(file.folder ?? "") ?? null);
      return [{ manifest: block.manifest, file, source, table: this.#host.tables.of(id) }];
    });
    const whole = scope === "workspace";
    const [first = ""] = packageFileNames(
      blocks.map(({ manifest, file }) => wantedFileName(manifest, file)),
    );
    const offered = zipFileName(whole ? view.name : fileStem(first));
    const name = whole && view.name !== UNTITLED_WORKSPACE ? view.name : null;
    try {
      const needed: NeededFile[] = [];
      let zip: Blob | null = null;
      while (zip === null) {
        const request = await exportRequest(blocks, name, needed);
        if ("refused" in request) {
          this.#options.post("error", request.refused);
          return;
        }
        try {
          zip = await server.exportPackage(request.header, request.parts);
        } catch (error) {
          const named = error instanceof ServerError ? (error.refusal?.needed ?? []) : [];
          const fresh = named.filter(
            (file) =>
              !needed.some((sent) => sent.source === file.source && sent.path === file.path),
          );
          if (fresh.length === 0) throw error;
          needed.push(...fresh);
        }
      }
      await saveFile(zip, ZIP_FILE, offered);
    } catch (error) {
      this.#options.post("error", exportFailure(error));
    }
  }
}
