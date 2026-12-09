/**
 * The viewport that centres one element of a workspace, as the view
 * centres an edited element when its editor opens (`focus.ts`), read from
 * the node the canvas projects for its block (`project`): for a host that
 * moves the view to an element it did not open an editor on.
 */

import type { Address, Editing, View } from "@timetoalign/tilie-core";
import { blockOf, NOTHING_SELECTED } from "@timetoalign/tilie-core";
import type { PaneSource } from "@timetoalign/tilie-layout";
import type { FontMetrics } from "@timetoalign/timetoshare";
import type { Viewport } from "./focus.ts";
import { elidedReach, focusViewport, targetBounds } from "./focus.ts";
import { project } from "./project.ts";

/**
 * The viewport that centres `address` in a canvas of `size` screen pixels
 * showing `view` with the editor `editing` open, the canvas's pane `pane`:
 * the element's rectangle (`targetBounds`) framed as an editor's opening
 * frames its element (`focusViewport`, with a group's elided ancestor cards'
 * reach, `elidedReach`). `null` where the element's block is hidden or the
 * element is not drawn.
 */
export function centringViewport(
  view: View,
  address: Address,
  editing: Editing | null,
  metrics: FontMetrics,
  size: { readonly width: number; readonly height: number },
  pane?: PaneSource,
): Viewport | null {
  const block = blockOf(address);
  const node = project(view, NOTHING_SELECTED, [], metrics, editing, pane).find(
    ({ id }) => id === block,
  );
  if (node === undefined) return null;
  try {
    return focusViewport(targetBounds(node, address, metrics), size, 0, elidedReach(node, address));
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
