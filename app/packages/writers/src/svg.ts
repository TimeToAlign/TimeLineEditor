/**
 * `writeSvg(placed, options)`: the SVG profile (`docs/drawing.md` in TimeToShare,
 * section 7.3).
 */

import {
  type AttributeValue,
  type Descriptor,
  type PathCommand,
  toDescriptors,
} from "./descriptors.ts";
import { type Cut, formatNumber, type Placed, page } from "./page.ts";

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(text: string): string {
  return escapeXml(text).replace(/"/g, "&quot;");
}

function isPath(value: AttributeValue): value is readonly PathCommand[] {
  return Array.isArray(value) && value.length > 0 && !Array.isArray(value[0]);
}

/** An attribute value as SVG writes it. */
export function attributeText(value: AttributeValue): string {
  if (typeof value === "number") return formatNumber(value);
  if (typeof value === "string") return escapeAttribute(value);
  if (isPath(value)) {
    return value
      .map(
        ({ command, points }) =>
          `${command}${points.map(([x, y]) => `${formatNumber(x)} ${formatNumber(y)}`).join(" ")}`,
      )
      .join("");
  }
  return value.map(([x, y]) => `${formatNumber(x)},${formatNumber(y)}`).join(" ");
}

/** One descriptor as one line of SVG. */
export function descriptorSvg({ tag, attrs, text }: Descriptor): string {
  const attributes = attrs.map(([name, value]) => ` ${name}="${attributeText(value)}"`).join("");
  return text === null
    ? `<${tag}${attributes}/>`
    : `<${tag}${attributes}>${escapeXml(text)}</${tag}>`;
}

/** The two font files as standard padded base64 without line breaks. */
export interface EmbeddedFonts {
  /** DejaVuSans.ttf. */
  readonly text: string;
  /** NotoMusic-Regular.ttf. */
  readonly music: string;
}

/** The SVG options. */
export interface SvgOptions {
  /** The rectangle of the canvas to draw, everything outside it clipped. */
  readonly cut?: Cut;
  /** The fonts to embed as `@font-face` rules, given as base64; the writer reads no file. */
  readonly fonts?: EmbeddedFonts;
}

/** Write placed drawings as one SVG page. */
export function writeSvg(placed: readonly Placed[], options: SvgOptions = {}): string {
  const { cut, fonts } = options;
  const sheet = page(placed, cut);
  const width = formatNumber(sheet.width);
  const height = formatNumber(sheet.height);
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="DejaVu Sans, Noto Music" text-rendering="geometricPrecision" style="font-kerning:none;font-variant-ligatures:none">`,
  ];
  if (fonts !== undefined) {
    lines.push(
      `<style>@font-face{font-family:"DejaVu Sans";src:url(data:font/ttf;base64,${fonts.text})}@font-face{font-family:"Noto Music";src:url(data:font/ttf;base64,${fonts.music})}</style>`,
    );
  }
  const { clip } = sheet;
  if (clip !== null) {
    lines.push(
      `<clipPath id="cut"><rect x="${formatNumber(clip.x)}" y="${formatNumber(clip.y)}" width="${formatNumber(clip.width)}" height="${formatNumber(clip.height)}"/></clipPath>`,
      '<g clip-path="url(#cut)">',
    );
  }
  for (const item of sheet.drawings) {
    const scale = item.scale === 1 ? "" : ` scale(${formatNumber(item.scale)})`;
    lines.push(
      `<g transform="translate(${formatNumber(item.pageX)} ${formatNumber(item.pageY)})${scale}">`,
    );
    // One push per element: a spread passes every element as an argument, which overflows the
    // call stack on a large drawing.
    for (const descriptor of toDescriptors(item.drawing)) lines.push(descriptorSvg(descriptor));
    lines.push("</g>");
  }
  if (clip !== null) lines.push("</g>");
  lines.push("</svg>");
  return `${lines.join("\n")}\n`;
}
