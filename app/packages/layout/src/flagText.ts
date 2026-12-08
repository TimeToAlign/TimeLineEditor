/**
 * The text of the coordinate flag: where a timestamp lies, the value of
 * each of its rows, and the parts the flag adds for a flow.
 */

import type {
  Block,
  Coordinate,
  Expressed,
  Manifest,
  Occurrence,
  Pin,
  ResolvedVirtualTimeline,
  SkeletonWords,
  Timestamp,
  TimestampRow,
} from "@timetoalign/tilie-core";
import {
  coordinateWord,
  countedValue,
  FlowMapError,
  findTimeline,
  foldVirtual,
  measureText,
  namedByLevel,
  prettyText,
  resolveVirtualTimeline,
  skeletonWords,
  timestampRows,
  unfoldVirtual,
} from "@timetoalign/tilie-core";
import { checkedCoordinate, compareCoordinates } from "@timetoalign/tilie-core/numbers";
import { virtualCards } from "./reading.ts";

/** Where a timestamp lies: its anchor's name and pretty coordinate, as `Form at 13 1/2 ♩`. */
export function placeText(timestamp: Timestamp): string {
  const [anchor] = timestamp.parts;
  if (anchor === undefined) throw new Error("a timestamp has its anchor's part");
  const { position, numberType, unit } = anchor;
  return `${anchor.name} at ${prettyText(position, numberType, unit, timestamp.granularity.decimals)}`;
}

/**
 * An expressed value as the flag writes it, rounded to `decimals` places:
 * a number as its pretty text, a label as it is, a measure by its name,
 * outputs by name.
 */
function expressedText(value: Expressed, decimals: number): string {
  if (typeof value === "string") return value;
  if ("record" in value) return `${measureText(value.record)} measure`;
  if ("outputs" in value) {
    return Object.entries(value.outputs)
      .map(([name, output]) => `${name} ${expressedText(output, decimals)}`)
      .join(" · ");
  }
  return prettyText(value.value, value.numberType, value.unit, decimals);
}

/** What a timeline's values count inside a skeleton: the unit spelled out and the length of one item (core's `SkeletonWords`). */
export type Counting = Pick<SkeletonWords, "unit" | "itemLength">;

/**
 * The value of one row of a timestamp as the flag writes it, rounded to
 * `decimals` places; a row that gives none says why, in core's words. Given
 * `counting`, a coordinate in `ordinals` counts its items (core's
 * `countedValue`: divided by the item length, if any, in the axis's
 * number type), is written as values of the number type it gives are
 * (a float rounded to `decimals` places) and is followed by the unit
 * spelled out (`1/4 accolades`, `5/8 pages`) instead of its own unit.
 */
export function rowValueText(
  row: TimestampRow,
  decimals: number,
  counting: Counting | null = null,
): string {
  const { value } = row;
  if (value === null) return row.missing ?? "";
  if (
    counting !== null &&
    row.row.map === null &&
    typeof value === "object" &&
    "unit" in value &&
    value.unit === "ordinals"
  ) {
    const counted = countedValue(value.value, value.numberType, counting.itemLength);
    return `${prettyText(counted.value, counted.numberType, null, decimals)} ${counting.unit}`;
  }
  return expressedText(value, decimals);
}

/** One part of a timestamp as the flag shows it: its timeline's name, then its rows. */
export interface FlagPart {
  readonly timeline: string;
  /** Its timeline's name, headed by its level inside a skeleton (`page 129`; core's `namedByLevel`). */
  readonly name: string;
  /** What its coordinate's row is called (core's `coordinateWord`): `ordinal` in `ordinals`, else `coordinate`. */
  readonly coordinateName: string;
  /**
   * Inside a skeleton, what its values count: the unit spelled out (`pages`, `accolades`) and
   * the length of one item; `null` elsewhere.
   */
  readonly counting: Counting | null;
  /** Its coordinate's row and one row per map drawn for it, top to bottom as they are drawn. */
  readonly rows: readonly TimestampRow[];
}

/**
 * The rows of `pin` (core's `timestampRows`) grouped by part in their order,
 * top to bottom where the reading crosses each part's timeline: each part's
 * consecutive rows of one timeline, in their order (its maps drawn above its
 * line before its coordinate), named by its coordinate row's label. With
 * `manifest`, the pin's block's, a part inside a skeleton is headed by its
 * level and counts what its values count (core's `skeletonWords`): pages,
 * or below the unit level its own level's items.
 */
export function flagParts(pin: Pin, manifest?: Manifest): FlagPart[] {
  const units = new Map(pin.timestamp.parts.map((part) => [part.timeline, part.unit]));
  const parts: FlagPart[] = [];
  const named = (timeline: string, label: string): Pick<FlagPart, "name" | "counting"> => {
    const words = manifest === undefined ? null : skeletonWords(manifest, timeline);
    const counting = words === null ? null : { unit: words.unit, itemLength: words.itemLength };
    return { name: namedByLevel(label, words), counting };
  };
  for (const row of timestampRows(pin)) {
    const last = parts.at(-1);
    if (last !== undefined && last.timeline === row.timeline) {
      const words = row.row.map === null ? named(row.timeline, row.label) : last;
      parts[parts.length - 1] = { ...last, ...words, rows: [...last.rows, row] };
    } else {
      const unit = units.get(row.timeline);
      parts.push({
        timeline: row.timeline,
        ...named(row.timeline, row.label),
        coordinateName: unit === undefined ? "coordinate" : coordinateWord(unit),
        rows: [row],
      });
    }
  }
  return parts;
}

/** One row the flag adds for a flow: what it names and its value as the flag writes it. */
export interface FlowFlagRow {
  /** Unique within its part. */
  readonly key: string;
  readonly name: string;
  readonly value: string;
}

/**
 * A part the flag adds below the timestamp's for a flow (plan of the canvas's
 * virtual cards; TimeToShare's `docs/drawing.md`, section 8.10): the written
 * position of a virtual timeline's played one, or the played positions of a
 * root's written one on its virtual cards.
 */
export interface FlowFlagPart {
  /** Unique within the flag: `written <V>` or `played <R>`. */
  readonly key: string;
  readonly name: string;
  readonly rows: readonly FlowFlagRow[];
}

/** A virtual timeline of `manifest` resolved through a FlowMap of its own root, else `null`. */
function flowVirtual(manifest: Manifest, id: string): ResolvedVirtualTimeline | null {
  try {
    const resolved = resolveVirtualTimeline(manifest, id);
    return resolved.kind === "flow_map" && resolved.through === null ? resolved : null;
  } catch (error) {
    if (error instanceof FlowMapError) return null;
    throw error;
  }
}

/** The name of a timeline, a virtual timeline or a group of `manifest`: its `name`, else its ID. */
function nameIn(manifest: Manifest, id: string): string {
  const named =
    findTimeline(manifest, id) ??
    (manifest.virtual_timelines ?? []).find((item) => item.id === id) ??
    manifest.groups.find((item) => item.id === id);
  return named?.name ?? id;
}

/** A coordinate as the flag writes it, rounded to `decimals` places. */
function coordinateText(coordinate: Coordinate, decimals: number): string {
  return prettyText(coordinate.value, coordinate.numberType, coordinate.unit, decimals);
}

/**
 * The parts the flag adds to `pin`'s for flows, the block's manifest
 * `manifest` drawn at `places`, its values rounded to `decimals` places:
 *
 * - where the anchor is a virtual timeline `V` resolved through a FlowMap of
 *   its root `R`, the part `written <V>`, named by `R`, with the row
 *   `coordinate`, the position written that `V` plays at the anchor's
 *   (core's `foldVirtual`), and the row `occurrence`, `k of n`, the place of
 *   the anchor's position among every played position of that written one
 *   (`unfoldVirtual`); inside a gap the one row `coordinate`, `in a gap`;
 * - for every part of the timestamp whose timeline is a root `R` with a
 *   virtual card drawn (`virtualCards`), the part `played <R>`, named
 *   `<R's name> played`, with one row per such card in the block's order,
 *   named by its virtual timeline (followed by ` in <group's name>` for a
 *   card in a frame), its value every played position of the part's
 *   coordinate in the order played, joined by `, `, or `not played`.
 *
 * None for a pin of a timeline outside every flow.
 */
export function flowFlagParts(
  manifest: Manifest,
  places: Block["places"],
  pin: Pin,
  decimals: number,
): FlowFlagPart[] {
  const parts: FlowFlagPart[] = [];
  const [anchor] = pin.timestamp.parts;
  const resolved = anchor === undefined ? null : flowVirtual(manifest, anchor.timeline);
  if (anchor !== undefined && resolved !== null) {
    const played = checkedCoordinate(anchor.unit, anchor.numberType, anchor.position);
    parts.push({
      key: `written ${anchor.timeline}`,
      name: nameIn(manifest, resolved.source),
      rows: writtenRows(resolved, played, decimals),
    });
  }
  const cards = virtualCards(manifest, places);
  for (const part of pin.timestamp.parts) {
    if (!manifest.timelines.some((root) => root.id === part.timeline)) continue;
    const written = checkedCoordinate(part.unit, part.numberType, part.position);
    const rows = cards.flatMap(({ timeline, group }): FlowFlagRow[] => {
      const virtual = flowVirtual(manifest, timeline);
      if (virtual === null || virtual.source !== part.timeline) return [];
      const own = nameIn(manifest, timeline);
      return [
        {
          key: `${timeline} ${group ?? ""}`,
          name: group === null ? own : `${own} in ${nameIn(manifest, group)}`,
          value: playedText(virtual, written, decimals),
        },
      ];
    });
    if (rows.length > 0) {
      parts.push({
        key: `played ${part.timeline}`,
        name: `${nameIn(manifest, part.timeline)} played`,
        rows,
      });
    }
  }
  return parts;
}

/** The rows of the written position `resolved` plays at `played`. */
function writtenRows(
  resolved: ResolvedVirtualTimeline,
  played: Coordinate,
  decimals: number,
): FlowFlagRow[] {
  const written = foldOrNull(resolved, played);
  if (written === null) return [{ key: "coordinate", name: "coordinate", value: "in a gap" }];
  const occurrences = unfoldVirtual(resolved, written);
  const index = occurrences.findIndex((each) => compareCoordinates(each.played, played) === 0);
  const rows: FlowFlagRow[] = [
    { key: "coordinate", name: "coordinate", value: coordinateText(written, decimals) },
  ];
  const found = occurrences[index];
  if (found !== undefined) {
    rows.push({
      key: "occurrence",
      name: "occurrence",
      value: `${found.occurrence} of ${found.of}`,
    });
  }
  return rows;
}

/** The written position `resolved` plays at `played`; `null` in a gap, at its length or outside its axis. */
function foldOrNull(resolved: ResolvedVirtualTimeline, played: Coordinate): Coordinate | null {
  try {
    return foldVirtual(resolved, played);
  } catch (error) {
    if (error instanceof FlowMapError) return null;
    throw error;
  }
}

/** Every played position of `written` on `virtual`, joined by `, `; `not played` for none. */
function playedText(
  virtual: ResolvedVirtualTimeline,
  written: Coordinate,
  decimals: number,
): string {
  let occurrences: readonly Occurrence[];
  try {
    occurrences = unfoldVirtual(virtual, written);
  } catch (error) {
    if (!(error instanceof FlowMapError)) throw error;
    occurrences = [];
  }
  if (occurrences.length === 0) return "not played";
  return occurrences.map((each) => coordinateText(each.played, decimals)).join(", ");
}
