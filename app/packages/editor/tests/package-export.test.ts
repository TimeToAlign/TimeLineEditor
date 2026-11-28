/** Exporting a package; the cases are derived in `README.md` ("Exporting a package"). */

import { readFileSync } from "node:fs";
import path from "node:path";
import { selectionOf } from "@timetoalign/tilie-arranger";
import type { PackageHeader } from "@timetoalign/tilie-client";
import { ServerError } from "@timetoalign/tilie-client";
import type { Manifest } from "@timetoalign/tilie-core";
import { DEFAULT_USER, manifestFileOf, saveManifest } from "@timetoalign/tilie-core";
import { fontMetrics } from "@timetoalign/timetoshare";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App.svelte";
import ExportDialog from "../src/ExportDialog.svelte";
import type { MessageLevel } from "../src/messages.svelte.ts";
import { numberedFileNames } from "../src/packageExport.ts";
import type { FolderSource } from "../src/sources.ts";
import type { PackageServer } from "../src/workspaceSession.svelte.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { stubEditor } from "./dom.ts";
import { heldFolder, matchTable, SHARED, sharedFolder, TABLE_MANIFEST_TEXT } from "./matches.ts";
import { fixtureText, flushAutosaves, hook, workspaceOf } from "./support.ts";

/** The posted messages, as [level, text]. */
type Posted = [MessageLevel, string][];

/** What the package route was asked: each request's header and parts. */
interface Asked {
  readonly header: PackageHeader;
  readonly parts: readonly Blob[];
}

/** The zip the stubbed route answers. */
const ZIP = new Uint8Array([0x50, 0x4b]);

/** What the stubbed save picker was asked and written. */
interface Saved {
  readonly offered: string[];
  readonly written: Blob[];
}

let saved: Saved;

beforeEach(() => {
  saved = { offered: [], written: [] };
  vi.stubGlobal(
    "showSaveFilePicker",
    vi.fn(async (options: { suggestedName: string }) => {
      saved.offered.push(options.suggestedName);
      return {
        name: options.suggestedName,
        createWritable: async () => ({
          write: async (data: Blob) => void saved.written.push(data),
          close: async () => undefined,
        }),
      };
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const canvas = {
  visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
  focus: () => undefined,
};

/** A session posting into `posted`, its package route recording into `asked` and answered by `answer`. */
function sessionOf(
  posted: Posted,
  asked: Asked[],
  answer: () => Promise<Blob> = async () => new Blob([ZIP]),
  selected: (readonly unknown[])[] = [],
): WorkspaceSession {
  const server: PackageServer = {
    exportPackage: async (header, parts) => {
      asked.push({ header, parts });
      return answer();
    },
  };
  return new WorkspaceSession({
    post: (level, text) => void posted.push([level, text]),
    author: () => DEFAULT_USER.name,
    packages: () => server,
    selected: (selection) => void selected.push(selection),
  });
}

/** Scan `sources` and `files` and import every manifest, those at `hidden` paths hidden; the new blocks. */
async function imported(
  session: WorkspaceSession,
  sources: readonly FolderSource[],
  files: readonly File[] = [],
  hidden: readonly string[] = [],
): Promise<readonly string[]> {
  const choice = await session.scan(sources, files);
  const all = [...choice.packages.flatMap(({ manifests }) => manifests), ...choice.loose];
  const checked = new Set(all.filter((candidate) => !hidden.includes(candidate.path)));
  return session.importChosen(choice, checked, canvas, fontMetrics);
}

/** The bytes of `blob` as text. */
const textOf = (blob: Blob | undefined) => blob?.text();

/** The fixture `shared`'s file `relative`, as text. */
const sharedText = (relative: string) => readFileSync(path.join(SHARED, relative), "utf8");

/** The bytes of `blob`. */
async function bytesOf(blob: Blob | undefined): Promise<Uint8Array> {
  if (blob === undefined) throw new Error("no part");
  return new Uint8Array(await blob.arrayBuffer());
}

/** The six files of `shared` its package sends, by the part each is in, from `first`. */
function sharedFiles(first: number): Record<string, number> {
  return Object.fromEntries(
    [
      "package.yaml",
      "registry.parquet",
      "tables/MatchClaim/part_a.parquet",
      "tables/Note/part_a.parquet",
      "tables/Note/part_b.parquet",
      "tables/parses.parquet",
    ].map((file, at) => [file, first + at]),
  );
}

/** Expect each source file of `asked` to be the part holding the bytes `read` gives for its path. */
async function expectFiles(
  asked: Asked,
  source: number,
  read: (path: string) => Uint8Array,
): Promise<void> {
  const files = asked.header.sources[source]?.files ?? {};
  for (const [file, part] of Object.entries(files)) {
    expect(await bytesOf(asked.parts[part - 1]), file).toEqual(new Uint8Array(read(file)));
  }
}

/** The manifest of block `block` of `session`. */
function manifestOf(session: WorkspaceSession, block: string): Manifest {
  const found = session.store.view.blocks[block]?.manifest;
  if (found === undefined) throw new Error(`no block ${block}`);
  return found;
}

/** `text` with its `name: null` named `name`. */
function named(text: string, name: string): string {
  const renamed = text.replace(/^name: null$/m, `name: ${name}`);
  if (renamed === text) throw new Error("the text states no name: null");
  return renamed;
}

describe("a whole package", () => {
  it("posts the package's own files, the hidden manifest included", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked);
    const blocks = await imported(session, [sharedFolder()], [], ["handel.tts.yaml"]);
    expect(blocks).toHaveLength(2);
    await session.exportPackage("workspace");
    expect(posted).toEqual([]);
    const [request] = asked;
    if (request === undefined) throw new Error("nothing posted");
    expect(request.header).toEqual({
      name: null,
      manifests: [
        { file: "bach.tts.yaml", text: 1, source: 0, path: "bach.tts.yaml" },
        { file: "handel.tts.yaml", text: 2, source: 0, path: "handel.tts.yaml" },
      ],
      sources: [{ files: sharedFiles(3) }],
    });
    expect(request.parts).toHaveLength(8);
    expect(await textOf(request.parts[0])).toBe(sharedText("bach.tts.yaml"));
    expect(await textOf(request.parts[1])).toBe(sharedText("handel.tts.yaml"));
    await expectFiles(request, 0, (file) => readFileSync(path.join(SHARED, file)));
    expect(saved.offered).toEqual(["untitled.zip"]);
    expect(await bytesOf(saved.written[0])).toEqual(ZIP);
  });

  it("is called by the workspace's name", async () => {
    const asked: Asked[] = [];
    const session = sessionOf([], asked);
    await imported(session, [sharedFolder()]);
    expect(session.rename("My pieces")).toBeNull();
    await session.exportPackage("workspace");
    expect(asked[0]?.header.name).toBe("My pieces");
    expect(saved.offered).toEqual(["My pieces.zip"]);
  });

  it("sends an edited manifest as the editor's YAML of it", async () => {
    const asked: Asked[] = [];
    const session = sessionOf([], asked);
    const [bach = ""] = await imported(session, [sharedFolder()]);
    session.store.dispatch({
      type: "set",
      changes: [{ target: { block: bach }, values: { name: "Bach, edited" } }],
    });
    await session.exportPackage("workspace");
    const file = manifestFileOf(session.store.view.settings, bach);
    const form = { minimal: file.minimal, styling: file.styling, serialization: "yaml" as const };
    expect(await textOf(asked[0]?.parts[0])).toBe(saveManifest(manifestOf(session, bach), form));
    expect(await textOf(asked[0]?.parts[1])).toBe(sharedText("handel.tts.yaml"));
  });

  it("sends a table holding unsaved beliefs in the folder table's place", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked);
    const [bach = "", handel = ""] = await imported(session, [sharedFolder()]);
    const beliefs = new Blob(["beliefs"]);
    const table = matchTable();
    const name = "tables/MatchClaim/";
    session.tables.hold(bach, { name, table, files: [beliefs], changed: true });
    const part = new Blob([readFileSync(path.join(SHARED, name, "part_a.parquet"))]);
    session.tables.hold(handel, { name, table, files: [part], changed: false });
    await session.exportPackage("workspace");
    const [request] = asked;
    if (request === undefined) throw new Error("nothing posted");
    expect(request.header.sources).toEqual([{ files: sharedFiles(3) }]);
    expect(await textOf(request.parts[4])).toBe("beliefs");
    await expectFiles(request, 0, (file) =>
      file === "tables/MatchClaim/part_a.parquet"
        ? new TextEncoder().encode("beliefs")
        : readFileSync(path.join(SHARED, file)),
    );

    session.tables.hold(handel, { name, table, files: [new Blob(["other"])], changed: true });
    await session.exportPackage("workspace");
    expect(asked).toHaveLength(1);
    expect(posted).toEqual([
      [
        "error",
        "The package was not exported: Bach and Handel hold different beliefs not saved yet " +
          "in the MatchClaim table tables/MatchClaim/. Save one of them first.",
      ],
    ]);
  });

  it.each([
    ["first", "bach"],
    ["second", "handel"],
  ] as const)(
    "replaces every part of a shared folder table, the changed block %s",
    async (_, changed) => {
      const posted: Posted = [];
      const asked: Asked[] = [];
      const session = sessionOf(posted, asked);
      const files: Record<string, Blob> = {};
      for (const relative of [
        "package.yaml",
        "bach.tts.yaml",
        "handel.tts.yaml",
        "bach/alignment.csv",
        "registry.parquet",
        "tables/parses.parquet",
        "tables/Note/part_a.parquet",
        "tables/Note/part_b.parquet",
      ]) {
        files[relative] = new Blob([readFileSync(path.join(SHARED, relative))]);
      }
      const part = readFileSync(path.join(SHARED, "tables/MatchClaim/part_a.parquet"));
      for (const name of ["part_a", "part_b", "part_c"]) {
        files[`tables/MatchClaim/${name}.parquet`] = new Blob([part]);
      }
      const [bach = "", handel = ""] = await imported(session, [heldFolder("shared", files)]);
      const name = "tables/MatchClaim/";
      const table = matchTable();
      const beliefs = new Blob(["beliefs"]);
      const unchanged = new Blob([part]);
      session.tables.hold(bach, {
        name,
        table,
        files: [changed === "bach" ? beliefs : unchanged],
        changed: changed === "bach",
      });
      session.tables.hold(handel, {
        name,
        table,
        files: [changed === "handel" ? beliefs : unchanged],
        changed: changed === "handel",
      });
      await session.exportPackage("workspace");
      expect(posted).toEqual([]);
      const [request] = asked;
      if (request === undefined) throw new Error("nothing posted");
      expect(request.header.sources).toEqual([{ files: sharedFiles(3) }]);
      expect(request.parts).toHaveLength(8);
      expect(await textOf(request.parts[4])).toBe("beliefs");
      await expectFiles(request, 0, (file) =>
        file === "tables/MatchClaim/part_a.parquet"
          ? new TextEncoder().encode("beliefs")
          : readFileSync(path.join(SHARED, file)),
      );
    },
  );
});

describe("a selection from two folders", () => {
  it("posts the selected blocks' manifests and each folder's files", async () => {
    const asked: Asked[] = [];
    const selected: (readonly unknown[])[] = [];
    const session = sessionOf([], asked, undefined, selected);
    const tables = path.join(path.dirname(SHARED), "..", "..", "tables", "0.2.0");
    const storyFiles: Record<string, Uint8Array<ArrayBuffer>> = {
      "tables.tts.yaml": new TextEncoder().encode(TABLE_MANIFEST_TEXT),
      "match_claims.parquet": new Uint8Array(
        readFileSync(path.join(tables, "match_claims.parquet")),
      ),
      "registry.parquet": new Uint8Array(readFileSync(path.join(tables, "registry.parquet"))),
    };
    const story = heldFolder(
      "story",
      Object.fromEntries(
        Object.entries(storyFiles).map(([file, bytes]) => [file, new Blob([bytes])]),
      ),
    );
    const [bach = "", handel = ""] = await imported(
      session,
      [sharedFolder()],
      [],
      ["handel.tts.yaml"],
    );
    const [layer = ""] = await imported(session, [story]);
    session.selection = selectionOf([{ block: bach }, { block: layer }]);
    await session.exportPackage("selection");
    const [request] = asked;
    if (request === undefined) throw new Error("nothing posted");
    expect(request.header).toEqual({
      name: null,
      manifests: [
        { file: "bach.tts.yaml", text: 1, source: 0, path: "bach.tts.yaml" },
        { file: "tables.tts.yaml", text: 2, source: 1, path: "tables.tts.yaml" },
      ],
      sources: [
        { files: sharedFiles(3) },
        { files: { "match_claims.parquet": 9, "registry.parquet": 10 } },
      ],
    });
    expect(await textOf(request.parts[0])).toBe(sharedText("bach.tts.yaml"));
    expect(await textOf(request.parts[1])).toBe(TABLE_MANIFEST_TEXT);
    await expectFiles(request, 0, (file) => readFileSync(path.join(SHARED, file)));
    await expectFiles(request, 1, (file) => storyFiles[file] ?? new Uint8Array());
    expect(saved.offered).toEqual(["bach.zip"]);

    selected.length = 0;
    session.selection = selectionOf([{ block: handel }, { block: bach }]);
    expect([...session.selection.values()]).toEqual([{ block: bach }]);
    expect(selected).toEqual([[{ block: bach }]]);
  });
});

describe("a manifest of no folder", () => {
  it("is sent from its text alone where it names no table", async () => {
    const asked: Asked[] = [];
    const session = sessionOf([], asked);
    const [bare = ""] = await imported(session, [], [new File([fixtureText("bare")], "bare.yaml")]);
    await session.exportPackage("workspace");
    expect(asked[0]?.header).toEqual({
      name: null,
      manifests: [{ file: "bundle.tts.yaml", text: 1, source: null, path: null }],
      sources: [],
    });
    const file = manifestFileOf(session.store.view.settings, bare);
    const form = { minimal: file.minimal, styling: file.styling, serialization: "yaml" as const };
    expect(await textOf(asked[0]?.parts[0])).toBe(saveManifest(manifestOf(session, bare), form));
  });

  it("refuses the export where it names a table", async () => {
    const posted: Posted = [];
    const asked: Asked[] = [];
    const session = sessionOf(posted, asked);
    const layerIt = TABLE_MANIFEST_TEXT.replace(/^timelines:/m, "name: LayerIt\ntimelines:");
    await imported(session, [], [new File([layerIt], "layerit.yaml")]);
    await session.exportPackage("workspace");
    const other = TABLE_MANIFEST_TEXT.replace(/^timelines:/m, "name: Other\ntimelines:");
    await imported(session, [], [new File([other], "other.yaml")]);
    await session.exportPackage("workspace");
    expect(asked).toEqual([]);
    expect(posted).toEqual([
      [
        "error",
        "The package was not exported: no open folder holds the manifest LayerIt, " +
          "so the tables it names cannot be sent.",
      ],
      [
        "error",
        "The package was not exported: no open folder holds the manifests LayerIt, Other, " +
          "so the tables they name cannot be sent.",
      ],
    ]);
  });
});

/** `bare`, `with_region` and `contiguous`, each named "Piece", as files picked alone. */
function pieces(): File[] {
  return ["bare", "with_region", "contiguous"].map(
    (name) => new File([named(fixtureText(name), "Piece")], `${name}.yaml`),
  );
}

describe("equal file names", () => {
  it("are numbered", async () => {
    const asked: Asked[] = [];
    const session = sessionOf([], asked);
    const blocks = await imported(session, [], pieces());
    await session.exportPackage("workspace");
    expect(asked[0]?.header.manifests.map(({ file }) => file)).toEqual([
      "Piece.tts.yaml",
      "Piece_2.tts.yaml",
      "Piece_3.tts.yaml",
    ]);
    expect(numberedFileNames(session.wantedFileNames(blocks))).toEqual([
      "Piece_2.tts.yaml",
      "Piece_3.tts.yaml",
    ]);
  });
});

describe("the export dialog", () => {
  let dialog: ReturnType<typeof ExportDialog> | undefined;
  /** Three manifests wanting one file name. */
  const wanted = ["Piece.tts.yaml", "Piece.tts.yaml", "Piece.tts.yaml"];

  beforeEach(() => {
    stubEditor();
    const target = document.createElement("div");
    document.body.append(target);
    dialog = mount(ExportDialog, { target });
  });

  afterEach(() => {
    if (dialog !== undefined) unmount(dialog);
    document.body.innerHTML = "";
  });

  function shown(): HTMLDialogElement {
    const found = document.querySelector("dialog");
    if (found === null) throw new Error("no dialog");
    return found;
  }

  function option(value: string): HTMLInputElement {
    const found = shown().querySelector<HTMLInputElement>(`input[value="${value}"]`);
    if (found === null) throw new Error(`no option ${value}`);
    return found;
  }

  const labelOf = (value: string) =>
    option(value).closest("label")?.textContent?.replace(/\s+/g, " ").trim();

  function button(name: string): HTMLButtonElement {
    const found = [...shown().querySelectorAll("button")].find(
      (each) => each.textContent?.trim() === name,
    );
    if (found === undefined) throw new Error(`no button ${name}`);
    return found;
  }

  function ask(selection: readonly string[], hidden = 0) {
    if (dialog === undefined) throw new Error("not mounted");
    const answer = dialog.ask({ workspace: wanted, hidden, selection });
    flushSync();
    return answer;
  }

  it("says which names are numbered, and offers no selection while none is made", async () => {
    const answer = ask([]);
    expect(shown().querySelector('[data-testid="numbered"]')?.textContent?.trim()).toBe(
      "Manifests whose file names are equal are numbered: Piece_2.tts.yaml, Piece_3.tts.yaml.",
    );
    expect(labelOf("workspace")).toBe("The whole workspace (3 manifests)");
    expect(option("workspace").checked).toBe(true);
    expect(document.activeElement).toBe(option("workspace"));
    const selection = option("selection");
    expect([labelOf("selection"), selection.disabled]).toEqual(["The selected blocks", true]);
    const hint = document.getElementById(selection.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe("Select blocks on the canvas to export only them.");
    button("Export").click();
    expect(await answer).toBe("workspace");
    const again = ask([]);
    button("Cancel").click();
    expect(await again).toBeNull();
  });

  it("answers the selection when chosen, and counts the hidden blocks", async () => {
    const answer = ask(wanted.slice(0, 1), 1);
    expect(labelOf("workspace")).toBe("The whole workspace (3 manifests, 1 hidden)");
    expect(labelOf("selection")).toBe("The selected blocks (1 manifest)");
    option("selection").click();
    flushSync();
    expect(shown().querySelector('[data-testid="numbered"]')).toBeNull();
    button("Export").click();
    expect(await answer).toBe("selection");
  });
});

describe("the server's refusal", () => {
  async function refusedWith(error: unknown): Promise<Posted> {
    const posted: Posted = [];
    const session = sessionOf(posted, [], async () => {
      throw error;
    });
    await imported(session, [sharedFolder()]);
    await session.exportPackage("workspace");
    expect(saved.offered).toEqual([]);
    return posted;
  }

  it("posts every problem of the package check with its file", async () => {
    const refusal = {
      path: [],
      message: "registry.parquet: duplicate ID",
      problems: [
        {
          code: "duplicate_id",
          file: "registry.parquet",
          row: 3,
          column: ["id"],
          message: "duplicate ID",
        },
        { code: "x", file: "bach.tts.yaml", row: null, column: [], message: "broken" },
      ],
    };
    const error = new ServerError("status", 422, "422 Unprocessable", undefined, refusal);
    expect(await refusedWith(error)).toEqual([
      [
        "error",
        "The package was not exported: registry.parquet, row 3: duplicate ID; bach.tts.yaml: broken",
      ],
    ]);
  });

  it("posts a refusal's message, and an unreachable server", async () => {
    const refusal = {
      path: ["manifests", 0, "file"],
      message: "the file name is given twice",
      problems: [],
    };
    const error = new ServerError("status", 422, "422 Unprocessable", undefined, refusal);
    expect(await refusedWith(error)).toEqual([
      ["error", "The package was not exported: the file name is given twice"],
    ]);
    const away = new ServerError("unreachable", null, "Failed to fetch");
    expect(await refusedWith(away)).toEqual([
      ["error", "The package was not exported: the server did not answer (Failed to fetch)."],
    ]);
  });
});

describe("the File menu", () => {
  let app: ReturnType<typeof mount> | undefined;

  beforeEach(() => {
    sessionStorage.clear();
    stubEditor();
  });

  afterEach(async () => {
    if (app !== undefined) unmount(app);
    app = undefined;
    await flushAutosaves();
    document.body.innerHTML = "";
  });

  /** The File menu's item `label`. */
  function item(label: string): HTMLButtonElement {
    const found = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
      (each) => each.querySelector("span")?.textContent === label,
    );
    if (found === undefined) throw new Error(`no item ${label}`);
    return found;
  }

  it("disables Export package… without a server, saying why", () => {
    window.history.replaceState({}, "", "/");
    app = mount(App, { target: document.body });
    flushSync();
    const exporting = item("Export package…");
    expect(exporting.getAttribute("aria-disabled")).toBe("true");
    const hint = document.getElementById(exporting.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe("Exporting a package needs a running tilie-server.");
  });

  it("enables it once a server answered and a block is open", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ name: "tilie-server", version: "0.1.0", timetoalign: "1.2.0" }),
      ),
    );
    window.history.replaceState({}, "", "/#token=t");
    app = mount(App, { target: document.body });
    flushSync();
    await vi.waitFor(() =>
      expect(item("Export package…").hasAttribute("aria-describedby")).toBe(false),
    );
    expect(item("Export package…").getAttribute("aria-disabled")).toBe("true");
    hook().load(workspaceOf("bare"));
    flushSync();
    expect(item("Export package…").getAttribute("aria-disabled")).toBeNull();
  });
});
