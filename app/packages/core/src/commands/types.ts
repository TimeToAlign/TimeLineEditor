/**
 * The four commands over a workspace. Each is aimed at addresses; the kind of
 * the target, resolved from the address, decides what it does.
 */

import type {
  Declaration,
  Graphical,
  Lossless,
  ConversionMap as SchemaConversionMap,
  FlowControlElement as SchemaFlowControlElement,
  Group as SchemaGroup,
  MeasureMap as SchemaMeasureMap,
  Region as SchemaRegion,
  Selector,
  Timeline,
} from "@timetoalign/timetoshare";
import type { Json, JsonObject } from "../json.ts";
import type { ItemPlace, Places } from "../manifest/containers.ts";
import type { ElementBelief } from "../manifest/flow.ts";
import type {
  AnchorDisplay,
  AxisValue,
  Elision,
  FlowMap,
  Manifest,
  MeasureMap,
  ProvenanceEntry,
  ReadonlyView,
  Statements,
  TimestampDisplay,
} from "../manifest/types.ts";
import type { Address } from "../workspace/address.ts";
import type { BlockId, BlockPlacement, ItemArrangement } from "../workspace/blocks.ts";
import type { CanvasArrangement } from "../workspace/view.ts";

/** The width of an elision, in one of its three forms. */
export type ElisionWidth = NonNullable<Elision["width"]>;
/** A word of what an elision draws. */
export type ElisionDisplay = Elision["display"][number];

/**
 * The IDs of the elements a command creates, in the order it creates them:
 * every command may carry them. The reducer mints nothing; it takes each ID
 * from this list, and refuses a command whose list is too short or holds an
 * ID it does not take. The store fills the list of a command it dispatches,
 * after the IDs the command carries, and journals the command with it, so
 * replaying the journal creates the same IDs.
 *
 * Which elements take an ID from the list: those whose ID the editor
 * mints, never one the command's value states. A timeline, a child, a map,
 * a region, a measure map or a flow-control element is added with its own
 * `id` and takes none; a `group` takes one only where its value leaves `id`
 * out; a named timestamp, an elision, a named MatchStamp, an alignment
 * anchor, a match timestamp, a default timestamp and a segment a segment
 * line is given always take one. In the order they are created:
 *
 * - `add` of a `block`, or `set manifest` of one: the first segment of each
 *   segment line of known length that holds none, in the order of the
 *   lines, depth first.
 * - `add` of a root `timeline`: those segments of its own lines, then its
 *   default timestamps, `origin` before `length` (none for an unknown
 *   length). `add` of a `child`: the segments of its lines.
 * - `add` of a `timestamp` or of an `elision` into a timeline: its ID; of
 *   an `elision` into a block: one for each, in list order.
 * - `add` of a `matchstamp`: the MatchStamp's ID; then, anchor by anchor in
 *   screen order and the left end before the right, the ID of each match
 *   timestamp it needs that is not there yet (one already at the
 *   coordinate is reused and takes none); then each anchor's ID in screen
 *   order. `set anchors` of a named MatchStamp: the new match timestamps
 *   as for `add`, then each new anchor's ID (an anchor it keeps takes
 *   none).
 * - `set groups` that makes a child timeline join a group: its `origin`
 *   and `length` groupstamps, in that order.
 *
 * After the command's own elements, every command, a `remove` or a `set`
 * included, takes one ID for each segment line of known length its change
 * leaves without a segment (removing a line's only segment, `set
 * is_segment_line`): the line is given a first segment covering it, in
 * the order of the lines, depth first, block by block in the order the
 * command changed them. So a command that names no new element may still
 * need IDs.
 */
export interface CarriedIds {
  readonly ids?: readonly string[];
}

/** What `add` can put into a target, by the member naming it. */
export const ADD_KINDS = [
  "block",
  "timeline",
  "group",
  "measure_map",
  "child",
  "map",
  "region",
  "flow_control",
  "timestamp",
  "elision",
  "matchstamp",
  "flow_map",
  "virtual_timeline",
] as const;
/** A kind of thing `add` can put into a target. */
export type AddKind = (typeof ADD_KINDS)[number];

/**
 * A value given in its JSON form where the reader of its member takes it in
 * more than one form (a FlowMap's chunks, a measure map's rows, a whole
 * manifest): the command checks it when it applies.
 */
export type GivenJson = Json;

/** A value on its timeline's own axis, as a command gives it. */
export type GivenAxisValue = AxisValue;

/** A coordinate of a pair a command gives: the timeline it lies on and its value there. */
export interface GivenCoordinate {
  readonly timeline: string;
  readonly coordinate: GivenAxisValue;
}

/** An alignment anchor as a command gives it: its two coordinates, in screen order. */
export type GivenAnchorPair = readonly [GivenCoordinate, GivenCoordinate];

/** An element as the schema reads it, read only, its numbers as the reader returns them. */
type Given<T> = ReadonlyView<Lossless<T>>;

/** An element `add` gives its own ID or lets the command give it one (each member of a union). */
type IdOptional<T> = T extends unknown ? Omit<T, "id"> & { readonly id?: string } : never;

/** A block as `add {into: workspace}` gives it: its ID, manifest and position, its places and visibility where stated. */
export type NewBlock = {
  readonly id: BlockId;
  readonly manifest: Manifest | GivenJson;
  readonly x: number;
  readonly y: number;
  readonly places?: Places;
  readonly hidden?: boolean;
} & { readonly [M in keyof BlockPlacement]?: BlockPlacement[M] };

/**
 * A word of what a timestamp, an alignment anchor or an elision draws. A
 * `set` of `display` takes the words of any of the three: an address names
 * its target's kind only once it resolves, and the target's reader refuses
 * a word of another kind.
 */
export type DisplayWord = TimestampDisplay | AnchorDisplay | ElisionDisplay;

/** A named timestamp `add` puts into a timeline: it is given its ID. */
export interface NewTimestamp {
  readonly name: string;
  readonly coordinate: GivenAxisValue;
  readonly display?: readonly TimestampDisplay[];
  readonly groupstamp?: boolean;
}

/** A FlowMap `add` puts into a root timeline; an ID left out (or `undefined`) is given. */
export interface NewFlowMap {
  readonly id?: string | undefined;
  readonly timeline?: string;
  readonly chunks: FlowMap["chunks"];
  readonly name?: FlowMap["name"] | undefined;
  readonly canonical?: FlowMap["canonical"] | undefined;
  readonly convention?: FlowMap["convention"] | undefined;
  readonly provenance?: FlowMap["provenance"] | undefined;
}

/** An elision `add` puts into a timeline: it is given its ID. */
export interface NewElision {
  readonly name?: string;
  readonly start: GivenAxisValue;
  readonly end: GivenAxisValue;
  readonly width?: ElisionWidth;
  readonly display?: readonly ElisionDisplay[];
}

/** An elision of a list `add` puts into a block, naming the timeline it lies on. */
export interface NewBlockElision extends NewElision {
  readonly timeline: string;
}

/** A potential MatchStamp `add` names in a block. */
export interface NewMatchStamp {
  readonly name: string;
  readonly anchors: readonly GivenAnchorPair[];
  readonly match_claims: readonly string[];
}

/** What `add` puts into a target, by the member naming it (`ADD_KINDS`). */
export interface AddValues {
  readonly block: NewBlock;
  readonly timeline: Given<Timeline>;
  readonly group: IdOptional<Given<SchemaGroup>>;
  readonly measure_map: Given<SchemaMeasureMap>;
  readonly child: Given<Timeline>;
  readonly map: IdOptional<Given<SchemaConversionMap>>;
  readonly region: IdOptional<Given<SchemaRegion>>;
  /** An element as the schema reads it, or built member by member as a JSON object (the flow editor's steps). */
  readonly flow_control: IdOptional<Given<SchemaFlowControlElement>> | JsonObject;
  readonly timestamp: NewTimestamp;
  readonly elision: NewElision | readonly NewBlockElision[];
  readonly matchstamp: NewMatchStamp;
  readonly flow_map: NewFlowMap;
  readonly virtual_timeline: GivenJson;
}

/** One `add` of the thing `K`: that member, and no other of `ADD_KINDS`. */
type AddOne<K extends AddKind> = { readonly [kind in K]: AddValues[kind] } & {
  readonly [kind in Exclude<AddKind, K>]?: never;
};

/**
 * Add one thing `into` a target: a `block` into `workspace`; a root
 * `timeline`, a `group` or a `measure_map` into a block; a `child`, a
 * `map`, a `region` or a `flow_control` element into a timeline. The value
 * is the thing as its container stores it, carrying its own id; a root
 * timeline comes with its default timestamps, `origin` and `length`. A
 * `timestamp` into a timeline is `{name, coordinate, display?}`: it is given
 * its ID and its timeline is the one it is added into. An `elision` into a
 * timeline is `{start, end, width?, display?}`: it is given its ID and it
 * lies on the timeline it is added into; an
 * `elision` into a block is a non-empty list of `{timeline, start, end,
 * width?, display?}`, every one added by the one command, each given the
 * next ID in list order. A `group` without an `id` is given one. A
 * `matchstamp` into a block names a potential MatchStamp: `{name, anchors,
 * match_claims}`, its anchors pairs of `{timeline, coordinate}` in screen
 * order; it is given its ID, then the IDs of the match timestamps it
 * needs, then its anchors' IDs. A `flow_map` into a root timeline is `{id?,
 * timeline?, chunks, name?, canonical?, convention?, provenance?}`,
 * ordering that root; a `virtual_timeline` into a block is `{id?, map,
 * timeline, name?, through?, length?}`, its unit, number type and length
 * computed; a `region`, `map` or `flow_control` element into a timeline may
 * leave its ID out. Every ID given is the next of the command's `ids`, in
 * the order `CarriedIds` states for each kind.
 */
export type AddCommand = {
  [K in AddKind]: { readonly type: "add"; readonly into: Address } & AddOne<K> & CarriedIds;
}[AddKind];

/** The place of a frame or card a `set` merges: each member given, `null` deleting it. */
export type GivenPlace = { readonly [M in keyof ItemPlace]?: number | null };

/** What a `set` may give the workspace. */
export type WorkspaceValues = {
  readonly name?: string;
  readonly graphical?: ReadonlyView<Graphical>;
  readonly arrangement?: CanvasArrangement | null;
};

/** What describes an element as a whole: its statements and their provenance, `null` deleting them. */
type DescribedValues = {
  readonly statements?: Statements | null;
  readonly provenance?: readonly ProvenanceEntry[] | null;
};

/** What a `set` may give a block: its placement, and its manifest's name, descriptions and stacks. */
export type BlockValues = DescribedValues & {
  readonly name?: string | null;
  readonly x?: number;
  readonly y?: number;
  readonly index?: string;
  readonly arrangement?: ItemArrangement | null;
  /** Lists of item IDs, top to bottom; the reader refuses a list of fewer than two. */
  readonly stacks?: readonly (readonly string[])[] | null;
  readonly hidden?: boolean;
  readonly manifest?: Manifest | GivenJson;
} & { readonly [M in keyof BlockPlacement]?: BlockPlacement[M] };

/** What a `set` may give a group. */
export type GroupValues = {
  readonly name?: string | null;
  readonly order?: readonly string[] | null;
  readonly place?: GivenPlace;
  readonly cards?: { readonly [member: string]: GivenPlace };
};

/** What a `set` may give a measure map. */
export type MeasureMapValues = {
  readonly name?: MeasureMap["name"];
  readonly meta?: MeasureMap["meta"];
  readonly rows?: MeasureMap["rows"] | GivenJson;
};

/** What a `set` may give a root timeline. */
export type TimelineValues = DescribedValues & {
  readonly order?: readonly string[] | null;
  readonly name?: string | null;
  readonly meta?: JsonObject;
  readonly locked?: boolean;
  readonly is_segment_line?: boolean;
  readonly length?: GivenAxisValue | null;
  readonly parent?: string;
  readonly groups?: readonly string[];
  readonly place?: GivenPlace;
};

/** What a `set` may give a child timeline: a root's properties and its offset. */
export type ChildValues = TimelineValues & { readonly offset?: GivenAxisValue };

/** What a `set` may give a conversion map. */
export type MapValues = {
  readonly name?: string | null;
  readonly map?: IdOptional<Given<SchemaConversionMap>>;
};

/** What a `set` may give a region. */
export type RegionValues = DescribedValues & {
  readonly name?: string | null;
  readonly start?: GivenAxisValue;
  readonly end?: GivenAxisValue;
  readonly meta?: JsonObject;
};

/** What a `set` may give a flow-control element: its name and label, and a belief in it. */
export type FlowControlValues = {
  readonly name?: string | null;
  readonly label?: string | null;
  readonly belief?: ElementBelief;
};

/** What a `set` may give a named timestamp. */
export type TimestampValues = {
  readonly name?: string | null;
  readonly coordinate?: GivenAxisValue;
  readonly display?: readonly DisplayWord[];
  readonly groupstamp?: boolean;
};

/** What a `set` may give an elision. */
export type ElisionValues = {
  readonly name?: string | null;
  readonly start?: GivenAxisValue;
  readonly end?: GivenAxisValue;
  readonly width?: ElisionWidth;
  readonly display?: readonly DisplayWord[];
};

/** What a `set` may give a named MatchStamp. */
export type MatchStampValues = {
  readonly name?: string;
  readonly anchors?: readonly GivenAnchorPair[];
  readonly match_claims?: readonly string[];
};

/** What a `set` may give an alignment anchor. */
export type AnchorValues = {
  readonly display?: readonly DisplayWord[];
};

/** What a `set` may give a FlowMap. */
export type FlowMapValues = {
  readonly chunks?: FlowMap["chunks"];
  readonly name?: string | null;
  readonly computed?: {
    readonly chunks: FlowMap["chunks"];
    readonly provenance?: FlowMap["provenance"] | undefined;
  };
};

/** What a `set` may give a virtual timeline. */
export type VirtualValues = {
  readonly name?: string | null;
  readonly groups?: readonly string[];
  readonly order?: readonly string[] | null;
  readonly place?: GivenPlace;
};

/**
 * What a `set` may give a target, by the target's kind. An address names
 * its target's kind only once it resolves, so a change's values are any
 * kind's; the kind's setters (`SETTABLE`) read them.
 */
export interface ValuesOfKind {
  readonly workspace: WorkspaceValues;
  readonly block: BlockValues;
  readonly group: GroupValues;
  readonly measure_map: MeasureMapValues;
  readonly root: TimelineValues;
  readonly child: ChildValues;
  readonly map: MapValues;
  readonly region: RegionValues;
  readonly flow_control: FlowControlValues;
  readonly timestamp: TimestampValues;
  readonly elision: ElisionValues;
  readonly matchstamp: MatchStampValues;
  readonly anchor: AnchorValues;
  readonly flow_map: FlowMapValues;
  readonly virtual_timeline: VirtualValues;
}

/**
 * The properties a `set` gives one target: those of one kind of target.
 * Since an address does not name its target's kind until it resolves, the
 * type is the union of every kind's values, so a change mixing two kinds'
 * properties compiles; it is refused when it applies (`unknown_property`
 * or `wrong_target_kind` at the property's path).
 */
export type SetValues = ValuesOfKind[keyof ValuesOfKind];

/**
 * One target and the properties a `set` gives it. The properties are their
 * own member, so no property of any element can collide with `target`.
 */
export type Change = {
  readonly target: Address;
  readonly values: SetValues;
};

/** Set properties of one or more targets: one gesture, one command. */
export type SetCommand = {
  readonly type: "set";
  readonly changes: readonly Change[];
} & CarriedIds;

/** Remove blocks and elements, mixed. */
export type RemoveCommand = {
  readonly type: "remove";
  readonly targets: readonly Address[];
} & CarriedIds;

/**
 * Embed one rule in block manifests: those of `blocks`, or of every
 * block holding an element `select` matches. A `null` property removes it;
 * with `name`, the declaration becomes a named style of each manifest.
 */
export type StyleCommand = {
  readonly type: "style";
  readonly select: Selector;
  readonly set: { readonly [property in keyof Declaration]?: Declaration[property] | null };
  readonly name?: string;
  readonly blocks?: readonly BlockId[];
} & CarriedIds;

/**
 * A command over a workspace: `add`, `set`, `remove` or `style`, its values
 * typed by what each member takes. What a type cannot state (a non-empty
 * list, an ID's characters, a value its target refuses) is checked when the
 * command applies.
 */
export type Command = AddCommand | SetCommand | RemoveCommand | StyleCommand;

/**
 * An `add` as `parseCommand` reads it from JSON: its shape checked, its
 * value not yet read; the reducer reads it when it applies.
 */
export type ParsedAdd = {
  readonly type: "add";
  readonly into: Address;
} & { readonly [kind in AddKind]?: unknown } & CarriedIds;

/** A change as `parseCommand` reads it: its target an address, its values not yet read. */
export type ParsedChange = {
  readonly target: Address;
  readonly values: { readonly [property: string]: unknown };
};

/** A `set` as `parseCommand` reads it. */
export type ParsedSet = {
  readonly type: "set";
  readonly changes: readonly ParsedChange[];
} & CarriedIds;

/**
 * A command as `parseCommand` reads it from JSON (an agent's, the journal's)
 * and as the reducer takes it: its shape checked, the values of an `add` or
 * a `set` read when it applies. Every `Command` is one.
 */
export type ParsedCommand = ParsedAdd | ParsedSet | RemoveCommand | StyleCommand;
/** The `type` naming a command. */
export type CommandType = Command["type"];

/** The type of each command. */
export const COMMAND_TYPES = [
  "add",
  "set",
  "remove",
  "style",
] as const satisfies readonly CommandType[];

/**
 * A command the canvas shows applied to its block and never stores, while
 * its host holds it: a control's value before it is committed (the wedge
 * rotation's slider while dragged). Only that block's node is drawn again;
 * a command the reducer refuses shows the block as stored.
 */
export interface TransientCommand {
  readonly block: BlockId;
  readonly command: Command;
}
