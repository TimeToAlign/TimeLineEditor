/**
 * How the editor opens what the viewer asks for: a new workspace, a
 * workspace file picked or dropped, folders, zips and manifest files to
 * import, an example, and what the editor was started on in the server's
 * folder (`tilie PATH`); and the questions that go with it, whether the open
 * workspace may be replaced, whether manifests are added to it or opened in
 * a new one, and which folders its blocks name that are not granted.
 */

import { emptyWorkspace } from "@timetoalign/tilie-core";
import type { FontMetrics } from "@timetoalign/timetoshare";
import type { Ask } from "./ConfirmDialog.svelte";
import type { Example } from "./examples.ts";
import type { Opened } from "./files.ts";
import { isMatchClaimTable, isWorkspaceFile, OPENABLE_FILE, openFiles, UNTITLED } from "./files.ts";
import type { Candidate, ImportChoice, ImportTarget } from "./importer.svelte.ts";
import { withoutOpen } from "./importer.svelte.ts";
import { messageOf, type Post } from "./messages.svelte.ts";
import type { Opening } from "./page.ts";
import { fromDroppedEntries } from "./sources.ts";
import type { WorkspaceSession } from "./workspaceSession.svelte.ts";

/** What a `WorkspaceOpener` is made with: where it posts, how it asks, and the canvas imports go to. */
export interface WorkspaceOpenerOptions {
  /** Show a message at its level (`Messages.post`). */
  readonly post: Post;
  /** Ask a question in the confirm dialog: the answer chosen, `null` when dismissed. */
  readonly ask: Ask;
  /** Let the viewer choose what to import of a scan in the import dialog: the candidates checked, `null` when dismissed. */
  readonly chooseImports: (choice: ImportChoice) => Promise<ReadonlySet<Candidate> | null>;
  /** The canvas new blocks are placed on; `undefined` while it is not mounted, and nothing is imported. */
  readonly canvas: () => ImportTarget | undefined;
  /** The font metrics that measure the drawings of imported blocks. */
  readonly metrics: FontMetrics;
}

/** The opening flow of one editor, over its workspace session. */
export class WorkspaceOpener {
  readonly #session: WorkspaceSession;
  readonly #options: WorkspaceOpenerOptions;

  constructor(session: WorkspaceSession, options: WorkspaceOpenerOptions) {
    this.#session = session;
    this.#options = options;
  }

  /** The canvas as it is now. */
  get #canvas(): ImportTarget | undefined {
    return this.#options.canvas();
  }

  /**
   * Whether the open workspace, and with it the MatchClaim tables held for
   * it, may be replaced: nothing is unsaved (the workspace, a table a belief
   * changed), or the viewer saves all of it (and every save is made) or
   * discards it. One question for New, Open and a workspace example (or
   * fixture).
   */
  async #mayReplace(): Promise<boolean> {
    const question = this.#session.unsaved();
    if (question === null) return true;
    const answer = await this.#options.ask(question, ["Save", "Discard", "Cancel"], "Cancel", {
      destructive: "Discard",
    });
    if (answer === "Discard") return true;
    if (answer !== "Save") return false;
    return this.#session.saveUnsaved();
  }

  async newWorkspace(): Promise<void> {
    if (await this.#mayReplace()) this.#session.replace(emptyWorkspace(), UNTITLED, null, true);
  }

  /**
   * Open `example`: a manifest is imported as one more block, as Import adds
   * a file; a workspace replaces the open one (`mayReplace`), opened as saved
   * under no file.
   */
  async openExample(example: Example): Promise<void> {
    if (example.kind === "manifest") {
      if (this.#canvas !== undefined)
        await this.#session.importer.importExample(example, this.#canvas, this.#options.metrics);
      return;
    }
    if (!(await this.#mayReplace())) return;
    try {
      const refusal = this.#session.open(await example.text(), UNTITLED);
      if (refusal !== null)
        this.#options.post(
          "error",
          `The example ${example.label} could not be opened.`,
          refusal.problems,
        );
    } catch (error) {
      this.#options.post(
        "error",
        `The example ${example.label} could not be opened: ${messageOf(error)}`,
      );
    }
  }

  /** Open the files the viewer picks (`openPicked`). */
  async openFromFile(): Promise<void> {
    try {
      await this.#openPicked(await openFiles(OPENABLE_FILE, true));
    } catch (error) {
      this.#options.post("error", `The file could not be opened: ${messageOf(error)}`);
    }
  }

  /**
   * Open the files `picked` (or dropped): a workspace file replaces the open
   * workspace (`openWorkspace`), manifest files are imported
   * (`openManifests`), each with the MatchClaim tables picked beside it.
   */
  async #openPicked(picked: readonly Opened[]): Promise<void> {
    if (picked.length === 0) return;
    if (picked.some(({ name }) => isWorkspaceFile(name))) await this.#openWorkspace(picked);
    else if (picked.some(({ name }) => !isMatchClaimTable(name))) await this.#openManifests(picked);
    else
      this.#options.post(
        "warning",
        "No workspace or manifest was picked: a MatchClaim table opens with one of them.",
      );
  }

  /**
   * Replace the open workspace (`mayReplace`) by the workspace file among
   * `picked`, then ask for the folders its blocks name (`askMissingFolders`).
   */
  async #openWorkspace(picked: readonly Opened[]): Promise<void> {
    if (!(await this.#mayReplace())) return;
    const refusal = await this.#session.openPicked(picked);
    if (refusal !== null) {
      const name = picked.find((opened) => isWorkspaceFile(opened.name))?.name ?? "The file";
      this.#options.post(
        "error",
        `${name} is not a workspace file TimeLineEditor can open.`,
        refusal.problems,
      );
      return;
    }
    await this.#askMissingFolders();
  }

  /**
   * Import the manifest files among `picked`, each a file given alone
   * (`scan`), so a manifest the workspace holds already is refused as in a
   * folder: into an empty workspace at once; otherwise the viewer is asked
   * whether to add them to the open workspace or to open them in a new,
   * empty one, before which the open workspace, if unsaved, is saved (the
   * save dialog, then each changed MatchClaim table's); a save not made keeps
   * it open and imports nothing. The MatchClaim tables picked beside them are
   * read as the new blocks' (`readTables`).
   */
  async #openManifests(picked: readonly Opened[]): Promise<void> {
    if (this.#canvas === undefined) return;
    const manifests = picked.filter(({ name }) => !isMatchClaimTable(name));
    if (!(await this.#mayAdd(manifests.map(({ name }) => name)))) return;
    const choice = await this.#session.importer.scan(
      [],
      manifests.map(({ file }) => file),
    );
    const blocks = await this.#session.importer.importChosen(
      choice,
      new Set(choice.loose),
      this.#canvas,
      this.#options.metrics,
    );
    await this.#session.tableLoader.readTables(picked, blocks);
  }

  /**
   * Let the viewer choose what to import of `choice` in the import dialog
   * and import it (`importChosen`), passing over what the workspace holds
   * already, as the dialog shows; `where` names what was scanned where it
   * holds no manifest. The new blocks.
   */
  async #importFrom(choice: ImportChoice, where: string): Promise<readonly string[]> {
    if (this.#canvas === undefined) return [];
    if (choice.packages.length === 0 && choice.loose.length === 0 && choice.problems.length === 0) {
      this.#options.post("warning", `No manifest was found in ${where}.`);
      return [];
    }
    const checked = await this.#options.chooseImports(choice);
    if (checked === null || this.#canvas === undefined) return [];
    return this.#session.importer.importChosen(
      withoutOpen(choice),
      checked,
      this.#canvas,
      this.#options.metrics,
    );
  }

  /** Let the viewer choose a folder in the system's folder dialog and import from it (`importFrom`). */
  async openFolder(): Promise<void> {
    try {
      const source = await this.#session.folders.chooseFolder();
      if (source !== null)
        await this.#importFrom(await this.#session.importer.scan([source], []), source.name);
    } catch (error) {
      this.#options.post("error", `The folder could not be opened: ${messageOf(error)}`);
    }
  }

  /**
   * Open what was dropped on the editor (`fromDroppedEntries`): a workspace
   * file among the files as Open… opens it (`openPicked`); otherwise the
   * folders, the zip files and the manifest files, all in one scan, in one
   * import dialog (`importFrom`), the MatchClaim tables dropped with them
   * read as the new blocks' (`readTables`).
   */
  async openDropped(items: DataTransferItemList): Promise<void> {
    try {
      const { sources, files } = await fromDroppedEntries(items);
      const picked = files.map((file) => ({ name: file.name, file, handle: null }));
      const manifests = files.filter(({ name }) => !isMatchClaimTable(name));
      if (
        picked.some(({ name }) => isWorkspaceFile(name)) ||
        sources.length + manifests.length === 0
      ) {
        await this.#openPicked(picked);
        return;
      }
      const where = [...sources.map(({ name }) => name), ...manifests.map(({ name }) => name)];
      const blocks = await this.#importFrom(
        await this.#session.importer.scan(sources, manifests),
        where.join(", "),
      );
      await this.#session.tableLoader.readTables(picked, blocks);
    } catch (error) {
      this.#options.post("error", `What was dropped could not be opened: ${messageOf(error)}`);
    }
  }

  /**
   * Ask, folder after folder, for every folder the open workspace's blocks
   * name that is not granted (`missingFolders`), once: chosen in the
   * system's folder dialog, or given as the zip file packing it, it is
   * granted under the name asked for, whatever its own; "Not now" asks no
   * more.
   */
  async #askMissingFolders(): Promise<void> {
    for (const name of this.#session.folders.missingFolders()) {
      const question =
        name === ""
          ? "Choose the folder this workspace was saved in."
          : `The manifests of this workspace lie in the folder ${name}. Choose it.`;
      const answer = await this.#options.ask(
        question,
        ["Choose folder…", "Choose zip file…", "Not now"],
        "Choose folder…",
      );
      if (answer !== "Choose folder…" && answer !== "Choose zip file…") return;
      try {
        const source =
          answer === "Choose folder…"
            ? await this.#session.folders.chooseFolder()
            : await this.#session.folders.chooseZip();
        if (source === null) return;
        this.#session.folders.grant(source, name);
      } catch (error) {
        this.#options.post("error", `The folder could not be opened: ${messageOf(error)}`);
        return;
      }
    }
  }

  /**
   * Open what `tilie PATH` asked for in the server's folder, named `folder`
   * (`openServerPath`, which grants that folder), into the workspace as it
   * stands once the autosave's restore question is settled: a workspace file
   * replaces the open workspace (`mayReplace`), saved back there, then the
   * folders its blocks name beyond the server's are asked for; a manifest is
   * imported as Open… imports one (`mayAdd`); the folder itself or a
   * `package.yaml` goes to the import dialog (`importFrom`).
   */
  async openAtStart({ folder, open }: Opening): Promise<void> {
    const path = open ?? "";
    try {
      if (isWorkspaceFile(path)) {
        if (!(await this.#mayReplace())) return;
        const opened = await this.#session.openServerPath(path, folder);
        if (opened.kind !== "workspace") return;
        if (opened.refusal === null) await this.#askMissingFolders();
        else
          this.#options.post(
            "error",
            `${path} is not a workspace file TimeLineEditor can open.`,
            opened.refusal.problems,
          );
        return;
      }
      const name = path.split("/").at(-1) ?? path;
      const whole = path === "" || name === "package.yaml";
      if (!whole && !(await this.#mayAdd([name]))) return;
      const opened = await this.#session.openServerPath(path, folder);
      if (opened.kind !== "folder" || this.#canvas === undefined) return;
      const { choice } = opened;
      if (whole) {
        await this.#importFrom(choice, path === "" ? folder : path);
      } else if (choice.loose.length === 0) {
        this.#options.post("warning", `No manifest was found at ${path}.`);
      } else {
        await this.#session.importer.importChosen(
          choice,
          new Set(choice.loose),
          this.#canvas,
          this.#options.metrics,
        );
      }
    } catch (error) {
      this.#options.post(
        "error",
        `${path === "" ? folder : path} could not be opened: ${messageOf(error)}`,
      );
    }
  }

  /**
   * Whether the manifests `names` are to be imported: at once into an empty
   * workspace; otherwise the viewer is asked whether to add them to the open
   * workspace or to open them in a new, empty one, before which the open
   * workspace, if unsaved, is saved; a save not made keeps it open and
   * imports nothing.
   */
  async #mayAdd(names: readonly string[]): Promise<boolean> {
    if (Object.keys(this.#session.store.view.blocks).length === 0) return true;
    const them = names.length === 1 ? "it" : "them";
    const answer = await this.#options.ask(
      `Add ${names.join(", ")} to the open workspace, or open ${them} in a new, empty workspace?`,
      ["Add", "New workspace", "Cancel"],
      "Add",
    );
    if (answer !== "Add" && answer !== "New workspace") return false;
    if (answer === "New workspace") {
      if (this.#session.unsaved() !== null && !(await this.#session.saveUnsaved())) return false;
      this.#session.replace(emptyWorkspace(), UNTITLED, null, true);
    }
    return true;
  }
}
