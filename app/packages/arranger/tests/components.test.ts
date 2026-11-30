// @vitest-environment jsdom
/// <reference types="node" />
/**
 * The block node renders a drawing's descriptors as the element tree the SVG
 * writer exports, every drawing fixture's `figure.svg` element for element,
 * and marks a selection on the descriptors that carry it, a box's on a
 * copy of its outline (README, "The block node").
 */

import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Block, ElementAddress, Manifest } from "@timetoalign/tilie-core";
import {
  addressKey,
  BUNDLE_ADDRESS,
  cardAddress,
  idAddress,
  isLoadError,
  loadManifest,
  partAddress,
  sameAddress,
} from "@timetoalign/tilie-core";
import type { Drawing, Placement } from "@timetoalign/tilie-layout";
import { DEFAULT_LAYER, draw, manifestLayer } from "@timetoalign/tilie-layout";
import type { Descriptor } from "@timetoalign/tilie-writers";
import { toDescriptors } from "@timetoalign/tilie-writers";
import type { Graphical } from "@timetoalign/timetoshare";
import {
  fontMetrics,
  isJsonFloat,
  isJsonObject,
  parseJson,
  SCHEMA_VERSION,
} from "@timetoalign/timetoshare";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { SOURCE_ATTRIBUTE, sourceAt } from "../src/gesture.ts";
import type { BlockNodeData } from "../src/node.ts";
import { roving } from "../src/roving.ts";
import NodeHarness from "./NodeHarness.svelte";

const SVG = "http://www.w3.org/2000/svg";

const fixturesDirectory = path.join(
  path.dirname(createRequire(import.meta.url).resolve("@timetoalign/timetoshare/package.json")),
  "fixtures",
  SCHEMA_VERSION,
);
const drawingsDirectory = path.join(fixturesDirectory, "drawings");
const cases = readdirSync(drawingsDirectory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

interface Inputs {
  readonly manifest: string;
  readonly placement: Placement;
  readonly scale: number;
  readonly layers: readonly Graphical[];
}

/** A value read by `parseJson` with every number as a plain number. */
function plainNumbers(value: unknown): unknown {
  if (isJsonFloat(value)) return value.value;
  if (typeof value === "bigint") return Number(value);
  if (Array.isArray(value)) return value.map(plainNumbers);
  if (isJsonObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, plainNumbers(item)]),
    );
  }
  return value;
}

/** A drawing fixture drawn from its `inputs.json`, and its exported SVG text. */
function fixture(name: string) {
  const read = (file: string) => readFileSync(path.join(drawingsDirectory, name, file), "utf8");
  const inputs = plainNumbers(parseJson(read("inputs.json"))) as Inputs;
  const manifest = loadManifest(
    readFileSync(path.join(fixturesDirectory, inputs.manifest), "utf8"),
  );
  if (isLoadError(manifest)) throw new Error(`${name}: ${manifest.problems[0]?.message}`);
  const layers = [DEFAULT_LAYER, ...inputs.layers, manifestLayer(manifest)];
  const drawing = draw(manifest, inputs.placement, layers, fontMetrics);
  return { drawing, manifest, scale: inputs.scale, svg: read("figure.svg") };
}

interface Tree {
  readonly tag: string;
  readonly namespace: string | null;
  readonly attrs: readonly (readonly [string, string])[];
  readonly text: string | null;
}

/**
 * Elements as tag, namespace, attributes in document order, and text (null
 * when empty: Svelte keeps an empty text node in every element it renders).
 * The index naming an element's source (`SOURCE_ATTRIBUTE`) is the node's
 * own, never part of the drawing, and is left out.
 */
function trees(elements: Iterable<Element>, ignore: readonly string[] = []): Tree[] {
  return Array.from(elements, (element) => ({
    tag: element.localName,
    namespace: element.namespaceURI,
    attrs: Array.from(element.attributes)
      .filter(
        (attribute) => attribute.name !== SOURCE_ATTRIBUTE && !ignore.includes(attribute.name),
      )
      .map((attribute) => [attribute.name, attribute.value] as const),
    text: element.textContent === "" ? null : element.textContent,
  }));
}

/** The drawn elements of an exported SVG: the children of its one group. */
function exported(svg: string): Tree[] {
  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  const groups = document.getElementsByTagNameNS(SVG, "g");
  expect(groups.length).toBe(1);
  return trees((groups[0] as Element).children);
}

let mounted: ReturnType<typeof mount> | undefined;

afterEach(() => {
  if (mounted !== undefined) unmount(mounted);
  mounted = undefined;
  document.body.innerHTML = "";
});

/**
 * The node mounted on `drawing`'s descriptors (or the descriptors given) at
 * `scale`, on the arranger: every drawn address lies inside, and the node's
 * data is exactly what the canvas gives a node.
 */
function render(
  { drawing, manifest, scale }: { drawing: Drawing; manifest: Manifest; scale: number },
  selected: readonly ElementAddress[] = [],
  affected: readonly ElementAddress[] = [],
  descriptors: readonly Descriptor[] = toDescriptors(drawing),
): SVGSVGElement {
  const block: Block = {
    id: "0000000000",
    parent: null,
    index: "a0",
    x: 0,
    y: 0,
    scale,
    length: 400,
    spacing: 1,
    margin: 0,
    width: null,
    height: null,
    places: {},
    manifest,
  };
  const data: BlockNodeData = {
    block,
    drawing,
    descriptors,
    selectedElements: new Map(selected.map((address) => [addressKey(address), address])),
    affectedElements: new Set(affected.map(addressKey)),
    editing: null,
    inside: new Set(
      drawing.elements.flatMap(({ type, address }) =>
        type === "block" ? [] : [addressKey(address)],
      ),
    ),
  };
  mounted = mount(NodeHarness, { target: document.body, props: { data } });
  flushSync();
  const svg = document.querySelector("svg");
  if (svg === null) throw new Error("the block node rendered no svg");
  return svg;
}

/**
 * The drawing's elements as the node renders them: the children of `svg` but the layer of the
 * marks, the selected strokes' halos and the boundaries' hit zones, which an export never draws.
 */
function drawn(svg: SVGSVGElement): Element[] {
  return Array.from(svg.children).filter(
    (element) =>
      !element.classList.contains("tilie-marks") &&
      !element.classList.contains("tilie-halo") &&
      !element.classList.contains("tilie-hits"),
  );
}

/** The holding marks inside `svg`, as `<data-box> <data-marks>`. */
function holdingMarks(svg: SVGSVGElement): string[] {
  return Array.from(
    svg.querySelectorAll('.tilie-mark[data-mark="holding"]'),
    (mark) => `${mark.getAttribute("data-box")} ${mark.getAttribute("data-marks")}`,
  );
}

/** A holding mark as `holdingMarks` reads it: the box it outlines and the key of the address marked. */
const holds = (box: string, address: ElementAddress): string => `${box} ${addressKey(address)}`;

/** The block's holding mark. */
const BLOCK_HOLDS = holds("block", BUNDLE_ADDRESS);

/** The key (`addressKey`) of the address each element of `svg` carrying `attribute` draws. */
function markedWith(svg: SVGSVGElement, attribute: string): (string | null)[] {
  return Array.from(svg.querySelectorAll(`[${attribute}]`), (element) => {
    const address = sourceAt(element)?.address;
    return address === undefined ? null : addressKey(address);
  });
}

/** The number of descriptors of `descriptors` carrying `address`. */
function carrying(descriptors: readonly Descriptor[], address: ElementAddress): number {
  return descriptors.filter(({ source }) => sameAddress(source.address, address)).length;
}

describe("BlockNode", () => {
  it.each(cases)("%s: renders the element tree of figure.svg", (name) => {
    const shown = fixture(name);
    const { drawing, scale, svg: text } = shown;
    const svg = render(shown);

    expect(svg.namespaceURI).toBe(SVG);
    expect(svg.getAttribute("width")).toBe(String(drawing.width * scale));
    expect(svg.getAttribute("height")).toBe(String(drawing.height * scale));
    expect(svg.getAttribute("viewBox")).toBe(`0 0 ${drawing.width} ${drawing.height}`);
    expect(trees(drawn(svg))).toEqual(exported(text));
  });

  it("marks exactly the selected element's descriptors and the block holding them", () => {
    const shown = fixture("styled__score");
    const descriptors = toDescriptors(shown.drawing);
    const intro = idAddress("intro");
    const svg = render(shown, [intro]);
    const text = shown.svg;

    expect(carrying(descriptors, intro)).toBe(1);
    expect(markedWith(svg, "data-selected")).toEqual([addressKey(intro)]);
    // The mark is the only difference from the exported tree.
    expect(trees(drawn(svg), ["data-selected"])).toEqual(exported(text));
    expect(holdingMarks(svg)).toEqual([BLOCK_HOLDS, holds("card", cardAddress("score"))]);
    expect(document.querySelectorAll(".tilie-block[data-contains-selection]").length).toBe(1);
  });

  it("marks nothing without a selection", () => {
    render(fixture("styled__score"));

    expect(document.querySelectorAll("[data-selected]").length).toBe(0);
    expect(document.querySelectorAll("[data-affected]").length).toBe(0);
    expect(document.querySelectorAll("[data-contains-selection]").length).toBe(0);
    expect(document.querySelectorAll(".tilie-mark").length).toBe(0);
  });

  it("marks exactly the affected elements' descriptors, apart from the selected one", () => {
    const shown = fixture("nested");
    const descriptors = toDescriptors(shown.drawing);
    const [clt2, clt3] = [idAddress("clt_2"), idAddress("clt_3")];
    const svg = render(shown, [clt3], [clt2]);
    const text = shown.svg;

    expect(markedWith(svg, "data-affected")).toEqual(
      Array(carrying(descriptors, clt2)).fill(addressKey(clt2)),
    );
    expect(markedWith(svg, "data-selected")).toEqual(
      Array(carrying(descriptors, clt3)).fill(addressKey(clt3)),
    );
    expect(carrying(descriptors, clt2)).toBe(3);
    expect(holdingMarks(svg)).toEqual([BLOCK_HOLDS, holds("card", cardAddress("clt_1"))]);
    expect(trees(drawn(svg), ["data-selected", "data-affected"])).toEqual(exported(text));
  });

  it("marks every descriptor carrying a selected address", () => {
    const shown = fixture("bundle__bundle_shared_parent");
    const start = partAddress(idAddress("exposition"), "start");
    const svg = render(shown, [idAddress("score"), start]);
    const text = shown.svg;

    // In score's once card (two groups hang on it, so the block is arranged side by side and the
    // card drawn once, before the frames): score's own line in two pieces either side of the
    // arrangement gap between the groups, its start circle and its arrowhead. On each member's
    // card its ancestor line, four elements; no mark of the member's start.
    const once = Array(4).fill(addressKey(idAddress("score")));
    const line = Array(4).fill(addressKey(idAddress("score")));
    expect(markedWith(svg, "data-selected")).toEqual([...once, ...line, ...line]);
    expect(trees(drawn(svg), ["data-selected"])).toEqual(exported(text));
    expect(holdingMarks(svg)).toEqual([
      BLOCK_HOLDS,
      // score's once card, recorded after the block and before every frame.
      holds("card", cardAddress("score")),
      holds("frame", idAddress("group_1")),
      holds("card", cardAddress("exposition")),
      holds("frame", idAddress("group_2")),
      holds("card", cardAddress("recapitulation")),
    ]);
    expect(document.querySelectorAll(".tilie-block[data-contains-selection]").length).toBe(1);
  });

  it("marks a selected card on its own rectangle, not on its shadow", () => {
    const shown = fixture("group__group_child_member");
    const card = cardAddress("recording");
    const svg = render(shown, [card]);
    const text = shown.svg;

    const cards = drawn(svg).filter((element) => {
      const address = sourceAt(element)?.address;
      return address !== undefined && sameAddress(address, card);
    });
    expect(cards.length).toBe(2);
    // The card's mark is a copy of its own rectangle's outline (the second, after the shadow),
    // drawn over the drawing; the card itself is not marked.
    expect(svg.querySelectorAll("[data-selected]").length).toBe(0);
    const marks = Array.from(
      svg.querySelectorAll('.tilie-mark:not([data-mark="holding"])'),
      (mark) => [
        mark.localName,
        mark.getAttribute("data-mark"),
        mark.getAttribute("data-marks"),
        ...["x", "y", "width", "height", "rx"].map((name) => mark.getAttribute(name)),
      ],
    );
    const own = cards[1];
    expect(marks).toEqual([
      [
        "rect",
        "selection",
        addressKey(card),
        ...["x", "y", "width", "height", "rx"].map((name) => own?.getAttribute(name)),
      ],
    ]);
    expect(trees(drawn(svg), ["data-selected"])).toEqual(exported(text));
    expect(holdingMarks(svg)).toEqual([BLOCK_HOLDS, holds("frame", idAddress("group_1"))]);
    expect(document.querySelectorAll(".tilie-block[data-contains-selection]").length).toBe(1);
  });

  it("renders text and attribute values as text, never as markup", () => {
    const name = '<b id="x">C♯ & D♭</b>';
    const text: Descriptor = {
      tag: "text",
      attrs: [
        ["data-id", 'a"<b>'],
        ["x", 1.5],
      ],
      x: 1.5,
      y: 0,
      anchor: "start",
      text: name,
      source: { element: 0, type: "name", address: { id: 'a"<b>' }, role: "primary" },
    };
    const svg = render({ ...fixture("bare"), scale: 1 }, [], [], [text]);

    expect(trees(svg.children)).toEqual([
      {
        tag: "text",
        namespace: SVG,
        attrs: [
          ["data-id", 'a"<b>'],
          ["x", "1.5"],
        ],
        text: name,
      },
    ]);
    expect(svg.querySelectorAll("b").length).toBe(0);
  });
});

describe("roving", () => {
  /** A toolbar of buttons `a`, `b` (disabled) and `c`, with `roving` attached. */
  function toolbar(orientation?: "vertical") {
    const element = document.createElement("div");
    element.setAttribute("role", "toolbar");
    if (orientation !== undefined) element.setAttribute("aria-orientation", orientation);
    for (const name of ["a", "b", "c"]) {
      const button = document.createElement("button");
      button.textContent = name;
      button.disabled = name === "b";
      element.append(button);
    }
    document.body.append(element);
    const [a, b, c] = Array.from(element.querySelectorAll("button"));
    if (a === undefined || b === undefined || c === undefined) throw new Error("no buttons");
    const detach = roving(element);
    return { element, a, b, c, detach };
  }

  function press(key: string): void {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  }

  it("is one tab stop and moves focus by arrows, Home and End over the enabled buttons", () => {
    const { a, b, c } = toolbar();
    // b is disabled: never focused, never the tab stop.
    expect([a.tabIndex, c.tabIndex]).toEqual([0, -1]);

    a.focus();
    press("ArrowRight");
    expect(document.activeElement).toBe(c);
    expect([a.tabIndex, c.tabIndex]).toEqual([-1, 0]);
    press("ArrowRight");
    expect(document.activeElement).toBe(a);
    press("ArrowLeft");
    expect(document.activeElement).toBe(c);
    press("Home");
    expect(document.activeElement).toBe(a);
    press("End");
    expect(document.activeElement).toBe(c);
    expect(document.activeElement).not.toBe(b);
  });

  it("moves by ArrowDown and ArrowUp in a vertical toolbar, not by ArrowRight and ArrowLeft", () => {
    const { a, c } = toolbar("vertical");
    a.focus();
    press("ArrowDown");
    expect(document.activeElement).toBe(c);
    press("ArrowDown");
    expect(document.activeElement).toBe(a);
    press("ArrowUp");
    expect(document.activeElement).toBe(c);
    press("ArrowRight");
    expect(document.activeElement).toBe(c);
    press("ArrowLeft");
    expect(document.activeElement).toBe(c);
  });

  it("hands the tab stop on when its button is disabled, and lets go when detached", async () => {
    const { a, c, detach } = toolbar();
    c.focus();
    expect([a.tabIndex, c.tabIndex]).toEqual([-1, 0]);
    c.disabled = true;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(a.tabIndex).toBe(0);

    detach?.();
    a.focus();
    press("ArrowRight");
    expect(document.activeElement).toBe(a);
  });
});
