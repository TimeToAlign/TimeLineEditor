/**
 * An SVG drawn into a PNG image by the browser: decoded as an image and
 * painted on a canvas. The SVG must carry its fonts, since an SVG drawn as
 * an image loads nothing from outside.
 */

/** The step of a rasterisation that failed. */
export type RasterErrorCode = "decode" | "canvas" | "encode";

/** A rasterisation that failed: the step, and what to tell the viewer. */
export class RasterError extends Error {
  readonly code: RasterErrorCode;

  constructor(code: RasterErrorCode, message: string) {
    super(message);
    this.name = "RasterError";
    this.code = code;
  }
}

/** The background painted under the drawing. */
export type Background = "transparent" | "white";

/** The eight bytes every PNG file starts with. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

/** The metres in an inch. */
const METRES_PER_INCH = 0.0254;

/** The CRC-32 table of PNG's chunk checksums (ISO 3309, polynomial 0xEDB88320). */
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

/** The CRC-32 of `bytes`. */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** The PNG chunk of type `type` holding `data`: its length, type, data and CRC. */
function chunk(type: string, data: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(12 + data.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index += 1) bytes[4 + index] = type.charCodeAt(index);
  bytes.set(data, 8);
  view.setUint32(8 + data.length, crc32(bytes.subarray(4, 8 + data.length)));
  return bytes;
}

/**
 * The PNG file `png` stating its resolution as `dpi` pixels per inch: a
 * `pHYs` chunk of `round(dpi / 0.0254)` pixels per metre on both axes, unit
 * 1 (the metre), right after the `IHDR` chunk; a `pHYs` chunk `png` held is
 * left out. Every other chunk is kept byte for byte, in its order.
 *
 * @throws {RasterError} (code `encode`) if `png` is not a PNG file whose first chunk is `IHDR`.
 */
export function withResolution(png: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const typeAt = (offset: number) => String.fromCharCode(...png.subarray(offset + 4, offset + 8));
  const isPng =
    png.length >= 8 + 12 + 13 &&
    PNG_SIGNATURE.every((byte, index) => png[index] === byte) &&
    typeAt(8) === "IHDR";
  if (!isPng) throw new RasterError("encode", "the browser wrote no PNG image.");
  const perMetre = Math.round(dpi / METRES_PER_INCH);
  const data = new Uint8Array(9);
  new DataView(data.buffer).setUint32(0, perMetre);
  new DataView(data.buffer).setUint32(4, perMetre);
  data[8] = 1;
  const parts: Uint8Array[] = [png.subarray(0, 8)];
  for (let offset = 8; offset + 12 <= png.length; ) {
    const end = offset + 12 + view.getUint32(offset);
    if (typeAt(offset) !== "pHYs") parts.push(png.subarray(offset, end));
    if (typeAt(offset) === "IHDR") parts.push(chunk("pHYs", data));
    offset = end;
  }
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    result.set(part, at);
    at += part.length;
  }
  return result;
}

/**
 * `svgText` drawn as a PNG image `width × height` pixels, on white or on
 * nothing, stating `dpi` as its resolution (`withResolution`).
 *
 * @throws {RasterError} (a rejection) if the browser cannot decode the SVG,
 *   make the canvas, or encode the image.
 */
export async function rasterize(
  svgText: string,
  width: number,
  height: number,
  background: Background,
  dpi: number,
): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
  try {
    const image = new Image(width, height);
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new RasterError("decode", "the browser could not draw the SVG as an image.");
    }
    // Chromium resolves the decoding before the second embedded font (Noto Music, which
    // only the glyphs DejaVu Sans lacks use, so it is asked for once the first has loaded)
    // has arrived, and draws those glyphs blank; on the next frame it draws them.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context === null) {
      throw new RasterError(
        "canvas",
        `the browser could not make a canvas of ${width} × ${height} pixels.`,
      );
    }
    if (background === "white") {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (blob === null) {
      throw new RasterError(
        "encode",
        `the browser could not encode an image of ${width} × ${height} pixels.`,
      );
    }
    const bytes = withResolution(new Uint8Array(await blob.arrayBuffer()), dpi);
    return new Blob([bytes], { type: "image/png" });
  } finally {
    URL.revokeObjectURL(url);
  }
}
