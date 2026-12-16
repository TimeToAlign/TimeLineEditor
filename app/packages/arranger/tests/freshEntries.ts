/**
 * The entries of a drawing made afresh, as the block node made them before it
 * kept anything across drawings: every descriptor keyed by its address, tag and
 * count, every owner resolved and every attribute formatted again. The oracle
 * of "Entries kept across drawings" (README).
 */

import type { Manifest } from "@timetoalign/tilie-core";
import { addressKey } from "@timetoalign/tilie-core";
import type { Drawing } from "@timetoalign/tilie-layout";
import { shapeBox } from "@timetoalign/tilie-layout";
import type { Descriptor } from "@timetoalign/tilie-writers";
import { ownerOf, roleOf } from "@timetoalign/tilie-writers";
import type { Entry } from "../src/entries.svelte.ts";
import { domValue, isBoxShape } from "../src/entries.svelte.ts";

/** The entries of `descriptors`, the descriptors of `drawing` drawn from `manifest`, made afresh. */
export function freshEntries(
  manifest: Manifest,
  drawing: Drawing,
  descriptors: readonly Descriptor[],
): Entry[] {
  const seen = new Map<string, number>();
  return descriptors.map((descriptor, index) => {
    const { address, element } = descriptor.source;
    const key = addressKey(address);
    const pair = `${key}#${descriptor.tag}`;
    const n = seen.get(pair) ?? 0;
    seen.set(pair, n + 1);
    const role = roleOf(descriptor);
    const owner = ownerOf(manifest, address);
    const attributes: Record<string, string> = {};
    for (const [name, value] of descriptor.attrs) attributes[name] = domValue(value);
    const { stroke } = attributes;
    return {
      descriptor,
      index,
      key: `${pair}#${n}`,
      address,
      addressKey: key,
      role,
      attributes,
      box: isBoxShape(role) ? shapeBox(drawing, element) : undefined,
      owner,
      ownerKeys: owner === null ? [] : [...new Set([owner.address, owner.selects].map(addressKey))],
      stroked: descriptor.tag !== "rect" && stroke !== undefined && stroke !== "none",
    };
  });
}
