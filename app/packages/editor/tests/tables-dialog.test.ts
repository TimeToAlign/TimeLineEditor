/** The dialog asking for a manifest's tables; the cases are derived in `README.md`, item 9b. */

import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Located, TableChoice, TableRequest } from "../src/matchClaims.svelte.ts";
import TablesDialog from "../src/TablesDialog.svelte";
import { stubEditor } from "./dom.ts";
import { heldFolder } from "./matches.ts";

const REQUEST: TableRequest = {
  manifest: "Tables",
  table: { url: "match_claims.parquet" },
  question: { kind: "table", missing: null, locate: async () => null },
};

let dialog: ReturnType<typeof TablesDialog> | undefined;

beforeEach(() => {
  stubEditor();
  const target = document.createElement("div");
  document.body.append(target);
  dialog = mount(TablesDialog, { target });
});

afterEach(() => {
  if (dialog !== undefined) unmount(dialog);
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

function shown(): HTMLDialogElement {
  const found = document.querySelector("dialog");
  if (found === null) throw new Error("no dialog");
  return found;
}

function button(name: string, within: ParentNode = shown()): HTMLButtonElement {
  const found = [...within.querySelectorAll("button")].find(
    (each) => each.textContent?.trim() === name,
  );
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
}

function groups(): HTMLFieldSetElement[] {
  return [...shown().querySelectorAll("fieldset")];
}

function type(input: HTMLInputElement, text: string): void {
  input.value = text;
  input.dispatchEvent(new Event("input"));
  flushSync();
}

function ask(): Promise<TableChoice | null> {
  if (dialog === undefined) throw new Error("not mounted");
  return dialog.ask(REQUEST);
}

describe("the tables dialog", () => {
  it("shows Locate… and one group, the MatchClaim table's URL, Load disabled until it has one", () => {
    void ask();
    expect(shown().open).toBe(true);
    expect(shown().querySelector("h2")?.textContent).toBe("Load the MatchClaim table of Tables");
    expect([...shown().querySelectorAll("button")].map((each) => each.textContent?.trim())).toEqual(
      ["Locate…", "Load", "Cancel"],
    );
    expect(
      groups().map((group) =>
        group.querySelector("legend")?.textContent?.replace(/\s+/g, " ").trim(),
      ),
    ).toEqual(["MatchClaim table match_claims.parquet"]);
    expect(
      [...shown().querySelectorAll("input")].map((input) => input.getAttribute("aria-label")),
    ).toEqual(["URL of the MatchClaim table"]);
    expect(button("Load").disabled).toBe(true);
  });

  it("resolves a trimmed URL", async () => {
    const answer = ask();
    const url = groups()[0]?.querySelector("input");
    if (url === null || url === undefined) throw new Error("no URL field");
    type(url, " https://example.org/match_claims.parquet ");
    expect(button("Load").disabled).toBe(false);
    shown().querySelector("form")?.requestSubmit();
    expect(await answer).toEqual({ url: "https://example.org/match_claims.parquet" });
  });

  it("resolves null on Cancel and on Escape", async () => {
    const cancelled = ask();
    button("Cancel").click();
    expect(await cancelled).toBe(null);
    const escaped = ask();
    shown().close();
    expect(await escaped).toBe(null);
  });

  it("dismisses a question asked over it, and a late close event dismisses nothing", async () => {
    const first = ask();
    const second = ask();
    expect(await first).toBe(null);
    // The close event of the first question, which a browser fires a task later.
    shown().dispatchEvent(new Event("close"));
    expect(shown().open).toBe(true);
    const [claims] = groups();
    const url = claims?.querySelector("input");
    if (url === null || url === undefined) throw new Error("no URL field");
    type(url, "match_claims.parquet");
    button("Load").click();
    expect(await second).toEqual({ url: "match_claims.parquet" });
  });

  it("takes a relative URL as entered", async () => {
    const answer = ask();
    const [claims] = groups();
    const url = claims?.querySelector("input");
    if (url === null || url === undefined) throw new Error("no URL field");
    expect([url.type, url.getAttribute("inputmode")]).toEqual(["text", "url"]);
    type(url, "match_claims.parquet");
    expect(shown().querySelector("form")?.checkValidity()).toBe(true);
    shown().querySelector("form")?.requestSubmit();
    expect(await answer).toEqual({ url: "match_claims.parquet" });
  });

  it("locates the folder asked for in the folder dialog", async () => {
    if (dialog === undefined) throw new Error("not mounted");
    const folder = heldFolder("LayerIt", {});
    const answers: (Located | null)[] = [null, { folder }];
    const locate = vi.fn(async () => answers.shift() ?? null);
    const titled = (question: TableRequest["question"]) => {
      void dialog?.ask({ ...REQUEST, question });
      flushSync();
      const title = shown().querySelector("h2")?.textContent;
      button("Cancel").click();
      return title;
    };
    expect(titled({ kind: "table", missing: "story/step1.yaml", locate })).toBe(
      "match_claims.parquet is not beside Tables, at story/step1.yaml",
    );
    expect(titled({ kind: "table", missing: null, locate })).toBe(
      "Load the MatchClaim table of Tables",
    );
    expect(titled({ kind: "folder", name: "", locate, locateZip: locate })).toBe(
      "Choose the workspace's folder",
    );

    const locateZip = vi.fn(async (): Promise<Located | null> => null);
    const answer = dialog.ask({
      ...REQUEST,
      question: { kind: "folder", name: "LayerIt", locate, locateZip },
    });
    flushSync();
    expect(shown().querySelector("h2")?.textContent).toBe("Choose the folder LayerIt");
    expect(
      [...shown().querySelectorAll("input")].map((input) => input.getAttribute("aria-label")),
    ).toEqual(["URL of the MatchClaim table"]);
    button("Locate…").click();
    await vi.waitFor(() => expect(locate).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(shown().open).toBe(true);
    button("Locate…").click();
    const answered = await answer;
    expect(answered !== null && "folder" in answered && answered.folder === folder).toBe(true);
    expect(locate).toHaveBeenCalledTimes(2);
    expect(locateZip).toHaveBeenCalledTimes(0);
    expect(shown().open).toBe(false);

    const failing = dialog.ask({
      ...REQUEST,
      question: {
        kind: "table",
        missing: null,
        locate: async () => {
          throw new Error("no such folder");
        },
      },
    });
    flushSync();
    button("Locate…").click();
    await vi.waitFor(() =>
      expect(shown().querySelector(".problem")?.textContent).toBe(
        "The file could not be located: no such folder",
      ),
    );
    button("Cancel").click();
    expect(await failing).toBe(null);
  });

  it("takes a folder asked for as the zip file packing it", async () => {
    if (dialog === undefined) throw new Error("not mounted");
    const folder = heldFolder("release-1.0", {});
    const locate = vi.fn(async (): Promise<Located | null> => null);
    const locateZip = vi.fn(async (): Promise<Located | null> => ({ folder }));
    const table = dialog.ask({ ...REQUEST, question: { kind: "table", missing: null, locate } });
    flushSync();
    expect(
      [...shown().querySelectorAll("button")].some(
        (element) => element.textContent === "Locate zip file…",
      ),
    ).toBe(false);
    button("Cancel").click();
    expect(await table).toBe(null);
    const answer = dialog.ask({
      ...REQUEST,
      question: { kind: "folder", name: "LayerIt", locate, locateZip },
    });
    flushSync();
    button("Locate zip file…").click();
    const answered = await answer;
    expect(answered !== null && "folder" in answered && answered.folder === folder).toBe(true);
    expect([locateZip.mock.calls.length, locate.mock.calls.length]).toEqual([1, 0]);
  });

  it("answers at once with a file picked in the browser", async () => {
    if (dialog === undefined) throw new Error("not mounted");
    const picked = new File(["PAR1"], "mine.parquet");
    const locate = vi.fn(async (): Promise<Located | null> => ({ file: picked }));
    const answer = dialog.ask({ ...REQUEST, question: { kind: "table", missing: null, locate } });
    flushSync();
    button("Locate…").click();
    const answered = await answer;
    expect(answered).toEqual({ file: picked });
    expect(answered !== null && "file" in answered && answered.file === picked).toBe(true);
    expect([locate.mock.calls.length, shown().open]).toEqual([1, false]);
  });
});
