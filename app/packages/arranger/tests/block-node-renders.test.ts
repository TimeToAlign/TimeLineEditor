// @vitest-environment jsdom
/**
 * What the block node renders again at a change (README, "The block node's
 * renders"): every element of the drawing renders its attributes through one
 * call of `elementAttributes`, counted here through a passthrough mock, so
 * the calls after a change are exactly the elements rendered again; its
 * flags are written onto it apart from them. A change of the selection
 * renders no element again and writes exactly the flag attributes it
 * changes, on exactly the elements whose flags it changes; a change that
 * keeps the drawing and the flags (a box's preview, a selection projected
 * again with the same members) renders and writes nothing, and a block
 * sized around its content renders its own rectangle alone.
 */

import type { ElementAddress, View } from "@timetoalign/tilie-core";
import { addressKey, idAddress, inBlock } from "@timetoalign/tilie-core";
import { flushSync, mount, unmount } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { afterEach, describe, expect, it, vi } from "vitest";
import { descriptorsOf, drawingOf } from "../src/drawing.ts";
import {
  AFFECTED,
  EntryFlags,
  elementAttributes,
  entriesOf,
  flagsOf,
  SELECTED,
} from "../src/entries.svelte.ts";
import { sourceAt } from "../src/gesture.ts";
import type { BlockNodeData } from "../src/node.ts";
import { project } from "../src/project.ts";
import type { Selection } from "../src/selection.ts";
import { NOTHING_SELECTED, selectionOf } from "../src/selection.ts";
import NodeHarness from "./NodeHarness.svelte";
import { A, MIXED, metrics, viewOf } from "./support.ts";

vi.mock("../src/entries.svelte.ts", async (original) => {
  const module = await original<typeof import("../src/entries.svelte.ts")>();
  return { ...module, elementAttributes: vi.fn(module.elementAttributes) };
});

const renders = vi.mocked(elementAttributes);

const VIEW: View = viewOf({ id: A, fixture: MIXED, x: 40, y: 80 });

/** The selection of the element addresses `elements` of block A. */
const selectedIn = (...elements: ElementAddress[]): Selection =>
  selectionOf(elements.map((element) => inBlock(A, element)));

/** The data `project` gives block A of `VIEW` on the arranger with `selection`. */
function dataOf(selection: Selection): BlockNodeData {
  const node = project(VIEW, selection, [], metrics, null).find((found) => found.id === A);
  if (node === undefined) throw new Error("no node for block A");
  return node.data;
}

let mounted: ReturnType<typeof mount> | undefined;

afterEach(() => {
  if (mounted !== undefined) unmount(mounted);
  mounted = undefined;
  document.body.innerHTML = "";
  renders.mockClear();
});

/** The node mounted on `data`, its data read through a reactive map so a change can be passed in. */
function mountOn(data: BlockNodeData) {
  const props = new SvelteMap([["data", data]]);
  mounted = mount(NodeHarness, {
    target: document.body,
    props: {
      get data() {
        return props.get("data") as BlockNodeData;
      },
    },
  });
  flushSync();
  const svg = document.querySelector("svg");
  if (svg === null) throw new Error("the block node rendered no svg");
  return {
    svg,
    /**
     * Pass `next` in; the number of elements rendered again, the drawn
     * elements whose attributes changed, as `<tag> <address key>`, the
     * attribute writes on them (one mutation record each) and the names of
     * the attributes written, one per write, sorted.
     */
    change(next: BlockNodeData): {
      renders: number;
      changed: string[];
      writes: number;
      attributes: string[];
    } {
      renders.mockClear();
      const observer = new MutationObserver(() => {});
      observer.observe(svg, { attributes: true, subtree: true });
      props.set("data", next);
      flushSync();
      const records = observer.takeRecords();
      observer.disconnect();
      const written = records.filter(
        ({ target }) => target instanceof Element && target !== svg && sourceAt(target) !== null,
      );
      const elements = new Set(written.map(({ target }) => target as Element));
      return {
        renders: renders.mock.calls.length,
        changed: [...elements].map(named),
        writes: written.length,
        attributes: written.map(({ attributeName }) => attributeName ?? "").toSorted(),
      };
    },
  };
}

/** `count` copies of `name`. */
function repeat(name: string, count: number): string[] {
  return Array.from({ length: count }, () => name);
}

/** A drawn element as `<tag> <key of the address it draws>`. */
function named(element: Element): string {
  const address = sourceAt(element)?.address;
  return `${element.localName} ${address === undefined ? "none" : addressKey(address)}`;
}

/** The descriptors of `data` that show a flag: selected (its own address) or affected, by `named`. */
function flaggedIn(data: BlockNodeData): string[] {
  return data.descriptors.flatMap(({ tag, source }) => {
    const key = addressKey(source.address);
    const selected =
      data.selectedElements.has(key) && source.type !== "block" && source.role !== "shadow";
    return selected || data.affectedElements.has(key) ? [`${tag} ${key}`] : [];
  });
}

describe("the block node's renders", () => {
  it("renders each element once when it is mounted", () => {
    const data = dataOf(NOTHING_SELECTED);
    mountOn(data);
    expect(data.descriptors.length).toBe(100);
    expect(renders.mock.calls.length).toBe(100);
  });

  it("renders no element again and writes exactly the flags a change of the selection changes", () => {
    const none = dataOf(NOTHING_SELECTED);
    const score = dataOf(selectedIn(idAddress("score")));
    const performance = dataOf(selectedIn(idAddress("performance")));
    const node = mountOn(none);
    expect(flaggedIn(none)).toEqual([]);

    // score's line, its start dot and arrowhead are selected; its maps, named timestamps and
    // jump, and their labels, are affected (its name, a part of the selected element, is neither).
    const scored = flaggedIn(score);
    expect(scored).toEqual([
      'polygon {"id":"cmap_1"}',
      'polygon {"id":"cmap_2"}',
      'line {"id":"score"}',
      'circle {"id":"score"}',
      'polygon {"id":"score"}',
      'polygon {"id":"timestamp_9"}',
      'polygon {"id":"timestamp_10"}',
      'text {"id":"timestamp_9","part":["coordinate"]}',
      'text {"id":"timestamp_10","part":["coordinate"]}',
      'text {"id":"jump_1","part":["symbol"]}',
    ]);
    // Each of the 10 takes one attribute: no element is both selected and affected.
    expect(node.change(score)).toEqual({
      renders: 0,
      changed: scored,
      writes: scored.length,
      attributes: [...repeat("data-affected", 7), ...repeat("data-selected", 3)],
    });

    const performed = flaggedIn(performance);
    expect(performed).toEqual([
      'polygon {"id":"cmap_3"}',
      'line {"id":"performance"}',
      'circle {"id":"performance"}',
      'polygon {"id":"performance"}',
      'polygon {"id":"timestamp_7"}',
      'polygon {"id":"timestamp_8"}',
      'text {"id":"timestamp_7","part":["coordinate"]}',
      'text {"id":"timestamp_8","part":["coordinate"]}',
    ]);
    // Moving the selection unflags score's 10 and flags performance's 8, which share none.
    const both = [...scored, ...performed];
    expect(new Set(both).size).toBe(18);
    const moved = node.change(performance);
    expect(moved.renders).toBe(0);
    expect(moved.writes).toBe(both.length);
    // Unflagged: score's 7 affected and 3 selected; flagged: performance's 5 affected and 3 selected.
    expect(moved.attributes).toEqual([
      ...repeat("data-affected", 12),
      ...repeat("data-selected", 6),
    ]);
    expect(moved.changed.toSorted()).toEqual(both.toSorted());

    expect(node.change(none)).toEqual({
      renders: 0,
      changed: performed,
      writes: performed.length,
      attributes: [...repeat("data-affected", 5), ...repeat("data-selected", 3)],
    });
  });

  it("renders nothing again for a change that keeps the drawing and every flag", () => {
    const score = dataOf(selectedIn(idAddress("score")));
    const node = mountOn(score);
    // The same selection projected again: new maps of the same members.
    const again = dataOf(selectedIn(idAddress("score")));
    expect(again.selectedElements).not.toBe(score.selectedElements);
    expect(node.change(again)).toEqual({ renders: 0, changed: [], writes: 0, attributes: [] });
    // A box's preview: a new block at another scale, the same drawing.
    const scaled = { ...again, block: { ...again.block, scale: 1.5 } };
    expect(node.change(scaled)).toEqual({ renders: 0, changed: [], writes: 0, attributes: [] });
    expect(node.svg.getAttribute("width")).toBe(String(again.drawing.width * 1.5));
  });

  it("renders only the block's own rectangle again for a block sized around its content", () => {
    const data = dataOf(NOTHING_SELECTED);
    const node = mountOn(data);
    // A Box resize's preview: a size request 50 wider and 30 taller than the content.
    const block = {
      ...data.block,
      width: data.drawing.width + 50,
      height: data.drawing.height + 30,
    };
    const drawing = drawingOf(block, VIEW.graphical, metrics);
    expect([drawing.width, drawing.height]).toEqual([block.width, block.height]);
    const sized = { ...data, block, drawing, descriptors: descriptorsOf(drawing) };
    // Its width and height, no flag written in place of either.
    const resized = {
      renders: 1,
      changed: ["rect {}"],
      writes: 2,
      attributes: ["height", "width"],
    };
    expect(node.change(sized)).toEqual(resized);
    expect(node.change(data)).toEqual(resized);
  });
});

describe("the flags of elements mounted, unmounted and mounted again", () => {
  /** The flag attributes of `element`, as `name=value`. */
  const flagAttributes = (element: Element): string[] =>
    ["visibility", "data-selected", "data-affected", "data-outside"].flatMap((name) => {
      const value = element.getAttribute(name);
      return value === null ? [] : [`${name}=${value}`];
    });

  it("writes the flags held onto an element when it mounts, and none onto one unmounted", () => {
    const data = dataOf(selectedIn(idAddress("score")));
    const entries = entriesOf(data.block.manifest, data.drawing, data.descriptors);
    const flags = flagsOf(entries, {
      selected: data.selectedElements,
      affected: data.affectedElements,
      inside: null,
      hidden: new Set(),
    });
    const line = entries.find(
      (entry) =>
        entry.descriptor.tag === "line" && entry.addressKey === addressKey(idAddress("score")),
    );
    const map = entries.find((entry) => entry.addressKey === addressKey(idAddress("cmap_1")));
    if (line === undefined || map === undefined)
      throw new Error("score's line or cmap_1 is not drawn");
    expect([flags[line.index], flags[map.index]]).toEqual([SELECTED, AFFECTED]);

    const held = new EntryFlags();
    held.hold(entries, flags);
    // Mounted after the flags are held: its attachment writes them.
    const first = document.createElementNS("http://www.w3.org/2000/svg", "line");
    const detach = held.writer(line.key)(first);
    expect(flagAttributes(first)).toEqual(["data-selected="]);
    // The same function for the same key, so a redraw keeps the attachment.
    expect(held.writer(line.key)).toBe(held.writer(line.key));

    // Unmounted, it is no longer written; mounted again as another element, that one is.
    if (typeof detach !== "function") throw new Error("the attachment returned no teardown");
    detach();
    held.hold(entries, new Uint8Array(entries.length));
    expect(flagAttributes(first)).toEqual(["data-selected="]);
    const second = document.createElementNS("http://www.w3.org/2000/svg", "line");
    held.writer(line.key)(second);
    expect(flagAttributes(second)).toEqual([]);
    held.hold(entries, flags);
    expect(flagAttributes(second)).toEqual(["data-selected="]);

    // A box's selection is its mark's, never an attribute of its rectangle.
    const box = entries.find((entry) => entry.box !== undefined);
    if (box === undefined) throw new Error("no box is drawn");
    const boxed = new Uint8Array(entries.length);
    boxed[box.index] = SELECTED | AFFECTED;
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    held.writer(box.key)(rect);
    held.hold(entries, boxed);
    expect([held.of(box.key), flagAttributes(rect)]).toEqual([AFFECTED, ["data-affected="]]);
  });
});
