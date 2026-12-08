/**
 * A folder of many manifests imported at once; the cases are derived in
 * `README.md` ("Opening folders and packages", "Many manifests at once").
 */

import { DEFAULT_USER } from "@timetoalign/tilie-core";
import { fontMetrics } from "@timetoalign/timetoshare";
import { describe, expect, it } from "vitest";
import { fromFileList } from "../src/sources.ts";
import { WorkspaceSession } from "../src/workspaceSession.svelte.ts";
import { fixtureText } from "./support.ts";

/** How many manifests the folder holds: about as many as a large dataset's folder. */
const MANIFESTS = 2000;

/** The file `at` of the folder `many`, holding `text`, as the folder dialog gives it. */
function fileOf(at: string, text: string): File {
  const file = new File([text], at.slice(at.lastIndexOf("/") + 1));
  Object.defineProperty(file, "webkitRelativePath", { value: `many/${at}` });
  return file;
}

describe("a folder of many manifests", () => {
  it("is scanned and imported, the time printed", async () => {
    const bare = fixtureText("bare");
    const files = Array.from({ length: MANIFESTS }, (_, index) =>
      fileOf(
        `m${String(index).padStart(4, "0")}.tts.yaml`,
        bare.replace("name: null", `name: "Piece ${index}"`),
      ),
    );
    let selections = 0;
    let focused = 0;
    const session = new WorkspaceSession({
      post: () => undefined,
      author: () => DEFAULT_USER.name,
      selected: () => {
        selections += 1;
      },
    });
    const canvas = {
      visible: () => ({ x: 0, y: 0, zoom: 1, width: 0, height: 0 }),
      focus: () => {
        focused += 1;
      },
    };
    const started = performance.now();
    const choice = await session.importer.scan([fromFileList(files)], []);
    const scanned = performance.now();
    const blocks = await session.importer.importChosen(
      choice,
      new Set(choice.loose),
      canvas,
      fontMetrics,
    );
    const imported = performance.now();
    console.info(
      `${MANIFESTS} manifests: scan ${Math.round(scanned - started)} ms, importChosen ${Math.round(imported - scanned)} ms`,
    );
    expect(blocks).toHaveLength(MANIFESTS);
    expect(session.store.journal).toHaveLength(MANIFESTS);
    expect([selections, focused, session.selection.size]).toEqual([1, 1, MANIFESTS]);
  }, 600_000);
});
