<script lang="ts">
/**
 * The TimeLineEditor: header, canvas, inspector and dialogs, for one
 * workspace. It styles only its own root, takes keys only inside its root
 * unless `shortcuts` is `"window"`, names every DOM id per instance, and
 * reaches outside itself only through its options: the server it asks, the
 * storage it keeps the autosave, the drawer's state, the user and the type
 * profiles in, the lookups it may make, and the callbacks. It holds the one
 * user of the editor (the journal's author, who states in the Metadata tab)
 * and its type profiles, and gives the user, the profiles and the lookup to
 * every part through context.
 */
import type {
  LivePlacement,
  ResizeMode,
  TransientCommand,
  Viewport,
} from "@timetoalign/tilie-arranger";
import { Canvas, isTextInput, KEYS, Pane, selectionOf, within } from "@timetoalign/tilie-arranger";
import type { Health, Server } from "@timetoalign/tilie-client";
import { connect } from "@timetoalign/tilie-client";
import type { Address, FlowReading, LoadError, Problem, Store } from "@timetoalign/tilie-core";
import { emptyWorkspace, isCommandError, readAddress, sameView } from "@timetoalign/tilie-core";
import { fontMetrics } from "@timetoalign/timetoshare";
import type { Snippet } from "svelte";
import { onMount, tick, untrack } from "svelte";
import { on } from "svelte/events";
import AboutDialog from "./AboutDialog.svelte";
import { NOTICES_FILE } from "./attributions.ts";
import type { Autosaving } from "./autosaving.ts";
import { startAutosave } from "./autosaving.ts";
import ConfirmDialog, { type Ask, provideAsk } from "./ConfirmDialog.svelte";
import { DrawerState, provideDrawer } from "./drawer.svelte.ts";
import ExportDialog from "./ExportDialog.svelte";
import { editMenuItems } from "./editMenu.ts";
import type { Example } from "./examples.ts";
import { EXAMPLES } from "./examples.ts";
import type { MenuItem } from "./FileMenu.svelte";
import FileMenu from "./FileMenu.svelte";
import type { Opened } from "./files.ts";
import { isMatchClaimTable, isWorkspaceFile, OPENABLE_FILE, openFiles, UNTITLED } from "./files.ts";
import { flowServerOf } from "./flowServer.ts";
import ImportDialog, { withoutOpen } from "./ImportDialog.svelte";
import InspectorDrawer from "./InspectorDrawer.svelte";
import type { ImportChoice } from "./importer.svelte.ts";
import { readingOf } from "./inspector/flow.ts";
import { blockIndexes, matchInputs, pinnedMatchStampOf } from "./inspector/matchstamps.ts";
import { askDeletion } from "./inspector/properties.ts";
import { createLookup, NO_LOOKUP, provideLookup } from "./lookup/index.ts";
import MessageBar from "./MessageBar.svelte";
import { PACKAGES_NEED_A_SERVER } from "./matchClaims.svelte.ts";
import { measureMapsOf } from "./measureMaps.ts";
import { type MessageLevel, Messages, messageOf, providePost } from "./messages.svelte.ts";
import type { TimeLineEditorOptions } from "./options.ts";
import type { PackageServer } from "./packageExporter.svelte.ts";
import type { Opening } from "./page.ts";
import { providePane } from "./pane.ts";
import { Picking, providePicking } from "./pick.svelte.ts";
import ProfilesDialog from "./profiles/ProfilesDialog.svelte";
import { ProfilesState, provideProfiles } from "./profiles/profiles.svelte.ts";
import ShortcutsDialog from "./ShortcutsDialog.svelte";
import { ServerWarnings } from "./serverWarnings.ts";
import type { ShortcutName } from "./shortcuts.ts";
import { editorShortcuts, MAC, SHORTCUT_NAMES, shortcutGroups } from "./shortcuts.ts";
import { fromDroppedEntries } from "./sources.ts";
import TablesDialog from "./TablesDialog.svelte";
import type { TestHook } from "./testHook.ts";
import { bandsOf, boxesOf, installTestHook, TEST_HOOK } from "./testHook.ts";
import { provideTransient } from "./transient.ts";
import UserDialog from "./UserDialog.svelte";
import { provideUser, UserState } from "./user.svelte.ts";
import WorkspaceTitle from "./WorkspaceTitle.svelte";
import type { SessionFiles } from "./workspaceSession.svelte.ts";
import { WorkspaceRefusedError, WorkspaceSession } from "./workspaceSession.svelte.ts";

type Props = TimeLineEditorOptions & {
  /** Install the test hook and the fixture menu; only a build carrying them has them. */
  readonly testHook?: boolean;
  /** Show the Examples menu. */
  readonly examples?: boolean;
  /**
   * The title the header shows: the page's own heading where the editor is
   * the page; without one, the editor's name as plain text, so a host page
   * keeps its own headings.
   */
  readonly title?: Snippet;
  /**
   * What the page was asked to open in the server's folder (`tilie PATH`),
   * opened once the server answered its health check offering its files.
   */
  readonly opening?: Opening | null;
};

let {
  workspace,
  server = null,
  storage = null,
  shortcuts = "editor",
  autofocus = false,
  noticesUrl = NOTICES_FILE,
  lookup = true,
  onchange,
  onselect,
  testHook = false,
  examples = false,
  title,
  opening = null,
}: Props = $props();

/** How long a change waits for a later one before the autosave writes it. */
const AUTOSAVE_DELAY_MS = 1000;

let root: HTMLElement | undefined = $state();
let arranger: HTMLElement | undefined = $state();
let canvas: ReturnType<typeof Canvas> | undefined = $state();
let confirm: ReturnType<typeof ConfirmDialog> | undefined = $state();
let tablesDialog: ReturnType<typeof TablesDialog> | undefined = $state();
let importDialog: ReturnType<typeof ImportDialog> | undefined = $state();
let exportDialog: ReturnType<typeof ExportDialog> | undefined = $state();
let about: ReturnType<typeof AboutDialog> | undefined = $state();
let userDialog: ReturnType<typeof UserDialog> | undefined = $state();
let profilesDialog: ReturnType<typeof ProfilesDialog> | undefined = $state();
let shortcutsDialog: ReturnType<typeof ShortcutsDialog> | undefined = $state();

// --- Messages ---------------------------------------------------------------

const messages = new Messages();

/** Show a message in the message bar, the editor's one place for them; editing goes on. */
function post(
  level: MessageLevel,
  text: string,
  problems: readonly Problem[] = [],
  details: readonly string[] = [],
): void {
  messages.post(level, text, problems, details);
}

// Every component below posts its messages through this one function.
providePost(post);

/** What a control below shows on the canvas before committing it (the wedge rotation's drag). */
let transient: TransientCommand | null = $state.raw(null);
provideTransient((shown) => (transient = shown));

/**
 * The canvas's pane, which the canvas measures: every drawing the editor reads
 * beside the canvas (the inspector's, an import's place) is drawn at it, and
 * with the user's reading of flow control for its block (`readingOf`: the
 * user's belief where recorded, else the block's belief filter).
 */
const pane: Pane = new Pane((block): FlowReading => readingOf(session.live.view, block, user.user));
providePane(pane);

// --- The user, the type profiles and the lookup ---------------------------------

/** The one user: the viewer's own, read from storage once, at mount; never written to the workspace. */
const user = new UserState(
  untrack(() => storage?.userKey ?? null),
  post,
);

/** Ask for the user's name and iD; a saved answer becomes the user and the open store's author. */
async function askUser(): Promise<void> {
  const answer = (await userDialog?.ask(user.user)) ?? null;
  if (answer === null) return;
  user.set(answer);
  session.store.setAuthor(answer.name);
}

provideUser({ state: user, ask: askUser });

/** The viewer's type profiles and lookup services, kept only where the host's storage options say. */
const profiles = new ProfilesState(
  untrack(() => storage?.profilesKey ?? null),
  post,
);
provideProfiles(profiles);

// Lookups leave the browser only where the host allows them; the services are the profiles' own.
provideLookup(
  untrack(() =>
    lookup
      ? createLookup({ server: server ?? null, services: () => profiles.profiles.services })
      : NO_LOOKUP,
  ),
);

/** A panel's question for an element on the canvas, which the canvas answers while it is asked. */
const picking = new Picking();
providePicking(picking);

/** A question asked in the confirm dialog: the answer chosen, `null` when dismissed. */
const ask: Ask = async (text, choices, focused, options) =>
  (await confirm?.ask(text, choices, focused, options)) ?? null;
provideAsk(ask);

// --- The workspace ----------------------------------------------------------

/** The server's warnings, each reported once this session. */
const serverWarnings = new ServerWarnings(post);
const client = untrack(() =>
  server === null
    ? null
    : connect({ ...server, warned: (warnings, action) => serverWarnings.report(warnings, action) }),
);

/**
 * The server's health, kept for the About pane, the MatchClaim tables (the
 * server computes once it answered) and `serverFiles`; `null` until it answers.
 */
let health = $state.raw<Health | null>(null);

/**
 * The server's file routes, once it answered its health check without
 * saying `files: false` (an answer that does not name `files` offers them):
 * a workspace opened from the server's folder is saved back through them.
 */
const serverFiles: SessionFiles | null = $derived(
  client === null || health === null || health.files === false ? null : client,
);

/** The server's package route, once it answered its health check: Export package… composes through it. */
const packageServer: PackageServer | null = $derived(
  client === null || health === null ? null : client,
);

/**
 * The inspector drawer's state, this editor's own, made before the session
 * whose callbacks reach it. The tab it first shows follows the editors open
 * when the drawer first reads its pick, after the workspace below is open.
 */
const drawer = new DrawerState({
  live: () => session.live,
  indexesOf: (block) => indexesOf(block),
  knotsOf: (manifest) => canvas?.knotsOf(manifest),
  storageKey: () => storage?.inspectorKey ?? null,
  pane,
});
provideDrawer(drawer);

const session = new WorkspaceSession({
  author: () => user.name,
  post,
  matchClaims: client,
  askTables: (request) => tablesDialog?.ask(request) ?? Promise.resolve(null),
  // Read when matches are asked for, after the health check below was started:
  // the tables read through the server once it answered.
  computes: () => health !== null,
  healthFailure: () => (offline === "" ? null : offline),
  files: () => serverFiles,
  packages: () => packageServer,
  pane,
  matchesShown: () => matchesShown,
  // Never take the focus from the host page: only the page asks for it, or
  // a viewer already working in the editor.
  replaced: () => {
    if (autofocus || within(root, document.activeElement)) canvas?.focus();
  },
  selected: (selection) => {
    onselect?.(selection);
    drawer.selected(selection);
  },
});

// The viewer's own state: never written to the workspace.
/** The placement a drag or resize on the canvas shows before release, for the inspector. */
let placement: LivePlacement | null = $state.raw(null);
let locked = $state(false);
let mode: ResizeMode = $state("scale");
let viewport: Viewport = $state.raw({ x: 0, y: 0, zoom: 1 });

/** The store the editing path was last followed in, and how many editors were open then. */
let followed: Store = session.store;
let depth = followed.editing.length;

/**
 * Open the drawer when the first editor opens (the viewer may close it
 * again while editing), tell it of every editor entered (a children or
 * flow-control editor shows the selection tab, `editorEntered`), and after one
 * closes give the focus back to the arranger when it was on a control that
 * went with the editor. The session keeps the selection to what the
 * innermost editor holds.
 */
function followEditing(): void {
  const current = session.store;
  if (current !== followed) {
    followed = current;
    depth = current.editing.length;
    return;
  }
  const count = current.editing.length;
  if (count > 0 && depth === 0 && !drawer.open) drawer.setOpen(true);
  const innermost = current.editing.at(-1);
  if (count > depth && innermost !== undefined) void drawer.editorEntered(innermost.kind);
  if (count < depth) {
    void tick().then(() => {
      if (document.activeElement === null || document.activeElement === document.body) {
        canvas?.focus();
      }
    });
  }
  depth = count;
}

session.listen(followEditing);
session.listen(() =>
  onchange?.({
    fileName: session.fileName,
    dirty: !sameView(session.store.view, session.savedView),
  }),
);

const initial = untrack(() => workspace);
if (initial !== undefined) {
  const refusal = session.open(initial);
  if (refusal !== null) post("error", "The workspace could not be opened.", refusal.problems);
}

// --- Files ------------------------------------------------------------------

/**
 * Whether the open workspace, and with it the MatchClaim tables held for
 * it, may be replaced: nothing is unsaved (the workspace, a table a belief
 * changed), or the viewer saves all of it (and every save is made) or
 * discards it. One question for New, Open and a workspace example (or
 * fixture).
 */
async function mayReplace(): Promise<boolean> {
  const question = session.unsaved();
  if (question === null) return true;
  const answer = await confirm?.ask(question, ["Save", "Discard", "Cancel"], "Cancel", {
    destructive: "Discard",
  });
  if (answer === "Discard") return true;
  if (answer !== "Save") return false;
  return session.saveUnsaved();
}

async function newWorkspace(): Promise<void> {
  if (await mayReplace()) session.replace(emptyWorkspace(), UNTITLED, null, true);
}

/**
 * Open `example`: a manifest is imported as one more block, as Import adds
 * a file; a workspace replaces the open one (`mayReplace`), opened as saved
 * under no file.
 */
async function openExample(example: Example): Promise<void> {
  if (example.kind === "manifest") {
    if (canvas !== undefined) await session.importer.importExample(example, canvas, fontMetrics);
    return;
  }
  if (!(await mayReplace())) return;
  try {
    const refusal = session.open(await example.text(), UNTITLED);
    if (refusal !== null)
      post("error", `The example ${example.label} could not be opened.`, refusal.problems);
  } catch (error) {
    post("error", `The example ${example.label} could not be opened: ${messageOf(error)}`);
  }
}

/** Open the files the viewer picks (`openPicked`). */
async function openFromFile(): Promise<void> {
  try {
    await openPicked(await openFiles(OPENABLE_FILE, true));
  } catch (error) {
    post("error", `The file could not be opened: ${messageOf(error)}`);
  }
}

/**
 * Open the files `picked` (or dropped): a workspace file replaces the open
 * workspace (`openWorkspace`), manifest files are imported
 * (`openManifests`), each with the MatchClaim tables picked beside it.
 */
async function openPicked(picked: readonly Opened[]): Promise<void> {
  if (picked.length === 0) return;
  if (picked.some(({ name }) => isWorkspaceFile(name))) await openWorkspace(picked);
  else if (picked.some(({ name }) => !isMatchClaimTable(name))) await openManifests(picked);
  else
    post(
      "warning",
      "No workspace or manifest was picked: a MatchClaim table opens with one of them.",
    );
}

/**
 * Replace the open workspace (`mayReplace`) by the workspace file among
 * `picked`, then ask for the folders its blocks name (`askMissingFolders`).
 */
async function openWorkspace(picked: readonly Opened[]): Promise<void> {
  if (!(await mayReplace())) return;
  const refusal = await session.openPicked(picked);
  if (refusal !== null) {
    const name = picked.find((opened) => isWorkspaceFile(opened.name))?.name ?? "The file";
    post("error", `${name} is not a workspace file TimeLineEditor can open.`, refusal.problems);
    return;
  }
  await askMissingFolders();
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
async function openManifests(picked: readonly Opened[]): Promise<void> {
  if (canvas === undefined) return;
  const manifests = picked.filter(({ name }) => !isMatchClaimTable(name));
  if (!(await mayAdd(manifests.map(({ name }) => name)))) return;
  const choice = await session.importer.scan(
    [],
    manifests.map(({ file }) => file),
  );
  const blocks = await session.importer.importChosen(
    choice,
    new Set(choice.loose),
    canvas,
    fontMetrics,
  );
  await session.tableLoader.readTables(picked, blocks);
}

/**
 * Let the viewer choose what to import of `choice` in the import dialog
 * and import it (`importChosen`), passing over what the workspace holds
 * already, as the dialog shows; `where` names what was scanned where it
 * holds no manifest. The new blocks.
 */
async function importFrom(choice: ImportChoice, where: string): Promise<readonly string[]> {
  if (canvas === undefined) return [];
  if (choice.packages.length === 0 && choice.loose.length === 0 && choice.problems.length === 0) {
    post("warning", `No manifest was found in ${where}.`);
    return [];
  }
  const checked = (await importDialog?.ask(choice)) ?? null;
  if (checked === null || canvas === undefined) return [];
  return session.importer.importChosen(withoutOpen(choice), checked, canvas, fontMetrics);
}

/** Let the viewer choose a folder in the system's folder dialog and import from it (`importFrom`). */
async function openFolder(): Promise<void> {
  try {
    const source = await session.folders.chooseFolder();
    if (source !== null) await importFrom(await session.importer.scan([source], []), source.name);
  } catch (error) {
    post("error", `The folder could not be opened: ${messageOf(error)}`);
  }
}

/**
 * Open what was dropped on the editor (`fromDroppedEntries`): a workspace
 * file among the files as Open… opens it (`openPicked`); otherwise the
 * folders, the zip files and the manifest files, all in one scan, in one
 * import dialog (`importFrom`), the MatchClaim tables dropped with them
 * read as the new blocks' (`readTables`).
 */
async function openDropped(items: DataTransferItemList): Promise<void> {
  try {
    const { sources, files } = await fromDroppedEntries(items);
    const picked = files.map((file) => ({ name: file.name, file, handle: null }));
    const manifests = files.filter(({ name }) => !isMatchClaimTable(name));
    if (
      picked.some(({ name }) => isWorkspaceFile(name)) ||
      sources.length + manifests.length === 0
    ) {
      await openPicked(picked);
      return;
    }
    const where = [...sources.map(({ name }) => name), ...manifests.map(({ name }) => name)];
    const blocks = await importFrom(
      await session.importer.scan(sources, manifests),
      where.join(", "),
    );
    await session.tableLoader.readTables(picked, blocks);
  } catch (error) {
    post("error", `What was dropped could not be opened: ${messageOf(error)}`);
  }
}

/**
 * Ask, folder after folder, for every folder the open workspace's blocks
 * name that is not granted (`missingFolders`), once: chosen in the
 * system's folder dialog, or given as the zip file packing it, it is
 * granted under the name asked for, whatever its own; "Not now" asks no
 * more.
 */
async function askMissingFolders(): Promise<void> {
  for (const name of session.folders.missingFolders()) {
    const question =
      name === ""
        ? "Choose the folder this workspace was saved in."
        : `The manifests of this workspace lie in the folder ${name}. Choose it.`;
    const answer = await confirm?.ask(
      question,
      ["Choose folder…", "Choose zip file…", "Not now"],
      "Choose folder…",
    );
    if (answer !== "Choose folder…" && answer !== "Choose zip file…") return;
    try {
      const source =
        answer === "Choose folder…"
          ? await session.folders.chooseFolder()
          : await session.folders.chooseZip();
      if (source === null) return;
      session.folders.grant(source, name);
    } catch (error) {
      post("error", `The folder could not be opened: ${messageOf(error)}`);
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
async function openAtStart({ folder, open }: Opening): Promise<void> {
  const path = open ?? "";
  try {
    if (isWorkspaceFile(path)) {
      if (!(await mayReplace())) return;
      const opened = await session.openServerPath(path, folder);
      if (opened.kind !== "workspace") return;
      if (opened.refusal === null) await askMissingFolders();
      else
        post(
          "error",
          `${path} is not a workspace file TimeLineEditor can open.`,
          opened.refusal.problems,
        );
      return;
    }
    const name = path.split("/").at(-1) ?? path;
    const whole = path === "" || name === "package.yaml";
    if (!whole && !(await mayAdd([name]))) return;
    const opened = await session.openServerPath(path, folder);
    if (opened.kind !== "folder" || canvas === undefined) return;
    const { choice } = opened;
    if (whole) {
      await importFrom(choice, path === "" ? folder : path);
    } else if (choice.loose.length === 0) {
      post("warning", `No manifest was found at ${path}.`);
    } else {
      await session.importer.importChosen(choice, new Set(choice.loose), canvas, fontMetrics);
    }
  } catch (error) {
    post("error", `${path === "" ? folder : path} could not be opened: ${messageOf(error)}`);
  }
}

/**
 * Whether the manifests `names` are to be imported: at once into an empty
 * workspace; otherwise the viewer is asked whether to add them to the open
 * workspace or to open them in a new, empty one, before which the open
 * workspace, if unsaved, is saved; a save not made keeps it open and
 * imports nothing.
 */
async function mayAdd(names: readonly string[]): Promise<boolean> {
  if (Object.keys(session.store.view.blocks).length === 0) return true;
  const them = names.length === 1 ? "it" : "them";
  const answer = await confirm?.ask(
    `Add ${names.join(", ")} to the open workspace, or open ${them} in a new, empty workspace?`,
    ["Add", "New workspace", "Cancel"],
    "Add",
  );
  if (answer !== "Add" && answer !== "New workspace") return false;
  if (answer === "New workspace") {
    if (session.unsaved() !== null && !(await session.saveUnsaved())) return false;
    session.replace(emptyWorkspace(), UNTITLED, null, true);
  }
  return true;
}

// --- Shortcuts --------------------------------------------------------------

/** The editor's shortcuts (`editorShortcuts`), labelled for this platform. */
const SHORTCUTS = editorShortcuts(MAC);

/** What each shortcut does. */
const ACTIONS: Readonly<Record<ShortcutName, () => void>> = {
  open: () => void openFromFile(),
  save: () => void session.save(false),
  saveAs: () => void session.save(true),
  undo: () => session.step(true),
  redo: () => session.step(false),
};

/** The list of shortcuts: the editor's and the canvas's keys, by group. */
const SHORTCUT_GROUPS = shortcutGroups(SHORTCUTS, KEYS, MAC);

/** Whether `event` presses one of the combinations of `keys`, exactly these modifiers held. */
function presses(keys: string, event: KeyboardEvent): boolean {
  return keys.split(" ").some((combination) => {
    const parts = combination.split("+");
    return (
      event.key.toLowerCase() === parts.at(-1)?.toLowerCase() &&
      event.ctrlKey === parts.includes("Control") &&
      event.metaKey === parts.includes("Meta") &&
      event.shiftKey === parts.includes("Shift") &&
      event.altKey === parts.includes("Alt")
    );
  });
}

/**
 * The shortcuts, wherever the focus is in their scope outside a dialog:
 * open, save and save as (the browser's own actions prevented), and undo
 * and redo except in a text field, where the browser's own undo applies.
 */
function onkeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented) return;
  if (event.target instanceof Element && event.target.closest("dialog") !== null) return;
  const name = SHORTCUT_NAMES.find((each) => presses(SHORTCUTS[each].keys, event));
  if (name === undefined || (!SHORTCUTS[name].inText && isTextInput(event.target))) return;
  event.preventDefault();
  ACTIONS[name]();
}

/** Listen for the shortcuts on the editor's root, or on the window when the page asks. */
function listenKeys(element: HTMLElement): () => void {
  return shortcuts === "window"
    ? on(window, "keydown", onkeydown)
    : on(element, "keydown", onkeydown);
}

/** Whether files are dragged over the editor: the drop target shows while they are. */
let dragging = $state(false);
/** How many of the editor's elements the drag entered and has not left; not state. */
let entered = 0;

/** Whether `event` drags files (the system's files, folders and zips), the only drag the editor takes. */
function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes("Files") ?? false;
}

/**
 * Take files dropped anywhere on the editor (`openDropped`), showing the
 * drop target while they are dragged over it; every other drag is left to
 * the page.
 */
function listenDrops(element: HTMLElement): () => void {
  const stops = [
    on(element, "dragenter", (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      entered += 1;
      dragging = true;
    }),
    on(element, "dragover", (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = "copy";
    }),
    on(element, "dragleave", (event) => {
      if (!carriesFiles(event)) return;
      entered = Math.max(0, entered - 1);
      if (entered === 0) dragging = false;
    }),
    on(element, "drop", (event) => {
      if (!carriesFiles(event) || event.dataTransfer === null) return;
      event.preventDefault();
      entered = 0;
      dragging = false;
      void openDropped(event.dataTransfer.items);
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

/**
 * A click outside the canvas's area goes to the drawer, which clears a
 * pinned timestamp unless the click lies in the inspector's tabs or the
 * shown panel; the canvas pins and clears on its own clicks.
 */
function listenClicks(element: HTMLElement): () => void {
  return on(element, "click", (event) => {
    if (!within(arranger, event.target)) drawer.clickedAt(event.target);
  });
}

const fileItems: readonly MenuItem[] = $derived([
  { label: "New workspace", run: newWorkspace },
  { label: "Open…", shortcut: SHORTCUTS.open.label, keys: SHORTCUTS.open.keys, run: ACTIONS.open },
  { label: "Open folder…", run: () => void openFolder() },
  {
    label: "Save",
    shortcut: SHORTCUTS.save.label,
    keys: SHORTCUTS.save.keys,
    run: ACTIONS.save,
  },
  {
    label: "Save as…",
    shortcut: SHORTCUTS.saveAs.label,
    keys: SHORTCUTS.saveAs.keys,
    run: ACTIONS.saveAs,
  },
  {
    label: "Import manifest…",
    run: () => {
      if (canvas !== undefined) void session.importer.importManifest(canvas, fontMetrics);
    },
  },
  {
    label: "Export manifest…",
    disabled: session.exporter.exportable === null,
    run: () => session.exporter.exportManifest(),
  },
  {
    label: "Export package…",
    disabled: packageServer === null || Object.keys(session.live.view.blocks).length === 0,
    ...(packageServer === null ? { hint: PACKAGES_NEED_A_SERVER } : {}),
    run: () => void exportPackage(),
  },
  { label: "Your name…", run: () => void askUser() },
  { label: "Type profiles…", run: () => profilesDialog?.open() },
]);

/**
 * The Edit menu's items, read again after every command, undo and redo: each
 * of the live store's members read here is tracked, and `live` is made anew
 * when the store is replaced.
 */
const editItems: readonly MenuItem[] = $derived.by(() => {
  const { live } = session;
  const editing = live.editing.length > 0;
  const { canUndo, canRedo } = live;
  return editMenuItems({ canUndo, canRedo, editing }, SHORTCUTS.undo, SHORTCUTS.redo, {
    step: (back) => session.step(back),
    showShortcuts: () => void shortcutsDialog?.open(),
  });
});

/**
 * Export package…: ask whether the whole workspace or the selected blocks,
 * then export them (`PackageExporter.exportPackage`).
 */
async function exportPackage(): Promise<void> {
  const { view } = session.live;
  const scope = await exportDialog?.ask({
    workspace: session.exporter.wantedFileNames(session.exporter.exportedBlocks("workspace")),
    hidden: Object.values(view.blocks).filter((block) => block.hidden === true).length,
    selection: session.exporter.wantedFileNames(session.exporter.exportedBlocks("selection")),
  });
  if (scope !== undefined && scope !== null) await session.exporter.exportPackage(scope);
}

const exampleItems: readonly MenuItem[] = EXAMPLES.map((example) => ({
  label: example.label,
  run: () => void openExample(example),
}));

// --- Matches ------------------------------------------------------------------

/**
 * The anchor indexes of block `block`'s table under its MatchClaim filter,
 * for the user and under the block's manifest's context; `null` without a
 * table. The canvas, the drawer and the Matchstamp tab read this one.
 */
const indexesOf = (block: string) =>
  blockIndexes(session.live.view, block, session.tables.of(block)?.table ?? null, user.statedBy);

/**
 * What the canvas's match overlay draws: for every block holding a
 * MatchClaim table, the potential MatchStamps of that table under the
 * block's filter over that block, and its named MatchStamps compared with
 * the table; nothing without a table.
 */
const matches = $derived(matchInputs(session.live.view, session.tables.blocks, indexesOf));
/** The potential MatchStamp the Matchstamp tab shows, with its block, drawn blue. */
const pinnedMatchStamp = $derived(pinnedMatchStampOf(drawer.shownMatch, indexesOf));

// --- The server and the autosave ---------------------------------------------

/** Why the health check failed, the offline mark's title and hidden text; empty while it has not failed. */
let offline = $state("");

/**
 * Whether Show matches is on, as the canvas last said (`onmatches`): what
 * the health check's answer loads the named tables for. Not state.
 */
let matchesShown = false;

/**
 * Ask the server's health check. With Show matches already on (turned on
 * while it had not answered yet, so nothing was asked or said), its
 * outcome is followed as a press now would be: answered, the named tables
 * are loaded; failed, the message bar says once, as information, that
 * matches need a running server (`TableLoader.loadNamedTables`).
 */
async function checkHealth(calls: Server): Promise<void> {
  try {
    health = await calls.health();
  } catch (error) {
    offline = `The server did not answer the health check (${messageOf(error)}).`;
  }
  if (matchesShown) void session.tableLoader.loadNamedTables();
  const asked = untrack(() => opening);
  if (asked === null || serverFiles === null || unmounted) return;
  // A restore answered after the opening would replace what it opened.
  await autosaving?.settled;
  // Unmounted meanwhile (the autosave's stop settles the question): the session is gone.
  if (unmounted) return;
  void openAtStart(asked);
}

let autosaving: Autosaving | null = null;
/** Set when the editor is unmounted: what the startup was still waiting for opens nothing. */
let unmounted = false;

onMount(() => {
  if (autofocus) canvas?.focus();
  if (storage !== null) {
    autosaving = startAutosave(session, {
      slot: storage.slot,
      serverFolder: opening?.folder ?? null,
      delayMs: AUTOSAVE_DELAY_MS,
      post,
      ask: async (question, answers, focused, options) =>
        (await confirm?.ask(question, answers, focused, options)) ?? null,
    });
  }
  if (client !== null) void checkHealth(client);
  return () => {
    unmounted = true;
    autosaving?.stop();
    session.dispose();
    messages.dispose();
  };
});

// --- What a host calls ------------------------------------------------------

/** The open workspace as Save writes it. */
export function text(): string {
  return session.text();
}

/** Open the workspace file `text` without asking; the reader's refusal, or `null` when it opened. */
export function load(text: string, name: string = UNTITLED): LoadError | null {
  return session.open(text, name);
}

/** The selected addresses. */
export function selection(): Address[] {
  return [...session.selection.values()];
}

/**
 * Select `addresses`, each read at this boundary (core's `readAddress`): an
 * address that is not one is left out, and the message bar names its
 * problem.
 */
export function select(addresses: readonly Address[]): void {
  const problems: Problem[] = [];
  const read: Address[] = [];
  addresses.forEach((value, index) => {
    const address = readAddress(value, ["addresses", index]);
    if (isCommandError(address)) problems.push(address);
    else read.push(address);
  });
  if (problems.length > 0) post("warning", "Some addresses could not be selected.", problems);
  session.selection = selectionOf(read);
}

/** Move the focus to the canvas. */
export function focus(): void {
  canvas?.focus();
}

/** Write the pending autosave now and wait for it; at once without autosave. */
export function flush(): Promise<void> {
  return autosaving?.flush() ?? Promise.resolve();
}

/** Open `text`, throwing the reader's refusal: the test hook's load. */
function loadOrThrow(text: string): void {
  const refusal = load(text);
  if (refusal !== null) throw new WorkspaceRefusedError(refusal.problems);
}

const withTestHook = TEST_HOOK && untrack(() => testHook);

// The build flag is spelled out here rather than read from `TEST_HOOK`, so
// the bundler sees a constant condition and leaves the menu out of a
// production build.
const fixtureMenu =
  import.meta.env.DEV || import.meta.env.VITE_TILIE_TEST_HOOK === "1"
    ? import("./FixtureMenu.svelte")
    : null;

if (withTestHook) {
  /** What the end-to-end tests drive the editor through (`window.__tilie`). */
  const hook: TestHook = {
    load: loadOrThrow,
    store: () => session.store,
    selection,
    select,
    viewport: () => ({ x: viewport.x, y: viewport.y, zoom: viewport.zoom }),
    setViewport(next) {
      canvas?.setViewport(next);
    },
    locked: () => locked,
    mode: () => mode,
    health: () => health,
    text,
    editing: () => [...session.store.editing],
    open: (address) => session.store.open(address),
    done: () => session.store.done(),
    cancel: () => session.store.cancel(),
    bands: (block) => bandsOf(session.store.view, block, pane),
    boxes: (block) => boxesOf(session.store.view, block, pane),
  };
  $effect(() => installTestHook(hook));
}
</script>

<div
  class="editor"
  bind:this={root}
  {@attach listenKeys}
  {@attach listenClicks}
  {@attach listenDrops}
>
  <header>
    {#if title}{@render title()}{:else}<span class="title">TimeLineEditor</span>{/if}
    <FileMenu label="File" items={fileItems} />
    <FileMenu label="Edit" items={editItems} />
    {#if examples}<FileMenu label="Examples" items={exampleItems} />{/if}
    <WorkspaceTitle
      name={session.live.view.name}
      fileName={session.fileName}
      dirty={session.dirty}
      onrename={(name) => session.rename(name)}
    />
    <span class="server" aria-live="polite">
      {#if offline}<span class="offline" title={offline}
          >offline<span class="visually-hidden">: {offline}</span></span
        >{/if}
    </span>
    <span class="spacer"></span>
    {#if withTestHook && fixtureMenu !== null}
      {#await fixtureMenu then { default: FixtureMenu }}<FixtureMenu onopen={openExample} />{/await}
    {/if}
    <button type="button" class="about-button" onclick={() => about?.open()}>About</button>
  </header>

  <main>
    <div class="arranger" bind:this={arranger}>
      <Canvas
        bind:this={canvas}
        live={session.live}
        metrics={fontMetrics}
        {pane}
        bind:selection={session.selection}
        bind:locked
        bind:mode
        bind:viewport
        onlive={(next) => (placement = next)}
        {transient}
        pinned={drawer.shownPin}
        oncoordinatepin={drawer.pinTimestamp}
        measureMaps={client === null ? undefined : measureMapsOf(client)}
        flows={client === null ? undefined : flowServerOf(client)}
        picking={picking.active ? picking.take : null}
        {matches}
        {pinnedMatchStamp}
        onrefuse={(text) => post("info", text)}
        onfail={(text) => post("error", text)}
        confirmDelete={(question) => askDeletion(ask, question)}
        onmatchstamppin={drawer.pinMatchStamp}
        onmatches={(shown) => {
          matchesShown = shown;
          if (shown) void session.tableLoader.loadNamedTables();
        }}
      />
      <MessageBar messages={messages.shown} ondismiss={(id) => messages.dismiss(id)} />
    </div>
    <InspectorDrawer
      selection={session.selection}
      {placement}
      tables={session.tables}
      onselect={(addresses) => (session.selection = selectionOf(addresses))}
      {locked}
    />
  </main>

  <ConfirmDialog bind:this={confirm} />
  <TablesDialog bind:this={tablesDialog} />
  <ImportDialog bind:this={importDialog} />
  <ExportDialog bind:this={exportDialog} />
  <UserDialog bind:this={userDialog} />
  <ProfilesDialog bind:this={profilesDialog} />
  <ShortcutsDialog bind:this={shortcutsDialog} groups={SHORTCUT_GROUPS} />
  <AboutDialog bind:this={about} connected={server !== null} {health} {offline} {noticesUrl} />

  {#if dragging}
    <div class="drop-target" data-testid="drop-target">
      <p>Drop folders, zip files, manifests or a workspace file to open them.</p>
    </div>
  {/if}
</div>

<style>
  /* The whole editor fills the element the host gives it; its parts are sized by its width. */
  .editor {
    /* The editor's tokens, for everything it holds, the canvas and the inspector alike, defined
       here alone. A host page overrides any of them on the editor's element
       (`[data-tilie] > .editor { --tilie-selection: … }`, loaded after `tilie.css`); the canvas
       reads each with its own fallback, for a canvas mounted without the editor. They style the
       editor's own controls only: what the canvas draws takes its colours from the drawing.

       Neutrals: text, muted text (7.0:1 on white), greyed text that stays readable (5.3:1),
       the edges of panels, fields and flags, the tint of a hovered or pressed control, and the
       page behind the panels; white is the face of panels, fields and flags. */
    --tilie-text: #1a1a1a;
    --tilie-text-muted: #595959;
    --tilie-text-greyed: #6b6b6b;
    --tilie-border: #c8c8c8;
    --tilie-tint: #ececec;
    --tilie-background: #fafafa;
    --tilie-surface: #fff;
    /* The edge of an input or a bordered button, which identifies the control: 3.5:1 on the
       surface and 3.3:1 on the background, above the 3:1 a control's boundary needs. */
    --tilie-control-edge: #8a8a8a;
    /* The accent is the selection's colour; text in the accent takes its darker shade, which
       stays readable on white (6.4:1), and a chosen row or item its light tint. */
    --tilie-selection: #0a84ff;
    --tilie-accent-text: #0b57d0;
    --tilie-accent-tint: #e8f2ff;
    /* Red only for errors and destructive actions; green for success; amber for warnings. */
    --tilie-danger: #b00020;
    --tilie-danger-tint: #fdecea;
    --tilie-success: #1e7e34;
    --tilie-warning: #8a6d00;
    --tilie-warning-edge: #c9a227;
    --tilie-warning-tint: #fff8e1;
    /* Three type sizes, and a fourth for the smallest labels of the canvas's chrome. */
    --tilie-font-tiny: 10.5px;
    --tilie-font-small: 12px;
    --tilie-font-body: 0.85rem;
    --tilie-font-large: 16px;
    /* Spacing, radii, and the one focus ring every control shows. */
    --tilie-space-1: 4px;
    --tilie-space-2: 8px;
    --tilie-space-3: 12px;
    --tilie-space-4: 16px;
    --tilie-radius: 3px;
    --tilie-radius-large: 6px;
    --tilie-focus-ring: 2px solid var(--tilie-selection);
    --tilie-focus-offset: 2px;
    /* A menu's or a popup's shadow, and the shade behind a modal dialog. */
    --tilie-shadow: 0 2px 8px rgb(0 0 0 / 15%);
    --tilie-backdrop: rgb(0 0 0 / 25%);
    /* A flag's opaque face covering what lies behind, and its edge. */
    --tilie-flag-background: var(--tilie-surface);
    --tilie-flag-border: var(--tilie-border);
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto 1fr;
    height: 100%;
    font-family: system-ui, sans-serif;
    color: var(--tilie-text);
    background: var(--tilie-background);
    container-type: inline-size;
  }

  /* The one focus ring of every control the editor holds, native or custom, a menu's items
     included; a control drawn where an outer ring would be cut off moves it inside. */
  :where(.editor) :global(:focus-visible) {
    outline: var(--tilie-focus-ring);
    outline-offset: var(--tilie-focus-offset);
  }

  /* The one look of a section's heading in the inspector, whatever its element (a heading, a
     table's caption, a fieldset's legend): sentence case in the body's size, semibold, in the
     text's colour. Each component keeps its own margins. */
  .editor :global(.tilie-section-heading) {
    color: var(--tilie-text);
    font-family: inherit;
    font-size: var(--tilie-font-body);
    font-weight: 600;
    letter-spacing: normal;
    text-transform: none;
  }

  /* A whole number of pixels high, so the canvas below starts on a pixel boundary. */
  header {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: var(--tilie-space-3);
    height: 32px;
    padding: 0 var(--tilie-space-3);
    border-bottom: 1px solid var(--tilie-border);
  }

  /* The editor's name without the page's title: no heading, the host page owns its headings. */
  .title {
    font-size: var(--tilie-font-large);
    font-weight: bold;
  }

  /* Read by assistive technology, not shown: the About pane shows the reason to everyone. */
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .offline {
    font-size: var(--tilie-font-small);
    color: var(--tilie-text-greyed);
  }

  .spacer {
    flex: 1;
  }

  .about-button {
    padding: 0.1rem var(--tilie-space-2);
    border: 1px solid transparent;
    border-radius: var(--tilie-radius);
    background: none;
    font: inherit;
    font-size: var(--tilie-font-body);
    color: inherit;
    cursor: pointer;
  }

  .about-button:hover {
    background: var(--tilie-tint);
  }

  /* Over the whole editor while files are dragged over it; the drag's events pass through it. */
  .drop-target {
    position: absolute;
    inset: 0;
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 3px dashed var(--tilie-selection);
    background: color-mix(in srgb, var(--tilie-selection) 8%, transparent);
    pointer-events: none;
  }

  .drop-target p {
    margin: 0;
    padding: var(--tilie-space-2) var(--tilie-space-4);
    border-radius: var(--tilie-radius);
    background: var(--tilie-surface);
    font-size: var(--tilie-font-large);
  }

  /* The drawer's closed tab is placed against this box's right edge. */
  main {
    position: relative;
    display: flex;
    min-height: 0;
  }

  .arranger {
    position: relative;
    flex: 1;
    min-width: 0;
    background: var(--tilie-surface);
  }
</style>
