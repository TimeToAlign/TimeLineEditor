/** The cut and embedded fonts of SVG and TikZ; the expectations are derived in tests/README.md. */

import { describe, expect, it } from "vitest";
import { type Cut, page, writeSvg, writeTikz } from "../src/index.ts";
import { BARE_SVG, BARE_TIKZ, bare, boxed, style } from "./support.ts";

const alone = [{ drawing: bare(), x: 0, y: 0, scale: 1 }];
const pair = [
  { drawing: bare(), x: 10, y: 20, scale: 1 },
  { drawing: boxed(100.25, 50, style()), x: -30, y: 5, scale: 2 },
];
const CUT: Cut = { x: 40, y: 10, width: 200, height: 30 };
const FRACTIONAL: Cut = { x: -30.5, y: 4.25, width: 100.125, height: 60.0625 };
const FONTS = { text: "VA==", music: "TQ==" };

const ROOT =
  '<svg xmlns="http://www.w3.org/2000/svg" width="232" height="62" viewBox="0 0 232 62" font-family="DejaVu Sans, Noto Music" text-rendering="geometricPrecision" style="font-kerning:none;font-variant-ligatures:none">';
const STYLE =
  '<style>@font-face{font-family:"DejaVu Sans";src:url(data:font/ttf;base64,VA==)}@font-face{font-family:"Noto Music";src:url(data:font/ttf;base64,TQ==)}</style>';
const CLIP_PATH = '<clipPath id="cut"><rect x="16" y="16" width="200" height="30"/></clipPath>';
const CLIPPED = '<g clip-path="url(#cut)">';

/** `bare`'s eleven descriptor lines, between its `<g>` and `</g>`. */
const DESCRIPTORS = BARE_SVG.split("\n").slice(2, 13);
const text = (lines: readonly string[]) => `${lines.join("\n")}\n`;

describe("the cut", () => {
  it("makes the page the cut plus the margin and reports the clip", () => {
    const sheet = page(alone, CUT);
    expect([sheet.width, sheet.height]).toEqual([232, 62]);
    expect(sheet.drawings.map((item) => [item.pageX, item.pageY])).toEqual([[-24, 6]]);
    expect(sheet.clip).toEqual({ x: 16, y: 16, width: 200, height: 30 });
    expect(page(alone).clip).toBe(null);
  });

  it("writes the clipped SVG", () => {
    expect(DESCRIPTORS).toHaveLength(11);
    expect(writeSvg(alone, { cut: CUT })).toBe(
      text([
        ROOT,
        CLIP_PATH,
        CLIPPED,
        '<g transform="translate(-24 6)">',
        ...DESCRIPTORS,
        "</g>",
        "</g>",
        "</svg>",
      ]),
    );
  });

  it("writes the clipped TikZ, in a document and in a picture", () => {
    const lines = BARE_TIKZ.split("\n");
    const colours = lines.indexOf("\\definecolor{tsFFFFFF}{HTML}{FFFFFF}");
    const scope = lines.indexOf("\\begin{scope}[shift={(16,16)}]");
    expect([colours, scope]).toEqual([12, 13]);
    const expected = [
      ...lines.slice(0, colours + 1),
      "\\path[use as bounding box] (0,0) rectangle (232,62);",
      "\\clip (16,16) rectangle (216,46);",
      "\\begin{scope}[shift={(-24,-11.3789)}]",
      ...lines.slice(scope + 1),
    ];
    expect(writeTikz(alone, { fontDirectory: "/fonts", cut: CUT })).toBe(expected.join("\n"));
    const picture = expected.slice(
      expected.indexOf("\\begin{tikzpicture}[x=1pt,y=1pt,miter limit=4,font=\\sffamily]"),
      expected.indexOf("\\end{tikzpicture}") + 1,
    );
    expect(writeTikz(alone, { standalone: false, cut: CUT })).toBe(text(picture));
  });

  it("places several drawings by a fractional cut", () => {
    const sheet = page(pair, FRACTIONAL);
    expect([sheet.width, sheet.height]).toEqual([132.125, 92.0625]);
    expect(sheet.drawings.map((item) => [item.pageX, item.pageY])).toEqual([
      [56.5, 31.75],
      [16.5, 16.75],
    ]);
    expect(sheet.clip).toEqual({ x: 16, y: 16, width: 100.125, height: 60.0625 });
    const svg = writeSvg(pair, { cut: FRACTIONAL }).split("\n");
    expect(svg[0]).toContain('width="132.125" height="92.0625" viewBox="0 0 132.125 92.0625"');
    expect(svg[1]).toBe(
      '<clipPath id="cut"><rect x="16" y="16" width="100.125" height="60.0625"/></clipPath>',
    );
    expect(svg[2]).toBe(CLIPPED);
    expect(svg.filter((line) => line.startsWith("<g transform"))).toEqual([
      '<g transform="translate(56.5 31.75)">',
      '<g transform="translate(16.5 16.75) scale(2)">',
    ]);
    expect(svg.slice(-4)).toEqual(["</g>", "</g>", "</svg>", ""]);
    const tikz = writeTikz(pair, { cut: FRACTIONAL }).split("\n");
    expect(tikz.filter((line) => /^\\(path\[use|clip |begin\{scope\})/.test(line))).toEqual([
      "\\path[use as bounding box] (0,0) rectangle (132.125,92.0625);",
      "\\clip (16,16) rectangle (116.125,76.0625);",
      "\\begin{scope}[shift={(56.5,-7.0664)}]",
      "\\begin{scope}[shift={(16.5,-24.6875)},scale=2,transform shape]",
    ]);
  });

  it.each([
    ["width 0", { ...CUT, width: 0 }],
    ["height 0", { ...CUT, height: 0 }],
    ["width -1", { ...CUT, width: -1 }],
    ["width NaN", { ...CUT, width: Number.NaN }],
    ["height Infinity", { ...CUT, height: Number.POSITIVE_INFINITY }],
    ["x NaN", { ...CUT, x: Number.NaN }],
    ["y -Infinity", { ...CUT, y: Number.NEGATIVE_INFINITY }],
  ])("is refused with %s", (_, cut) => {
    expect(() => page(alone, cut)).toThrow(RangeError);
    expect(() => writeSvg(alone, { cut })).toThrow(RangeError);
    expect(() => writeTikz(alone, { cut })).toThrow(RangeError);
  });

  it("refuses an empty page with a cut too", () => {
    expect(() => page([], CUT)).toThrow(RangeError);
  });
});

describe("embedded fonts", () => {
  it("writes the style line after the svg line", () => {
    const lines = BARE_SVG.split("\n");
    expect(writeSvg(alone, { fonts: FONTS })).toBe([lines[0], STYLE, ...lines.slice(1)].join("\n"));
  });

  it("writes the style before the clip path", () => {
    expect(writeSvg(alone, { cut: CUT, fonts: FONTS })).toBe(
      text([
        ROOT,
        STYLE,
        CLIP_PATH,
        CLIPPED,
        '<g transform="translate(-24 6)">',
        ...DESCRIPTORS,
        "</g>",
        "</g>",
        "</svg>",
      ]),
    );
  });
});
