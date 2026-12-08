import { describe, expect, it } from "vitest";
import {
  drawingPointOf,
  placedPoint,
  screenFlagPlace,
  toFlow,
  toScreen,
} from "../src/viewTransform.ts";

/** The canvas shows flow (0, 0) at pixel (40, -24), two pixels per flow unit. */
const VIEW = { x: 40, y: -24, zoom: 2 };
/** A drawing placed at flow (100, 50), half a flow unit per drawing unit. */
const PLACED = { origin: { x: 100, y: 50 }, scale: 0.5 };

describe("the view transform", () => {
  it("takes a flow position to its canvas pixel and back", () => {
    expect(toScreen(VIEW, { x: 10, y: 6 })).toEqual({ x: 60, y: -12 });
    expect(toFlow(VIEW, { x: 60, y: -12 })).toEqual({ x: 10, y: 6 });
  });

  it("takes a drawing point to its flow position and back", () => {
    expect(placedPoint(PLACED, { x: 8, y: 4 })).toEqual({ x: 104, y: 52 });
    expect(drawingPointOf(PLACED, { x: 104, y: 52 })).toEqual({ x: 8, y: 4 });
  });

  it("places a flag at its foot and the top of its mark, in a drawing or in the flow", () => {
    expect(screenFlagPlace(VIEW, { x: 10, y: 6 }, 2)).toEqual({ x: 60, y: -12, top: -20 });
    // Drawing (8, 4) is flow (104, 52), pixel (248, 80); drawing ordinate 0 is flow 50, pixel 76.
    expect(screenFlagPlace(VIEW, { x: 8, y: 4 }, 0, PLACED)).toEqual({ x: 248, y: 80, top: 76 });
  });
});
