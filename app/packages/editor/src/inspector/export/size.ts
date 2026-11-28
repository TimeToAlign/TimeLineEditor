/**
 * The size of an exported PNG image: a page of canvas units, CSS pixels at
 * 96 per inch, drawn at a scale, and what browsers can draw.
 */

/** CSS pixels per inch: the resolution of a page drawn at scale 1. */
export const CSS_DPI = 96;

/** The longest side a canvas draws in Chromium, Firefox and Safari on the desktop. */
export const MAX_SIDE = 32767;

/** The most pixels a canvas draws in all in those browsers. */
export const MAX_AREA = 268_435_456;

/** The most pixels in all Safari on iPhone and iPad draws. */
export const SAFE_AREA = 16_777_216;

/** An image's size in pixels and the resolution its scale stands for. */
export interface PngSize {
  readonly width: number;
  readonly height: number;
  readonly dpi: number;
}

/** What may be done with an image of a size: draw it, draw it with a warning, or refuse it. */
export type SizeVerdict =
  | { readonly level: "fine" }
  | { readonly level: "warning"; readonly text: string }
  | { readonly level: "refused"; readonly text: string };

/** Whether `scale` is a scale: finite and above 0. */
export function isScale(scale: number): boolean {
  return Number.isFinite(scale) && scale > 0;
}

const scaleOrNull = (scale: number): number | null => (isScale(scale) ? scale : null);

/** The image of a page `pageWidth × pageHeight` drawn at `scale`, each side rounded to a pixel. */
export function pngSize(pageWidth: number, pageHeight: number, scale: number): PngSize {
  return {
    width: Math.round(pageWidth * scale),
    height: Math.round(pageHeight * scale),
    dpi: CSS_DPI * scale,
  };
}

/** The scale drawing a page `pageWidth` wide `width` pixels wide; `null` where there is none. */
export function scaleForWidth(pageWidth: number, width: number): number | null {
  return scaleOrNull(width / pageWidth);
}

/** The scale drawing a page `pageHeight` high `height` pixels high; `null` where there is none. */
export function scaleForHeight(pageHeight: number, height: number): number | null {
  return scaleOrNull(height / pageHeight);
}

/** The scale drawing a page at `dpi` pixels per inch; `null` where there is none. */
export function scaleForDpi(dpi: number): number | null {
  return scaleOrNull(dpi / CSS_DPI);
}

/** Whether an image of `size` can be drawn, and in every browser. */
export function sizeVerdict({ width, height }: Pick<PngSize, "width" | "height">): SizeVerdict {
  const pixels = `The image would be ${width} × ${height} pixels;`;
  if (width < 1 || height < 1) {
    return { level: "refused", text: `${pixels} it needs at least one pixel a side.` };
  }
  if (width > MAX_SIDE || height > MAX_SIDE) {
    return {
      level: "refused",
      text: `${pixels} browsers draw at most ${MAX_SIDE} pixels a side.`,
    };
  }
  if (width * height > MAX_AREA) {
    return {
      level: "refused",
      text: `${pixels} browsers draw at most ${MAX_AREA} pixels in all.`,
    };
  }
  if (width * height > SAFE_AREA) {
    return {
      level: "warning",
      text: "Safari on iPhone and iPad cannot draw an image this large.",
    };
  }
  return { level: "fine" };
}
