/**
 * The canvas's time budgets on the 300-block workspace, and the coordinate
 * flag's over a PiecewiseMap of 10^5 breaks, measured in Chromium through
 * the DevTools Protocol's `Performance.getMetrics` (script time, the number
 * the frame rate cap cannot hide). Each test prints what it measured.
 * The same budgets hold for pointer moves and zoom over a workspace of
 * virtual cards. Derivation in `README.md` ("budget.spec.ts").
 */

import type { CDPSession, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { REST } from "../packages/arranger/src/gestures/resize.ts";
import type { CommandError } from "../packages/core/src/index.ts";
import { FACETS } from "../packages/core/src/index.ts";
import { SKELETON_ROOT, skeletonText } from "../packages/core/tests/skeleton.ts";
import { GRID_PITCH } from "./fixtures/generate.ts";
import { manifestFixture } from "./schema.ts";
import {
  cardPoint,
  dispatch,
  drag,
  editing,
  emptyPoint,
  frames,
  journalLength,
  node,
  open,
  part,
  partCentre,
  pick,
  SMALL,
  select,
  settledDrawing,
  setViewport,
  tab,
  viewportOf,
  withoutPickers,
} from "./support.ts";

const MOVES = 60;
/** The style recalculation a zoom step may cost at 300 blocks, in milliseconds. */
const ZOOM_STYLE_MS = 1.25;
/** Zoom 1, the grid's first rows in view. */
const VIEW = { x: 20, y: 20, zoom: 1 };

/** The seconds of script and of style recalculation the page has spent so far. */
async function seconds(cdp: CDPSession): Promise<{ script: number; style: number }> {
  const { metrics } = await cdp.send("Performance.getMetrics");
  const read = (name: string) => {
    const found = metrics.find((metric) => metric.name === name);
    if (found === undefined) throw new Error(`no ${name} metric`);
    return found.value;
  };
  return { script: read("ScriptDuration"), style: read("RecalcStyleDuration") };
}

/**
 * Milliseconds of script and of style recalculation per step of `gesture`,
 * which makes `steps` steps, two frames rendered on each side (`render`).
 */
async function perStep(
  page: Page,
  cdp: CDPSession,
  gesture: () => Promise<void>,
  steps: number = MOVES,
  render: (page: Page) => Promise<void> = frames,
): Promise<{ script: number; style: number }> {
  await render(page);
  const before = await seconds(cdp);
  await gesture();
  await render(page);
  const after = await seconds(cdp);
  return {
    script: ((after.script - before.script) * 1000) / steps,
    style: ((after.style - before.style) * 1000) / steps,
  };
}

/** Script milliseconds per move of `gesture`, which makes `MOVES` moves. */
async function perMove(
  page: Page,
  cdp: CDPSession,
  gesture: () => Promise<void>,
  moves: number = MOVES,
): Promise<number> {
  return (await perStep(page, cdp, gesture, moves)).script;
}

test.describe("budgets at 300 blocks", { tag: "@budget" }, () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "script time is read through Chromium's protocol");
    await open(page, "grid-300");
    await setViewport(page, VIEW);
    await expect(page.getByTestId("block")).toHaveCount(300);
  });

  test("dragging a block costs at most 3 ms of script per pointer move", async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const id = "g000000021";
    const start = await cardPoint(page, id);
    const ms = await perMove(page, cdp, () => drag(page, start, GRID_PITCH.x / 2, 120, MOVES));
    console.log(`drag: ${ms.toFixed(3)} ms of script per pointer move`);
    await expect(node(page, id)).toHaveCount(1);
    expect(ms).toBeLessThanOrEqual(3);
  });

  test("panning costs at most 1 ms of script per pointer move", async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const start = await emptyPoint(page, -20, 40);
    const ms = await perMove(page, cdp, () => drag(page, start, 300, -120, MOVES));
    console.log(`pan: ${ms.toFixed(3)} ms of script per pointer move`);
    expect(ms).toBeLessThanOrEqual(1);
  });

  test("Ctrl+wheel zoom costs at most 1 ms of script and 1.25 ms of style per wheel event", async ({
    page,
  }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const at = await emptyPoint(page, -20, 40);
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down("Control");
    const { script, style } = await perStep(page, cdp, async () => {
      for (let n = 0; n < MOVES; n += 1) {
        await page.mouse.wheel(0, n < MOVES / 2 ? 40 : -40);
        await frames(page);
      }
    });
    await page.keyboard.up("Control");
    console.log(
      `zoom: ${script.toFixed(3)} ms of script, ${style.toFixed(3)} ms of style per wheel event`,
    );
    expect(script).toBeLessThanOrEqual(1);
    expect(style).toBeLessThanOrEqual(ZOOM_STYLE_MS);
  });

  // The measured gesture above is a zoom: one Ctrl+wheel event of -40 zooms
  // from 1 to 2 ** (40 × 0.002) (Svelte Flow's pinch zoom, Chromium's user
  // agent is not a Mac's).
  test("Ctrl+wheel zooms in the budget workspace", async ({ page }) => {
    const at = await emptyPoint(page, -20, 40);
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -40);
    await page.keyboard.up("Control");
    await expect.poll(async () => (await viewportOf(page)).zoom).toBe(2 ** (40 * 0.002));
  });

  test("a plain wheel pans in the budget workspace, at most 1 ms per event", async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const at = await emptyPoint(page, -20, 40);
    await page.mouse.move(at.x, at.y);
    const ms = await perMove(page, cdp, async () => {
      for (let n = 0; n < MOVES; n += 1) {
        await page.mouse.wheel(0, n < MOVES / 2 ? 40 : -40);
        await frames(page);
      }
    });
    console.log(`wheel pan: ${ms.toFixed(3)} ms of script per wheel event`);
    expect(ms).toBeLessThanOrEqual(1);
  });

  test("a command costs at most 1 ms, a single-block redraw at most one frame", async ({
    page,
  }) => {
    const { command, redraw } = await page.evaluate(async () => {
      const store = window.__tilie.store();
      const settle = () => new Promise<void>((done) => queueMicrotask(done));
      /**
       * The shortest time of `run` plus `after`. Without `after` the time stops
       * when `run` returns; the flush it caused runs untimed before the next run.
       */
      const fastest = async (run: (n: number) => void, after?: () => Promise<void>) => {
        const times: number[] = [];
        for (let n = 0; n < 6; n += 1) {
          const start = performance.now();
          run(n);
          if (after !== undefined) await after();
          times.push(performance.now() - start);
          if (after === undefined)
            await new Promise<void>((done) => requestAnimationFrame(() => done()));
        }
        // The first run warms up; the shortest of the others is the code's cost.
        return Math.min(...times.slice(1));
      };
      const command = await fastest((n) => {
        store.dispatch({
          type: "set",
          changes: [{ target: { block: "g000000000" }, values: { x: (n + 1) * 8, y: 0 } }],
        });
      });
      const redraw = await fastest(
        (n) => {
          store.dispatch({
            type: "set",
            changes: [{ target: { block: "g000000001" }, values: { length: 400 + (n + 1) * 8 } }],
          });
        },
        async () => {
          // Svelte flushes its effects in a microtask; reading the node's box
          // then forces the style and layout of the new drawing.
          await settle();
          await settle();
          document
            .querySelector('.svelte-flow__node[data-id="g000000001"]')
            ?.getBoundingClientRect();
        },
      );
      return { command, redraw };
    });
    console.log(`command: ${command.toFixed(3)} ms; single-block redraw: ${redraw.toFixed(3)} ms`);
    expect(command).toBeLessThanOrEqual(1);
    expect(redraw).toBeLessThanOrEqual(16.7);
  });
});

/** The pointer moves of the coordinate flag's budget. */
const FLAG_MOVES = 200;
/** The breaks of the PiecewiseMap the flag reads. */
const BREAKS = 100_000;
/** One frame at 60 Hz, in milliseconds. */
const FRAME_MS = 16.7;

/**
 * Adds to `melody` (8 quarters) a PiecewiseMap from quarters to seconds:
 * `BREAKS` breaks `8k / (BREAKS − 1)` from 0 to 8, a LinearMap between each
 * two. The map is built inside the page and dispatched there, so the setup
 * does not spend the test's time handing 10^5 objects from the test process
 * to the page.
 */
function addPieces(page: Page): Promise<CommandError | null> {
  return page.evaluate(
    ({ block, breaks }) =>
      window.__tilie.store().dispatch({
        type: "add",
        into: { block, id: "melody" },
        map: {
          type: "PiecewiseMap",
          id: "pieces",
          name: "Pieces",
          source_unit: "quarters",
          target_unit: "seconds",
          breaks: Array.from({ length: breaks }, (_, k) => [8 * k, breaks - 1]),
          maps: Array.from({ length: breaks - 1 }, (_, k) => ({
            type: "LinearMap",
            id: `piece_${k}`,
            name: null,
            source_unit: "quarters",
            target_unit: "seconds",
            scalar: [k + 1, 7],
            offset: [-k, 3],
          })),
        },
      }),
    { block: SMALL.map, breaks: BREAKS },
  );
}

test.describe("the coordinate flag over a PiecewiseMap of 10^5 breaks", { tag: "@budget" }, () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "script time is read through Chromium's protocol");
    await open(page, "small");
    await setViewport(page, { x: 40, y: 40, zoom: 1 });
    expect(await addPieces(page)).toBeNull();
    await page.getByRole("button", { name: "Show coordinates" }).click();
    await expect(page.getByTestId("coordinates")).toHaveAttribute("aria-pressed", "true");
  });

  test("a pointer move along the line costs at most one frame of script", async ({ page }) => {
    const line = node(page, SMALL.map).locator('.tilie-block svg line[data-id="melody"]');
    const box = await line.boundingBox();
    if (box === null) throw new Error("melody's line is not displayed");
    const y = box.y + box.height / 2;
    const at = (n: number) => box.x + 2 + ((box.width - 4) * n) / (FLAG_MOVES - 1);
    await page.mouse.move(at(0), y);
    const flag = page.getByTestId("coordinate-flag");
    await expect(flag.locator('[data-map="pieces"]')).toHaveCount(1);

    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const ms = await perMove(
      page,
      cdp,
      async () => {
        for (let n = 0; n < FLAG_MOVES; n += 1) {
          await page.mouse.move(at(n), y);
          await frames(page);
        }
      },
      FLAG_MOVES,
    );
    console.log(`coordinate flag: ${ms.toFixed(3)} ms of script per pointer move`);
    await expect(flag.locator('[data-map="pieces"]')).toHaveCount(1);
    expect(ms).toBeLessThanOrEqual(FRAME_MS);
  });
});

/**
 * The `style` hiding (`display: "none"`) or showing again (`null`) the root
 * `root` of `block`, as Delete's "Hide instead" and the bundle's Timelines
 * list write it: its card, its line and each of its bands.
 */
function rootDisplay(block: string, root: string, display: "none" | null) {
  return {
    type: "style",
    select: {
      addresses: [
        { id: root, part: ["card"] },
        { id: root },
        ...FACETS.map((facet) => ({ id: root, facet })),
      ],
    },
    set: { display },
    blocks: [block],
  };
}

/** The virtual timelines of TimeToShare's fixture `flow/virtual_cards`, in its order. */
const VIRTUALS = ["allegro_by_hand", "allegro_default", "allegro_single"] as const;

/**
 * Import `flow/virtual_cards` twice, place the cards of its three virtual
 * timelines in both blocks, switch the second block's root card to
 * "Allegro, practice", hide that root and show it again; the blocks' IDs,
 * in import order.
 */
async function virtualCardsWorkspace(page: Page): Promise<string[]> {
  await withoutPickers(page);
  await page.goto("/");
  await page.waitForFunction(() => window.__tilie !== undefined);
  const text = manifestFixture("flow/virtual_cards");
  // A file the workspace holds already is not imported again: the second copy is renamed.
  const copies = [text, text.replace(`name: "Virtual cards"`, `name: "Virtual cards, copy"`)];
  for (const [index, copy] of copies.entries()) {
    await pick(page, "Import manifest…", "virtual_cards.yaml", copy);
    await expect.poll(() => journalLength(page)).toBe(index + 1);
  }
  const blocks = await page.evaluate(() => Object.keys(window.__tilie.store().view.blocks));
  expect(blocks).toHaveLength(2);
  for (const block of blocks) {
    const changes = VIRTUALS.map((id, k) => ({
      target: { block, id },
      values: { place: { x: 0, y: 300 + 150 * k } },
    }));
    expect(await dispatch(page, { type: "set", changes })).toBeNull();
  }
  const second = blocks[1] as string;
  expect(
    await dispatch(page, {
      type: "style",
      select: { addresses: [{ id: "allegro", part: ["card"] }] },
      set: { flow: "allegro_by_hand" },
      blocks: [second],
    }),
  ).toBeNull();
  expect(await dispatch(page, rootDisplay(second, "allegro", "none"))).toBeNull();
  expect(await dispatch(page, rootDisplay(second, "allegro", null))).toBeNull();
  await expect.poll(() => journalLength(page)).toBe(7);
  await setViewport(page, { x: 20, y: 20, zoom: 0.5 });
  return blocks;
}

/** The pointer moves over the drawn blocks: a grid of 12 × 5 points inside each node's box on screen. */
async function pointsOver(page: Page, blocks: readonly string[]) {
  const size = page.viewportSize();
  if (size === null) throw new Error("the page has no viewport size");
  const points: { x: number; y: number }[] = [];
  for (const block of blocks) {
    const box = await node(page, block).boundingBox();
    if (box === null) throw new Error(`block ${block} is not displayed`);
    for (let row = 0; row < 5; row += 1) {
      for (let column = 0; column < 12; column += 1) {
        const x = box.x + (box.width * (column + 0.5)) / 12;
        const y = box.y + (box.height * (row + 0.5)) / 5;
        if (x < size.width && y < size.height) points.push({ x, y });
      }
    }
  }
  return points;
}

test.describe("budgets on virtual cards imported twice", { tag: "@budget" }, () => {
  test.beforeEach(async ({ browserName }) => {
    test.skip(browserName !== "chromium", "script time is read through Chromium's protocol");
  });

  test("a pointer move over the blocks costs at most 1 ms of script", async ({ page }) => {
    const blocks = await virtualCardsWorkspace(page);
    const points = await pointsOver(page, blocks);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const ms = await perMove(
      page,
      cdp,
      async () => {
        for (const point of points) {
          await page.mouse.move(point.x, point.y);
          await frames(page);
        }
      },
      points.length,
    );
    console.log(
      `virtual cards: ${ms.toFixed(3)} ms of script per pointer move (${points.length} moves)`,
    );
    // The moves reached the drawing: the label of a chunk draws its ribbon to the root's line.
    const first = blocks[0] as string;
    const label = await partCentre(page, first, {
      id: "allegro_default",
      part: [0, "label"],
    });
    await page.mouse.move(label.x, label.y);
    await expect(node(page, first).locator("path.tilie-ribbon")).toHaveCount(1);
    expect(ms).toBeLessThanOrEqual(1);
  });

  test("Ctrl+wheel zoom costs at most 1 ms of script per wheel event", async ({ page }) => {
    const blocks = await virtualCardsWorkspace(page);
    const box = await node(page, blocks[0] as string).boundingBox();
    if (box === null) throw new Error("the first block is not displayed");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    await page.keyboard.down("Control");
    const ms = await perMove(page, cdp, async () => {
      for (let n = 0; n < MOVES; n += 1) {
        await page.mouse.wheel(0, n < MOVES / 2 ? -40 : 40);
        await frames(page);
      }
    });
    await page.keyboard.up("Control");
    console.log(`virtual cards: ${ms.toFixed(3)} ms of script per wheel event`);
    expect(ms).toBeLessThanOrEqual(1);
  });
});

/** Script milliseconds of `run`, two frames rendered on each side. */
async function scriptOf(page: Page, cdp: CDPSession, run: () => Promise<void>): Promise<number> {
  return perMove(page, cdp, run, 1);
}

/** 30 plain wheel pans, then 30 Ctrl+wheel zooms in and out, each followed by two frames. */
async function panAndZoom(page: Page): Promise<void> {
  for (let n = 0; n < MOVES / 2; n += 1) {
    await page.mouse.wheel(n % 10 < 5 ? 40 : -40, n % 10 < 5 ? 40 : -40);
    await frames(page);
  }
  await page.keyboard.down("Control");
  for (let n = 0; n < MOVES / 2; n += 1) {
    await page.mouse.wheel(0, n % 10 < 5 ? -40 : 40);
    await frames(page);
  }
  await page.keyboard.up("Control");
}

/** The heap in use after three collections, in bytes, and the DOM's nodes and listeners. */
async function heldMemory(page: Page, cdp: CDPSession) {
  await frames(page);
  for (let n = 0; n < 3; n += 1) await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  const { nodes, jsEventListeners } = await cdp.send("Memory.getDOMCounters");
  return { heap: usedSize, nodes, listeners: jsEventListeners };
}

/** The heap a session of four rounds may gain from its second round to its fourth, in bytes. */
const ROUNDS_HEAP = 4 * 2 ** 20;
/** The script time of showing a hidden root again through the Timelines list, in milliseconds. */
const SHOW_MS = 60;

test.describe("budgets of a selection and a long session", { tag: "@budget" }, () => {
  test.beforeEach(async ({ browserName }) => {
    test.skip(browserName !== "chromium", "script time is read through Chromium's protocol");
  });

  test("a pan or zoom with a root card selected runs no command, at most 1 ms each", async ({
    page,
  }) => {
    const blocks = await virtualCardsWorkspace(page);
    const second = blocks[1] as string;
    await page.getByRole("button", { name: "Open inspector" }).click();
    await tab(page, "Properties").click();
    await select(page, [{ block: second, id: "allegro", part: ["card"] }]);
    await expect(page.getByRole("button", { name: "New group" })).toBeEnabled();
    const box = await node(page, blocks[0] as string).boundingBox();
    if (box === null) throw new Error("the first block is not displayed");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const ms = await perMove(page, cdp, () => panAndZoom(page));
    console.log(`selected card: ${ms.toFixed(3)} ms of script per wheel event`);
    expect(await journalLength(page)).toBe(7);
    expect(ms).toBeLessThanOrEqual(1);
  });

  test("showing a hidden root again costs at most 60 ms of script", async ({ page }) => {
    const blocks = await virtualCardsWorkspace(page);
    const second = blocks[1] as string;
    expect(await dispatch(page, rootDisplay(second, "allegro", "none"))).toBeNull();
    await page.getByRole("button", { name: "Open inspector" }).click();
    await tab(page, "Properties").click();
    await select(page, [{ block: second }]);
    const root = page.getByTestId("timeline-list").getByRole("checkbox").first();
    await expect(root).not.toBeChecked();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const ms = await scriptOf(page, cdp, async () => {
      await root.check();
      await expect.poll(() => journalLength(page)).toBe(9);
    });
    console.log(`show a root: ${ms.toFixed(3)} ms of script`);
    expect(ms).toBeLessThanOrEqual(SHOW_MS);
  });

  test("a long session's heap grows by at most 4 MiB over two rounds, its DOM not at all", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const blocks = await virtualCardsWorkspace(page);
    const [first, second] = blocks as [string, string];
    await page.getByRole("button", { name: "Open inspector" }).click();
    await tab(page, "Properties").click();
    const cdp = await page.context().newCDPSession(page);
    const rounds: Awaited<ReturnType<typeof heldMemory>>[] = [];
    for (let round = 1; round <= 4; round += 1) {
      // A root hidden and shown, the flow-control editor opened and closed.
      expect(await dispatch(page, rootDisplay(second, "allegro", "none"))).toBeNull();
      expect(await dispatch(page, rootDisplay(second, "allegro", null))).toBeNull();
      expect(
        await page.evaluate(
          (block) => window.__tilie.store().open({ block, id: "allegro" }, "flow"),
          first,
        ),
      ).toBeNull();
      await expect.poll(async () => (await editing(page)).length).toBe(1);
      await frames(page);
      await page.evaluate(() => window.__tilie.done());
      await expect.poll(async () => (await editing(page)).length).toBe(0);
      // 100 commands: 50 renames of the first root, its card selected, 25 undone, 25 redone.
      await select(page, [{ block: first, id: "allegro", part: ["card"] }]);
      for (let n = 0; n < 50; n += 1) {
        const rename = {
          type: "set",
          changes: [
            { target: { block: first, id: "allegro" }, values: { name: `A ${round}.${n}` } },
          ],
        };
        expect(await dispatch(page, rename)).toBeNull();
        if (n % 10 === 0) await frames(page);
      }
      for (const step of ["undo", "redo"] as const) {
        for (let n = 0; n < 25; n += 1) {
          await page.evaluate((method) => window.__tilie.store()[method](), step);
          if (n % 10 === 0) await frames(page);
        }
      }
      const box = await node(page, first).boundingBox();
      if (box === null) throw new Error("the first block is not displayed");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await panAndZoom(page);
      await setViewport(page, { x: 20, y: 20, zoom: 0.5 });
      rounds.push(await heldMemory(page, cdp));
    }
    console.log(
      `long session: ${rounds
        .map(
          ({ heap, nodes, listeners }) =>
            `${(heap / 2 ** 20).toFixed(2)} MiB ${nodes} nodes ${listeners} listeners`,
        )
        .join("; ")}`,
    );
    const [, two, three, four] = rounds as [
      unknown,
      (typeof rounds)[0],
      (typeof rounds)[0],
      (typeof rounds)[0],
    ];
    expect([three.nodes, four.nodes]).toEqual([two.nodes, two.nodes]);
    expect([three.listeners, four.listeners]).toEqual([two.listeners, two.listeners]);
    expect(four.heap - two.heap).toBeLessThanOrEqual(ROUNDS_HEAP);
  });
});

/** The IDs the skeleton tests read: the root and its second part, the longest. */
const SKELETON_ROOT_ID = SKELETON_ROOT;
const SKELETON_PART = `${SKELETON_ROOT}_2`;

/**
 * The skeleton's budgets, in milliseconds of script (and of style for a zoom), each about 2.5
 * times the figure measured: derived in `README.md` ("budget.spec.ts", the skeleton).
 */
const SKELETON_BUDGETS = {
  /** Per pointer move of a resize drag, while the node is scaled to the box it follows. */
  move: { stretch: 1.5, box: 1.2, scale: 1 },
  /** Once the pointer rests: the exact preview at the new length (Stretch, Box). */
  rest: { stretch: 400, box: 400, scale: 7 },
  /** The release: the command and the drawing it gives. */
  release: { stretch: 20, box: 25, scale: 10 },
  /** A click selecting a timeline. */
  select: 350,
  /** Per pointer move with Show coordinates, and the first move after a redraw. */
  coordinates: 5,
  firstRead: 5,
  /** Per Ctrl+wheel zoom event, of script and of style recalculation. */
  zoom: 4.5,
  zoomStyle: 2,
  /** Per plain wheel pan event at zoom 8. */
  pan: 2,
  /** An undo, its autosave included. */
  undo: 250,
} as const;
/**
 * The span of the page's clock that holds a change's autosave: the editor's delay of 1 s, the
 * idle moment's timeout of 2 s, and a frame.
 */
const AUTOSAVE_MS = 3100;

/** The pointer moves of a resize drag on the skeleton. */
const RESIZE_MOVES = 30;
/** The skeleton manifest's JSON text, made once per worker. */
const SKELETON_TEXT = skeletonText();
/** Where the skeleton's node lies on screen at zoom 1: its top left corner. */
const SKELETON_AT = { x: 40, y: 80 } as const;

/**
 * Import the skeleton manifest through Import manifest… and show its block
 * at `SKELETON_AT`, zoom 1, drawn; the block's ID.
 */
async function openSkeleton(page: Page): Promise<string> {
  await withoutPickers(page);
  await page.goto("/");
  await page.waitForFunction(() => window.__tilie !== undefined);
  await pick(page, "Import manifest…", "skeleton.tts.json", SKELETON_TEXT);
  await expect.poll(() => journalLength(page), { timeout: 60_000 }).toBe(1);
  const blocks = await page.evaluate(() =>
    Object.values(window.__tilie.store().view.blocks).map(({ id, x, y }) => ({ id, x, y })),
  );
  const [block] = blocks;
  if (block === undefined || blocks.length !== 1) throw new Error("the import added no block");
  await setViewport(page, { x: SKELETON_AT.x - block.x, y: SKELETON_AT.y - block.y, zoom: 1 });
  await settledDrawing(page, block.id);
  await frames(page);
  return block.id;
}

/**
 * Two frames of the page's paused clock (`page.clock`): every animation
 * frame callback due runs, and every timer due within 32 ms.
 */
function clockFrames(page: Page): Promise<void> {
  return page.clock.runFor(32);
}

/** The text of the workspace the page's autosave slot holds, `null` while it holds none. */
function autosavedText(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      new Promise<string | null>((resolve, reject) => {
        const request = indexedDB.open("tilie-autosave");
        let absent = false;
        // A database not made yet is not made here: the editor makes it with its store.
        request.onupgradeneeded = () => {
          absent = true;
          request.transaction?.abort();
        };
        request.onerror = () => (absent ? resolve(null) : reject(request.error));
        request.onsuccess = () => {
          const database = request.result;
          const read = database.transaction("workspaces", "readonly").objectStore("workspaces");
          const got = read.get("current");
          got.onerror = () => reject(got.error);
          got.onsuccess = () => {
            database.close();
            const value: unknown = got.result;
            resolve(
              typeof value === "object" && value !== null && "text" in value
                ? String(value.text)
                : null,
            );
          };
        };
      }),
  );
}

/** The length of block `block` in the workspace file `text`; `null` without a text. */
function autosavedLength(text: string | null, block: string): number | null {
  if (text === null) return null;
  const { blocks } = JSON.parse(text) as { blocks: Record<string, { length: number }> };
  return blocks[block]?.length ?? null;
}

/** The elements of its drawing block `block` renders, each naming its source. */
function renderedElements(page: Page, block: string): Promise<number> {
  return node(page, block).locator(".tilie-block > svg [data-source]").count();
}

/** A resize of the skeleton's block: the mode, the handle, the travel of the whole drag. */
const RESIZES = [
  ["stretch", "right", 150, 0],
  ["box", "right", 150, 0],
  ["scale", "bottom-right", 150, 50],
] as const;

test.describe("budgets on a 5,000-timeline skeleton", { tag: "@budget" }, () => {
  // One test after another in one worker: each draws 6,400 elements, so two at once would each
  // measure the other's work as load.
  test.describe.configure({ mode: "default" });
  test.beforeEach(async ({ browserName }) => {
    test.skip(browserName !== "chromium", "script time is read through Chromium's protocol");
    test.setTimeout(240_000);
  });

  for (const [mode, handle, dx, dy] of RESIZES) {
    test(`a ${mode} drag costs at most its budget per pointer move, at rest and on release`, async ({
      page,
    }) => {
      // The page's clock, running as the real one until the press, then paused: a pointer move
      // never waits longer than the rest delay, however slowly the machine answers.
      await page.clock.install();
      const block = await openSkeleton(page);
      await select(page, [{ block }]);
      await page.locator(`[data-testid="mode-${mode}"]`).click();
      const grip = await page.locator(`[data-testid="handle-${handle}"]`).boundingBox();
      if (grip === null) throw new Error(`handle ${handle} is not displayed`);
      const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Performance.enable");
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await clockFrames(page);
      const moves = await perStep(
        page,
        cdp,
        async () => {
          for (let n = 1; n <= RESIZE_MOVES; n += 1) {
            await page.mouse.move(
              from.x + (dx * n) / RESIZE_MOVES,
              from.y + (dy * n) / RESIZE_MOVES,
            );
            await clockFrames(page);
          }
        },
        RESIZE_MOVES,
        clockFrames,
      );
      // While the pointer moves the node is scaled to the box it follows; at rest the exact
      // preview replaces it, the node's own `scale` given back.
      const element = node(page, block);
      await expect(element).not.toHaveCSS("scale", "none");
      const rest = await perStep(
        page,
        cdp,
        async () => {
          await page.clock.runFor(REST);
          await expect(element).toHaveCSS("scale", "none");
        },
        1,
        clockFrames,
      );
      expect(await journalLength(page)).toBe(1);
      const release = await perStep(
        page,
        cdp,
        async () => {
          await page.mouse.up();
          await expect.poll(() => journalLength(page)).toBe(2);
        },
        1,
        clockFrames,
      );
      console.log(
        `skeleton ${mode}: ${moves.script.toFixed(3)} ms of script per pointer move, ` +
          `${rest.script.toFixed(1)} ms at rest, ${release.script.toFixed(1)} ms on release`,
      );
      expect(moves.script).toBeLessThanOrEqual(SKELETON_BUDGETS.move[mode]);
      expect(rest.script).toBeLessThanOrEqual(SKELETON_BUDGETS.rest[mode]);
      expect(release.script).toBeLessThanOrEqual(SKELETON_BUDGETS.release[mode]);
    });
  }

  test("a click selecting a timeline costs at most its budget of script", async ({ page }) => {
    const block = await openSkeleton(page);
    // The first whole pixel right of the middle of the second part's line where the line itself, no
    // page's tick on it, is hit: a press there selects the timeline.
    const line = await part(page, block, { id: SKELETON_PART }).boundingBox();
    if (line === null) throw new Error("the second part's line is not displayed");
    const at = await page.evaluate(
      ({ id, x, y }) => {
        for (let dx = 0; dx < 40; dx += 1) {
          const found = document.elementFromPoint(x + dx, y);
          if (found?.getAttribute("data-id") === id && !found.hasAttribute("data-part")) {
            return { x: x + dx, y };
          }
        }
        return null;
      },
      { id: SKELETON_PART, x: Math.round(line.x + line.width / 2), y: Math.round(line.y) },
    );
    if (at === null) throw new Error("no pixel of the second part's line is free of ticks");
    const hit = { id: SKELETON_PART };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const ms = await perMove(
      page,
      cdp,
      async () => {
        await page.mouse.click(at.x, at.y);
        await expect
          .poll(() => page.evaluate(() => window.__tilie.selection()))
          .toEqual([{ block, ...hit }]);
      },
      1,
    );
    console.log(`skeleton selection: ${ms.toFixed(1)} ms of script`);
    expect(ms).toBeLessThanOrEqual(SKELETON_BUDGETS.select);
  });

  test("Show coordinates costs at most its budget per pointer move, and after a redraw", async ({
    page,
  }) => {
    const block = await openSkeleton(page);
    await page.getByRole("button", { name: "Show coordinates" }).click();
    await expect(page.getByTestId("coordinates")).toHaveAttribute("aria-pressed", "true");
    const line = await part(page, block, { id: SKELETON_ROOT_ID }).boundingBox();
    if (line === null) throw new Error("the root's line is not displayed");
    const y = line.y + line.height / 2;
    const at = (n: number) => line.x + 2 + ((line.width - 4) * n) / (MOVES - 1);
    await page.mouse.move(at(0), y);
    const flag = page.getByTestId("coordinate-flag");
    await expect(flag).toHaveCount(1);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const hover = await perMove(page, cdp, async () => {
      for (let n = 0; n < MOVES; n += 1) {
        await page.mouse.move(at(n), y);
        await frames(page);
      }
    });
    // A redraw at another length: the first move after it reads the new drawing's lines.
    const length = await page.evaluate(
      (id) => window.__tilie.store().view.blocks[id]?.length ?? 0,
      block,
    );
    expect(
      await dispatch(page, {
        type: "set",
        changes: [{ target: { block }, values: { length: length + 40 } }],
      }),
    ).toBeNull();
    await settledDrawing(page, block);
    const redrawn = await part(page, block, { id: SKELETON_ROOT_ID }).boundingBox();
    if (redrawn === null) throw new Error("the root's line is not displayed");
    const first = await perMove(
      page,
      cdp,
      async () => {
        await page.mouse.move(redrawn.x + redrawn.width / 3, redrawn.y + redrawn.height / 2);
        await frames(page);
      },
      1,
    );
    await expect(flag).toHaveCount(1);
    console.log(
      `skeleton coordinates: ${hover.toFixed(3)} ms of script per pointer move, ` +
        `${first.toFixed(1)} ms for the first after a redraw`,
    );
    expect(hover).toBeLessThanOrEqual(SKELETON_BUDGETS.coordinates);
    expect(first).toBeLessThanOrEqual(SKELETON_BUDGETS.firstRead);
  });

  test("Ctrl+wheel zoom costs at most its budgets of script and of style per wheel event", async ({
    page,
  }) => {
    const block = await openSkeleton(page);
    const box = await node(page, block).boundingBox();
    if (box === null) throw new Error("the skeleton is not displayed");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    await page.keyboard.down("Control");
    const { script, style } = await perStep(page, cdp, async () => {
      for (let n = 0; n < MOVES; n += 1) {
        await page.mouse.wheel(0, n < MOVES / 2 ? -40 : 40);
        await frames(page);
      }
    });
    await page.keyboard.up("Control");
    console.log(
      `skeleton zoom: ${script.toFixed(3)} ms of script, ${style.toFixed(3)} ms of style per wheel event`,
    );
    expect(script).toBeLessThanOrEqual(SKELETON_BUDGETS.zoom);
    expect(style).toBeLessThanOrEqual(SKELETON_BUDGETS.zoomStyle);
  });

  test("a pan at zoom 8 costs at most its budget per wheel event", async ({ page }) => {
    const block = await openSkeleton(page);
    // Zoom 8 about the card's centre: the canvas point under the window's centre stays there.
    const box = await node(page, block).boundingBox();
    if (box === null) throw new Error("the skeleton is not displayed");
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const size = page.viewportSize();
    if (size === null) throw new Error("the page has no viewport size");
    const { x, y } = await viewportOf(page);
    const canvas = { x: centre.x - x, y: centre.y - y };
    await setViewport(page, {
      x: size.width / 2 - 8 * canvas.x,
      y: size.height / 2 - 8 * canvas.y,
      zoom: 8,
    });
    await frames(page);
    await page.mouse.move(size.width / 2, size.height / 2);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const ms = await perMove(page, cdp, async () => {
      for (let n = 0; n < MOVES; n += 1) {
        await page.mouse.wheel(n < MOVES / 2 ? 40 : -40, 0);
        await frames(page);
      }
    });
    const rendered = await renderedElements(page, block);
    console.log(
      `skeleton pan at zoom 8: ${ms.toFixed(3)} ms of script per wheel event, ${rendered} elements rendered`,
    );
    expect(ms).toBeLessThanOrEqual(SKELETON_BUDGETS.pan);
  });

  test("an undo costs at most its budget of script, its autosave included", async ({ page }) => {
    // The page's clock, paused once the skeleton is drawn: running it by the autosave's delay and
    // its idle timeout runs the autosave's script within the measured span, with no reading of
    // the slot in that span.
    await page.clock.install();
    const block = await openSkeleton(page);
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    const length = await page.evaluate(
      (id) => window.__tilie.store().view.blocks[id]?.length ?? 0,
      block,
    );
    expect(
      await dispatch(page, {
        type: "set",
        changes: [{ target: { block }, values: { length: length + 40 } }],
      }),
    ).toBeNull();
    await page.clock.runFor(AUTOSAVE_MS);
    await settledDrawing(page, block);
    // The change's autosave is written first: the slot then holds the block at its new length.
    await expect
      .poll(async () => autosavedLength(await autosavedText(page), block), { timeout: 30_000 })
      .toBe(length + 40);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const { script: ms } = await perStep(
      page,
      cdp,
      async () => {
        await page.evaluate(() => window.__tilie.store().undo());
        await page.clock.runFor(AUTOSAVE_MS);
      },
      1,
      clockFrames,
    );
    await expect
      .poll(async () => autosavedLength(await autosavedText(page), block), { timeout: 30_000 })
      .toBe(length);
    console.log(`skeleton undo: ${ms.toFixed(1)} ms of script, its autosave included`);
    expect(ms).toBeLessThanOrEqual(SKELETON_BUDGETS.undo);
  });
});
