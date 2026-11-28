/** The PNG size of a graphic export; the expected values are derived in `README.md` ("Graphic export"). */

import { describe, expect, it } from "vitest";
import {
  isScale,
  MAX_AREA,
  MAX_SIDE,
  pngSize,
  SAFE_AREA,
  scaleForDpi,
  scaleForHeight,
  scaleForWidth,
  sizeVerdict,
} from "../src/inspector/export/size.ts";

describe("the PNG size", () => {
  it("multiplies the page by the scale, rounding each side", () => {
    expect(pngSize(400, 300, 2)).toEqual({ width: 800, height: 600, dpi: 192 });
    expect(pngSize(400, 300, 0.25)).toEqual({ width: 100, height: 75, dpi: 24 });
    expect(pngSize(508.5771484375, 99.37890625, 2)).toEqual({ width: 1017, height: 199, dpi: 192 });
  });

  it("goes back to a scale from a width, a height and a resolution", () => {
    expect(scaleForWidth(400, 1000)).toBe(2.5);
    expect(pngSize(400, 300, 2.5)).toEqual({ width: 1000, height: 750, dpi: 240 });
    expect(scaleForHeight(300, 450)).toBe(1.5);
    expect(pngSize(400, 300, 1.5)).toEqual({ width: 600, height: 450, dpi: 144 });
    expect(scaleForDpi(300)).toBe(3.125);
    expect(pngSize(400, 300, 3.125)).toEqual({ width: 1250, height: 938, dpi: 300 });
  });

  it("gives back the value typed on every round trip", () => {
    const [pw, ph] = [508.5771484375, 99.37890625];
    for (const width of [1, 17, 1000, 1017, 4096, 16384]) {
      expect([width, pngSize(pw, ph, scaleForWidth(pw, width) ?? 0).width]).toEqual([width, width]);
    }
    for (const height of [1, 99, 199, 1000]) {
      const scale = scaleForHeight(ph, height) ?? 0;
      expect([height, pngSize(pw, ph, scale).height]).toEqual([height, height]);
    }
    for (const dpi of [72, 96, 150, 300, 600]) {
      expect([dpi, pngSize(pw, ph, scaleForDpi(dpi) ?? 0).dpi]).toEqual([dpi, dpi]);
    }
  });

  it("takes only finite scales above 0", () => {
    expect([
      scaleForWidth(400, 0),
      scaleForWidth(400, -5),
      scaleForWidth(400, Number.NaN),
      scaleForHeight(300, Number.POSITIVE_INFINITY),
      scaleForDpi(0),
      scaleForDpi(-96),
    ]).toEqual([null, null, null, null, null, null]);
    expect(
      [2, 0.001, 0, -1, Number.NaN, Number.POSITIVE_INFINITY].map((scale) => isScale(scale)),
    ).toEqual([true, true, false, false, false, false]);
  });
});

describe("the verdict on a size", () => {
  it("states the limits", () => {
    expect([MAX_SIDE, MAX_AREA, SAFE_AREA]).toEqual([32767, 268_435_456, 16_777_216]);
  });

  it("is fine up to the safe area and warns above it up to the area", () => {
    expect(sizeVerdict({ width: 4096, height: 4096 })).toEqual({ level: "fine" });
    expect(sizeVerdict({ width: 32767, height: 1 })).toEqual({ level: "fine" });
    const warning = {
      level: "warning",
      text: "Safari on iPhone and iPad cannot draw an image this large.",
    };
    expect(sizeVerdict({ width: 4097, height: 4096 })).toEqual(warning);
    expect(sizeVerdict({ width: 16384, height: 16384 })).toEqual(warning);
    expect(sizeVerdict({ width: 32767, height: 8192 })).toEqual(warning);
  });

  it("refuses a side too long, too many pixels and no pixel", () => {
    expect(sizeVerdict({ width: 32768, height: 1 })).toEqual({
      level: "refused",
      text: "The image would be 32768 × 1 pixels; browsers draw at most 32767 pixels a side.",
    });
    expect(sizeVerdict({ width: 1, height: 32768 })).toEqual({
      level: "refused",
      text: "The image would be 1 × 32768 pixels; browsers draw at most 32767 pixels a side.",
    });
    expect(sizeVerdict({ width: 32768, height: 32768 })).toEqual({
      level: "refused",
      text: "The image would be 32768 × 32768 pixels; browsers draw at most 32767 pixels a side.",
    });
    const area = (width: number, height: number) => ({
      level: "refused",
      text: `The image would be ${width} × ${height} pixels; browsers draw at most 268435456 pixels in all.`,
    });
    expect(sizeVerdict({ width: 32767, height: 8193 })).toEqual(area(32767, 8193));
    expect(sizeVerdict({ width: 16385, height: 16385 })).toEqual(area(16385, 16385));
    expect(sizeVerdict(pngSize(400, 300, 0.001))).toEqual({
      level: "refused",
      text: "The image would be 0 × 0 pixels; it needs at least one pixel a side.",
    });
  });
});
