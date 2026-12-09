/**
 * What a block is heard as: its accessible name, which follows its kind (core's `blockKind`),
 * the help text naming the keys that act on it now, and the canvas library's texts about a block
 * in the words of blocks. Pure functions of the block and the canvas's rules.
 */

import type { Block, Editing } from "@timetoalign/tilie-core";
import { addressParts, blockKind } from "@timetoalign/tilie-core";
import type { AriaLabelConfig } from "@xyflow/system";

/** What a bundle is called that has neither a `name` nor an `id`. */
const ANONYMOUS_BUNDLE = "Anonymous bundle";

/** The role description every block node carries in place of the canvas library's "node". */
export const BLOCK_ROLE_DESCRIPTION = "block";

/**
 * The accessible name of `block`, by its kind (`blockKind`): of the kind timeline its root's
 * `name`, else its id; of the kind group its group's `name`, else its id; a bundle its
 * manifest's `name`, else its `id`, else "Anonymous bundle".
 */
export function blockName(block: Block): string {
  const { manifest } = block;
  const kind = blockKind(manifest);
  const [root] = manifest.timelines;
  const [group] = manifest.groups;
  if (kind === "timeline" && root !== undefined) return root.name ?? root.id;
  if (kind === "group" && group !== undefined) return group.name ?? group.id;
  return manifest.name ?? manifest.id ?? ANONYMOUS_BUNDLE;
}

/**
 * The help text of every block: Space or Enter selects it, then Enter opens it where editors
 * open (`opens`) and the arrow keys move it where blocks move (`moves`).
 */
export function blockHelp(opens: boolean, moves: boolean): string {
  const then = [opens ? "Enter opens it" : null, moves ? "the arrow keys move it" : null].filter(
    (clause) => clause !== null,
  );
  return then.length === 0
    ? "Select with Space or Enter."
    : `Select with Space or Enter, then ${then.join(" and ")}.`;
}

/**
 * The help text of a block outside the open editor's edited element, on which the keys that
 * select, open and move a block do not act.
 */
export const OUTSIDE_EDITOR_HELP = "Outside the open editor. Escape leaves the editor.";

/** The id of the element of canvas `flow` holding `OUTSIDE_EDITOR_HELP`. */
export function outsideEditorHelpId(flow: string): string {
  return `${flow}-outside-editor-help`;
}

/**
 * The help text block `block` carries of its own while `editing` is the innermost open editor:
 * `OUTSIDE_EDITOR_HELP` where an editor is open and edits another block, else `null`, the block
 * then carrying the help text every block shares (`blockHelp`).
 */
export function ownBlockHelp(editing: Editing | null, block: string): string | null {
  return editing !== null && addressParts(editing.target).block !== block
    ? OUTSIDE_EDITOR_HELP
    : null;
}

/**
 * The canvas library's texts about a block, each worded for a block where the library says
 * "node": both of its descriptions, the help text (`blockHelp`), and the live message it gives
 * when it moves the selected block.
 */
export function blockAriaLabels(opens: boolean, moves: boolean): Partial<AriaLabelConfig> {
  const help = blockHelp(opens, moves);
  return {
    "node.a11yDescription.default": help,
    "node.a11yDescription.keyboardDisabled": help,
    "node.a11yDescription.ariaLiveMessage": ({ direction, x, y }) =>
      `Moved the selected block ${direction}. New position, x: ${x}, y: ${y}`,
  };
}
