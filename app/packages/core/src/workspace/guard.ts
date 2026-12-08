/** The side-effect guard: an open editor changes only the element it edits. */

import type { ElementType, Rule } from "@timetoalign/timetoshare";
import type { ChangeSet } from "../commands/mutations.ts";
import type { ParsedCommand, StyleCommand } from "../commands/types.ts";
import type { CommandError } from "../errors.ts";
import { assertNever, ErrorCode, isCommandError, problem } from "../errors.ts";
import type { PathSegment } from "../json.ts";
import { canonicalText, compareCodePoints, jsonEqual } from "../json.ts";
import type { ElementAddress } from "../manifest/address.ts";
import { addressKey, idAddress } from "../manifest/address.ts";
import type { CardPlace, ItemPlace, PlaceKey } from "../manifest/containers.ts";
import {
  placeAt,
  placedContainer,
  placedElement,
  placeEntries,
  placeKeyText,
} from "../manifest/containers.ts";
import { contains, containsIn } from "../manifest/contains.ts";
import type { ElementKey } from "../manifest/elements.ts";
import { couldMatch } from "../manifest/elements.ts";
import { ENTRY_KINDS, entriesOf } from "../manifest/files.ts";
import type { Manifest, ReadonlyView, TimelineManifest } from "../manifest/types.ts";
import type { Address, ResolvedAddress } from "./address.ts";
import {
  addressWords,
  elementAddressOf,
  inBlock,
  indexOf,
  isElementAddress,
  readAddress,
  resolveAddress,
  WORKSPACE,
} from "./address.ts";
import type { Block, BlockId } from "./blocks.ts";
import type { OpenEditor } from "./sessions.ts";
import type { View } from "./view.ts";

/**
 * The members of a block an element's editor never changes (an arrangement
 * and whether the block is hidden are the block's, an absent one compared as
 * none). `x`, `y`,
 * `width` and `height` are the block adapting to what it holds, and the
 * places and manifest are compared key by key.
 */
const FIXED_MEMBERS = [
  "scale",
  "length",
  "spacing",
  "margin",
  "index",
  "parent",
  "arrangement",
  "hidden",
] as const;

/**
 * The members of a group's place that the editor of one of its members
 * changes: the length and scale the members share are each member's own,
 * a horizontal stretch keeps the frame's requested width in proportion,
 * and a change of a member card's spacing or margin keeps the frame's requested
 * height in proportion.
 */
const SHARED_MEMBERS: readonly string[] = ["length", "scale", "width", "height"];

/**
 * The members of a sibling card's place that the editor of a member
 * changes: a horizontal stretch of the group keeps every card's requested
 * width in proportion.
 */
const SIBLING_MEMBERS: readonly string[] = ["width"];

/** The manifest members compared first, in this order; the others follow by code point. */
const TOP_MEMBERS = ["id", "name", "meta"];

/**
 * The manifest members compared element by element or member by member,
 * never as a top-level member, and `@context`, which follows from the
 * statements compared element by element.
 */
const LISTED_MEMBERS = [
  "timelines",
  "groups",
  "measure_maps",
  "virtual_timelines",
  "graphical",
  "@context",
];

/** The `graphical` members compared first, in this order; the others follow by code point. */
const GRAPHICAL_MEMBERS = ["rules", "styles", "order"];

/** The members of a manifest and of its `graphical` named by a plural noun: they "lie" outside. */
const PLURAL_MEMBERS: ReadonlySet<string> = new Set(["statements", "rules", "styles"]);

/** A `side_effect` refusal of `what`, at `path`; `plural` where `what` names several things. */
type Refuse = (what: string, path: readonly PathSegment[], plural?: boolean) => CommandError;

/** An address as a refusal names it (`addressWords`), in the view before the command or after it. */
type Words = (address: Address) => string;

const same = (left: unknown, right: unknown): boolean =>
  left === right || (left !== undefined && right !== undefined && jsonEqual(left, right));

const byCodePoint = (keys: Iterable<string>): string[] => [...keys].sort(compareCodePoints);

/** The keys of every object given, once each, by code point. */
function keysOf(...objects: readonly (object | undefined)[]): string[] {
  return byCodePoint(new Set(objects.flatMap((value) => Object.keys(value ?? {}))));
}

/** The address key of the element with ID `id` in block `block`, a refusal's path. */
const keyIn = (block: BlockId, id: string): string => addressKey(inBlock(block, idAddress(id)));

/** `first`, those of `keys` that it lists, followed by the rest of `keys` by code point. */
function inOrder(first: readonly string[], keys: Iterable<string>): string[] {
  const all = new Set(keys);
  return [
    ...first.filter((key) => all.has(key)),
    ...byCodePoint(all).filter((key) => !first.includes(key)),
  ];
}

/** One manifest as the guard reads it: its elements, its ancestry and what the edited element contains. */
interface Scope {
  readonly manifest: Manifest;
  readonly keys: readonly ElementKey[];
  readonly ancestry: ReadonlyMap<string, readonly string[]>;
  readonly inside: (element: ElementAddress) => boolean;
}

function scopeOf(manifest: Manifest, element: string): Scope {
  const { elements, ancestry } = indexOf(manifest);
  return { manifest, keys: elements, ancestry, inside: containsIn(manifest, element) };
}

/** Whether `key` names a group or a timeline of `scope`'s manifest. */
function namesGroupOrTimeline(scope: Scope, key: string): boolean {
  return scope.ancestry.has(key) || scope.manifest.groups.some((group) => group.id === key);
}

/**
 * Whether a key of `graphical.order` naming a group or a timeline lies
 * inside: the edited element contains it in each manifest
 * that has it.
 */
function keyInside(scopes: readonly Scope[]): (key: string) => boolean {
  return (key) =>
    scopes.every((scope) => !namesGroupOrTimeline(scope, key) || scope.inside(idAddress(key)));
}

/**
 * Whether a place lies inside: the edited element contains the frame or
 * card it names (a card belongs to its timeline) in each manifest that
 * draws it.
 */
function placeInside(scopes: readonly Scope[]): (key: PlaceKey) => boolean {
  return (key) =>
    scopes.every((scope) => {
      const container = placedContainer(scope.manifest, key);
      return container === undefined || scope.inside(container.address);
    });
}

const rulesOf = (manifest: Manifest): readonly ReadonlyView<Rule>[] =>
  manifest.graphical?.rules ?? [];

/**
 * Whether a rule lies inside in each scope. A rule whose selector's
 * `within` names a group matches only what the group's frame holds
 * (drawing.md section 2.3), so it lies inside exactly where the edited
 * element contains that group, whatever its matches' addresses (an
 * ancestor line in the frame carries its ancestor's); any other rule lies
 * inside where the edited element contains every element it matches.
 */
function insideAll(
  scopes: readonly Scope[],
): (rule: Pick<ReadonlyView<Rule>, "select">) => boolean {
  return ({ select }) =>
    scopes.every(({ manifest, keys, ancestry, inside }) => {
      const { within } = select;
      if (within !== undefined && indexOf(manifest).groups.has(within)) {
        return inside(idAddress(within));
      }
      return keys.every((key) => !couldMatch(select, key, ancestry) || drawnInside(key, inside));
    });
}

/**
 * Whether the drawing `key` lies inside, `inside` telling what the edited
 * element contains: its address does, or it is a map drawn in the
 * conversion maps band of a timeline inside, which a timeline inherits from
 * its ancestors (drawing.md section 6.4, Conversion maps): restyling that
 * drawing changes nothing of the ancestor's own.
 */
function drawnInside(key: ElementKey, inside: (element: ElementAddress) => boolean): boolean {
  if (inside(key.address)) return true;
  return key.type === "map" && key.timeline !== null && inside(idAddress(key.timeline));
}

/**
 * Whether a rule lies inside `element` in each of `manifests`: `element`
 * contains the group its selector's `within` names, or else every element
 * it could match once drawn (`couldMatch`) there.
 */
export function ruleInside(
  manifests: readonly Manifest[],
  element: string,
): (rule: Pick<ReadonlyView<Rule>, "select">) => boolean {
  return insideAll(manifests.map((manifest) => scopeOf(manifest, element)));
}

/**
 * A manifest as seen from outside `element`, cut into comparable parts, each
 * the canonical text of its value (`canonicalText`): per timeline (its lists
 * reduced to their ids), per map, region and flow-control element, per group, per measure
 * map, per virtual timeline outside, per named timestamp, per elision, each without what
 * it states; the statements
 * and provenance of each timeline and region; the other top-level members
 * but `@context`; the other `graphical`
 * members, the MatchStamps among them, a manifest without them (or without
 * a `graphical`) read as holding none, as a command completes it. The edited timeline's object, or the edited group's
 * and each of its members', stands as `{id}`; the named timestamps and the
 * elisions lying on a timeline inside, the entries and named timestamps the
 * edited element contains though their timeline lies outside (those a
 * virtual timeline's windows show) and the entries of `graphical.order` whose keys lie
 * inside (the group's display order, the band orders of the timelines it
 * holds) are left out; only the `rules` outside are kept, and of the
 * named styles only those they use.
 */
interface Projection {
  readonly elements: ReadonlyMap<string, string>;
  readonly described: ReadonlyMap<string, string>;
  readonly top: ReadonlyMap<string, string>;
  readonly graphical: ReadonlyMap<string, string>;
}

const ids = (list: readonly { readonly id: string }[]): string[] =>
  byCodePoint(list.map((entry) => entry.id));

const byId = <T extends { readonly id: string }>(list: readonly T[]): T[] =>
  [...list].sort((left, right) => compareCodePoints(left.id, right.id));

function project(
  manifest: Manifest,
  element: string,
  inside: (key: string) => boolean,
  contained: (id: string) => boolean,
  rules: readonly ReadonlyView<Rule>[],
  styles: readonly string[],
): Projection {
  const group = manifest.groups.find((item) => item.id === element);
  const hidden = new Set(group === undefined ? [element] : group.members);
  const elements = new Map<string, string>();
  const described = new Map<string, string>();
  // An element and what it states apart, so that a refusal names the statements where only they differ.
  const set = (id: string, value: object) => {
    const { statements, provenance, ...rest }: { statements?: unknown; provenance?: unknown } =
      value;
    elements.set(id, canonicalText(rest));
    described.set(
      id,
      canonicalText({
        ...(statements === undefined ? {} : { statements }),
        ...(provenance === undefined ? {} : { provenance }),
      }),
    );
  };
  const visit = (timeline: TimelineManifest) => {
    if (hidden.has(timeline.id)) {
      elements.set(timeline.id, canonicalText({ id: timeline.id }));
      return;
    }
    set(timeline.id, {
      ...timeline,
      children: ids(timeline.children),
      conversion_maps: ids(timeline.conversion_maps),
      regions: ids(timeline.regions),
      flow_control: ids(timeline.flow_control),
    });
    for (const kind of ENTRY_KINDS) {
      for (const entry of byId(entriesOf(timeline, kind))) {
        if (!contained(entry.id)) set(entry.id, entry);
      }
    }
    for (const child of byId(timeline.children)) visit(child);
  };
  for (const root of byId(manifest.timelines)) visit(root);
  for (const item of byId(manifest.groups)) {
    elements.set(
      item.id,
      canonicalText(
        item === group ? { id: item.id } : { ...item, members: byCodePoint(item.members) },
      ),
    );
  }
  for (const map of byId(manifest.measure_maps)) elements.set(map.id, canonicalText(map));
  // A virtual timeline lies inside the editor of a group having it as a member.
  for (const virtual of byId(manifest.virtual_timelines ?? [])) {
    if (!inside(virtual.id)) elements.set(virtual.id, canonicalText(virtual));
  }
  // A member a manifest leaves out is its complete form's empty one, as a command writes it.
  const {
    rules: _,
    styles: named = {},
    order = {},
    timestamps = [],
    matchstamps = [],
    elisions = [],
    ...rest
  } = manifest.graphical ?? {};
  for (const item of [...byId(timestamps), ...byId(elisions)]) {
    if (!inside(item.timeline) && !contained(item.id)) elements.set(item.id, canonicalText(item));
  }
  const top = new Map<string, string>();
  for (const [key, value] of Object.entries(manifest)) {
    if (!LISTED_MEMBERS.includes(key)) top.set(key, canonicalText(value));
  }
  const orders = Object.fromEntries(Object.entries(order).filter(([key]) => !inside(key)));
  const graphical = new Map<string, string>([
    ["rules", canonicalText(rules)],
    [
      "styles",
      canonicalText(
        Object.fromEntries(
          styles.filter((name) => Object.hasOwn(named, name)).map((name) => [name, named[name]]),
        ),
      ),
    ],
    ["order", canonicalText(orders)],
    ["matchstamps", canonicalText(matchstamps)],
  ]);
  for (const [key, value] of Object.entries(rest)) graphical.set(key, canonicalText(value));
  return { elements, described, top, graphical };
}

/**
 * Whether every change `changes` records in block `block` of `before` lies
 * inside `element`, so that the manifest outside it is as it was: no change
 * reached past its path there (`reaching`), and each of its paths names the
 * block itself (a block member: replacing the manifest reaches) or an
 * element the target contains (`resolveAddress`, `contains`). A path of the
 * workspace or in another block is compared on its own.
 */
function changedInside(before: View, block: BlockId, element: string, changes: ChangeSet): boolean {
  if (changes.reaching.has(block)) return false;
  const manifest = before.blocks[block]?.manifest;
  if (manifest === undefined) return false;
  return changes.targets.every(
    (target) =>
      target.block !== block ||
      !isElementAddress(target) ||
      (!isCommandError(resolveAddress(before, target)) &&
        contains(manifest, element, elementAddressOf(target))),
  );
}

/**
 * The first difference of the manifest outside `element`, the element
 * removed included. The manifests are projected (`project`) only when the
 * manifest changed and `changes`, where given, does not show every change
 * inside `element` (`changedInside`); the result is the same either way.
 */
function manifestChange(
  scopes: readonly [Scope, Scope],
  element: string,
  block: BlockId,
  target: Address,
  refuse: Refuse,
  words: Words,
  before: View,
  changes: ChangeSet | undefined,
): CommandError | null {
  const [was, now] = scopes;
  if (!namesGroupOrTimeline(now, element)) {
    return refuse(`the removal of ${words(target)}`, [addressKey(target)]);
  }
  if (was.manifest === now.manifest) return null;
  if (changes !== undefined && changedInside(before, block, element, changes)) return null;
  const inside = insideAll(scopes);
  const outside = scopes.map(({ manifest }) => rulesOf(manifest).filter((item) => !inside(item)));
  const styles = byCodePoint(
    new Set(outside.flat().flatMap((item) => (typeof item.set === "string" ? [item.set] : []))),
  );
  const keys = keyInside(scopes);
  // An entry or a named timestamp of a timeline outside that the edited element contains all the
  // same: one a virtual timeline's windows show (core's `contains`).
  const held = (id: string) => scopes.every((scope) => scope.inside(idAddress(id)));
  const [wasOutside = [], nowOutside = []] = outside;
  const a = project(was.manifest, element, keys, held, wasOutside, styles);
  const b = project(now.manifest, element, keys, held, nowOutside, styles);
  // An element the target contains that is gone from `after` is removed inside the target.
  const differs = (id: string) =>
    a.elements.get(id) !== b.elements.get(id) &&
    !(was.inside(idAddress(id)) && !b.elements.has(id));
  const changed = (id: string) => refuse(words(inBlock(block, idAddress(id))), [keyIn(block, id)]);
  function* walk(): Generator<string> {
    for (const { keys } of [was, now]) {
      for (const key of keys) if (key.address.id !== undefined) yield key.address.id;
    }
    // Elements the block does not draw: the children of a root drawn only as an ancestor line,
    // the jump targets, the measure maps and the named timestamps of a timeline drawn nowhere.
    yield* new Set([...a.elements.keys(), ...b.elements.keys()]);
  }
  // A differing element the target contains on one side only (a member joining or leaving
  // the group) is named only when nothing outside it differs.
  let contained: string | undefined;
  for (const id of walk()) {
    if (!differs(id)) continue;
    if (!was.inside(idAddress(id)) && !now.inside(idAddress(id))) return changed(id);
    contained ??= id;
  }
  if (contained !== undefined) return changed(contained);
  // What an element outside states, which a removal inside prunes where a value names it.
  for (const id of walk()) {
    const [was, now] = [a.described.get(id), b.described.get(id)];
    if (was !== undefined && now !== undefined && was !== now) {
      const where = words(inBlock(block, idAddress(id)));
      return refuse(`the statements of ${where}`, [keyIn(block, id), "statements"], true);
    }
  }
  for (const key of inOrder(TOP_MEMBERS, [...a.top.keys(), ...b.top.keys()])) {
    if (a.top.get(key) !== b.top.get(key)) {
      return refuse(
        `the manifest's ${key} in ${words({ block })}`,
        [block, "manifest", key],
        PLURAL_MEMBERS.has(key),
      );
    }
  }
  for (const key of inOrder(GRAPHICAL_MEMBERS, [...a.graphical.keys(), ...b.graphical.keys()])) {
    if (a.graphical.get(key) !== b.graphical.get(key)) {
      return refuse(
        `the graphical ${key} of ${words({ block })}`,
        [block, "manifest", "graphical", key],
        PLURAL_MEMBERS.has(key),
      );
    }
  }
  return null;
}

/** The first change of a block outside its element `element`: its placement, a key, its manifest. */
function blockChange(
  before: View,
  was: Block | undefined,
  now: Block | undefined,
  element: string,
  target: Address,
  refuse: Refuse,
  words: Words,
  changes: ChangeSet | undefined,
): CommandError | null {
  if (was === undefined || now === undefined) {
    return refuse(`the removal of ${words(target)}`, [addressKey(target)]);
  }
  const block = was.id;
  const member = FIXED_MEMBERS.find((name) => !same(was[name], now[name]));
  if (member !== undefined)
    return refuse(`the ${member} of ${words({ block })}`, [addressKey({ block }), member]);
  const scopes = [scopeOf(was.manifest, element), scopeOf(now.manifest, element)] as const;
  const inside = placeInside(scopes);
  // The group the edited element is a member of in both manifests, whose shared members it changes.
  const groupOf = (manifest: Manifest) =>
    manifest.groups.find((group) => group.members.includes(element))?.id;
  const sharing =
    groupOf(was.manifest) === groupOf(now.manifest) ? groupOf(was.manifest) : undefined;
  // Whether the sharing group has `member` as a member in `manifest`: its card lies in the frame.
  const sharedBy = (manifest: Manifest, member: string): boolean =>
    manifest.groups.some((group) => group.id === sharing && group.members.includes(member));
  // The members of a place that the edited element shares: the group's, its siblings' cards'.
  const shared = (key: PlaceKey): readonly string[] => {
    if (key.item !== sharing) return [];
    if (key.member === undefined) return SHARED_MEMBERS;
    return sharedBy(was.manifest, key.member) && sharedBy(now.manifest, key.member)
      ? SIBLING_MEMBERS
      : [];
  };
  const unshared = (place: ItemPlace | CardPlace | undefined, members: readonly string[]) =>
    Object.fromEntries(Object.entries(place ?? {}).filter(([member]) => !members.includes(member)));
  const keptInside = (key: PlaceKey) => {
    const members = shared(key);
    return (
      inside(key) ||
      (members.length > 0 &&
        same(
          unshared(placeAt(was.places, key), members),
          unshared(placeAt(now.places, key), members),
        ))
    );
  };
  const stated = new Map<string, PlaceKey>();
  for (const [key] of [...placeEntries(was.places), ...placeEntries(now.places)]) {
    stated.set(placeKeyText(key), key);
  }
  const key = [...stated.entries()]
    .sort(([left], [right]) => compareCodePoints(left, right))
    .map(([, item]) => item)
    .find(
      (item) => !same(placeAt(was.places, item), placeAt(now.places, item)) && !keptInside(item),
    );
  if (key !== undefined) {
    const element =
      placedElement(now.manifest, key) ?? placedElement(was.manifest, key) ?? key.item;
    return refuse(`the place of ${words(inBlock(block, idAddress(element)))}`, [
      keyIn(block, element),
    ]);
  }
  return manifestChange(scopes, element, block, target, refuse, words, before, changes);
}

/**
 * The first change from `before` to `after` that lies outside `target`, the
 * innermost open editor's target, as a `side_effect` refusal; `null` when
 * every change lies inside it. In this order: the workspace's name, its
 * `graphical` or its arrangement; another block; for an element's editor, its block's scale, length, spacing,
 * margin, index, parent or arrangement, a place of a key the element does not contain (a group
 * member's editor also changes its group's length, scale and width and its
 * siblings' card widths), and the manifest outside the element (the element
 * removed included; a display or band order lies inside when the element
 * contains its group or timeline). A block's editor changes anything in its
 * own block but its removal. With `changes`, the change set of the command
 * that led from `before` to `after`, only the workspace and the blocks it names
 * are compared; the refusal is the same.
 */
export function sideEffect(
  before: View,
  after: View,
  target: Address,
  changes?: ChangeSet,
): CommandError | null {
  const parsed = readAddress(target, [addressKey(target)]);
  if (isCommandError(parsed)) return parsed;
  // The workspace holds everything.
  const { block } = parsed;
  if (block === undefined) return null;
  const element = parsed.id;
  const workspace = addressKey(WORKSPACE);
  const words: Words = (address) =>
    addressWords(isCommandError(resolveAddress(before, address)) ? after : before, address);
  const refuse: Refuse = (what, path, plural = false) =>
    problem(
      ErrorCode.sideEffect,
      `${what} ${plural ? "lie" : "lies"} outside ${words(target)}: an editor changes only what it edits`,
      path,
    );
  // A change set names the workspace and every block a command touched; without one, both views are scanned.
  // The settings are no command's to change, so they are never compared.
  if (changes === undefined || changes.targets.some((item) => item.block === undefined)) {
    if (before.name !== after.name) return refuse("the workspace name", [workspace, "name"]);
    if (!same(before.graphical, after.graphical)) {
      return refuse("the workspace's graphical", [workspace, "graphical"]);
    }
    if (!same(before.arrangement ?? null, after.arrangement ?? null)) {
      return refuse("the workspace's arrangement", [workspace, "arrangement"]);
    }
  }
  const touched =
    changes === undefined ? keysOf(before.blocks, after.blocks) : byCodePoint(changes.blocks);
  const other = touched.find((id) => id !== block && !same(before.blocks[id], after.blocks[id]));
  if (other !== undefined) return refuse(words({ block: other }), [addressKey({ block: other })]);
  if (element === undefined) {
    return Object.hasOwn(after.blocks, block)
      ? null
      : refuse(`the removal of ${words(target)}`, [addressKey(target)]);
  }
  return blockChange(
    before,
    before.blocks[block],
    after.blocks[block],
    element,
    target,
    refuse,
    words,
    changes,
  );
}

/** What the flow-control editor of a root edits, by the kind of element an address names. */
type FlowEdited = "flow_map" | "virtual_timeline" | "flow_control";

/**
 * The properties the flow-control editor lets a `set` give each kind of
 * element: of a FlowMap of its root and of a virtual timeline applying one,
 * those listed; of a flow-control element of the root's tree, every property
 * a `set` gives it (`null`), which core's own setters bound.
 */
const FLOW_EDITOR_SET: { readonly [kind in FlowEdited]: readonly string[] | null } = {
  flow_map: ["chunks", "name", "computed"],
  virtual_timeline: ["name", "place"],
  flow_control: null,
};

/**
 * The elements whose `display` the flow-control editor lets a `style` give
 * anywhere in its root's tree: the bands and what a band list shows in
 * them, so a band list's press works inside the editor as outside it.
 */
const BAND_DISPLAY: ReadonlySet<ElementType> = new Set(["band", "region", "map"]);

/** Whether `command` sets `display` alone on bands, Regions or maps of `manifest` that all lie inside `root`. */
function bandDisplayInside(manifest: Manifest, root: string, command: StyleCommand): boolean {
  const { select } = command;
  const properties = Object.keys(command.set);
  return (
    select.element !== undefined &&
    BAND_DISPLAY.has(select.element) &&
    properties.length === 1 &&
    properties[0] === "display" &&
    ruleInside([manifest], root)({ select })
  );
}

/**
 * The first address `command` aims at that the flow-control editor on the
 * root timeline `target` does not admit, with the property a `set` gives
 * it; `null` when it admits them all. It admits exactly: an `add` of a
 * FlowMap into the root, of a Region or a flow-control element into a
 * timeline of the root's tree and of a virtual timeline (into the block)
 * applying a FlowMap of the root; a `set` of a FlowMap of the root's
 * `chunks`, `name` and `computed` (a recomputation, with the lengths of the
 * virtual timelines playing it), of such a virtual timeline's `name` and
 * `place` (its card dropped on the canvas) and of any property of a
 * flow-control element of a timeline of the root's tree; a `remove` of any
 * of the three; a `style` for the root's block alone (`blocks`), not
 * naming a style, whose selector names addresses, each a flow-control
 * element of a timeline of the root's tree or a part of one (the display
 * controls of such an element), or which sets `display` alone on bands,
 * Regions or maps that all lie in the root's tree (`BAND_DISPLAY`: the
 * presses of a band list, its tree box's `within` the root included).
 * Nothing in another block.
 */
function flowRefused(
  view: View,
  target: Address,
  command: ParsedCommand,
): { readonly address: Address; readonly property: string | null } | null {
  const { block, id: root } = target;
  const manifest = block === undefined ? undefined : view.blocks[block]?.manifest;
  if (block === undefined || manifest === undefined || root === undefined) {
    return { address: target, property: null };
  }
  const ofRoot = (flowMap: string) =>
    (manifest.flow_maps ?? []).some((item) => item.id === flowMap && item.timeline === root);
  const inTree = (timeline: string) => contains(manifest, root, idAddress(timeline));
  /**
   * The kind of what `address` names where the editor edits it: a FlowMap of the root, a
   * virtual timeline applying one, a flow-control element of a timeline of the root's tree.
   */
  const flowKind = (address: Address): FlowEdited | null => {
    if (address.block !== block) return null;
    const resolved = resolveAddress(view, address);
    return isCommandError(resolved) ? null : editedKind(resolved);
  };
  /** Whether `address` names a flow-control element of a timeline of the root's tree or a part of one. */
  const flowControlOrPart = (address: Address): boolean => {
    let resolved = resolveAddress(view, address);
    if (isCommandError(resolved)) return false;
    while (resolved.kind === "part") resolved = resolved.owner;
    return editedKind(resolved) === "flow_control";
  };
  /** The kind of what `resolved` names where the editor edits it, as `flowKind` reads it. */
  function editedKind(resolved: ResolvedAddress): FlowEdited | null {
    switch (resolved.kind) {
      case "flow_map":
        return ofRoot(resolved.flowMap.id) ? "flow_map" : null;
      case "virtual_timeline":
        return ofRoot(resolved.virtual.map) ? "virtual_timeline" : null;
      case "entry":
        return resolved.entry === "flow_control" && inTree(resolved.at.timeline.id)
          ? "flow_control"
          : null;
      case "workspace":
      case "block":
      case "title":
      case "frame":
      case "timeline":
      case "card":
      case "band":
      case "measure_map":
      case "timestamp":
      case "matchstamp":
      case "anchor":
      case "elision":
      case "virtual_card":
      case "virtual_band":
      case "chunk":
      case "chunk_band":
      case "part":
        return null;
      default:
        return assertNever(resolved);
    }
  }
  switch (command.type) {
    case "add": {
      const { into } = command;
      const refused = { address: into, property: null };
      if (into.block !== block) return refused;
      if (command.flow_map !== undefined)
        return into.id === root && !into.part && !into.facet ? null : refused;
      if (command.region !== undefined || command.flow_control !== undefined) {
        const resolved = resolveAddress(view, into);
        const admitted =
          !isCommandError(resolved) &&
          resolved.kind === "timeline" &&
          inTree(resolved.at.timeline.id);
        return admitted ? null : refused;
      }
      if (command.virtual_timeline !== undefined) {
        const value = command.virtual_timeline;
        const map =
          typeof value === "object" && value !== null && "map" in value ? value.map : null;
        return isElementAddress(into) || typeof map !== "string" || !ofRoot(map) ? refused : null;
      }
      return refused;
    }
    case "set":
      for (const { target: address, values } of command.changes) {
        const kind = flowKind(address);
        const admitted = kind === null ? [] : FLOW_EDITOR_SET[kind];
        const property = Object.keys(values).find(
          (item) => admitted !== null && !admitted.includes(item),
        );
        if (property !== undefined) return { address, property };
      }
      return null;
    case "remove": {
      const address = command.targets.find((item) => flowKind(item) === null);
      return address === undefined ? null : { address, property: null };
    }
    case "style": {
      const { select, name, blocks = [] } = command;
      const addresses = select.addresses ?? [];
      const own = blocks.length > 0 && blocks.every((item) => item === block);
      if (name !== undefined || !own) return { address: target, property: null };
      if (bandDisplayInside(manifest, root, command)) return null;
      if (addresses.length === 0) return { address: target, property: null };
      const address = addresses
        .map((item) => inBlock(block, item))
        .find((item) => !flowControlOrPart(item));
      return address === undefined ? null : { address, property: null };
    }
    default:
      return assertNever(command);
  }
}

/**
 * The refusal of `command`, which led from `before` to `after`, by the
 * innermost open editor `editor`: for a flow-control editor, a `side_effect` for
 * the first address it does not admit (`flowRefused`); for any other, the
 * first change outside its target (`sideEffect`).
 */
export function editorSideEffect(
  before: View,
  after: View,
  editor: OpenEditor,
  command: ParsedCommand,
  changes?: ChangeSet,
): CommandError | null {
  if (editor.kind !== "flow") return sideEffect(before, after, editor.target, changes);
  const refused = flowRefused(before, editor.target, command);
  if (refused === null) return null;
  const { address, property } = refused;
  const words = (item: Address) =>
    addressWords(isCommandError(resolveAddress(before, item)) ? after : before, item);
  const what = property === null ? words(address) : `the ${property} of ${words(address)}`;
  return problem(
    ErrorCode.sideEffect,
    `${what} lies outside the flow-control editor of ${words(editor.target)}: an editor changes only what it edits`,
    property === null ? [addressKey(address)] : [addressKey(address), property],
  );
}
