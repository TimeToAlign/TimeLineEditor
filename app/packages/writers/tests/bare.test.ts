/** `bare` as SVG and TikZ, byte for byte; the texts are derived in tests/README.md. */

import { describe, expect, it } from "vitest";
import { writeSvg, writeTikz } from "../src/index.ts";
import { bare, BARE_SVG as SVG, BARE_TIKZ as TIKZ } from "./support.ts";

const placed = [{ drawing: bare(), x: 0, y: 0, scale: 1 }];

describe("bare", () => {
  it("writes the derived SVG", () => {
    expect(writeSvg(placed)).toBe(SVG);
  });

  it("writes the derived TikZ", () => {
    expect(writeTikz(placed, { fontDirectory: "/fonts" })).toBe(TIKZ);
  });

  it("writes the tikzpicture alone without standalone, and . as the default font directory", () => {
    const lines = TIKZ.split("\n");
    const picture = lines.slice(
      lines.indexOf("\\begin{tikzpicture}[x=1pt,y=1pt,miter limit=4,font=\\sffamily]"),
      lines.indexOf("\\end{tikzpicture}") + 1,
    );
    expect(writeTikz(placed, { standalone: false, fontDirectory: "/fonts" })).toBe(
      `${picture.join("\n")}\n`,
    );
    expect(writeTikz(placed).split("\n").slice(2, 4)).toEqual([
      '\\directlua{luaotfload.add_fallback("music", {"[./NotoMusic-Regular.ttf]:mode=node;"})}',
      "\\setsansfont{DejaVuSans.ttf}[Path=./,Kerning=Off,Ligatures={TeXOff,NoCommon},RawFeature={fallback=music}]",
    ]);
  });
});
