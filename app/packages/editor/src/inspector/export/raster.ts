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

/**
 * `svgText` drawn as a PNG image `width × height` pixels, on white or on
 * nothing.
 *
 * @throws {RasterError} (a rejection) if the browser cannot decode the SVG,
 *   make the canvas, or encode the image.
 */
export async function rasterize(
  svgText: string,
  width: number,
  height: number,
  background: Background,
): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
  try {
    const image = new Image(width, height);
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new RasterError("decode", "The browser could not draw the SVG as an image.");
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context === null) {
      throw new RasterError(
        "canvas",
        `The browser could not make a canvas of ${width} × ${height} pixels.`,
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
        `The browser could not encode an image of ${width} × ${height} pixels.`,
      );
    }
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
