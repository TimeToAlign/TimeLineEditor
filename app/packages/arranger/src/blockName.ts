/**
 * What a block is heard as: its accessible name, which follows its derived kind, and the help
 * text naming the keys that act on it now. Pure functions of the block and the canvas's rules.
 */

import type { Block } from "@timetoalign/tilie-core";

/** What a bundle is called that has neither a `name` nor an `id`. */
const ANONYMOUS_BUNDLE = "Anonymous bundle";

/** The role description every block node carries in place of the canvas library's "node". */
export const BLOCK_ROLE_DESCRIPTION = "block";

/**
 * The accessible name of `block`, by its derived kind: of the kind timeline (one root, no
 * groups, anonymous) its root's `name`, else its id; of the kind group (one group, anonymous)
 * its group's `name`, else its id; a bundle its manifest's `name`, else its `id`, else
 * "Anonymous bundle".
 */
export function blockName(block: Block): string {
  const { manifest } = block;
  const anonymous = manifest.name == null && manifest.id == null;
  const [root, ...otherRoots] = manifest.timelines;
  if (anonymous && root !== undefined && otherRoots.length === 0 && manifest.groups.length === 0) {
    return root.name ?? root.id;
  }
  const [group, ...otherGroups] = manifest.groups;
  if (anonymous && group !== undefined && otherGroups.length === 0) return group.name ?? group.id;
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
