/**
 * A component whose module is loaded the first time it is wanted, so that a
 * part the user opens rarely (a dialog) stays out of the editor's first
 * chunk. The template mounts `component` once it is set; `ready` loads the
 * module once, waits until the component is mounted, and is answered at
 * once after that.
 */
import { tick } from "svelte";

export class OnDemand<C> {
  /** The loaded component, `null` until the first `ready` has loaded it. */
  component: C | null = $state.raw(null);

  readonly #load: () => Promise<{ default: C }>;
  #loading: Promise<void> | null = null;

  /** `load` imports the component's module (`() => import("./X.svelte")`). */
  constructor(load: () => Promise<{ default: C }>) {
    this.#load = load;
  }

  /**
   * Load the module unless it is loaded and wait until the component is
   * mounted (its `bind:this` set). A failed load rejects and is tried again
   * on the next call.
   */
  async ready(): Promise<void> {
    this.#loading ??= this.#load().then(
      ({ default: component }) => {
        this.component = component;
      },
      (error: unknown) => {
        this.#loading = null;
        throw error;
      },
    );
    await this.#loading;
    await tick();
  }
}
