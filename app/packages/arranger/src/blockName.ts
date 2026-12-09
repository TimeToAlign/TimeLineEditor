/**
 * What a block is heard as: its accessible name, which follows its kind (core's `blockKind`),
 * and the help text naming the keys that act on it now. Pure functions of the block and the canvas's rules.
 */

import type { Block } from "@timetoalign/tilie-core";
import { blockKind } from "@timetoalign/tilie-core";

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
