/**
 * A root shared by many groups (`docs/drawing.md` in TimeToShare, section 8.8, Drawn once and
 * One scale): 400 groups hanging on one root, the root drawn once behind all of them and each
 * group at its anchor's offset on it. Derived in `README.md` ("A root shared by many groups").
 */

import { toFloat, toRational } from "@timetoalign/tilie-core/numbers";
import { describe, expect, it } from "vitest";
import {
  abscissaOf,
  DEFAULT_LAYER,
  DEFAULT_PLACEMENT,
  type Drawing,
  type DrawnBox,
  draw,
  type LineAxis,
  lineAxes,
  manifestLayer,
  type Placement,
} from "../src/index.ts";
import {
  anchorOf,
  CHILD_LENGTH,
  childId,
  groupId,
  SHARED_ROOT,
  type SharedRootUnit,
  sharedRoot,
} from "./shared-root.ts";
import { metrics } from "./support.ts";

/** The groups, and the root's children. */
const N = 400;

/** Each drawing takes 4 to 7 s on the code drawing the root behind every group (README). */
const TIMEOUT = 120_000;

type Arrangement = "default" | "vertical";

const PLACEMENTS: Readonly<Record<Arrangement, Placement>> = {
  default: DEFAULT_PLACEMENT,
  vertical: { ...DEFAULT_PLACEMENT, arrangement: { direction: "vertical", order: [] } },
};

/** The drawings made so far, by unit and arrangement: each is drawn once. */
const drawings = new Map<string, Drawing>();

/** The generated manifest of `unit` drawn in `arrangement` with the default layer and its own. */
function drawn(unit: SharedRootUnit, arrangement: Arrangement): Drawing {
  const key = `${unit} ${arrangement}`;
  const known = drawings.get(key);
  if (known !== undefined) return known;
  const manifest = sharedRoot(N, N, unit);
  const drawing = draw(
    manifest,
    PLACEMENTS[arrangement],
    [DEFAULT_LAYER, manifestLayer(manifest)],
    metrics,
  );
  drawings.set(key, drawing);
  return drawing;
}

/** The records of the ancestor cards whose address is the shared root's. */
const rootCards = (drawing: Drawing): DrawnBox[] =>
  drawing.boxes.filter((box) => box.ancestor !== undefined && box.address.id === SHARED_ROOT);

/** The one record of the root's ancestor card, failing with the count where there is not one. */
function onceCard(drawing: Drawing): DrawnBox {
  const cards = rootCards(drawing);
  if (cards.length !== 1) throw new Error(`${SHARED_ROOT} has ${cards.length} ancestor cards`);
  return cards[0] as DrawnBox;
}

/** The runs of the root's line in its one ancestor card, from the left. */
function rootRuns(drawing: Drawing): LineAxis[] {
  const card = onceCard(drawing);
  return [...lineAxes(drawing).values()].filter(
    (line) => line.timeline === SHARED_ROOT && line.ancestor?.group === card.ancestor?.group,
  );
}

/** The line of the `k`-th group's anchor in its own frame. */
function anchorLine(drawing: Drawing, k: number): LineAxis {
  const child = childId(anchorOf(k, N, N));
  const found = [...lineAxes(drawing).values()].filter(
    (line) =>
      line.timeline === child &&
      line.ancestor === undefined &&
      "item" in line.card &&
      line.card.item === groupId(k),
  );
  if (found.length !== 1) throw new Error(`${found.length} lines of ${child} in ${groupId(k)}`);
  return found[0] as LineAxis;
}

/** A real number as a double, from an axis's exact value. */
const toNumber = (value: LineAxis["start"]): number => toFloat(toRational(value));

/**
 * The abscissa of the `k`-th group's anchor's start on the root's card (README): `X0 + along(a)`
 * at one scale (`seconds` in `vertical`), else the abscissa of `a` on the run holding it.
 */
function anchorOnCard(drawing: Drawing, unit: SharedRootUnit, arrangement: Arrangement, k: number) {
  const a = anchorOf(k, N, N) * CHILD_LENGTH[unit];
  const runs = rootRuns(drawing);
  if (unit === "seconds" && arrangement === "vertical") {
    const [whole] = runs;
    if (whole === undefined) throw new Error(`no line of ${SHARED_ROOT} in its card`);
    const umax = N * CHILD_LENGTH.seconds;
    return whole.xStart + DEFAULT_PLACEMENT.length * (a / umax);
  }
  const holding = runs.filter((run) => {
    const start = toNumber(run.start);
    return start <= a && a < start + toNumber(run.drawnLength);
  });
  if (holding.length !== 1) throw new Error(`${holding.length} runs of ${SHARED_ROOT} hold ${a}`);
  return abscissaOf(holding[0] as LineAxis, a);
}

const GROUPS = Array.from({ length: N }, (_, k) => groupId(k));

describe.each(["ordinals", "seconds"] as const)("400 groups on one root in %s", (unit) => {
  describe.each(["default", "vertical"] as const)("arranged %s", (arrangement) => {
    it("draws the root's ancestor card once, behind all 400 groups", { timeout: TIMEOUT }, () => {
      const drawing = drawn(unit, arrangement);
      expect(rootCards(drawing)).toHaveLength(1);
      const order = (drawing.arrangement?.columns ?? []).flat();
      expect([...order].sort()).toEqual([...GROUPS].sort());
      expect(onceCard(drawing).ancestor?.groups).toEqual(order);
    });
    it("stands every group's anchor over its start on the root's card", {
      timeout: TIMEOUT,
    }, () => {
      const drawing = drawn(unit, arrangement);
      const misplaced = GROUPS.flatMap((group, k) => {
        const own = anchorLine(drawing, k).xStart;
        const onCard = anchorOnCard(drawing, unit, arrangement, k);
        return own === onCard ? [] : [{ group, own, onCard }];
      });
      expect(misplaced).toEqual([]);
    });
  });
  it("spans the column in vertical: the card reaches the first and the last frame", {
    timeout: TIMEOUT,
  }, () => {
    const drawing = drawn(unit, "vertical");
    const card = onceCard(drawing);
    const frames = drawing.boxes.filter(
      (box) => box.item !== undefined && GROUPS.includes(box.address.id ?? ""),
    );
    expect(frames).toHaveLength(N);
    const top = Math.min(...frames.map((frame) => frame.y));
    const bottom = Math.max(...frames.map((frame) => frame.y + frame.height));
    expect(card.y <= top && card.y + card.height >= bottom).toBe(true);
  });
});

describe("a plain root shared by three groups, arranged vertical", () => {
  it("names its once card by the root, never by the first group's member", () => {
    const drawing = draw(
      sharedRoot(3, 3, "ordinals", false),
      PLACEMENTS.vertical,
      [DEFAULT_LAYER],
      metrics,
    );
    const { range } = onceCard(drawing);
    const names = drawing.elements
      .slice(range.start, range.end)
      .flatMap((element) =>
        element.type === "name" ? [{ id: element.address.id, text: element.text }] : [],
      );
    expect(names).toEqual([
      { id: SHARED_ROOT, text: SHARED_ROOT },
      { id: SHARED_ROOT, text: SHARED_ROOT },
    ]);
    expect(names.some((name) => name.text.includes(childId(0)))).toBe(false);
  });
});
