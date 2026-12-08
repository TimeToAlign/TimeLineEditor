/** What removing a selection takes away besides the selection itself. */

import { manifestElements } from "@timetoalign/tilie-core/drawing";
import { resolveElement } from "../workspace/address.ts";
import type { ElementAddress } from "./address.ts";
import { addressKey, idAddress } from "./address.ts";
import { removedBy } from "./remove.ts";
import type { Manifest } from "./types.ts";

/**
 * The key (`addressKey`) of an address a drawing may draw, its rank in
 * core's `manifestElements` and the ID it carries (its owner).
 */
interface DrawnAddress {
  readonly rank: number;
  readonly key: string;
  readonly owner: string;
}

/**
 * What `affectedBy` reads of a manifest, once per manifest (which is never
 * changed): the addresses a drawing of it may draw, as core's
 * `manifestElements` lists them (every element and part but its bands,
 * which draw nothing) and that carry an ID, in that order (`ranked`) and
 * by that ID (`byOwner`), each with its key; and the key of each ID's own
 * address (`idAddress`), kept as it is first asked for (`own`).
 */
interface DrawnAddresses {
  readonly ranked: readonly DrawnAddress[];
  readonly byOwner: ReadonlyMap<string, readonly DrawnAddress[]>;
  readonly own: Map<string, string>;
}

const drawnByManifest = new WeakMap<Manifest, DrawnAddresses>();

/** The drawn addresses of `manifest` (`DrawnAddresses`), once per manifest. */
function drawnAddresses(manifest: Manifest): DrawnAddresses {
  const known = drawnByManifest.get(manifest);
  if (known !== undefined) return known;
  const ranked: DrawnAddress[] = [];
  const byOwner = new Map<string, DrawnAddress[]>();
  manifestElements(manifest).forEach(({ address, type }, rank) => {
    const { id } = address;
    if (type === "band" || id === undefined) return;
    const owned = byOwner.get(id);
    const drawn = { rank, key: addressKey(address), owner: id };
    ranked.push(drawn);
    if (owned === undefined) byOwner.set(id, [drawn]);
    else owned.push(drawn);
  });
  const found: DrawnAddresses = { ranked, byOwner, own: new Map() };
  drawnByManifest.set(manifest, found);
  return found;
}

/**
 * Read once what `affectedBy` reads of `manifest` whatever is selected: its
 * drawn addresses with their keys, the key of each ID's own address, and
 * core's index of its timeline tree (`removedBy`). Run while the browser is
 * idle after a manifest is drawn, so the first selection costs what any
 * later one does.
 */
export function prepareAffected(manifest: Manifest): void {
  const drawn = drawnAddresses(manifest);
  for (const owner of drawn.byOwner.keys()) ownKey(drawn, owner);
  removedBy(manifest, []);
}

/** The key of the address of the ID `id` itself (`idAddress`), kept in `drawn`. */
function ownKey(drawn: DrawnAddresses, id: string): string {
  let key = drawn.own.get(id);
  if (key === undefined) {
    key = addressKey(idAddress(id));
    drawn.own.set(id, key);
  }
  return key;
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
  const taken: string[] = [];
  let owned = 0;
  for (const owner of removed) {
    if (selected.has(ownKey(drawn, owner))) continue;
    taken.push(owner);
    owned += drawn.byOwner.get(owner)?.length ?? 0;
  }
  // The drawn addresses of the removed owners in the manifest's order, then each owner's own:
  // read off the ranked list where they are a good part of it, else gathered and sorted.
  let addresses: readonly DrawnAddress[];
  if (owned * SCAN_SHARE >= drawn.ranked.length) {
    const takenOwners = new Set(taken);
    addresses = drawn.ranked.filter(({ owner }) => takenOwners.has(owner));
  } else {
    addresses = taken
      .flatMap((owner) => drawn.byOwner.get(owner) ?? [])
      .sort((left, right) => left.rank - right.rank);
  }
  const affected = new Set<string>();
  for (const { key } of addresses) if (!selected.has(key)) affected.add(key);
  for (const owner of taken) {
    const key = ownKey(drawn, owner);
    if (!selected.has(key)) affected.add(key);
  }
  return affected;
}

/**
 * Where the removed owners' drawn addresses are at least this share's
 * inverse of all (one in 16), `affectedBy` reads them off the ranked list
 * rather than sorting them: a scan of the list costs about as much as a
 * sort of a sixteenth of it.
 */
const SCAN_SHARE = 16;
