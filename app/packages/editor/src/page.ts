/**
 * What the standalone page does with its document that an embedded editor
 * never does.
 */

/** The key under which the tab's session storage keeps the run's token across a reload. */
export const TOKEN_KEY = "tilie.token";

/**
 * What `tilie PATH` asks the page to open, from the fragment beside the
 * token: the server's folder by its name (`folder`, the last segment of the
 * folder it serves) and the path in it (`open`; `null` for the folder
 * itself).
 */
export interface Opening {
  readonly folder: string;
  readonly open: string | null;
}

/** What the fragment hands the page: the run's token (empty without one) and what to open. */
export interface Fragment {
  readonly token: string;
  readonly opening: Opening | null;
}

/**
 * Take what `tilie` opens the page with from the fragment
 * (`/#token=…&folder=…&open=…`, each value percent-decoded): remove it from
 * the address bar and the history entry and keep the token in the tab's
 * session storage under `TOKEN_KEY`, so that a reload of the tab, whose
 * address no longer holds it, is still connected; without a fragment
 * token, the token kept there, else the empty string. What to open is
 * taken once and never kept: a reload opens nothing again. The fragment
 * never reaches the server, so the token stays out of its logs; session
 * storage belongs to the tab alone and is cleared when the tab is closed.
 * A storage that throws keeps nothing: the token then lasts until the page
 * is left. A fragment holding none of the three is left in the address.
 */
export function takeFragment(): Fragment {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const token = fragment.get("token");
  const folder = fragment.get("folder");
  const open = fragment.get("open");
  const opening = folder === null ? null : { folder, open };
  if (token !== null || folder !== null || open !== null) {
    history.replaceState(history.state, "", `${location.pathname}${location.search}`);
  }
  if (token === null) {
    try {
      return { token: sessionStorage.getItem(TOKEN_KEY) ?? "", opening };
    } catch {
      return { token: "", opening };
    }
  }
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // The token is used for this page all the same.
  }
  return { token, opening };
}
