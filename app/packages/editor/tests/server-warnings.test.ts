import type { ServerWarning } from "@timetoalign/tilie-client";
import { describe, expect, it, vi } from "vitest";
import { ServerWarnings } from "../src/serverWarnings.ts";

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
