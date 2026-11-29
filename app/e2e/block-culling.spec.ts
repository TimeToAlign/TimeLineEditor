/**
 * Culling inside one block: a block node renders the elements of its
 * drawing the view reaches (what the pane shows, widened by a margin) and
 * its frames' and cards' rectangles always; an element the view comes back
 * to is rendered again, and takes a press. Derivation in `README.md`
 * ("block-culling.spec.ts").
 */

import { expect, test } from "@playwright/test";
import { clickPart, node, open, SMALL, selection, setViewport } from "./support.ts";

/** The rendered elements of the drawing of `small`'s block `bare`, each naming its source. */
function drawn(page: import("@playwright/test").Page) {
  return node(page, SMALL.bare).locator(".tilie-block > svg [data-source]");
}

/** Every element of `bare`'s drawing, as its `figure.svg` lists them. */
const ALL = 11;

test("a block renders what the view reaches, its boxes always, and an element come back takes a press", async ({
  page,
}) => {
  await open(page, "small");
  await setViewport(page, { x: 40, y: 40, zoom: 1 });
  await expect(drawn(page)).toHaveCount(ALL);

  // The view far to the right of `bare`: its block's and its card's rectangles alone.
  await setViewport(page, { x: -5000, y: 40, zoom: 1 });
  await expect(drawn(page)).toHaveCount(2);
  expect(await drawn(page).evaluateAll((all) => all.map((each) => each.localName))).toEqual([
    "rect",
    "rect",
  ]);

  // At zoom 32 over the right end of `bare`'s line: the first timestamp's wedge and
  // coordinate and the manifest's title are left out; the line's start circle stays, a part
  // of the line, which reaches the view.
  await setViewport(page, { x: -440 * 32, y: -30 * 32, zoom: 32 });
  await expect(drawn(page)).toHaveCount(ALL - 3);
  await clickPart(page, SMALL.bare, { id: "timestamp_2", part: ["coordinate"] });
  expect(await selection(page)).toEqual([{ block: SMALL.bare, id: "timestamp_2" }]);

  await setViewport(page, { x: 40, y: 40, zoom: 1 });
  await expect(drawn(page)).toHaveCount(ALL);
});
