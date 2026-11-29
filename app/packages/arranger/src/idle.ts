/** Work run while the browser is idle, off the path of any interaction. */

/** How long idle work waits for the page to be idle at most: `requestIdleCallback`'s timeout. */
const IDLE_TIMEOUT_MS = 2000;

/**
 * Run `work` once the page is idle (`requestIdleCallback`), at the latest
 * after `IDLE_TIMEOUT_MS`; in a browser without it, after the current task.
 * Returns the function that cancels it where it has not run yet.
 */
export function whenIdle(work: () => void): () => void {
  if (typeof globalThis.requestIdleCallback !== "function") {
    const timer = setTimeout(work, 0);
    return () => clearTimeout(timer);
  }
  const handle = globalThis.requestIdleCallback(() => work(), { timeout: IDLE_TIMEOUT_MS });
  return () => globalThis.cancelIdleCallback(handle);
}
