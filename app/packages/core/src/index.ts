/**
 * The framework-free TiLiE core has three distinct layers: a workspace view
 * holds blocks, a block adds canvas placement to its own manifest, and the
 * manifest is one TimeToShare manifest (root timelines, optionally grouped)
 * without canvas knowledge. The workspace changes only through the four
 * commands `add`, `set`, `remove` and `style`, journalled by the store.
 *
 * This entry point holds what a host and the packages above core use: manifest
 * and workspace I/O, the commands, the store, the address resolver, the
 * container registry, the band and order helpers and the domain types. The
 * drawing's own primitives are `@timetoalign/tilie-core/drawing`; exact-number
 * arithmetic is `@timetoalign/tilie-core/numbers`.
 */

/** The package's name. */
export const name = "@timetoalign/tilie-core" as const;

export type { ManifestWarning, UnknownKey } from "@timetoalign/timetoshare";
export { apply } from "./commands/apply.ts";
export type { DeleteQuestion } from "./commands/delete.ts";
export {
  deleteQuestion,
  hideCommand,
  removeCommand,
  rootDisplayCommand,
  rootHidden,
} from "./commands/delete.ts";
export { isComputedFlowMap } from "./commands/flowmaps.ts";
export type { AnchorValue } from "./commands/matchstamps.ts";
export { matchStampSpec, namedAsGroupstamp } from "./commands/matchstamps.ts";
export { preview } from "./commands/preview.ts";
export {
  groupstampByDefault,
  importedManifest,
  isGroupMember,
} from "./commands/timestamps.ts";
export type {
  AddCommand,
  AddKind,
  AddValues,
  CarriedIds,
  Change,
  Command,
  DisplayWord,
  ParsedCommand,
  RemoveCommand,
  SetCommand,
  StyleCommand,
  TransientCommand,
} from "./commands/types.ts";
export { ADD_KINDS } from "./commands/types.ts";
export type { CommandError, LoadError, Problem } from "./errors.ts";
export {
  assertNever,
  ErrorCode,
  InvalidManifestError,
  isCommandError,
  isLoadError,
  JournalMismatchError,
} from "./errors.ts";
export type { Json, JsonObject, PathSegment } from "./json.ts";
export { canonicalText, compareCodePoints } from "./json.ts";
export type {
  ChunkIndex,
  ElementAddress,
  Facet,
  OwnerAddress,
  Part,
  PartItem,
} from "./manifest/address.ts";
export {
  addressKey,
  BUNDLE_ADDRESS,
  bandAddress,
  cardAddress,
  FACETS,
  idAddress,
  isFacet,
  partAddress,
  sameAddress,
  TITLE_ADDRESS,
} from "./manifest/address.ts";
export { affectedBy, prepareAffected } from "./manifest/affected.ts";
export type {
  AncestorCardRef,
  BlockKind,
  CardPlace,
  ContainerDescriptor,
  ContainerKind,
  ContainerLevel,
  ContainerRef,
  Containers,
  Holding,
  ItemPlace,
  Place,
  PlaceKey,
  Places,
} from "./manifest/containers.ts";
export {
  blockKind,
  CARD_PLACE_MEMBERS,
  CONTAINERS,
  containersOf,
  holdingOf,
  ITEM_PLACE_MEMBERS,
  placeAt,
  placedContainer,
  placedElement,
  placeEntries,
  placeKeyText,
  placeMembersOf,
  samePlaceKey,
  withPlaceAt,
} from "./manifest/containers.ts";
export { contains } from "./manifest/contains.ts";
export type { SkeletonWords } from "./manifest/editionLevels.ts";
export {
  countedValue,
  namedByLevel,
  skeletonWords,
  uncountedValue,
} from "./manifest/editionLevels.ts";
export { isAtomicSection } from "./manifest/elements.ts";
export { elisionsUnder, groupElisions } from "./manifest/elisions.ts";
export type { EntryKind, Labelled, ListedElement } from "./manifest/files.ts";
export { compareByLabel, isNamed } from "./manifest/files.ts";
export type {
  DestinationPlace,
  ElementBelief,
  ElementProvenance,
  FlowLineRole,
  FlowReading,
} from "./manifest/flow.ts";
export {
  beliefStateOf,
  destinationPlace,
  FLOW_LINE_ROLES,
  flowReading,
  isRead,
  isRejected,
} from "./manifest/flow.ts";
export type {
  FlowChunk,
  FlowChunkKind,
  FlowMapErrorCode,
  FlowRun,
  Occurrence,
  PlayedStretch,
  ResolvedFlowMap,
  Stretch,
} from "./manifest/flowmaps.ts";
export { FlowMapError, fold, resolveFlowMap, unfold } from "./manifest/flowmaps.ts";
export type { ReadManifestFile } from "./manifest/io.ts";
export {
  idFormPath,
  loadManifest,
  manifestFileValue,
  manifestWarnings,
  NEW_MANIFEST_FILE,
  normalizeManifest,
  readManifestFile,
  saveManifest,
  unknownKeys,
  withHeldIds,
} from "./manifest/io.ts";
export type { BandOrderEntry } from "./manifest/order.ts";
export {
  bandOrderOf,
  DEFAULT_BAND_ORDER,
  displayOrder,
  inheritedBandOrder,
  LINE,
} from "./manifest/order.ts";
export { removedBy } from "./manifest/remove.ts";
export type { Gap, GapOption, GapSide, GapVerb } from "./manifest/segments.ts";
export { GAPS } from "./manifest/segments.ts";
export type {
  HolderKind,
  Skeleton,
  SkeletonRegion,
  SkeletonTimeline,
  StatementHolder,
} from "./manifest/statements.ts";
export {
  skeletonOf,
  statementHolder,
  statementHolders,
  withoutReferencesTo,
  withStatementContext,
} from "./manifest/statements.ts";
export { cardFlow } from "./manifest/switched.ts";
export { findTimeline, groupsHolding } from "./manifest/tree.ts";
export type {
  AlignmentAnchor,
  AnchorDisplay,
  AxisValue,
  ChildTimeline,
  ConversionMap,
  Elision,
  FlowControlElement,
  FlowMap,
  Group,
  JumpDestination,
  Manifest,
  ManifestGraphical,
  MeasureMap,
  NamedMatchStamp,
  NamedTimestamp,
  ProvenanceEntry,
  ReadonlyView,
  Region,
  Statements,
  TimelineManifest,
  TimestampDisplay,
  VirtualTimeline,
} from "./manifest/types.ts";
export type {
  FlowVirtualTimeline,
  MappedVirtualTimeline,
  ResolvedVirtualTimeline,
} from "./manifest/virtual.ts";
export { foldVirtual, resolveVirtualTimeline, unfoldVirtual } from "./manifest/virtual.ts";
export type { CompileContext, MapEvaluator } from "./maps/compile.ts";
export { compileMap } from "./maps/compile.ts";
export type { Expressed, ExpressedNumber, ExpressedOutputs } from "./maps/express.ts";
export { express, expressAs } from "./maps/express.ts";
export type { InversionContext } from "./maps/invert.ts";
export { invert, invertible } from "./maps/invert.ts";
export type {
  CrossSectionMember,
  CrossSectionSpec,
  Knots,
  KnotsAbsence,
  KnotsFailure,
  Pin,
  Row,
  TimelineAxis,
  Timestamp,
  TimestampMap,
  TimestampPart,
  TimestampRow,
} from "./maps/timestamp.ts";
export {
  ancestorMembers,
  distinctLabels,
  measureText,
  pinAt,
  positionFor,
  shiftedMembers,
  snapOnRow,
  timelineAxisOf,
  timestampAt,
  timestampJson,
  timestampRows,
  VALUELESS_TEXT,
} from "./maps/timestamp.ts";
export type {
  MapInput,
  MapOutputs,
  MapResult,
  MapValue,
  MeasureKnot,
  MeasureKnots,
  MeasureRecord,
  QuarterPair,
} from "./maps/values.ts";
export type {
  AnchorIndex,
  Anchors,
  Coordinates,
  MatchedSpans,
  Neighbours,
  PotentialMatchStamps,
  Segments,
} from "./matches/anchors.ts";
export {
  anchorIndexOf,
  claimRowsOf,
  coordinateNear,
  coordinateOf,
  coordinatesWithin,
  coordinateValue,
  matchStampAnchors,
  matchStampMembers,
  segmentsOf,
} from "./matches/anchors.ts";
export type { AnchorBelief, BeliefState, ClaimBeliefs } from "./matches/beliefs.ts";
export {
  ANCHOR_BELIEFS,
  actorIri,
  anchorBelief,
  BELIEF_STATES,
  BELIEFS,
  beliefMask,
  believedBy,
  DEFAULT_BELIEFS,
} from "./matches/beliefs.ts";
export type {
  ClaimSide,
  ClaimTimeline,
  ClaimValues,
  MatchClaimColumns,
  ValueColumn,
} from "./matches/columns.ts";
export { checkColumns, claimRowOf, matchClaimColumns } from "./matches/columns.ts";
export type {
  MatchStampCheck,
  MatchStampUpdate,
  NamedAnchor,
  NamedCoordinate,
  NamedMatchStampSpec,
} from "./matches/compare.ts";
export { checkMatchStamp } from "./matches/compare.ts";
export { axisValueAt, typedValue } from "./number/axisValues.ts";
export type { Coordinate } from "./number/coordinate.ts";
export type { CoordinateDict } from "./number/display.ts";
export {
  coordinateDict,
  coordinateWord,
  copyValue,
  prettyText,
  prettyUnit,
  rawText,
} from "./number/display.ts";
export { axisValue, exactOn, max, min, snappedOn, timelineTargets } from "./number/edgeValues.ts";
export { parseAxisValue } from "./number/parse.ts";
export type { Real } from "./number/real.ts";
export type {
  Address,
  ManifestIndex,
  ResolvedAddress,
  ResolvedElement,
} from "./workspace/address.ts";
export {
  addressWords,
  bundleWords,
  elementAddressOf,
  entryWord,
  facetWord,
  inBlock,
  indexOf,
  isElementAddress,
  manifestIds,
  readAddress,
  resolveAddress,
  resolvedPath,
  resolveElement,
  WORKSPACE,
} from "./workspace/address.ts";
export type { Block, BlockId, ItemArrangement, ItemDirection } from "./workspace/blocks.ts";
export { ITEM_DIRECTIONS } from "./workspace/blocks.ts";
export type { Editing } from "./workspace/editing.ts";
export {
  addressParts,
  bandTimelineOf,
  changedPlace,
  childrenTimelineOf,
  frameGroupOf,
  placeChange,
  sameEditing,
} from "./workspace/editing.ts";
export type { OutsideLocation } from "./workspace/file.ts";
export {
  emptyWorkspace,
  outsideLocations,
  readWorkspace,
  writeWorkspace,
} from "./workspace/file.ts";
export type { EditorStep, FoundBlock, FoundEntry, FoundKind } from "./workspace/find.ts";
export { editorsDownTo, findEntries, foundSelection } from "./workspace/find.ts";
export type { IdMinter, IdMinterOptions } from "./workspace/ids.ts";
export { createIdMinter, mintBlockId } from "./workspace/ids.ts";
export { indexBetween, indicesBetween, isIndex } from "./workspace/order.ts";
export {
  GRID_FREE,
  MIN_LENGTH,
  MIN_SCALE,
  positionStep,
  quantize,
  sameSequence,
} from "./workspace/quantize.ts";
export type { SelectedBand, Selection } from "./workspace/selection.ts";
export {
  blockOf,
  click,
  editedSelection,
  existing,
  isSelected,
  NOTHING_SELECTED,
  offersBand,
  selectedBand,
  selectionOf,
  timelineBoxAddress,
  withoutHidden,
} from "./workspace/selection.ts";
export type {
  CommandEntry,
  EditorKind,
  Entry,
  ListedEntry,
  OpenEditor,
  Session,
  StatedEditorKind,
} from "./workspace/sessions.ts";
export { editorKindOf, isSessionEntry, listEntries } from "./workspace/sessions.ts";
export type { SettingsChange, Store, StoreOptions, Workspace } from "./workspace/store.ts";
export { createStore, sameView } from "./workspace/store.ts";
export type { User } from "./workspace/user.ts";
export { DEFAULT_USER, readOrcid, statedBy, TILIE_AGENT, USER_TAG } from "./workspace/user.ts";
export type {
  CanvasArrangement,
  CanvasDirection,
  Granularity,
  ManifestFile,
  MatchClaimFilter,
  View,
  WorkspaceSettings,
} from "./workspace/view.ts";
export {
  blocksInOrder,
  CANVAS_DIRECTIONS,
  columnsOf,
  createView,
  DEFAULT_GRANULARITY,
  DEFAULT_MATCH_CLAIM_FILTER,
  isRelativePath,
  manifestFileOf,
  matchClaimFilterOf,
  shownBlocksInOrder,
  UNTITLED_WORKSPACE,
} from "./workspace/view.ts";
export type { ZOrderAction } from "./workspace/zOrder.ts";
export { zOrderCommand } from "./workspace/zOrder.ts";
