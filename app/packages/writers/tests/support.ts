/** Drawings of the fixtures and hand-built drawings for the writers. */

import {
  BUNDLE_ADDRESS,
  type ElementAddress,
  idAddress,
  type Part,
  partAddress,
} from "@timetoalign/tilie-core";
import {
  type Drawing,
  type DrawnElement,
  INITIAL_STYLE,
  type LineElement,
  type Style,
} from "@timetoalign/tilie-layout";

import type { Graphical } from "@timetoalign/timetoshare";

export {
  drawingsDirectory,
  fixturesDirectory,
  fontDirectory,
  inputsText,
  loadFixture,
  reviewCases,
} from "../scripts/review-cases.ts";

/** The address `{id}` with the part words `part`, built by core's address builders (section 2.2). */
export function at(id: string, ...part: Part[]): ElementAddress {
  return part.reduce(partAddress, idAddress(id));
}

/**
 * An application layer hiding every ancestor card (section 8.8), which the
 * defaults show: a drawing of a test whose subject is not the ancestor card
 * keeps the points derived without it, the cards taking no room.
 */
export const HIDDEN_ANCESTOR_CARDS: Graphical = {
  rules: [{ select: { element: "ancestor_card" }, set: { display: "none" } }],
};

export function style(changes: Partial<Style> = {}): Style {
  return { ...INITIAL_STYLE, ...changes };
}

/** A drawing `width` by `height` holding `elements` after its background. */
export function boxed(
  width: number,
  height: number,
  background: Style,
  ...elements: DrawnElement[]
): Drawing {
  return {
    width,
    height,
    origin: { x: 0, y: 0 },
    boxes: [],
    axes: [],
    elisions: [],
    elements: [
      { type: "block", address: BUNDLE_ADDRESS, style: background, width, height },
      ...elements,
    ],
    unmapped: [],
  };
}

/** A synthetic drawing of `height` 30 and width 60 holding `elements` after its block. */
export function synthetic(...elements: DrawnElement[]): Drawing {
  return boxed(60, 30, style(), ...elements);
}

const BLACK = style({ fill: "#000000" });
const CARD = style({
  fill: "#FFFFFF",
  stroke: "#C4C9D1",
  "stroke-width": 0.75,
  rx: 5,
  shadow: "#B8BEC8",
});
const LOGICAL = style({ stroke: "#00CC00", fill: "#00CC00", "stroke-width": 3 });

/**
 * The drawing of the timeline file `bare`, built from its derivation by hand
 * from the specification (tests/README.md).
 */
export function bare(): Drawing {
  const [x0, xe, y] = [49.5771484375, 449.5771484375, 22.40234375];
  // The coordinate label of `bare`'s named timestamp `id`: `origin` or `length`.
  const label = (id: string, x: number, text: string): DrawnElement => ({
    type: "label",
    address: at(id, "coordinate"),
    style: style({ fill: "#000000", "font-size": 9 }),
    x,
    baseline: 47.25634765625,
    anchor: "middle",
    text,
  });
  return boxed(
    476.5771484375,
    67.37890625,
    style({ fill: "#F3F4F6", rx: 10 }),
    {
      type: "card",
      address: at("bare", "card"),
      style: CARD,
      x: 8,
      y: 8,
      width: 458.5771484375,
      height: 49.37890625,
      shadowOffset: 2,
    },
    {
      type: "timeline",
      address: at("bare"),
      style: LOGICAL,
      xs: x0,
      xe,
      y,
      start: "circle",
      end: "arrowhead",
      cuts: [],
    },
    {
      type: "wedge",
      address: at("timestamp_1"),
      style: BLACK,
      x: x0,
      yt: 23.90234375,
      corners: [
        { dx: -3, y: 36.90234375 },
        { dx: 3, y: 36.90234375 },
      ],
    },
    {
      type: "wedge",
      address: at("timestamp_2"),
      style: BLACK,
      x: xe,
      yt: 23.90234375,
      corners: [
        { dx: -3, y: 36.90234375 },
        { dx: 3, y: 36.90234375 },
      ],
    },
    {
      type: "name",
      address: at("bare", "name"),
      style: style({ fill: "#000000", "font-size": 11 }),
      x: 16,
      baseline: 26.21044921875,
      anchor: "start",
      text: "Bare",
    },
    label("timestamp_1", x0, "0 ♩"),
    label("timestamp_2", xe, "8 ♩"),
  );
}

/** A line of `everything()`. */
function line(
  type: LineElement["type"],
  address: ElementAddress,
  [xs, xe, y]: readonly [number, number, number],
  start: LineElement["start"],
  end: LineElement["end"],
  changes: Partial<Style> = {},
): LineElement {
  return { type, address, style: { ...LOGICAL, ...changes }, xs, xe, y, start, end, cuts: [] };
}

/** `bare` placed alone as SVG, derived in tests/README.md. */
export const BARE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="508.5771" height="99.3789" viewBox="0 0 508.5771 99.3789" font-family="DejaVu Sans, Noto Music" text-rendering="geometricPrecision" style="font-kerning:none;font-variant-ligatures:none">
<g transform="translate(16 16)">
<rect x="0" y="0" width="476.5771" height="67.3789" rx="10" fill="#F3F4F6"/>
<rect data-id="bare" data-part="card" x="10" y="10" width="458.5771" height="49.3789" rx="5" fill="#B8BEC8"/>
<rect data-id="bare" data-part="card" x="8" y="8" width="458.5771" height="49.3789" rx="5" fill="#FFFFFF" stroke="#C4C9D1" stroke-width="0.75"/>
<line data-id="bare" x1="49.5771" y1="22.4023" x2="449.5771" y2="22.4023" stroke="#00CC00" stroke-width="3"/>
<circle data-id="bare" cx="49.5771" cy="22.4023" r="3" fill="#00CC00"/>
<polygon data-id="bare" points="458.5771,22.4023 449.5771,17.9023 449.5771,26.9023" fill="#00CC00"/>
<polygon data-id="timestamp_1" points="49.5771,23.9023 46.5771,36.9023 52.5771,36.9023" fill="#000000"/>
<polygon data-id="timestamp_2" points="449.5771,23.9023 446.5771,36.9023 452.5771,36.9023" fill="#000000"/>
<text data-id="bare" data-part="name" x="16" y="26.2104" text-anchor="start" font-size="11" fill="#000000">Bare</text>
<text data-id="timestamp_1" data-part="coordinate" x="49.5771" y="47.2563" text-anchor="middle" font-size="9" fill="#000000">0 ♩</text>
<text data-id="timestamp_2" data-part="coordinate" x="449.5771" y="47.2563" text-anchor="middle" font-size="9" fill="#000000">8 ♩</text>
</g>
</svg>
`;

/** `bare` placed alone as standalone TikZ with the font directory `/fonts`, derived in tests/README.md. */
export const BARE_TIKZ = `\\documentclass{standalone}
\\usepackage{fontspec}
\\directlua{luaotfload.add_fallback("music", {"[/fonts/NotoMusic-Regular.ttf]:mode=node;"})}
\\setsansfont{DejaVuSans.ttf}[Path=/fonts/,Kerning=Off,Ligatures={TeXOff,NoCommon},RawFeature={fallback=music}]
\\usepackage{tikz}
\\begin{document}
\\begin{tikzpicture}[x=1pt,y=1pt,miter limit=4,font=\\sffamily]
\\definecolor{ts000000}{HTML}{000000}
\\definecolor{ts00CC00}{HTML}{00CC00}
\\definecolor{tsB8BEC8}{HTML}{B8BEC8}
\\definecolor{tsC4C9D1}{HTML}{C4C9D1}
\\definecolor{tsF3F4F6}{HTML}{F3F4F6}
\\definecolor{tsFFFFFF}{HTML}{FFFFFF}
\\begin{scope}[shift={(16,16)}]
\\path[rounded corners=10pt,fill=tsF3F4F6] (0,0) rectangle (476.5771,67.3789);
\\path[rounded corners=5pt,fill=tsB8BEC8] (10,8) rectangle (468.5771,57.3789);
\\path[rounded corners=5pt,fill=tsFFFFFF,draw=tsC4C9D1,line width=0.75pt] (8,10) rectangle (466.5771,59.3789);
\\path[draw=ts00CC00,line width=3pt] (49.5771,44.9766) -- (449.5771,44.9766);
\\path[fill=ts00CC00] (49.5771,44.9766) circle[radius=3];
\\path[fill=ts00CC00] (458.5771,44.9766) -- (449.5771,49.4766) -- (449.5771,40.4766) -- cycle;
\\path[fill=ts000000] (49.5771,43.4766) -- (46.5771,30.4766) -- (52.5771,30.4766) -- cycle;
\\path[fill=ts000000] (449.5771,43.4766) -- (446.5771,30.4766) -- (452.5771,30.4766) -- cycle;
\\node[anchor=base west,inner sep=0,font=\\sffamily\\fontsize{11}{12.8047}\\selectfont,text=ts000000] at (16,41.1685) {Bare};
\\node[anchor=base,inner sep=0,font=\\sffamily\\fontsize{9}{10.4766}\\selectfont,text=ts000000] at (49.5771,20.1226) {0 ♩};
\\node[anchor=base,inner sep=0,font=\\sffamily\\fontsize{9}{10.4766}\\selectfont,text=ts000000] at (449.5771,20.1226) {8 ♩};
\\end{scope}
\\end{tikzpicture}
\\end{document}
`;

/**
 * A drawing holding every kind of element, with TeX specials, a code point
 * of DejaVu Sans (`♩`) and one only Noto Music draws (`𝅝`) in its texts.
 */
export function everything(): Drawing {
  const blue = { stroke: "#0050EF", fill: "#0050EF", "stroke-width": 2 };
  return boxed(
    200,
    130,
    style({ fill: "#F3F4F6", rx: 10 }),
    {
      type: "frame",
      address: at("g"),
      style: style({ fill: "#FFFFFF", stroke: "#D1D5DB", rx: 6 }),
      x: 8,
      y: 8,
      width: 184,
      height: 114,
      shadowOffset: 0,
    },
    {
      type: "name",
      address: at("g", "name"),
      style: style({ fill: "#000000", "font-size": 11 }),
      x: 16,
      baseline: 20,
      anchor: "start",
      text: " \\~^#$%&_{}  ♩ 𝅝 ",
    },
    {
      type: "card",
      address: at("c", "card"),
      style: CARD,
      x: 16,
      y: 26,
      width: 168,
      height: 88,
      shadowOffset: 2,
    },
    line("ancestor", at("a"), [40, 160, 40], "chevrons", "chevrons", { opacity: 0.35 }),
    line("timeline", at("c"), [52, 148, 56], "circle", "diamond"),
    line("child", at("d"), [60, 100, 68], "circle", "open", { ...blue, "stroke-dasharray": "3 3" }),
    line("child", at("e"), [100, 140, 74], "circle", "circle", blue),
    line("child", at("f"), [60, 120, 80], "circle", "arrowhead", blue),
    {
      type: "map",
      address: at("m"),
      style: style({ stroke: "#0050EF", "stroke-dasharray": "1 1" }),
      xs: 60,
      xe: 100,
      yc: 64,
      spacing: 2,
      cuts: [],
    },
    {
      type: "region",
      address: at("r"),
      style: style({ stroke: "#000000" }),
      x1: 60,
      x2: 100,
      xm: 80,
      yb: 90,
      ya: 96,
      cuts: [],
    },
    {
      type: "jump",
      address: at("j"),
      style: style({ stroke: "#000000", fill: "#000000" }),
      start: [70, 50],
      c1: [80, 44],
      c2: [100, 44],
      tip: [110, 50],
      base: [108, 48],
      corners: [
        [106, 50],
        [110, 46],
      ],
    },
    {
      type: "break",
      address: at("k"),
      style: style({ stroke: "#FF0000", "stroke-dasharray": "2" }),
      x: 120,
      y1: 30,
      y2: 110,
    },
    {
      type: "boundary",
      address: at("s", "start"),
      style: style({ stroke: "#000000" }),
      x: 90,
      ticks: [{ y1: 52, y2: 60 }],
    },
    {
      type: "cross_section",
      address: at("t", "line"),
      style: style({ stroke: "#1BA1E2", "stroke-dasharray": "3 3" }),
      x: 70,
      y1: 56,
      y2: 34,
    },
    {
      type: "wedge",
      address: at("c", "start"),
      style: BLACK,
      x: 52,
      yt: 57.5,
      corners: [
        { dx: -3, y: 70.5 },
        { dx: 3, y: 70.5 },
      ],
    },
    {
      type: "elision",
      address: at("c", "elision"),
      style: style({
        fill: "#F2F2F2",
        stroke: "#9CA3AF",
        "stroke-width": 1,
        "stroke-dasharray": "2 2",
      }),
      x1: 150,
      x2: 160,
      yt: 26,
      yb: 114,
      continuations: [56],
      elided: { timeline: "c", start: 0, end: 1 },
      origin: "default",
    },
    {
      type: "ellipsis",
      address: at("c", "elision", "ellipsis"),
      style: BLACK,
      x: 155,
      y: 56,
      r: 2,
      spacing: 6,
    },
    {
      type: "label",
      address: at("c", "start", "label"),
      style: style({ fill: "#000000", "font-size": 9, opacity: 0.5 }),
      x: 52,
      baseline: 104,
      anchor: "middle",
      text: "0 ♩",
    },
  );
}
