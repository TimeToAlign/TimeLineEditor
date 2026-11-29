/**
 * A block's size request changes only its own size (README, "A block sized around its
 * content"): `sizedDrawing` of the drawing without a request equals `draw` with the request, on
 * every fixture, and keeps every other element and box of it.
 */

import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  draw,
  manifestLayer,
  sizedDrawing,
} from "../src/index.ts";
import { loadFile, manifestNames, metrics } from "./support.ts";

/** Every fixture drawn seven times: 2.6 s measured, 20 s as the other fixture-wide tests take under load. */
const FIXTURES_TIMEOUT = 20_000;

/** A drawing's text, member order and every number's exact value included. */
const textOf = (drawing: Drawing): string =>
  JSON.stringify(drawing, (_key, value: unknown) =>
    typeof value === "bigint" ? `${value}n` : Object.is(value, -0) ? "-0" : value,
  );

/** The requests tried against a content `width × height`: below, at and above it on each axis. */
function requests(width: number, height: number) {
  return [
    { width: width - 10, height: null },
    { width, height: null },
    { width: width + 37.5, height: null },
    { width: null, height: height + 12.25 },
    { width: width + 1, height: height - 1 },
    { width: width + 2 ** -11, height: height + 2 ** -11 },
  ];
}

describe("a block sized around its content", () => {
  it("draws every fixture at every request as draw does, from its drawing without one", {
    timeout: FIXTURES_TIMEOUT,
  }, () => {
    for (const name of manifestNames()) {
      const manifest = loadFile(name);
      const layers = [DEFAULT_LAYER, manifestLayer(manifest)];
      const content = draw(manifest, DEFAULT_PLACEMENT, layers, metrics);
      for (const request of requests(content.width, content.height)) {
        const sized: Drawing = sizedDrawing(content, request);
        const drawn = draw(manifest, { ...DEFAULT_PLACEMENT, ...request }, layers, metrics);
        expect(textOf(sized), `${name} at ${JSON.stringify(request)}`).toBe(textOf(drawn));
        expect(sized.elements.slice(1)).toEqual(content.elements.slice(1));
        expect(
          sized.elements.every((element, at) => at === 0 || element === content.elements[at]),
        ).toBe(true);
        expect(sized.boxes.every((box, at) => at === 0 || box === content.boxes[at])).toBe(true);
        expect(sized.axes).toBe(content.axes);
      }
      expect(sizedDrawing(content, { width: null, height: null })).toBe(content);
    }
  });
});
