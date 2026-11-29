/** What removing a selection takes away besides the selection itself. */

import type { ElementAddress, Manifest } from "@timetoalign/tilie-core";
import { addressKey, idAddress, removedBy, resolveElement } from "@timetoalign/tilie-core";
import { manifestElements } from "@timetoalign/tilie-core/drawing";

/** An address a drawing may draw and its rank in core's `manifestElements`. */
interface DrawnAddress {
  readonly rank: number;
  readonly address: ElementAddress;
}

const drawnByManifest = new WeakMap<Manifest, ReadonlyMap<string, readonly DrawnAddress[]>>();

/**
 * The addresses a drawing of `manifest` may draw, as core's
 * `manifestElements` lists them (every element and part but its bands,
 * which draw nothing) and that carry an ID, by that ID, in that order;
 * once per manifest, which is never changed.
 */
function drawnAddresses(manifest: Manifest): ReadonlyMap<string, readonly DrawnAddress[]> {
  const known = drawnByManifest.get(manifest);
  if (known !== undefined) return known;
  const found = new Map<string, DrawnAddress[]>();
  manifestElements(manifest).forEach(({ address, type }, rank) => {
    const { id } = address;
    if (type === "band" || id === undefined) return;
    const owned = found.get(id);
    if (owned === undefined) found.set(id, [{ rank, address }]);
    else owned.push({ rank, address });
  });
  drawnByManifest.set(manifest, found);
  return found;
}

/**
 * The keys (`addressKey`) of the addresses that removing the selected
 * elements of `manifest` would also take away (core's `removedBy`): every
 * timeline below a selected one, every map, region and flow-control element
 * those timelines and the selected elements own, every conversion map
 * naming a removed timeline, and the parts of all of them. A selected part
 * or card stands for the element whose ID it carries, so everything a
 * selected card holds is affected. `selected` maps the selected element
 * addresses by their keys; they, and the parts of a selected element, are
 * left out: they show as selected. A band is never removed, so a selected
 * band takes nothing away, and draws nothing, so no band is affected. A
 * flow-control element is never removed either (it is rejected), so a
 * selected one, or a part of one, takes nothing away; nor is a virtual
 * timeline by its selected card, which Delete hides.
 * Neither is the element an open editor edits, `edited` (its ID in
 * `manifest`, `null` for none): Delete never removes it, so selecting it, or
 * a part of it, takes nothing away.
 */
export function affectedBy(
  manifest: Manifest,
  selected: ReadonlyMap<string, ElementAddress>,
  edited: string | null,
): ReadonlySet<string> {
  const isFlowControl = (id: string): boolean => {
    const resolved = resolveElement(manifest, idAddress(id));
    return resolved?.kind === "entry" && resolved.entry === "flow_control";
  };
  const isVirtualCard = (address: ElementAddress): boolean =>
    resolveElement(manifest, address)?.kind === "virtual_card";
  const owners = [...selected.values()].flatMap((address) => {
    const { id, facet } = address;
    return id === undefined ||
      facet !== undefined ||
      id === edited ||
      isFlowControl(id) ||
      isVirtualCard(address)
      ? []
      : [id];
  });
  const removed = removedBy(manifest, owners);
  if (removed.size === 0) return new Set();
  const drawn = drawnAddresses(manifest);
  const taken = [...removed].filter((owner) => !selected.has(addressKey(idAddress(owner))));
  // The drawn addresses of the removed owners in the manifest's order, then each owner's own.
  const addresses = taken
    .flatMap((owner) => drawn.get(owner) ?? [])
    .sort((left, right) => left.rank - right.rank)
    .map(({ address }) => addressKey(address));
  return new Set(
    [...addresses, ...taken.map((owner) => addressKey(idAddress(owner)))].filter(
      (key) => !selected.has(key),
    ),
  );
}
