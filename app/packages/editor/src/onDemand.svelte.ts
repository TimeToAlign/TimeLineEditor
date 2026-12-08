/**
 * A dialog whose module is loaded the first time it is wanted, so that a
 * part the user opens rarely stays out of the editor's first chunk. The
 * template mounts `component` once it is set; `ready` loads the module
 * once, waits until the component is mounted, and is answered at once
 * after that.
 */
import { tick } from "svelte";

export class OnDemand<C> {
  /** The loaded component, `null` until the first `ready` has loaded it. */
  component: C | null = $state.raw(null);

  readonly #load: () => Promise<{ default: C }>;
  readonly #report: (text: string) => void;
  #loading: Promise<boolean> | null = null;

  /**
   * `load` imports the component's module (`() => import("./X.svelte")`);
   * `report` posts the error message of a failed load, once per load
   * however many wait on it.
   */
  constructor(load: () => Promise<{ default: C }>, report: (text: string) => void) {
    this.#load = load;
    this.#report = report;
  }

  /**
   * Load the module unless it is loaded and wait until the component is
   * mounted (its `bind:this` set): `true`; `false` when the load failed,
   * which is tried again on the next call.
   */
  async ready(): Promise<boolean> {
    this.#loading ??= this.#load().then(
      ({ default: component }) => {
        this.component = component;
        return true;
      },
      (error: unknown) => {
        this.#loading = null;
        const reason = error instanceof Error ? error.message : String(error);
        this.#report(`The dialog could not be loaded: ${reason}`);
        return false;
      },
    );
    if (!(await this.#loading)) return false;
    await tick();
    return true;
  }

  /**
   * The mounted dialog `handle` reads (its `bind:this`) once the module is
   * loaded and the dialog mounted; `undefined` when the module cannot be
   * loaded, so that an asking action reads it as cancelled.
   */
  async opened<H>(handle: () => H | undefined): Promise<H | undefined> {
    return (await this.ready()) ? handle() : undefined;
  }
}
