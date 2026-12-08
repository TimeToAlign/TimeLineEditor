/**
 * The messages of what the library warned about while the server computed
 * an answer (the client's `warned`). What was asked was done, with a
 * caveat, so each message is a warning, which stays until closed. Each
 * distinct action and message is reported once per editor session: the
 * measure maps, for one, are asked again on every pin.
 */

import type { ServerAction, ServerWarning } from "@timetoalign/tilie-client";
import type { MessageLevel } from "./messages.svelte.ts";

/** One editor session's reports of the server's warnings, posted through `post`. */
export class ServerWarnings {
  readonly #post: (level: MessageLevel, text: string) => void;
  /** The action and message of every warning reported, each as one key. */
  readonly #seen = new Set<string>();

  constructor(post: (level: MessageLevel, text: string) => void) {
    this.#post = post;
  }

  /**
   * Post one warning for the messages of `warnings` not reported before
   * for `action`, joined by "; " in the order given; nothing when every
   * one was. The server's count of the warnings it left out ("… and 3
   * more warnings") is reported every time: an answer with the same count
   * left out other warnings.
   */
  report(warnings: readonly ServerWarning[], action: ServerAction): void {
    const fresh: string[] = [];
    for (const { message } of warnings) {
      if (isCount(message)) {
        fresh.push(message);
        continue;
      }
      const key = JSON.stringify([action, message]);
      if (this.#seen.has(key)) continue;
      this.#seen.add(key);
      fresh.push(message);
    }
    if (fresh.length === 0) return;
    this.#post("warning", `The library warned while computing the ${action}: ${fresh.join("; ")}`);
  }
}

/** Whether `message` is the server's count of the warnings it left out. */
function isCount(message: string): boolean {
  return message.startsWith("… and ") && message.endsWith(" more warnings");
}
