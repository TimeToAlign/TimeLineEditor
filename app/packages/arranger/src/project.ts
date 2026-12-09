/** The projection of a workspace view onto Svelte Flow nodes: one node per block. */

import type { Editing, ElementAddress, View } from "@timetoalign/tilie-core";
import {
  addressKey,
  addressParts,
  affectedBy,
  isSelected,
  type Selection,
  sameEditing,
  shownBlocksInOrder,
} from "@timetoalign/tilie-core";
import type { PaneSource } from "@timetoalign/tilie-layout";
import {
  blockPlaces,
  descriptorsOf,
  drawingOf,
  insideIn,
  nodePosition,
} from "@timetoalign/tilie-writers";
import type { FontMetrics } from "@timetoalign/timetoshare";
import {
  BLOCK_ROLE_DESCRIPTION,
  blockName,
  outsideEditorHelpId,
  ownBlockHelp,
} from "./blockName.ts";
import type { BlockNode } from "./node.ts";

const NO_ELEMENTS: ReadonlySet<string> = new Set();

const NOTHING: ReadonlyMap<string, ElementAddress> = new Map();

function sameMembers(
  left: ReadonlyMap<string, ElementAddress>,
  right: ReadonlyMap<string, ElementAddress>,
): boolean {
  if (left.size !== right.size) return false;
  for (const key of left.keys()) if (!right.has(key)) return false;
  return true;
}

/** The selected element addresses of every block holding one (`addressParts`), by their keys. */
function elementsByBlock(selection: Selection): Map<string, Map<string, ElementAddress>> {
  const result = new Map<string, Map<string, ElementAddress>>();
  for (const address of selection.values()) {
    const { block, element } = addressParts(address);
    if (element === null) continue;
    let elements = result.get(block);
    if (elements === undefined) {
      elements = new Map();
      result.set(block, elements);
    }
    elements.set(addressKey(element), element);
  }
  return result;
}

/**
 * One node per shown block of `view`, in index order: a hidden block has
 * none, so nothing of it is drawn, selected or matched on the canvas. A node lies at
 * `nodePosition`, or where an arranged workspace packs it (`blockPlaces`); its size is the drawing's times the block's scale,
 * given as `width`, `height` and `measured` so Svelte Flow never measures
 * it, and its `zIndex` is the block's rank among its siblings. With
 * `editing`, the innermost open editor, every node of another block is
 * outside it: not selectable, not draggable and of class `tilie-outside`;
 * the edited block's node is not draggable either, its `inside` naming what
 * the editor edits, read with the root the editor raises (`raisedRoot`), so
 * it names what the node draws. A node of `previous` whose block, drawing, position,
 * rank, selection and editor are unchanged is returned as the same object,
 * so Svelte Flow skips it. Every node is named by its block (`blockName`) and described as a
 * block, never by the canvas library's words. Given `flow`, the canvas's Svelte Flow id, a node
 * outside the open editor is described by that canvas's element of `OUTSIDE_EDITOR_HELP`
 * (`outsideEditorHelpId`), every other node by the help text the canvas library gives them all.
 */
export function project(
  view: View,
  selection: Selection,
  previous: readonly BlockNode[],
  metrics: FontMetrics,
  editing: Editing | null,
  pane?: PaneSource,
  flow?: string,
): BlockNode[] {
  const before = new Map(previous.map((node) => [node.id, node]));
  const elements = elementsByBlock(selection);
  const ranks = new Map<string, number>();
  const edited = editing === null ? null : addressParts(editing.target);
  const places = blockPlaces(view, metrics, pane);
  return shownBlocksInOrder(view).map((block) => {
    const siblings = block.parent ?? "";
    const zIndex = ranks.get(siblings) ?? 0;
    ranks.set(siblings, zIndex + 1);
    const drawing = drawingOf(block, view.graphical, metrics, undefined, pane);
    const position = places.get(block.id) ?? nodePosition(block, drawing);
    const outside = ownBlockHelp(editing, block.id) !== null;
    const inside = insideIn(block, drawing, editing);
    const selected = isSelected(selection, { block: block.id });
    const selectedElements = elements.get(block.id) ?? NOTHING;
    const prior = before.get(block.id);
    if (
      prior !== undefined &&
      prior.data.block === block &&
      prior.data.drawing === drawing &&
      prior.selected === selected &&
      prior.zIndex === zIndex &&
      prior.position.x === position.x &&
      prior.position.y === position.y &&
      sameMembers(prior.data.selectedElements, selectedElements) &&
      sameEditing(prior.data.editing, editing) &&
      prior.data.inside === inside
    ) {
      return prior;
    }
    const width = drawing.width * block.scale;
    const height = drawing.height * block.scale;
    const editorMembers =
      editing === null
        ? {}
        : outside
          ? { selectable: false, draggable: false, class: "tilie-outside" }
          : { draggable: false };
    return {
      id: block.id,
      type: "block",
      position,
      width,
      height,
      measured: { width, height },
      handles: [],
      selected,
      zIndex,
      ariaLabel: blockName(block),
      domAttributes:
        outside && flow !== undefined
          ? {
              "aria-roledescription": BLOCK_ROLE_DESCRIPTION,
              "aria-describedby": outsideEditorHelpId(flow),
            }
          : { "aria-roledescription": BLOCK_ROLE_DESCRIPTION },
      ...editorMembers,
      data: {
        block,
        drawing,
        descriptors: descriptorsOf(drawing),
        selectedElements,
        affectedElements:
          selectedElements.size === 0
            ? NO_ELEMENTS
            : affectedBy(
                block.manifest,
                selectedElements,
                outside || edited === null ? null : (edited.element?.id ?? null),
              ),
        editing,
        inside,
      },
    };
  });
}
