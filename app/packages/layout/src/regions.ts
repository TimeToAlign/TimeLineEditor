/**
 * The regions band: a timeline's displayed regions and those of the
 * segments that join it, placed by first fit into rows, each drawn as a
 * brace with its label (`docs/drawing.md` in TimeToShare, sections 6.4, 6.6
 * and 7.2).
 */

import { idAddress } from "@timetoalign/tilie-core";
import { regionClasses } from "@timetoalign/tilie-core/drawing";
import type { Rational, Real } from "@timetoalign/tilie-core/numbers";
import type { PreparedBand } from "./bands.ts";
import { BRACE, LABEL_GAP } from "./constants.ts";
import { type Extent, labelExtent, type Tiered, type TieredItem, tieredFit } from "./fit.ts";
import { centredLabel } from "./names.ts";
import { coordinateValue, exactDistance, midpoint } from "./numbers.ts";
import {
  type Entry,
  type Holder,
  keptSize,
  type Measured,
  nth,
  type Owned,
  type Scope,
  type Styled,
  shown,
} from "./traversal.ts";

/**
 * A regions band before its tiered first fit (section 6.4, Regions): its
 * regions with their displayed labels' extents in the order its first fit
 * takes them, the font size of each one's displayed label (undefined for a
 * region without one), and the band once they are placed by `fit`, its
 * labels' tiers `size` high, `size` the largest font size of its displayed
 * labels that the fit did not leave out (section 6.2): its own first fit
 * alone, or one first fit over the regions bands of a row of one band order.
 */
export interface StagedRegions {
  readonly items: readonly TieredItem[];
  readonly sizes: readonly (number | undefined)[];
  band(fit: Tiered, size: number): PreparedBand;
}

/** The tiered first fit of no item. */
const NO_FIT: Tiered = { row: [], tier: [], tiers: [], place: [] };

/** A staged regions band placed by its own tiered first fit alone. */
export function regionsAlone(staged: StagedRegions): PreparedBand {
  const fit = staged.items.length === 0 ? NO_FIT : tieredFit(staged.items);
  return staged.band(fit, keptSize(staged.sizes, fit.tier));
}

/** A displayed region of a regions band: its element, its span on the root's axis and its text. */
interface BandRegion extends Owned, Holder {
  readonly start: Real;
  readonly end: Real;
  readonly text: string | null;
}

/** A region as its band places it: its midpoint, its drawn label measured, and its label's font size. */
interface SourceRegion {
  readonly region: BandRegion;
  readonly middle: Real;
  readonly label: Measured | undefined;
  readonly size: number;
  /** Its labels lie in one tier, its timeline being in `ordinals` (section 6.3). */
  readonly oneTier: boolean;
  /** The exact length of its span, which ranks a label in one tier; none for a label in tiers. */
  readonly length: Rational | undefined;
}

/**
 * What a regions band holds that no length, spacing, margin or elided axis
 * changes (`regionsSource`): its displayed regions in the order its first fit
 * takes them, and each one's element as drawn at an odd and at an even
 * place of its row (`toned`), found when first drawn there.
 */
export interface RegionsSource {
  readonly regions: readonly SourceRegion[];
  /** The region at `index` drawn at a place of the parity `even`, with its label where `labelled`. */
  toned(index: number, even: boolean, labelled: boolean): TonedRegion;
}

/** A region drawn at a place of its row: its element and its label's leader, cascaded with the place's parity. */
interface TonedRegion {
  readonly region: BandRegion;
  /** The leader of its label, found when first asked for. */
  leader(): Styled;
}

/**
 * The displayed regions of each timeline of `sources` (`regionsBand`), each
 * drawn over the span `over` gives it, with its measured label and its
 * drawings at either parity of place in its row.
 */
export function regionsSource(
  scope: Scope,
  sources: readonly Entry[],
  over: Scope["over"] = scope.over,
): RegionsSource {
  const { owned, measured, cascade, textOf } = scope;
  // On a switched card, and in a window of a virtual card, each region is drawn whole over its
  // played stretch in every piece it reaches into, with its label (section 8.10).
  const regions = sources.flatMap((source) =>
    shown(source.bands.regions.style)
      ? source.manifest.regions.flatMap((region): BandRegion[] => {
          const type = source.manifest.number_type;
          const span = over(
            source,
            coordinateValue(region.start, type),
            coordinateValue(region.end, type),
          );
          if (span === undefined) return [];
          const item = {
            ...owned(
              "region",
              idAddress(region.id),
              source,
              "regions",
              regionClasses(scope.manifest, region),
            ),
            start: span.start,
            end: span.end,
            text: region.name,
          };
          return shown(item.style) ? [item] : [];
        })
      : [],
  );
  const placed = regions.map(
    (region): SourceRegion => ({
      region,
      middle: midpoint(region.start, region.end),
      label:
        region.text !== null && shown(region.label.style)
          ? measured(region.label, region.text)
          : undefined,
      size: region.label.style["font-size"],
      oneTier: region.entry.manifest.unit === "ordinals",
      length:
        region.entry.manifest.unit === "ordinals"
          ? exactDistance(region.start, region.end)
          : undefined,
    }),
  );
  const tones = new Map<string, TonedRegion>();
  return {
    regions: placed,
    toned: (index, even, labelled) => {
      const key = `${index} ${even} ${labelled}`;
      const known = tones.get(key);
      if (known !== undefined) return known;
      const region = toned(nth(placed, index).region, even, labelled);
      let leader: Styled | undefined;
      const made: TonedRegion = {
        region,
        leader: () => {
          leader ??= scope.leaderOf(region.label);
          return leader;
        },
      };
      tones.set(key, made);
      return made;
    },
  };

  /**
   * A region drawn at a place of the parity `even` of its row, with its label where `labelled`:
   * its key now says whether the selector member `alternate` matches it (section 2.3), and its
   * brace and a drawn label are cascaded again with it; a label not drawn is not resolved again.
   * A rule naming `alternate` paints and never lays out (`Cascade`), so the display and font size
   * found before the fit stand.
   */
  function toned(region: BandRegion, even: boolean, labelled: boolean): BandRegion {
    const key = { ...region.key, alternate: even };
    const own = { key, style: cascade.resolve(key, region.entry.bands.regions.style) };
    return labelled ? { ...region, ...own, label: textOf(own, "label") } : { ...region, ...own };
  }
}

/**
 * The regions band of the timeline drawn with the line `line` (section 6.4,
 * Regions and Segments without a line): the displayed regions of each
 * timeline of `sources`, the line first and then each joined segment, each
 * one's in canonical order, placed in that order by one tiered first fit
 * (`tieredFit`): each region into a row by its extent alone, from the smaller
 * to the larger of its start and end, so that no label moves it, and its
 * drawn label by its label extent into the label tiers of that row. Row `k`
 * with `Tk` tiers has the pitch `prk = 6 + 2 + Tk × h(9) + S`, `S` the card
 * spacing, 9 the largest font size of the band's drawn labels; the band is
 * `pr1 + … + prR − S` wide. Drawn from its start `r0`, row `k` has its
 * brace's arms `r0 + pr1 + … + pr(k − 1)` out, the tip 6 further, and a label
 * in tier `j` its ordinate `2 + (j − 1) × h(9)` beyond the tip, each distance
 * summed whole first (section 6.6, Regions); a label beyond tier 1 is joined
 * to the tip by a leader from the tip to where its tier begins. A region
 * whose start, end or midpoint lies in a gap is not drawn, nor is its label;
 * another is drawn at their elided x, its brace cut at every gap it spans
 * (section 6.6, Elisions). Its extents, which its timeline's extent holds,
 * are its regions' and their drawn labels'. `over` gives the span a region
 * of a source is drawn over, undefined where it is not drawn: the scope's
 * own (`Scope.over`) on a timeline's line, its part of the stretch on an
 * ancestor line (section 8.3, Bands). `source` holds its regions
 * (`regionsSource`), found once where the line's preparation is kept.
 */
export function regionsBand(
  scope: Scope,
  sources: readonly Entry[],
  over: Scope["over"] = scope.over,
  source: RegionsSource = regionsSource(scope, sources, over),
): StagedRegions {
  const { relativeX, S, h, drawnX } = scope;
  const placed = source.regions.map((item) => {
    const { region, middle, label, size, oneTier, length } = item;
    const xs = relativeX(region.start);
    const xe = relativeX(region.end);
    const extent: Extent = [Math.min(xs, xe), Math.max(xs, xe)];
    // The labels of a region of a timeline in `ordinals` lie in one tier, `g` apart (section 6.3).
    const separation = oneTier ? scope.measure.width("0", size) : 1;
    const labelled =
      label === undefined ? undefined : labelExtent(relativeX(middle), label.width, separation);
    // A region whose start, end or midpoint lies in a gap is not drawn, nor is its label (section
    // 6.6); a drawn label's extent at its drawn position.
    const x = drawnX(middle);
    const elided = drawnX(region.start) === undefined || drawnX(region.end) === undefined;
    const drawn =
      label === undefined || x === undefined || elided
        ? undefined
        : labelExtent(x, label.width, separation);
    return { region, middle, label, size, length, extent, labelled, drawn, x };
  });
  const items = placed.map(
    (item): TieredItem => ({
      extent: item.extent,
      label: item.labelled,
      ...(item.drawn === undefined ? {} : { drawn: item.drawn }),
      ...(item.length !== undefined
        ? { oneTier: { length: item.length, centre: relativeX(item.middle) } }
        : {}),
    }),
  );
  return {
    items,
    sizes: placed.map((item) => (item.label === undefined ? undefined : item.size)),
    band: fittedBand,
  };

  function fittedBand(fit: Tiered, size: number): PreparedBand {
    const pitch = (tiers: number) => BRACE + LABEL_GAP + tiers * h(size) + S;
    // Row `k`'s arms at `r0 + (pr1 + … + pr(k − 1))`, the pitches summed first, left to right.
    const arms = (start: number, row: number) =>
      start + fit.tiers.slice(0, row - 1).reduce((sum, tiers) => sum + pitch(tiers), 0);
    const width =
      fit.tiers.length === 0 ? 0 : fit.tiers.reduce((sum, tiers) => sum + pitch(tiers), 0) - S;
    return {
      facet: "regions",
      elements: placed.length,
      width,
      // A label in one tier that is left out has no tier, and takes no room (section 6.3).
      extents: placed.flatMap((item, index) =>
        item.labelled === undefined || fit.tier[index] === undefined
          ? [item.extent]
          : [item.extent, item.labelled],
      ),
      centred: placed.flatMap(({ label, drawn, x }, index) =>
        label === undefined ||
        drawn === undefined ||
        x === undefined ||
        fit.tier[index] === undefined
          ? []
          : [{ width: label.width, x }],
      ),
      draw: (start, side, at) => {
        const drawn = placed.flatMap((item, index) => {
          if (
            [item.region.start, item.region.end, item.middle].some(
              (value) => at.gap(value) !== undefined,
            )
          ) {
            return [];
          }
          const toned = source.toned(
            index,
            nth(fit.place, index) % 2 === 0,
            item.label !== undefined,
          );
          return [
            {
              ...item,
              region: toned.region,
              leader: toned.leader,
              out: arms(start, nth(fit.row, index)),
              tier: fit.tier[index],
            },
          ];
        });
        // The distance of a label's tier from the band's start, its row's arms `out` given.
        const tierAt = (out: number, tier: number) =>
          out + BRACE + LABEL_GAP + (tier - 1) * h(size);
        return {
          regions: drawn.map(({ region, middle, out }) => ({
            type: "region" as const,
            address: region.address,
            style: region.style,
            x1: at.xAfter(region.start),
            x2: at.x(region.end),
            xm: at.x(middle),
            yb: at.yAt(side, out),
            ya: at.yAt(side, out + BRACE),
            // The brace is cut at every gap it spans, as a row is (section 6.6, Elisions).
            cuts: at.cuts(region.start, region.end),
          })),
          regionLabels: drawn.flatMap(({ region, middle, label, out, tier }) =>
            label === undefined || tier === undefined
              ? []
              : [
                  centredLabel(
                    region.label,
                    at.x(middle),
                    at.beyond(side, at.yAt(side, tierAt(out, tier)), size),
                    label,
                  ),
                ],
          ),
          // A label beyond its first tier is joined to its brace's tip by its leader, displayed
          // only with the label (sections 2.4 and 6.6, Leaders).
          regionLeaders: drawn.flatMap(({ middle, label, out, tier, leader: leaderOf }) => {
            if (label === undefined || tier === undefined || tier === 1) return [];
            // Only a label beyond its first tier has a leader to cascade.
            const leader = leaderOf();
            return !shown(leader.style)
              ? []
              : [
                  {
                    type: "leader" as const,
                    ...leader,
                    x1: at.x(middle),
                    y1: at.yAt(side, out + BRACE),
                    x2: at.x(middle),
                    y2: at.yAt(side, tierAt(out, tier)),
                  },
                ];
          }),
        };
      },
    };
  }
}
