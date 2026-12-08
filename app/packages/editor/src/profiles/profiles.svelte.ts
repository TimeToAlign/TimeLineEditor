/**
 * The viewer's type profiles in one editor: a state the editor makes from
 * its storage options and gives every part through context. With a key it
 * reads `localStorage[key]` (the profile file's canonical YAML) when it is
 * made and writes there on every change. A stored text that is no profile
 * file gives no profiles, is kept aside under `<key>.unreadable` (so the
 * next change, which writes the key, loses nothing) and is reported as a
 * warning; a write that fails is reported as a warning too, and the
 * profiles then hold until the editor goes; storage that cannot be read
 * gives no profiles. Without a key it never touches storage: the profiles
 * hold until the editor goes. Never part of a workspace or a manifest.
 */

import type { Catalogue } from "@timetoalign/timetoshare";
import { defaultCatalogue } from "@timetoalign/timetoshare";
import { createContext } from "svelte";
import { messageOf, type Post } from "../messages.svelte.ts";
import type { Profiles } from "./profiles.ts";
import { NO_PROFILES, parseProfiles, profilesText, withProfiles } from "./profiles.ts";

/** The key a stored text that is no profile file is kept aside under, beside `key`. */
export function unreadableKey(key: string): string {
  return `${key}.unreadable`;
}

/**
 * The profiles stored under `key`, or `null` when none are, or storage
 * cannot be read; a stored text that is no profile file is kept aside
 * (`unreadableKey`) and reported through `post`, and gives `null`.
 */
function stored(key: string, post: Post): Profiles | null {
  let text: string | null;
  try {
    text = localStorage.getItem(key);
  } catch {
    return null;
  }
  if (text === null) return null;
  const read = parseProfiles(text, defaultCatalogue());
  if (typeof read !== "string") return read;
  try {
    localStorage.setItem(unreadableKey(key), text);
    post(
      "warning",
      `The type profiles stored in this browser could not be read (${read}), so none are in force; their text was kept aside.`,
    );
  } catch (error) {
    post(
      "warning",
      `The type profiles stored in this browser could not be read (${read}), so none are in force, and their text could not be kept aside (${messageOf(error)}): the next change of the type profiles replaces it.`,
    );
  }
  return null;
}

/** The viewer's type profiles and the catalogue they extend, as Svelte state. */
export class ProfilesState {
  /** The profiles and services in force; replaced whole, never mutated. */
  profiles: Profiles = $state.raw(NO_PROFILES);
  /**
   * The catalogue the Metadata tab offers: the shipped one with these
   * profiles (`withProfiles`), made again only when they change.
   */
  readonly catalogue: Catalogue = $derived(withProfiles(defaultCatalogue(), this.profiles));
  readonly #key: string | null;
  readonly #post: Post;

  /**
   * The profiles stored under `key`; none without a key, and storage is then
   * never touched. What storage refuses is reported through `post`.
   */
  constructor(key: string | null, post: Post) {
    this.#key = key;
    this.#post = post;
    if (key !== null) this.profiles = stored(key, post) ?? NO_PROFILES;
  }

  /** Make `profiles` the profiles in force, remembered under the key where storage allows. */
  set(profiles: Profiles): void {
    this.profiles = profiles;
    if (this.#key === null) return;
    try {
      localStorage.setItem(this.#key, profilesText(profiles));
    } catch (error) {
      this.#post(
        "warning",
        `The type profiles could not be stored in this browser, so they hold only until the editor is closed: ${messageOf(error)}`,
      );
    }
  }
}

/** The editor's profiles, read from its context, and the call that provides them. */
export const [profilesOf, provideProfiles] = createContext<ProfilesState>();
