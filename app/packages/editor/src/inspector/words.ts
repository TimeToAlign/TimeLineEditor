/**
 * The words the editor names things with: the levels of the canvas, the
 * kinds of bands and listed elements, the name an editor's target goes by,
 * the selection tab's word and title, and the subject the inspector names
 * beside its heading. Presentation only: what an
 * address names is core's resolver's to decide; this module only words it.
 */

import type {
  Address,
  EditorKind,
  Facet,
  Manifest,
  OpenEditor,
  ResolvedAddress,
  Selection,
  StatedEditorKind,
  View,
} from "@timetoalign/tilie-core";
import {
  addressWords,
  assertNever,
  entryWord,
  facetWord,
  isCommandError,
  resolveAddress,
  selectionOf,
} from "@timetoalign/tilie-core";
import type { PaneSource } from "@timetoalign/tilie-layout";
import type { Level, Subject } from "@timetoalign/tilie-writers";
import { resolveSelection } from "@timetoalign/tilie-writers";
import type { FontMetrics } from "@timetoalign/timetoshare";
import type { EffectiveSelection } from "./selection.ts";
import { effectiveSelection } from "./selection.ts";

/** The word of each level of the canvas, on the selection tab while an editor's target stands in for the selection. */
const LEVEL_WORDS: { readonly [level in Level]: string } = {
  arranger: "Arranger",
  bundle: "Bundle",
  group: "Group",
  timeline: "Timeline",
  children: "Children",
  flow: "Flow control",
};

/** The word of a level, capitalised: `Arranger`, `Bundle`, `Group`, `Timeline`, `Children`, `Flow control`. */
export function levelWord(level: Level): string {
  return LEVEL_WORDS[level];
}

/** The word of a band's facet, capitalised: `Markers`, `Conversion maps`, … */
export function bandWord(facet: Facet): string {
  const word = facetWord(facet);
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** What a bundle is called that has neither a `name` nor an `id`. */
const ANONYMOUS_BUNDLE_NAME = "Anonymous bundle";

/**
 * The name an editor's target goes by: a bundle's manifest `name`, else its
 * `id`, else "Anonymous bundle"; a group's or timeline's `name`, else its
 * id. A target the view does not hold goes by its address's words
 * (`addressWords`).
 */
export function editorName(view: View, target: Address): string {
  const resolved = resolveAddress(view, target);
  if (isCommandError(resolved)) return addressWords(view, target);
  switch (resolved.kind) {
    case "block": {
      const { manifest } = resolved.block;
      return manifest.name ?? manifest.id ?? ANONYMOUS_BUNDLE_NAME;
    }
    case "frame":
      return resolved.group.name ?? resolved.group.id;
    case "timeline":
      return resolved.at.timeline.name ?? resolved.at.timeline.id;
    case "workspace":
    case "title":
    case "card":
    case "band":
    case "entry":
    case "measure_map":
    case "timestamp":
    case "matchstamp":
    case "anchor":
    case "elision":
    case "flow_map":
    case "virtual_timeline":
    case "virtual_card":
    case "virtual_band":
    case "chunk":
    case "chunk_band":
    case "part":
      return addressWords(view, target);
    default:
      return assertNever(resolved);
  }
}

/** The words before the name of the timeline a children or flow-control editor edits. */
const STATED_TITLES: { readonly [kind in StatedEditorKind]: string } = {
  children: "Children of",
  flow: "Flow control of",
};

/**
 * The name of the open editor `editor` in the editing path and on the Edit
 * button: a children editor's `Children of` the name its timeline goes by, a
 * flow-control editor's `Flow control of` the name its root goes by, any
 * other the name its target goes by (`editorName`).
 */
export function editorTitle(
  view: View,
  editor: { readonly target: Address; readonly kind?: EditorKind },
): string {
  const name = editorName(view, editor.target);
  return editor.kind === "children" || editor.kind === "flow"
    ? `${STATED_TITLES[editor.kind]} ${name}`
    : name;
}

/** The selection tab's title line, and the word its tab is labelled by: what it shows, then its name. */
interface SelectionTitle {
  /** A level's word (`Arranger`, `Bundle`, `Children`, …), a subject's (`Group`, `Band`, `Element`, …) or `Selection`. */
  readonly word: string;
  readonly name: string;
}

/**
 * The title of the level whose innermost open editor is `innermost`: at
 * the top level (`undefined`) "Arranger" and the workspace's name, in an
 * editor its kind's word and the name its target goes by (`editorName`).
 */
function levelTitle(view: View, innermost: OpenEditor | undefined): SelectionTitle {
  return innermost === undefined
    ? { word: levelWord("arranger"), name: view.name }
    : { word: levelWord(innermost.kind), name: editorName(view, innermost.target) };
}

/** The word of one selected subject by the container it names. */
const SUBJECT_WORDS: { readonly [kind in Subject["kind"]]: string } = {
  block: "Bundle",
  frame: "Group",
  card: "Timeline",
  band: "Band",
  element: "Element",
};

/** The word of one selected subject: its container's, `Timeline` for a timeline or a virtual timeline itself. */
function subjectWord(subject: Subject): string {
  const { kind } = subject.resolved;
  return kind === "timeline" || kind === "virtual_timeline"
    ? "Timeline"
    : SUBJECT_WORDS[subject.kind];
}

/**
 * The title of what the selection tab shows (`effective`): the workspace
 * and an editor standing in for the selection as `levelTitle` words them;
 * one subject by its word and the name the inspector's heading gives it
 * (`inspectedSubject`: its name, else its id, else its words, as for an
 * anonymous bundle); several as `Selection` and their count, "3 selected".
 */
export function selectionTitle(view: View, effective: EffectiveSelection): SelectionTitle {
  const { subjects, editor } = effective;
  const [only] = subjects;
  if (editor !== null || only === undefined) return levelTitle(view, editor ?? undefined);
  const named = inspectedSubject(view, selectionOf(subjects.map(({ address }) => address)));
  const name = named === null ? "" : (named.name ?? named.id ?? named.words);
  return { word: subjects.length > 1 ? "Selection" : subjectWord(only), name };
}

/** The selection as the inspector reads it: resolved, what the selection tab shows, and its title. */
export interface ShownSelection {
  /** The selection resolved (`resolveSelection`), as every panel reads it. */
  readonly subjects: readonly Subject[];
  /** What the selection tab shows (`effectiveSelection`). */
  readonly effective: EffectiveSelection;
  /** The selection tab's title (`selectionTitle`). */
  readonly title: SelectionTitle;
}

/**
 * The selection `selection` as the inspector reads it with the innermost
 * editor `innermost` open, its drawings at `pane`: resolved, then what the
 * selection tab shows, then that tab's title. One reading for the
 * inspector and for the canvas's announcement of a selection made by key.
 */
export function shownSelection(
  view: View,
  selection: Selection,
  innermost: OpenEditor | undefined,
  metrics: FontMetrics,
  pane?: PaneSource,
): ShownSelection {
  const subjects = resolveSelection(view, selection, innermost ?? null, metrics, pane);
  const effective = effectiveSelection(view, selection, subjects, innermost, metrics, pane);
  return { subjects, effective, title: selectionTitle(view, effective) };
}

/**
 * What the inspector names beside its heading: the words for the kind of
 * element (and the part of it) the selection names, then the element's
 * name, or its id when it has no name. An anonymous bundle and several
 * selected elements have neither.
 */
interface InspectedSubject {
  /** `Bundle`, `Card of timeline`, `Anonymous bundle`, `2 selected`, … */
  readonly words: string;
  /** The element's name; `null` when it has none. */
  readonly name: string | null;
  /** The element's id when it has no name; else `null`. */
  readonly id: string | null;
}

/**
 * What an address names, worded: the parts it appends, innermost first
 * (`label`, `end`, `card`, `regions band`), the kind of the element they
 * belong to, its name and id, and whether its part `name` reads `title`
 * (a bundle's or a group's).
 */
interface Described {
  readonly parts: readonly string[];
  readonly kind: string;
  readonly name: string | null;
  readonly id: string | null;
  readonly titled: boolean;
}

function bundle(manifest: Manifest): Described {
  return { parts: [], kind: "bundle", name: manifest.name, id: manifest.id ?? null, titled: true };
}

function describe(resolved: ResolvedAddress): Described | null {
  switch (resolved.kind) {
    case "workspace":
      return null;
    case "block":
      return bundle(resolved.block.manifest);
    case "title":
      return { ...bundle(resolved.block.manifest), parts: ["title"] };
    case "frame": {
      const { name, id } = resolved.group;
      return { parts: [], kind: "group", name, id, titled: true };
    }
    case "timeline":
    case "card":
    case "band": {
      const { name, id } = resolved.at.timeline;
      const parts =
        resolved.kind === "timeline"
          ? []
          : resolved.kind === "card"
            ? ["card"]
            : [`${bandWord(resolved.facet).toLowerCase()} band`];
      return { parts, kind: "timeline", name, id, titled: false };
    }
    case "entry": {
      const { element } = resolved;
      return {
        parts: [],
        kind: entryWord(resolved.entry, element),
        name: element.name,
        id: element.id,
        titled: false,
      };
    }
    case "measure_map": {
      const { name, id } = resolved.map;
      return { parts: [], kind: "measure map", name, id, titled: false };
    }
    case "timestamp": {
      const { name = null, id } = resolved.timestamp;
      return { parts: [], kind: "timestamp", name, id, titled: false };
    }
    case "matchstamp": {
      const { name, id } = resolved.matchstamp;
      return { parts: [], kind: "MatchStamp", name, id, titled: false };
    }
    case "anchor":
      return {
        parts: [],
        kind: "alignment anchor",
        name: null,
        id: resolved.anchor.id,
        titled: false,
      };
    case "elision":
      return { parts: [], kind: "elision", name: null, id: resolved.elision.id, titled: false };
    case "flow_map": {
      const { name = null, id } = resolved.flowMap;
      return { parts: [], kind: "FlowMap", name, id, titled: false };
    }
    case "virtual_timeline":
    case "virtual_card":
    case "virtual_band": {
      const { name = null, id } = resolved.virtual;
      const parts =
        resolved.kind === "virtual_timeline"
          ? []
          : resolved.kind === "virtual_card"
            ? ["card"]
            : [`${bandWord(resolved.facet).toLowerCase()} band`];
      return { parts, kind: "virtual timeline", name, id, titled: false };
    }
    case "chunk": {
      const line = describe({ ...resolved.line, block: resolved.block });
      return line === null ? null : { ...line, parts: [`chunk ${resolved.chunk + 1}`] };
    }
    case "chunk_band": {
      const line = describe({ ...resolved.line, block: resolved.block });
      const band = `${bandWord(resolved.facet).toLowerCase()} band`;
      return line === null ? null : { ...line, parts: [`chunk ${resolved.chunk + 1}`, band] };
    }
    case "part": {
      const owner = describe(resolved.owner);
      if (owner === null) return null;
      const word = resolved.word === "name" && owner.titled ? "title" : resolved.word;
      return { ...owner, parts: [word, ...owner.parts] };
    }
  }
}

/**
 * The subject the selection names: for one address, what core resolves it
 * to (the bundle, a group, a measure map, a timeline, a conversion map, a
 * region, a jump, a jump target, a break, a section break, a barline, a timestamp, a
 * MatchStamp, an alignment anchor, a FlowMap or a virtual timeline), each part the
 * address appends prefixed (`Card of
 * timeline`, `Coordinate of timestamp`, `Regions band of timeline`, `Chunk 3
 * of virtual timeline`, `Label of chunk 3 of virtual timeline`); for
 * several addresses their count; `null` for no selection or an address
 * naming nothing.
 */
export function inspectedSubject(view: View, selection: Selection): InspectedSubject | null {
  const addresses = [...selection.values()];
  const [address] = addresses;
  if (address === undefined) return null;
  if (addresses.length > 1) return { words: `${addresses.length} selected`, name: null, id: null };
  const resolved = resolveAddress(view, address);
  const found = isCommandError(resolved) ? null : describe(resolved);
  if (found === null) return null;
  const owner = found.name === null && found.id === null ? `anonymous ${found.kind}` : found.kind;
  const words = [...found.parts, owner].join(" of ");
  return {
    words: words.charAt(0).toUpperCase() + words.slice(1),
    name: found.name,
    id: found.name === null ? found.id : null,
  };
}
