/**
 * The inspector drawer's state in tests: made outside any component
 * (`drawerStateOf`), or made as the editor makes it and provided to a
 * drawer mounted on its own (`mountDrawer`).
 */

import type { LiveStore } from "@timetoalign/tilie-arranger";
import type { Selection } from "@timetoalign/tilie-core";
import type { KnotsOf } from "@timetoalign/tilie-layout";
import { mount } from "svelte";
import type { DrawerSource } from "../src/drawer.svelte.ts";
import { DrawerState, provideDrawer } from "../src/drawer.svelte.ts";
import InspectorDrawer from "../src/InspectorDrawer.svelte";
import type { MatchIndexes } from "../src/inspector/matchstamps.ts";
import { MatchClaimTables } from "../src/matchClaims.svelte.ts";
import { providing } from "./support.ts";

/** A drawer state made outside a component, its effects run in a root of their own; `stop` ends them. */
export function drawerStateOf(source: DrawerSource): {
  readonly drawer: DrawerState;
  stop(): void;
} {
  let made: DrawerState | undefined;
  const stop = $effect.root(() => {
    made = new DrawerState(source);
  });
  if (made === undefined) throw new Error("the drawer state was not made");
  return { drawer: made, stop };
}

/** What a drawer mounted on its own reads. */
export interface DrawerMount {
  readonly live: LiveStore;
  /** The selection, read again whenever the drawer reads it. */
  readonly selection: () => Selection;
  /** The anchor indexes of a block's table; none by default. */
  readonly indexesOf?: (block: string) => MatchIndexes | null;
  readonly knotsOf?: KnotsOf | undefined;
  /** Where the open state is remembered; nowhere by default. */
  readonly storageKey?: string | null;
  /** The component context besides the drawer state, the user, the lookup and the profiles. */
  readonly context?: Map<symbol, unknown>;
}

/**
 * Mount the drawer on `document.body`, closed unless storage remembers it
 * open, with a drawer state made while it is made, as the editor makes
 * one; no MatchClaim tables. Returns the mounted drawer and its state.
 */
export function mountDrawer(options: DrawerMount): {
  readonly app: ReturnType<typeof mount>;
  readonly drawer: DrawerState;
} {
  let made: DrawerState | undefined;
  const source: DrawerSource = {
    live: () => options.live,
    indexesOf: options.indexesOf ?? (() => null),
    knotsOf: options.knotsOf,
    storageKey: () => options.storageKey ?? null,
  };
  const provided = providing(((...args: Parameters<typeof InspectorDrawer>) => {
    made = new DrawerState(source);
    provideDrawer(made);
    return Reflect.apply(InspectorDrawer, undefined, args);
  }) as typeof InspectorDrawer);
  const app = mount(provided, {
    target: document.body,
    ...(options.context === undefined ? {} : { context: options.context }),
    props: {
      get selection() {
        return options.selection();
      },
      placement: null,
      tables: new MatchClaimTables(null),
    },
  });
  if (made === undefined) throw new Error("the drawer state was not made");
  return { app, drawer: made };
}
