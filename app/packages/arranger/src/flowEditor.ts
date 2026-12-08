/**
 * The flow subeditor's model: the FlowMaps of the edited root as rows, what
 * a drop on the new FlowMap's row lands as, and the commands each of its
 * actions stores. Pure: it reads views and manifests and builds commands;
 * the canvas dispatches them (`flowEditor.svelte.ts`).
 */

import type {
  AxisValue,
  Block,
  BlockId,
  Command,
  FlowMap,
  Granularity,
  Manifest,
  PlaceKey,
  TimelineManifest,
  View,
} from "@timetoalign/tilie-core";
import {
  assertNever,
  FlowMapError,
  findTimeline,
  idAddress,
  inBlock,
  isAtomicSection,
  isComputedFlowMap,
  resolveFlowMap,
  snapOnRow,
  timelineAxisOf,
} from "@timetoalign/tilie-core";
import {
  exactCoordinate,
  Rational,
  readAxisValue,
  subtractCoordinates,
  toAxisValue,
  toFloat,
  toRational,
} from "@timetoalign/tilie-core/numbers";
import type { Drawing } from "@timetoalign/tilie-layout";
import type { DescriptorSource } from "@timetoalign/tilie-writers";
import type { NumberType } from "@timetoalign/timetoshare";
import { JsonFloat } from "@timetoalign/timetoshare";
import { typedValue } from "./axisValues.ts";
import { cardAxisAt } from "./cardAxis.ts";
import { placeChanges, placeCommand } from "./items.ts";

/** One entry of a FlowMap's `chunks`: the ID of a Region, a child or a virtual timeline, or a gap. */
export type FlowEntry = FlowMap["chunks"][number];

/** What a chip on a row's head says: its convention, that it is canonical, how it was made, its findings. */
export type ChipKind = "convention" | "canonical" | "provenance" | "findings";

/** A chip on a row's head: its kind, its text and the sentence it stands for. */
export interface FlowChip {
  readonly kind: ChipKind;
  readonly text: string;
  readonly title: string;
}

/**
 * What playing flow control found for each convention, by convention: the
 * server's sentences (`POST /api/flows`). Without a server none is known.
 */
export type FlowFindings = ReadonlyMap<string, readonly string[]>;

/** No findings known. */
export const NO_FINDINGS: FlowFindings = new Map();

/** The server's refusal to play a root's flow control: its message. */
export interface FlowRefusal {
  readonly refused: string;
}

/**
 * Why no findings are shown: the server refused to play the flow control
 * (`refused`), or they could not be asked of it (no server answered, or it
 * failed otherwise); `message` is the server's or the failure's text.
 */
export interface FindingsFailure {
  readonly refused: boolean;
  readonly message: string;
}

/** The sentence the flow pane states for `failure`, its message kept whole. */
export function findingsFailureText(failure: FindingsFailure): string {
  return failure.refused
    ? `The flow control could not be played, so no findings are shown: ${failure.message}`
    : `The findings could not be asked of the server: ${failure.message}`;
}

/** One row of the pane: a FlowMap of the edited root. */
export interface FlowRow {
  /** The FlowMap's ID. */
  readonly id: string;
  /** Its name; else its convention; else its ID. */
  readonly name: string;
  /** Computed from flow control (a convention and an inferred provenance): read only, recomputed on request. */
  readonly computed: boolean;
  readonly chips: readonly FlowChip[];
  /**
   * The virtual timeline giving its axis to the root, the first in the
   * manifest's order that applies it to the root without `through`; `null`
   * where none does.
   */
  readonly virtual: string | null;
  readonly entries: readonly FlowEntry[];
}

/** The FlowMaps of `manifest` whose timeline is `root`, in the manifest's order. */
export function flowMapsOf(manifest: Manifest, root: string): readonly FlowMap[] {
  return (manifest.flow_maps ?? []).filter((flowMap) => flowMap.timeline === root);
}

/**
 * The virtual timeline of `manifest` that gives the FlowMap `flowMap` its
 * axis on its root `root`: the first applying it to `root` without
 * `through`; `null` where none does.
 */
export function virtualOf(manifest: Manifest, root: string, flowMap: string): string | null {
  const found = (manifest.virtual_timelines ?? []).find(
    (item) => item.map === flowMap && item.timeline === root && item.through === undefined,
  );
  return found?.id ?? null;
}

/** The chips of a FlowMap: its convention, canonical, its provenance's methods, its findings. */
function chipsOf(flowMap: FlowMap, findings: FlowFindings): FlowChip[] {
  const chips: FlowChip[] = [];
  const { convention } = flowMap;
  if (convention !== undefined && convention !== null) {
    chips.push({ kind: "convention", text: convention, title: `Convention: ${convention}` });
  }
  if (flowMap.canonical === true) {
    chips.push({
      kind: "canonical",
      text: "canonical",
      title: "The canonical reading of its root",
    });
  }
  const methods = [...new Set((flowMap.provenance ?? []).map((entry) => entry.method))];
  if (methods.length > 0) {
    chips.push({
      kind: "provenance",
      text: methods.join(", "),
      title: `Provenance: ${methods.join(", ")}`,
    });
  }
  const found = convention === undefined || convention === null ? [] : findings.get(convention);
  if (found !== undefined && found.length > 0) {
    chips.push({
      kind: "findings",
      text: `${found.length} ${found.length === 1 ? "finding" : "findings"}`,
      title: found.join("\n"),
    });
  }
  return chips;
}

/** The name a FlowMap's row shows: its name, else its convention, else its ID. */
export function rowName(flowMap: FlowMap): string {
  return flowMap.name ?? flowMap.convention ?? flowMap.id;
}

/** Compare two strings by Unicode code point, never by UTF-16 unit. */
function byCodePoint(left: string, right: string): number {
  const a = [...left];
  const b = [...right];
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    const difference = (a[index]?.codePointAt(0) ?? 0) - (b[index]?.codePointAt(0) ?? 0);
    if (difference !== 0) return difference;
  }
  return a.length - b.length;
}

/**
 * The rows of the pane of the flow editor of `root`: one per FlowMap of
 * `root`, the computed ones first, each part by name (by code point), then
 * by ID. While the editor is open, its pane keeps the order it first
 * showed (`keptOrder`).
 */
export function flowRows(
  manifest: Manifest,
  root: string,
  findings: FlowFindings = NO_FINDINGS,
): readonly FlowRow[] {
  const rows = flowMapsOf(manifest, root).map(
    (flowMap): FlowRow => ({
      id: flowMap.id,
      name: rowName(flowMap),
      computed: isComputedFlowMap(flowMap),
      chips: chipsOf(flowMap, findings),
      virtual: virtualOf(manifest, root, flowMap.id),
      entries: flowMap.chunks,
    }),
  );
  const ordered = (left: FlowRow, right: FlowRow) =>
    byCodePoint(left.name, right.name) || byCodePoint(left.id, right.id);
  return [
    ...rows.filter((row) => row.computed).sort(ordered),
    ...rows.filter((row) => !row.computed).sort(ordered),
  ];
}

/**
 * The IDs `ids` in the order a pane keeps while its editor is open:
 * those of `shown`, the order shown before, in that order, then the ones
 * `shown` lacks in the order of `ids`; an ID `ids` lacks is dropped. So a
 * row created or renamed while the editor is open keeps its place.
 */
export function keptOrder(shown: readonly string[], ids: readonly string[]): readonly string[] {
  const present = new Set(ids);
  const kept = shown.filter((id) => present.has(id));
  const known = new Set(kept);
  return [...kept, ...ids.filter((id) => !known.has(id))];
}

/**
 * A value of a manifest's own axis as text, which `typedValue` reads back
 * as the same value: an integer or float as written, a fraction `n/d` (an
 * integer where its denominator is 1).
 */
function valueText(value: AxisValue): string {
  if (value instanceof JsonFloat) return String(value.value);
  if (Array.isArray(value)) {
    const [numerator, denominator] = value as readonly unknown[];
    return String(denominator) === "1" ? String(numerator) : `${numerator}/${denominator}`;
  }
  return String(value);
}

/** A gap entry's length as text, as `typedValue` reads it back; empty for any other entry. */
export function gapText(entry: FlowEntry): string {
  return typeof entry === "string" ? "" : valueText(entry.gap);
}

/** Every timeline of `root`'s tree, `root` first, then its descendants in pre-order. */
function treeOf(root: TimelineManifest): TimelineManifest[] {
  return [root, ...root.children.flatMap(treeOf)];
}

/**
 * The text naming an entry: a Region's name, else its ID; a timeline's or
 * a virtual timeline's name, else its ID; a gap `gap <length>`.
 */
export function entryText(manifest: Manifest, entry: FlowEntry): string {
  if (typeof entry !== "string") return `gap ${valueText(entry.gap)}`;
  for (const timeline of manifest.timelines.flatMap(treeOf)) {
    if (timeline.id === entry) return timeline.name ?? entry;
    const region = timeline.regions.find((item) => item.id === entry);
    if (region !== undefined) return region.name ?? entry;
  }
  const virtual = (manifest.virtual_timelines ?? []).find((item) => item.id === entry);
  return virtual?.name ?? entry;
}

/**
 * What is dragged into the new FlowMap: an entry of a row (it lands as
 * itself, its source), a Region or child timeline of the root's tree from
 * the card, the card's own line (the whole root), a whole row (the virtual
 * timeline its FlowMap gives), or a stretch swept on a line of the card (a
 * new Region of that line's timeline).
 */
export type Dragged =
  | {
      readonly kind: "entry";
      readonly entry: FlowEntry;
      readonly from: { readonly flowMap: string; readonly index: number } | null;
    }
  | { readonly kind: "element"; readonly id: string }
  | { readonly kind: "root" }
  | { readonly kind: "row"; readonly flowMap: string }
  | {
      readonly kind: "sweep";
      readonly timeline: string;
      readonly start: AxisValue;
      readonly end: AxisValue;
    };

/**
 * The exact value of `value`, a value of an axis of number type
 * `numberType` as a manifest writes it there, in any of its spellings
 * (`[2, 4]` and `[1, 2]` alike): compared by value, never by spelling.
 */
export function exactValue(value: AxisValue, numberType: NumberType): Rational {
  return toRational(readAxisValue(value, numberType));
}

/**
 * Whether two lists of FlowMap entries are the same: the same IDs and gaps
 * of the same length by value, in the same order, on an axis of number type
 * `numberType`.
 */
export function sameEntries(
  left: readonly FlowEntry[],
  right: readonly FlowEntry[],
  numberType: NumberType,
): boolean {
  return (
    left.length === right.length &&
    left.every((entry, index) => {
      const other = right[index];
      if (typeof entry === "string" || typeof other === "string" || other === undefined) {
        return entry === other;
      }
      return exactValue(entry.gap, numberType).equals(exactValue(other.gap, numberType));
    })
  );
}

/**
 * The Region of the root `timeline` spanning it whole, from 0 to its
 * length by value, the first in its order; `null` where none does.
 */
function wholeRegionOf(timeline: TimelineManifest): string | null {
  const { length, number_type: numberType } = timeline;
  if (length === null) return null;
  const end = exactValue(length, numberType);
  const found = timeline.regions.find(
    (region) =>
      exactValue(region.start, numberType).numerator === 0n &&
      exactValue(region.end, numberType).equals(end),
  );
  return found?.id ?? null;
}

/**
 * What a drop of `dragged` writes before it lands, in block `block`'s
 * manifest, `root` the edited root: a Region over the whole root for the
 * root's line (none where one spans it already: it lands as that one), the
 * swept Region, the virtual timeline of a row (none where one gives its
 * axis); `null` where it lands as it is. A root of unknown length has no
 * Region over it, and nothing lands.
 */
export function writeFor(block: Block, root: string, dragged: Dragged): Command | null {
  const into = inBlock(block.id, idAddress(root));
  const { manifest } = block;
  switch (dragged.kind) {
    case "entry":
    case "element":
      return null;
    case "root": {
      const timeline = manifest.timelines.find((item) => item.id === root);
      if (timeline === undefined || timeline.length === null) return null;
      if (wholeRegionOf(timeline) !== null) return null;
      const zero = exactCoordinate(Rational.fromParts(0n, 1n), timeline.unit, timeline.number_type);
      if (zero === undefined) return null;
      return { type: "add", into, region: { start: toAxisValue(zero), end: timeline.length } };
    }
    case "sweep":
      return {
        type: "add",
        into: inBlock(block.id, idAddress(dragged.timeline)),
        region: { start: dragged.start, end: dragged.end },
      };
    case "row": {
      if (virtualOf(manifest, root, dragged.flowMap) !== null) return null;
      const flowMap = (manifest.flow_maps ?? []).find((item) => item.id === dragged.flowMap);
      const name = flowMap === undefined ? dragged.flowMap : rowName(flowMap);
      return {
        type: "add",
        into: { block: block.id },
        virtual_timeline: { map: dragged.flowMap, timeline: root, name },
      };
    }
    default:
      return assertNever(dragged);
  }
}

/**
 * The one ID `after` lists that `before` does not: the element a command
 * added, read through its result; `null` where there is not exactly one.
 */
export function addedId(
  before: readonly { readonly id: string }[],
  after: readonly { readonly id: string }[],
): string | null {
  const known = new Set(before.map((item) => item.id));
  const added = after.filter((item) => !known.has(item.id));
  return added.length === 1 ? (added[0]?.id ?? null) : null;
}

/** Every Region of `manifest`'s trees. */
function regionsOf(manifest: Manifest): readonly { readonly id: string }[] {
  return manifest.timelines.flatMap(treeOf).flatMap((timeline) => timeline.regions);
}

/**
 * The entry `dragged` lands as, read in `after`, the manifest once
 * `writeFor`'s command (if any) has been stored on `before`: an entry as
 * itself, a Region or child by its ID, the root as the Region spanning it,
 * a swept stretch as the Region written for it, a row as the virtual
 * timeline giving its axis. `null` where nothing was written for it.
 */
export function landedEntry(
  before: Manifest,
  after: Manifest,
  root: string,
  dragged: Dragged,
): FlowEntry | null {
  switch (dragged.kind) {
    case "entry":
      return dragged.entry;
    case "element":
      return dragged.id;
    case "root": {
      const timeline = after.timelines.find((item) => item.id === root);
      return timeline === undefined ? null : wholeRegionOf(timeline);
    }
    case "sweep":
      return addedId(regionsOf(before), regionsOf(after));
    case "row":
      return virtualOf(after, root, dragged.flowMap);
    default:
      return assertNever(dragged);
  }
}

/** `entries` with `entry` inserted before index `index` (at the end beyond it). */
export function inserted(
  entries: readonly FlowEntry[],
  index: number,
  entry: FlowEntry,
): readonly FlowEntry[] {
  const at = Math.max(0, Math.min(index, entries.length));
  return [...entries.slice(0, at), entry, ...entries.slice(at)];
}

/**
 * `entries` with the entry at `from` moved to land before index `to`
 * (counted in `entries` as they are, so `to` = `from` or `from + 1` leaves
 * them as they are), or copied there where `duplicate` (Alt).
 */
export function moved(
  entries: readonly FlowEntry[],
  from: number,
  to: number,
  duplicate: boolean,
): readonly FlowEntry[] {
  const entry = entries[from];
  if (entry === undefined) return entries;
  if (duplicate) return inserted(entries, to, entry);
  const without = [...entries.slice(0, from), ...entries.slice(from + 1)];
  return inserted(without, to > from ? to - 1 : to, entry);
}

/** `entries` without the entry at `index`. */
export function removedAt(entries: readonly FlowEntry[], index: number): readonly FlowEntry[] {
  return entries.filter((_, at) => at !== index);
}

/**
 * The command that stores the new FlowMap's `entries`: its `add` into the
 * root, for a FlowMap not yet written (`flowMap` null), its ID given by the
 * store; a `set` of its `chunks` once it is.
 */
export function draftCommand(
  block: BlockId,
  root: string,
  flowMap: string | null,
  entries: readonly FlowEntry[],
): Command {
  if (flowMap === null) {
    return { type: "add", into: inBlock(block, idAddress(root)), flow_map: { chunks: entries } };
  }
  return {
    type: "set",
    changes: [{ target: inBlock(block, idAddress(flowMap)), values: { chunks: entries } }],
  };
}

/**
 * The `set` placing the card of the virtual timeline `virtual` of `block`
 * at `(x, y)`, place coordinates of the block, drawn as `drawing`: its
 * place alone (`placeCommand`). The flow editor changes no other item's
 * place; the card is drawn after the ungrouped roots, so none of them
 * moves.
 */
export function placeVirtualCommand(
  block: Block,
  drawing: Drawing,
  virtual: string,
  x: number,
  y: number,
): Command {
  return placeCommand(block, drawing, placeChanges([[{ item: virtual }, { x, y }]]), false);
}

/**
 * The gap length typed as `text` on the axis of `root`, exact, as the
 * manifest writes it there (`typedValue`); a message where none fits or
 * the length is not positive.
 */
export function gapValue(text: string, root: TimelineManifest): AxisValue | string {
  const value = typedValue(text, root);
  if (typeof value === "string") return value;
  return exactValue(value, root.number_type).numerator > 0n
    ? value
    : `a gap is longer than 0: ${text.trim()}`;
}

/**
 * The length "+ Gap" gives the gap it adds at once to the edited row of
 * `root`'s flow editor, whose FlowMap is `flowMap`, as text `typedValue`
 * reads back to the same value: the length its last chunk plays, exact in
 * the root's number type; on a row without chunks (a new FlowMap not yet
 * written, `null`, or one playing nothing) the root's own length, the
 * stretch its line plays, empty where that is unknown; empty for a
 * FlowMap that does not resolve. An empty text adds no gap: its length is
 * typed first.
 */
export function proposedGap(manifest: Manifest, root: string, flowMap: string | null): string {
  const whole = (): string => {
    const length = manifest.timelines.find((item) => item.id === root)?.length ?? null;
    return length === null ? "" : valueText(length);
  };
  if (flowMap === null) return whole();
  try {
    const last = resolveFlowMap(manifest, flowMap).chunks.at(-1);
    if (last === undefined) return whole();
    return valueText(toAxisValue(subtractCoordinates(last.played.end, last.played.start)));
  } catch (error) {
    if (error instanceof FlowMapError) return "";
    throw error;
  }
}

/**
 * The length a gap's handle dragged to `length` (a float on the root's
 * axis, `perPixel` axis units per screen pixel) gives, as text `typedValue`
 * reads back: `length` rounded to the coarsest power of ten not coarser
 * than a pixel (`10 ^ floor(log10(perPixel))`; at least 1 on an integer
 * axis) and never below that step, so a gap stays longer than 0; written
 * with no more decimals than the step has, trailing zeros dropped.
 */
export function draggedGapText(length: number, perPixel: number, numberType: NumberType): string {
  const power = Math.floor(Math.log10(perPixel));
  const exponent = numberType === "int" ? Math.max(0, power) : power;
  const decimals = Math.max(0, -exponent);
  const step = 10 ** Math.max(0, exponent);
  const steps = Math.max(1, Math.round(decimals > 0 ? length * 10 ** decimals : length / step));
  if (decimals === 0) return String(steps * step);
  return (steps / 10 ** decimals).toFixed(decimals).replace(/\.?0+$/, "");
}

/** The timeline `id` of `manifest` at any depth; `undefined` where none is. */
export function timelineIn(manifest: Manifest, id: string): TimelineManifest | undefined {
  return findTimeline(manifest, id);
}

/**
 * The commands writing the flows the server computed for `root` (the
 * manifest `answer` of `POST /api/flows/flow-maps`) into `manifest`, block
 * `block`'s: each atomic section of `answer`'s root that `manifest` lacks
 * (by ID) added as a Region; for each computed FlowMap of `answer`'s root,
 * nothing where `manifest` holds a computed FlowMap of that convention with
 * the same chunks, else that one given `answer`'s chunks and provenance
 * (`set {computed}`, which writes the length of every virtual timeline
 * playing it), and where it holds none, `answer`'s added with its own ID,
 * name, convention, canonical and provenance.
 */
export function recomputeCommands(
  manifest: Manifest,
  block: BlockId,
  root: string,
  answer: Manifest,
): readonly Command[] {
  const into = inBlock(block, idAddress(root));
  const answered = answer.timelines.find((item) => item.id === root);
  const current = manifest.timelines.find((item) => item.id === root);
  if (answered === undefined || current === undefined) return [];
  const known = new Set(current.regions.map((region) => region.id));
  const commands: Command[] = answered.regions
    .filter((region) => isAtomicSection(answer, region) && !known.has(region.id))
    .map((region) => ({ type: "add", into, region }));
  const held = flowMapsOf(manifest, root).filter(isComputedFlowMap);
  for (const flowMap of flowMapsOf(answer, root).filter(isComputedFlowMap)) {
    const same = held.find((item) => item.convention === flowMap.convention);
    if (same !== undefined && sameEntries(same.chunks, flowMap.chunks, current.number_type)) {
      continue;
    }
    const { id, chunks, name, convention, canonical, provenance } = flowMap;
    if (same !== undefined) {
      commands.push({
        type: "set",
        changes: [
          {
            target: inBlock(block, idAddress(same.id)),
            values: { computed: { chunks, provenance } },
          },
        ],
      });
      continue;
    }
    commands.push({
      type: "add",
      into,
      flow_map: {
        id: (manifest.flow_maps ?? []).some((item) => item.id === id) ? undefined : id,
        chunks,
        ...(name === undefined ? {} : { name }),
        ...(convention === undefined ? {} : { convention }),
        ...(canonical === undefined ? {} : { canonical }),
        ...(provenance === undefined ? {} : { provenance }),
      },
    });
  }
  return commands;
}

/** The view's block `block`; throws where the view holds none. */
export function blockOfView(view: View, block: BlockId): Block {
  const found = view.blocks[block];
  if (found === undefined) throw new RangeError(`the view holds no block ${block}`);
  return found;
}

/** Whether `id` names a timeline of `root`'s tree in `manifest`, `root` itself included. */
function inTree(manifest: Manifest, root: string, id: string): boolean {
  const timeline = manifest.timelines.find((item) => item.id === root);
  return timeline !== undefined && treeOf(timeline).some((item) => item.id === id);
}

/** Whether `id` names a Region of a timeline of `root`'s tree. */
function regionInTree(manifest: Manifest, root: string, id: string): boolean {
  const timeline = manifest.timelines.find((item) => item.id === root);
  return (
    timeline !== undefined &&
    treeOf(timeline).some((member) => member.regions.some((region) => region.id === id))
  );
}

/**
 * What a press on the drawn element `source` of the edited card carries
 * into the new FlowMap, `root` the edited root: a Region of its tree (its
 * brace or its label) that Region; a child's line that child; the root's
 * own line the whole root; with `sweep` (Shift) the root's or a child's
 * line a stretch swept on it, read by `sweptValue` as the pointer moves
 * (`{kind: "line"}`); `null` for anything else, which the canvas keeps.
 */
export function cardPress(
  manifest: Manifest,
  root: string,
  source: DescriptorSource | null,
  sweep: boolean,
): Dragged | { readonly kind: "line"; readonly timeline: string } | null {
  if (source === null || source.role !== "primary") return null;
  const { address, type } = source;
  const id = address.id;
  if (id === undefined || address.facet !== undefined) return null;
  const line = (type === "timeline" || type === "child") && address.part === undefined;
  if (line && inTree(manifest, root, id)) {
    if (sweep) return { kind: "line", timeline: id };
    return id === root ? { kind: "root" } : { kind: "element", id };
  }
  if (sweep) return null;
  const brace = type === "region" && address.part === undefined;
  const label = type === "label" && address.part?.length === 1 && address.part[0] === "label";
  if ((brace || label) && regionInTree(manifest, root, id)) return { kind: "element", id };
  return null;
}

/**
 * The value of `timeline`'s own axis at the abscissa `x` of the card `card`
 * of `block`, drawn as `drawing`, exact in the timeline's number type: the
 * simplest value within half a screen pixel (`pixel`, block units per
 * screen pixel) at `granularity` (core's `snapOnRow`), as the manifest
 * writes it; `null` off the axis or inside a gap.
 */
export function sweptValue(
  block: Block,
  drawing: Drawing,
  card: PlaceKey,
  timeline: string,
  x: number,
  pixel: number,
  granularity: Granularity,
): AxisValue | null {
  const axis = cardAxisAt(block.manifest, drawing, card);
  const found = findTimeline(block.manifest, timeline);
  const p = axis?.valueAt(timeline, x) ?? null;
  const q = axis?.valueAt(timeline, x + pixel) ?? null;
  if (axis === null || found === undefined || p === null || q === null) return null;
  const h = Math.abs(q - p) / 2;
  if (!(h > 0)) return null;
  const spec = {
    block: block.id,
    granularity,
    anchor: timelineAxisOf(found, []),
    members: [],
  };
  const snapped = snapOnRow(spec, { timeline, map: null }, p, h, "no_server");
  const value = found.number_type === "float" ? toFloat(snapped) : snapped;
  const exact = exactCoordinate(value, found.unit, found.number_type);
  return exact === undefined ? null : toAxisValue(exact);
}
