/**
 * @timetoalign/tilie-writers: SVG and TikZ text from drawings.
 *
 * `toDescriptors`, `writeSvg` and `writeTikz` implement the element
 * descriptors, the page, the number format and the two output profiles of
 * TimeToShare's drawing specification (`docs/drawing.md`, section 7), so
 * another implementation of it writes the same bytes. Either writer may be
 * given a cut, a rectangle of the canvas that becomes the page with
 * everything outside it clipped (section 7.1); the SVG writer may embed the
 * two fonts, given as base64 (section 7.3).
 */

/** The package's name. */
export const name = "@timetoalign/tilie-writers" as const;

export type {
  Level,
  LevelRules,
  PlaceField,
  PlaceProperty,
  Resizing,
  Subject,
} from "./containers.ts";
export {
  fieldsOf,
  LEVELS,
  levelOf,
  resizeModes,
  resizes,
  resizingOf,
  resolveSelection,
  rulesOf,
} from "./containers.ts";
export type {
  Attribute,
  AttributeValue,
  CircleDescriptor,
  Descriptor,
  LineDescriptor,
  PathCommand,
  PathDescriptor,
  Point,
  PointsDescriptor,
  RectDescriptor,
  Tag,
  TextDescriptor,
} from "./descriptors.ts";
export { ADDRESS_ATTRIBUTES, elementDescriptors, toDescriptors } from "./descriptors.ts";
export type { RaisedCard } from "./drawing.ts";
export { descriptorsOf, drawingOf, nodePosition, raisedLayers, styleLayers } from "./drawing.ts";
export type { CanvasSource } from "./hits.ts";
export { hitOf, isAffordance, roleOf } from "./hits.ts";
export type { PlaceChanges, PlaceValues, ShownValues } from "./items.ts";
export {
  itemHandlesFor,
  itemMoveCommand,
  itemResizeCommand,
  itemResizeValues,
  itemsMovedWith,
  placeChanges,
  placeCommand,
  placeEdit,
  Stretch,
  shownValues,
} from "./items.ts";
export type {
  BeliefOverlay,
  FadedPath,
  FlagGroups,
  GroupstampAt,
  MatchFlagGroup,
  MatchHit,
  MatchLayer,
  MatchLines,
  MatchOverlay,
  MatchOverlayInput,
  MatchPaint,
  MatchStampPin,
  NamedComparison,
  Paint,
  Screen,
  ScreenCoordinate,
} from "./matches.ts";
export {
  fadedPathsOf,
  HOVERED_STROKE,
  inScreenOrder,
  MATCH_DASH,
  MATCH_STROKE_WIDTH,
  matchFlag,
  matchHitAt,
  matchLinesOf,
  NO_PAINT,
  NO_TABLES,
  namedGroupstamps,
  namedPaint,
  OUT_OF_DATE_MARK,
  overlayOf,
  POTENTIAL_OPACITY,
  POTENTIAL_STROKE,
  pathOf,
  pinnedOverlays,
  screenOrder,
  screenPlace,
  stampOverlay,
} from "./matches.ts";
export type { Move, Visible } from "./moves.ts";
export { addCommand, moveCommand, nudgeCommand } from "./moves.ts";
export type { Cut, OnPage, Page, Placed } from "./page.ts";
export { formatNumber, MARGIN, page } from "./page.ts";
export type { NodeRect } from "./places.ts";
export { arrangedPlaces, blockPlaces, packingOrigin } from "./places.ts";
export type { Delta, Handle, ResizeMode, Solved } from "./resize.ts";
export {
  blockStretchPlaces,
  Extents,
  handlesFor,
  kept,
  ResizeMemo,
  resize,
  resizeCommand,
  SIDES,
  solve,
} from "./resize.ts";
export type {
  DoubleClick,
  Owner,
  Pressed,
  PressedBlock,
  Resizable,
  Tap,
} from "./selectionRules.ts";
export {
  clickedAt,
  DONE,
  doubleClickAt,
  doubleTap,
  editorsAt,
  hitAt,
  holdingMatchStamp,
  insideIn,
  ON_PANE,
  openable,
  ownerOf,
  pressedIn,
  RECENTRE,
  resizableOf,
} from "./selectionRules.ts";
export type { DrawingOf } from "./siblings.ts";
export { containerOf, heldBy, siblingsOf } from "./siblings.ts";
export type { DescriptorSource } from "./source.ts";
export type { EmbeddedFonts, SvgOptions } from "./svg.ts";
export { attributeText, descriptorSvg, writeSvg } from "./svg.ts";
export type { TikzOptions } from "./tikz.ts";
export { fontDirectoryRefusal, writeTikz } from "./tikz.ts";
