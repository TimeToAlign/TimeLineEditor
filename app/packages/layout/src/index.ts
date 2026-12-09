/**
 * @timetoalign/tilie-layout: the drawing of one TimeToShare manifest.
 *
 * `draw(manifest, placement, layers, metrics)` implements TimeToShare's
 * drawing specification (`docs/drawing.md`, sections 1 to 6 and 8): the
 * cascade of style layers, exact positions, text measured from the font's
 * advance widths, the layout of bands and rows, and the block of section 8
 * that holds every manifest, each root in its card. Pure and
 * deterministic.
 */

export const name = "@timetoalign/tilie-layout" as const;

export type { Domain, ElementKey, Modality } from "@timetoalign/tilie-core/drawing";
export type { AnchorLine } from "./anchors.ts";
export { anchorLine } from "./anchors.ts";
export type { ArrangeChoice, ArrangeMenuProps } from "./arrangeMenu.ts";
export { arrangeMenuOf } from "./arrangeMenu.ts";
export type { PackedDirection, PackedOffset, PackedSize, Packing } from "./arrangement.ts";
export { packed } from "./arrangement.ts";
export type { CrossSection, CrossSectionSegment, LineAxis, WedgeMark } from "./axes.ts";
export {
  abscissaOf,
  crossedLines,
  crossSection,
  crossSectionSegment,
  groupCrossSections,
  lineAxes,
  timestampSegments,
  wedgeAt,
} from "./axes.ts";
export type { PresentBands } from "./bands.ts";
export { ancestorLineBands, presentBands } from "./bands.ts";
export { sizedDrawing } from "./block/emit.ts";
export { draw } from "./block.ts";
export type {
  AncestorBand,
  AxisMap,
  AxisMarker,
  AxisSegment,
  AxisTimestamp,
  DrawnAxis,
  DrawnBox,
  ElementRange,
  ElisionExposure,
  ExposedGap,
  Run,
} from "./boxes.ts";
export type { AxisBase, CardAxis, GapEdge } from "./cardAxis.ts";
export { cardAxisAt, cardAxisOf, exposureAt, windowAxis, zeroOf } from "./cardAxis.ts";
export type { Style } from "./cascade.ts";
export { Cascade, INITIAL_STYLE } from "./cascade.ts";
export { G, GAP_LINE_STROKE } from "./constants.ts";
export { DEFAULT_LAYER, manifestLayer } from "./defaults.ts";
export type { EditorChoice, EditorToOpen, OpenedFocus, Opening, PressedPoint } from "./editors.ts";
export {
  bandEditorTargetOf,
  editorOf,
  editorsUnder,
  editorTargetOf,
  editorWords,
  openedFocus,
} from "./editors.ts";
export type {
  AnchorElement,
  BlockElement,
  BoundaryElement,
  Cut,
  Drawing,
  DrawnArrangement,
  DrawnElement,
  ElisionElement,
  EllipsisElement,
  ForkBranch,
  ForkElement,
  GapOrigin,
  JumpElement,
  LeaderElement,
  LineElement,
  LineEnd,
  LineStart,
  MapElement,
  MarkerElement,
  PathCommand,
  Placement,
  Point,
  RectElement,
  RegionElement,
  ShownCoordinate,
  TextElement,
  Tick,
  VerticalLineElement,
  View,
} from "./elements.ts";
export { DEFAULT_PLACEMENT, DEFAULT_VIEW } from "./elements.ts";
export type { StoredWidth, WidthForm } from "./elisions.ts";
export { widthAs } from "./elisions.ts";
export type { Counting, FlagPart, FlowFlagPart, FlowFlagRow } from "./flagText.ts";
export { flagParts, flowFlagParts, placeText, rowValueText } from "./flagText.ts";
export type {
  GapChange,
  GapContext,
  GapModes,
  GapPiece,
  GapSubject,
  StoredEntry,
} from "./gaps.ts";
export {
  DEFAULT_GAP_MODES,
  defaultsRemoval,
  defaultsStored,
  gapAt,
  gapCommand,
  gapDrag,
  gapOf,
  gapStep,
  gapsOf,
  gapText,
  isDefaultGap,
  isGap,
  piecesOf,
  storedAs,
  storedElision,
  stretchText,
  subjectOf,
} from "./gaps.ts";
export type { Bounds, Circle, LineGeometry, LineMark } from "./geometry.ts";
export { boundsOf, brace, lineGeometry, wedgePoints } from "./geometry.ts";
export { frameMemberLines, groupSpans, readsAcrossGroup } from "./groupstamps.ts";
export type {
  BandBox,
  CardBox,
  Covered,
  DrawingPoint,
  Hit,
  Holding,
  Hover,
  ItemBox,
  Role,
  Stacking,
} from "./hits.ts";
export {
  bandAt,
  bandUnder,
  blockBox,
  boxAt,
  boxKey,
  boxOf,
  hitForAddress,
  holdingOf,
  hoverOf,
  isAncestorCard,
  isBand,
  isCard,
  isDisplayed,
  isHeld,
  isHoveredBand,
  isItem,
  itemHolding,
  itemOf,
  keyedBox,
  NO_HOVER,
  offeredBands,
  pressSelection,
  raisedRoot,
  shapeBox,
  showsContainedSelection,
  showsSelection,
  stackingOf,
  verticalStretchOf,
  workedBox,
} from "./hits.ts";
export type { LivePlacement, PaneSource } from "./live.ts";
export { livePlacement } from "./live.ts";
export { cleanText, TextMeasure } from "./metrics.ts";
export type { CutText } from "./names.ts";
export { cutText } from "./names.ts";
export { times } from "./numbers.ts";
export type {
  Affordance,
  AffordanceSource,
  KnotsOf,
  LineHit,
  MarkPlace,
  Place,
  PlacedMarks,
  Reading,
  SeenHolding,
  ShownBlock,
  VirtualCard,
} from "./reading.ts";
export {
  affordancesOf,
  axesOf,
  crossSectionSpec,
  groupScoped,
  HIT_TOLERANCE,
  holdsAt,
  insideOf,
  lineAt,
  linesOf,
  namedPin,
  pinnedPlace,
  placeOf,
  placesAt,
  readingAt,
  readsGroup,
  rereadPin,
  rowOf,
  seenOn,
  timelinePin,
  virtualCards,
} from "./reading.ts";
export type { Arranged, OrderEntry } from "./reorder.ts";
export {
  arrangedOf,
  arrangedOrderAt,
  blockIndexCommand,
  itemArrangementCommand,
  memberOrderAt,
  orderAt,
  reorderCommand,
  rowRefusal,
  shownColumns,
  shownItemOrder,
  sideBySideRefusal,
  steppedItems,
  steppedOrder,
} from "./reorder.ts";
export type { WedgeCorner } from "./rotation.ts";
export type { DrawingOf } from "./siblings.ts";
export { containerOf, heldBy, siblingsOf } from "./siblings.ts";
export type { Box, Guide } from "./snap.ts";
export { snap } from "./snap.ts";
export type { Span } from "./stacks.ts";
