import type { ServerWarning } from "@timetoalign/tilie-client";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../src/App.svelte";
import { ServerWarnings } from "../src/serverWarnings.ts";
import { stubEditor } from "./dom.ts";
import { hook, workspaceOf } from "./support.ts";

// README.md, "The server's warnings".

/** A warning of `message`, its category one the messages do not show. */
const warning = (message: string, category = "UserWarning"): ServerWarning => ({
  category,
  message,
});

const reporter = () => {
  const post = vi.fn();
  return { warnings: new ServerWarnings(post), post };
};

describe("ServerWarnings", () => {
  it("posts one warning per call, its distinct messages joined", () => {
    const { warnings, post } = reporter();
    warnings.report([warning("a"), warning("b", "RuntimeWarning")], "measure maps");
    expect(post.mock.calls).toEqual([
      ["warning", "The library warned while computing the measure maps: a; b"],
    ]);
  });

  it("shows a message given twice in one call once", () => {
    const { warnings, post } = reporter();
    warnings.report([warning("a"), warning("a")], "measure maps");
    expect(post.mock.calls).toEqual([
      ["warning", "The library warned while computing the measure maps: a"],
    ]);
  });

  it("drops a pair already reported, and keeps the same message of another action", () => {
    const { warnings, post } = reporter();
    warnings.report([warning("a")], "measure maps");
    warnings.report([warning("a"), warning("c")], "measure maps");
    warnings.report([warning("a")], "measure maps");
    warnings.report([warning("a")], "flow findings");
    expect(post.mock.calls).toEqual([
      ["warning", "The library warned while computing the measure maps: a"],
      ["warning", "The library warned while computing the measure maps: c"],
      ["warning", "The library warned while computing the flow findings: a"],
    ]);
  });

  it("reports the count of the warnings left out every time", () => {
    const { warnings, post } = reporter();
    const more = warning("… and 3 more warnings");
    warnings.report([warning("a"), more], "measure maps");
    warnings.report([warning("a"), more], "measure maps");
    expect(post.mock.calls).toEqual([
      ["warning", "The library warned while computing the measure maps: a; … and 3 more warnings"],
      ["warning", "The library warned while computing the measure maps: … and 3 more warnings"],
    ]);
  });

  it("posts nothing for an empty list", () => {
    const { warnings, post } = reporter();
    warnings.report([], "beliefs");
    expect(post).not.toHaveBeenCalled();
  });

  it("shares nothing seen between two instances", () => {
    const one = reporter();
    const two = reporter();
    one.warnings.report([warning("a")], "measure maps");
    two.warnings.report([warning("a")], "measure maps");
    const posted = ["warning", "The library warned while computing the measure maps: a"];
    expect(one.post.mock.calls).toEqual([posted]);
    expect(two.post.mock.calls).toEqual([posted]);
  });
});

describe("the editor", () => {
  let app: ReturnType<typeof mount> | undefined;

  afterEach(() => {
    if (app !== undefined) unmount(app);
    app = undefined;
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("posts the server's warnings at the level warning", async () => {
    window.history.replaceState({}, "", "/#token=abc");
    stubEditor();
    const health = { name: "tilie-server", version: "0", timetoalign: "0" };
    const answer = { measure_maps: [], warnings: [warning("a bar is missing")] };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => Response.json(input === "api/health" ? health : answer)),
    );
    app = mount(App, { target: document.body });
    flushSync();
    await vi.waitFor(() => expect(hook().health()).not.toBeNull());
    hook().load(workspaceOf("conversion_maps__maps_quarters"));
    flushSync();
    hook().select([{ block: "0000000000", id: "timestamp_1" }]);
    flushSync();
    const messages = () =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-testid="message"]'), (element) => [
        element.dataset["level"],
        element.querySelector(".line")?.textContent?.trim(),
      ]);
    await vi.waitFor(() =>
      expect(messages()).toEqual([
        [
          "warning",
          expect.stringContaining(
            "The library warned while computing the measure maps: a bar is missing",
          ),
        ],
      ]),
    );
  });
});
