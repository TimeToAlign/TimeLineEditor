/**
 * A synthetic skeleton of an edition's shape, built from counts alone, for
 * the timing budgets: one root in `ordinals` whose `meta.skeleton` names
 * the levels part, page, accolade and measure; three
 * parts of 12, 124 and 22 pages; 560 accolades on 142 pages from the second
 * part's first page on; 4,238 measures over the accolades; 242 regions (the
 * pieces), each starting on an accolade, and a section break at each
 * region's start. The manifest is in the form a TimeToShare file holds
 * (`#` IDs, coordinates as `[numerator, denominator]`, defaults omitted,
 * the format's `@context` with the prefixes its statements use); its JSON
 * text is about 0.5 MB.
 *
 * Every count is spread as evenly as can be: `spread(n, k)` gives holder
 * `i` the items `⌊n(i + 1)/k⌋ − ⌊ni/k⌋`, so 560 accolades on 142 pages are
 * 134 pages of 4 and 8 of 3, and 4,238 measures in 560 accolades are 7 or 8
 * each. A page lasts one ordinal of its part, an accolade `1/k` of its page
 * of `k`, a measure `1/n` of its accolade of `n`; a region is 2 or 3
 * accolades, from its first accolade's start to the next region's (the last
 * to the end of its last page).
 */

import { FORMAT_CONTEXT, SCHEMA_VERSION } from "@timetoalign/timetoshare";

/** The counts of the skeleton. */
export const SKELETON = {
  parts: [12, 124, 22],
  /** The pages holding accolades: these many from the second part's first page on. */
  accoladePages: 142,
  accolades: 560,
  measures: 4238,
  regions: 242,
} as const;

/** The pages of the skeleton, the root's length in ordinals. */
export const SKELETON_PAGES = SKELETON.parts.reduce((sum, pages) => sum + pages, 0);

/** The timelines of the skeleton: the root, the parts, the pages, the accolades, the measures. */
export const SKELETON_TIMELINES =
  1 + SKELETON.parts.length + SKELETON_PAGES + SKELETON.accolades + SKELETON.measures;

/** The skeleton root's ID, bare; the file writes every ID with a `#` before it. */
export const SKELETON_ROOT = "book";

/** The ID of page `page` (from 1, counted over the whole book) of part `part` (from 1), bare. */
function pageId(part: number, page: number): string {
  return `${SKELETON_ROOT}_${part}_p${page}`;
}

/** The IDs of the skeleton's pages in their order, bare. */
export function skeletonPages(): string[] {
  let first = 0;
  return SKELETON.parts.flatMap((pages, part) => {
    const ids = Array.from({ length: pages }, (_, local) => pageId(part + 1, first + local + 1));
    first += pages;
    return ids;
  });
}

/**
 * The names, as long as an edition's own, since the labels' widths set the card's: the title, and
 * the parts' names.
 */
const TITLE = "A synthetic music edition";
const PART_NAMES = ["Preface", "Settings", "Appendix"];

/** `n` (1 to 39) in roman numerals. */
function roman(n: number): string {
  const tens = "X".repeat(Math.floor(n / 10));
  const units = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"][n % 10];
  return `${tens}${units}`;
}

/** Split `count` items over `holders` holders as evenly as can be: the size of each. */
function spread(count: number, holders: number): number[] {
  return Array.from(
    { length: holders },
    (_, at) => Math.floor((count * (at + 1)) / holders) - Math.floor((count * at) / holders),
  );
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** The fraction `n / d` in lowest terms, as a file writes it. */
function fraction(n: number, d: number): [number, number] {
  const g = gcd(n, d);
  return [n / g, d / g];
}

type Json = { readonly [key: string]: unknown };

/** The skeleton manifest, a fresh object on each call. */
export function skeletonManifest(): Json {
  const { parts, accoladePages, accolades, measures, regions } = SKELETON;
  const perPage = spread(accolades, accoladePages);
  const perAccolade = spread(measures, accolades);
  const perRegion = spread(accolades, regions);
  // Each accolade's start on the root's axis, as `[n, d]` of the page grid (page + k/count).
  const accoladeStarts: [number, number][] = [];
  let accoladeAt = 0;
  // The region each accolade lies in, and whether it starts there.
  const regionOf: number[] = [];
  perRegion.forEach((count, region) => {
    for (let k = 0; k < count; k += 1) regionOf.push(region);
  });
  let bar = 0;
  let pageAt = 0;
  let filled = 0;
  const partTimelines = parts.map((pages, p) => {
    const pageTimelines = Array.from({ length: pages }, (_, local) => {
      const global = pageAt + local;
      const id = `#${pageId(p + 1, global + 1)}`;
      // The first part's pages are numbered in roman numerals, the others from 1 on.
      const name = p === 0 ? roman(local + 1) : `${global + 1 - parts[0]}`;
      const base = { id, name, offset: [local, 1], length: [1, 1] };
      const holds = p > 0 && filled < accoladePages;
      if (!holds) return { ...base, unit: "ordinals" };
      const count = perPage[filled] as number;
      filled += 1;
      const children = Array.from({ length: count }, (_, k) => {
        const n = perAccolade[accoladeAt] as number;
        const region = regionOf[accoladeAt] as number;
        if (accoladeAt === 0 || regionOf[accoladeAt - 1] !== region) bar = 0;
        accoladeStarts.push(fraction(global * count + k, count));
        accoladeAt += 1;
        const measureTimelines = Array.from({ length: n }, (_, m) => {
          bar += 1;
          return {
            id: `${id}_a${k + 1}_m${m + 1}`,
            name: `${bar}`,
            offset: fraction(m, count * n),
            length: fraction(1, count * n),
            unit: "ordinals",
          };
        });
        return {
          id: `${id}_a${k + 1}`,
          name: `${k + 1}`,
          offset: fraction(k, count),
          length: fraction(1, count),
          unit: "ordinals",
          is_segment_line: true,
          locked: true,
          children: measureTimelines,
        };
      });
      return { ...base, unit: "ordinals", is_segment_line: true, locked: true, children };
    });
    const part = {
      id: `#${SKELETON_ROOT}_${p + 1}`,
      name: PART_NAMES[p] ?? `Part ${p + 1}`,
      offset: [pageAt, 1],
      length: [pages, 1],
      unit: "ordinals",
      is_segment_line: true,
      locked: true,
      children: pageTimelines,
    };
    pageAt += pages;
    return part;
  });
  // A region from its first accolade's start to the next region's; the last to its last page's end.
  const lastPage = parts[0] + accoladePages;
  let first = 0;
  const regionStarts = perRegion.map((count) => {
    const start = accoladeStarts[first] as [number, number];
    first += count;
    return start;
  });
  const regionList = regionStarts.map((start, r) => ({
    id: `#region_${r + 1}`,
    name: `${r + 1}. The piece numbered ${r + 1} in this edition.`,
    start,
    end: regionStarts[r + 1] ?? [lastPage, 1],
  }));
  const breaks = regionStarts.map((coordinate, r) => ({
    id: `#section_break_${r + 1}`,
    role: "section_break",
    coordinate,
  }));
  const source = "https://example.org/edition";
  const root = {
    id: `#${SKELETON_ROOT}`,
    name: TITLE,
    length: [pageAt, 1],
    unit: "ordinals",
    is_segment_line: true,
    meta: { skeleton: ["part", "page", "accolade", "measure"] },
    statements: { type: ["lrmoo:F3_Manifestation"], "schema:bookEdition": ["2nd edition"] },
    provenance: [
      {
        property: "rdf:type",
        value: { id: "lrmoo:F3_Manifestation" },
        method: "imported",
        basis: [source],
      },
      { property: "schema:bookEdition", value: "2nd edition", method: "imported", basis: [source] },
    ],
    regions: regionList,
    flow_control: breaks,
    children: partTimelines,
  };
  return {
    "@context": {
      ...FORMAT_CONTEXT,
      lrmoo: "http://iflastandards.info/ns/lrm/lrmoo/",
      rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
      schema: "http://schema.org/",
    },
    timetoshare: SCHEMA_VERSION,
    id: "#edition",
    name: TITLE,
    timelines: [root],
  };
}

/** The skeleton manifest's JSON text, as a `.tts.json` file holds it. */
export function skeletonText(): string {
  return JSON.stringify(skeletonManifest());
}
