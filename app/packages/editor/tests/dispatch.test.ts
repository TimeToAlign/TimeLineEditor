/** Dispatching from a panel; the expected values are stated in `README.md` ("Dispatching from a panel"). */

import type { Command, CommandEntry } from "@timetoalign/tilie-core";
import { describe, expect, it } from "vitest";
import { dispatchCommand } from "../src/dispatch.ts";
import type { MessageLevel } from "../src/messages.svelte.ts";
import { blockId, storeOf } from "./support.ts";

const A = blockId(0);

/** The `style` writing `stroke-width` 5 on the line of `score` in block `block`. */
const thicker = (block: string): Command => ({
  type: "style",
  select: { addresses: [{ id: "score" }] },
  set: { "stroke-width": 5 },
  blocks: [block],
});

/** A post that records every message as [level, text]. */
function recorder(): {
  posted: [MessageLevel, string][];
  post: (level: MessageLevel, text: string) => void;
} {
  const posted: [MessageLevel, string][] = [];
  return { posted, post: (level, text) => void posted.push([level, text]) };
}

describe("dispatchCommand", () => {
  it("journals an accepted command, posts nothing and returns null", () => {
    const store = storeOf("bundles/bundle_ungrouped");
    const before = store.journal.length;
    const { posted, post } = recorder();
    expect(dispatchCommand(store, thicker(A), post)).toBeNull();
    expect(store.journal.length).toBe(before + 1);
    expect((store.journal.at(-1) as CommandEntry).command).toEqual(thicker(A));
    expect(posted).toEqual([]);
  });

  it("posts a refusal once as information, in the store's words, and returns it", () => {
    const store = storeOf("bundles/bundle_ungrouped");
    const before = store.journal.length;
    const expected = storeOf("bundles/bundle_ungrouped").dispatch(thicker("missing"));
    expect(expected).not.toBeNull();
    const { posted, post } = recorder();
    const refusal = dispatchCommand(store, thicker("missing"), post);
    expect(refusal).toEqual(expected);
    expect(posted).toEqual([["info", expected?.message]]);
    expect(store.journal.length).toBe(before);
  });

  it("without a post returns the refusal and posts nothing", () => {
    const store = storeOf("bundles/bundle_ungrouped");
    const expected = storeOf("bundles/bundle_ungrouped").dispatch(thicker("missing"));
    expect(dispatchCommand(store, thicker("missing"))).toEqual(expected);
  });
});
