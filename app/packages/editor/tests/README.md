# `@timetoalign/tilie-editor` tests

The package holds the editor (header, canvas, inspector drawer and dialogs
for one workspace), the standalone page that mounts it, and `mount`, the
framework-free entry a host page calls. The Vitest tests mount components
into jsdom, read them by role, label and accessible name (every id is made
per instance) and compare exact values; the canvas's drawing and gestures
are proven in a browser by the Playwright suite. `fetch` is stubbed,
IndexedDB is a fresh fake per test, and after each test every component is
unmounted and its pending autosaves awaited. `pnpm typecheck` runs
`svelte-check --fail-on-warnings`, which also fails on the compiler's
accessibility warnings. Workspaces hold the installed TimeToShare
fixtures, one block per manifest journalled as one `add` (blocks
`0000000000`, `0000000001`, … side by side), or are the committed
end-to-end workspaces.

**Minted IDs.** Core mints the IDs of what a command creates beyond those
it carries (`ids`). The workspaces of the tests are written with a minter
of `FIXTURE_SEED`, a test's store (`storeOf`) mints with a minter of
`STORE_SEED`, so every run mints the same IDs; a test never types a minted
ID. A command a test dispatches gives speaking IDs where the test names
what it creates (`theme`, `bar_two`, `gap`, `downbeat`); what the editor
dispatches is named through what holds the ID (the view, the journaled
command's `ids`), or, where the expected command itself must list them,
as the store's first mints computed by a minter of the store's seed
(`storeMints(...prefixes)`, in core's order, `CarriedIds`). A manifest an
import gives default timestamps is compared with core's import of the
file under the IDs the import minted (`importedAs`).

Vitest leaves components' stylesheets out of jsdom, and jsdom computes no
contrast. Where a test proves how text looks (`dom.ts` `addStylesOf`), it
adds the component's own `<style>` to the document, unscoped, with every
`var(--tilie-*)` naming one of the editor's tokens replaced by the value the
editor's root (`Editor.svelte`) declares for it, since jsdom resolves no
custom property, and reads `getComputedStyle`: jsdom resolves which of the component's rules apply
and inherits the colour, so the test pins the colour a rule gives the text
(`rgb(89, 89, 89)`, the editor's muted `#595959`, 7.0:1 on the panels'
white; jsdom's black where the component sets none) and that no `opacity`
below 1 applies to it or to an ancestor (`fadingsOf`, empty). The ratio
itself is the end-to-end suite's (axe-core's `color-contrast`, 4.5:1).

The editor owns what it shows, when, and in which words; the rest is read
from its owner, never re-derived: what a command, an opening, Done and
Cancel do, and whether a command is accepted, from core's store; a written
file from core's snapshot and writer; what an address names from core's
resolver through the arranger's resolved selection; a geometry edit's
command, stretches included, from the arranger's edit for the same
addresses, property, value and level (the edit a gesture makes); every
drawn value (a frame's place, a card's size, a band's level and count) from
the drawing's record, read in the test itself.

## The question dialog (`confirm-dialog.test.ts`)

`ConfirmDialog` mounted alone asks one question at a time. Which answer is
destructive is named by whoever asks, never guessed from its word: asked
"Keep the edit?" with Keep and Discard and no destructive answer named,
both buttons are `plain` (`data-variant`), Discard included; asked the same
with Discard named destructive, the buttons read `plain`, `danger`; the
answer pressed resolves the question with its word ("Discard"), and the
dialog closed as Escape closes it (its `close`) resolves it with `null`.

## Dialogs loaded on demand (`on-demand.test.ts`)

A rarely opened dialog's module is loaded the first time the dialog is
wanted (`OnDemand`), and an asking action reaches the dialog through
`opened`, as the editor's seven dialogs do. The test drives an `OnDemand`
whose loader is a counted function returning a promise the test settles
itself, so every count below is exact:

- Before any `ready()`, `component` is `null` and the loader was called 0
  times. Two `ready()` calls made before the load settles call the loader
  once; once it resolves with a component, both answer `true` and
  `component` is that component. A third `ready()` afterwards answers `true`
  without calling the loader again (count stays 1).
- A rejected load (`Error("offline")`) answers `false` to its caller,
  leaves `component` `null`, and reports one failure. A later `ready()`
  calls the loader a second time; that load resolving, it answers `true` and
  sets `component`.
- Through `opened(handle)`: with the load rejecting `Error("offline")` and
  two asking actions waiting on it (`(await opened(handle))?.ask() ?? null`,
  started before the load settles), the failure is reported exactly once,
  as the error message "The dialog could not be loaded: offline", both
  actions resolve `null` (cancelled), and `handle` is never read. With the
  load resolving, `opened` answers what `handle` returns and reports
  nothing.

## The page (`App.test.ts`)

The page is one caller of the editor: the page's one level-1 heading
"TimeLineEditor", given to the editor's header as its title, the
level-2 heading of the drawer ("Inspector") and no other: the dialogs a
user opens rarely (the tables dialog, the import and export dialogs,
"Your name", "Type profiles", "Keyboard shortcuts" and About) are loaded
with their modules when first opened, so none is in the page before, no
footer, and the focused canvas (`application`
"Arranger"). With `#token=abc` in the address, the one health request is
`api/health` with `Authorization: Bearer abc`, the fragment is gone from
the address before that request and the history gains no entry; without a
fragment token (a `?token=` query is none) the request carries `Bearer `
and the address is untouched. Beside the token, `folder` and `open` are
taken percent-decoded and removed with it, never kept: `#token=abc&folder=
sub%20dir&open=a%20b/%C3%A4.tts.yaml` leaves the address `/` and gives the
opening `{folder: "sub dir", open: "a b/ä.tts.yaml"}`, `#token=abc&folder=s`
`{folder: "s", open: null}`, `#token=abc` none. The token taken from the fragment is kept in
the tab's session storage under `tilie.token`, never in local storage: a
reload (the page mounted afresh at `/?view=a`, no fragment) sends `Bearer
abc` again with the address untouched, and a reload at `/#token=def` sends
`Bearer def`, cleans the address to `/` and keeps `def`. Where session
storage throws, the fragment's token is still sent (`Bearer abc`) and the
address cleaned, and a reload without fragment sends `Bearer `. A healthy server shows nothing; an answer
outside 2xx or an unreachable server shows one "offline" mark in a polite
live region, whose title and screen-reader text read "The server did not
answer the health check (`<reason>`)." with `502 Bad Gateway` or the
fetch's message as the reason. The drawer is closed by default, toggled by
"Open inspector" and "Close inspector", and its state is written under
`tilie.inspector.open` and read at the next mount (`"true"` opens, anything
else closes); a storage that throws leaves it closed and working.

## Editing (`EditingBar.test.ts`, `editing.test.ts`)

The store holds `bundle_mixed` in block `A`, `nested` in block `B` (no id,
no name) and in block `C` `bundle_mixed` known only by its id `mixed` (its
own and its group `group_2`'s names deleted). The bar renders nothing while
no editor is open. With editors open it is one group "Editing" holding Done
and Cancel, in that order (the shared pair, "One look for confirming an
edit": Done the `primary` button, Cancel a `plain` one, neither `danger`),
beside them the line of the changes not applied as the store counts them
("1 change not applied" after one renaming, "2 changes not applied" after
two, no line without a change), then "Editing:" and an ordered list "Editing
path" whose items are the open editors' names alone, outermost first, as
"Words" defines them: `["Mixed", "Performance", "Score"]` for block `A`'s
three editors, `["Anonymous bundle", "clt_1", "clt_3"]` for block `B`'s,
`["mixed", "group_2"]` for block `C`'s. A renaming shows at once. A
flow-control editor (kind `flow`) is named as the flow control of its
timeline (`editorTitle`): `score`'s timeline editor with its flow-control
editor open inside it reads `["Score", "Flow control of Score"]` for block
`A` (the editors opened directly on `score`, no group editor around them);
a children editor (kind `children`) as the children of its timeline:
`score`'s children editor inside its timeline editor reads `["Score",
"Children of Score"]`.

**The Edit button** (`EditButton.test.ts`) opens, for a single selected
address, the editor a double-click on it would open (the arranger's
`openable` over the block's drawing, then `editorOf`), so a touch, which
selects with a tap, reaches every editor. On `bundle_mixed` in block `A`
alone, mounted with the selection resolved (`resolveSelection`): with
`score`'s card `{block: A, id: "score", part: ["card"]}` selected it shows
one button "Edit" titled `Open the editor of Score`, and a press opens
`{target: {block: A, id: "score"}, kind: "timeline"}`; with the frame
`{block: A, id: "group_1"}` selected it opens the group editor of
`group_1`; with two addresses selected, and with nothing selected, it
shows no button. Inside `score`'s timeline editor, `score`'s card selected
(the edited element) shows no button. Where the canvas opens no editor
(its rules' `open` false, a read-only canvas), `opens` is false and
`score`'s card selected shows no button either, so the button never
offers what a double-click there would not do. The Properties tab shows it below
the name field, for every selection (a band selected alone shows it, as
a double-click on the band opens its timeline's editor). After opening,
it asks the canvas to select (`onselect`) what the opened editor shows
chosen for the selected address (the arranger's `openedFocus`), as Enter
on the canvas does: a window's element in the virtual card's editor, and
nothing else, so the opening's own selection of the edited element
stands. The press on `score`'s card asks for no selection; on
`flow/virtual_cards` with `allegro_default` placed at (0, 200), so its
card is drawn, the label of its chunk 1 `{block: A, id:
"allegro_default", part: [1, "label"]}` selected opens the flow-control
editor of `allegro` (`{target: {block: A, id: "allegro"}, kind:
"flow"}`) and asks for no selection either (its chunk chosen in the
pane is the canvas's flow session's, which the button does not reach).

**The flow editor's server** (`flow-server.test.ts`): `flowServerOf` sends
the manifest as Save writes it (`saveManifest`) with the root's bare ID to
the server's two flow routes and reads the answers back: the flow-maps
answer, a manifest file's text, as the manifest it holds (equal to
`readManifestFile`'s of the same text); the flows answer as each
convention's findings, their `message`s in order, keyed by convention, a
convention without findings an empty list. A flow-maps answer TiLiE cannot
read rejects with "the server's manifest with its flows written could not
be read" followed by the first problem's message. A flows request the server
refuses (a `ServerError` carrying the server's refusal, here "the jump
'jump_1' names no label 'coda'" at `["timeline"]`) answers
`{refused: "the jump 'jump_1' names no label 'coda'"}`; one no server
answered (a `ServerError` of kind `unreachable`, "Failed to fetch") and
one that failed without a refusal (status 500, "500 Internal Server
Error") reject with that error unchanged, so the flow editor tells a
refusal of the flow control from a failure to ask.

Done closes the innermost editor, one per click. Cancel without changes
closes at once and opens no dialog. Cancel with changes asks "Are you sure
you want to discard 1 change?" ("2 changes" with two) in a modal dialog
with Yes and No, the focus on No, Yes the danger button (it throws the
changes away) and No a plain one. No, Escape and a click on the backdrop
close the dialog and keep the editor and its change; a click on the
question keeps the dialog open; Yes closes the editor and leaves the view
and the journal exactly as they were before it opened.

The page follows the editing path. The drawer opens when the first editor
opens, without taking the focus from the canvas; an inner editor does not
reopen it once the viewer closed it. Save and the autosave write the open
editor folded (the `add`, then one session entry whose session holds the
editor's changes), as the hook's `text()` does, and leave it open.
Addresses are objects, compared whole. Opening an editor, a reopening
included, makes the selection its edited element, whatever was selected:
`{block: A}` for the bundle editor of `A`, `{block: A, id: "group_1"}` for
`group_1`'s, `{block: A, id: "score", part: ["card"]}` for `score`'s (the
address of every card of `score`). Closing an editor, and every other
change of the store, prunes the selection by the arranger's one rule:
other timelines' bands go and a part stays, so closing `score`'s editor
over its `conversion_maps` band, `performance`'s `conversion_maps` band and
`score`'s name `{block: A, id: "score", part: ["name"]}` keeps that
name; with `score`'s editor open inside `group_1`'s, a rename keeps
`score`'s name and `score` itself and drops `performance`.

## Files (`shell.test.ts`, `files.test.ts`)

The File menu follows the WAI-ARIA menu button pattern: its items and
shortcut labels (New workspace, Open… Ctrl+O, Open folder…, Save Ctrl+S, Save as…
Ctrl+Shift+S, Import manifest…, Export manifest…, Export package…, Your name…, Type
profiles…), the export disabled
without a selected block, and every key
of the pattern, each checked by the focused item and `aria-expanded`. A
refused file leaves the open workspace as it is and shows one dismissible
message, "bad.tle.json is not a workspace file", with each problem's code
and place. The header's title (the workspace's name, `WorkspaceTitle`,
"untitled") and the document title ("untitled.tle.json –
TimeLineEditor") gain "• " after a command, lose it when undo returns to
the opened view and regain it on redo. New workspace, Open… and a
workspace example on unsaved changes ask one question, "untitled.tle.json
has unsaved changes. Save them?", with Save, Discard and Cancel in that
order, the focus on Cancel, Discard the one `danger` button (the editor
names it destructive as it asks, since it destroys the changes) and Save and Cancel `plain`: Cancel and Escape keep the workspace, Discard
replaces it, Save saves it first (a download, as Save without a file
handle writes in jsdom) and then replaces it; a save that writes nothing
(a picker cancelled) keeps it. Without unsaved changes nothing is asked.
A MatchClaim table changed by a belief joins the same question (the
Matchstamp tab's item 12).
Save writes core's writer's text of the
store under the workspace's file name, takes Ctrl+S from the browser and
clears the mark; a workspace with no file yet is offered the file its name
gives (renamed "Eroica sketches", `Eroica sketches.tle.json`). **A renamed
workspace's next Save is Save as**: renamed in the header (a click on the
title, "Variations", Enter), Ctrl+S offers `Variations.tle.json` (with
the save picker: `showSaveFilePicker` called once with that suggested
name, the opened handle not written); the rename undone, Ctrl+S writes
into the file again without asking. Saved without a rename, a workspace
keeps its file's name (restored from autosave as `score.tle.json`, saved
as `score.tle.json`). The first save that downloads (no save picker, no
server) informs once "Saved as a download: this browser cannot write
files where they lie; TiLiE started on your own computer (tilie) saves in
place."; a second
download says nothing more. A save requested while one is under way is
ignored.
A workspace file stating no name opens named `untitled`, whatever the
file's name (`Op. 35 sketches.tle.json`), and one stating a name its
journal gave opens under it (`Eroica sketches` from `other.tle.json`); a
new workspace stays `untitled`. In a text
field the browser keeps Ctrl+Z; elsewhere Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z
step the journal and drop selected addresses that no longer exist. Import
adds one `add` of the manifest at the view's centre, the new block
selected (in jsdom's empty, zero-sized view `(0, 0)`; where it goes beside
existing blocks is the arranger's to prove); a refused manifest ("bad.json
is not a manifest") adds nothing. A manifest with a `graphical` object is
added as read (`nested`); one without (`nested` with its `graphical`
removed) is added as core's `importedManifest` gives it, its root `clt_1`
holding `origin` and `length`. No menu item is ever disabled for an open
editor: an editor changes only what it edits, so with the editor of block
A open Import manifest… is enabled. On the session, with the editors of
block A and of its timeline open, a manifest it reads leaves every open
editor first (Done: none open afterwards) and is then added as one more
`add`, selected, placed in the view shown before leaving; a refused one
leaves both editors open, adds nothing and says so once.
**A manifest file is written back as it came.** Import reads a manifest
in any of TimeToShare's serializations by its content, and records in the
workspace's settings how its file wrote it (core's `readManifestFile`, whose
inference core's tests prove): the new block's manifest file is exactly what
core infers from the text, and nothing is journalled for it. Export writes
the selected block's manifest as the block's manifest file says
(`manifestFileOf`), under its manifest file name, and is disabled while the
selection spans two blocks. The oracle is the imported text itself: for
each of the four texts `bare`'s complete fixture (canonical YAML), `map`'s
minimal twin, `with_region` written in pretty JSON and `nested` without its
`graphical` written in RFC 8785 JSON, imported through the picker into one
workspace and exported unchanged, the download is exactly the imported
text, under `bundle.tts.yaml`, `bundle.tts.yaml`, `bundle.tts.json` and `bundle.tts.json`
(no manifest has an id or a name), one block each; the settings
hold `{minimal: false, styling: true, serialization: "yaml"}`, `{minimal:
true, styling: true, serialization: "yaml"}`, `{minimal: false, styling:
true, serialization: "json"}` and `{minimal: false, styling: false,
serialization: "jcs"}` for the four blocks, each with the `sha256` of the
text imported (Node's `createHash`), though the last holds its
roots' default timestamps in a `graphical` of its own. A block no file
wrote (added by a command) is exported as a new manifest: minimal, with
its styling, in canonical YAML, under `.yaml`.

The Examples menu, after File and Edit on the standalone page, offers five
examples in this order, each declaring how it is read: four manifest
fixtures of the installed schema version, "Score, performance and
facsimile" (`bundles/bundle_mixed`), "Sonata in two takes"
(`bundles/bundle_shared_parent`), "Styled edition" (`groups/group_styled`)
and "Repeats and jumps" (`flow_control`), each of kind `manifest`; then
"Timestamps", of kind `workspace`, the file `examples/timestamps.tle.json`.
The list is built from the files two globs found; fixtures of another
schema version are ignored, and a missing example is an error naming its
file (`fixtures/0.2.0/flow_control.yaml`, `examples/timestamps.tle.json`).
No item is ever disabled. Choosing a manifest example adds what Import adds
for that fixture's text: one `add` of the fixture's manifest at the view's
centre (`(0, 0)` in jsdom), the new block selected, leaving an open editor
first. Choosing "Timestamps" asks the one question on unsaved changes and,
unless cancelled, opens the file as the workspace: the store's view and
journal are the file's, the file name `untitled.tle.json` without "• ",
the workspace named "Timestamps".

**The example "Timestamps"** is written by the end-to-end fixture
generator (`pnpm e2e:fixtures`) through the store's commands and checked
byte for byte (`pnpm e2e:fixtures:check`); `files.test.ts` holds the
committed file equal to the generator's output (`exampleFiles()`). Read
back, its workspace is named "Timestamps", journalled by "TimeLineEditor",
and its one block `timestamps` holds the roots `performance` (8 seconds,
float, a segment line of `take_1` at 0 and `take_2` at 3.5, the map
`samples` to samples) and `score` (16 quarters, fraction, maps `bars`,
`tempo` and `ticks` to whole notes, seconds and ticks; children `phrase`
with `phrase_ticks` and `coda`); its timestamps, each given its ID by its
command (a root's `origin` and `length` `<root>_origin` and
`<root>_length`, a named one its name in lower case), as `[id, timeline,
name, display]` sorted by ID: `cadence` `phrase` Cadence (`["wedge",
"id"]`), `climax` `score` Climax (all five), `entry` `performance` Entry
(`["wedge", "coordinate", "cross_section"]`), `performance_length` and
`performance_origin` (each `["wedge", "coordinate"]`), `score_length` and
`score_origin` (alike), `silent` `score` Silent (`[]`), `theme` `score`
Theme (the default).

A workspace's file name is its name and `.tle.json`, every character a
file name cannot hold on Windows, macOS or Linux (the control characters
and `/ \ : * ? " < > |`) written `_`: `untitled` gives `untitled.tle.json`,
`Eroica sketches` `Eroica sketches.tle.json`, `a/b\c:d*e?f"g<h>i|j` and a
tab `a_b_c_d_e_f_g_h_i_j_.tle.json`.

A manifest's file name is its id, else its name, else `bundle`, characters
outside `[A-Za-z0-9_-]` replaced by `_`, then `.tts.yaml` for canonical
YAML and `.tts.json` for either JSON form (`flow_quarters.tts.yaml`,
`Eroica__II.tts.yaml`, `bundle.tts.yaml`; `bundle.tts.json` for `"json"`
and `"jcs"`); the last-change
time is the last entry's local time to the minute (`2026-10-12 09:05` in
UTC). Import offers manifest files by their media types and extensions,
`application/yaml` `.yaml` and `.yml`, `application/json` `.json`, the
fallback input accepting `.yaml,.yml,.json`. The fallback file
input opens the chosen file's exact text and leaves no input behind, a
download writes exactly the given text; with File System Access a file is
saved back into its handle, a save without one picks one, a cancelled
picker gives nothing and any other failure is thrown. About, loaded when
first opened (the tests await its dialog), shows
"TimeLineEditor `<version>`" from the app's `package.json`, "tilie-server
0.1.0 (timetoalign 1.2.0)" from the health ("tilie-server 0.1.0
(timetoalign not installed)" when the health's `timetoalign` is `null`), the installed TimeToShare's
version and schema version, the workspace packages and the link to
`THIRD_PARTY_NOTICES.txt`; offline, "offline: " and the reason.

**Open… takes a manifest, and Save writes in place** (`open-save.test.ts`,
the App mounted as above). Open… offers a workspace (`.tle.json`), manifest
files (`.yaml`, `.yml`, `.json`) and MatchClaim tables (`.parquet`) at
once, the fallback input accepting `.tle.json,.json,.yaml,.yml,.parquet`;
a picked file is a workspace file by its name ending `.tle.json`, any
case. A manifest (`bare`'s fixture, `bare.yaml`) opened into an empty
workspace is imported as Import imports it, nothing asked: one block, its
journal one `add`. Opened into a workspace holding a block (`nested`'s),
one question is asked, "Add bare.yaml to the open workspace, or open it in
a new, empty workspace?", answers Add, New workspace and Cancel, the focus
on Add: Cancel (and Escape) changes nothing; Add imports it beside the
block (two blocks). Opened and added once more, nothing is selected, it is
refused, since a block holds it already (a file picked alone is the same
manifest as a block's where its bytes are: their SHA-256 digests, the
block's manifest file's `sha256`, are equal; "Opening folders and
packages"): still two blocks and a journal of two entries (the load and
the add), the block added before selected and one warning shown,
"bare.yaml is already open as "Anonymous bundle", which is now selected."
(`bare` has neither `name` nor `id`). A refused import leaves every open
editor open, since it is decided before any editor is left: with the added
block's bundle editor open and nothing selected, the same file refused
leaves that editor the one open (`{block, kind: "bundle"}`), the added
block selected, two blocks and two journal entries, and the same warning;
with the other block's bundle editor open instead, the editor stays open,
its block stays selected (the editor does not keep a block it does not
edit, so the holder is not selected) and the warning ends at the block's
name, "bare.yaml is already open as "Anonymous bundle"." A manifest that is added leaves
the open editors first, as before. New workspace on a saved workspace replaces it at once by a
new one holding the manifest's block alone, named `untitled`, under
`untitled.tle.json`; on an unsaved one it first saves it (the download
of exactly its text under its file name, as Save writes without a
handle) and then does the same; a save that writes nothing (the save
picker cancelled) keeps the open workspace and imports nothing. Ctrl+S on
a workspace opened through the File System Access picker writes its text
into the opened file's handle and asks for no file
(`showSaveFilePicker` not called), clearing the mark, when the handle's
permission is granted, or granted when requested; when the browser
refuses writing (`requestPermission` answers `denied`, or the write
throws `NotAllowedError`), Ctrl+S picks a file as Save as does, and the
workspace then belongs to the picked one. Ctrl+Shift+S always picks. A
workspace restored from an autosave that kept its file's handle saves
back into that handle on Ctrl+S.

**Open… once the server answered** (`open-save.test.ts`, the App mounted
over a stubbed server whose health answers `{name, version, timetoalign}`
with `files` `false`, `true` or not named; every requested address
recorded). In each case the health check answers (the hook's health equals
the answer) and the header shows no "offline" mark. Open… always uses the
browser's picker, whatever the server offers: the fallback input waits
(`accept` `.tle.json,.json,.yaml,.yml,.parquet`) and, answered with
`bare.yaml`, imports one block; no dialog opens and the only request is
`api/health`. Where the answer says `"files": false`, Import manifest…
and Save as… use the browser's path as well: Import manifest… waits on
the fallback input, answered with `bare.yaml` it adds one block and opens
no dialog; Save as… (after a block was added) calls `showSaveFilePicker`
once, writes exactly the workspace's text into the handle it returns,
names the workspace after it and opens no dialog. In both cases the only
request is `api/health`, never `api/folders` nor `api/files`.

**MatchClaim tables through a server that offers no files**
(`open-save.test.ts`, the App mounted as above over a health answer saying
`"files": false`, every `api/match-claims` request answered 501 Not
Implemented, so the route's one reachable outcome is the failure "<file>
could not be loaded: this server cannot read MatchClaim tables." posted as
an error; every requested address and the match-claims request's body
recorded). It proves that the table is read through the server and that
nothing asks for a file route. Neither case asks anything but `api/health`
and `api/match-claims`, never `api/folders` nor `api/files`.
- A workspace holding the table fixture's manifest (no name, no ID: "The
  manifest"; it names `match_claims.parquet` by a relative location) is
  loaded through the hook, and Show matches is turned on by its button.
  The tables dialog opens, titled "Load the MatchClaim table of The
  manifest" (never "Where is …?": the browser knows no path of the
  manifest); Locate… opens the browser's picker (the fallback input,
  `accept` `.parquet`), answered with `mine.parquet` holding `PAR1`. The
  requests are exactly `api/health` then `api/match-claims`, whose body ends
  with exactly the picked file's four bytes; the messages are exactly the
  error for `mine.parquet` then the information "No MatchClaim table
  loaded." (no block holds one).
- Open… picking the same workspace's file `w.tle.json` and
  `match_claims.parquet` together: the workspace opens, the table goes to
  the table route (the same two requests, the body ending with the
  table's bytes), and the message is exactly the error for
  `match_claims.parquet`.

**A folder the server was started on** (`open-save.test.ts`, the session
alone over a stubbed server holding files by path from its root, the
folder named "LayerIt": `story/step1.yaml`, the table fixture's manifest
named "LayerIt" naming `step1.match_claims.parquet`, and
`story/step1.match_claims.parquet`; `listFolder` lists a folder's entries,
folders first, as the server does; every `readFile` and `writeFile`
recorded; the table route stubbed). Each value below is derived from the
paths alone: a block's manifest file names the folder `LayerIt` and the
path `story/step1.yaml`, and the table is `step1.match_claims.parquet`
resolved against that path.
- `openServerPath("", "LayerIt")` answers `{kind: "folder"}` with one
  loose candidate, `story/step1.yaml` labelled "LayerIt" (the folder holds
  no file named `.tts.yaml`, so a manifest is found by its content), no
  package, no problem; `openServerPath("story/step1.yaml", "LayerIt")` the
  same candidate alone. Imported (`importChosen`, checked), the block's
  manifest file is `readManifestFile`'s form of the text with `folder`
  "LayerIt", `path` "story/step1.yaml" and `sha256` the digest of its
  bytes (Node's `createHash("sha256")`); the workspace's text is then
  written to the server as `layerit.tle.json` by the test.
- `openServerPath("layerit.tle.json", "LayerIt")` in a new session
  answers `{kind: "workspace", refusal: null}`: the session's `path` is
  `layerit.tle.json`, its file name `layerit.tle.json`, nothing is
  missing (`missingFolders()` `[]`), and Show matches
  (`loadNamedTables`) reads exactly `story/step1.match_claims.parquet`,
  asks nothing and posts exactly `["info", "Loaded the MatchClaims of
  step1.match_claims.parquet."]`.
- After a command, Save writes the text (`text()`) back to
  `layerit.tle.json` exactly once, through the server, and the mark is
  gone; Save as picks a file in the browser (`showSaveFilePicker` called
  once, the server writing nothing).
- Renamed "LayerIt" (`rename`), Save is Save as: the picker is offered
  `LayerIt.tle.json`, and cancelled, nothing is written; with the rename
  undone, Save writes `layerit.tle.json` through the server, no picker.
- A snapshot restored as `{text, name: "layerit.tle.json", path:
  "layerit.tle.json"}` (`replace` with that path, unsaved) saves on Save
  into `layerit.tle.json` through the server.
- A write the server refuses (404 "no such folder") leaves the mark and
  the path unchanged and posts the error "The workspace could not be
  saved: no such folder".

## The Edit menu and the keyboard shortcuts (`edit-menu.test.ts`, `shortcuts.test.ts`)

The header's menus are File, Edit and, on the standalone page, Examples,
in that order. The Edit menu is the File menu's component with other items,
so the menu button pattern proven for File holds for it unchanged; its
own tests prove what it holds and when its items act. The two tests that
listed the header's menus before the Edit menu existed (`["File"]` for an
embedded editor, `["File", "Examples"]` on the page) now list Edit after
File.

**The editor's shortcuts are one table** (`editorShortcuts(mac)`, read
by the keys, the menus and the shortcut list): Open… `Control+O Meta+O`,
Save `Control+S Meta+S`, Save as… `Control+Shift+S Meta+Shift+S` in the
group File; Undo `Control+Z Meta+Z`, Redo `Control+Shift+Z
Meta+Shift+Z Control+Y` and Find `/` in the group Edit. Their labels are
`Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S`, `Ctrl+Z`, `Ctrl+Y` and `/`, and on a
Mac `⌘O`, `⌘S`, `⇧⌘S`, `⌘Z`, `⇧⌘Z` and `/`; their descriptions "Open a
workspace or manifests", "Save the workspace", "Save the workspace under
another name", "Undo the last change", "Redo the last change undone" and
"Find timelines and groups". Each row states which focused elements keep
its key for themselves (`keptIn`): none for Open, Save and Save as
(`null`), every form control for Undo and Redo (`"text-input"`), a text
field for Find (`"text-field"`).

**Which key presses a shortcut** (`presses(keys, event)`): `/` is matched
by the character typed, `event.key === "/"`, with or without Shift (on
Swiss and German layouts / is Shift+7) and with neither Control, Meta nor
Alt held: `/` alone and Shift+`/` press Find; Control+`/`, Meta+`/`,
Alt+`/` and Shift+`7` do not. Every other shortcut matches exactly as
before the `/` rule: for every entry of the table but Find, every
combination of its keys, each of the 16 states of the four modifiers and
the keys `/`, `7`, `a`, and the combination's own key in lower and upper
case, `presses` answers what the former rule (the key equal ignoring
case, exactly the combination's modifiers held, kept in the test as the
oracle) answers. The cases are built from the table, so an entry added
later is covered without a new line.

**Which focus keeps a shortcut's key** (`keepsKey(shortcut, target)`,
read from the row's `keptIn`, never from its name): Find's / is kept only by a text field (`isTextField`): an
`input` of type `text`, `search`, `url`, `tel`, `email`, `password` or
`number`, a `textarea` and an editable element (jsdom does not compute
`isContentEditable`, so the test sets it to `true` on a `div` with
`contenteditable="true"`) keep it; an `input` of type `checkbox`, `radio`
and `button`, a `button`, a `select`, a plain `div` and no target
(`null`) do not, so / moves the focus into Find from a checkbox of the
inspector. Undo and Redo are kept, as before, by every `input`,
`textarea`, `select` and editable element (`isTextInput`): by the
checkbox, the radio button, the `input` of type `button` and the
`select` as by the text fields, and not by the `button`, the `div` or no
target. Open, Save and
Save as are never kept: `false` for every target above.

**The Edit menu's items** (`editMenuItems`, a pure function of whether the
innermost level can undo and redo and whether an editor is open) are
Undo with the label and keys of the table's Undo, Redo likewise, then
"Keyboard shortcuts…" with neither. Undo is disabled exactly when nothing
can be undone, Redo exactly when nothing can be redone; never because an
editor is open (the editing session's rule that no menu item is disabled
for an open editor). A disabled one states why: "Nothing to undo." and
"Nothing to redo.", and inside an editor, whose session undoes step by
step on its own, "Nothing to undo in the open editor." and "Nothing to
redo in the open editor."; an enabled one carries no reason. Undo runs
one step back, Redo one forward, the third item opens the list. All four
combinations of the two availabilities are checked, with and without an
editor.

**On the page** (`edit-menu.test.ts`, `App` mounted as in `shell.test.ts`):

1. On a new, empty workspace both Undo and Redo are disabled
   (`aria-disabled="true"`), each described by its reason
   (`aria-describedby` naming the element showing "Nothing to undo." and
   "Nothing to redo."), and their text is the greyed `#6b6b6b`
   (`rgb(107, 107, 107)`) with no fading (`fadingsOf` empty, the menu's
   own styles added). Choosing the disabled Undo changes nothing: the
   journal stays empty.
2. After one `add` (journal 1) Undo is enabled without a reason and Redo
   still disabled; read again without reopening anything, since the menu
   follows the store. Undo chosen in the menu leaves the journal empty and
   enables Redo, disabling Undo; Redo chosen gives the journal its one
   entry back.
3. With the editor of block A open over a journal of one `add`, Undo is
   disabled with "Nothing to undo in the open editor." and Redo with
   "Nothing to redo in the open editor."; after two changes inside the
   editor and one Undo from the menu both are enabled while the editor
   stays open, and the editor holds one change.
4. Opening a workspace replaces the store, and the menu reads the new
   one: with Redo enabled after an undo, opening `bundle_mixed` (journal
   one `add`) enables Undo and disables Redo again.
5. "Keyboard shortcuts…" opens a modal dialog named "Keyboard shortcuts"
   (the first time once its module is loaded, which the test awaits; the
   second time at once, before the next task: the opening does not wait
   for a load again)
   with the groups File, Edit and Canvas in that order (`shortcutGroups`):
   File and Edit list the editor's shortcuts with the labels above (jsdom
   is no Mac), Canvas the canvas's key table, row for row in its order,
   with the labels and descriptions the arranger's table states (the
   arranger's tests prove those labels exactly; here the oracle is that
   table read through `keyLabels`, so no second list exists). Close
   closes it, and so does the dialog's own closing (Escape in a browser,
   `close()` in jsdom); either way the focus returns to the Edit menu's
   button, where the menu put it when its item was chosen.

`shortcuts.test.ts` proves `editorShortcuts`, `shortcutGroups` (on a Mac
and elsewhere: titles, every row's labels, keys and description),
`presses` and `editMenuItems` without a page.

## Folders (`sources.test.ts`)

A folder the user granted is read through one interface whatever it came
from (`sources.ts`). The oracle is the list of files each test builds:
the exact paths `files()` lists and the exact bytes `read` gives.
- **A file list** (`fromFileList`, the folder dialog's): the files
  `work/a.tts.yaml`, `work/Z.json`, `work/sub/b.yaml`, `work/.git/config`,
  `work/sub/.hidden.yaml` and `work/node_modules/x/y.json` (each a `File`
  whose `webkitRelativePath` is that path) give the source named `work`,
  whose `files()` are exactly `["Z.json", "a.tts.yaml",
  "sub/b.yaml"]` (by code point: `Z` before `a`; hidden segments and the
  `node_modules` folder left out); `read("sub/b.yaml")` is that very
  `File`, `read("missing.yaml")`, `read(".git/config")` and
  `read("node_modules/x/y.json")` are `null`. Refused with a
  `FolderSourceError`: a file whose relative path is empty (code
  `no_folder`), files below `one/` and `two/` (code `several_folders`),
  and an empty list (code `no_folder`).
- **The folder dialog** (`openFolder`): a hidden file input with
  `webkitdirectory` waits; answered with those files it resolves the
  source named `work`, cancelled (`cancel`) it resolves `null`, and no
  input is left behind.
- **A zip** (`fromZip`), built in the test by `fflate`'s `zipSync`:
  `release-1.0.zip` holding `release-1.0/package.yaml` (`"p"`),
  `release-1.0/m/a.tts.yaml` (`"a"`), `release-1.0/.github/x.yml` and
  `release-1.0/node_modules/q/r.json` is the source named `release-1.0`,
  its common folder the root: `files()` exactly
  `["m/a.tts.yaml", "package.yaml"]`, `read("m/a.tts.yaml")` the bytes
  `"a"`, `read("package.yaml")` `"p"`, `read("release-1.0/package.yaml")`
  and `read(".github/x.yml")` `null`. `flat.zip` holding `a.yaml` and
  `b/c.yaml` (no common folder) lists exactly `["a.yaml", "b/c.yaml"]`.
  A zip made by macOS, `mac.zip` holding `pkg/package.yaml`,
  `pkg/a.tts.yaml`, `__MACOSX/pkg/._a.tts.yaml` and `__MACOSX/._pkg`,
  lists exactly `["a.tts.yaml", "package.yaml"]` (`__MACOSX/` at the top
  is no part of the folder, so `pkg/` is still the one root);
  `read("__MACOSX/pkg/._a.tts.yaml")` is `null`. A zip whose entries would
  lie outside the folder or name no POSIX path, `odd.zip` holding
  `ok.yaml`, `../x`, `/x` and `a\b`, lists exactly `["ok.yaml"]`, and
  `read` of each of the other three is `null`.
- **The server's folder** (`fromServer`, over a stubbed `listFolder` and
  `readFile`): the root lists the folder `story` and the file `w.tle.json`,
  `story` lists the folder `deep` and the file `a.yaml`, `deep` the file
  `b.parquet`; `files()` is exactly `["story/a.yaml",
  "story/deep/b.parquet", "w.tle.json"]`, listing `""`, `story` and
  `story/deep` once each; a second `files()` gives the same listing and
  lists nothing again (a source is one grant, listed once); where the
  first listing failed (`listFolder` rejecting once), the call rejects and
  the next one lists again; `read("story/a.yaml")` is the stub's bytes, a path
  the server answers 404 is `null`, and any other failure (unreachable)
  rejects with it.
- **A drop** (`fromDroppedEntries`, over stubbed entries): a dropped folder
  `drop` whose reader answers `[a.tts.yaml, sub]` and then `[]`, `sub`'s
  answering `[b.yaml]` then `[]`, a dropped file `loose.tts.yaml` and a
  dropped `bundle.zip` (holding `x.yaml`) give the sources `drop` (files
  `["a.tts.yaml", "sub/b.yaml"]`) and `bundle` (`["x.yaml"]`),
  and the one file `loose.tts.yaml`; an item that is no file (a dragged
  text) is passed over.
- **Resolving a location** (`resolveIn(from, url)`): from
  `pkg/package.yaml`, `a.tts.yaml` is `pkg/a.tts.yaml`; from `a.yaml`,
  `./x/../b.parquet` is `b.parquet`; from `s/m.yaml`, `../t.parquet` is
  `t.parquet`, `t.parquet?v=1#f` `s/t.parquet` and `tables/MatchClaim/`
  `s/tables/MatchClaim` (a folder); from `m.yaml`, `./` is `""`; `null`
  for `../x` from `m.yaml`, `/x`, `https://h/x` and `a\b`. Each segment is
  percent-decoded, as the server and TimeToShare read a location: from
  `s/m.yaml`, `sub%20dir/t.parquet` is `s/sub dir/t.parquet` (a space) and
  `M%C3%BCller.parquet` is `s/Müller.parquet` (an umlaut, UTF-8); an
  unencoded `sub dir/t.parquet` is `s/sub dir/t.parquet` too; `%2E%2E/t.parquet`
  is `t.parquet` (a decoded `..` leads up as one written so). `null` for
  `a%2Fb.parquet` and `a%5Cb.parquet` (an encoded `/` or backslash: a
  segment never names two), for `%E0%A4%A.parquet` (a segment that does
  not decode) and for `%2E%2E/%2E%2E/t.parquet` from `s/m.yaml` (above the
  folder).
- **The digest** (`sha256Of`): of the bytes `abc` it is exactly
  `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`
  (FIPS 180-2's example).

## Opening folders and packages (`import.test.ts`)

The session scans what the user handed it (`scan`) and imports what they
chose (`importChosen`). It composes one object for each job, and the tests
reach each through it: the folders granted (`session.folders`: `grant`,
`missingFolders`), the import (`session.importer`: `scan`, `importChosen`,
`importManifest`, `importExample`), the loads of MatchClaim tables
(`session.tableLoader`: `readTables`, `loadNamedTables`) and the exports
(`session.exporter`: `exportPackage`, `wantedFileNames`); what each test
proves is unchanged by that split. The oracles are the schema package's package
fixture `packages/0.2.0/shared` (read from disk into a folder source
named `shared`: `package.yaml` named "Two manifests sharing their
registry and tables" listing `bach.tts.yaml` (named "Bach") and
`handel.tts.yaml` ("Handel"), both naming the folder table
`tables/MatchClaim/`, which holds `part_a.parquet` alone) and folders the
test builds. Digests are computed in the test by Node's
`createHash("sha256")`, never by the code under test.
1. **A package.** `scan([shared], [])` gives exactly one package
   `{path: "package.yaml", name: "Two manifests sharing their registry
   and tables"}` whose manifests are `bach.tts.yaml` "Bach" and
   `handel.tts.yaml` "Handel", in that order, each `openAs` `null`; no
   loose candidate (both manifest files are listed), no problem. A
   package listing `gone.tts.yaml` and `../out.tts.yaml` beside
   `bach.tts.yaml` keeps `bach.tts.yaml` alone and says "gone.tts.yaml,
   listed by p/package.yaml, is not in the folder p." and the same for
   `../out.tts.yaml`; a `package.yaml` without `timetoshare` is the problem
   "p/package.yaml is not a package TimeLineEditor can read: #: not a
   TimeToShare package" (the schema package's message).
2. **Hidden import.** `importChosen` with only Bach checked adds two blocks
   in one journal entry each, Bach's shown and Handel's `hidden: true`;
   their manifest files are `readManifestFile`'s form of each text with
   `folder` "shared", the path, and the digest of the file's bytes; the
   selection is Bach's block alone; `missingFolders()` is `[]` (the folder
   is granted).
3. **No manifest twice.** Scanned again, both candidates name their blocks
   (`openAs`); `importChosen` adds nothing and warns once (item 12),
   "2 manifests are already open; the shown blocks holding them are now
   selected.", its details `['Bach is already open as "Bach"', 'Handel is
   already open as "Handel"']`; the selection is Bach's block alone (a
   hidden block is never selected). Loose
   candidates: in a folder `loose` holding `a.tts.yaml` (`bare`'s text),
   `b.yaml` (`bare`'s text too) and `notes.txt`, only `a.tts.yaml` is a
   candidate (the folder names its manifests `.tts.*`); in a folder
   `plain` holding no such file, `x.yaml` (`bare`'s text), `y.json`
   (`{"timetoshare": "0.2.0"}`, no `timelines`) and `big.yaml` (`bare`'s
   text and a comment of 1 MiB) only `x.yaml`; the file given alone,
   `bare.yaml` (`bare`'s text), is a candidate without source; each is
   labelled by its file name (`bare` has no name). All three checked:
   `a.tts.yaml` and `x.yaml` are imported (another folder or another
   path: another manifest, though their bytes are equal), `bare.yaml` is
   refused, its bytes those of `a.tts.yaml`'s block: "bare.yaml is already
   open as "Anonymous bundle"." (the two new blocks are selected, not the
   one holding it). Unchecked loose
   candidates are not imported. Picked alone (as Import manifest… does:
   `scan([], files)` and `importChosen` with every loose candidate
   checked): two files both named `m.yaml`, one holding `bare`'s text and
   one `with_region`'s, give two blocks (the same name, other bytes), their
   manifest files holding the digests of their bytes and no `folder` or
   `path`; `bare`'s text picked again is refused: "m.yaml is already open
   as "Anonymous bundle", which is now selected.".
4. **Missing folders.** The workspace of item 2 written and opened in a
   new session names the folder `shared` that is not granted:
   `missingFolders()` is `["shared"]`; a block whose manifest file states
   a `path` but no `folder` (a file of a version before folders) adds
   `""`, the workspace's own folder: `["", "shared"]`. `grant(shared,
   "shared")` leaves `[""]`; `grant(other, "")` leaves `[]` (a folder
   granted under another name stands for it). Opening the workspace again
   (`open`) starts with no folder granted: `missingFolders()` is
   `["shared"]` again (a workspace's folders are its own).
5. **Tables wait for their folder.** In that new session over a server
   (the table route stubbed, recording each file sent), Show matches
   (`loadNamedTables`) walks the shown blocks only, so Handel, hidden, is
   neither asked for nor waits: one question, `{kind: "folder", name:
   "shared"}` for Bach; cancelled, nothing is read, Bach waits, and the
   round ends with the information "No MatchClaim table loaded.".
   `grant(shared, "shared")` then reads Bach's table silently, the folder
   table's one file `part_a.parquet` (the bytes of the fixture's file,
   sent as a list of one), and posts "Loaded the MatchClaims of
   tables/MatchClaim/." once. A folder chosen in answer to the question
   (`{folder}`) is granted under the name asked for (`missingFolders()`
   `[]` afterwards) and Bach's table read in it, one file sent.
   Where a `loadWaiting` the grant starts rejects, the error is posted,
   never left unhandled: with both tables waiting, `grant` of a folder
   `shared` holding the manifests and no table, the question then asked
   for the table answered with a folder (which `loadNamed` refuses), posts
   exactly `["error", "The MatchClaim tables waiting for the folder shared
   were not loaded: a folder was chosen where the question asked for a
   table"]`.
6. **Two folders of one name.** Two file lists `data` (from `~/a/data` and
   `~/b/data`, as the folder dialog gives them: the same top segment),
   each holding `m.tts.yaml` (one `bare`'s text, one `with_region`'s) and
   `t.parquet` (`"one"`, `"two"`): the first scanned and imported, the
   second scanned offers `m.tts.yaml` with `openAs` `null` (no "already
   open"), and imported gives a second block; their manifest files name
   the folders `data` and `data (2)`; `missingFolders()` is `[]`, and each
   block's place (the tables' `BlockPlace`) is its own source, whose
   `read("t.parquet")` gives `"one"` and `"two"`. Over a server, two such
   folders each holding the fixture's `bach.tts.yaml` (followed by the
   comment `# one`, `# two`) as `m.tts.yaml` and its folder table's part
   `tables/MatchClaim/part_a.parquet` (`"one"`, `"two"`): Show matches
   sends `"one"` for the first block and `"two"` for the second. Both
   scanned in one
   scan, before either is granted, they are `data` and `data (2)` too. The
   first folder chosen again (a new file list of the same files) offers
   `m.tts.yaml` as open in the first block: the same path and bytes in a
   folder of the same name are the same manifest.
7. **The same bytes alone and in a folder.** A file `m.yaml` picked alone
   (`bare`'s text) and then the folder `f` holding `m.tts.yaml` with the
   same bytes: the folder's candidate is open as the picked block (`openAs`
   its ID) and importing it warns "m.tts.yaml is already open as "Anonymous
   bundle", which is now selected."; the other way round, a block of the
   folder `f` and then `m.yaml` picked alone with its bytes: its candidate
   is open as that block. `bare`'s bytes in two folders `f` and `g` (other
   names), both checked, are two blocks.
8. **A folder handed over again.** The workspace of item 2 opened in a new
   session names `shared`, missing; `scan` of a folder named `shared`
   (Open folder…, a drop or a zip of that name) grants it under that name
   at once: `missingFolders()` is `[]` before anything is imported, and
   the package's candidates are open as the blocks (`openAs`). Nothing
   imported, the table waiting for `shared` (Bach's, after a Show matches
   whose question was cancelled) is read as on `grant`: one file sent, one
   "Loaded…" posted.
9. **Hidden blocks' tables.** In that new session with both blocks'
   folder granted and Handel hidden (`set {block} {hidden: true}`), Show
   matches (`loadNamedTables`) sends one table to the server, Bach's,
   posting exactly "Loaded the MatchClaims of tables/MatchClaim/.", and
   Handel holds none; with `matchesShown` answering `true`, showing Handel
   again (`set {hidden: false}`) sends Handel's; with `matchesShown`
   answering `false`, showing it sends nothing, and the next Show matches
   sends Handel's; either way Handel holds its table then.
10. **The server's folder by path** (`openServerPath`, over a stubbed
   server whose root `LayerIt` holds `pkg/package.yaml` listing the
   manifest `one.tts.yaml` and the table `registry.parquet`, `pkg/one.tts.yaml`, `loose/two.tts.yaml` and
   `story/step1.tts.yaml`, recording every `listFolder` and `readFile`):
   `story/step1.tts.yaml` reads exactly that one file and lists nothing,
   offering it as the one loose candidate, labelled `step1.tts.yaml`;
   `pkg/package.yaml` reads exactly
   `pkg/package.yaml` and `pkg/one.tts.yaml`, lists nothing, and offers
   that package alone; a path the server answers 404 offers nothing. After
   it, with a folder `other` granted too, `open` of the workspace of item 2
   whose folder is renamed `LayerIt` misses nothing (the run's folder is
   granted in it), and `open` of the workspace of item 2 misses
   `["shared"]` (`other` is not kept).
11. **Old locations outside the folder.** `open` of a workspace file whose
   one block's entry states the `location` `"../story/step1.yaml"` (a file
   of the version before folders) posts exactly one warning, "The file of
   the manifest "Bach" (../story/step1.yaml) cannot be found in a granted
   folder: its location leads outside the workspace's folder." (the
   workspace of item 2, its Bach entry's `folder` and `path` replaced by
   that `location`, Handel's entry left out), and `missingFolders()` is
   `[]` (the block has no path). A location `story/step1.yaml` posts
   nothing, and `missingFolders()` is `[""]`.

12. **Many manifests at once.** An import reads every file first and adds
   the blocks in one synchronous run, so the canvas and the inspector draw
   the import once, never one block after another. Proven by what the
   session tells its host (`SessionOptions.selected`, called on every
   change of the selection) and the canvas (`ImportTarget.focus`), each
   counted:
   - A folder `three` of `a.tts.yaml`, `b.tts.yaml` and `c.tts.yaml`
     (`bare`'s text each: three paths, three manifests), all checked: three
     blocks, `selected` called exactly once, with the three blocks in the
     order imported (`[{block: a}, {block: b}, {block: c}]`, the IDs
     `importChosen` returns), and `focus` exactly once.
   - What is left out is said once for each kind; one file of a kind is
     said alone, in the words of a file imported alone; several are
     counted, each listed in the message's details (`Message.details`,
     the third argument of `post` its problems, the fourth its details).
     The folder `f` imported (`a.tts.yaml`, `b.tts.yaml`, `bare`'s text),
     then chosen again with `bad.tts.yaml` added (`"timetoshare: nope\n"`):
     nothing is added, the two blocks holding `a` and `b` are selected
     (as they were after the first import, so `selected` is not called
     again: it hears only changes), and exactly two messages are posted, in this
     order: the warning "2 manifests are already open; the shown blocks
     holding them are now selected." with no problems and the details
     `['a.tts.yaml is already open as "Anonymous bundle"', 'b.tts.yaml is
     already open as "Anonymous bundle"']`, then the error "bad.tts.yaml
     is not a manifest TimeLineEditor can import." with core's
     `readManifestFile` problems of that text and no details.
   - Two such texts (`bad.tts.yaml`, `worse.tts.yaml`, the same text) in a
     new folder `g`: one error, "2 files are not manifests TimeLineEditor
     can import.", its details `["bad.tts.yaml", "worse.tts.yaml"]`, its
     problems the reader's problems of each, in that order, each message
     led by the file's label and ": " (code and path kept).
   - Candidates the scan did not read whose folder gives nothing (built
     by the test, `openAs` `null`, of a folder `h` holding no file): one,
     `x.tts.yaml`, says "x.tts.yaml could not be read from the folder h.";
     two, `x.tts.yaml` and `y.tts.yaml`, say once "2 files could not be
     read from their folders.", its details `["x.tts.yaml, in the folder
     h", "y.tts.yaml, in the folder h"]`; nothing is selected or focused
     then.
   - **The time** (`import-many.test.ts`): a file list `many` of 2,000
     `.tts.yaml` files (`bare`'s text, each named `Piece N`) is scanned
     (`fromFileList`, `scan`) and imported whole: 2,000 blocks, 2,000
     journal entries (one `add` each: the store has no way of journalling
     several adds as one step outside an editor, and the workspace has
     none, so each block is undone alone), `selected` and `focus` called
     once each, the selection the 2,000 blocks. The time of `scan` and of
     `importChosen` is printed, never compared: a budget belongs in the
     budgets run.
13. **Each file read once** (`import-once.test.ts`, TimeToShare's `loads`
   and `validate` counted through a passthrough mock, and the checks of the
   validator core holds, `createValidator`'s `validate`): Import manifest…
   (`scan([], [file])`, `importChosen` with it checked) reads the text of
   the file once, for the candidate's label, and the import reads the
   manifest from that value, never from the text again: one `loads` in
   all. The manifest is checked once where it states its `graphical`
   object (`bare`'s text): one `validate`, no check of the validator; where
   it states none (core's edition skeleton, as a `.tts.json` file) twice, as
   the file holds it (one `validate`) and once given its roots' default
   timestamps (one check of the validator: the preview placing the block
   and the `add` read that one manifest once). One block is added either
   way. The skeleton's case is given 30 s: it took 12.0 s at a load
   average of 19 on 12 cores, beside the other test files.
14. **A folder without `package.yaml`** (the format needs none: a
   manifest alone with the files beside it is a package of one manifest,
   its root the manifest's folder). The folder `loose` is the fixture
   `shared` without `package.yaml`, every table in `tables/` (its
   `registry.parquet` moved to `tables/registry.parquet`), Bach moved to
   `manifests/bach.tts.yaml` with its resources naming
   `../tables/MatchClaim/` and `../tables/registry.parquet`, Handel left at
   `handel.tts.yaml` naming `tables/MatchClaim/` and
   `tables/registry.parquet` (the fixture's text, those two URLs changed in
   the test). `scan([loose], [])` offers no package and no problem, and
   both manifests loose, found by their file names in any subfolder, by
   code point of their paths: `handel.tts.yaml` "Handel", then
   `manifests/bach.tts.yaml` "Bach", each `openAs` `null`. Both imported:
   two shown blocks, their manifest files naming the folder `loose` and
   those paths. Over a server, Show matches (`loadNamedTables`) reads each
   block's table through its own manifest's URL, relative to its own file:
   both reach `tables/MatchClaim/`, so the server is sent the folder
   table's one file `part_a.parquet` (the fixture's bytes) for each block,
   and the session posts "Loaded the MatchClaims of tables/MatchClaim/."
   for Handel and "Loaded the MatchClaims of ../tables/MatchClaim/." for
   Bach (a folder table is called by the URL its manifest names), in the
   order of the blocks; nothing is asked.

## Folders on the page (`folders.test.ts`)

The page is mounted (`App`) over a stubbed `fetch` answering the health
check (with files) and the server's two file routes for a root named
`LayerIt` holding `story/step1.tts.yaml` (the table fixture's manifest named
"LayerIt"), and the package `pkg/package.yaml` (named "Pack") listing
`one.tts.yaml` (`bare`'s text) and `two.tts.yaml` (`with_region`'s) and no tables;
nothing else is stubbed. State is read through the test hook's store, the
dialogs through their DOM. What proves the wiring is that each way in
reaches the session's import with exactly the candidates and checks the
user saw, and each block records the folder it came from.

1. **`tilie PATH`.** At `/#token=t&folder=LayerIt` the import dialog opens
   once the server answered, listing the package "Pack" (`one.tts.yaml`,
   `two.tts.yaml`) and the loose group "LayerIt" (`LayerIt`); unchecking
   `two.tts.yaml` and pressing Import adds three blocks, the one of
   `two.tts.yaml` `hidden: true`, the files recording folder `LayerIt` and
   their paths. At `open=story/step1.tts.yaml` no dialog opens and one block is
   added with `{folder: "LayerIt", path: "story/step1.tts.yaml"}`; at
   `open=pkg/package.yaml`, on a page started after that one left (its
   import autosaved, so the restore question comes first, answered
   Discard: item 5), the dialog lists the package alone. At
   `open=layerit.tle.json` (a workspace of that root written by the
   session) the workspace opens as saved under that file name, asking
   nothing.
2. **Open folder….** The File menu holds "Open folder…" right after
   "Open…"; it opens a file input with `webkitdirectory`, answered with the
   files `LayerIt/story/step1.yaml` and `LayerIt/notes.txt` (relative
   paths): the dialog lists the loose group "LayerIt" with "LayerIt"
   alone; Import adds one block recording `{folder: "LayerIt", path:
   "story/step1.yaml"}`. The same folder again: the candidate shows checked,
   disabled and "already open", Import is disabled, Cancel imports
   nothing; the journal keeps its length. Open… with `bare.yaml` picked
   twice in a row: the second is refused, warning "bare.yaml is already
   open as "Anonymous bundle", which is now selected." (a file given alone,
   the same bytes).
3. **Dropping.** A `dragenter` carrying files (`types` `["Files"]`) shows
   the drop target "Drop folders, zip files, manifests or a workspace file
   to open them." over the whole editor, its `dragover` default prevented;
   the matching `dragleave` hides it; a drag carrying text only shows
   nothing and is left alone (not prevented). A `drop` of the files
   `bare.yaml` and `notes.yaml` (`with_region`'s text) opens one dialog
   with the group "Files" holding both; Import adds two blocks. A dropped
   workspace file opens as Open… opens it.
4. **The missing folder.** Open… with a workspace whose block's manifest
   file names the folder `shared`, not granted, asks once "The manifests
   of this workspace lie in the folder shared. Choose it." with "Choose
   folder…", "Choose zip file…" and "Not now"; "Choose folder…" opens a
   folder input; answered with a folder named `other`, it is granted as
   `shared` (item 4 of "Opening folders and packages" proves the grant
   under the name asked for) and nothing more is asked; opening the same
   workspace again asks again (a new workspace grants nothing it does not
   name anew). "Choose zip file…" opens a file input taking `.zip` files
   (`accept` exactly `.zip`, no `webkitdirectory`); answered with
   `other.zip` holding `x.yaml`, the input is gone, nothing more is asked
   and no message is shown. A block whose file states a `path`
   and no `folder` asks "Choose the folder this workspace was saved in.".
   "Not now" asks nothing more.
5. **`tilie PATH` after a restore.** The slot `current` holds a
   workspace of one block (`bare` as block `0000000000`, unsaved) and the
   page starts at `/#token=t&folder=LayerIt&open=story/step1.tts.yaml`.
   The first question is the restore question and, while it is open, the
   store holds no block (the opening waits for it). Restore: the store
   holds the restored block, then the next question is the one Open… asks
   for a manifest beside open blocks, "Add step1.tts.yaml to the open
   workspace, or open it in a new, empty workspace?" with Add, New
   workspace and Cancel; Add gives two blocks, the restored one (no file)
   and `{folder: "LayerIt", path: "story/step1.tts.yaml"}`. With
   `open=layerit.tle.json` instead, Restore is followed by the unsaved
   question "untitled.tle.json has unsaved changes. Save them?" (Save,
   Discard, Cancel); Cancel keeps the restored block alone. Discard on the
   restore question opens the manifest into the then empty workspace
   asking nothing, as item 1. Before, the opening ran as soon as the health
   check answered and a Restore answered later dropped it without a word.
   Unmounted while the restore question is open (the health check
   answered), the page opens nothing: the unmount stops the autosave,
   which settles the question, and the server sees no request after the
   unmount (0 requests to `/api/folders` and `/api/files` within 50 ms of
   it, at `/#token=t&folder=LayerIt`, which would list the folder at once).
   Before, the opening ran against the disposed session.

## The import dialog (`import-dialog.test.ts`)

The dialog is mounted alone and asked with choices built in the test
(candidates as plain objects over a folder source named `F`), so what it
shows and answers follows from the choice alone.

1. A choice of one package "P" (`a`, `b`, `c` with `b` held already,
   `openAs` set), loose `x` and `y` in `F` and loose `z` of a file given
   alone, and the problem "p is broken.": the problem first, then the
   fieldsets "P" (note "Unchecked manifests are imported hidden."),
   "F" and "Files" (note "Unchecked manifests are not imported."), in
   that order; every checkbox checked, `b`'s disabled with "already open";
   the focus on the package's own checkbox, the first that can change.
2. Unchecking `a` makes the package's checkbox mixed (indeterminate,
   unchecked); pressing it checks `a` and `c` again (not mixed); pressing
   it once more unchecks both, `b` staying checked and disabled.
3. Import answers exactly the checked candidates (`c`, `x`, `z` after
   unchecking `a` and `y`; `b` is never in the answer); Enter on a
   checkbox answers as Import does; Cancel and Escape answer `null`.
4. A choice whose candidates are all open: Import is disabled, the focus
   on Cancel. `withoutOpen` of choice 1 drops `b` alone.

## Exporting a package (`package-export.test.ts`)

The session builds the request of Export package… (`exportPackage`) and
hands it to a stubbed package route, which records the header and the
parts and answers a zip of two bytes; the save picker is stubbed and
records the name offered and the bytes written. The oracles are the
schema package's package fixture `shared` (as in "Opening folders and
packages", read into a folder source `shared` and imported through
`scan` and `importChosen`) and folders the test builds; each part is
compared with the file it stands for, byte for byte (texts compared as
text where the editor writes them). The request's form is the server's
(`decisions/0041-exporting-packages.md`): part `k` of the header is
`parts[k - 1]`, manifests' texts first, in the order of the canvas's
blocks, then each folder's files by code point. What proves the request
is that a package exported unchanged posts the very files it was read
from under their own names (the server then copies them byte for byte:
`bach.tts.yaml`, never `Bach.tts.yaml` from the manifest's name), that
what the editor changed, and only that, is sent as the editor holds it, and
that an edited manifest's text differs from its file only in the lines of
the edit, which `git diff` then shows alone. A manifest of a folder keeps
its file's name, its extension written as its serialization names it
(`.tts.yaml`, `.tts.json` for both JSON forms); one of no folder is named as
Export manifest… names it (`<id or name or "bundle">.tts.yaml` in YAML).

1. **A whole package.** Both manifests of `shared` imported (Handel
   unchecked, so hidden), Export package… of the whole workspace posts
   exactly the header `{name: null, manifests: [{file: "bach.tts.yaml",
   text: 1, source: 0, path: "bach.tts.yaml"}, {file: "handel.tts.yaml",
   text: 2, source: 0, path: "handel.tts.yaml"}], sources: [{files:
   {"package.yaml": 3, "registry.parquet": 4,
   "tables/MatchClaim/part_a.parquet": 5, "tables/MidiNote/part_a.parquet": 6,
   "tables/ScoreNote/part_a.parquet": 7, "tables/ScoreNote/part_b.parquet": 8,
   "tables/parses.parquet": 9}}]}` (the hidden block included;
   `package.yaml` lists the registry, the Parse table and the three folder
   tables, MatchClaim, ScoreNote and MidiNote; `bach/alignment.csv` is no
   table and is not sent) and nine parts, each the bytes of the fixture's file of
   that path (the manifests' too: unchanged, they are sent as their
   files). The zip is offered as `untitled.zip` and written as answered.
   The workspace renamed "My pieces" posts `name: "My pieces"` and offers
   `My pieces.zip`. Bach renamed "Bach edited" (one `set` of its `name`)
   sends as part 1 the text of `bach.tts.yaml` (483 bytes, no `@context`)
   with its first line `name: Bach` replaced by `name: "Bach edited"`
   (canonical YAML quotes a string holding a space) and every other line
   unchanged, 492 bytes and still no `@context`: the
   diff of the two texts is exactly that one line. Handel's part is still
   its file's bytes. Bach's MatchClaim
   table held with an unsaved belief (`changed`, the file `beliefs`) is
   sent in the folder table's place: `tables/MatchClaim/part_a.parquet` is
   that file, every other part unchanged; Handel holding the same table
   unchanged changes nothing; Handel holding another unsaved file of it
   refuses the export with "The package was not exported: Bach and
   Handel hold different beliefs not saved yet in the MatchClaim table
   tables/MatchClaim/. Save one of them first.", nothing posted.
   The held file replaces every file of a folder table, whichever block
   names the table too: with `shared` given a three-part MatchClaim table
   (`tables/MatchClaim/part_b.parquet` and `part_c.parquet` beside
   `part_a.parquet`, copies of its bytes), the block holding the unsaved
   file posts the same header as above, `{files: sharedFiles(3)}`, with
   `tables/MatchClaim/part_a.parquet` that file and neither `part_b` nor
   `part_c` sent, and nine parts, both when the changed block comes first
   (Bach changed, Handel holding the table unchanged), where the unchanged
   block names the parts again after the changed one replaced them, and
   when it comes second (Bach unchanged, Handel changed).
   **The files the server needs.** The route refusing the first request
   with `needed` `[{source: 0, path: "bach/alignment.csv"}, {source: 0,
   path: "bach/gone.csv"}]` (422, as the server names the source files of
   parses) and answering the second: two requests, the second's header the
   first's but its source `{files: {"bach/alignment.csv": 3, then the seven
   of item 1 from 4}, absent: ["bach/gone.csv"]}` (the folder holds the one
   file and not the other), ten parts each the bytes of its file; the zip
   saved once, nothing posted. A route naming in its answer to the second
   request only files it named before posts "The package was not exported:
   <its message>" after two requests, and nothing is saved; one naming new
   files is asked again with them (below). A needed file the
   folder lists but cannot read (`shared` whose `read` answers nothing for
   `bach/alignment.csv`) is never dropped: after the one request the error
   is "The package was not exported: bach/alignment.csv could not be read
   from the folder shared.", and nothing is saved.
   **A folder without `package.yaml`.** A folder `nested` held in memory
   with the fixture's files but `package.yaml`: its registry's bytes at
   `tables/registry.parquet`, `bach.tts.yaml` at the top with its Registry
   URL `tables/registry.parquet`, and `manifests/handel.tts.yaml`, Handel's
   file with its URLs `../tables/registry.parquet` and
   `../tables/MatchClaim/`. Handel's root is the top folder (the nearest one
   holding the manifest and every table it names, as the server finds it),
   so nothing it names leads outside its package. The route refuses the
   first request with `needed` `tables/ScoreNote/`, `tables/MidiNote/`,
   `tables/parses.parquet` and `tables/Gone/` (tables the registry locates,
   folders ending in `/`, which the editor, reading no Parquet, cannot
   know), the second with `needed` `bach/alignment.csv`, and answers the
   third. Three requests, each header's manifests `[{file:
   "bach.tts.yaml", text: 1, source: 0, path: "bach.tts.yaml"}, {file:
   "handel.tts.yaml", text: 2, source: 0, path:
   "manifests/handel.tts.yaml"}]`; the first's source `{files:
   {"tables/MatchClaim/part_a.parquet": 3, "tables/registry.parquet": 4}}`
   (the tables the manifests' resources name); the second's `{files:
   {"tables/MatchClaim/part_a.parquet": 3, "tables/MidiNote/part_a.parquet":
   4, "tables/ScoreNote/part_a.parquet": 5,
   "tables/ScoreNote/part_b.parquet": 6, "tables/parses.parquet": 7,
   "tables/registry.parquet": 8}, absent: ["tables/Gone/"]}` (a needed
   folder sends its table files, one holding none is stated absent); the
   third's the same with `"bach/alignment.csv": 3` first and the others
   from 4; every part the bytes of its file in `nested` (the manifests
   unchanged, so their files' bytes); the zip saved once, nothing posted.
   Handel in `nested` given the recording with the URL `../take.flac` (its
   timeline `dpt_2`) and the folder holding `take.flac` (`fLaC take`), the
   route answering at once: the source lists `take.flac` after the two
   tables, as part 5 `fLaC take`, nothing posted; with Handel's own folder
   as its root, as before, the URL would lead outside its package.
   **The root of a manifest alone** (`loneRoot`) is tested on its own,
   against TimeToShare's `package_root_of`, which defines it, and the
   server's cases of the same name: the nearest folder holding the
   manifest and every file or folder its table resources name by a
   relative URL, a folder URL naming the folder itself (never the folder
   above it), a fragment no part of the path; a URL with a scheme, a host,
   a query or a path from `/`, or one leading above the folder's top,
   moves the root nowhere; a resource no table (a recording) moves it
   neither. For the manifest `top/sub/m.tts.yaml` with one Parse
   resource: `/data/t.parquet`, `https://example.org/t.parquet`,
   `../t.parquet?v=2` and `../../../t.parquet` give `top/sub`; `./` gives
   `top/sub` (was `top`); `../` and `../t.parquet#part` give `top` (`../`
   was the folder's top); `../../t.parquet` gives the folder's top; an
   Audio resource at `../../take.flac` gives `top/sub`.
   **The files a manifest names.** `shared` held in memory with Bach's
   file given a recording, a resource `{id: "#resource_3", media_type:
   audio/flac, timelines: ["#dpt_1"], type: Audio, url: take.flac}`, and
   the file `take.flac` (`fLaC take`): the source lists `take.flac` after
   the seven files of item 1 (by code point), as part 10 `fLaC take`, Bach's
   part its file's bytes. Without `take.flac` in the folder nothing is
   posted, and the error is "The package was not exported: Bach names
   take.flac, which the folder shared does not hold."; with the URL
   `../take.flac`, leading out of the folder, "The package was not
   exported: Bach names ../take.flac, which leads outside its package.".
   The package's root, not the folder, bounds what a manifest may name, as
   the server finds it: a folder `loose` holding `pieces/solo.tts.yaml`
   (`bare` named "Solo", given the recording with the URL
   `../audio/take.flac`) and `audio/take.flac`, no `package.yaml`, so the
   manifest's own folder `pieces` is its package's root, posts nothing,
   the error "The package was not exported: Solo names ../audio/take.flac,
   which leads outside its package.", though the folder holds the file.
   With the URL `.hidden/take.flac` and the folder holding that file, the
   error is "The package was not exported: Bach names .hidden/take.flac, a
   hidden file no package holds.", nothing posted. With the URL
   `https://example.org/take.flac` the request is item 1's: a remote file
   is no package's.
   **JSON stays JSON.** `shared` held in memory with `bach.tts.yaml`
   replaced by `bach.tts.json`, Bach in pretty JSON stating the format's
   whole `@context` and one prefix more, `ex: https://example.org/terms/`,
   which nothing uses (its `package.yaml` entry `url: bach.tts.json`,
   `media_type: application/json`): exported unchanged, the header names
   `{file: "bach.tts.json", text: 1, source: 0, path: "bach.tts.json"}` and
   part 1 is the file's bytes; Bach renamed "Bach edited", part 1 is JSON
   (its first character `{`) whose value is the file's with `name` "Bach
   edited", its `@context` the file's as stated less the unused prefix
   `ex`, which a written context never names.
2. **A selection from two folders.** Beside `shared`, a folder `story`
   holding the table fixture's manifest `tables.tts.yaml` (no name, no
   ID), its `match_claims.parquet` and its `registry.parquet`, imported
   too; Bach and that block selected: the header `{name: null, manifests:
   [{file: "bach.tts.yaml", text: 1, source: 0, path: "bach.tts.yaml"},
   {file: "tables.tts.yaml", text: 2, source: 1, path:
   "tables.tts.yaml"}], sources: [{files: (item 1's seven)}, {files:
   {"match_claims.parquet": 10, "registry.parquet": 11}}]}`, the parts the
   files' bytes, the zip offered as `bach.zip` (the first manifest's file
   name without `.tts.yaml`). Handel, neither selected nor shown, is not
   sent. A hidden block is never put into the selection: setting the
   session's selection to Handel's and Bach's blocks keeps Bach's alone,
   and the selection listener hears `[{block: Bach}]`.
3. **No folder, no table.** `bare`'s text picked alone (no folder)
   posts `{name: null, manifests: [{file: "bundle.tts.yaml", text: 1,
   source: null, path: null}], sources: []}`, part 1 `saveManifest` of the
   manifest in its file's form (no file to compare it with).
4. **No folder, a file named.** The table fixture's manifest named
   "LayerIt" picked alone names two tables: nothing is posted, the error
   "The package was not exported: no open folder holds the manifest
   LayerIt, so the files it names cannot be sent."; with a second such
   manifest named "Other" the error is "The package was not exported: no
   open folder holds the manifests LayerIt, Other, so the files they name
   cannot be sent.". `bare` named "Solo" and given the recording of item 1
   (its timeline's ID) alone, picked alone, is refused the same way ("…
   the manifest Solo, so the files it names…").
5. **Equal file names.** `bare`, `with_region` and `contiguous`, each
   named "Piece" and picked alone, post the files `Piece.tts.yaml`,
   `Piece_2.tts.yaml`, `Piece_3.tts.yaml` in that order;
   `numberedFileNames` of the names they want gives `["Piece_2.tts.yaml",
   "Piece_3.tts.yaml"]`. The dialog (`ExportDialog`, mounted alone) asked
   with three manifests wanting `Piece.tts.yaml` as the workspace and no
   selection says "Manifests whose file names are
   equal are numbered: Piece_2.tts.yaml, Piece_3.tts.yaml.", offers "The
   whole workspace (3 manifests)" checked and focused, and "The selected
   blocks" disabled, described by "Select blocks on the canvas to export
   only them."; Export answers `"workspace"`, Cancel `null`. With a
   selection of one, "The selected blocks (1 manifest)" is enabled, and
   choosing it answers `"selection"`; with one of the workspace's blocks
   hidden the first option reads "The whole workspace (3 manifests, 1
   hidden)".
   `wantedFileName` of a manifest read from `pieces/y.json` in pretty JSON
   (its file `{path: "pieces/y.json", serialization: "json", …}`) is
   `y.tts.json`, in RFC 8785 JSON too, and of `pieces/y.json` read as YAML
   `y.tts.yaml`; `packageFileNames(["a.tts.json", "a.tts.json",
   "a.tts.yaml"])` is `["a.tts.json", "a_2.tts.json", "a.tts.yaml"]`.
   `fileStem` cuts the suffix that matched: `a.tts.json` and `a.tts.yaml`
   give `a`, and `a.json`, which ends in neither, stays `a.json`.
6. **The server's refusal.** The route refusing with 422, the message
   "registry.parquet: duplicate ID" and the problems `{code:
   "duplicate_id", file: "registry.parquet", row: 3, column: ["id"],
   message: "duplicate ID"}` and `{code: "x", file: "bach.tts.yaml", row:
   null, …, message: "broken"}`, posts the error "The package was not
   exported: registry.parquet, row 3: duplicate ID; bach.tts.yaml:
   broken"; a refusal without problems posts its message; an unreachable
   server "The package was not exported: the server did not answer
   (…)."; nothing is saved.
7. **Without a server** (the File menu of the page, `App`, mounted
   without one): "Export package…" is disabled and described by "Exporting a
   package needs a running tilie-server." (the words Show matches uses);
   with a server that answered its health check (a stubbed `fetch`) it
   has no hint, and is disabled while the workspace holds no block and
   enabled once one is open.

## The workspace's title (`workspace-title.test.ts`)

The title is a component of its own, given the workspace's name, its
file's name, whether it is dirty and `onrename`, the caller's renaming,
which answers a refusal's message or `null`. The tests mount it alone,
read it by role and accessible name, and count the calls of a recording
`onrename`: what a name may be is the store's to decide, never the
title's, so the refusal is a string the test hands in. The page's whole
text is compared, so a mark, a separator or a file name too many fails.

- `untitled`, file `untitled.tle.json`, dirty: the text is "• untitled",
  one button named "Workspace name untitled, unsaved changes, click to
  rename" (the name replaces the button's text for a screen reader, so it
  says what the mark "•" shows), and no file name, since the file is the
  one the name gives (`workspaceFileName` of the file module, whose own
  tests own its spelling).
- `LayerIt`, file `untitled.tle.json`, clean: the text is
  "LayerIt — untitled.tle.json", the file's name after the name because it
  is not `LayerIt.tle.json`, and the button is named "Workspace name
  LayerIt, click to rename".
- A click on the button swaps in one text field labelled "Workspace name",
  holding `untitled`, focused, all its text selected (selection 0 to 8).
  Replacing the text by `LayerIt` and pressing Enter calls `onrename`
  exactly once, with `"LayerIt"`; the button is back, focused, and the
  Enter key's event is prevented (the browser would otherwise press the
  button that now holds the focus, which opens the field again). F2 on the
  button opens the field as the click does; Enter on a button is the
  browser's click, so it needs no test of its own. Leaving the field
  (blur) commits as Enter does: one call; spaces around the text are
  trimmed (`"  Op. 35 "` → `"Op. 35"`).
- Escape in the field brings the button back, focused, with no call.
- A refusal: `onrename` answering "the workspace's name is never empty"
  keeps the field, marked `aria-invalid="true"`, its description the
  message, which the page shows; typing again removes the mark.
- Ctrl+S in the field: a keydown listener on the element the title is
  mounted in, added before the title, records the order; the calls are
  `["rename LayerIt", "parent"]` and the parent sees the event not
  prevented, so the editor's own Save shortcut runs after the rename and
  saves the new name. The listener on the mount target is the hardest
  case: a handler delegated to that target would run after it.

## Autosave (`autosave.test.ts`, `autosave-handles.test.ts`, `shell.test.ts`)

The storage alone: a snapshot is written once after the delay, the latest
of a burst only (a text given as a function is called once, when due); a
flush writes at once; a discard empties the slot, also after a write has
started; each key has its own slot, which recovers the last text byte for
byte. A failing IndexedDB rejects with `indexeddb_failed`, a failed timed
write once at the next flush or to the error callback; no IndexedDB is
`indexeddb_unavailable`. jsdom has no `requestIdleCallback`, so a due
write is made a task after the delay (the arranger's idle fallback, a zero
timeout); the cases of a failed timed write run that timeout before they
flush, so that the write failing is the timed one. A snapshot with its file's handle recovers it
(a value the browser could store: a plain `{kind: "file", name}` object in
these tests); one whose handle IndexedDB cannot store (a `DataCloneError`:
an object holding a function) is written without it and recovers
`{text, name}` exactly; the autosave of an editor whose workspace has a
handle writes it beside the text. A snapshot with its file's path on the
server and the name of the server's folder it lies in (`{text, name,
path: "work/w.tle.json", folder: "LayerIt"}`) recovers exactly that, and
the autosave of an editor whose workspace has a path, started with the
run's server folder `LayerIt` (`serverFolder`), writes both beside the
text; started without one (`null`), it writes no path. Restored
(Restore answered), a snapshot keeps its path only in a run whose server
folder has its `folder`'s name: `{path: "w.tle.json", folder:
"LayerIt"}` restored with `serverFolder` `LayerIt` gives the session the
path `w.tle.json`; with `Other`, with `null`, and a snapshot with a path
but no `folder` (written before the folder was kept), the path `null`
(Save then asks where, as Save as).

The editor uses the slot `current`. A slot holding more than an empty
workspace is offered with "Restore the unsaved workspace from 2026-10-12
09:05?" (its last entry's time, in UTC), Restore `plain` and Discard the
`danger` button (`shell.test.ts`); Restore opens it unsaved under its
file's name, Discard empties the slot. An empty, saved or untouched
workspace is never offered, and undo back to the saved view empties the
slot, also where the saved view lies further back than the views the store
keeps (a loaded workspace, 70 moves, 70 undos): the store replays that view
as a new object equal to the one saved, so the slot follows the content of
the view, never the object. Hiding the page and unmounting write the pending snapshot at once:
with `setTimeout` faked the delay never passes, so only a write made at
once can fill the slot. No case waits a fixed time for the editor: it is
settled once its recovery read and what it does next are done, and gone
once its last write is.
The editor autosaves only while it holds the Web Lock
`tilie-autosave/current`, says once "Autosave of this workspace is active
elsewhere, so changes here are not autosaved." when it does not, gives back
a lock granted after it went, and writes nothing when it went during its
recovery read. A failing storage is shown once and editing goes on.

**The restore question is settled before anything else opens**
(`autosave-start.test.ts`). The running autosave's `settled` promise
resolves once the restore question is: a slot holding a recoverable
workspace and an `ask` the test holds open leaves `settled` pending (a
flag set by its `then` stays false one task after the question was
asked), and the answer Restore resolves it with the session already
holding the restored view (`toEqual` the slot's view); an empty slot
resolves it without asking (the `ask` called 0 times). The editor's
opening at start (`tilie PATH`) waits for it ("Folders on the page",
item 5).

**A refused Web Lock** (`autosave-start.test.ts`). A Web Locks `request`
that rejects (`new Error("locks refused")`) ends the claim and resolves
`settled`: the autosave
writes nothing (a change and a flush leave the slot `null`), and `post` was
called exactly once, with `["error", "Autosave is not working, so unsaved
changes cannot be recovered: locks refused"]`: the latched failure path, at
level error (a failed storage operation); a second failure would not post
again. Before, a rejected request left the claim pending for ever and
autosave silently never started.

## Autosave during gestures and in idle time (`autosave-gestures.test.ts`)

The autosave stays off the interaction path: a write that falls due waits
for an idle moment of the page, and no write is made while a pointer is
pressed (a drag, a resize, any gesture); hiding the page and unmounting
still write at once. jsdom has no `requestIdleCallback`, so these cases
install one that keeps every requested callback (and its options) until the
test runs them, as a browser does once the page is idle; the clock is
faked. What is counted is exact: snapshots made (the store's `snapshot`,
which only the autosave calls here) and IndexedDB `put`s.

- The storage alone (delay 100 ms): once the delay has passed, the write is
  requested as one idle callback with `{timeout: 2000}`, and the snapshot
  function is called 0 times until that callback runs, then once, and the
  slot holds it. A snapshot scheduled after the delay cancels the requested
  callback and starts the delay again: only the later one is written.
  Held, 30 steps of 100 ms each with every idle callback run make 0
  snapshots; the release requests one idle callback, which writes it once;
  a release with nothing due requests none. A flush writes at once, held
  or not. Without `requestIdleCallback` the write is made after the task in
  which the delay passes (a zero timeout, the arranger's idle fallback), as
  the "Autosave" cases above assert.
- The editor (delay 1000 ms), its slot claimed and a first change written,
  then one change more: a press, 30 moves each followed by 100 ms and the
  idle callbacks (3 s, three times the delay), make 0 snapshots and 0
  puts; the release, a change made at it as the canvas makes its command,
  and 1 s later exactly 1 snapshot and 1 put, the slot holding
  `writeWorkspace` of the store. Two pointers pressed: releasing the first
  writes nothing in 2 s, cancelling the second writes once. A move without
  buttons (a release the page missed) ends the press, so does the window
  losing the focus: once each. Hiding the page during a press makes the
  snapshot at once and writes it. Once the autosave is stopped, a press, a
  change and 2 s make nothing and request no idle callback.

## Attributions and the build (`attributions.test.ts`)

This test builds the production page with source maps, so it runs under
`pnpm test:build`, outside `pnpm test`. The oracles are the source maps and
each bundled package's own files: the attributions name exactly the npm
packages found in the bundle, each with the licence of its `package.json`
and every copyright line of its licence file; the icons and the three fonts
are backed by their licence files, the drawing's two fonts by the schema
package's (DejaVu Sans by `fonts/DejaVuSans-LICENSE`, which holds both of
its copyright lines; Noto Music, OFL-1.1, by `fonts/NotoMusic-LICENSE`,
whose every copyright line, a line starting "Copyright" and a year, the
attribution gives) and the title font (IBM
Plex Mono, vendored in `fonts/`) by its own, whose every copyright line the
attribution gives; the build emits each font once as an asset, each of
the drawing's two fonts once as WOFF2 (`DejaVuSans-*.woff2`,
`NotoMusic-Regular-*.woff2`, which the canvas loads) and once as TrueType
(`DejaVuSans-*.ttf`, `NotoMusic-Regular-*.ttf`, which an export embeds or
packs), the title
font byte-equal to the vendored file (SHA-256 `ba204497…b350`, 49,248
bytes); `THIRD_PARTY_NOTICES.txt` holds every full licence text in order,
the icons and the three fonts last (DejaVu Sans, Noto Music, IBM Plex
Mono). No chunk reaches 500 kB. What a chunk holds is read from its source
map, what the page loads at start from `index.html` (its module script and
its `modulepreload` links): the `yaml` package is bundled once, from one
directory, in the chunk of the schema package, which reads YAML and is
loaded at start; the inspector's YAML codec (`src/inspector/yaml.ts`) is
in a chunk of its own that holds no npm package, and its TOML codec
(`src/inspector/toml.ts`) in a chunk of its own with the TOML library
(`@decimalturn/toml-patch`), which no other chunk holds; neither codec's
chunk is loaded at start. A fixture's generator string occurs in the
shipped files exactly four times, once in each example of the Examples
menu, while no shipped file holds "Fixture Generator", the fixture menu's
`fixture-select` or the test hook's `__tilie`. The development server may read the app
workspace and the resolved schema package.

## The development proxy (`proxy.test.ts`)

`pnpm dev` serves the page from Vite's own origin and proxies `/api` to the
locally running server, which refuses every origin but its own. The test
builds the configuration for `development` with `TILIE_PORT` set to `8123`:
the one proxied path is `/api` and its target is `http://127.0.0.1:8123`.
It then drives the real wiring: the `configure` hook is called with a Node
event emitter standing in for the proxy, and a `proxyReq` event is emitted
with a real Node outgoing message carrying `Authorization: Bearer abc` and
an incoming request whose `Host` is `localhost:5173`, the development page
as the browser addressed it. The development page's own origin, `Origin:
http://localhost:5173`, leaves as `Origin: http://127.0.0.1:8123`, the proxy
target; a foreign one, `Origin: https://example.org`, leaves unchanged, so
that the server still refuses it; a request without an `Origin` leaves
without one. In every case `Authorization` leaves as `Bearer abc`.

## The test hook and the fixture menu (`hook.test.ts`, `fixtures.test.ts`)

`window.__tilie` exists in a test build and goes with the editor. At start
it reports the empty workspace, no selection, `locked()` false and `mode()`
`"scale"`. Its `load` replaces the store with exactly the file's workspace
(`text()` equal byte for byte) and clears the selection; `select` and
`selection` take and give address objects; a refused file throws with the
reader's problem codes and keeps the store. Its `open`,
`done` and `cancel` drive the editing path as the store does, without the
bar's question (`unknown_target` for an unknown target). The fixture menu
offers every fixture there is, and the test proves it against the files on
disk rather than against a list kept beside the code: its options are
exactly, each once, every `*.yaml` below the installed schema package's
`fixtures/<SCHEMA_VERSION>/` outside `drawings/` (the top level, `groups/`
and `bundles/`, `corpus_*` and the minimal twins included) labelled by its
path below that directory without `.yaml` (`bare`, `bare.minimal`,
`groups/corpus_tilia`, `bundles/corpus_tilia`), every warning case of
`fixtures/warnings/<SCHEMA_VERSION>/` as `warnings/<name>`, the table
fixture's manifest (`fixtures/tables/<SCHEMA_VERSION>/tables.tts.yaml`) as
`tables/tables`, the one option carrying a folder of the files served
beside it (named `tables`, the manifest at `tables.tts.yaml` in it), which
serves its MatchClaim table alone (it lists exactly
`["match_claims.parquet"]`; reading `registry.parquet` from it gives
`null`, nothing fetched), and every
end-to-end workspace as `e2e/<name>`; no label
repeats and the list is in code-unit order. For the installed package that
is 218 manifest fixtures (109 and their minimal twins: 54 at the top
level, 19 in `groups/`, 20 in `bundles/`, 4 in `statements/` and 12 in
`flow/`: 2 × (54 + 19 + 20 + 4 + 12) = 218), 19 warning cases, the table
fixture and 5 workspaces, 218 + 19 + 1 + 5 = 243 options, from `bare` (then `bare.minimal`,
`bundles/bundle_arranged_conflict`, its twin, `bundles/bundle_arranged_roots`)
to `with_region.minimal`; no option starts with `drawings/` or `rejections/`,
which hold drawing inputs and outputs and refused manifests. Each option
is an entry of the Examples menu's shape, and Open opens it as the
Examples menu opens an example, through the same routine: every manifest
fixture and every warning case is of kind `manifest`, its text the
fixture's or the warning case's `manifest`, which core's `loadManifest`
accepts, so each option imports (`fixtures.test.ts`, one case per fixture
named by its label, so that a failure names the fixture); every end-to-end
workspace is of kind `workspace`, its text the file's, which the reader
accepts and `createStore` opens (its journal replays to the file's view,
the store holding that very view; `OPEN_TIMEOUT` is 15 s, about three
times the replay of `grid-900`'s 900 adds, 3.7 s alone at a load average
of 23 and past 5 s in the whole project's run); 218 + 19 + 1 = 238 entries of kind `manifest` and 5 of kind
`workspace`. A
manifest fixture is imported, never replacing the workspace and asking
nothing, even with unsaved changes: chosen on a workspace holding one
block (`bare` as `0000000000`), it adds one `add` of core's
`importedManifest` of the fixture's manifest (`groups/group_number_types`,
`bundles/bundle_mixed`), placed as Import manifest… places a file, the new
block selected; the
workspace then holds exactly two blocks, the first one equal to itself
before (its manifest and place), no question was asked and the journal
grew by exactly that one `add`. A warning case is imported the same way,
and its warnings surface as for Import manifest…: the block's manifest
keeps the unknown key, so core's `unknownKeys` of it, what the Manifest
tab lists, is the case's `unknown_keys` (`warnings/timeline_class`:
`[{key: "class", path: ["timelines", 0]}]`). Delete on the canvas removes
a selected timeline of an imported block as one `remove`. An end-to-end
workspace replaces the open one only after the one question on unsaved
changes: with unsaved changes, Cancel keeps the store, Discard opens the
file as the workspace, its view and journal the file's, under
`untitled.tle.json` without "• "; without unsaved changes it opens at once
(`e2e/small`) and clears the selection.

Its `bands` maps each band record of a block's drawing into client pixels
through the drawing's `<svg>` rectangle: the rectangle's offset plus the
drawing's value times the rectangle's size over the drawing's. Each band
is reported with its address `{id: T, facet}`, its timeline and facet. A
hand-made drawing of 400 × 200 (the block, a card and three bands, the line
at 30.5) in a
rectangle at (100, 50) of 800 × 400 puts the line at 111, and partly off
screen is computed alike; on two real blocks (`map` and
`map_child_band_order`) the values are the arranger's drawing mapped the
same way, each band with its level and element count as "A selected
band" derives them (`phrase`'s conversion maps band 2 elements: its own
`ticks` and the `tempo` it inherits). A block whose drawing is not on the page
cannot be placed, and an unknown block throws a `RangeError`. Its `boxes`
lists a block's container records as the drawing has them (kind, address,
place key, holder, displayed), in box order: for `map` the block `{}`, the
card `{id: "melody", part: ["card"]}`, the bands `children`,
`conversion_maps`, `markers` of `melody` and `conversion_maps` of `phrase`;
an unknown block throws the same `RangeError`.

The canvas draws flow control by the user's reading (the user's belief
where recorded, else the block's belief filter; TimeToShare's drawing
specification, section 1), which the editor gives the canvas's pane: on
`flow/repairs`, whose `jump_1` an actor other than the default user
believes `false`, the default user holds no belief in it and the default
filter keeps `undecided`, so its rendered symbol carries no `opacity`,
while the same block drawn without a reading (`drawingOf` without a pane)
fades it to 0.35.

## Embedding (`embed.test.ts`)

`mount` is proven against a host page. The host stays untouched: its body
margin, title, address and history length are unchanged, no request is
made and no IndexedDB opened (no `server` and no `storage` given),
`localStorage` stays empty, there is no test hook, no fixture menu, no Examples menu (the
header's menus are File and Edit) and no level-1 heading, and About,
pressed afterwards (it is loaded when first opened, so the host's page
holds no About pane before), says "no server". `text()` gives back the given `workspace` byte for
byte. `onchange` reports `{fileName: "untitled.tle.json", dirty: false}`
for it and exactly one `{…, dirty: true}` after a Delete on the canvas.
Unsaved means a view other in content than the one opened, not another
object: the store keeps only the views near its current one and replays
the others, so after 70 ArrowRight moves of `A` on the canvas, 69 Ctrl+Z
report `dirty: true` and the 70th, back at the opened content though
another object, `dirty: false`.
Ctrl+S on a host input or the body is not prevented; on the canvas it is.
Two editors on one page share no id, and a `select` of `[{block: A}]` in
one leaves the other's `selection` empty and reaches only the first's
`onselect`, with `[{block: A}]`. `select` reads each address at the
boundary (core's `readAddress`): of `[{block: A}, {block: A, facet:
"markers"}, {block: "B"}]` it selects `[{block: A}]` alone, and one message
says "Some addresses could not be selected." with the two `invalid_address`
problems at `/addresses/1` and `/addresses/2`, in that order. `load`
of a refused text returns its problem codes and leaves `text()` as it was;
so does a workspace whose journal does not reproduce its view
(`journal_mismatch` at the block no entry adds). Mounting on an element
that holds an editor or anything else throws. With `shortcuts: "window"`
the body's Ctrl+S is the editor's until `destroy()`, which empties the
element, removes every window listener the editor added (counted per event
type) and lets the element take an editor again; with `storage` given, it
writes the pending autosave before it unmounts.

## The manifest as text (`inspector-text.test.ts`, `inspector-codecs.test.ts`, `Inspector-load.test.ts`)

The Manifest panel shows the selected block's manifest as YAML (first, and
the format shown until another is chosen), JSON or TOML and writes an edited text back as one `set` of the block's
`manifest`. A text written fresh is the manifest file's text, every ID
`#id` and the full `@context` (the format's terms and every prefix the
statements use) added where the manifest leaves core, as Export adds them,
under the block's Include styling and Minimal: JSON is
TimeToShare's pretty JSON and YAML its canonical YAML (`dumps` with
`"json"` and `"yaml"`), so with a block's manifest file in that
serialization the shown text equals what Export writes. The oracles are the
fixtures (their bytes), TimeToShare's `dumps` (a canonical text that sorts
keys, so only a changed value fails a comparison) and the store (what it
accepts and refuses).

1. **Every manifest round-trips through every format, byte for byte.**
   Each manifest fixture of the installed schema version (the 54 of the
   top level, the 19 of `groups/`, the 20 of `bundles/` and the 12 of
   `flow/`, whose jumps with their destinations, `ends`, element
   provenance, FlowMaps and virtual timelines so pass through YAML, JSON
   and TOML unchanged; a minimal twin reads back as its complete fixture,
   a case already) is written in each format and read back, and `dumps` of
   the value read equals the fixture's bytes; the YAML text written is the
   fixture's bytes themselves.
2. **Numbers stay exact.** Through `set`, an integer length of
   9007199254740993 ticks (2^53 + 1), a float of 12.500000000000002 seconds
   and an integral float of 1e16 seconds survive all three formats as
   exactly `9007199254740993n`, `12.500000000000002` and a `JsonFloat` of
   `1e16`; the YAML text carries `length: 9007199254740993` and
   `length: 10000000000000000.0`.
3. **TOML's missing null follows the schema.** A key whose value is null
   is left out exactly when the schema requires it and admits null or gives
   it the default null, and reading puts it back; the walk over the
   schema's definitions lists exactly the `name` of the manifest, a group,
   a measure map, a region, a FlowMap and a virtual timeline; a timeline's
   `length`, `name`; a flow-control element's `label`, `name`; the `label`
   of a jump's destination; `name`, `source_unit`,
   `target_unit` of `MapBase`, the base every conversion map type takes
   through its `allOf`, which the walk along a value follows; statements
   and provenance have no nullable member. A manifest of
   two roots (one of unknown length, one holding a `LinearMap` whose
   `target_unit` is null), a group and a measure map has its TOML text
   pinned whole, written from the manifest as core holds it (IDs bare, no
   `@context`: core holds none of the format's terms, and the manifest
   declares no prefix of its own), and reads back with all seven nulls. A measure-map row with
   `nominal_length: null` (optional, no default null) is refused
   `not_representable` at its path, "TOML has no null, and the schema
   neither requires this member nor defaults it to null", and goes through
   JSON and YAML; a TOML text without a required key (`bare` without its
   `id`) is the store's to refuse (`schema_violation` at
   `["timelines", 0]`).
4. **Apply dispatches exactly one `set`, or none.** A changed text adds one
   journal entry, the `set` of the block's `manifest` to the value read. A
   text whose complete form is the stored manifest (compared by `dumps`)
   dispatches nothing and is no refusal: the store refuses a `set` that
   changes nothing (`invalid_value`, "the command changes nothing", at
   `['{"block":"0000000000"}', "manifest"]`, the target's `addressKey`
   first), so the comparison is the inspector's.
5. **A refusal points into the text.** The store's path loses its
   `[<block>, "manifest"]` prefix and is shown as a JSON pointer:
   `"locked": "yes"` is `schema_violation` at `/timelines/0/locked`,
   `"unit": "parsecs"` `schema_violation` at `/timelines/0/unit`; the message
   is TimeToShare's: the tests read it from the validator at test time
   (`validatorDetail`) and never state its wording, so a change of the
   validator's phrasing breaks no test here. A syntax error carries the
   reader's 1-based line and column: JSON `"locked": ,` at 110:17 (after
   `@context`, the default timestamps' `graphical` and `resources`, which
   sort first), YAML `locked: [false` at 94:5 (the line after the
   unclosed sequence, after `@context`, `graphical` and `resources`).
   Schema 0.2.0's resources, MatchStamps and beliefs moved both by the
   lines they add before the timeline: `resources: []`, `graphical`'s
   `matchstamps: []`, each default timestamp's `matchstamp: false`, and the
   context's belief terms in place of the status terms (five lines more
   in pretty JSON, four in YAML); its `groupstamp` key, written `false` on
   each of the two default timestamps, moves both by two lines more, and
   `graphical`'s `elisions: []` by one more.
   TOML `locked = ` at 17:1 (the line after the missing value; the
   top-level keys, `resources = []` among them, `[meta]` and the
   timeline's keys before it,
   `graphical`'s tables and then `@context`'s after the timelines). YAML is read by TimeToShare's `parseYaml`, the
   reader Import uses, so the panel refuses what Import refuses:
   `a: &x 1\nb: *x\n` is refused by Import (`invalid_yaml`) and by Apply
   (`syntax_error` at 1:4, the anchor's `&`) with one message, "an anchor
   at line 1, column 4 of the YAML text". No refusal adds a journal entry.
6. **Comments survive.** In each of the four modes, a YAML or TOML text
   with a comment line and an inline comment that renames the timeline,
   applied, adds one journal entry and is exactly the typed text: the store
   holds the value the text states (the same `dumps`), so nothing in the
   text changes. After the store renames the timeline again, the text
   followed in the same mode is the TOML text with the new name, and the
   YAML text with the new name in the `yaml` library's layout, both
   comments in place. A YAML text whose value changes is written from its
   patched document: with a comment, in the library's layout, which
   differs from canonical YAML in one way, a mapping in a sequence begins
   on its dash's line (`  - children: []` where canonical YAML writes `  -`
   and the key on the next line); without one, as canonical YAML. So with
   `regions: []` deleted from the timeline of a commented text, Apply
   stores the completed manifest and shows the typed text in the library's
   layout with `regions: []` appended after the timeline's last key,
   `unit`; without the comment it shows the canonical YAML of the stored
   manifest.
7. **The four modes.** A text is complete or minimal, with or without the
   styling (`graphical`). With `bare` styled by one `style` command, each
   mode's JSON text is pinned whole: the fixture `bare.yaml` or
   `bare.minimal.yaml` with its `@context` (the full context a file
   writes; `bare` declares no prefix of its own, so it is the format's
   terms), whose `graphical` holds its root's default timestamps, without
   that `graphical`, or with the rule added to its `rules`. In each mode
   the JSON and the YAML text are exactly what Export writes of the block
   (`saveManifest` with that mode's `minimal` and `styling` and the
   serialization `"json"` or `"yaml"`). In every mode
   and format an applied edit stores the complete manifest with that edit
   (the styling kept when the text leaves it out) and shows the text
   written from it; the shown text, its JSON reflowed or with keys
   reversed, or a minimal text spelling a default, applies nothing; a typed
   colour replaces the styling; without the styling a typed `graphical` is
   refused `hidden_member` at `["graphical"]`, "the styling is excluded;
   check Include styling to edit graphical".
8. **The codecs load on demand, once, and a failure is shown.** The formats
   are listed YAML, JSON, TOML. In a fresh
   module graph JSON is loaded and YAML and TOML are not; writing YAML
   before loading throws "the yaml codec is not loaded; await loadCodec";
   two concurrent loads of YAML give one codec; then TOML loads. With
   TOML's import failing, choosing TOML shows one alert, exactly `TOML
   could not be loaded (<reason>).`, and no text area; choosing JSON again
   shows the JSON text and no alert.
9. **The text writes IDs `#id`; the store holds them bare.** The text is
   a manifest file's, so every ID and reference in it is written `#id`
   (item 1 shows the fixtures' bytes, written so); the store holds them
   bare. With `bare` in block A: its JSON text with the root renamed
   `Renamed` applies, and the store's root is `{id: "bare", name:
   "Renamed", …}`; the text with the root's `id` written `bare` (no `#`) is
   refused `schema_violation` at `/timelines/0/id` and adds no journal
   entry; a text whose `graphical.order` gives `#bare` a band order whose
   first word is `x` is refused by the store at its bare key and shown at
   the text's, `/graphical/order/#bare/0`.

**The text state.** The panel's text outlives the panel, so its rules are
proven on the state alone, then through the component ("The tabs and
panels"):

- a new text state is in YAML and shows the block's canonical YAML;
- a clean text shows the selected block's manifest, another block's when
  the selection changes, nothing without a block (these rules are proven
  in JSON, chosen first);
- an edited text is never replaced: a change of its manifest or of the
  selection marks it stale, and Apply writes it to the block it was written
  for, after which it shows the stored manifest, clean and not stale;
- a text typed back to the shown text follows at once (the newer manifest,
  not stale);
- a refused Apply's problems go with the refused text once it is typed
  back; a problem of writing the manifest (the `nominal_length` null in
  TOML) stays while that manifest is shown, the text area empty;
- Revert shows the selected block's stored manifest, or nothing;
- a change of format or option writes the text again.

**The options are the block's.** Include styling and Minimal show how the
selected block's manifest is written to a file, the workspace's setting
(`manifestFileOf`), and a change of either is `configure` of that block's
entry, journalling nothing. With `bare` in block A and `styled__score` in
block B, no entry stated: both boxes are checked (a new manifest is minimal
and styled) and the text is the minimal, styled one. Unchecking Minimal on
A gives A's entry exactly `{minimal: false, styling: true, serialization:
"yaml"}`, leaves the journal as it was, shows the complete text and makes
the workspace unsaved; selecting B shows both boxes checked again, and A
again Minimal unchecked. The entry survives a save and an open of the
workspace file.

## The selection in the manifest's text (`inspector-text-place.test.ts`)

While the Manifest tab is shown, the lines of its text holding the
selected elements are marked, and a new selection scrolls the text to the
first of them. Two facts prove it: the place found is where the element
stands in the manifest file, and the text marks and scrolls to exactly
those lines. The first oracle is the manifest value itself (core's
`resolvedPath`, its own test proving that the value at the path is the
element addressed): the lines found, cut out of the text, read back as
that value; the text is the one the tab shows, the fixture's manifest
written in the minimal form with the styling (block `0000000000`).

1. **Where the selection lies** (`selectionPaths`), in the file form. On
   `flow/repairs`: `{id: "jump_1"}` lies at `["timelines", 0,
   "flow_control", 2]`, and so does its label `{id: "jump_1", part:
   ["label"]}` (a part lies where its element does, once); the flow
   control band of `score` at `["timelines", 0, "flow_control"]`;
   `jump_2` selected with `jump_target_1`, as choosing its one
   destination selects them, at that destination, `["timelines", 0,
   "flow_control", 3, "targets", 0]`, then at `jump_target_1`'s place
   `["timelines", 0, "flow_control", 1]`; `jump_1` with `barline_1`, which
   no destination leads to, at both elements' places in selection order;
   nothing selected, nowhere.
2. **JSON and YAML** (`locateText`). For each of the places `["name"]`,
   `["timelines", 0]`, every element of `score`'s `flow_control` (indexes
   0 to 3), `["timelines", 0, "flow_control"]` and `jump_2`'s destination
   `[…, 3, "targets", 0]`: the lines found, cut out of the text, read back
   as the value at that place. In JSON a member's lines (a key) hold
   `"key": value`, an item's lines the value, each followed by a comma
   unless last; wrapped in braces where a member, its comma dropped, they
   parse to `{key: value}` or to the value. In YAML a member's lines hold
   `key: value`, an item's begin with its dash; out-dented, they parse to
   `{key: value}` or to `[value]`. Exact on the fixture's texts as written
   (each checked by reading the text): YAML `jump_1` lines 85 to 101 and
   the destination 117 to 120; JSON `jump_1` 106 to 129 and the
   destination 149 to 153.
3. **TOML.** The writer puts every table in a section of its own, but a
   list of tables holding lists (a timeline's `flow_control`) is written
   inline on its key's line, so a place inside a value is that key's
   line: on `flow/repairs` every element of `score`'s `flow_control` lies
   on line 8, `flow_control = [ { …`, and `["timelines", 0]` from its
   header `[[timelines]]` (line 7) to its last key (line 12). On
   `flow/sonata_exposition`, `["flow_maps", 1]` lies from the second
   `[[flow_maps]]` header to the line before the blank line ahead of the
   next header, holding `id = "#flow_map_2"`. A text typed with sections
   (`[[timelines]]`, `[[timelines.flow_control]]`,
   `[[timelines.flow_control.targets]]`, a second `[[timelines]]` with its
   own `[[timelines.flow_control]]`, a key whose array spans three lines):
   the second element of the first timeline lies from its header through
   its destination's section; the first element of the second timeline
   under the second timeline's header (a header names the last element of
   every list of tables it passes through); the multi-line key its three
   lines.
4. **No place.** `[]` (the whole manifest), a key the text lacks
   (`["graphical"]`, with the styling left out) and a text that is not of
   its format have no lines in any format.
5. **The tab marks and scrolls** (`Inspector`, `scrollTopFor`). With
   `jump_1` selected, the Manifest tab in YAML shows one mark, its
   `data-first` and `data-last` the lines `locateText` gives (85, 101);
   the text, whose rows are 20 px (its scroll height stubbed to 20 px a
   row), is scrolled to `(85 − 2) × 20` = 1660, one line above the first
   left in view. Selecting `barline_1` (lines 62 to 69) moves the mark and
   scrolls to 1200; choosing JSON marks 75 to 85 and scrolls to 1460. An
   unapplied edit shows no mark. `scrollTopFor` never scrolls above the
   top: line 1 and line 2 give 0.

## The Properties form (`inspector-properties.test.ts`, `inspector-bands.test.ts`, `inspector-fields.test.ts`)

The form edits the geometry of what is selected, never the block's when
something inside it is. A selected container has a role: the **block**
(its placement), an **item** (a frame, or a card the block holds: its
place in the block) or a **held** card (a card a frame holds: its frame's
shared scale and length, its own spacing, margin and size). Each edited container
carries its selected address and its place key (`null` for the block,
`{item: G}` for a frame, `{item: T}` for a card the block holds, `{item:
G, member: T}` for a card a frame holds). The form is right when
for each role it names exactly the selected containers, shows their values
as the drawing records them (stated, else drawn), offers what the level
edits, and dispatches exactly the arranger's command.

The workspace is the end-to-end `bundles` workspace, block `bmixed0000`
("Mixed", length 400, scale 1, nothing in `places`; `group_1` holding
`performance` and `score`, `group_2` holding `excerpt` and `page`; the
ungrouped root `annotations`; `recording`, drawn only as `excerpt`'s
ancestor, has no card).

1. **Roles.** The block `{block}` names itself, "Block properties", `{x:
   0, y: 0, scale: 1, length: 400, spacing: 8, margin: 0, width: null,
   height: null}`.
   `group_1` and its title `{id: "group_1", part: ["name"]}` name the
   frame, "Frame properties", with its record's values (its spacing the
   frame's default 8). `annotations` and its card `{id: "annotations",
   part: ["card"]}` name the card the block holds, "Card properties". The
   cards of `score` and `excerpt` (`{id: T, part: ["card"]}`, each drawn
   once) name cards their frames hold, "Card properties", with their
   frame's scale and length and their own spacing and size. Two frames are
   edited together in selection order; a frame with a card the block holds
   is "Frame and card properties"; two addresses of one card are one card.
   None for no selection, mixed roles, the block with a frame, the title,
   `recording`, a map (`cmap_1`), or two blocks.
2. **Stated values win**, and a held card's spacing is its own: after
   stating `group_1` `{length: 300, scale: 1.5, spacing: 2}` and `score`
   `{width: 650, spacing: 1.25}`, the frame shows 300, 1.5, 2 and the card
   1.5, 300, 650, 1.25.
3. **During a gesture the values are the gesture's drawing's**: with a
   placement whose drawing states `group_1` `{length: 460}`, the frame and
   its held card show that record (length 460, its width); a placement's
   `x` is the block's. A gesture on another block, or none, leaves the stored
   values.
4. **Fields per role and level** are the arranger's field table, in
   core's place order: the block and an item offer `x`, `y`, `length`,
   `scale`, `spacing`, `margin`, `width`, `height`; a held card `length`,
   `scale` (labelled "group length", "group scale"), `spacing`, `margin`,
   `width`, `height`.
   The size is the container's: `width` and `height` are labelled
   "container width" and "container height" in every role.
   Withheld, and disabled in the form: the block's `length`, `scale`,
   `spacing`, `margin` in a group or timeline editor (the store refuses them there,
   `side_effect`); an item's `x`, `y` everywhere but the bundle editor;
   nothing of a held card.
5. **One edit, the arranger's command.** For the block's `x`, a frame's
   `length`, a held card's `scale`, and its `spacing` and `length` in the
   group editor, two frames, two held cards' `width` in the timeline editor
   and a frame's `scale` in the bundle editor, the command built from the
   typed text equals the arranger's edit of the same addresses, property,
   value and level; so does a frame's `margin` 12 in the bundle editor,
   which states `{group_1: {margin: 12}}` and the drawn position of every
   other item. An emptied `width` sends `null`; a value every selected
   container stores already (`650.0` for a stated 650, the block's `400`)
   gives no command. Text that is no decimal number is refused before
   dispatch, `invalid_value` at `[<first address's key>, property]`
   (`'{"block":"bmixed0000","id":"group_1"}'` for `group_1`): an empty
   `length` or `spacing` ("… needs a number"), `abc`, `0x10` ("… is not a
   number"). A step is the arranger's edit with the step applied to each
   container's own value. A size below its minimum is item 7's.
6. **Numbers a field shows and steps.** A step adds or subtracts 1 for `x`,
   `y`, `length`, `spacing` (a gap in canvas units), `margin`, `width`, `height` and
   0.1 for `scale`,
   rounded to the decimals of value and step: 10.123 + 1 is 11.123, 1 − 0.1
   is 0.9, 0.9 − 0.1 is 0.8, 0.7 + 0.1 is 0.8, 1e-7 + 0.1 is 0.1000001,
   −0.05 + 0.1 is 0.05, an empty value + 1 is 1. A field shows at most two
   decimals as `toFixed(2)` rounds the double: 12.5, 12.34 (12.3449), 7,
   10.12, 3 (2.999), 478.58 (478.5771484375), 1.5 (1.49951171875), 0.13
   (0.125), 1 (1.005, whose double lies below the half), 0 (−0.001), and
   empty for null. Decimal text only: `12.5`, ` 300.0 `, `-.5`, `1e3`, `+7`
   read; `0x10`, `Infinity`, `1e400`, `abc` and the empty text do not.

7. **A size at or below its minimum** (`inspector-fields.test.ts`). A
   container's minimum `width` or `height` is its content's own extent:
   what its drawing records when nothing states that size. The oracle is
   the stored drawing of `bmixed0000`, which states no size anywhere, so
   the drawn sizes are the minimums: the block's height is the drawing's
   height, `group_1`'s and `group_2`'s width and height their frame
   records'. Each container is held to its own minimum, never to another
   selected container's. The block, whose unstated size the field shows as
   "auto", is given its minimum as a number: `1` for its `height` is one
   command equal to the arranger's edit of the block to that minimum. A
   frame or a card states no size at or below its minimum, as the Box
   gesture leaves it, and is drawn at the minimum: with `group_1` first
   stated 10 above its minimum, `1` for its `height` (and, alike, its
   `width`) is one command equal to the arranger's edit of `group_1` to
   `null`, and the field then shows the drawn value, the minimum; on the
   frame stating no size, `1` dispatches nothing. A value below a minimum
   posts to the message bar, as information, exactly `To decrease the
   height below <m> px, decrease the size of the contained elements
   first.` (`width` for the
   width), `<m>` the largest minimum a typed value fell below, as a field
   shows it (at most two decimals). With `group_1` and `group_2` selected,
   their minimum heights `a < b`, the height `a + 1` (one more than the
   smaller minimum, below the larger) is one command: the arranger's edit
   of both frames to `a + 1`, less the change of the frame whose minimum is
   `b` (it states no height already); the notice names `b`. Each commit
   below a minimum posts it once (a second `1` on the frame, which
   dispatches nothing, posts it again); a size above every minimum, a size
   equal to a frame's minimum, an empty one, or typing posts nothing.
8. **The name field** (`inspector-fields.test.ts`). The tab's first field
   is a text field "Name". With nothing selected it is the workspace's name
   at the top level (`untitled` for this workspace, its target the
   workspace `{}`, never empty) and, in an editor, the edited element's:
   the name of what the editor's opening selects, read through core's
   resolver (the group editor of `group_1` gives `Performance`, target
   `{block, id: "group_1"}`; the bundle editor the manifest's `Mixed`; every
   edited element has the schema's nullable `name`, so a null one shows an
   empty field). For one inspected thing its name
   where the schema gives it one, read through core's resolver, a part
   standing for its element: the block and its title the manifest's
   (`Mixed`, target the block `{block}`), `group_1` (`Performance`),
   `score`, its card and its start the timeline's (`Score`, target `{block,
   id: "score"}`), the conversion map `cmap_4` of `page` (empty, its name
   null; target `{block, id: "cmap_4"}`), the jump `jump_1`
   likewise (every flow-control element has the schema's nullable `name`),
   and a measure map `bars` added to the block (empty; target `{block, id:
   "bars"}`). In the MatchStamps store (see "Words"): `matchstamp_1` its
   name "Bar 2, downbeat (take 1)", target `{block, id: "matchstamp_1"}`,
   not nullable (the schema requires a MatchStamp's name); the match
   timestamp `timestamp_3` "Take 2, bar 2", nullable (a match timestamp's
   name is optional), and the ordinary `timestamp_4` "origin", not
   nullable; no field for the alignment anchor `anchor_1`. Emptying
   `timestamp_3`'s field gives `{name: null}`, which the store applies in
   one entry, leaving `timestamp_3` without a `name` member; emptying
   `matchstamp_1`'s gives `{name: ""}`. No field for a band or two things, in one
   block or in two; mounted, two blocks selected show no field and the
   geometry hint. The command: a text equal to the stored name is none; an
   empty text unstates a nullable name (`{name: null}`) and is sent as
   `""` for the workspace, which the store refuses. Mounted, `Op. 35` and
   Enter rename the manifest in one entry; `Eroica` and blur rename the
   workspace; an emptied workspace name keeps the draft, marks the field
   `aria-invalid` and shows the store's message `a name is a non-empty
   string`; Escape drops both. Mounted in the group editor of `group_1`
   with nothing selected, the field shows `Performance`, and `Duo` with
   Enter renames the group in one entry of the editor's session.
9. **The Locked checkbox** (`inspector-fields.test.ts`). Right of the
   container height, in the row of the container size, a disabled
   checkbox labelled "Locked" shows the stored `locked` of the inspected
   timelines: present only when every inspected thing is a timeline, its
   card or a part of one. The card of `excerpt` (locked) checked, the card
   of `score` unchecked, both together indeterminate; `recording`, drawn in no card,
   shows it after the geometry hint; the block, `group_1` and a band show
   none. It never dispatches: a click leaves the journal as it is.
10. **No elision control.** The Properties panel holds none of the
    elisions' blocks: mounted for the card of `excerpt` in
    `group_elided_inside`, a group member in `bundle_elisions_stored` and
    a selected elision, no element of the Elisions tab's test IDs
    (`elisions`, `group-elisions`, `elision-form`) is rendered; they live
    in the Elisions tab alone ("The Elisions tab" below,
    `inspector-elision.test.ts`).

Mounted, the form shows each role's fields with those values and states;
`300` and Enter on a frame's `length` add one entry, exactly the arranger's
command, the block's own length staying 400; Enter on the value just
stored (`300`, then `300.0`) dispatches nothing. A refusal (`0` for the
block's `scale`) keeps the draft, marks the field `aria-invalid` and shows
the store's message beside it; Escape drops both; an emptied `scale` shows
"scale needs a number". A draft shows only for the containers and the
manifest it was typed for. Two frames of different lengths show an empty
field with the placeholder "mixed", and ArrowUp dispatches the arranger's
step. Mixed roles show only "Select a block, a frame or a card to edit its
geometry."; the title shows its manifest's name field, then that hint.

**A selected band** (`inspector-bands.test.ts`). A band alone shows three
read-only rows instead of a form, read from the band's record in the
drawing shown: "Band" its facet's word, "Level" signed (a negative level
with U+2212 MINUS SIGN), "Elements" its count; the store holds `map` and
`map_child_band_order` (each `melody`, 8 quarters, its map `tempo`, and
its child `phrase`, offset 2, 4 long, its map `ticks`; `phrase`'s band
order puts its conversion maps band below its line in the second): Conversion
maps of `melody` level 1, 1 element; Children of `melody` 2, 1; Markers
of `melody` −1, 4 (the wedge and coordinate label of `origin` and of
`length`); Conversion maps of `phrase` 1 in `map` and −1 in
`map_child_band_order`, 2 elements each, its own `ticks` and the
`tempo` it inherits over its whole span (`[max(0, −2), min(4, 8 − 2)] =
[0, 4]`, drawing.md section 6.4, Conversion maps). No rows for no selection, a block, a map, a card,
a band the drawing does not record, two bands, a band with a card, or a
block the workspace does not hold. A gesture's drawing is read: with three
band records written for the test the rows are Markers 1 3, Regions −2 4,
Flow control −12 1. The form leaves bands out: a band with the card gives
the card's geometry exactly, with the block the block's; the band's block
is the selected block, and a second block makes none. In the component the
band's panel holds one description list and nothing that edits but the
band list of its timeline ("The band list" below: every input
lies in it but its timeline's Line thickness field, "A timeline's line
thickness" below), and the Manifest tab shows the block's text; with the card
the form is exactly the card's, without the card's name field and Locked
checkbox (two things are inspected, one of them no timeline), the Line
thickness field after it; two bands
show the geometry hint and the band list. A band is addressed `{block, id: T, facet}`, so a facet word is no
reserved ID; an ID is unique across the manifest: the map `tempo` renamed
`phrase` in the text is refused, listed as `schema_violation` `'phrase' is
not unique in the manifest, first at #/timelines/0/conversion_maps/0/id`
at `/timelines/0/children/0/id`, the text and the journal kept. Below
the rows a band shows its display controls ("Display controls" below): the
flow control band of `score` in `flow/sections`, with the manifest's rule
showing every arc, the key Display beside Arcs (pressed) and Symbols, and
Labels beside Name, ID and Label, a press journaling one `style`; a
markers band none.

**A selected ancestor card** (`ancestorCardRows`, `inspector-bands.test.ts`).
An ancestor card (TimeToShare's `docs/drawing.md`, section 8.8) is laid
out at its frame's length with the card spacing 4 and the card margin 0,
and drawn at its frame's place and scale (the first group's for a root
drawn once); `places` states nothing of it (Nothing else). So no `set`
can resize it on its own: selected, it shows read-only rows, never the
form and never the hint, and the arranger offers it no resize mode (the
arranger's README, "Ancestor cards"). The rows are "Scale" (its frame's),
"Spacing" 4, "Margin" 0, "Container width" and "Container height" (its
drawn size over that scale, the item coordinates a card's size is shown
in, two decimals as every field) and "Drawn behind", the number of frames
it lies behind, followed by the note "An ancestor
card's size follows its frame and the block's scale. The manifest stores
nothing of it, so it is not resized on its own." Its only number field is the line thickness of the timeline it names ("A timeline's line thickness"). The store holds
`groups/group_parent_both`, whose worked example in section 8.8 writes
`piece`'s card behind `group_1`'s frame 1013.0391 wide and 63.3789 high
at the length 400 and scale 1:

1. `{id: "piece", part: ["card"]}`, `{id: "piece"}`, and both together
   show `Scale 1`, `Spacing 4`, `Margin 0`, `Container width 1013.04`,
   `Container height 63.38`, `Drawn behind 1`; the form's geometry is none
   for each.
2. After stating `group_1`'s place `{scale: 1.5}`, the card is drawn 1.5
   times larger and the rows show `Scale 1.5` and the same width and
   height, 1013.04 and 63.38.
3. None for `middle`'s card (a card its frame holds, which has the form),
   for `piece`'s card with `group_1` selected too, and for `group_1`.
4. Mounted with `piece`'s card selected, the Properties tab shows the six
   rows (`data-testid="ancestor-card-rows"`) and the note, no number
   field, and not "Select a block, a frame or a card to edit its
   geometry."
5. A root behind several frames. In `bundles/bundle_arranged_roots`
   `session` hangs under `group_1` and `group_3`. One under another it is
   drawn once, one card behind both frames (its `groups` `[group_1,
   group_3]`), 981.9196 wide at scale 1 and 312.92 high, from its own top
   (below the line of `score`'s card, drawn once behind the same groups
   and higher) to below the lower frame it spans (the layout's tests prove
   the span); side by side once
   behind both, 1873.4233 wide and 83.9531 high. Its card shows `Scale 1`,
   `Spacing 4`, `Margin 0`, `Container width 981.92`, `Container height
   312.92`, `Drawn behind 2` one under another, and the same with `1873.42`
   and `83.95` side by side. After stating `group_3`'s place `{scale: 1.5}`
   one under another, the one card's rows stand at `group_1`'s scale 1,
   its height grown with the larger frame it spans to 429.39, and "Drawn
   behind" reads `2`. None for
   `session`'s card with `score`'s card or with `group_1` selected too.

**A selected region** (`regionRows`, `inspector-bands.test.ts`). A region
alone, itself or by its label, shows three read-only rows instead of the
geometry hint, on its timeline's axis in pretty text: "Start", "End" and
"Length", the end less the start, exact in the axis's number type. In
`flow/sonata_exposition`, `region_2` (12 to 16 quarters) gives `12 ♩`,
`16 ♩`, `4 ♩`, its label `{id: "region_2", part: ["label"]}` the same;
no rows for two regions, a region with its timeline, or a flow-control
element. Mounted, the region's name field (`B`) stands above the rows
`[data-testid="region-rows"]`, no geometry hint and no other input.

**A selected chunk** (`chunkRows`, `inspector-bands.test.ts`). A chunk of
a virtual or switched card (TimeToShare's drawing specification, section
8.10), itself or by its label, leader or boundary, shows read-only rows
instead of the geometry hint, read from its FlowMap as core resolves it:
"Entry", its index plus 1 of the FlowMap's entries (as the Journal counts
chunks); "FlowMap", its name, else its ID; "Source", core's words of what
the entry names, capitalised ("Gap" for a gap); "Written", the stretch it
plays on the FlowMap's root's axis, and "Played", its stretch on the
played axis, each `start – end` (U+2013) in pretty text; "Occurrence",
which of the entries naming that source it is. Answer 2 (a) of the
design: the sources are turned on per band, so a chunk offers no switch.
On `flow/virtual_cards` with `allegro_default` placed (its FlowMap
`default`, no name, A B A C), chunk 2 by its label `{id:
"allegro_default", part: [2, "label"]}` gives Entry `3 of 4`, FlowMap
`default`, Source `Region 'A'`, Written `0 ♩ – 476 1/2 ♩` (A is [0,
953/2)), Played `500 ♩ – 976 1/2 ♩` (after A and B, 953/2 + 47/2 = 500,
to 500 + 953/2), Occurrence `2 of 2`; the chunk itself `{part: [2]}` and
its boundary `[2, "start"]` the same, both together the same; chunk 1 by
its label Entry `2 of 4`, Source `Region 'B'`, Written `476 1/2 ♩ – 500 ♩`,
Played the same, Occurrence `1 of 1`. No rows for chunks 1 and 2 together,
a chunk with its virtual timeline, the virtual timeline alone or a band of
a chunk's window. Mounted, the chunk's label selected, the rows
`[data-testid="chunk-rows"]` stand there, no geometry hint.

**A selected virtual timeline** (`virtualDeletionOf`,
`inspector-bands.test.ts`). Delete on the canvas hides a virtual card
(the arranger's README, Deleting); deleting the virtual timeline is the
Properties tab's. In `flow/virtual_cards` with `allegro_default` placed
by one `set` of its place, the virtual timeline alone, by its address
`{id: "allegro_default"}` or by its card `{id: "allegro_default", part:
["card"]}`, gives `{type: "remove", targets: [{block: A, id:
"allegro_default"}]}`; none for both virtual timelines, a virtual
timeline with `allegro`, a chunk `{id: "allegro_default", facet:
"regions", part: [0]}`, the FlowMap `default` or `allegro`. Mounted with
the card selected, the tab shows one button "Delete virtual timeline"; a
press journals exactly that command, after which the manifest holds no
`allegro_default`, its place is gone, and the FlowMap `default` and the
two other virtual timelines stay. `allegro` selected shows no such
button.

**The deletion dialog** (`askDeletion`, `inspector-bands.test.ts`). A
deletion that also deletes virtual timelines (the arranger's
`deleteQuestion`, its README, Deleting) is answered in the editor's
confirm dialog, on the canvas (the canvas's `confirmDelete`) and for
"Delete virtual timeline" alike. The rule: the question's text is asked
as it is, with the answers "Delete all" (only where the question's
`remove` is not `null`: the arranger sets it `null` where core would
refuse it, and the question then says why), "Hide instead" (only where
the question's `hide` is not `null`) and "Cancel", in that order, the
focus on "Cancel", "Delete all" named the destructive answer (the danger
button) and, where it is not offered, no answer named; "Delete all" gives the question's `remove`, "Hide
instead" its `hide`, "Cancel" and a dismissed dialog `null`. What proves it: a
stand-in for the dialog records what it was asked and answers as told,
on questions built from the store, and the store accepts the command
chosen. In `flow/virtual_cards` with `allegro_default` placed and
`again` added (one `add` of a virtual timeline made from
`allegro_default` through the FlowMap `single`, with the ID `again`),
the card of `allegro_default` selected: `virtualDeletionOf` gives
`remove` [A: allegro_default], whose question is `Deleting virtual
timeline 'Allegro, default' also deletes what is made from it: virtual
timeline 'again'. Delete all, or hide its card instead?`, asked with the
three answers. "Hide instead" gives `{type: "set", changes: [{target:
{block: A, id: "allegro_default"}, values: {place: {x: null, y:
null}}}]}`, which the store accepts, the four virtual timelines kept;
"Delete all" gives `remove` [A: allegro_default, A: again], accepted,
leaving `allegro_by_hand` and `allegro_single`; "Cancel" and `null`
give `null`. The root `allegro` deleted (`remove` [A: allegro], without
`again`) is asked with the three answers too, and "Hide instead" gives
core's `rootDisplayCommand(A, "allegro", true)`, which the store
accepts, `allegro` kept and hidden (`rootHidden`). **No "Delete all"
where core refuses it:** with `again` and `loop` added (one more `add`
into `allegro` of the FlowMap `{chunks: ["again"]}` with the ID `loop`,
which keeps `again`), the card of `allegro_default` selected is asked
`Deleting virtual timeline 'Allegro, default' also deletes what is made
from it: virtual timeline 'again'. They cannot all be deleted. Virtual
timeline 'again' is still named: the FlowMap 'loop' names it as a
chunk. Hide its card instead?` with the answers "Hide instead" and
"Cancel" alone, the focus on "Cancel"; "Hide instead" gives the same
`set` as above, which the store accepts. In `groups/virtual_member`
(where `allegro_default`'s card is placed by its frame, so nothing can
be hidden instead) with `again` added through `printed` and `loop`,
[A: allegro_default] is asked with "Cancel" alone, and gives `null`. "Delete virtual
timeline" asks the same dialog (mounted under a stand-in provided as the
editor provides its dialog): with the card of `allegro_default` selected
and `again` added, a click asks exactly that question and journals
nothing until it is answered; then "Delete all" journals one command,
`remove` [A: allegro_default, A: again], and "Cancel" none.

## A flow-control element (`inspector-flow.test.ts`)

The editor reads, keeps, draws and writes flow control and changes nothing
of an element but its name and the user's belief in it: an element is
rejected, never deleted or edited. With one flow-control element selected,
itself or by its label, the Properties tab shows its name field, its
read-only rows and its provenance; nothing else is a field. The oracles
are TimeToShare's `flow/` fixtures, each held alone in block
`0000000000`, the store (what it accepts, refuses and journals) and
core's `isRejected`, `flowReading` and `statedBy`. The user is the
default user, who states as `statedBy(DEFAULT_USER)`; the day is
2026-11-26 (the clock is set to noon UTC).

1. **The element a selection names** (`flowOf`). In
   `flow/sonata_exposition`, `{id: "jump_1"}` names the element at
   `{block, id: "jump_1"}`, listed by the timeline `score`; in
   `flow/sections`, whose `jump_1` states the label "D.C. al Fine", its
   label `{id: "jump_1", part: ["label"]}` alone and with the jump name
   the jump too; a jump target is named by
   its own address. A jump stays named with what its destinations mark
   (item 7), in either order: `jump_1` with `jump_target_1`, its second
   destination's target, names `jump_1`, and so does `jump_target_1` then
   `jump_1`; in `flow/sections` `jump_2` with `section_break_1`, in
   `flow/ossia` `jump_1` with the child `ossia`. Nothing selected, the
   timeline, a region, the flow control band, two elements that are not
   so related (`jump_1` and `jump_2`), `jump_1` with `region_1`, or an
   element beside a timeline name none.
2. **The rows** (`flowRows`), label and value, in order: Role (core's
   word of the role), Coordinate (the pretty text on the timeline's axis),
   Manifestation where the element states one, "Ends the flow" where a
   break states `ends` (its `passes`, "on pass 2", "on passes 1 and 3",
   "from pass n on", and its `after`, "after jump 'J' took its
   destination", followed by that destination's place, `to 'X'` or `by`
   the pretty distance, where the reference states one), and Status under
   the user's reading (`readingOf`, core's `flowReading` of the user's IRI
   and the block's belief filter; for the default user and filter
   `{believer: statedBy(DEFAULT_USER), beliefs: ["true", "undecided",
   "unlikely"]}`): "rejected by you: no flow reads it" where the user
   believes it `false`, "left out by the belief filter: no flow reads it"
   where they hold no belief and the filter leaves out `undecided`,
   "rejected by another actor: your flows read it" where it is read and
   someone else believes it `false` (the editor's drawing, under the same
   reading, does not fade it), none otherwise. A jump's destinations are no rows of these
   (item 7). Pinned whole: `sonata_exposition`'s `jump_1` (jump, `12 ♩`)
   and its `break_1` (break, `16 ♩`, Manifestation volta); `loop`'s jump
   at 6 seconds (`6″`); `sections`' Fine (break, `8 ♩`, fine, Ends the
   flow "after jump 'jump_1' took its destination") and its section break
   (two rows); `repairs`' barline and jump target (three rows each,
   `double_barline` and `repeat_start`), its `jump_1`, which the editor
   rejects and the default user does not, with the last row Status
   "rejected by another actor: your flows read it", and its `jump_2`
   without that row. With the block's belief filter `true` alone,
   `barline_1` (no one's belief) gains the last row Status "left out by
   the belief filter: no flow reads it", and `jump_2`, which the user
   holds no belief in, the same.
3. **The provenance** (`flowProvenance`): one line per entry of the
   element (`lineOf`, the reader of both other tabs), and one line holding
   the beliefs of all entries, each actor once. `repairs`' `jump_1`: one
   entry, method `imported`, no date, and the editor's belief `false` of
   2026-11-25 with its note; `jump_2`: method `manual`, date 2026-11-25,
   stated by the editor; `barline_1`: method `imported`, no belief;
   `sections`' `jump_1`, which states no provenance: no entry, no belief
   line. The user's own belief is found by the IRI the user states as:
   after `beliefCommand` records `unlikely` on `jump_2` (accepted, the
   belief appended to the one entry's, after the editor's), it is
   `unlikely`.
4. **The panel.** On `repairs` with `jump_1` selected: the name field
   (empty: the jump has no name) is the only input; the rows are the three
   of item 2 (Status "rejected by another actor: your flows read it"); its one destination is a button (item 7); the provenance shows `method` `imported`, the one belief
   "https://example.org/people/editor believes it false (2026-11-25): The
   repeat begins at the double barline.", and the three belief buttons
   True, Unlikely, False, none pressed, their group named "Your belief in
   jump 'jump_1'". On `sections` with `break_1`'s label selected: the
   break's four rows, "No provenance entry: the manifest states it." and
   "No one has stated a belief.".
5. **A belief is one `set` of the element's `belief`.** On `repairs`
   with `jump_2` selected, False journals one `set` whose one change
   targets `{block, id: "jump_2"}` with the value `{belief: {actor: <the
   user>, belief: "false", date: "2026-11-26"}}` and nothing else (the
   editor never sends a provenance), nothing posted; the element's one
   entry then holds its paradata as before and the beliefs the editor's
   `true` and then the user's `false`; the element is rejected (core's
   `isRejected`), False is pressed and the last row is Status "rejected
   by you: no flow reads it". False
   again journals nothing.
   True journals a second `set`, replaces the user's belief in place and
   the element is read again, True pressed.
6. **A refusal is posted.** On `sections` with `jump_1` selected, False
   would leave the Fine, whose `ends` names the jump, dangling: the store
   refuses, nothing is journalled, the message bar receives the store's
   message "'jump_1' names no jump of this timeline" as information, and
   no button is pressed.
7. **The destinations** (`destinationRows`), one row per destination of
   a jump in the order of its `targets`, none for another role. A row
   holds its place, what stands there and the coordinate it reaches, read
   through core's `destinationPlace`: "jump target", "region", "timeline"
   or "child timeline" with that element's name (`null` without one) and
   ID; "start of its section" with the section break starting it, or
   neither at the timeline's start; `by` and the pretty distance with no
   element; then its conditions and effects joined by `; ` (`passes`,
   `repeat_count` "at most once" / "at most n times", `after`,
   `determined` false "not determined by the source", `reset` false
   "without restoring what it goes back over"; empty for none), its
   notation ("notated as volta", "labelled 'D.S.'"; empty for neither),
   and its marks, the jump's address and that element's. Pinned whole,
   as [place, name, ID, at, conditions, notation, marked IDs]:
   - `sonata_exposition`'s `jump_1`: ["by 0 ♩", –, –, `12 ♩`, "on pass
     1", "notated as volta", `jump_1`] and ["jump target", –,
     `jump_target_1`, `16 ♩`, "on pass 2", "notated as volta", `jump_1`
     `jump_target_1`]; its `jump_2`: ["start of its section", –, –,
     `0 ♩`, "at most once", "notated as repeat_end", `jump_2`];
   - `sections`' `jump_2` at 32: ["start of its section", –,
     `section_break_1`, `16 ♩`, "at most once; without restoring what it
     goes back over", "notated as da_capo", `jump_2` `section_break_1`];
   - `repeat_end_and_dal_segno`'s `jump_1`: `jump_target_1` at `4 ♩`
     ("at most once", "notated as repeat_end") and `jump_target_2` at
     `8 ♩` ("at most once; without restoring what it goes back over",
     "notated as dal_segno; labelled 'D.S.'");
   - `dal_segno_al_coda`'s `jump_1`: `jump_target_2` at `24 ♩`, "after
     jump 'jump_2' took its destination", "notated as to_coda", and after
     a `set` naming `jump_target_2` "Coda" the name 'Coda';
   - `ossia`'s `jump_1`: ["by 0 ♩", `4 ♩`, no conditions, no notation]
     and ["child timeline", "Ossia", `ossia`, `16 ♩`, "not determined by
     the source", "notated as ossia"]; `volta_passes`' first "on passes 1
     and 3"; `loop`'s `jump_1`: `jump_target_1` at `2″`, "at most 127
     times";
   - a jump `jump_3` added to `sonata_exposition` at 20 with the
     destinations `to` `region_2` and `to` `score`: ["region", "B",
     `region_2`, `12 ♩`] and ["timeline", "Score", `score`, `0 ♩`].
8. **Choosing a destination.** Mounted on `repeat_end_and_dal_segno` with
   `jump_1` selected, the section Destinations lists two buttons, none
   pressed, the first reading "jump target jump_target_1 at 4 ♩", "at most
   once", "notated as repeat_end". A press of the second calls the
   inspector's `onselect` with `[{block, id: "jump_1"}, {block, id:
   "jump_target_2"}]`, and with that selection the tab still shows the
   jump (its name field, its rows) and only the second button pressed;
   another selection (the jump alone) presses none. On
   `sonata_exposition`, `jump_2`'s one destination selects `[{block, id:
   "jump_2"}]`.
9. **An element's display controls** ("Display controls" below): a jump
   shows Display (Arcs, and Symbol and Fork where it draws them) and
   Labels (Name, ID, Label), a flow line Display (Line, Symbol where it
   draws one) and Labels, a jump target Display Symbol where it draws one.

## Display controls (`inspector-display.test.ts`)

Every display control of the Properties tab (a band's Display, Labels and
Regions controls, a flow-control element's Display and Labels, a
timeline's band list below) is one declaration: the one rule a press
writes, the elements of the manifest that rule names, and how its effect
is judged. A control whose rule names no element is never relevant and is
not offered; an offered one is pressed as the cascade gives its elements,
and is **inert**, disabled with its reason, where a press changes nothing
drawn; a band's own Visible is never inert, its reason a hint ("The band
list" below), since showing a band is how content is added to it. What a control shows is read from the cascade the canvas draws
with (layout's `Cascade` over the writers' `styleLayers`: the defaults,
the workspace's rules, the manifest's own) on core's keys of the
manifest's elements; a press journals one `style` in the block's
manifest, its effect read back through the same cascade. Whether a press
changes anything drawn follows TimeToShare's drawing specification: the
list of section 2.4 of the ways one element hides another (a band hides
what it holds, a root's flow control band also the flow control of its
tree, a line its timeline's whole drawing, a flow line its labels), and
section 2.1 for what an element draws (a jump an arc per destination not
`by` 0 and not `volta`; a stack label only where the element has the
text: core keys a label part only then). The oracle is the specification
read on the fixture, never the code's own output. The defaults may hide
or show arcs (the specification decides), so every case on arcs first
gives the manifest the rule `{element: "jump"}` `{display: "inline"}`
(one `style`), which outranks every default by its layer: the values
below hold whatever the defaults say. `flow/sections` (jumps `jump_1`,
`jump_2`, break `break_1` labelled "Fine", section break
`section_break_1`, all on `score`, none named; only `break_1`, `jump_1`
and `jump_2` carry a label) and `flow/sonata_exposition` (three atomic
sections on `score`; `jump_1` with two `volta` destinations, one `by` 0,
so no arc; `jump_2` a `repeat_end`) are held in block `0000000000`.

1. **What is offered.** A control is offered only where an element of its
   type stands in core's keys of the manifest (the specification's
   section 2.1). The flow control band of `score` shows Display with Arcs
   (`word` `jump`), Symbols (`symbol`) and Forks (`fork`), each for
   every element of the band's timeline's tree (`{element: type, within:
   "score"}`); Labels with Name, ID and Label (`name`, `id`, `label`, the
   words of `label-display`, `{within: "score"}`); and, where the manifest
   holds a region whose `type` statement names the class of an atomic
   section (`sonata_exposition`), Regions with Atomic sections. Its
   regions band shows Regions alone; a regions band of a manifest without
   atomic sections (`sections`), a markers band, nothing. An element's
   controls, each its own rule `{element: type, addresses: [its part's
   address]}`: a jump Display Arcs, Symbol (`{id, part: ["symbol"]}`) and
   Fork (`{id, part: ["fork"]}`), a flow line Line and Symbol, a
   jump target Symbol, each where it is drawn; a jump or a flow line also
   Labels with Name, ID and Label, in the rule of its arcs or line. On
   `sections` (no volta, so no fork): the band Display Arcs, Symbols;
   `jump_2` (da capo) Display Arcs, Symbol; `break_1` (a Fine, its text a
   symbol) Line, Symbol. On `sonata_exposition`, `jump_1` (two volta
   destinations, no symbol) Display Arcs, Fork; `jump_target_1`
   (volta, no symbol) nothing.
2. **A band's control shows its elements without the rules naming an
   address; an element's with them.** With the rule shown, Arcs of the
   band and of `jump_1` and `jump_2` are pressed.
3. **A press writes the band's rule or the element's, or removes it where
   the rest gives the asked state.** In order on `sections`:
   - band Arcs pressed → `{type: "style", select: {element: "jump",
     within: "score"}, set: {display: "none"}, blocks: [A]}`; then the
     band and both jumps are not pressed;
   - `jump_1` Arcs → `{element: "jump", addresses: [{id: "jump_1"}]}`
     `{display: "inline"}`; then `jump_1` pressed, `jump_2` and the band
     not (the band reads no addressed rule);
   - band Arcs → the band's rule without `display` (`{display: null}`),
     since the manifest's rule then shows every arc; the rule is gone
     from the manifest's `graphical.rules`, the band pressed;
   - `jump_1` Arcs → `{display: "none"}`, since without its own rule it
     would still be shown; then `jump_1` not pressed, the band still
     pressed (its elements without the addressed rule are all shown);
   - `break_1` Line pressed (no rule hides a break) → `{element:
     "break", addresses: [{id: "break_1"}]}` `{display: "none"}`, then
     not pressed, then → `{display: null}` and pressed again;
   - the band's Symbols pressed (the defaults show symbols) →
     `{element: "symbol", within: "score"}` `{display: "none"}`, then not
     pressed, and `jump_2`'s Symbol not pressed either.
4. **Labels compose a flow-control element's stack** from the words of
   its cascaded `label-display` (initial `name label`, which no default
   rule sets), as a named timestamp's `display` composes its labels. On
   `sections` the band's Labels are Name, ID, Label with Name and Label
   pressed, and so are `jump_1`'s. In order:
   - the band's Name → `{select: {within: "score"}, set:
     {"label-display": "label"}}`; then the band and `jump_1` show Label
     alone;
   - `jump_1`'s Name → `{element: "jump", addresses: [{id: "jump_1"}]}`
     `{"label-display": "name label"}`; then `jump_1` Name and Label, the
     band still Label alone;
   - the band's Name → `{"label-display": null}`, since without the
     band's rule every element draws `name label` again; the band and
     `jump_1` Name and Label;
   - `jump_1`'s Name → `{"label-display": "label"}`, since without its
     own rule it would draw `name label`; then `jump_1` Label alone;
   - `jump_1`'s Label → `{"label-display": "none"}`; then none of its
     words pressed, the band still Name and Label.
   (`controlCommand` writes what is asked whether or not the control is
   inert; the panel never sends an inert control's press, item 7.)
5. **Atomic sections** is the rule `{element: "region", class:
   "tts:AtomicSection"}` of the specification's section 2.3: not pressed
   while the manifest states no `display` `inline` for it; a press on
   `sonata_exposition`'s regions band journals `{display: "inline"}`
   with that selector, the control then pressed on the regions band and
   on the flow control band alike; a second press `{display: null}`, the
   rule gone from the manifest's rules.
6. **A control changing nothing drawn is inert, with its reason**; every
   other offered control's `inert` is `null`.
   - What the element does not draw: on `sonata_exposition`, `jump_1`'s
     Arcs "Nothing here draws arcs." (both destinations are voltas, which
     its fork draws), its Fork not inert; `jump_2`'s Arcs not inert.
   - A text the elements lack: on `sections`, the band's Name and
     `jump_1`'s Name "Nothing here has a name to show." (no element is
     named); the band's ID and Label not inert; `section_break_1`'s Label
     "Nothing here has a label to show." and its ID not inert.
   - A hidden holder (section 2.4, a band hides everything it holds): on
     `sonata_exposition`, after `{element: "band", addresses: [{id:
     "score", facet: "regions"}]}` `{display: "none"}`, Atomic sections
     on the flow control band and on the regions band "The regions band
     of timeline 'Score' is hidden."; after `{element: "band",
     addresses: [{id: "score", facet: "flow_control"}]}` `{display:
     "none"}` (on `sections`, the arcs shown), the band's Arcs, Symbols
     and Labels ID, and `jump_2`'s Arcs, Symbol and ID, "The flow control
     band of timeline 'Score' is hidden."
   - A line hides its labels: on `sections`, after `break_1`'s Line
     pressed (its line hidden), its Label "The lines whose labels it
     chooses are hidden." (the break is the only element the rule names),
     its Symbol not inert (a flow line's symbol is not its line's).
7. **The panel.** With the flow control band of `sections` selected (the
   setting rule given), the band's rows stand above
   `[data-testid="display-toggles"]`: the keys Display and Labels, each
   naming its group, Display holding Arcs (pressed) and Symbols, Labels
   Name, ID and Label (Name and Label pressed). Name is disabled, its
   tooltip "Nothing here has a name to show.", and the group's list
   `[data-testid="display-inert"]` below its toggles reads "Name: Nothing
   here has a name to show.", the group described by it; ID and Label are
   enabled. A click on Arcs journals the one `style` of item 3 and leaves
   Arcs not pressed; a click on the disabled Name journals nothing;
   nothing is posted. With `jump_2` selected, its Display group holds
   Arcs and Symbol, its Labels group Name, ID and Label.

## The band list (`inspector-band-list.test.ts`)

A selected timeline lists its bands in the Properties tab, every timeline
alike (uniform bands): a root's, a child's and a virtual timeline's; a
selected bundle lists its facets (item 10), and so does a selected group
(item 11). Each
row is a display control of item 6 above whose **reach** is one timeline,
its tree, a group or the bundle: the band's own box, the rule `{element: "band", addresses:
[{id: T, facet}]}`, and, where `T` has descendants, the tree's box beside
it, the same display `within` `T`, `{element: "band", facet, within: T}`,
which TimeToShare's cascade gives the band of `T` and of every descendant
unless a rule of higher rank states otherwise (section 2.5: a band's own
rule, a deeper `within`). What a box shows is read from the same cascade
the canvas draws with; a press journals the `style`s it sends, read back
through that cascade. Whether a band is **present** (section 6.4, Levels
and Empty bands) is read from the block's drawing, never decided again
here: layout's `presentBands`, the bands its records lay out, those drawing
a displayed element they hold (for a virtual timeline, also one its
chunks' windows join to it), those **shown explicitly** (the rule setting
the band's `display` being `inline` and naming `addresses` or `within`,
`Cascade.resolveBand`) and those present in their row of one band order;
a band displayed by the initial value alone that draws nothing is absent.
For a timeline the drawing does not draw (its line hidden, a virtual
timeline not placed) the drawing has no presence to give: its band is
present where it is shown explicitly. A band is **there** when it is
displayed and present, or is a child's flow control band displayed: that
band is laid out in its root's, at no line of its own, and is never
present, so the control reads it by its display alone, a rule of the
control. A band **shows what it holds** when it is there and, for a regions or a conversion maps band
holding some, one of them is displayed (the defaults hide the atomic
sections, section 4): the own box is checked exactly then, the tree's box checked when every band of its
facet in the tree shows what it holds, indeterminate (mixed) when some do
and others not. Showing a band is how content is added to it (section 2.4:
the rule a control displaying a band writes shows it explicitly, so the
empty band appears), so **no box is ever disabled**: where a box shows nothing now, the reason stands as a
hint (the specification's section 2.4: a band hides what it holds, a line
its timeline's drawing). Each fixture is held in block `0000000000`; IDs
are the fixtures' own speaking ones.

1. **Which selection lists bands.** On `styled_score_flow_inner` (root
   `score`, children `a` (its line hidden by a rule of the manifest) and
   `b`, no group): the card of `score` (`{id: "score", part: ["card"]}`),
   its line (`{id: "score"}`), one of its bands (`{id: "score", facet:
   "regions"}`) and the card with the line together each list `score`'s
   bands; the line of the child `b` lists `b`'s; the block alone lists the
   bundle's facets, every one of the five, each box reading only the bands
   that hold something and that a card lays out (item 10). Nothing, the
   block with the line of `score`,
   a band of `score` with its region `intro`, the region alone, and the
   lines of `score` and `b` together list none (`null`). On
   `flow/virtual_cards`, the virtual timeline `allegro_by_hand` by its
   line (`{id: "allegro_by_hand"}`), its card (`{id: "allegro_by_hand",
   part: ["card"]}`) or its regions band lists the five bands of every
   timeline in the default order, Children, Conversion maps, Markers,
   Regions and Flow control (drawing.md section 8.10), each unchecked: it
   holds nothing of its own and its chunks' windows show nothing by
   default, so each band is displayed and absent. `score`'s five rows are
   checked (item 2); `b`, holding nothing of its own, has Children,
   Markers and Regions unchecked, Conversion maps checked (its band draws
   `score`'s map `ticks`, which `b`, offset 4 and 4 long in `score`'s 8,
   inherits over its whole span: item 12) and Flow control checked (a
   child's flow control band is its root's).
2. **Rows in the band order.** `score` states `graphical.order`
   `["children", "markers", "line", "conversion_maps", "flow_control",
   "regions"]`, so its rows are, in order, Children, Markers, Conversion
   maps, Flow control, Regions, each checked (no rule hides a band, and
   `intro` and the map `ticks` are displayed). On
   `groups/group_child_member`, where `second-half`, a child of `piece`, is
   a member of `group_1` beside the root `recording` and no timeline states
   an order, the card of `recording` and that of `second-half` each list
   Children, Conversion maps, Markers, Regions, Flow control (the default
   band order): a child's flow control band holds its own flow-control
   elements, so it is listed as every band is. Each holds its two named
   timestamps alone: Markers checked, Children, Conversion maps and
   Regions unchecked; Flow control unchecked on the root `recording`,
   checked on the child `second-half`.
3. **The own box writes or removes the band's own rule.** On
   `styled_score_flow_inner`, the card of `score` selected, in order:
   - Regions unchecked → `{type: "style", select: {element: "band",
     addresses: [{id: "score", facet: "regions"}]}, set: {display:
     "none"}, blocks: [A]}`, the one command; Regions then unchecked, the
     other four checked;
   - Regions checked → the same selector with `{display: null}`, since
     without it the cascade displays the band; the manifest's rules are
     again those of the fixture, Regions checked;
   - a rule hiding every regions band given first (`{facet: "regions"}`
     `{display: "none"}`, one `style`): Regions unchecked; checking it →
     the band's own rule `{display: "inline"}`; unchecking it →
     `{display: null}` (the rule of every regions band hides it then).
   The own box's rule is decided by counting bands that lack what the
   press asks for (`bandCommands`, step 2): it is removed where the
   cascade without it leaves no more lacking than with the value asked,
   else stated, a rule already stating that value kept. On
   `flow/sonata_exposition` (`score`'s three atomic sections, which the
   defaults hide; item 4), `score`'s own Regions unchecked in each case,
   hint "None of the regions it holds is displayed.":
   - **Kept.** After `{facet: "regions"}` `{display: "none"}` and the
     band's own rule `{display: "inline"}` (two `style`s), a press sends
     the one command `{select: {element: "region", within: "score"}, set:
     {display: "inline"}}`: without its own rule the band would be hidden
     (one band lacking, against none with it), so the own rule, already
     stating `inline`, is kept and not written again. Then checked, the
     rules those two followed by the region rule.
   - **Removed.** After the band's own rule `{display: "inline"}` alone, a
     press sends, in order, that rule `{display: null}` and the region
     rule `{display: "inline"}`: the band is displayed with the rule or
     without it, and, displayed and holding regions the region rule
     displays, lacks nothing either way, so the count removes it. Then
     checked, the rules the region rule alone.
4. **Showing a band shows its regions.** On `flow/sonata_exposition`
   (three atomic sections on the root `score`, which has no descendant),
   `score`'s Regions is unchecked, enabled, its hint "None of the regions
   it holds is displayed."; checking it sends the one command `{select:
   {element: "region", within: "score"}, set: {display: "inline"}}` (the
   band is displayed already, so its own rule is not written), and Regions
   is then checked, its hint `null`. Unchecking it sends, in order, the
   band's own rule `{display: "none"}` and that region rule `{display:
   null}`: the rule changes nothing drawn once the band is hidden, so the
   manifest is left with the band's rule alone.
5. **The tree's box reaches the descendants (Op. 106's shape).** On
   `unknown_length_child` (root `score` holding no region, its one child
   `movement` holding `region_1`, no group): `score`'s rows each have a
   tree box, `movement`'s none (it has no descendant). `score`'s Regions:
   own box unchecked (its band is displayed, holds nothing and is not
   shown explicitly, so it is absent), hint "Timeline 'score' holds no
   regions; its descendants hold some."; tree box mixed (`movement`'s
   band draws `region_1`), no hint.
   - **The empty band shown (the way to add a region to it).** `score`'s
     own Regions pressed → the one command `{select: {element: "band",
     addresses: [{id: "score", facet: "regions"}]}, set: {display:
     "inline"}}`: the band is shown explicitly, so present though empty;
     then own and tree checked, not mixed. Pressed again → the same
     selector `{display: "none"}` (without the rule the band would be
     displayed by the initial value, and hiding asks for `none`); own
     unchecked, tree mixed. Pressed a third time → `{display: "inline"}`
     again, the manifest's rules then that one rule alone.
   On a fresh store, in order:
   - the tree's Regions pressed (mixed) → the one command `{select:
     {element: "band", facet: "regions", within: "score"}, set: {display:
     "inline"}}`, which shows `score`'s empty band explicitly; own and
     tree checked;
   - the tree's Regions unchecked → that rule `{display: "none"}` (stated
     `inline`, and without it the bands would still be displayed); then
     the own boxes of `score` and `movement` and the tree's box are
     unchecked, not mixed;
   - `score`'s own Regions checked → `{element: "band", addresses: [{id:
     "score", facet: "regions"}]}` `{display: "inline"}` (it outranks the
     tree's rule); then the tree's box is mixed (`score`'s band shows,
     `movement`'s not), not checked;
   - the tree's Regions pressed (mixed: it shows) → `{display: null}` on
     the tree's rule, since without it every band of the tree is
     displayed; then the tree's box is checked, `movement`'s own checked.
   On a fresh store of `unknown_length_child` whose region `region_1` is
   made an atomic section through one `set` of its `statements` (`{type:
   ["https://timetoalign.github.io/timetoshare/ns#AtomicSection"]}`, the
   full IRI, which every manifest expands to itself), as Op. 106's
   movements hold theirs: `movement`'s own Regions unchecked, hint "None
   of the regions it holds is displayed."; the tree's box unchecked, not
   mixed (`score`'s band is absent, `movement`'s shows nothing). Pressing
   the tree's box sends, in order, `{select: {element: "band", facet:
   "regions", within: "score"}, set: {display: "inline"}}` (it shows
   `score`'s empty band explicitly; `movement`'s, displayed and holding a
   region the next rule displays, needs no rule of its own) and `{select:
   {element: "region", within: "score"}, set: {display: "inline"}}`, the
   two rules of Op. 106's worked example (drawing.md section 2.4), and the
   tree's box and `movement`'s own are checked; pressing it again sends,
   in order, `{element: "band", facet: "regions", within:
   "score"}` `{display: "none"}` and the region rule `{display: null}`.
   On another such store, `movement`'s own box alone shows its regions:
   checking it sends `{select: {element: "region", within: "movement"},
   set: {display: "inline"}}` (`movement` has no descendant, so `within`
   it names its own regions alone). On `unknown_length_child`, `score`'s
   Flow control (none held in its tree) has the hint
   "Timeline 'score' holds no flow-control elements." on its own box and
   "Neither timeline 'score' nor its descendants hold flow-control
   elements." on the tree's.
   - **A press over a deeper rule.** The tree's rule `within` `score` is
     outranked at a band by the band's own rule and by a rule `within` a
     timeline of its ancestry deeper than `score` (section 2.5); a press
     first removes those of a band lacking what it asks for that state
     another value (`bandCommands`, step 1), then decides its own rule by
     the count of step 2. On a fresh store of `unknown_length_child`, after
     `{element: "band", facet: "regions", within: "movement"}` `{display:
     "none"}` (one `style`): `score`'s own Regions unchecked (displayed,
     empty, absent), `movement`'s unchecked (hidden), the tree's box
     unchecked, not mixed. Pressing the tree's box sends, in order:
     `{select: {element: "band", facet: "regions", within: "movement"},
     set: {display: null}}` (`movement`'s band lacks, and that rule, deeper
     than `score` in its ancestry `[score, movement]`, states `none`;
     neither band has an own rule), then `{select: {element: "band",
     facet: "regions", within: "score"}, set: {display: "inline"}}` (with
     it no band lacks, `score`'s empty band shown explicitly and
     `movement`'s drawing `region_1`; without it `score`'s stays absent).
     No own rule is written (no band lacks after step 2) and no region
     rule (`region_1` is displayed). Then the own boxes of `score` and
     `movement` and the tree's box are checked, not mixed, the manifest's
     rules that tree rule alone.
6. **A hint states what a box shows of nothing now**, never disabling it.
   - A hidden line: on `styled_score_flow_inner`, the child `a`'s rows
     (Children, Markers, Conversion maps, Flow control, Regions, the
     order `a` inherits) are each hinted "Timeline 'a' is hidden.";
     Flow control alone is checked: `a` holds nothing of its own, and its
     conversion maps band, which would draw the inherited `ticks`, is
     absent, a hidden line laying out none of its bands (`b`, whose line
     is drawn, has it checked: item 1).
   - A virtual timeline: on `flow/virtual_cards`, `allegro_by_hand` has
     the five bands of every timeline, in the default order, each hinted
     that it holds nothing of its own ("Virtual timeline 'Allegro,
     practice' holds no children.", "… no conversion maps.", "… no named
     timestamps.", "… no regions.", "… no flow-control elements."): its
     chunks are parts of its line and their windows no part of its bands;
     no tree box.
   - `score` of `styled_score_flow_inner`, holding and showing all of its
     facets: no hint on any own box.
7. **The panel.** With the card of `score` of `styled_score_flow_inner`
   selected, the Properties tab shows below the form a table captioned
   "Bands", headed Band and Visible, one row per band of item 2, each
   row's own checkbox named "<band> visible" and its tree's checkbox
   "<band> with its descendants visible", every one enabled; the own
   boxes checked, none indeterminate; the tree's boxes of Children,
   Markers, Conversion maps and Regions indeterminate (the bands of `a`
   and `b` hold nothing of their own, so they are absent, but for `b`'s
   conversion maps band, which draws the inherited `ticks`, while `a`'s
   hidden line lays out none), that of Flow control checked (theirs are
   `score`'s). A change of the own Regions box
   journals exactly the `style` of item 3 and leaves it unchecked, the
   tree's Regions box then unchecked, not indeterminate (no band of the
   tree shows). A change of the tree's box then shows every band of the
   tree as one entry of two changes: the press removes the band's own
   rule of `score` that outranks the tree's (`{display: null}`), after
   which `score`'s band draws `intro`, and states the tree's rule
   `{display: "inline"}`, which shows the empty bands of `a` and `b`
   explicitly, the manifest's rules then the fixture's followed by that
   rule; the tree's box is then checked, not indeterminate, the own box
   checked. Nothing is posted. With `intro` selected no
   table is shown. With the line of `score` of `unknown_length_child`
   selected, the Regions box is enabled, its hint in its row (which
   describes it). The commands of one press are one journal entry: on
   `unknown_length_child` with `region_1` an atomic section (item 5), the
   tree's Regions pressed twice adds one entry each time, the second
   holding the two commands of item 5 in one session. Inside an open
   editor the same holds on that editor's level: with the timeline editor
   of `score` open (the innermost editor, the band list's timeline its
   own), and again with the bundle editor of the block open, the second
   press adds exactly one entry to the editor's `listed`, a session of the
   two commands, and one `undo()` brings back the very view before it
   (`toBe`), the tree's box checked again. A press works inside the
   flow-control editor of the root too, whose guard admits a band list's
   `display` rules over the root's tree (core's README, the flow-control
   editor): with `open score flow` on the same store and `score` selected,
   the tree's Regions box is enabled and unchecked; one press posts
   nothing, adds one entry of two changes, and leaves the rules exactly
   `{element: band, facet: regions, within: score}` and `{element:
   region, within: score}`, both `{display: "inline"}`; the box is then
   checked and `movement`'s own Regions box pressed (its atomic section
   shows); one `undo()` brings back the very view before the press
   (`toBe`), the box unchecked, the flow-control editor still the one
   open.
8. **From the sources** (section 8.10, Windows). A virtual timeline's rows
   also hold the switch of its chunks' windows, one per band and the same
   for every chunk (answer 2 (a) of the design: nothing indexed is
   written): the one rule `{facet: F, inside: "chunk", within: V}`, which
   displays the band of `F` of every chunk's window and, through `within`,
   that band of everything the windows show; the defaults hide every band
   inside a chunk, so the switch starts off. It is pressed while every
   window band of `F` is displayed, mixed while some are, never disabled,
   a hint where it shows nothing now. What proves it is the cascade read
   back after each press, and the rule journaled exactly. A root's rows
   hold none (`sources` `null`). Core lists the windows of every virtual
   timeline that resolves, placed or not, so a rule can be written before
   its card is drawn: on `flow/virtual_cards`, `allegro_by_hand` (not
   placed; A × 4, a gap, C) holds a switch in every row, unchecked, not
   mixed, hinted "The chunks' sources hold no children.", "… no conversion
   maps.", "… no named timestamps.", "… no regions." (A's and C's windows
   hold no region but their own), none for Flow control (the volta jump at
   953/2 ends A's closed piece, the repeat end, the volta and its break at
   500 start C's). With
   `allegro_default` placed at (0, 200) and the region `motto` [100, 200]
   added into `allegro` (inside A, which `default` plays twice):
   - every row of `allegro_default` (Children, Conversion maps, Markers,
     Regions, Flow control) holds a switch, unchecked, not mixed; hints
     "The chunks' sources hold no children.", "… no conversion maps.",
     "… no named timestamps." (`allegro` holds none of them), none for
     Regions (`motto` lies in both windows of A) and Flow control (the
     volta and the repeat end lie in B's window);
   - Regions pressed → the one command `{type: "style", select: {facet:
     "regions", inside: "chunk", within: "allegro_default"}, set:
     {display: "inline"}, blocks: [A]}`, accepted; then checked;
   - Regions pressed again → the same with `{display: null}` (without it
     the defaults hide every window band), accepted; then unchecked and
     the manifest's rules are again the fixture's (none);
   - `allegro_default`'s own Regions box, unchecked (its band is empty,
     absent), pressed twice: `{display: "inline"}` on the band's own rule,
     then `{display: "none"}`; with the band so hidden the switch's hint is then "The regions band of
     virtual timeline 'Allegro, default' is hidden." (that band hides what
     the windows join to it, section 2.4), the switch still enabled.
   Mounted with `allegro_default`'s line selected, the table is headed
   Band, Visible and From the sources, each row's switch named "<band>
   from the sources visible", enabled, unchecked; a change of the Regions
   switch journals the command above and leaves it checked; nothing is
   posted. A root's table is headed Band and Visible alone (item 7).
   While the Regions switch is on, `allegro_default`'s own Regions box is
   checked: its band draws `motto`, which the windows join to it, so the
   drawing has it present; switched off again, unchecked.
9. **Presence is the drawing's.** What proves that the boxes read the
   drawing and no rule of their own is a band the drawing has present
   though it neither holds anything displayed nor is shown explicitly: on
   `map_row_siblings` the children `ante` and `cons` of `piece` lie in one
   row of one band order (layout's own test "A row of one band order"),
   neither holding a region, so both Regions boxes start unchecked
   (absent). `ante`'s own Regions pressed → the one command `{select:
   {element: "band", addresses: [{id: "ante", facet: "regions"}]}, set:
   {display: "inline"}}`; then `ante`'s Regions is checked and so is
   `cons`'s, its band present in the row though no rule names it. `cons`'s
   pressed → `{select: {element: "band", addresses: [{id: "cons", facet:
   "regions"}]}, set: {display: "none"}}` (hiding asks for `none` while it
   is displayed); then `cons`'s unchecked, `ante`'s still checked.
10. **The bundle's reach.** A selected bundle (the block alone) lists one
   row per facet in the default band order (Children, Conversion maps,
   Markers, Regions, Flow control), each with one box, named "<band> of
   every timeline visible", whose rule is `{element: "band", facet: F}`,
   naming neither `addresses` nor `within`: every timeline's own rule and
   every tree's rule outrank it (section 2.5), so where one of them states
   otherwise the box is mixed. It switches one container's bands, never a
   list of timelines' own rules standing in for it, so it reads and
   writes by two rules:
   - **Only bands that hold something count.** It reads the bands of `F`
     that hold at least one element directly, displayed or not (section
     2.1; a root's flow control band also its tree's flow-control
     elements), never an empty band, which is shown
     through its own timeline's box: checked while every band it reads
     shows what it holds, mixed while some do. A press writes or removes
     its one rule (the band rules outranking it that hide a band it reads,
     or for a hiding press that display one, removed first, pass after
     pass while a pass removes one, since a removal can bring forth a band
     it then reads, so that one press settles the box; its own rule
     stated or removed where that leaves fewer of its bands lacking), and
     for regions and conversion maps `{element: type}` (no `within`)
     stated where none of them is displayed; it never writes a timeline's
     own rule or a tree's rule. Where no band of `F` holds anything, the
     row is still offered with its hint, not checked while the manifest
     does not state its rule `display: inline` (checked while it does), a
     press stating that rule `inline` or removing it, alone.
   - **Only bands a card lays out count.** It reads the bands of every
     timeline the block draws with a line of its own (every card, member
     drawing and child line: those layout's `presentBands` draws) except a
     timeline drawn only in ancestor cards, whose drawing lays out none of
     its bands (section 8.8), and never a chunk's window.
   What proves the reach is the cascade read back after each press and
   every command journaled exactly. On `bundles/bundle_free_ids` (the
   group `group_1` of the roots `https://example.org/piece/score`,
   "Score", holding the region "Exposition", and `perf/take 2`, "Take 2",
   holding "Intro", each two named timestamps, no map, no child, no
   flow-control element):
   - the rows Children, Conversion maps, Markers, Regions, Flow control,
     checked false, false, true, true, false, none mixed; hints "Bundle
     'Free IDs' holds no children.", "… no conversion maps.", none, none,
     "… no flow-control elements.";
   - Regions pressed → the one command `{type: "style", select: {element:
     "band", facet: "regions"}, set: {display: "none"}, blocks: [A]}`;
     then unchecked, not mixed, and neither timeline's regions band is
     displayed; pressed again → the same selector `{display: null}`
     (without it the defaults display both bands, each holding a region);
     then checked and the manifest's rules are again the fixture's;
   - after the take's own rule `{element: "band", addresses: [{id: "perf/
     take 2", facet: "regions"}]}` `{display: "none"}` (one `style`):
     Regions unchecked, mixed (the score's band shows); pressed → the one
     command removing that own rule (`{display: null}`), which outranks the
     bundle's; then checked, the rules again the fixture's;
   - after the take's tree rule `{element: "band", facet: "regions",
     within: "perf/take 2"}` `{display: "none"}`: mixed; pressed → that
     rule `{display: null}` alone (it outranks the bundle's by its
     `within`);
   - Conversion maps (no timeline holds a map, so no band counts):
     unchecked, not mixed, its hint as above; pressed → the one command
     `{element: "band", facet: "conversion_maps"}` `{display: "inline"}`,
     no own rule; then checked, not mixed, its hint unchanged, and neither
     timeline's own box checked (a rule naming neither `addresses` nor
     `within` shows no band explicitly, section 6.4, Empty bands); pressed
     again → that selector `{display: null}`, the rules again the
     fixture's.
   On `bundles/bundle_mixed` (the roots `annotations`, holding the regions
   "Verse" and "Chorus" and no map; `page`, `performance` and `score`,
   each holding maps and no region; `recording`, holding the map `cmap_5`
   and the child `excerpt`, which is a member of `group_2` beside `page`,
   so that `recording` is drawn only in the ancestor card behind
   `group_2`'s frame; `excerpt` holding `cmap_6`; only `score` holding a
   flow-control element):
   - Regions reads `annotations`' band alone (the five others are empty):
     checked, not mixed; after `score`'s own rule `{element: "band",
     addresses: [{id: "score", facet: "regions"}]}` `{display: "none"}`
     (an empty band) still checked, not mixed; pressed → the one command
     `{element: "band", facet: "regions"}` `{display: "none"}`, then
     unchecked; pressed again → that selector `{display: null}` alone,
     then checked, `score`'s own rule left as it was;
   - Conversion maps reads the bands of `page`, `performance`, `excerpt`
     and `score` (`annotations`' is empty, `recording`'s laid out by no
     card): checked, not mixed; pressed → `{element: "band", facet:
     "conversion_maps"}` `{display: "none"}` alone, then unchecked, not
     mixed; pressed again → that selector `{display: null}` alone, then
     checked; after `score`'s own rule `{element: "band", addresses:
     [{id: "score", facet: "conversion_maps"}]}` `{display: "none"}`:
     unchecked, mixed; one press → that own rule `{display: null}` alone,
     then checked, not mixed, the rules again the fixture's;
   - Children reads no band (only `recording`'s children band holds a
     child, and no card lays it out): unchecked, not mixed, hint "Only
     timelines drawn in ancestor cards hold children."; pressed →
     `{element: "band", facet: "children"}` `{display: "inline"}` alone.
   On `nested` (the root `clt_1` holding the child `clt_3`, which holds
   the child `clt_2`; no rule), Children reads the children bands of
   `clt_1` and `clt_3` (`clt_2`'s is empty): checked, not mixed. After
   the own rules `{element: "band", addresses: [{id: "clt_1", facet:
   "children"}]}` and `{element: "band", addresses: [{id: "clt_3", facet:
   "children"}]}`, each `{display: "none"}` (two `style`s): unchecked, not
   mixed (`clt_1`'s band hidden, and with it the line of `clt_3`, whose
   band no card then lays out). One press sends, in order, `clt_1`'s own
   rule `{display: null}` (the first pass: `clt_1`'s band lacks) and
   `clt_3`'s own rule `{display: null}` (the second pass: `clt_3`'s line
   drawn again, its band lacks), and no bundle rule (the defaults display
   both bands); then checked, not mixed, the rules again the fixture's. A
   single pass would leave `clt_3`'s rule standing and the box mixed.
   On `flow/sonata_exposition` (the root `score` holding three atomic
   sections, which the defaults hide; its virtual timeline not placed, so
   not drawn): Regions unchecked, not mixed, no hint; pressed → the one
   command `{select: {element: "region"}, set: {display: "inline"}}` (the
   band is displayed already and holds regions that rule displays); then
   checked; pressed again → `{element: "band", facet: "regions"}`
   `{display: "none"}`, then `{element: "region"}` `{display: null}`, the
   manifest's rules then that band rule alone.
   Mounted with the block of `bundles/bundle_free_ids` selected, the
   Properties tab shows the table "Bands", headed Band and Visible, five
   rows, each with one checkbox and no tree's box, named "Children of
   every timeline visible" … "Flow control of every timeline visible",
   none disabled, checked as above; a change of Regions journals the one
   command above as one entry and leaves it unchecked; nothing is posted.
11. **The group's reach.** A selected group (its frame alone) lists the
   bundle's rows over the bands its frame holds: one row per facet in the
   default band order, each with one box, named "<band> of every timeline
   in the group visible", whose rule is `{element: "band", facet: F,
   within: G}` (drawing.md section 2.3: it matches what the frame of `G`
   holds at any depth, never the same timeline drawn in an ancestor card
   behind the frame or in another group's frame; section 2.5: every
   timeline's own rule and every rule `within` a timeline outrank it, it
   outranks the bundle's). It reads and writes by the bundle's two rules
   (item 10), its bands those its frame holds, its content rule
   `{element: type, within: G}`; the bundle's press in turn removes a
   group's rule that outranks it at one of its bands and states another
   value, as it removes a tree's. What proves the reach is the cascade
   read back after each press and every command journaled exactly. On
   `bundles/bundle_mixed` (item 10; the groups named through
   `groupNamed`: `P` "Performance" of the roots `performance` (one map,
   two named timestamps) and `score` (two maps, two named timestamps, one
   flow-control element), `F` "Facsimile" of `excerpt` and `page`, no
   region in either; the regions "Verse" and "Chorus" lie in
   `annotations`, ungrouped):
   - `P`'s rows Children, Conversion maps, Markers, Regions, Flow
     control: reach `group`, timeline `null`, group `P`, checked false,
     true, true, false, true, none mixed; hints "Group 'Performance' holds
     no children.", none, none, "Group 'Performance' holds no regions.",
     none; no tree's box, no "From the sources"; each rule `{element:
     "band", facet, within: P}`;
   - with the region "Theme" added to `score` (`theme`, 0 to 4): Regions
     checked; pressed → the one command `{element: "band", facet:
     "regions", within: P}` `{display: "none"}`; then unchecked, not
     mixed, `score`'s own box unchecked, `annotations`' own box still
     checked (its band lies in no frame), the bundle's Regions mixed;
     pressed again → that selector `{display: null}`; checked, the rules
     again as before;
   - after `score`'s own rule `{element: "band", addresses: [{id: "score",
     facet: "conversion_maps"}]}` `{display: "none"}`: Conversion maps
     unchecked, mixed; pressed → that own rule `{display: null}` alone;
     checked; after the tree rule `{element: "band", facet:
     "conversion_maps", within: "performance"}` `{display: "none"}`:
     mixed; pressed → that rule `{display: null}` alone (both outrank the
     group's); checked, the rules again the fixture's;
   - with "Theme", after the bundle's `{element: "band", facet:
     "regions"}` `{display: "none"}`: `P`'s Regions unchecked, not mixed;
     pressed → the one command `{element: "band", facet: "regions",
     within: P}` `{display: "inline"}` (it outranks the bundle's); then
     checked, `annotations`' own box unchecked, the bundle's Regions
     mixed;
   - with "Theme", after `P`'s `{element: "band", facet: "regions",
     within: P}` `{display: "none"}`: the bundle's Regions unchecked,
     mixed (`annotations`' band shows); the bundle's press (showing) → that
     group rule `{display: null}` alone (it outranks the bundle's at
     `score`'s band and states otherwise; the defaults then display every
     band); then the bundle's and `P`'s Regions checked, not mixed, the
     rules again as before;
   - with "Theme", after `{element: "region"}` `{display: "none"}`: `P`'s
     Regions unchecked, not mixed; pressed → the one command
     `{select: {element: "region", within: P}, set: {display: "inline"}}`
     (the band is displayed and holds a region that rule displays); then
     checked, `annotations`' own box still unchecked (its regions stay
     hidden); pressed again → `{element: "band", facet: "regions", within:
     P}` `{display: "none"}`, then `{element: "region", within: P}`
     `{display: null}`, the manifest's rules then `{element: "region"}`
     `none` and that band rule;
   - `F`'s Regions (no band of its frame holds a region): unchecked, not
     mixed, hint "Group 'Facsimile' holds no regions."; pressed → the one
     command `{element: "band", facet: "regions", within: F}` `{display:
     "inline"}`; then checked, the hint unchanged; pressed again → that
     selector `{display: null}`, the rules again the fixture's.
   **An ancestor line's band counts** (drawing.md sections 2.4 and 8.3,
   Bands): an ancestor line drawn in a member's card draws `Aj`'s regions
   band, its one band, which the frame holds, so a group's and the
   bundle's box read each such band holding something (the regions of
   `Aj` that drawing holds, core's listing: those meeting the line's
   stretch) and present as layout records it
   (`ancestorLineBands`), and step 1 of a press reads it as a band of
   `Aj`: it removes `Aj`'s own rule and the rules `within` its ancestry
   (for the bundle's also the group's) that state otherwise. What would
   break it is the band left out (the box reading the frame as holding no
   regions, a press that changes nothing), or `Aj`'s rule left standing
   (a box mixed for ever). On `groups/group_child_member` (the group `G`
   "Second half" of `recording` and `second-half`, a child of `piece`
   offset 8 and 8 long; no region) with `piece`'s region "Cross" [4, 10],
   drawn on `piece`'s ancestor line in `second-half`'s card (the stretch
   [8, 16]), and `piece`'s ancestor card behind the frame, which lays out
   no band:
   - `G`'s Regions and the bundle's: checked, not mixed, no hint (before:
     unchecked, "Group 'Second half' holds no regions." and "Only
     timelines drawn in ancestor cards hold regions.");
   - `G`'s pressed → the one command `{element: "band", facet:
     "regions", within: G}` `{display: "none"}`; then `G`'s and the
     bundle's unchecked, not mixed; pressed again → that selector
     `{display: null}`; checked, the rules again the fixture's; the
     bundle's pressed → `{element: "band", facet: "regions"}` `{display:
     "none"}`, then both unchecked; pressed again → `{display: null}`;
   - with also `second-half`'s region "Inner" [0, 2] and `piece`'s own rule
     `{element: "band", addresses: [{id: "piece", facet: "regions"}]}`
     `{display: "none"}`: `G`'s and the bundle's unchecked, mixed
     (`second-half`'s band shows, the ancestor line's is hidden); `G`'s
     pressed → that own rule `{display: null}` alone; then both checked,
     not mixed, the rules again as before it;
   - with "Inner" and the tree rule `{element: "band", facet: "regions",
     within: "piece"}` `{display: "none"}` (it hides both bands):
     unchecked, not mixed; the bundle's pressed → that rule `{display:
     null}` alone; then checked.
   **Each drawing of a band counts apart**, keyed by its address, its
   group and its holder chain: a timeline that is a member of two groups
   has a band in each frame, which a rule `within` one group reaches
   alone. What would break it is one drawing read for both (the box
   reading checked while the band is hidden in the other frame, a press
   leaving that frame's rule). On `bundles/bundle_groupstamp_shared_member`
   (`t` "Score" a member of both `P` "Performance", beside `u`, and `Pg`
   "Page", beside `v`; no region) with `t`'s region "Motif" [0, 2], the
   one region (only `t`'s bands count, so neither frame's rule is
   reached through another member's band):
   - after `{element: "band", facet: "regions", within: Pg}` `{display:
     "none"}`: the bundle's Regions unchecked, mixed; `P`'s checked, not
     mixed; `Pg`'s unchecked, not mixed;
   - after also the bundle's `{element: "band", facet: "regions"}`
     `{display: "none"}`: the bundle's unchecked, not mixed; pressed → in
     order `Pg`'s rule `{display: null}` (step 1, at `t`'s band in `Pg`'s
     frame) and the bundle's `{display: null}`; then the bundle's, `P`'s
     and `Pg`'s checked, not mixed, the rules again the fixture's.
12. **A band holding inherited maps** (drawing.md section 6.4, Conversion
   maps). A timeline's conversion maps band draws its own maps, then those
   of its ancestors over the part of its span each ancestor's spans; core
   lists each such drawing under the timeline's band, keyed with that
   timeline, at the ancestor map's own address. So the boxes read them as
   the band's: the timeline's own box is checked while one of the maps its
   band holds, inherited ones included, is displayed, and the group's and
   the bundle's read that band like any other a card lays out. Two
   addresses decide what a rule reaches, and the boxes read both: **the
   band's own rule** `{element: "band", addresses: [{id: T, facet:
   "conversion_maps"}]}` hides the band of `T` alone, so the inherited maps
   on `T`'s line and nothing else (the ancestor's line and every other
   descendant's keep theirs), and a rule hiding the ancestor's band leaves
   `T`'s; **the map's own rule** `{addresses: [{id: M}]}` (the map's own
   control's) names the ancestor's map, so it hides `M` on the ancestor's
   line and on every descendant's that inherits it, and every band holding
   `M` reads it hidden. A map `T` inherits is no map of `T`'s own: a
   tree's or own box's content rule (`bandCommands`, step 4) is
   `{element: "map", within: T}` wherever no descendant of `T` holds a map
   of its own, as before inheritance (the inherited maps of the
   descendants are `T`'s, which that rule shows anyway). What proves it
   is the cascade read back after each press, every command journaled
   exactly and the maps each line's axis lists (layout's `axes`, the maps
   drawn at the line). On `styled_score_flow_inner` (`score`, 8 quarters,
   its map `ticks`; its children `a`, its line hidden, and `b`, offset 4,
   4 long, neither holding a map), `b` inherits `ticks` over `[max(0, −4),
   min(4, 8 − 4)] = [0, 4]`, its whole span:
   - `b`'s Conversion maps checked, not mixed, no tree's box (no
     descendant), no hint; `ticks` drawn on `score`'s line and on `b`'s;
     pressed → the one command `{element: "band", addresses: [{id: "b",
     facet: "conversion_maps"}]}` `{display: "none"}`; then unchecked,
     `score`'s own box still checked, `ticks` drawn on `score`'s line
     alone; pressed again → that selector `{display: null}`, checked, the
     rules again the fixture's;
   - `score`'s own Conversion maps pressed → `{element: "band",
     addresses: [{id: "score", facet: "conversion_maps"}]}` `{display:
     "none"}`; then `score`'s own box unchecked, its tree's box mixed
     (`b`'s band shows, `a`'s is absent), `b`'s own box checked, `ticks`
     drawn on `b`'s line alone;
   - after the map's own rule `{addresses: [{id: "ticks"}]}` `{display:
     "none"}` (one `style`): `score`'s and `b`'s own boxes unchecked, not
     mixed, each hinted "None of the conversion maps it holds is
     displayed.", `ticks` drawn on neither line;
   - after `{element: "map"}` `{display: "none"}` (one `style`):
     `score`'s own box unchecked; pressed → the one command `{select:
     {element: "map", within: "score"}, set: {display: "inline"}}` (the
     band is displayed, so its own rule is not written; `b` holds no map
     of its own, so the content rule is the tree's, not one naming
     `ticks`); then `score`'s and `b`'s own boxes checked.
   On `groups/group_child_member` (`G` "Second half" of `recording` and
   `second-half`, offset 8 and 8 long in `piece` of 16; no map) with the
   LinearMap `tempo` added to `piece` by one `add` (quarters to seconds,
   unnamed), `second-half` inherits `tempo` over its whole span (`[max(0,
   −8), min(8, 16 − 8)] = [0, 8]`), drawn on its line in its card, while
   `piece`'s ancestor line in that card and its ancestor card behind the
   frame lay out no conversion maps band:
   - before the `add`: `G`'s Conversion maps unchecked, not mixed, hinted
     "Group 'Second half' holds no conversion maps.";
   - after it: `G`'s and the bundle's checked, not mixed, no hint;
     `G`'s pressed → the one command `{element: "band", facet:
     "conversion_maps", within: G}` `{display: "none"}`; then `G`'s and
     the bundle's unchecked, not mixed, `tempo` drawn on no line; pressed
     again → that selector `{display: null}`; checked, the rules again as
     before;
   - after `piece`'s own rule `{element: "band", addresses: [{id: "piece",
     facet: "conversion_maps"}]}` `{display: "none"}`: `G`'s and the
     bundle's still checked, not mixed, `tempo` still drawn on
     `second-half`'s line (the rule hides `piece`'s band, which no card
     lays out, never `second-half`'s).
   What would be wrong: a child's band read as empty (its box unchecked,
   the group holding "no conversion maps"), the band's own rule hiding the
   map on the ancestor's line or the ancestor's band rule hiding it on the
   child's, a box reading checked while the map's own rule hides it, or a
   root's content rule naming its maps by address because its children
   inherit them.

## A timeline's line thickness (`inspector-line-width.test.ts`)

A selected timeline (its line, its card or one of its bands, every
timeline alike) shows a Line thickness field in the Properties tab: the
`stroke-width` its line is drawn with, read from the block's drawing as
the canvas shows it, and written by one `style` whose rule addresses that
line alone. The line of a timeline `T` has the address `{id: T}`
(TimeToShare's `docs/drawing.md`, section 2.2), so the selector
`{addresses: [{id: T}]}` matches the line of `T` and nothing else
(section 2.3: never its bands, cards or wedges). The expected widths are
derived from the specification: the defaults layer sets `stroke-width` 3
on every `timeline` and `child` element (section 4), the manifest
`bundles/bundle_ungrouped` holds no rule, so every line there is drawn 3
wide; a rule naming `addresses` outranks the defaults' (section 2.5). Its
three ungrouped roots are `pages`, `recording` and `score`. The manifest
`nested` holds the root `clt_1` with the children `clt_2` and `clt_3`,
siblings drawn as `child` lines in the card of `clt_1`, all 3 wide.

1. **Shown.** Selecting the line of `score`, its card `{id: score, part:
   [card]}` or its band `{id: score, facet: markers}` shows one field
   labelled "Line thickness", `step` 0.5, `min` 0, reading `3`, and no
   Default button; the child `clt_2` of `nested` reads `3` too. Two timelines selected together (`score` and
   `recording`), the bundle, and nothing selected show no field.
   What would be wrong: the field reading the initial value 1 the defaults
   override, or a field for a selection naming several timelines.
2. **Set.** Changing the field of `score` to `5` journals exactly one
   command, `{type: "style", select: {addresses: [{id: "score"}]}, set:
   {"stroke-width": 5}, blocks: [A]}`; then the block's drawing draws the
   `timeline` element `{id: score}` 5 wide, while `recording` and `pages`
   stay 3; the field reads `5` and Default is offered. Changing it to
   `2.5` gives 2.5 exactly (a half step). In `nested`, setting `5` on the
   child `clt_2` journals `{type: "style", select: {addresses: [{id:
   "clt_2"}]}, set: {"stroke-width": 5}, blocks: [A]}` and draws the
   `child` line of `clt_2` 5 wide, its sibling `clt_3` and its parent
   `clt_1` staying 3.
   What would be wrong: a rule reaching other timelines (`element:
   timeline`, `within`), a width rounded to the step, or several commands.
3. **Reset.** Default journals `{type: "style", select: {addresses:
   [{id: "score"}]}, set: {"stroke-width": null}, blocks: [A]}`; the
   manifest then holds no rule with that selector, the line is drawn 3
   wide again, the field reads `3` and Default is gone. Emptying the field
   sends the same command.
4. **Undo.** After setting 5, the store's undo draws `score` 3 wide again
   and the field reads `3`; redo draws it 5 wide.
5. **Refused input.** A negative width (`-1`) journals nothing and the
   field reads `3` again; so does a value equal to the drawn one, which
   would state nothing new.

## The element index of the Properties tab (`inspector-element-index.test.ts`)

The display controls and the band list read the keys of a manifest's
elements (core's `indexOf(manifest).elements`) many times per selection:
the keys a rule names, what a band holds, whether a descendant holds
something. On a manifest of thousands of timelines a pass over every key
for each read made one selection cost a fifth of a second. They read an
index made once per manifest instead, whose lists each hold the keys that
meet one condition, in the manifest's order; every read then filters such a
list by the same test it applied to every key, a test that implies the
list's condition, so it gives what the pass over every key gave, key for
key and in order. What is proven is the index against its definitions, a
filter of every key (or one pass grouping every key) for each list:

1. On every manifest fixture: the index is made once (the same object for
   the same manifest) over the same keys; the keys at each address and
   at an address naming nothing, and the keys of each type and of `jump`
   (in a fixture without jumps, none), are those of every key with that
   address or type; each key's address key is core's `addressKey` of its
   address.
2. For every timeline a key belongs to, and an ID naming nothing: its
   ancestry is core's (a virtual timeline's itself); its keys, those of
   its children (the timelines whose ancestry ends with it and one more),
   those of its tree (where it is the root), and those of each type a
   selector `within` it matches (the filter of every key by core's
   `selectorMatches` of `{within: id}` itself, whose reach the index reads
   from core) equal the filters of every key; and
   so for each group and each virtual timeline a key names as its frame's
   (`group`) or its windows' (`window`). The facets held below it, for a
   test function giving regions, maps and wedges their bands, are those
   some key of a timeline other than itself whose ancestry holds it is
   given.
3. The keys at several addresses, every other address of the manifest
   named twice in reverse order, are those of every key at one of them,
   each place in the manifest's order once.
4. On core's edition skeleton (`tests/skeleton.ts`) the same, item 2 for
   the root, its three parts and the first three timelines of the second
   part's first page (the page, its first accolade and that accolade's
   first measure): the definitions pass over every key once per timeline,
   so all 4,960 would take minutes.

5. **One reading per view and block.** What the band list reads of a
   block (its cascade, the styles and bands present it caches, its
   drawing at the pane) is kept for the view, the block, the pane and the
   pane's settled size; counted through a passthrough mock of the
   writers' `drawingOf` on `bundles/bundle_mixed`, from after the
   selection is resolved (which draws as well), so only the band list's
   drawings are counted: the band list of
   `score` draws the block once, then that of `performance` and that of
   `score` again in the same view draw it 0 times (the same rows); after a
   `set` of the block's `x` (a new view and block) the band list of `score`
   draws it once more.

The display controls' answers on the fixtures are those the sections above
derive (`inspector-display.test.ts`, `inspector-band-list.test.ts`,
`inspector-bands.test.ts`), unchanged.

## The bundle's timeline list (`inspector-timeline-list.test.ts`)

A selected bundle lists in the Properties tab the cards its block holds
(TimeToShare's drawing specification, section 8.1): each group's frame,
each ungrouped root's card, then each virtual timeline no group names,
whose card is drawn only while the block's `places` holds its ID (section
8.10). A virtual timeline's row and a root's row have a Visible checkbox:
a virtual card is hidden as Delete on the canvas hides it (its place
unstated, core's `hideCommand`), a root by the one rule the
deletion dialog's "Hide instead" writes for it (the arranger's
`rootDisplayCommand`: `display: none` on its card, its line and its five
bands, section 2.4), and both are shown again from here; a frame is drawn
while its group exists, so its row offers no control and reads "Always
drawn". A group's members are reached through the group. The
oracle is the fixture's own groups, roots and virtual timelines and the
block's `places` after each command. Each fixture is held in block
`0000000000`; a workspace written from fixtures states no place.

1. **Which selection lists timelines.** The block alone lists; nothing, a
   timeline's card, and the block with a card list none (`null`).
2. **Rows in drawing order.** On `groups/virtual_member` (group
   `performance` of the virtual timeline `allegro_default` and the root
   `recording`, the root `allegro`, virtual timelines `allegro_by_hand`,
   `allegro_default`, `allegro_single`): Group "Performance", Timeline
   "Allegro", Virtual timeline "Allegro, practice", Virtual timeline
   "Allegro, single" (`recording` and `allegro_default` are members,
   reached through the group); the group without Visible, the root
   checked, the virtual ones unchecked.
3. **Visible shows and hides a virtual timeline's card.** On
   `flow/virtual_cards` (root `allegro`, virtual timelines
   `allegro_by_hand`, `allegro_default`, `allegro_single`, none placed):
   checking `allegro_single` → `{type: "set", changes: [{target: {block:
   A, id: "allegro_single"}, values: {place: {scale: 1}}}]}` (its default
   place, section 8.6), accepted; the block's `places` then holds
   `allegro_single` `{scale: 1}`, the row checked. After a drag would
   have placed it (`set` `place` `{x: 40, y: 300}` on `allegro_by_hand`),
   unchecking it → `{type: "set", changes: [{target: {block: A, id:
   "allegro_by_hand"}, values: {place: {x: null, y: null}}}]}`, the
   command Delete stores for a virtual card, accepted; `places` then holds
   no `allegro_by_hand`, the row unchecked.
4. **Visible hides and shows a root.** On `flow/virtual_cards`, `allegro`
   checked; unchecking it → `{type: "style", select: {addresses:
   [{id: "allegro", part: ["card"]}, {id: "allegro"}, {id: "allegro",
   facet: F} for each of the five facets in `FACETS` order]}, set:
   {display: "none"}, blocks: [A]}`, accepted; the manifest's `rules`
   then end with that rule and the row is unchecked; checking it → the
   same command with `display: null`, accepted, after which `rules` are
   as before and the row is checked.
5. **The panel.** With the block of `groups/virtual_member` selected, the
   Properties tab shows a table captioned "Timelines", headed Card and
   Visible, the rows of item 2 ("Group Performance", "Timeline Allegro",
   …), "Always drawn" in the group's Visible cell, checkboxes named
   "Allegro visible" (checked), "Allegro, practice visible" and "Allegro,
   single visible", and
   below it the note naming how a group's members are reached. A change
   of "Allegro, single visible" journals the command of item 3 for it and
   leaves the checkbox as stored until the store has taken it (then
   checked); nothing is posted. With a timeline's card selected no table
   is shown.

## The Regions tab (`inspector-regions.test.ts`)

The tab lists the regions of the selected timeline and of its
descendants; every edit is one command on a region's address, what the
store does with it being core's. Rows are read from the manifest the
store holds (canonical order), values written in the axis's number type
as Copy writes them, with the axis's pretty unit. `styled_score_flow_inner`
is held in block `A` = `0000000000`, and one `add` gives its child `b` the
region `{id: "motif", name: "motif", start: [1, 1], end: [3, 1]}` (an ID
of the test's own, not a minted one); `flow/sonata_exposition` (three
atomic sections of `score`) and `unknown_length` are each held alone.

1. **Which timeline is listed.** The card, the line or a band of `score`,
   the region `intro`, its label (`{id: "intro", part: ["label"]}`), and
   `intro` with its label list `score`; the line of `b` and `motif` list
   `b`. Nothing, the block, the lines of `score` and `b` together, `intro`
   with `motif`, and the flow-control element `da-capo` list nothing
   (`null`), and the panel says "Select a timeline, its card or one of its
   regions to list its regions."
2. **The rows.** `score`: a section without a heading, one row `intro`:
   name "intro", type empty (no `type` statement), start "0", end "2",
   unit "♩", editable, its removal `{type: "remove", targets: [{block: A,
   id: "intro"}]}`; then the section headed "b" (its name is null, so its
   ID), one row `motif`: "motif", start "1", end "3". `a` holds no region
   and has no section. `b` alone: its one section, without a heading. On
   `sonata_exposition`, `score`'s rows `region_1`, `region_2`,
   `region_3` (read through the store, never pasted) are named A, B, C,
   typed "Atomic section", from 0 to 12, 12 to 16 and 16 to 24, read only,
   without a removal.
3. **The marked rows** are those of the selected regions: `intro` and
   its label select `intro`; the card of `score` selects none.
4. **Add region** adds a region over the whole selected timeline, from 0
   to its length, or to its reach where its length is unknown, without an
   ID, which core gives: `score` → `{type: "add", into: {block: A, id:
   "score"}, region: {start: [0, 1], end: [8, 1]}}`; `b` → `end: [4, 1]`;
   `unknown_length`'s `score` (no length; its child `coda` at 10, 4 long,
   reaches 14) → `end: [14, 1]`.
5. **Field edits** (`regionFieldCommand`): on `intro`, the name "Intro" →
   `{type: "set", changes: [{target: {block: A, id: "intro"}, values:
   {name: "Intro"}}]}`, an empty name → `{name: null}`, "intro" (the
   stored name) → `null` (nothing to send); start "1/2" → `{start: [1,
   2]}`, " 0 " (the stored text, blanks trimmed) → `null`, end "2.5" →
   `{end: [5, 2]}` (a decimal is the exact value it spells); start "x" →
   refused before dispatch with core's words for the axis, `"x" is no
   fraction value; write an integer, n/d, a b/c or a decimal`, at
   `['{"block":"0000000000","id":"intro"}', "start"]`.
6. **The panel** (mounted with the store, its resolved selection and a
   recorder of `onselect`): `score`'s card selected shows two sections, the
   second headed "b"; each row its ID and, for an editable one, the fields
   Name, Start and End holding its values, the unit "♩" beside Start and
   End, and a button "Remove region <name>". A click on the head of
   `motif`'s row calls `onselect` with `[{block: A, id: "motif"}]`; with
   `intro` selected its row's head is pressed (`aria-pressed` "true") and
   the row marked (`selected`), `motif`'s not. Typing "Intro" into
   `intro`'s Name and Enter journals item 5's `set`; typing "3" into its
   Start and Enter is refused by the store (an end before its start), the
   store's message shown below the field, the field `aria-invalid`, its
   draft kept, nothing journalled; Escape drops it and shows "0" again.
   "x" in Start and Enter shows the refusal of item 5. Remove journals the
   removal of item 2 and the row is gone. Add region sends exactly item
   4's `add` to the store, and the status line below the list shows the
   store's refusal, if any, else nothing. On `sonata_exposition` the rows
   hold no field and no Remove button, their values shown as text ("A",
   "0 ♩", "12 ♩") with the type "Atomic section".
7. **The list stays** (the timeline listed before, `{block: A, timeline:
   "score"}`, given to `regionsOf`): `motif` (a region of `b`, listed under
   `score`), `intro`, `intro` with `motif`, and `motif`'s label list
   `score` again, its sections those of item 2, `motif` marked where
   selected; the line of `b` (a timeline, not a region) lists `b`; with
   `b` listed before, `intro` (not under `b`) lists `score`; with `score`
   listed in another block, or a timeline the manifest no longer holds,
   `motif` lists `b`. In the panel, with `score`'s card selected, a press
   on `motif`'s head and the selection becoming `motif` leave both
   sections, `motif`'s row marked; typing "Motif" into its Name and Enter
   journals `{type: "set", changes: [{target: {block: A, id: "motif"},
   values: {name: "Motif"}}]}`, and the list is still `score`'s, the field
   showing "Motif". Selecting the line of `b` then lists `b` alone. What
   would be wrong: the list narrowed to `b` on pressing `motif` (the
   finding this guards), or kept for a selection naming a timeline.

## The Elisions tab (`inspector-elision.test.ts`)

Eliding is a property of what lies under a root and of a group's frame
(drawing.md §§2.4, 8.8, 8.9). The last tab of the inspector, Elisions,
holds up to three parts, each a block of its own: the **root's block**, wherever every inspected
thing is a timeline, a card, a part of either or an elision, all under one
root `R` drawn in an ancestor card or as an ungrouped root; the **group's
block**, wherever every inspected thing lies in one group `G`'s frame (the
frame or its title, a member card, a timeline lying in `G`, a group
elision), and in `G`'s group editor with nothing selected; and the **form**
of one selected elision. What a mode resolves to, the proportion `r`, the
depths and every gap's coordinates and widths are read from the exposure
the drawing gives of the card or frame (`Drawing.elisions`, layout's,
which derives its numbers from drawing.md §8.9); the tab never lays
anything out and never draws a trial. A root's mode, its settings and
whether its ancestor cards are drawn are one `style` of the root's rule
`{addresses: [{id: R, part: [card]}]}` in block `B`, whether a frame draws
its group's elisions one `style` of `{addresses: [{id: G}]}`; every action
sends one command, so one journal entry, the one exception named below.
What it needs and nothing more is offered (start, end and display per
elision; the mode once per card; whether a frame draws its elisions): a
stored elision's width is set on the canvas by its handles, never in the
tab.

**The initial mode.** The cascade's initial `elision-mode` is the
specification's and layout's (drawing.md section 2.5), never the
editor's: no rule stated reads as what layout resolves. So that the
values below do not hang on it, every ancestor-card fixture is opened with
one workspace rule, `{select: {element: ancestor_card}, set:
{elision-mode: auto}}`, stated by one `set` of the workspace's
`graphical` (the layer the specification's deriving examples name), under
which `piece` derives and `score` draws its stored elisions; the one test
of Custom from Full states `custom` there instead, the initial value.
Where a rule of the workspace or another rule of the manifest states
`elision-mode`, Custom states `{elision-mode: custom}`; only where the
root's or frame's own rule is the one stating it does Custom remove it
(`{elision-mode: null}`), the initial value `custom` being left.

The oracles are three fixtures, every one drawn in block `B` =
`0000000000`:

- `groups/group_elided_inside`: the root `piece` (64 ♩, children `first`
  32 at 0 and `second` 32 at 32), the member `excerpt` (8 at 8 in
  `first`), drawn Proportional by `auto` with nothing stored: `r = 1/7`
  (binary64 `0.14285714285714285`, the field "0.142857", six decimals),
  chain `piece`, `first`, both depths chosen, its default gaps `first` 0–8
  (a whole piece, drawn `400 r`), `first` 16–32 (`800 r`) and `second`
  1–31 (`1600 r − 100`, its ends 1 ♩ = 50 each kept), in binary64
  57.14285714285714, 114.28571428571428 and 128.57142857142856 (§8.9's
  worked numbers, 50 canvas units per quarter).
- `bundles/bundle_elisions_stored`: `score` (64 ♩) behind `group_1`'s
  frame, protected span 16–24 (the member `theme`), Custom by `auto` with
  its card elisions in canonical order `elision_1` (on the hidden `coda`,
  drawn nowhere), `elision_4` 0–20 `{ratio: 0.5}` (clipped to 0–16,
  natural 800, drawn 400), `elision_5` "Development" 32–48 `{span: 4}`
  (natural 800, drawn 200, display `[name]`) and `elision_6` 40–56
  `{canvas: 30}` (clipped to 48–56, natural 400, drawn 30); `session`
  drawn Full by its rule `elision-mode: full`, its card elision
  `elision_7`; the ungrouped `page` (1754 px, int) with `elision_2`
  "Appendix" 600–1754; the group `group_1` "Theme" (members `theme`,
  `take`, `recording`) with its one group elision `elision_3` on
  `recording` (seconds, float) 0.0–2.0, standard gap, display `[ellipsis,
  coordinate]`, which the frame elides on every member: `theme` 0–8/5,
  `score` 16–88/5, `take` 0–5.1, `session` 30–35.1 (layout's `members`).
- `groups/group_elided_members`: group `group_1` "Theme", members in
  display order `excerpt` (16 ♩ at 16 in `piece`), `voice`, `sketch`; its
  group elisions `elision_1` "Development" on `excerpt` 2–8 (standard gap,
  natural `400 × 6/16 = 150`) and `elision_2` on `phrase` 2–6; `piece`
  drawn Proportional, `r` 0.31083333333333335 ("0.310833"), chain
  `piece` alone. The frame is 400 long; `elision_1` elides `piece` 18–24,
  `voice` 3–12 and `sketch` (unknown length) nothing.

**Where.** In `group_elided_inside` the root's block is offered for the
card `{id: excerpt, part: [card]}`, the child `{id: first}`, the root
`{id: piece}` and the default elision `{id: second, part: [elision]}`,
always titled `Parent timeline "Piece"` with the options Full,
Proportional, Custom and the checkbox "Draw behind its groups" ticked; not for `recording` (a root member: no ancestor
card), the block, `group_1`, or `excerpt` with `recording` (two roots).
The ungrouped `page` is titled `Elisions of "Page"` with Full and Custom
and no checkbox. The group's block, `Elisions in group "Theme"` with its
checkbox "Draw the group's elisions" ticked, is
offered in `bundle_elisions_stored` for `{id: theme}` (a member),
`{id: group_1}` (the frame), `{id: elision_3}` (a group elision) and,
with nothing selected, `group_1`'s editor; not for `score` (an ancestor
lies in no group through its member), `page`, nor with nothing selected
outside an editor. `elision_3` offers no root's block (`recording` is a
member: no ancestor card).

**Blocks, collapsed.** What proves the presentation is the accessibility
tree and the open state, never the look: each part is a tile (a
`section` labelled by its heading) whose heading holds one disclosure
button, `aria-expanded` and `aria-controls` naming the region that
follows it, `hidden` while collapsed. The button's accessible name is the
kind word, the title and one line of essentials, so a timeline's block and
a group's are told apart by their names alone: `Timeline`, the title, the
mode, and in Custom the count ("Custom, 3 elisions"), `Hidden` where its
ancestor cards are hidden; `Group`, the title, "Custom" where the frame
draws its elisions and "Full" where not, and the count; `Elision`, the title, the stretch From–To with the
unit, a default elision's followed by ", automatic". Mounted for
`{id: excerpt}` of `group_elided_members` (a member of `group_1` whose root
`piece` draws an ancestor card), the tab shows two blocks, named
`Timeline Parent timeline "Piece" Proportional` and `Group Elisions in
group "Theme" Custom, 2 elisions`. Collapsed at first: for `{id: piece}`
of `group_elided_inside` the one block's button reads `aria-expanded`
"false" and its region is hidden. Open without a click where a block holds
the selected elision: `elision_5` (a card elision of `score` in
`bundle_elisions_stored`) opens the timeline's block and the form's;
`elision_3` (a group elision) the group's block and the form's, no
timeline's block being offered; the default `{id: second, part: [elision]}`
(inside) the timeline's block and the form's. A click toggles one block
and no other. What is opened is kept per block in the inspector's
`PropertyDrafts`: mounted in the inspector, the timeline's block of
`piece` opened, then Properties chosen and Elisions again, it is still
open; mounted again with the same drafts (the drawer closed and opened),
still open. A block holding the selected elision keeps its own state for
that selection: with `elision_5` selected, the timeline's block closed by a
click stays closed while `elision_5` stays selected, and `score` selected
alone then shows its block collapsed, the state of the block holding no
selection.

**A block worked in stays open.** What proves it is the open state the
user meets after the selection has left the block, read with the same
drafts in a panel mounted again for the block's timeline (deleting the
selected elision empties the selection, so the tab shows nothing until
something is selected again). With `elision_5` selected, its timeline's
block open by the selection alone, each of the form's Delete elision, the
`×` of `elision_5`'s row and the timeline's Remove all sends its one
`remove` and leaves the block open: `score` selected afterwards shows
`Timeline Parent timeline "Score" Custom, 2 elisions` (after Remove all,
which leaves nothing stored, `… Proportional, 3 gaps drawn`, the mode the
card falls back to and the three gaps it then derives, which no row lists
(see "What the card draws" below)) with `aria-expanded` "true" and its region shown, where without
the action it shows collapsed. A block never acted in stays as its own
key says: in `group_elided_members`, `elision_1` (a group elision of
`excerpt`) selected, its group's Remove all sent, then `excerpt` selected
shows the group's block open and the timeline's block, which was never
touched and holds no selection, collapsed. The other handlers keep it
open alike, with `elision_5` selected: the mode Full (one `style` of
`{elision-mode: full}` on `score`'s card, summary
`Full`), Add elision (one `add` into `score` of `[112, 3]`–`[152, 3]`,
as under "Read", summary `Custom, 4 elisions`) and the click on the
first row (no command, `elision_4` handed to the selection, summary
`Custom, 3 elisions`) each leave `score`'s block expanded with its
region shown. An explicit close wins over an
earlier action: after the Delete above, the timeline's block of `score`
closed by a click stays closed when `score` is selected again. So does
a close made while the block still holds the selected elision, where
its button writes the block's own key besides the pair: with
`elision_5` selected, the `×` of `elision_4`'s row (one `remove`,
summary `Custom, 2 elisions`) or the mode Full, then the block closed
by its button, `score` selected alone shows the block with
`aria-expanded` "false" and its region hidden; without that write it
reopens. The group's block alike: `elision_3` selected, the frame's
checkbox unticked (one `style` of `{elision-mode: full}` on `group_1`),
the group's block closed, `theme` selected shows `Group Elisions in group
"Theme" Full, 1 elision` collapsed, and the timeline's block of `score`
collapsed, never touched.

**Nothing to configure.** With nothing to configure (nothing selected
outside an editor in `bundle_elisions_stored`, or the block alone
selected where it draws no ancestor card, `bare`) the tab shows only
"Select one timeline, card or group frame to edit its elisions.", which is
also true of a selection lying in several roots or blocks.

**Read.** `piece` (inside): mode Proportional; Proportion Automatic,
"0.142857" (held beside it exactly, `0.14285714285714285`); Rows Automatic, the depths deepest first `2` "First, Second"
and `1` "Piece", both chosen; Show exactly the `elision-display` layout
resolves for the card (its initial value is the specification's and
layout's, never the editor's), its words pressed; no list. `score`:
mode Custom; three rows, name, timeline, stretch: "—" Score "0–16 ♩",
"Development" Score "32–48 ♩", "—" Score "48–56 ♩" (the pieces drawn,
`elision_1` none); Remove all one `remove` of `elision_1`, `elision_4`,
`elision_5`, `elision_6` (every card elision of `score`, drawn or not);
Add elision one `add {into: {B, score}, elision: {start: [112, 3], end:
[152, 3]}}`: the middle third of the longest stretch outside the
protected span, 24–64. `session`: mode Full. `page`: mode Custom, one row
"Appendix" Page "600–1 754 px", Add `{start: 585, end: 1169}` (the middle
third of 0–1754, 584 2/3–1169 1/3, inside to whole pixels on an int
axis). The group's block of `bundle_elisions_stored`: mode Custom, "1
elision", one row "—" Recording "0″–2″", Remove all one `remove` of
`elision_3`; Add from the member `theme` `{into: {B, theme}, elision:
{start: [8, 3], end: [16, 3]}}`, from `recording` `{start:
3.3333333333333335, end: 6.666666666666667}` (doubles on a float axis);
of `group_elided_members` from the frame: "2 elisions", rows
"Development" Excerpt "2–8 ♩" and "—" Phrase "2–6 ♩", Add into the first
member `excerpt` `{start: [16, 3], end: [32, 3]}`.

**What the card draws** (drawing.md §§8.8, 8.9; read from layout's
exposure of the card, `Drawing.elisions`, never computed again). The
root's block lists every gap its card draws, from the left, each with
what draws it ("stored", "derived", "carried from its group", "cut by the
arrangement"), its timeline's name and its elided stretch, and, for a cut,
the groups it lies between (`between "G1" and "G2"`, `before "G"` or
`after "G"` beyond the outer anchors). What proves it, unmounted:
- `score` (stored, Custom): stored "Score" "0–16 ♩"; carried from its
  group "Recording" "0″–2″" (`elision_3`, `group_1`'s group elision on
  `recording` 0.0–2.0, carried into the ancestor card behind its frame);
  stored "32–48 ♩"; stored "48–56 ♩" (`elision_1` on the hidden `coda` is
  drawn nowhere, so not listed). A list of the stored elisions alone
  would miss the carried gap.
- `piece` (inside, `auto` resolving to Proportional): derived "First"
  "0–8 ♩", derived "First" "16–32 ♩", derived "Second" "1–31 ♩" (the
  three gaps the Custom switch below stores), as many as layout's
  exposure of the card holds.
- `session` drawn once (Drawn once, below): one cut, "Session" "33″–44″"
  `between "Exposition" and "Recapitulation"`.
The summary counts the gaps where no row lists them: under Proportional
and Drawn once it reads `…, N gaps drawn`: `piece` (inside) `Proportional,
3 gaps drawn`; `piece` (members) `Proportional, 4 gaps drawn` (two
derived, the two group elisions carried), `…, 2 gaps drawn` once the
group's Remove all removed them; `session` drawn once `Drawn once, 1
elision, 1 gap drawn` (the one cut; the stored elision is counted and
kept, not drawn). Where every drawn gap were left out of the summary, a
card drawing gaps would read as eliding nothing, which is the defect this
proves fixed.

**Automatic** (drawing.md §8.9, Modes: `auto` is `custom` where a stored
card elision lies on the root or below it, else `proportional`). A card
that reads a mode (neither hidden nor drawn once) has the checkbox
"Automatic", ticked where the cascaded `elision-mode` is `auto`. Read:
`piece` (inside) ticked, its click sending one `add` of the derived gaps
then `style` `{elision-mode: custom}` on `{id: piece, part: [card]}`;
`score` (stored, `auto` resolving to Custom) ticked, its click sending the
`style` alone (nothing derived to store); `session` (stored, its rule
Full) unticked, its click sending `{elision-mode: auto}`, one entry, after
which it is ticked. Mounted, on `piece` (inside): unticking adds two
journal entries, the `add` with the IDs the store's seeded minter gives
(`storeMints`) and the `style`; the box is unticked and the mode reads
Custom; the drawn gaps now all read "stored" with the stretches they had as
derived, the Custom rows list the same three, and every gap's edges `x1`,
`x2` in the drawing equal those before (the view does not jump). The `×`
of the first row then sends one `remove` of the first minted ID, leaving
two rows. Three undos give Automatic ticked, Proportional and three
derived gaps back: the click is two journal entries, the store and then the
mode, so two undos undo it (the third undoes the `×`). Where the derived
gaps cannot be stored (layout's `defaultsStored` answers "The
automatic elisions cannot be stored."), unticking is refused as a whole, so
the view does not jump. No manifest the schema accepts gives such a gap
(every derived edge lies exactly on its axis), so the test has
layout answer that refusal (a pass-through mock of layout's entry,
answering as layout does everywhere else): `piece` (inside) reads
ticked, no commands and that reason; mounted, its click dispatches nothing,
the journal keeps its length, the box stays ticked, the mode reads
Proportional, the three gaps still read "derived", and the timeline's block
shows the message. A drawn-once card has no switch: its line says the
arrangement cuts its line between the groups, and its cuts are listed,
never stored (see Drawn once).

**The block's switch** (drawing.md §8.9, Modes; §2.5, the cascade).
With the block itself the one selection, the tab holds the **block's
block** (kind word "Block", the block's name as its editor goes by it,
"Anonymous bundle" for `group_elided_inside`, open without a click)
wherever the drawing records an ancestor card that reads a mode (not
hidden, not drawn once): one checkbox "Automatic elisions on the faded
tracks", ticked where every such card without its own root rule stating
`elision-mode` reads `auto` from the cascade (layout's exposure `mode`),
else read from the manifest's own rule `{element: ancestor_card}`. Its
click is one `style` of that rule in block `B`, `{elision-mode: custom}`
unticking, `{elision-mode: auto}` ticking, so the manifest holds that one
rule however often it is clicked, and it stores nothing: unlike a root's
Automatic, no derived gap becomes a stored elision, so the unticked
variant is the true scale, which is what proves the two variants apart.
The oracle of what each card draws is layout's exposure of `piece`'s
ancestor card, never the editor's reading. On `group_elided_inside`
opened under the workspace rule `auto`: ticked, summary `Automatic`;
unticking adds one journal entry, the command `{type: style, select:
{element: ancestor_card}, set: {elision-mode: custom}, blocks: [B]}`,
the manifest's `graphical.rules` hold exactly one rule of that select,
`piece`'s exposure reads mode `custom`, drawn `custom`, no gap, and the
box reads unticked, summary `Custom`; ticking adds one entry
`{elision-mode: auto}`, still one rule of that select, `piece` reads
mode `auto`, drawn `proportional`, three derived gaps; undo gives
unticked and `custom` back, redo ticked and `auto`. Opened without the
workspace rule (the initial `custom`), the box reads unticked, and
ticking adds the one rule `{elision-mode: auto}`, after which `piece`
derives its three gaps. A root's own rule outranks the block's (an
address outranks an element, §2.5): after unticking the block's switch,
`piece`'s own Automatic reads unticked, its click sends its one
`{elision-mode: auto}` on `{id: piece, part: [card]}` (nothing to store
under Custom with nothing stored) and `piece` reads `auto` with three
derived gaps while the block's rule still states `custom`; the block's
box, every card now under its own rule, reads the block's rule, unticked.
A block drawing no ancestor card (`bare`), selected, keeps the hint below;
a selection of anything but the block itself shows no block's block.

**Switch** (drawing.md §8.9, Modes; each one command, one entry,
mounted). On `piece` (inside): Full sends `{type: style, select:
{addresses: [{id: piece, part: [card]}]}, set: {elision-mode: full},
blocks: [B]}`, after which the mode reads Full; undo gives Proportional
back. Unticking "Draw behind its groups" sends `set: {display: none}`:
the drawing records no ancestor card of `piece`, the summary reads
`Hidden` and the block offers no mode (a hidden card reads none); ticking
it again sends `{display: null}`, which leaves the rule empty, so the
manifest holds no rule, and Proportional is shown again. Proportional →
Custom with nothing stored is one `add {into: {block: B}, elision: [...]}`
of the three default gaps as drawn: `first` `[0, 1]`–`[8, 1]` `{canvas:
57.14285714285714}`, `first` `[16, 1]`–`[32, 1]` `{canvas:
114.28571428571428}`, `second` `[1, 1]`–`[31, 1]` `{canvas:
128.57142857142856}`, each `display` the card's resolved
`elision-display` as layout exposes it); the mode then reads Custom
(`auto`, the stored ones there) with those three rows, and Remove all, one
`remove` of the three, gives Proportional back. With stored elisions
(`score`) Full sends `{elision-mode: full}`, and Custom then
`{elision-mode: custom}` (the workspace's rule states a mode too, so
Custom states it), the stored ones back; Proportional sends
`{elision-mode: proportional}`. Under the initial `custom` stated by the
workspace, Full then Custom on `piece` sends `{elision-mode: custom}`
alike, starting from full timelines; with no other rule stating a mode,
Custom after Full sends `{elision-mode: null}` (a placed virtual card,
below). The frame's checkbox unticked sends `{select: {addresses: [{id:
group_1}]}, set: {elision-mode: full}}`, ticked again `{elision-mode:
custom}` (`bundle_elisions_stored`, opened without the workspace rule,
still states `session`'s mode in another rule). A root that is a
member of one group (`piece` made the one member of a new group `group_2`
"Whole" by one `add`) offers Custom with `aria-disabled="true"` and the
visible hint `Custom: its elisions belong to group "Whole"`; choosing it
sends nothing. The one exception to one entry: Proportional → Custom
where the cascaded mode is `proportional` (stated by a rule, not `auto`)
adds the defaults and then gives the rule the mode `custom` (two entries:
`piece` made Proportional by its own rule before the tab is shown, then
Custom: the `add`, then `{elision-mode: custom}`, three rows listed).

**Settings** (Proportional, each one `style` of the root's rule).
Unticking Proportion's Automatic sends `{elision-proportion:
0.14285714285714285}`: the proportion the drawing takes, exactly, never
the field's six decimals, so the derived gaps stay where they were drawn
(every gap of the card's exposure has the same `x1` and `x2` before and
after); Automatic then reads unticked and the field holds "0.142857";
typing `0.5` and Enter sends `{elision-proportion:
0.5}`; `2` is refused with "2 is no proportion: write a number above 0
and at most 1", the field `aria-invalid`, nothing sent; ticking Automatic
sends `{elision-proportion: null}`. Unticking Rows' Automatic sends
`{elision-depths: "1 2"}`; then unchecking depth 2 sends
`{elision-depths: "1"}`, after which depth 1, the last chosen, is
disabled. Show's Lines (`continuation`, in no initial display) sends
`{elision-display: "<the resolved words> continuation"}`, in canonical
order; with the rule stating `elision-display: ellipsis`, Ellipsis alone
is pressed and sends `{elision-display: none}`.

**At the canvas's pane.** The automatic proportion depends on the pane
the canvas is drawn at (drawing.md §8.9, `B`), and the editor shares the
canvas's pane with the inspector's tabs through component context. Mounted
with a `Pane` measured at 1100 × 800 on `group_elided_inside`
(`elision-proportion: auto` on `piece`'s ancestor card), the panel's
Proportion shows the six-decimal text of the proportion of the drawing the
canvas shows at that pane (the writers' `drawingOf` with that pane, the
oracle), which differs from the paneless drawing's 1/7; unticking
Automatic states that drawn proportion exactly.

**A selected elision.** The form reads the elision from the manifest
and, for a group elision, what else it elides from the gap the drawing
draws of it (layout's `members`); it offers From, To, Show and Delete,
never a width.
- `elision_5`: title `Elision on "Score"`, From "32", To "48", unit ♩; no
  Also elides; no width field in the form.
- `elision_1` of `group_elided_members`: title `Elision on "Excerpt"`;
  Also elides Piece "18–24 ♩", Voice "3–12 ♩", Sketch "—".
  `elision_3`: From "0.0", To "2.0", unit s; Also elides Theme "0–1 3/5 ♩",
  Score "16–17 3/5 ♩", Take "0″–5.1″", Session "30″–35.1″".
- Commands (mounted, each one entry, each on `elision_5` as the fixture
  stores it): From `33.5` and Enter
  is one `set` of `start: [67, 2]` (a decimal on a fraction axis means the
  value it denotes); `x` is refused, kept with "\"x\" is no fraction value;
  write an integer, n/d, a b/c or a decimal", `aria-invalid`; From
  `9007199254740993/2` gives `start: [9007199254740993n, 2]`, the
  numerator past 2^53 kept whole (it was rounded through `Number` before);
  Show's Ellipsis is one `set` of `display: [ellipsis, name]` (the
  canonical order); Delete one `remove`.
- The Name field at the top names a stored elision: `elision_5`'s is
  "Development", `elision_4`'s empty, an empty text unstating it; a
  default elision has none.
- The default `{id: second, part: [elision]}` (inside): title `Elision on
  "Second"`, From "1", To "31", both fields disabled, the hint "Choose
  Custom to edit", no Show or Delete.

**Drawn once** (drawing.md §8.6 and §8.8, Drawn once). A fourth fixture,
`bundles/bundle_arranged_roots`, in `B`: two or more groups hang on
`score` and on `session`, so the block, stating no arrangement, is
arranged side by side in drawing order, and every shared root is drawn
once in every arrangement; the readings are proven on the block's own
drawing (`drawingOf`, arranged by default) and on layout's drawing with
the placement `arrangement: {direction: horizontal, order: [page,
group_3, group_1, group_2]}` (the pure readings are given that drawing,
drawn by the test itself, and the selection resolved as the canvas
does): the row
`page`, `group_1` "Exposition", `group_2` "Development", `group_3`
"Recapitulation"; `score` (48 ♩, the anchors `exposition`
0–16, `development` 16–32, `recapitulation` 32–48) and `session` (130.0
s, `take_a` 0.0–30.0 in `group_1`, `take_b` 100.0–130.0 in `group_3`)
each drawn once. The drawing records ONE ancestor card per root, under the
key of the first group of the row hanging on it, `{item: group_1, member:
R}`, its `ancestor.groups` every group it lies behind, left to right. A
once card reads no elision property but `elision-display` (drawing.md
§8.8: it draws no card elision and derives none, the arrangement's gaps
taking their place), so its exposure says `drawn: once`, whatever the
cascaded `elision-mode` (the workspace's `auto` here, which would derive
elisions on a card behind one frame). What proves the reading:
- **One card, found from any group, read as drawn once.** The root's block
  reads that card for a subject in any of the groups: `{id: development}`
  (`group_2`'s member, whose own card is not recorded) and `{id:
  recapitulation}` show `score` drawn once, as `{id: exposition}` does, not
  hidden (which is what reading the card `{item: group_2, member: score}`
  would give: nothing recorded there). `{id: take_b}` shows `session` the
  same way. Drawn once, the block offers no mode (no option, so no radio a
  click could not change anything by) and no Proportional settings.
- **The arrangement's gaps, read-only.** `score`'s block lists no cut
  under "Gaps drawn": its anchors' stretches touch at 16 and 32 ♩, so its
  axis has seams there and no gap, and a seam leaves out nothing, is no gap
  and is not exposed (drawing.md section 3.2, Seams); `session`'s lists
  `between "Exposition" and "Recapitulation"` with its elided stretch as
  layout exposes it, "33″–44″", under "Gaps drawn" with the word "cut by
  the arrangement". They are not card elisions: the count and
  the rows hold none of them; the default elision `{id: score, part:
  [elision]}`, which is their address, has no form (only a gap of origin
  `default` has), and with no mode offered nothing stores them. In the
  block's own drawing `score`'s block lists none either (the same seams).
- **A gap is named by its stretch.** `score` made 56 ♩ long and
  `recapitulation` moved to 40 (one `set`): the anchors now lie 0–16,
  16–32 and 40–56, so the axis has a seam at 16 and one gap, between
  Development's anchor (ending at 32) and Recapitulation's (starting at
  40). The block lists exactly one item, `between "Development" and
  "Recapitulation"`, with the stretch of the one `arrangement` gap layout
  exposes; reading the gaps by their place in the list would have named
  "Exposition" and "Development", the pair across the seam.
- **Stored elisions, kept and not drawn.** `session` given a card
  elision 50.0–80.0 (one `add`), which lies between `take_a` and `take_b`:
  the once card draws no card elision, yet it is kept: in the block's own
  drawing as in the arranged one the block reads `once` and lists every
  stored card elision of the root, this one "—" Session "50″–1′20″" with
  the note "not drawn while groups share it", counts it, and its `[×]` and
  Remove all remove it. Add stays offered: the once card is the ancestor card
  behind the row's first group, `group_1`, whose anchor `take_a` covers
  0.0–30.0, so Add is one `add` into `session` of the middle third of
  30.0–130.0, 190/3 to 290/3 written as `session`'s float, `{start:
  63.333333333333336, end: 96.66666666666667}` (an elision drawn there once
  `session` is no longer shared). Mounted (the tab, the block's
  `arrangement` stated by one `set` so that the arranger's drawing is the
  one in that order): the summary reads "Drawn once, 1 elision, 1 gap
  drawn", no mode radio and no Automatic box is rendered, the line "Drawn
  once behind the groups that share it: the arrangement cuts its line
  between them, and its stored elisions are not drawn while two or more
  groups share it." stands in their place, "Gaps drawn" holds the one item
  `cut by the arrangement Session 33″–44″ between "Exposition" and
  "Recapitulation"`, the count reads "1 elision", and the row carries the
  note.
- **No proportion where drawn once.** With a group elision on
  `development` 4–12, the block's own drawing exposes ONE ancestor card of
  `score`, under `group_1`'s key, drawn `once` with the proportion 1
  (layout's exposure: 1 where a card derives none; drawing.md §8.8: a once
  card derives no elision); its block, read on that drawing and on the
  arranged one, reads `once` and shows no Proportional settings at all.
  What would be wrong: a free ancestor card of `score` behind any one
  group, or a proportion offered for a card that derives nothing.

**Virtual timelines** (drawing.md section 8.10, Elisions of a virtual
timeline). A virtual timeline lies in no tree: it is the root of its own
member drawing, its axis the played axis from 0 to its length. Its
elisions are card elisions of its placed card where no group holds it,
edited as an ungrouped root's are, and group elisions of each frame that
holds it as a member otherwise. The oracle is that rule and the virtual
timeline's stated length, unit and name; the drawing is layout's, the
stretches written by layout's `stretchText` as every row is.
- **A placed virtual card.** `flow/virtual_cards` (`allegro_default`
  "Allegro, default", fraction quarters, 4241/2, in no group) with its
  card placed by one `set` of its `place` `{scale: 1}`: the root's block
  is offered for its card `{id: allegro_default, part: [card]}`, its line
  `{id: allegro_default}` and its band `{id: allegro_default, facet:
  regions}`, titled `Elisions of "Allegro, default"` with the options Full
  and Custom and no checkbox, mode Custom (it derives nothing), no rows,
  Remove all `null`, and Add one `add {into: {B, allegro_default},
  elision: {start: [4241, 6], end: [4241, 3]}}`, the middle third of its
  played axis 0 to 4241/2 (its FlowMap `default` plays A B A C, no run).
  Its Full is one `style` of `{addresses: [{id: allegro_default, part:
  [card]}]}` setting `{elision-mode: full}`, and Custom then
  `{elision-mode: null}`: no other rule states a mode, so removing its own
  leaves the initial value. The card of `allegro_single`, not placed, is
  offered no block. With that Add
  dispatched (one entry), the block lists one row, "—" "Allegro, default"
  and the stretch `stretchText` writes of 4241/6 to 4241/3 on its axis
  (no run gap there: the gap is the whole stretch), and Remove all is one
  `remove` of that elision (core's `elisionsUnder` of the virtual
  timeline); the elision selected shows the form titled `Elision on
  "Allegro, default"`, unit ♩, its From and To the texts a typed value
  gives back (`4241/6` and `4241/3`), held by the root's block.
- **Add where the card draws.** `allegro_by_hand` "Allegro, practice"
  (3054 ♩, its FlowMap `by_hand` A A A A, a gap of 4, C, each A 953/2,
  C 1144) placed alike: its four A's are one run drawn once (drawing.md
  section 8.10, Runs), so the card draws 0–953/2, then the gap 1906–1910,
  then C 1910–3054, and its run gap 953/2–1906 not at all. Add is one
  `add {into: {B, allegro_by_hand}, elision: {start: [6866, 3], end:
  [8014, 3]}}`, the middle third of 1906–3054, the gap and C, the longest
  stretch drawn (1906 + 1148/3 to 3054 − 1148/3); the middle third of the
  whole played axis, 1018–2036, would lie in the run gap but for its last
  130 ♩. The
  run gap is read from the FlowMap's runs and kept only where the card's
  axis draws no position inside it.
- **A virtual member.** `groups/virtual_member` (`allegro_default` a
  member of `performance` "Performance" with the root `recording`) given
  `gap` on `allegro_default` from 500 to 1000 by one `add`: the group's
  block is offered for the virtual member's card `{id: allegro_default,
  part: [card]}` and for `{id: gap}`, titled `Elisions in group
  "Performance"`, "1 elision", the row "—" "Allegro, default" and the
  stretch `stretchText` writes of 500 to 1000 on its axis, Remove all one `remove` of `gap`, Add from the virtual member's card
  into `allegro_default` `{start: [4241, 6], end: [4241, 3]}`; no root's
  block is offered for either (it is a group elision, and a virtual
  member has no card of its own). The form of `gap` reads From "500", To
  "1000" and Also elides `Recording` with the stretch `stretchText`
  writes of 702500/4241 to 1405000/4241 on `recording`'s float axis (the
  exact proportions times its length 702.5, rounded once), layout's
  elided coordinates.
- **A switched frame.** `groups/switched_frame` (`performance` holding
  `allegro`, whose card's rule plays the FlowMap `default`, and
  `recording`): an elision added through the group's block from
  `allegro`'s card is listed with the note "not drawn in this frame",
  the frame's checkbox still ticked: a switched frame draws no group
  elision (drawing.md section 8.10), and a row the frame does not draw
  while it draws its group's elisions says so. The virtual member's `gap`
  above, drawn, has no note.

**The display command** is one (`stamps/commands.ts`): a named timestamp's,
an anchor's and a stored elision's `display` toggle through it, taking a
word out where shown and putting it in its canonical place otherwise;
the Timestamp and Matchstamp tabs' tests run through it unchanged.

## Group memberships (`inspector-groups.test.ts`)

Below the geometry, the Properties tab offers the group memberships of
what is selected and a New group button; each click is one command, the
very command core takes, and a checkbox or button core refuses is disabled
with core's message as its tooltip. The workspace is the `bundles`
workspace of "The Properties form": in `bmixed0000`, `group_1`
"Performance" holds `performance` and `score`, `group_2` "Facsimile"
holds `excerpt` and `page`; the timelines in the manifest's order are
`annotations`, `page`, `performance`, `recording` with its child
`excerpt`, and `score`. Commands are compared whole; a refusal's text is
core's message, so the oracle is core's own nesting rule written out:
`recording` holds `excerpt`, so neither can join a group that has the other.

Both fieldsets list their rows by the label shown, by code point, then by
ID (core's `compareByLabel`), never in the manifest's order, so each list
below is in that order.

1. **The Groups of selected timelines** (`groupsOf`). For `score`'s card:
   legend "Groups", the rows `group_2` "Facsimile" unchecked and `group_1`
   "Performance" checked, in this order, neither mixed; `group_1`'s command is
   `set {block: M, id: "score"} groups []`, `group_2`'s `set … groups
   ["group_1", "group_2"]`, neither refused. For `score` and `annotations`
   (timeline addresses): `group_2` unchecked and not mixed, its command
   `score` `["group_1", "group_2"]` then `annotations` `["group_2"]`, in
   selection order; `group_1` unchecked and mixed, its command putting in
   only `annotations` (`groups ["group_1"]`). For `recording`, `group_2`
   (the first row) is refused with exactly `'recording' and 'excerpt', a
   member of group 'group_2', would hold one another`, `group_1` not. The same rows in the bundle
   editor; none (`null`) for the block, `group_1`, a band of `performance`,
   the map `cmap_1`, for `score`'s card in the group editor of `group_1` or
   the timeline editor of `score`, and for `score` once `group_1` and
   `group_2` are removed (a manifest without groups).
   A group without a name is labelled "Unnamed group", never by its ID,
   and its ID is the label's title: after `set {block: M, id: "group_2"}
   name: null`, `score`'s rows are "Performance" and "Unnamed group", the
   second titled `group_2`. A named group's label is titled by its ID too
   (`group_1`); a timeline's label in the Members is titled by its ID
   where its name is shown. A title reaches no keyboard or screen-reader
   user, so each checkbox whose label is not its ID is also described
   (`aria-describedby`) by a visually hidden text "ID <id>": "ID group_2"
   for the Unnamed group. Two labels alike cannot be told apart: with
   both groups' names set to null, the rows read "Unnamed group
   (group_1)" and "Unnamed group (group_2)" (`distinctLabels`, core),
   titled and described by their IDs.
2. **The Members of a selected group** (`membersOf`). For `group_1`, and
   alike for its title: legend "Members", the rows `annotations`,
   `excerpt`, `page`, `performance`, `recording`, `score`, labelled by name
   ("Annotations", …), the child `excerpt` among the roots by its label,
   checked exactly for `performance` and `score`; `annotations`' command is `set … groups
   ["group_1"]`, `performance`'s `groups []`. For `group_2`, `recording` is
   refused with the message of item 1 and `score`'s command is `groups
   ["group_1", "group_2"]`. None for two groups, a timeline or the block,
   nor in the group editor of `group_1`.
3. **New group** (`newGroupOf`). For the block: `add {into: {block: M},
   group: {members: []}}`, not refused, the group carrying no ID (the
   store mints it). For `score`'s card and `annotations`: members
   `["score", "annotations"]`. For `recording` and `excerpt`: refused with
   exactly `'excerpt' and 'recording', a member of group '<ID>', would
   hold one another`, `<ID>` the first ID a minter of the seed the verdict
   is given (7) mints for `group`, read from that minter. None
   for `group_1`, the block with a timeline, nothing selected, and in the
   group editor of `group_1`.
4. **Mounted.** For `score`'s card a fieldset "Groups" holds the checkboxes
   "Performance" (checked) and "Facsimile"; a click on "Facsimile" adds one
   journal entry whose command is item 1's, and the box is then checked; a
   click on "Performance" then takes `score` out of `group_1` in one more
   entry. For `recording`, "Facsimile" is disabled, its label's title item
   1's message. For `group_1` the fieldset "Members" lists the six labels of
   item 2 in its order, none indented: a list in label order has no tree to
   show. For the block the button "New
   group" adds one group in one entry, journaled with the one ID it was
   given (`ids`), and the manifest then holds three groups, `group_1`,
   `group_2` and that one. For `recording` and `excerpt` the button is
   disabled, its title item 3's message with `<ID>` the first ID a copy of
   the store's own minter (`Store.minter`) mints for `group`: the panel
   reads the verdict with the store's minter, so the message names the ID
   the dispatch would store. A command the store refuses although core takes it (the store
   has the group editor of `group_1` open while the panel shows the
   arranger, so `score` joining `group_2` is a side effect) leaves the
   journal as it was, the box unchecked, and the status line holds exactly
   the message of the store's refusal of that command; another selection
   clears it.
5. **Each verdict read once** (`inspector-groups-verdicts.test.ts`). A
   membership `set` and a group `add` read and change their block alone,
   so core's verdict on one holds while that block is the same object and
   the minter mints the same IDs; the panel derives the rows again on every
   change of what it reads, and must not apply a command for a verdict it
   holds. The proof counts the calls of core's `apply` (wrapped, never
   replaced, so every verdict is still core's own) on one store of the
   `bundles` workspace, the minter of seed 7 copied for every read as the
   panel copies the store's: `groupsOf` for `score`'s card applies 2
   commands (its two rows), then 0 when read again on the same view; a
   move of another block (`bshared000`, minting nothing) gives a new view
   in which `M` is the same object, and the rows are read with 0 more;
   `newGroupOf` for `recording` and `excerpt` applies 1, again 0; with a
   minter of seed 8 it applies 1 more, and its message names the ID that
   minter mints for `group`, not the one of seed 7; a move of `M` itself
   (to `x` 16) makes `M` a new object, and `groupsOf` applies 2 again.
   Every verdict read from what is held equals the one first read, and the
   one of a direct `apply` of the same command on the same view.

## Long checkbox lists (`inspector-checkbox-lists.test.ts`)

The Timelines of the MatchClaim filter and the Groups and Members of the
Properties tab are checkbox lists. One of more than ten entries offers a
search field "Search <legend>" and the buttons Select all and Select none
above its entries; one of ten or fewer offers none of the three. What
proves it: the pure rules (`checkboxList.ts`, `claimFilter.ts`,
`groups.ts`' `membershipsCommand`) on exact inputs, then the mounted
panels, where a search and a button press are compared with the store's
journal and settings.

The workspaces are the end-to-end `bundles` (`bshared000`, "Sonata": the
sixteen timelines `page` "Page", `score` "Score", `exposition`
"Exposition", `exposition_first` "First theme", `exposition_second`
"Second theme", `recapitulation` "Recapitulation", `recapitulation_first`
"First theme", `recapitulation_first_1` "Phrase 1",
`recapitulation_first_2` "Phrase 2", `recapitulation_second` "Second
theme", `recapitulation_second_1` "Phrase 1", `recapitulation_second_2`
"Phrase 2", `take_1` "Take 1", `take_1_first` "First theme",
`take_1_second` "Second theme", `take_2` "Take 2") and `many-groups`
(block `manygroups`: roots `score` and `performance`, the twelve empty
groups `group_01` "Trio", `group_02` "Take 2", `group_03` "Exposition",
`group_04` "Take 1", `group_05` "Coda", `group_06` "Andante", `group_07`
"Take 3", `group_08` "Recapitulation", `group_09` "Allegro", `group_10`
"Introduction", `group_11` "Cadenza", `group_12` "Development").

1. **Long and short.** `isLong` is false for 0 and 10 entries, true for
   11. `shownEntries` of eleven entries under "TAKE" keeps exactly those
   whose label contains "take" in any case ("Take 1", "take 2",
   "Retake"), in their order; under "" all eleven; ten entries under
   "take" are all kept, a short list having no search field.
2. **What Select all and Select none change.** Among the shown entries
   `a` (checked), `b` (unchecked), `c` (mixed), `d` (unchecked,
   disabled), `e` (checked, disabled): `selectedIds(…, true)` is `b`, `c`;
   `selectedIds(…, false)` is `a`, `c`. `unchangedReason` is `null` for
   both; for no entry shown it is "No entry is shown."; for `d` and `e`
   alone "No entry shown can be changed."; for `a` alone, Select all gives
   "Every entry shown is checked." and Select none `null`; for `b` alone,
   Select none gives "No entry shown is checked." and Select all `null`.
3. **The Timelines of the filter** (`filterTimelines`). For Sonata under
   the filter's `timelines` `null`, the labels read Exposition, First
   theme, First theme, First theme, Page, Phrase 1, Phrase 1, Phrase 2,
   Phrase 2, Recapitulation, Score, Second theme, Second theme, Second
   theme, Take 1, Take 2, the three "First theme" by ID
   (`exposition_first`, `recapitulation_first`, `take_1_first`), every
   entry checked and enabled; under `["score", "page"]` exactly `page` and
   `score` are checked. `timelinesAfter` with every entry checked and the
   six "First theme" and "Second theme" IDs cleared gives the other ten
   IDs in code-point order: `exposition`, `page`,
   `recapitulation`, `recapitulation_first_1`, `recapitulation_first_2`,
   `recapitulation_second_1`, `recapitulation_second_2`, `score`,
   `take_1`, `take_2`; checking those six again gives `null`.
4. **One command for memberships** (`membershipsCommand`). On
   `many-groups` with `score`'s card selected, the Groups rows are in label
   order Allegro, Andante, Cadenza, Coda, Development, Exposition,
   Introduction, Recapitulation, Take 1, Take 2, Take 3, Trio, none
   checked. Select all over the shown rows of "take" (`group_04`,
   `group_02`, `group_07`) is the one `set {block: manygroups, id: score}
   groups ["group_04", "group_02", "group_07"]`, not refused. With `score`
   in `group_04` and `group_09` (dispatched first), Select none over the
   same three rows is `groups ["group_09"]`. Select all over rows already
   all checked is `null`. On `bundles`, with `group_1` selected, Select
   all over every Members row changes the four rows not checked, each
   enabled alone: the command is `set` of `annotations` `["group_1"]`,
   `excerpt` `["group_2", "group_1"]`, `page` `["group_2", "group_1"]` and
   `recording` `["group_1"]`, in row order. `recording` holds `excerpt`,
   so core refuses the whole command, and its refusal is core's message
   for it, exactly `RECORDING_JOINS` of the test (core's nesting rule
   written out for `group_1`), so the button is disabled with it.
5. **Mounted, the MatchClaim filter.** The Matchstamp tab of Sonata shows
   the fieldset "Timelines" with the search field "Search Timelines" and
   the buttons Select all (disabled, titled "Every entry shown is
   checked.") and Select none. Typing "theme" shows the six "First theme"
   and "Second theme" entries; Select none clears them in one change of
   the settings, the journal unchanged, the stored filter `timelines` the
   ten IDs of item 3; emptying the field shows all sixteen, the ten
   checked. On `bmixed0000` (six timelines) the fieldset has no search
   field and no button.
6. **Mounted, the memberships.** On `many-groups` with `score`'s card
   selected, the fieldset "Groups" has the search field "Search Groups";
   typing "take" shows the three "Take …" boxes; Select all adds exactly
   one journal entry, the command of item 4, and the three boxes are then
   checked, Select all disabled. On `bundles` with `score`'s card selected
   (two groups) there is no search field and no button.
7. **The subject of a search.** The memberships' search text is emptied
   whenever the selection changes, keyed by `searchSubject` of the
   selected addresses: the same addresses in the same order give the same
   subject (`[{block: "a", id: "x"}]` twice gives equal strings), so a
   command that leaves the selection as it was keeps the search (item 6
   keeps "take" after Select all); `{block: "a", id: "x"}` and `{block:
   "a", id: "y"}`, `{block: "a"}` and `{block: "b"}`, and one address and
   the same address with a second after it each give different subjects.
   That the field is then empty, and that the Timelines' search is emptied
   when the filter's block changes, is proven in the real app
   (`e2e/checkbox-lists.spec.ts`, "Another block's filter" and "Another
   group's Members").

## The tabs and panels (`Inspector.test.ts`, `inspector-tabs.test.ts`)

**The tab rule** is proven as a table on the rule alone. The nine tabs are
always present, in this order: the selection tab, Properties, Regions,
Metadata, Manifest, Journal, Timestamp, Matchstamp, Elisions (last, so End
reaches it and ArrowRight from it wraps to the selection tab). The
selection tab is labelled by the word of what it shows, its title line's
word (derived in "The selection tab"), passed to the rule as it is: with
"Band" the nine labels read Band, then Properties, Regions, Metadata,
Manifest, Journal, Timestamp, Matchstamp, Elisions. The tab chosen is recorded with the store's count of editor
openings when it was chosen or when the inspector was last shown or
hidden. While the inspector is shown the tab shown is the tab chosen,
whatever editors open or close. Hiding the inspector records the count;
showing it again shows the selection tab when the count differs from the
recorded one (an editor was entered while it was hidden), else the tab
chosen. At mount the
selection tab is chosen while an editor is open, else Properties. On a focused
tab the arrows move to the next or previous tab, wrapping, Home and End to
the first and last; a key held with Alt, Ctrl or Meta is the browser's and
is not prevented. **Entering an editor** (`entered`, the drawer's
`editorEntered`): entering a children editor or a flow-control editor
chooses the selection tab, recorded with the openings given, whatever was
chosen (Journal at 1 opening, entered at 2, gives the selection tab at 2);
entering a bundle, group or timeline editor gives the pick passed in, the
same object, so those editors keep the tab shown. That the drawer applies
it, opening itself and giving the "Flow control" tab's button the focus,
is proven in the real app (`e2e/editors-flow.spec.ts`).

**A selected elision selects the Elisions tab** (`inspector-tabs.test.ts`,
"a selected elision"), on `bundle_elisions_stored`, whose stored
elisions include `elision_5` (on `score`) and `elision_3` (a group
elision of `group_1`), and whose roots `score` and `session` draw ancestor
cards (behind the child members `theme` and `take`), so each may carry an
automatic elision, addressed `{id: T, part: ["elision"]}`; `recording`, a
root member, and `theme`, a child of the root, carry none (core's
`defaultElisionTimelines`: an ancestor card's root and the children of
its ancestors but the member's parent). As a rule: the two stored
elisions' addresses and the automatic elision's of `score` and of
`session` name an elision; `score`, `elision_5`'s ellipsis, the
automatic elision's ellipsis and name label of `score`, `{id: recording,
part: [elision]}`, `{id: theme, part: [elision]}`, the block and an
unknown ID do not. A selection of exactly one elision, stored or
automatic, gives the Elisions tab, recorded with the openings given, and
no pin, exactly as a choice of that tab; nothing, a timeline, the block,
two elisions, a stored and an automatic elision together, an elision
with its timeline, or an elision's ellipsis alone give the state passed
in, the same object. The rule remembers no tab: a pin held before
(Timestamp shown) is cleared, so clearing a pin afterwards changes
nothing. A pin or a MatchStamp arriving afterwards takes the tab as
always, remembering Elisions, and letting it go shows Elisions again.
With the drawer hidden, Journal chosen at 1 opening: an editor opened (2
openings) and then an elision selected at 2 gives Elisions when shown
again (`toggled` at 2 keeps the tab: the choice came after the editor);
an elision selected at 1 and then an editor opened gives the selection tab
when shown at 2. In the drawer, told
of every change of the selection as the editor tells it: open, with
Properties chosen, `elision_5` selected shows Elisions with the form's
block expanded (`aria-expanded` "true"); Properties chosen then stays;
`elision_3` selected shows Elisions again; nothing selected leaves
Elisions (no form block); both elisions selected leave it; with Journal
chosen, an elision with `score` and then `score` alone leave Journal.
Closed, with Journal chosen, `elision_5` selected leaves the drawer
closed (no tab list rendered); `score` then selected, the drawer opened
shows Elisions. On `group_grandchild`, whose ancestor card of `score`
derives `score`'s automatic elision under the workspace rule `{select:
{element: ancestor_card}, set: {elision-mode: auto}}` (the initial
`custom` derives none; no elision stored), the drawer open with
Properties chosen: `{id: score, part: [elision]}`
selected shows Elisions with the form's block expanded.

**The component** reads the editing path from the real store (open, Done,
sessions) or from a store whose levels the test sets and announces. The
drawer renders it only while open: closed, no tab list and no panel
exist, and a typed, unapplied text, its tab and an enabled Apply survive
closing and reopening, nothing journalled.

1. **The tab list.** A `tablist` "Inspector sections" of buttons with
   `role="tab"`, each naming by `aria-controls` a `tabpanel` labelled back
   by `aria-labelledby` and without a `tabindex`; every id is unique. The
   selected tab has `aria-selected="true"` and `tabindex` 0, the others
   `false` and −1; only its panel is shown, and a hidden panel renders
   nothing. With nothing selected the tab list stays, Properties shows the
   properties panel without a block (no hint) and Manifest reads only
   "Select a block to inspect its manifest."
2. **The selection tab's title line** is one line, its word in one
   element and the name in another, read together as "<word> <name>".
   With nothing selected it follows the editing path: at the top level
   "Arranger" and the workspace's name ("Arranger untitled" for the store
   of `bundle_mixed`, whose workspace has the default name), in an editor
   the editor's word and the edited element's name as "Words" gives it
   ("Group Performance", "Timeline Score", "Bundle Mixed"). The Group and
   Timeline panels then hold the title line and the Export section (two
   elements), the Selection panel of block `A` and `score`'s card the
   same two; the Arranger panel holds the title line, the Arrangement
   area, the Export section and the Blocks area (four elements), the
   Bundle panel the title line, the Arrangement area, the Export section
   and the Manifest file area (four), as "The selection tab" derives. With block `A`
   selected and no editor open (the tab set's cases) the tab reads
   "Bundle".
3. **Following the editing path while shown**, nothing selected (the
   staged store's selection never changes). With Properties shown,
   opening a group editor keeps Properties and relabels the selection tab
   "Group"; an inner timeline editor opened with Journal chosen keeps
   Journal, the selection tab "Timeline"; closing it gives "Group" again;
   closing the last gives "Arranger", Journal still shown. With the
   selection tab shown, the same path keeps it, its title line following
   the innermost editor ("Group Performance", "Timeline Score", "Group
   Performance", "Arranger untitled"). Mounted while a bundle editor is
   open it shows the selection tab, "Bundle Mixed". The editing bar precedes
   the tab list while an editor is open. Through the real store, opening
   the group editor, renaming `score` and Done keep Properties and give a
   Journal of "Edited group Performance (1 change)" above the three `add`s.
   **Following the selection**: mounted with nothing selected, Properties
   shown, the tab reads "Arranger"; block `A` selected, "Bundle", Properties
   still shown (a selection never chooses the tab); the card of `score`
   with it, "Selection"; the selection tab chosen, its title line reads
   "Selection 2 selected"; nothing selected again, "Arranger untitled",
   the selection tab still shown.
4. **Following the editing path while hidden** (the drawer, nothing
   selected): with Journal chosen, a group editor opened while the drawer
   is closed shows the selection tab "Group" when it opens; closed and
   opened again with no editor opened meanwhile, Journal chosen, it shows
   Journal; with Journal chosen, a group editor opened while the drawer is
   open, the open drawer opened again, then closed and opened, it still
   shows Journal.
5. **The keys** move over the nine tabs, wrapping, at the top level and in
   an editor, nothing selected, the focus with the selection; the block's fields follow the
   editing level as in "The Properties form".
6. **The Manifest panel**, with `bare` and `styled__score`: it opens on
   YAML, chosen, and before its codec is loaded shows "Loading YAML…" and
   no text area, then the YAML text; the cases that type JSON choose it
   first; while the text holds an edit the format radios and both
   options are disabled and "Apply or Revert to switch" is shown and named
   by their `aria-describedby`; Ctrl+Enter applies; an external `set` under
   an edit shows "The manifest changed; Revert to see it" and Revert the
   newer text; a refusal lists its code, message and pointer, code and
   pointer each in a `code` element. The panel's controls follow one
   another in reading order: the radios (YAML, JSON, TOML), Include styling, Minimal, the text
   area "Manifest (YAML)", Apply, Revert, the problem list, the warning
   list. The chosen tab is kept while the selection changes, and an
   unapplied text survives a visit to Properties.
7. **Apply and Revert are enabled exactly while the text differs from the
   shown text,** the shared pair (Apply `primary`, Revert `plain`), and
   "Changes not applied" stands beside them exactly while they are enabled, in each of the four modes: disabled when shown, enabled by
   one typed character, disabled when it is deleted again or after Revert;
   a syntax error keeps both enabled; an accepted Apply disables both. The
   text state's rules hold through the component, a problem of writing
   kept even through Ctrl+Enter.
8. **An applied manifest drops the property drafts** of its block (the
   refused `scale` of `0` and its problem) and keeps the Manifest tab.
9. **Warnings.** Each shared warning case of the installed TimeToShare
   (`fixtures/warnings/<SCHEMA_VERSION>/`) loads in core and, selected,
   lists exactly its expected unknown keys, each with its pointer or "at
   the top level", then its expected warnings (core's `manifestWarnings`),
   each message capitalised with its pointer or "at the top level", in a
   list "Warnings"; `context_absent` is never listed, since warnings are
   read with the full `@context` added where a manifest leaves core, as a
   file writes it, and a case left with nothing shows no list. No problem is listed, and an applied edit keeps the warnings.
   `bare` shows no warning list.
10. **The Properties panel** commits on Enter (the block's `x` to 25 is one
   `set` of `x`), steps from the stored value, never the shown one (10.123
   shown as 10.12 steps to 11.123 and back), steps a draft instead when
   there is one, and shows a gesture's values without replacing a draft.

**The Journal panel** lists the rows of "Words" in an ordered list
"Journal", each item with its time, author and text, newest first; an
undone item carries `data-undone` and a hidden word "undone" and is
shown muted (time, author and sentence `rgb(89, 89, 89)`) with its
sentence struck through (`line-through`), none of them faded (no opacity
below 1), so the undone state is told by more than colour; a new change
clears it (the sentence in its own colour, not struck); the earlier
session's items `data-earlier`; an item stays the same element when rows
are added around it; an empty level reads "No changes yet."; a session row
has a disclosure button labelled by its text that lists its changes,
newest first (one undo greys a session's whole run: "Edited bundle Mixed (3
changes, 2 undone)"), and nothing of the expansion reaches the store.

## The drawer's state (`drawer-state.test.ts`)

The inspector drawer's state (`DrawerState`) is one per editor: the editor
makes it and provides it to the drawer through component context, and the
drawer renders from it. The state is proven here without mounting any
component, made in an effect root of its own (`drawer.svelte.ts`
`drawerStateOf`) over a live store, so its one effect (a pin that no
longer holds is dropped) runs as it does in the editor; each step is
followed by `flushSync`. The drawers mounted on their own in the other
files (`mountDrawer`) make it as the editor does, while the drawer is made.
The oracles are the tab rule's functions (the tabs and panels above), whose
values this section only reads, and the arranger's pins (`timelinePin`,
`namedPin`, read without a server as in "The Timestamp tab"); expected
values are written out.

On `bundle_mixed` in block `A` (`storeOf`, no editor open), the pin `P`
is the unnamed pin of `score` at 16/5 and `ORIGIN` the named timestamp
`timestamp_9`:

1. **Open and closed.** Made without a storage key, the state is closed
   and shows Properties (`{tab: "properties", openings: 0}`); `setOpen(true)`
   opens it, `setOpen(false)` closes it, the tab kept. With a storage key
   whose `localStorage` value is `"true"` it is made open; `setOpen(false)`
   writes `"false"` under that key.
2. **Pinning a timestamp.** `P` pinned while closed opens the state on
   Timestamp, `shownPin` equal to `P`; `pinTimestamp(null)` clears it
   (`shownPin` `null`) and shows Properties again, the state staying open.
   A click outside the canvas (`clickedAt(document.body)`) with no
   inspector shown clears a pin the same way.
3. **What a selection does to the pin.** `ORIGIN` selected alone opens a
   closed state on Timestamp, `shownPin` the arranger's pin of `ORIGIN`;
   the block selected then clears it (`null`, Properties). `P` pinned and
   then the block selected keeps `P`: a selection clears only a named
   timestamp shown.
4. **A pin that no longer holds** is dropped once the effect runs: `P`
   pinned, then `score` renamed (one `set` of its `name`, so block `A`'s
   manifest is another object) gives `shownPin` `null`, Timestamp still
   shown; undoing the rename does not bring `P` back.
5. **Pinning a MatchStamp.** On the table fixture's manifest in block `A`
   with the five-claim table held (`matches.ts`, as in "MatchClaims and
   the Matchstamp tab"), the potential MatchStamp 0 of block `A` pinned
   while closed opens the state on Matchstamp, `shownMatch` equal to
   `{kind: "potential", block: A, index, matchStamp: 0, before:
   "properties"}`, `index` being the block's shown anchor index;
   `pinMatchStamp(null)` lets it go (`null`, Properties). Without a table
   (`indexesOf` giving `null`) a pinned MatchStamp shows nothing and leaves
   the state closed. The unnamed pin of `clt_1` at 0 pinned (Timestamp) and
   then the MatchStamp pinned leaves no timestamp pinned (`shownPin`
   `null`, Matchstamp).
6. **Entering an editor.** A children editor entered while closed opens
   the state on the selection tab; a group editor entered leaves the pick
   as it was (the same object) and the state closed.
7. **Two editors, two states.** Two states made over two stores of
   `bundle_mixed`: opening one and pinning `P` in it leaves the other
   closed, on Properties, with no pin; selecting `ORIGIN` in the other
   leaves the first's pin `P`.

## The selection tab (`selection-panel.test.ts`)

The selection tab's panel (`SelectionPanel`) shows the effective
selection: the canvas's selection resolved as every panel reads it
(`resolveSelection`); while an editor is open and the selection is empty
or is exactly what entering that editor selected (the arranger's
`editedSelection`, the edited element itself), the innermost editor's
target instead; with no editor open and nothing selected, the workspace
(no subjects). What it shows names the tab and its title line and decides
its areas, in this order from the top: the title line; the Arrangement
area where one applies; the Export section (`export`, whose contents
"Graphic export" proves) in every case; the Blocks area for the workspace
alone; the Manifest file area for exactly one block, selected or a bundle editor's;
then, whenever a children or flow-control editor is open whatever is
selected, its Children area or its flow-control panel. The rule is proven
as a table over `bundle_mixed` (block `A` "Mixed" holding group `group_1`
"Performance", timeline `score` "Score" and the timestamp `timestamp_9`
"origin"; block `B` beside it) and `nested` (the children of `clt_1`),
each case the title line's text and the panel's areas (test IDs). The
panel is mounted with one set of export choices (`new ExportSettings()`),
as the inspector hands it the drawer's:

| Shown | Title line | Areas after the title line |
|---|---|---|
| nothing selected, no editor | Arranger untitled | Arrangement ("Arrange the blocks"), Export, Blocks |
| block `A` | Bundle Mixed | Arrangement ("Arrange the items"), Export, Manifest file |
| blocks `A` and `B` | Selection 2 selected | Arrangement ("Arrange the blocks"), Export |
| frame `group_1` (`{block: A, id: group_1}`) | Group Performance | Export |
| the card of `score` (`part: [card]`) | Timeline Score | Export |
| the timeline `score` itself | Timeline Score | Export |
| the markers band of `score` | Band Score | Export |
| `timestamp_9` | Element origin | Export |
| block `A` and the card of `score` | Selection 2 selected | Export |
| bundle editor of `A`, nothing selected | Bundle Mixed | Arrangement ("Arrange the items"), Export, Manifest file |
| bundle editor of `A`, `A` selected (as entering it selects) | Bundle Mixed | Arrangement ("Arrange the items"), Export, Manifest file |
| bundle editor of `A`, `group_1` selected | Group Performance | Export |
| group editor of `group_1`, nothing selected | Group Performance | Export |
| children editor of `clt_1`, nothing selected | Children clt_1 | Export, Children |
| children editor of `clt_1`, the card of `clt_1` (`{block: A, id: "clt_1", part: ["card"]}`, a root drawn in a card) selected (as entering it selects) | Children clt_1 | Export, Children |
| children editor of `clt_1`, child `clt_3` selected | Timeline clt_3 | Export, Children |
| flow-control editor of `allegro` ("Allegro"), nothing selected | Flow control Allegro | Export, the flow-control panel's two areas |

A word follows the container the one subject names (block Bundle, frame
Group, card Timeline, band Band, anything else Element), a timeline or
virtual timeline named by its own address Timeline as its card is; the
name is the one the inspector's heading gives the subject (its name,
else its ID); several subjects are "Selection" and their count. The
panel is remounted for each case, so that a stale area could not survive
from the case before. **A row keeps its list**: in the children editor
of `clt_1`, with the selection held by the test and written by the
panel's `onselect`, a press on `clt_3`'s row selects `{block, id: clt_3}`,
the title line then reads "Timeline clt_3" and the Children area is
still there, its row pressed.

The settings themselves: two controls stand on each setting and neither holds a copy of it:
the arrangement is the canvas's Arrange menu itself (the arranger's
`ArrangeMenu` over `arrangeMenuOf`, whose own tests are the arranger's,
"The Arrange menu's model"; one block selected takes the bundle editing of
that block, no editor opened), and the manifest file's switches are the
Manifest tab's own component (`ManifestFileSwitches`). So what proves the
panel is that each control shows the stored value it is mounted over, a
press changes exactly that stored value (read back from the store, never
from the control), and a change made elsewhere (a command dispatched or
undone, a `configure`) shows at once. The panel is mounted alone over a
real store (`storeOf`), its editors opened through the store.

1. **Arranger** (no editor; `bare` and `bundles/bundle_arranged_roots`,
   two blocks): the title line, then the area "Arrangement" holding the
   toolbar "Arrange the blocks" of Free, Vertical, Horizontal and Matrix,
   Free pressed, no columns and no reason; no "Manifest file" area. Vertical
   pressed stores `{direction: "vertical"}` as one journalled `set` of `{}`
   (the journal one entry longer) and shows Vertical pressed; Matrix stores
   `{direction: "matrix", columns: 2}` (⌈√2⌉) and shows "Columns 2"; More
   columns stores 3 and shows "Columns 3"; the store's undo shows "Columns
   2" again, Matrix still pressed; a press of the pressed Matrix stores
   nothing (the journal keeps its length); Free deletes the arrangement.
   After the arrangement and the Export section, the area "Blocks"
   (`selection-blocks`) lists every
   block in the canvas's order (`blocksInOrder`), each row its manifest's
   name, else its block's ID, and one checkbox "Shown" named "<name>
   shown": `[A, true]`, `["Arranged", true]` (`bare` is unnamed).
   Unchecking `A`'s stores one journalled `set` of `{block: A}` giving it
   `hidden: true` and shows it unchecked; the store's undo deletes
   `hidden` and shows it checked again; checking it after a redo deletes
   `hidden` in one more entry. The area is absent for anything else but
   the workspace (the table above).
2. **Bundle** (the bundle editor of `bundles/bundle_arranged_conflict`, its
   two groups' stretches overlapping on `score`, and the same block
   selected with no editor open, which shows the same areas): the title
   line, the area "Arrangement" holding the toolbar "Arrange the items"
   with the arrangement in effect (drawing.md §8.6): two groups hang on
   `score`, so the block, stating none, is arranged side by side, the two
   groups standing in one column, never refused; the toolbar holds
   Vertical and Horizontal, Horizontal pressed, no Free (where a root is
   shared, no arrangement draws side by side), no button disabled and no
   refusal line (the menu is the arranger's), then the Export section and the area "Manifest file"
   with Include styling and Minimal, both checked: a block no file wrote is
   written minimal with its styling. Vertical pressed adds one entry to the
   editor's session and gives the block `{direction: "vertical", order:
   [group_1, group_2]}` (its items in drawing order), Vertical then
   pressed and Horizontal not; unticking Minimal
   gives the block's manifest file `{minimal: false, styling: true,
   serialization: "yaml"}` and leaves the session and the journal as they
   were (settings are never journalled, so no undo touches them); a
   `configure` ticking it again shows it ticked. While the Manifest tab's
   text holds an edit (its `ManifestText` with a typed text), both switches
   are disabled and described by "Apply or Revert the Manifest tab's text to
   switch".
3. **Group and Timeline**: in the group editor of `group_1` and the
   timeline editor of `score` of `bundle_mixed`, nothing selected, the
   panel holds the title line and the Export section alone; the Children
   and Flow control tabs are 6 and 7.
4. **The canvas lock.** The panel's arrangement follows the canvas's lock,
   as the canvas's Arrange menu does: one setting, two controls, one rule.
   Mounted with `locked` true over `bundles/bundle_arranged_roots` with
   Matrix stored, every button of the toolbar "Arrange the blocks" and both
   column buttons are disabled; a click on Vertical stores nothing (the
   journal keeps its length, the arrangement stays matrix). Mounted with
   `locked` false over the same store, the four buttons and More columns are
   enabled (Fewer too: two columns). That the editor hands the canvas's
   lock to the panel is proven end to end (`e2e/selection-tab.spec.ts`).
5. **A refused choice is a message.** The panel shows no refusal of its
   own: a choice the store refuses is posted as information through the
   editor's one `post` (ADR 0037), as the canvas's Arrange menu's refusals
   are. Proven by mounting the Arranger tab with the message context
   (`posting`) over a store whose `dispatch` answers every command with
   the refusal `{code: "invalid_value", message: "Refused here.", path:
   []}`: pressing Vertical posts exactly `[["info", "Refused here."]]`
   (nothing as a warning or an error), the panel holds no
   `role=status` element but the Export section's two, both empty (they
   stay mounted, "Graphic export"), and no text "Refused here.", and pressing Matrix
   then posts the second refusal beside the first. Mounted without the
   message context the panel throws "no component above this one provides
   post".
6. **Children** (the children editor of `clt_1` of `nested`, whose one
   child `clt_3` lies at offset 4 on its quarter axis, 8 quarters long): the
   title line "Children" with the name `clt_1` goes by, then the Export
   section and the area "Children" (`selection-children`) with one row: `clt_3`, "at 4 ♩, 8 ♩ long"
   (the offset on the parent's axis and the length on the child's, as Copy
   writes them, each with its pretty unit). A press on the row calls
   `onselect` with `[{block, id: "clt_3"}]`; mounted with that address
   selected, the row's button is pressed (`aria-pressed` "true"). The
   children editor of `clt_2`, which has none, shows "No children.". The
   area is absent without a children editor (Arranger, Bundle, Group,
   Timeline: the cases above).
7. **Flow control** (the flow-control editor of `allegro` of
   `flow/virtual_cards`, a root with no children, whose flow control is
   `volta_jump` at 953/2, `repeat_end` at 500, `second_ending` and
   `volta_break` at 500, in the manifest's order): the title line, the Export section, the area
   "Add flow control" (`flow-control-add`) with the select "Element"
   offering the twenty-four kinds in order, in five groups (`optgroup`
   labels "Repeats and endings", "Jumps", "Signs", "Sections and barlines",
   "Elements without a word"): Repeat start, Repeat end, First and second
   ending, Volta bracket start, Break between volta brackets; Da capo, Da
   capo al fine, Da capo al coda, Dal segno, Dal segno al fine, Dal segno al
   coda, To coda, Ossia fork; Segno, Coda, Fine, Ossia sign; Section break,
   Double barline, Final barline; Jump, Jump target, Break, Barline. With
   Repeat start chosen, no "Timeline" select (the tree is one timeline) and
   no other select, the field "Position" empty with nothing selected, and
   Add; then the area "Flow-control elements" with the four rows in the
   manifest's order, the first "Jump (volta, volta)", the second "Jump
   (repeat end)", each with its ID as its name (none is named or labelled)
   and its coordinate ("953/2 ♩", "500 ♩"). Selecting `repeat_end` proposes
   "500" in Position; selecting `section_a` (a region from 0) proposes "0".
   Choosing "Dal segno al fine" shows the selects "Segno" (only "New segno":
   `allegro` holds no segno) and "Fine" ("New Fine"), each with its field
   "New segno at", "New Fine at". Adding "Repeat start" at "100" stores one
   `add` into `allegro` (read back from the manifest: one more element, a
   JumpTarget at 100, `repeat_start`, its ID core's), and `onselect` is
   called with exactly that element's address; adding "Da capo" at "1000"
   stores a Jump at 1000 whose one destination is `{to: allegro,
   manifestation: "da_capo", repeat_count: 1, reset: false}` (with
   `determined` true and `label` null, as the complete form writes them).
   Adding "Dal segno al fine" at "1100" with a new segno at "600" and a new
   Fine at "1000" calls `onselect` once with the three elements' addresses in
   the manifest's order (segno, Fine, jump), and the rows grow by three.
   Add with an empty Position, and with "x", stores nothing (the journal
   keeps its length) and shows a refusal in the status line ("type the
   position of the new element"; core's reading of "x", `"x" is no fraction
   value; write an integer, n/d, a b/c or a decimal`); a second "Repeat end"
   at 500, where a Jump already stands, is refused by the store, its message
   in the status line (`'repeat_end' is a second jump at coordinate [500, 1]
   of 'allegro', after '<J>': several signs at one place are destinations
   of one jump`, `<J>` the ID the store's minter gives the refused element
   first, `storeMints("jump")`), the snapshot unchanged. A row's press calls
   `onselect` with its element's address.


**One reading of the selection** (`shownSelection(view, selection,
innermost, metrics)`, the chain the inspector reads and the canvas's
announcement of a selection made by key speaks): it answers the selection
resolved, what the tab shows and the tab's title, and the title's word
and name joined by one space are the title line of the table above, over
the same stores: with no editor open, nothing selected "Arranger
untitled", block `A` "Bundle Mixed", blocks `A` and `B` "Selection 2
selected", the frame `group_1` "Group Performance", the card of `score`
"Timeline Score"; with the bundle editor of `A` open and nothing selected
"Bundle Mixed"; with the children editor of `clt_1` of `nested` open and
nothing selected "Children clt_1". Its `subjects` are exactly
`resolveSelection`'s for the same selection and editor (compared by
address), and its `effective` exactly `effectiveSelection` of them.

## Adding flow control (`flow-control-add.test.ts`)

What the add control writes is the manifest's flow control a source
notates, so each kind is proven by the elements it leaves in the store,
read back from the manifest in the complete form (every default written
out), compared exactly with the elements a loader writes for the same
notation: the TimeToShare fixtures `flow/da_capo_al_fine`,
`flow/dal_segno_al_coda`, `flow/volta_passes`, `flow/ossia` and
`flow/repeat_end_and_dal_segno` are those elements, so the expected value
of each kind is the fixture's form of it at the test's positions, with the
IDs the store mints (`storeMints`, one per element in the order the
elements are added, each prefixed by its role). Nothing is compared with
the plan itself: a plan that wrote other elements than a source's would
fail on the manifest. Every case runs in the flow-control editor of the
root (`store.open(root, "flow")`) through `flowPlan` and
`addFlowElements`, the two functions the tab's Add calls, so the store's
checks and the editor's guard apply as in the app.

The flow is the store's to compute; these tests prove what is written:

1. **A sign or a plain element** (`allegro` of `flow/virtual_cards`, each
   at 100 in a fresh store): Repeat start, Volta bracket start, Segno, Coda,
   Ossia sign each one JumpTarget of that manifestation (`repeat_start`,
   `volta`, `segno`, `coda`, `ossia`); Break between volta brackets a Break
   `volta`; Fine a Break `fine` ending the flow from its second arrival
   (`ends: {passes: {from: 2}}`, as a loader writes a Fine no leap names);
   Section break a SectionBreak without manifestation; Double and Final
   barline a Barline of that word; Jump a Jump with one destination
   without a place, `repeat_count` 1; Jump target, Break, Barline the plain
   element of the role. One element, one entry of the session.
2. **Repeat end**: in `allegro`, which holds no repeat start, the select
   "Back to" offers "Start of the section" and "New repeat start" and holds
   the first; at 1200 it writes a Jump whose one destination is
   `{manifestation: repeat_end, repeat_count: 1}` without a place. With a
   new repeat start at 1100: the JumpTarget `repeat_start` at 1100 and the
   Jump at 1200 `to` it, two elements. A later repeat end at 1300 holds the
   existing repeat start by default (its option "<id> at 1100 ♩" first
   after "Start of the section") and goes `to` it: one element.
3. **First and second ending** at 1200, the second at 1300, back to the
   start of the section: as `flow/volta_passes` writes brackets 1 and 2,
   four elements: at 1200 a Jump with the destinations `{by: [0, 1],
   manifestation: volta, passes: [1]}` and `{to: <second ending>,
   manifestation: volta, passes: [2]}`; at 1300 the JumpTarget `volta`
   (the second ending), a Break `volta` and a Jump `{manifestation:
   repeat_end, repeat_count: 1}`.
4. **Da capo** at 1000: a Jump `{to: allegro, manifestation: da_capo,
   repeat_count: 1, reset: false}` (a loader's D.C., the place the
   timeline itself). **Da capo al fine** at 1000 with a new Fine at 800, as
   `flow/da_capo_al_fine`: the Jump `da_capo_al_fine` and a Break `fine` at
   800 with `ends: {after: {jump: <the jump>}}`. On `flow/da_capo_al_fine`
   itself (root `score`, its Fine `break_1` at 8, labelled "Fine"), the
   select "Fine" offers "Fine at 8 ♩" (an option names its element by its
   name, else its label, else its ID) and "New Fine", and a Da capo al fine
   at 12 holds `break_1` by default and writes the Jump alone. **Da capo al
   coda** at 1400, To Coda at 1100, a new coda at 1500: the JumpTarget
   `coda`, the Jump `da_capo_al_coda` and the To Coda Jump at 1100 `{to:
   <coda>, manifestation: to_coda, after: {jump: <the da capo>}}`.
5. **Dal segno** at 1000 with a new segno at 600: the JumpTarget `segno`
   and the Jump `{to: <segno>, manifestation: dal_segno, repeat_count: 1,
   reset: false}`; on `flow/dal_segno_al_coda` (segno `jump_target_1` at 4)
   a Dal segno at 28 holds that segno by default ("jump_target_1 at 4 ♩")
   and writes the Jump alone. **Dal segno al fine** at 1100, a new segno at
   600 and a new Fine at 1000: the three elements of
   `flow/da_capo_al_fine`'s form with the segno. **Dal segno al coda** at
   1400, a new segno at 600, To Coda at 1100, a new coda at 1500, as
   `flow/dal_segno_al_coda` writes it: four elements.
6. **To coda**: on `flow/dal_segno_al_coda` (its D.S. al coda `jump_2` to
   `jump_target_1`, its coda `jump_target_2`) a To coda at 16 holds both by
   default and writes one Jump `{to: jump_target_2, manifestation:
   to_coda, after: {jump: jump_2, to: jump_target_1}}`. In `allegro`,
   which holds no al coda, it is refused before dispatch: `'allegro' holds
   no da capo al coda or dal segno al coda for a To Coda to follow`.
7. **Ossia fork**: on `flow/ossia` (root `score`, its ossia sign
   `jump_target_1` at 12 and its child `ossia`) the select "Ossia" offers
   "jump_target_1 at 12 ♩", "Ossia (timeline)" and "New ossia sign"; the
   fork at 8 to the child writes `{by: [0, 1]}` and `{to: ossia,
   determined: false, manifestation: ossia}`, as the fixture's fork.
8. **Refusals leave the store as it was**: a new segno with its position
   left empty is refused before dispatch ("type the position of the new
   segno"); a Dal segno at 500 with a new segno at 600, where a Jump
   already stands at 500, is refused by the store's checks on the second
   element (`'repeat_end' is a second jump at coordinate [500, 1] of
   'allegro', after '<J>': …`, `<J>` the second ID the store mints), and the
   snapshot is unchanged: the segno, whose `add` alone would be accepted,
   is not stored either.
9. **What is journalled**: each element is one `add` (core's `add` puts
   one element into a timeline, and a jump names its segno by the ID core
   gave it), and the `add`s of one Add are one entry of the flow-control
   editor's session, one undo step: every kind above adds exactly one
   entry, a kind of several elements a session of their `add`s
   (`Store.edit`), and after a Dal segno al fine with its segno and Fine
   one `undo()` leaves the root's flow control as the fixture holds it,
   nothing left to undo.

## The Timestamp tab (`timestamp.test.ts`, `shell.test.ts`)

The Timestamp tab is always present. While a timestamp is shown its
first area is the **name header** (`data-testid="timestamp-name"`, no
heading: the field "Name", its label bold), and below it three areas, one
below the other, each a `section` named by its heading: **Coordinates** (a
bordered panel), **Properties** (a key/value grid, present only while a
timestamp is shown) and **Coordinate granularity** (the workspace's two
settings on one line at the pane's bottom). Each area is a component of its
own under `src/inspector/stamps/`; the name header and the Coordinates are
the Matchstamp tab's too (one component each). A timestamp's rows, values, copy texts, the
missing-value texts, whether a row can be edited, the position an edited
value gives (`parseAxisValue`, `positionFor`, `pinAt`) and its JSON
(`timestampJson`) are core's; a named timestamp's pin is the arranger's
(`namedPin`), read from the block's drawing. A test reads those from their
owner and proves only what the editor adds: which tab and which pane state
are shown, how the rows are grouped and labelled, that every number shows
its exact text, which are editable, what each Copy carries and posts,
which command each control sends, exactly, and which pin is shown after it.

Specimens. **`bundle_mixed`** (block `0000000000`): `score` (12 quarters,
fraction) with the LinearMaps `cmap_1` (×480 to ticks) and `cmap_2` (×1/2
to seconds), crossing nothing, its named `origin` (`timestamp_9`) and
`length` (`timestamp_10`); bundle_mixed holds ten timestamps. `score` is a
member of `group_1` "Performance" with `performance` (12.5 seconds, float,
`cmap_3` ×44100 to samples), whose card below `score`'s spans the same
width. An unnamed pin is the arranger's `timelinePin` of `score`, read as a
click on its line on the arranger reads it: by its group, so `performance`
is read with it at the position × 12.5/12 (its drawn length over
`score`'s). Unnamed at 16/5 its rows are Score `cmap_2` `1.6` s, `cmap_1`
`1536` ticks, `16/5` ♩ (both maps drawn above `score`'s line, the first in
the manifest nearest it), then Performance `cmap_3` `147000` smp and
`3.3333333333333335` s (16/5 × 12.5/12 = 10/3, the nearest double; × 44100
on the samples axis, an int). An unnamed map's row is labelled by the
unit it converts to, its ID the row's title: the rows read "seconds",
"ticks", "coordinate" for Score and "samples", "coordinate" for
Performance, each map's row titled by its ID (`cmap_2`, `cmap_1`,
`cmap_3`), a coordinate's row untitled. A title reaches no keyboard or
screen-reader user, so each map's row heading is also described
(`aria-describedby`) by a hidden text "ID cmap_2", "ID cmap_1", "ID
cmap_3", a coordinate's by none. Two maps of one timeline converting to
the same unit would read alike; core's `distinctLabels` follows each such
label by its ID (core README, "Labels that read alike"). **The example workspace "Timestamps"**
(the file the Examples menu opens, block `timestamps`): `score` (16
quarters, fraction) with `bars` (×1/4 to whole notes, fraction), `tempo`
(×1/2 to seconds, float), `ticks` (×480, int), in this canonical order,
the children `phrase` (offset
4, length 6, its map `phrase_ticks`) and `coda` (offset 12, length 4); the
named `Theme` (`theme`, at 4, the default display), `Climax`
(`climax`, at 21/2, all five words), `Silent` (`silent`, at 14,
none). Theme crosses `score` and `phrase` at its start, listed top to
bottom as their lines lie (`phrase`'s above `score`'s, in its children
band), each timeline's rows top to bottom as drawn (its maps' band above
its line, the first slot nearest the line, the named maps' slots in name
order): `phrase` draws its own `phrase_ticks` and the three maps of
`score`, which it inherits over its whole span (drawing.md section 6.4,
Conversion maps: `[max(0, −4), min(6, 16 − 4)] = [0, 6]`), each read at
`0 + 4` quarters on `score`'s axis, so Ticks `1920` (4 × 480), Tempo
`2.0` s (4 / 2, a float), Phrase ticks `0`, Bars `1` (4 / 4), Phrase `0`
♩; Ticks `1920`, Tempo `2.0` s, Bars `1`, Score `4` ♩. **The primary
coordinate** is set apart as the coordinate flag sets it apart: exactly
one group, the timestamp's own timeline's (its pin's anchor), is marked
(`tbody[data-primary]`, barred on its left) and in it exactly its
coordinate row (`tr.primary`, bold), never a map row: Score's
"coordinate" for Theme (not Phrase's, which the line crosses too), and
Score's for the unnamed pin on `score` at 16/5 read with its group (not
Performance's, a member the group reads). What would be wrong: no row
or several set apart, or the group's other member set apart. **The end
of `annotations`** of `bundle_mixed` (12 quarters, in no group), given by
commands a MeasureMap `measures` and maps that give no value there (the
PiecewiseMap "Tempo", breaks 0, 4, 12, at its last break), need a
MeasureMap's rows (the MeasureNumberMap `bars`, read without a server) or
name their outputs (the CombinationMap "Both", ×1/2 to seconds and ×480 to
ticks, which no position solves), pinned as a click on its line reads it.
Its rows lie top to bottom as the maps' slots lie above the line (drawing
specification, Conversion maps: keys by name, "Both" then "Tempo", the
unnamed `bars` last, slot 1 nearest the line): `bars` "needs a server to
expand its measure map", Tempo "no value here", Both · seconds `6.0`, Both ·
ticks `5760`, coordinate `12` ♩. **A skeleton** (`bare` beside the
root `book` "Book" added by one `add`, in `ordinals`, 3 long, `meta`
`skeleton` `[part, page, accolade, measure]`: the parts "Vorrede" and
"Choräle" at 1, the latter of the page "129" at 0, of the accolades "1"
and "2" at 1/2, the accolade "2" of the measure "14", 1/2 long, and the
page "130"; core's README, "A skeleton's levels and unit", whose unit
is `pages`), pinned unnamed on `p129` at 5/8, groups its rows as the
flag lists them, each heading its level and name and each row the word
`ordinal` beside the exact value it counts and its unit: the page and
everything above it count `pages`, its own coordinate; an accolade or a
measure counts its own level's items, its coordinate divided by its own
length: `measure 14` `1/4` `measures` (1/8 of 1/2), `accolade 2` `1/4`
`accolades` (1/8 of 1/2), `page 129` `5/8` `pages`, `part Choräle`
`5/8` `pages`, `Book` `13/8` `pages`. Book's Copies write `13/8`, the
raw `13/8 ordinals` (the schema's unit, unchanged) and the pretty `1 5/8
pages`; the accolade's write the value it shows, `1/4`, the raw `1/8
ordinals` (its schema value and unit, undivided) and the pretty `1/4
accolades`. Typing `3/4` into the accolade's field (Enter) moves the pin
to where the accolade reads 3/4 accolades, its schema coordinate 3/8
(3/4 × 1/2): the pin is `pinAt` of the pin at 7/8 on `p129`, and the
field then shows `3/4`. With `meta` `{}` the headings are the names
alone and the unit `ordinals`, every value undivided (`1/8`), the word
still `ordinal`. What would be wrong: the heading or the word kept as
`coordinate`, an accolade still counting pages, the unit symbol kept,
the raw Copy changed, or a typed value read as the schema's (the pin at
1/2 + 3/4).

**A float skeleton** (core's README, "A skeleton's levels and unit": a
count is in its axis's number type, shown as values of that type are,
and a typed count is read with the axis's reader and multiplied back the
same way). `bare` beside the root `fbook` "Floats" (float, 2.0 long,
`[page, accolade]`) of the pages "1" (`fp1`, 1.0 long, of the accolades
"1" (`fa1`, 0.1 long) and "2" (`fa2` at 0.1, 0.9 long)) and "2" (`fp2` at
1.0), pinned unnamed on `fp1` at the double 0.07: `accolade 1`
`0.7000000000000001` `accolades` (0.07 / 0.1 in doubles), `page 1` `0.07`
`pages`, `Floats` `0.07` `pages`; the accolade's Copies write
`0.7000000000000001`, the raw `0.07 ordinals` and the pretty
`0.7000000000000001 accolades` (floats as TimeToShare spells them).
Typing `0.7` into the accolade's field (Enter) moves the pin to the exact
value of the double 0.7 × 0.1 = 0.06999999999999999 on `fp1`, a value a
float holds; typing `1/2` is refused by the float reader, the pin
unchanged, the field invalid and described by core's message `"1/2" is no
float value; write a decimal number`. What would be wrong: the exact
quotient shown (`7…/1…` or `≈`), the pin at 7/10 times 0.1's binary value
(no double), or `n/d` read on a float axis. There is no int skeleton
(`ordinals` admits float or fraction only).

1. **Pinning, as a rule** (pure, a table). A pin selects Timestamp and
   remembers the tab shown before it; a second pin moves the pin and keeps
   that tab; clearing the pin shows that tab again and forgets it; clearing
   without a pin changes nothing. Choosing a tab other than Timestamp
   clears the pin and shows the chosen tab; choosing Timestamp keeps it. A
   pin is held with its block's manifest, the object the view held when it
   was pinned (a pin of a block the view does not hold is held nothing).
   An unnamed pin is outlived exactly when the view's block is gone, its
   manifest is another object or the view's granularity is another object
   than its spec's; an unrelated change (another block's move) leaves it. A
   named timestamp's pin is outlived exactly when its address names no
   timestamp (after `remove` of `timestamp_9`), not by a change of its
   manifest (a `set` of its name).
2. **Pinning, in the drawer.** With Journal chosen in an open drawer,
   `pinTimestamp(pin)` selects Timestamp and shows the pinned rows; a
   second pin keeps them pinned; a click inside the tab's panel keeps the
   pin; a click anywhere else (`clickedAt` with an element outside the
   inspector) clears it and shows Journal, and choosing Timestamp then
   shows the hint "Turn on Show coordinates (C) and click a timeline to pin
   a timestamp. With Show coordinates off, click a timestamp to edit it."
   in the Coordinates area, no name header, no Properties area and no
   table. With
   Properties chosen and the drawer closed, a pin opens it on Timestamp;
   choosing Manifest clears the pin. An unnamed pin is dropped, Timestamp
   staying selected with the hint, when its block's manifest changes, when
   the granularity changes and when its block is deleted; a move of another
   block keeps it. `shownPin()` is the pin the canvas marks: the unnamed
   pin itself, `null` without one. Selecting exactly one named timestamp
   (the drawer's `selected`, as the session reports a selection) opens a
   closed drawer on Timestamp showing it, `shownPin()` the arranger's
   `namedPin` of it; selecting anything else (the block) clears it and
   shows the tab chosen before; two addresses at once show nothing.
   **Selecting a timeline's start or end mark pins that position**:
   selecting exactly `{block, id: T, part: ["start"]}` or `["end"]` (a
   member's marks on its ancestor lines, a segment's boundary) opens the
   drawer on Timestamp with an unnamed pin of `T` at its zero or at its
   length, read as any position on `T` is (the arranger's `timelinePin`),
   no name given, and by the group exactly where a fresh reading there
   reads one (core's `groupstampByDefault`: on a group member above a
   timeline editor), so the pin never depends on which editors were open
   before. In `groups/group_parent_both` (`middle`, offset 4, length 8, in
   `piece` of 16, a member of `group_1` with `recording`, 10.0 seconds), on
   the arranger the start of `middle` shows the groups Middle [coordinate
   `0` ♩], Piece [coordinate `4` ♩], Recording [coordinate `0.0` s], top
   to bottom as `middle`'s line lies above `piece`'s ancestor line (the
   default band order puts `piece`'s children above its line, so its
   line lies below the member) and `recording`'s card below `middle`'s,
   `shownPin()` the arranger's `timelinePin` of `middle` at 0 read by the
   group; its end Middle `8` ♩, Piece `12` ♩, Recording `10.0` s. With
   `middle`'s own timeline editor open its start shows Middle and Piece
   alone, `shownPin()` that pin read
   without the group, as a reading in that editor reads it. Selecting the
   block afterwards keeps that pin, as any unnamed pin is kept. What would
   be wrong: the start of a member pinned without its group on the
   arranger, which it gained only once an editor raising a card opened. The end of `unknown_length`'s root `score` (length not
   known), a mark's label (`["start", "label"]`) and two addresses pin
   nothing: the tab stays as it was.
   **The tab reads the lines the canvas shows**: a named timestamp is
   read on the line of its first place under the innermost open editor
   (the arranger's `namedPin` with `raisedRoot` of its block and that
   editor), the one place rule the canvas's marks and Show matches read.
   In `groups/group_parent_both` a named timestamp `At 8` on `piece` at 8
   quarters lies, on the arranger, on `piece`'s ancestor line in
   `middle`'s card (`piece`'s ancestor card is covered there by
   `group_1`'s frame): Middle [`4` ♩], Piece [`8` ♩], top to bottom as
   `middle`'s line (47.20703125, its pin's member ordinate) lies above that
   ancestor line (85.18359375). With `piece`'s timeline editor open
   (`store.open`), its ancestor card is raised over the frame and the
   timestamp lies on the card's line, where the card draws `middle`'s row
   (51.20703125, the ordinate read) above `piece`'s line: Middle [`4` ♩],
   Piece [`8` ♩]. Closing the editor gives the arranger's reading back,
   `middle` at 47.20703125. Both drawings list the rows in one order
   (the member's card puts the ancestor line where the ancestor's own
   drawing puts it), so the pin's ordinate of `middle` tells them apart.
   What would be wrong: the tab reading the covered card's line on the
   arranger, or the ancestor line the raised card hides while the editor
   is open.
   **A pin keeps the line it was read on** (the canvas hands the line
   over with the pin, `pinTimestamp(pin, line)`), and so does the
   timestamp named from it, while that line is a place of its position;
   a timestamp selected otherwise is read at its first place (a
   selection names addresses, never the line a wedge was pressed on). In
   `bundles/bundle_arranged_conflict` with nothing open (two groups hang
   on `score`, so the block is arranged side by side by default, and
   their stretches overlap, so `group_2`'s frame stands under `group_1`'s
   in one column, drawing.md §8.8, Columns), `score` 8 has two places:
   its ancestor line in `theme_a`'s card (the first) and its ancestor line
   in `theme_b`'s card (the second, `theme_b` starting at 8). Each line
   crosses its own card: a pin of `score` at 8 read on the second shows
   Theme B [`0` ♩], Score [`8` ♩], its member `theme_b` read at the `y`
   of `theme_b`'s line in layout's `lineAxes` of the drawing at that
   moment; naming it "Eight" shows the same groups and member, and
   selecting it again while shown keeps them; selected afresh (the block
   first, then it) it is read at its first place: Theme A [`8` ♩], Score
   [`8` ♩], its member `theme_a` at its own line's `y`. The two lines'
   ordinates differ. What would be wrong: the tab of the named timestamp
   built from the first place's line while the flag showed the second's
   rows. (A shared root is drawn once and its once card lies behind the
   frames, so no line of it is a second place beside the anchors'
   ancestor lines; with the ancestor rows below the member a raised card
   covers every ancestor line of the member's card, so no ancestor line
   is a second place beside a raised card either.)
   **The editor hands the line over** (`shell.test.ts`, the whole page
   with its canvas): in the same workspace, the viewport at (0, 0) and
   zoom 1 and Show coordinates on, a press released on `score` 8 on its
   ancestor line in `theme_b`'s card (its abscissa and ordinate from
   layout's `lineAxes` and `abscissaOf` on the drawing, moved by the
   drawing's origin to the canvas) shows Theme B [`0`], Score [`8`];
   naming it "Eight" stores a timestamp on `score` and shows the same
   groups. What would be wrong: the canvas's line lost between the canvas
   and the drawer (the named timestamp read at its first place: Theme A
   [`8`]).
   **A held unnamed pin is read again when an editor raises or lowers a
   card**, as a fresh reading at its mark reads it under the root raised
   then: by the group exactly where naming it would store a groupstamp
   (never inside a timeline editor), so its rows, the GroupStamp toggle
   and the tab after naming agree. In `groups/group_parent_both`, a pin of
   `middle` at 4 read on its own line with nothing open (a group read, as
   on the arranger: Middle [`4` ♩], Piece [`8` ♩], Recording [`5.0` s])
   shows, once `piece`'s timeline editor is open, the pin read again at
   `middle` 4 under the raised card and without the group: Middle [`4` ♩]
   (the card's row), Piece [`8` ♩], the GroupStamp toggle not pressed; a
   new unnamed pin, read once per pin, manifest, raised root, group reading and line
   (`heldPinOf` asked twice gives the same object, so a change of the view
   elsewhere shows the same pin); after Done the pin held is shown again,
   the same object. The other way round, a pin of `middle` at 4 read on
   the raised card's row of `middle` with `piece`'s editor open (no group:
   Middle [`4` ♩], Piece [`8` ♩], the toggle not pressed) is read again
   after Done on `middle`'s own line, by the group: Middle [`4` ♩], Piece
   [`8` ♩], Recording [`5.0` s], a new pin, the toggle pressed. **A held
   pin read with its group is read again without it inside the member's
   own timeline editor**, which raises no card: the pin of `middle` at 4
   read on its own line with nothing open (Middle, Piece, Recording, the
   toggle pressed) shows, once `middle`'s timeline editor is open, exactly
   the arranger's `timelinePin` of `middle` at 4 on that line without the
   group (Middle [`4` ♩], Piece [`8` ♩], the toggle not pressed), and after
   Done the pin held again, the same object. What would be wrong: rows
   that no fresh reading at the mark gives and that naming the pin does
   not store (the group read kept in a timeline editor, the member's own
   included, or left out after it), or the rows read before while the
   canvas marks the pin on the card's row.
3. **Coordinates, Editor** (the default). One `tbody` per timeline crossed,
   in core's order, headed by its name; its rows in core's order too, top
   to bottom as drawn: the row "coordinate" at its line and one row per map
   labelled by its name, else its ID, at its drawing (a map drawn above the
   line before "coordinate", one drawn below after it; a timeline drawn
   nowhere lists "coordinate", then its maps). A number is a text field
   holding its **exact** text (core's copy text, never rounded by
   `decimals`: `cmap_2` `1.6`, `tempo` `2.0`), its pretty unit beside it
   (core's `prettyUnit`: `♩`, `ticks`, `s` for seconds, `𝅝` for whole
   notes); a label, a measure or
   a missing value is text (`no value here`, `needs a server to expand its
   measure map`). A map with named outputs gives one row per output,
   "<label> · <output>", without a unit. Every coordinate and every invertible map's value
   is editable; a number no position solves (the CombinationMap's outputs)
   is a read-only field, greyed, with the title "This value cannot be
   solved for a position, so it cannot be edited." on the field and its
   cell, the same text, held once in the panel, among the field's
   descriptions. The rows of `bundle_mixed` at 16/5 and of Theme are those
   of the specimens.
4. **Editing values.** Enter or leaving a field commits. On the unnamed
   pin at 16/5, `7/2` in "coordinate of Score" shows the pin at 7/2: the
   drawer's `shownPin()` equals `pinAt(pin, 7/2)`, the field shows `7/2`,
   nothing journalled; `1920` in "ticks of Score" (`cmap_1`) gives the pin at 4 and
   `2.5` in "seconds of Score" (`cmap_2`) the pin at 5 (the maps' inverses). On Theme,
   `9/2` in "coordinate of Score" journals exactly `{type: "set", changes:
   [{target: {block: "timestamps", id: "theme"}, values: {coordinate:
   [9, 2]}}]}`, and `shownPin()` is the named pin read at 9/2; `4`, its
   own coordinate, journals nothing. Text core refuses (`abc`, refused by
   `parseAxisValue`) or a position outside the timeline (`13` on `score`
   of `bundle_mixed`, refused by `positionFor`) keeps the draft, marks the
   field invalid and shows core's message beside it; Escape shows the
   stored value again, valid.
5. **Copy.** Three columns of icon buttons under the headings `value`,
   `value + unit` and `pretty`, titled "Copy the value", "Copy the value
   with its unit written out" and "Copy the value with symbols"; each
   button's label is its title followed by the row's field label ("Copy
   the value of tempo of Theme"), so no two rows' buttons share a label.
   They write core's three texts of the value, its copy text, its raw text
   and its exact pretty text (Theme's `tempo` on `score`, 2.0 seconds:
   `2.0`, `2.0 seconds`, `2″`; the row of Score's group, Phrase's group
   above it holding the inherited `tempo` too), each button its own, and post "Copied 2.0.", "Copied
   2.0 seconds." and "Copied 2″." to the message bar as information. A
   button is shown only where it writes a text of its own: a number
   without a unit (the CombinationMap's outputs `Both · seconds`, 6.0, and
   `Both · ticks`, 5760) has neither a `value + unit` button nor a `pretty`
   one, whose text would be the value's again, only the value's button,
   writing `6.0` and `5760`; their cells stay, empty. A missing value has
   none.
6. **The format switch** is one component in both tabs, the shared
   segmented control: a radio group of buttons of role `radio` (the
   chosen one `aria-checked` "true", each button's `value` its format;
   a press or the arrows choose), "Manifest format" with YAML, JSON, TOML, YAML chosen first, and "Timestamp
   format" with Editor, YAML, JSON, TOML, Editor chosen first. JSON, YAML and TOML show core's
   `timestampJson` of the pin through the Manifest tab's codecs: the JSON
   text is TimeToShare's pretty JSON (`dumps`) of that value (for Theme its
   manifest entry and `mapping`), the YAML text its canonical YAML, keys
   sorted as in JSON; YAML and TOML read "Loading …" until their
   codec is loaded, then the codec's text of the same value. One Copy
   writes the text shown and posts "Copied the JSON." (the format's word).
   **A timestamp's text is a readout, not a manifest**, so the Manifest
   tab's null rule does not apply to it: in TOML, which has no null, every
   object member whose value is null (a map without a value at the
   position; a measure's missing number or length) is left out, at any
   depth; JSON and YAML keep the null. The named timestamp's members are
   its complete form, so every text states `matchstamp` (`false` for these
   timestamps, which no MatchStamp names) beside `display`. The editor's own rule is proven on
   two specimens and one regression, each text written out in full in the
   test, never derived from the code under test:
   - *A map without a value.* `conversion_maps__maps_whole_notes` (block
     `0000000000`) pinned at its named `origin` (`timestamp_1`, at 0 on
     `maps:whole_notes`) without a server: its ChainMap `cmap_1` reaches a
     MeasureRecordMap whose MeasureMap has no rows, so `cmap_1` has no
     value. The JSON text carries `"mapping": {"cmap_1": null}`; the TOML
     text shown in the pane is exactly the named timestamp's members and
     an empty `[mapping]` table, no line for `cmap_1`, and no refusal
     shows.
   - *Every map with a value* (regression). Theme (`theme` of the
     example "Timestamps", at 4 on `score`, its rows all valued) gives the
     same TOML text as before the rule: the codec's text of
     `timestampJson` unchanged, written out in the test.
   - *A null inside a value.* "Bar two" of `group_measure_map` (item 10)
     read with the four measures, measure "2" given with `number` and
     `nominal_length` null: `cmap_1`'s value is that measure's record, and
     its TOML text has a `[mapping.cmap_1]` table without `number` and
     `nominal_length`, while its JSON and its YAML keep both as null
     (`"number": null`, `number: null`).
   The Manifest tab's TOML (`nulls.ts`, `toml.ts`) is untouched: its tests
   in `inspector-text.test.ts` and `inspector-codecs.test.ts` stay as they
   are.
7. **The name header and Properties.** The name header holds "Name" (a
   text field labelled by it); Properties is a two-column grid of keys and
   controls: "Display" (a group of five toggle buttons Wedge, Name, ID,
   Coordinate, Line, in that order, each `aria-pressed` by whether its word
   is in the timestamp's `display`; Line is the word `cross_section`, whose
   stored key is unchanged), on a group member "Group" (one toggle
   GroupStamp, item 7a), and Delete.
   - *Unnamed.* The name field is empty and enabled, with the placeholder
     "Type a name to keep it" (hidden by the panel's style while the field
     has focus) and described by the hint under it in the name header; the
     toggles show the default (Wedge, Name, Line pressed) and, with Delete,
     are disabled and the Properties area greyed (class `unnamed`), each
     described by the hint "Naming the timestamp stores it; then its
     display can be set and it can be deleted."; a click on them journals
     nothing. The Coordinates stay editable and copyable: an unnamed pin is
     moved by them before it is named. Typing "Upbeat" and Enter on the
     unnamed pin at 16/5 journals exactly `{type: "add", into: {block:
     "0000000000", id: "score"}, timestamp: {name: "Upbeat", coordinate:
     [16, 5], groupstamp: true}}` (`score` is a member of the group
     Performance and no editor is open, item 7a) and the one ID the store
     minted for it (`ids`; the test reads it from the view, the timestamp
     named "Upbeat", and calls it `upbeat`); the pane then shows that named
     timestamp: Name "Upbeat", the toggles and Delete enabled,
     `shownPin().named.id` `upbeat`. An emptied name journals
     nothing.
   - *Named.* Theme shows Name "Theme" and no placeholder; "Subject" and Enter journals
     `{type: "set", changes: [{target: {block: "timestamps", id:
     "theme"}, values: {name: "Subject"}}]}`; an emptied name and
     Enter journals nothing, shows "Theme" again and, at the field, "A
     named timestamp keeps a name; Delete removes it."; leaving the field
     unchanged journals nothing.
   - *Display.* Pressed: Theme Wedge, Name, Line; Climax all five;
     Silent none. A toggle sends one `set` of `display` on the timestamp,
     the words in canonical order: ID on Theme `["wedge", "name", "id",
     "cross_section"]`, Wedge on Theme `["name", "cross_section"]`,
     Coordinate on Silent `["coordinate"]`, Line on Climax
     `["wedge", "name", "id", "coordinate"]`; each shows pressed as stored
     afterwards. The toggles are buttons, reached with Tab and pressed with
     Enter or Space.
   - *Delete* journals `{type: "remove", targets: [{block: "timestamps",
     id: "theme"}]}`; the pane then shows the hint and no Properties.
7a. **GroupStamp.** The toggle is offered exactly where core's
   `isGroupMember` holds for the timestamp's timeline, a match timestamp's
   included; whether it is pressed, and what naming stores, is
   core's `groupstampByDefault` for an unnamed timestamp (the innermost
   editor open, `null` for none) and the stored `groupstamp` for a named
   one. Specimens: `bundle_mixed`'s `score`, a member of the group
   `group_1` "Performance" alone; the example "Timestamps", which holds no
   group; the table fixture (MatchClaims below) with a group {`clt_1`,
   `cpt_1`} added by one `add {into: {block}, group}`.
   - *Unnamed, no editor open.* The unnamed pin on `score` at 16/5 shows
     "Group" with GroupStamp pressed and disabled, described by "A
     GroupStamp's line crosses every member of 'Performance'." and by the
     naming hint; naming it journals `groupstamp: true` (item 7).
   - *Unnamed, in a timeline editor of `score`.* GroupStamp is shown not
     pressed; "Upbeat" journals exactly `{type: "add", into: {block:
     "0000000000", id: "score"}, timestamp: {name: "Upbeat", coordinate:
     [16, 5]}, ids: [upbeat]}`, no `groupstamp` (the command's default, `false`).
   - *Named.* The named `upbeat` (stored a groupstamp) shows
     GroupStamp pressed and enabled; a press journals exactly `{type:
     "set", changes: [{target: {block: "0000000000", id: upbeat},
     values: {groupstamp: false}}]}` and shows it not pressed, a second
     press `groupstamp: true`.
   - *A member's descendant.* On `bundle_mixed` with the child
     `second-half` "Second half" (4 quarters at offset 4) added to
     `score`, a member of `group_1` "Performance", by one `add {into:
     score, child}`, and the timestamp "Bar 4" added at 2 on `second-half`
     by one `add {into: second-half, timestamp}` (an ordinary timestamp:
     no `groupstamp` given): selected, it shows GroupStamp not pressed and
     enabled, described by "A GroupStamp's line crosses every member of
     'Performance'." (core's `groupsHolding`: a group holds a timeline when
     it or one of its ancestors is a member, so the group is named
     although `second-half` itself is listed in no group).
   - *A virtual member.* On `groups/virtual_member` (`allegro_default`
     "Allegro, default", a virtual timeline listed in `performance`
     "Performance"), its stored timestamp `timestamp_3` (not a
     GroupStamp) selected shows GroupStamp not pressed and enabled,
     described by "A GroupStamp's line crosses every member of
     'Performance'." (a virtual timeline lies in no tree, so a group
     holds it exactly where its `members` list it, as `isGroupMember`
     already says by offering the toggle).
   - *Not offered.* Theme of the example ("Timestamps" holds no group)
     shows no "Group" key and no GroupStamp toggle.
   - *A match timestamp.* The match timestamp `timestamp_1` on `clt_1` of
     the MatchStamp "Downbeat" named after the group was added (a member,
     so naming stored it a GroupStamp) shows "Group" with GroupStamp
     pressed and enabled, described by "A GroupStamp's line crosses every
     member of 'group_1'." (the group has no name); a press journals
     exactly `{type: "set", changes: [{target: {block, id:
     "timestamp_1"}, values: {groupstamp: false}}]}`.
7b. **The wedge's rotation** (key "Wedge", right after Display). What
   proves it: the value shown is the rotation the drawing gives the
   timestamp's wedge (layout's cascade, read off the block's drawing, not
   recomputed), so a rule reaching the wedge by any selector shows; each
   gesture sends exactly one `style` of one rule addressed to that wedge
   alone, `{type: "style", select: {element: "wedge", addresses: [{id:
   X}]}, set: {rotation: v}, blocks: [block]}`, and Default the same with
   `rotation: null`, which leaves the manifest's rules as they were before
   the first rotation (the rule removed when nothing else is left in it,
   core's `style`). A drag journals nothing until the slider changes. The
   control is a native range input (role `slider`, min −180, max 180, step
   1, its name "Wedge rotation", `aria-valuetext` "<n> degrees" with a
   minus sign U+2212 for a negative value), its value shown beside it as
   "<n>°", and seven stop buttons −180, −135, −45, 0, 45, 135, 180, each
   named "<n> degrees" and pressed exactly while the value is its stop.
   Disabled, the slider is faded (opacity 0.5) but the value beside it is
   text, not a control: it is muted (`rgb(89, 89, 89)`) and faded by no
   opacity; enabled, it keeps its own colour, unfaded. Specimens: the example "Timestamps" (no rule sets a rotation; Theme
   `theme` displays its wedge, Silent `silent` displays
   nothing); `bundle_mixed`'s `score`, a member of "Performance" (item
   7a).
   - *Theme, unrotated.* Value 0, "0 degrees", "0°"; the stop 0 pressed,
     no other; no Default; enabled. The stop −135 journals the rotation
     −135 and then shows −135, the stop −135 pressed and Default. PageUp
     on the slider journals −45 (the next stop above −135), PageDown then
     −135 (the next below). A drag: the input's value set to 42 with an
     `input` event shows "42°" and journals nothing; its `change` journals
     42. PageUp at 180 journals nothing (no stop above). Default journals
     `rotation: null`; the manifest's `graphical.rules` then equal the
     rules before the first rotation, the value is 0 and Default is gone.
   - *A drag shown live.* The drawer is mounted under a context
     recording what it hands the canvas (`transient.ts`, the editor's
     `Canvas` `transient`); what proves a drag is shown and stored once:
     every step hands the canvas the very `style` the release journals, at
     the step's value and for the timestamp's block, and the store
     journals exactly one entry per drag, whichever of the release and
     `change` comes first. On Theme (0): a press on the slider, `input` at
     30 and at 31 hand `{block: "timestamps", command: <the style at
     30>}` and then 31, the value shown "31°" and nothing journalled; an
     `input` at 31 again hands nothing more; an `input` at 0 (the stored
     value) hands `null`; an `input` at 42 hands 42; its `change` hands
     `null` and journals 42; the release that follows journals nothing
     more. A second drag to 50 released before its `change`: the release
     journals 50 and hands `null`; an `input` at 55 and a `change` after
     the release (Firefox ends a native range drag on the release by
     setting the value at the pointer and firing both) hand and journal
     nothing, the slider staying "50", "50°". The ended drag is kept
     only until the release's own events have passed, the next task: with
     the timers faked, a drag to 60 released, then the pending timer run
     (no key, no press), an `input` at 70 hands 70 and shows "70°", and its
     `change` hands `null` and journals 70, one entry, so the control is
     not left ignoring input.
     *Escape.* Theme turned 45 by its stop, a drag to 60, then Escape on
     the slider: it hands `null`, prevents the key's default, and the
     slider shows the stored 45 again (value "45", "45°"); a further
     `input` at 70 in that drag hands nothing and leaves the slider at
     "45"; the release and a `change` journal nothing, nor do an `input`
     at 75 and a `change` coming after the release (Firefox ends a native
     range drag on the release by setting the value at the pointer and
     firing both): the slider stays "45", "45°", nothing handed; PageUp
     then commits 135, the next stop, so the ended drag holds no key back,
     and a new drag to 100 is shown and released as one entry. *A
     cancelled pointer.* Theme turned 45, a drag to 80 ended by a
     `pointercancel` on the window: it hands `null`, shows 45, and an
     `input` at 85 and a `change` after it hand and journal nothing. *Removed mid-drag.* A drag to 90,
     then the drawer unmounted: the last thing handed is `null`. Escape
     with no drag under way is left to the page (not prevented).
   - *A rule by another selector.* `{type: "style", select: {element:
     "wedge", within: "score"}, set: {rotation: 90}, blocks:
     ["timestamps"]}` (every wedge of `score`) makes Theme show 90, the
     stop buttons none pressed, and no Default (no rule addressed to the
     wedge alone states it).
   - *Wedge not displayed.* Silent shows 0, the slider, the stops and
     Default disabled, described by "Turn the Wedge on to rotate it.".
     Theme rotated to 45 and its Wedge toggled off keeps 45 (the stated
     value, its wedge not drawn), disabled, Default shown and disabled.
   - *Unnamed.* The unnamed pin on `score` at 16/5 (naming would store a
     groupstamp, item 7a) shows 0, "0 degrees", disabled, described by
     the naming hint alone: a groupstamp's wedge marks its primary
     coordinate and stands at 0 like any timestamp's (drawing
     specification section 4; only a secondary coordinate's wedge turns
     −45), so no hint names another initial value.
   - *Named groupstamp.* Named "Upbeat" (`upbeat`, a groupstamp
     displaying its wedge): 0 read from the drawing, no Default,
     enabled. The stop 45 journals `rotation: 45` on `upbeat` and
     shows 45 with Default; Default journals `rotation: null` and shows 0
     again.
   - *In a timeline editor.* With the timeline editor of `score` open in
     the example, the stop 45 on Theme is accepted and the editor's
     session holds the `style` as its last entry (the rule is addressed to
     an element of the edited timeline).
8. **Coordinate granularity** shows the workspace's two settings, fields
   "Denominator" and "Decimals" (the defaults 2520 and 3), each with its
   hover hint as `title`, with or without a timestamp, in one line below
   the heading. Typing 5 as the denominator and 6 as the decimals sets
   `settings.granularity` to `{denominator: 5, decimals: 6}`, with no
   journal entry and no undo step. Typing 0 as the denominator or 16 as the
   decimals marks the field invalid with core's problem message beside it
   and changes no setting; leaving the field shows the stored value again,
   valid.
9. **The server's MeasureMaps** reach the canvas through one adapter of
   the client: the rows a server answers pass as they are (the same
   array); a `ServerError` with status 501 (the server cannot expand
   MeasureMaps) becomes `unsupported`; a request no server answered
   (code `unreachable`, or a proxy's 502 or 504, as the development
   server's proxy answers while no server runs behind it) becomes
   `unreachable`; any other failure (a 500, a 422, an error that is no
   `ServerError`) stays a rejection with the same error.
10. **A named timestamp's MeasureMaps** are the canvas's: the drawer reads
    a named timestamp with the rows the canvas's `knotsOf` gives for its
    block's manifest, asked anew whenever its pin is read, so a pin is
    read again when they arrive; without `knotsOf` it reads them as
    `no_server`. Specimen: `group_measure_map` (block `0000000000`), its
    `score` (16 quarters) with the `MeasureRecordMap` `cmap_1`, and the
    timestamp "Bar two" added at 6 on `score` (given the ID `bar_two`, which
    its JSON, YAML and TOML texts write); the rows of `measuremap_1`
    are four 4/4 measures named "1" to "4" at qstamps 0, 4, 8 and 12, so 6
    lies in measure "2". Selected while `knotsOf` answers `pending`, the row
    `cmap_1` reads "waiting for the server"; once it answers the rows (a
    reactive source changing, no new selection) the row reads "2", and the
    shown pin equals, part for part, the arranger's `namedPin` read with
    those rows. An unnamed pin there, the arranger's `timelinePin` of
    `score` at 6 read with the same rows as a click on the arranger reads
    it (by the group `Edition`), shows the same rows and below them MIDI's,
    read with the same rows: `cmap_3` (`ppq` then the MeasureMap) `2` and
    coordinate `2880` ticks (6 × 7680/16, `midi`'s 7680 ticks drawn as
    `score`'s 16 quarters). Without
    `knotsOf` the row reads "needs a server to expand its measure map".
    The drawer gives the same `knotsOf` to the Matchstamp tab, whose
    Coordinates read their conversion-map rows with it: the MatchStamp
    "Bar two" named by one `add {into: {block}, matchstamp: {name: "Bar
    two", anchors: [[{timeline: "score", coordinate: [6, 1]}, {timeline:
    "midi", coordinate: 2880}]], match_claims: ["claim_1"]}, ids:
    [bar_two_match]}` and selected
    shows the row `cmap_1` of `score` and the row `cmap_3` of `midi` (2880
    ticks = 6 quarters through its `ppq`) as "waiting for the server"
    while `knotsOf` answers `pending`, then both "2" once it answers the
    rows; without `knotsOf` both read "needs a server to expand its
    measure map".
11. **The inspector's top stays put.** The editing bar and the tab list lie
    outside the element that scrolls the panels (`.panels`), so they never
    scroll; in the Timestamp and the Matchstamp tab the name header is the
    first element of the pane, before Coordinates. That it stays visible
    while the pane scrolls (`position: sticky`, `top: 0`) and that its
    label is bold (`font-weight` 700) is a matter of computed style, which
    jsdom does not compute: the end-to-end spec `coordinates.spec.ts`
    proves it in the browser (e2e README, "Show coordinates").

## How IRIs are shown (`iris.test.ts`)

Wherever the editor shows an IRI it shows a slug, `prefix:local`, as it
shows every other ID, and keeps the full IRI for the hover (the title) and
for copies; an IRI it knows nothing of is shown as written. What it knows
is the schema package's: the shipped catalogue's identifier systems
(`recognize` over each thing's URL patterns, the thing's `prefix`), the
catalogue's namespaces and aliases (`compactIri`) and the namespaces a
manifest's `@context` declares; the editor adds one table, the slug word of
a system whose things have no prefix (`mbid` for MusicBrainz, whose
identifiers are MBIDs), and otherwise writes the system's catalogue ID. So
the oracles are the catalogue's patterns and prefixes and the IRIs below,
each written in the test; `shownIri(names, written)` with `names` =
`iriNames(defaultCatalogue(), C)`, `C` = `{ex: "https://example.org/",
tilie: USER_TAG}`, gives `{text, iri}`:

1. **A thing of a system.**
   `http://musicbrainz.org/work/8d331505-4d88-39ae-81c7-bec5da77af96` →
   `mbid:8d331505-4d88-39ae-81c7-bec5da77af96`, and so does its `https:`
   form with `www.`, each carrying its own IRI as written;
   `https://musicbrainz.org/recording/7A0C7C3B-…` → `mbid:` with the value
   lowered (the thing writes it lower case); `http://www.wikidata.org/entity/Q235650`
   and the page `https://www.wikidata.org/wiki/Q235650` → `wd:Q235650`
   (the thing's prefix); `https://d-nb.info/gnd/124927521` →
   `gnd:124927521`; `https://www.youtube.com/watch?v=Ch2mrPm1JnM` →
   `youtube:Ch2mrPm1JnM` (the system's ID); `https://doi.org/10.1000/182`
   → `doi:10.1000/182`.
2. **A namespace.** `http://schema.org/VideoObject` and, through the
   catalogue's alias, `https://schema.org/VideoObject` →
   `schema:VideoObject`; `https://example.org/thing` → `ex:thing` (the
   context's namespace); `https://example.org/people/editor` as written
   with no IRI (a rest holding `/` is no local name).
3. **As written.** A compact IRI keeps its text and carries the IRI it
   stands for: `wd:Q1` → `{wd:Q1, http://www.wikidata.org/entity/Q1}`,
   `ex:sources/a` → `{ex:sources/a, https://example.org/sources/a}`. An
   IRI nothing knows (`https://example.com/a`, `urn:isbn:0451450523`), a
   name ("Clair de lune") and a reference within the manifest (`#clt_6`)
   are shown as written with no IRI.
4. **The namespaces.** `prefixesOf(catalogue, C)` is the catalogue's
   prefixes with `ex` added; `tilie` (a namespace ending in neither `/`
   nor `#`) and a key beginning with `@` are left out, and a context
   prefix overrides the catalogue's of the same name.

## A provenance entry (`provenance.test.ts`, `matchstamps.test.ts`)

One data shape and one component show a provenance entry in both tabs, a
Metadata pair's and a MatchClaim's: `lineOf` reads an entry into an
`EntryLine`, `paradataRows` lists its paradata, `Provenance` shows it
behind a Provenance button (the panel tests of both tabs read it). The
oracles are the entries written in the test.

1. **Who.** `whoOf`: `G` → "Gerhardt"; `https://orcid.org/0000-0002-1825-0097`
   → its iD; `…:user:Clara%20Wieck` → "Clara Wieck"; `TILIE` → "TiLiE";
   any other IRI as written, or, given names, as shown
   (`http://www.wikidata.org/entity/Q1` → `wd:Q1`).
2. **An entry** (`lineOf`) reads every actor and every IRI of `stated_by`
   as the IRI it stands for under the manifest's context (core's
   `actorIri`, as the belief filter does), the service and the basis as
   shown. The entry `stated_by` [`ex:people/editor`, `tilie:Gerhardt`],
   date 2026-11-18, method `manual`, service
   `http://www.wikidata.org/entity/Q2`, basis [`ex:sources/a`,
   `http://musicbrainz.org/work/8d331505-4d88-39ae-81c7-bec5da77af96`],
   beliefs `tilie:Gerhardt` true (2026-11-19) and `ex:people/editor`
   unlikely (2026-11-18, note "check"), under the names of `C` for the
   user Gerhardt (no ORCID): `statedBy` [{`P`, no IRI}, {"Gerhardt",
   `G`}]; service {`wd:Q2`, its IRI}; basis [{`ex:sources/a`,
   `https://example.org/sources/a`}, {`mbid:8d331505-…`, its IRI}];
   beliefs `[actor as written, iri, who, belief]` [`tilie:Gerhardt`, `G`,
   "Gerhardt", true], [`ex:people/editor`, `P`, `P`, unlikely];
   `beliefOf` `"true"`. Without a context the actors are the texts as
   written and `beliefOf` is `null`.
3. **Paradata.** `paradataRows` lists `{key, label, items}` in the one
   order and words of both tabs: statedBy "stated by", method "method",
   service "service", basis "basis", match "match", note "note", date
   "date", only those the entry states, each item as its line holds it (a
   word with no IRI): here stated by (two items), method, service, basis
   (two items), date; an empty entry none.
4. **A MatchClaim's entry** (`claimEntryLine`, in `matchstamps.test.ts`
   on its MatchClaim table; the shipped catalogue and the manifest's
   context): `null` for an entry the table does not state;
   while unread, the table's beliefs (`claim.beliefs`) and no paradata;
   once read (`stated_by` the user, 2026-11-20, `imported`, the service
   `https://example.org/aligner`, the other actor believing it true on
   2026-11-21 with the note "seen in the score"), the entry's line:
   `statedBy` the user's name with the user's IRI, the service as written
   with no IRI, the belief with its date and note.

## MatchClaims and the Matchstamp tab (`matchstamps.test.ts`, `matchstamp-panel.test.ts`, `matchclaims-loading.test.ts`, `matchclaim-beliefs.test.ts`, `tables-dialog.test.ts`)

The anchor index, the belief mask, the comparison of a named MatchStamp
with the table and every MatchStamp command are core's, the answer's
decoding the client's; the tests read them from their owner and prove what
the editor adds: which index it builds for which filter, the order it puts
coordinates and anchors in, what it shows and in which words, the commands
it sends, and how a table reaches a block. The table is built with core's
`matchClaimColumns` over the manifest of TimeToShare's table fixture
(`fixtures/tables/<version>/tables.tts.yaml`: roots `clt_1` (quarters,
fraction, child `clt_2`), `cpt_1` (seconds, float), `dpt_1` (samples,
int), no `graphical`), its timelines numbered by ID (`clt_1` 0, `clt_2` 1,
`cpt_1` 2, `dpt_1` 3), five instant MatchClaims:

| Claim | A | B | Beliefs |
|---|---|---|---|
| `claim_1` | `clt_1` 0 | `dpt_1` 0 | none |
| `claim_2` | `clt_1` 0 | `cpt_1` 0.0 | none |
| `claim_3` | `clt_1` 4 | `dpt_1` 176400 | the user `false` |
| `claim_4` | `clt_1` 4 | `dpt_1` 176400 | another actor `true` |
| `claim_5` | `cpt_1` 8.0 | `dpt_1` 352800 | the user `true` |

The user is the default user (`statedBy(DEFAULT_USER)`), the other actor
`tag:example.org,2026:other`.

1. **The indexes.** Under the default filter (every timeline, the belief
   states true, undecided and unlikely: everything the user does not
   believe false) the compared and the shown index are one object, with 4
   unique anchors (`claim_3` left out, `claim_4` still stating its anchor)
   and 3 potential MatchStamps: {`clt_1` 0, `cpt_1` 0.0, `dpt_1` 0},
   {`clt_1` 4, `dpt_1` 176400}, {`cpt_1` 8.0, `dpt_1` 352800}. Under the
   states `["true"]` 1 anchor (`claim_5`'s); under `["false"]` 1 anchor
   (`claim_3`'s, `clt_1` 4 – `dpt_1` 176400); under `["undecided"]` 3
   anchors (`claim_1`'s, `claim_2`'s, `claim_4`'s); under all four states
   the 4 anchors of the default (`claim_3` and `claim_4` state one).
   The indexes carry the user's belief per row (core's `believedBy`, its
   numbers in `ANCHOR_BELIEFS`, false 0 … true 3): `[2, 2, 0, 2, 3]`, the
   same array object for every filter. With
   the timelines `[clt_1, dpt_1]` the compared index keeps 4 anchors and
   the shown one has 2 (`claim_1`'s and `claim_4`'s): the timelines narrow
   what is shown, never what a named MatchStamp is compared with. The same
   table, filter and context give the same index objects again.
   **Bounded**: per table the indexes of the 4 keys used last are kept
   (`RECENT_INDEXES`), the one used least recently evicted. Counted on the
   cache itself (`cachedIndex`, a build function counting its calls): five
   distinct keys build 5 times and evict the first; asking the first again
   builds it once more (6), and a sixth ask of it builds nothing (6); a key
   asked again before the fifth distinct key (a hit) is kept, so the key
   used least recently goes instead. Through `matchIndexes`: the compared
   index and four timelines filters (`[clt_1]`, `[cpt_1]`, `[dpt_1]`,
   `[clt_1, dpt_1]`) leave the first filter's shown index evicted, so
   asked again it is a new object (`not.toBe`) equal to the first
   (`toEqual`), while the compared index, used by every call, is the same
   object throughout.
2. **Screen order** is the arranger's one screen order (`screenPlace`,
   `screenOrder`, `inScreenOrder` over the block's drawing, which its own
   tests prove), the flag's too; the editor keeps no order of its own.
   The block draws `clt_1` above `cpt_1` above `dpt_1`.
   The potential MatchStamp of `clt_1` 0 lists its timestamps `clt_1` 0,
   `cpt_1` 0.0, `dpt_1` 0 and its anchors [`clt_1` 0, `cpt_1` 0.0], then
   [`clt_1` 0, `dpt_1` 0] (each anchor upper coordinate first, the anchors
   by their first, then their second coordinate), its MatchClaims
   `claim_1`, `claim_2`.
   **Its Coordinates are the Timestamp tab's** (one component): one
   `tbody` per timestamp in that order, headed by its timeline's name, its
   row "coordinate" a text field holding the exact value (`clt_1` `0`,
   `cpt_1` `0.0`, `dpt_1` `0`) with the pretty unit (`♩`, `s`, `smp`),
   **disabled** (a MatchStamp's coordinates are not edited), and the three
   Copy columns `value`, `value + unit`, `pretty` with the Timestamp tab's
   buttons and texts, copied in that order: `clt_1` `0`, `0 quarters`,
   `0 ♩`; `cpt_1` `0.0`, `0.0 seconds`, `0″`; `dpt_1` `0`, `0 samples`,
   `0 smp`. **Each timestamp's groups are exactly the Timestamp tab's for
   a timestamp at that coordinate** (core's `timestampRows` of the
   arranger's `timelinePin`, the cross-section `namedPin` reads a named
   timestamp with, so both tabs share one spec builder): the timeline's
   group, its coordinate row and the rows of the conversion maps drawn for
   it, top to bottom as drawn, then one group per ancestor, parent first, then one per timeline of
   its subtree its line crosses, with the maps drawn for each: with the
   LinearMap `rate` "Rate" (seconds → samples,
   scalar 44100, offset 0) added to `cpt_1` by one `add {into: cpt_1,
   map}`, the potential MatchStamp of `cpt_1` 8.0 shows the groups `cpt_1`
   [Rate `352800` smp, drawn above `cpt_1`'s line, disabled, copied
   `352800`, `352800 samples`, `352 800 smp` (8.0 × 44100 written on the
   samples axis, an int); coordinate `8.0` s] and `dpt_1` [coordinate `352800` smp]. **Ancestors of
   the MatchStamp's timelines are listed exactly as the Timestamp tab
   lists them** (one component, one row builder). Both cases below are
   about the timelines of a match timestamp's own subtree and ancestry:
   their match timestamps lie on members of `group_1` and are therefore
   GroupStamps when named (item 2b), so each case first turns both
   GroupStamps off through their toggles in the Lines (two journal
   entries), and the groups are read as of an ordinary timestamp. On `bundle_mixed`
   with the child `second-half` "Second half" (4 quarters at offset 4)
   added to `score` (12 quarters, maps `cmap_1`, `cmap_2`) by one `add
   {into: score, child}`, the MatchStamp "Climax" named by one `add {into:
   {block}, matchstamp: {name: "Climax", anchors: [[{timeline:
   "second-half", coordinate: [2, 1]}, {timeline: "performance",
   coordinate: 3.0}]], match_claims: ["claim_1"]}}` shows, without a
   table, the groups "Second half" [seconds `3.0` s, ticks `2880`
   ticks, coordinate `2` ♩: `score`'s two maps, which `second-half`
   inherits over its whole span (drawing.md section 6.4, Conversion maps),
   read at 2 + its offset 4, in the slots they take on `score`'s line],
   "Score" [seconds `3.0` s, ticks `2880` ticks, coordinate `6` ♩: 2 + the
   offset 4, its maps drawn above its line in the card the coordinate's
   line crosses (6 quarters at 120 to a minute, 6 × 480 ticks), as in the
   Timestamp tab], "Performance" [samples `132300` smp,
   3.0 × 44100, drawn above its line; coordinate `3.0` s], every field
   disabled. The maps are unnamed, so each map row is labelled by the unit
   it converts to, as in the Timestamp tab, and its ID is the label's
   title: the row labels' titles read `cmap_2`, `cmap_1`, none (the
   coordinate), `cmap_2`, `cmap_1`, none, `cmap_3`, none. Every map row
   in this section is labelled so (seconds `cmap_2`, ticks `cmap_1`,
   samples `cmap_3`); before unnamed maps were labelled by their unit
   these rows read the IDs. And the
   groups of its match timestamp on `second-half` (the first two) equal,
   heading for heading and row for row ([label, text, unit]), what the
   Timestamp tab shows for that match timestamp's own pin
   (`namedPinOf`). Before the ancestors were added the "Score" group was
   missing, and before the coordinates followed the whole card its map
   rows, which this case fails on. **Crossed descendants and hidden
   maps follow the drawing as in the Timestamp tab**: on the same manifest,
   with the conversion-maps band of `score` hidden by one `style` (`select
   {addresses: [{id: score, facet: conversion_maps}]}`, `set {display:
   none}`, block A), the MatchStamp "Turn" named by one `add` with the
   anchor [`score` `[6, 1]`, `performance` `3.0`] shows the groups "Second
   half" [seconds `3.0` s, ticks `2880` ticks, coordinate `2` ♩: 6 −
   the offset 4, the child its line crosses, drawn above `score`'s line,
   so listed first; the maps it inherits drawn in its own band, which the
   rule hiding `score`'s band leaves], "Score" [coordinate `6` ♩;
   no `cmap_1`, `cmap_2` row: their band is not drawn], "Performance"
   [samples `132300` smp; coordinate `3.0` s];
   the groups of its match timestamp on `score` (the first two) equal what
   the Timestamp tab shows for that match timestamp's own pin. A builder
   anchoring on the timeline with all its maps and its ancestors alone
   lists the two map rows and no "Second half", which this case fails on.
   The tab has no
   "Properties" heading: under the name header come the areas Coordinates,
   Lines, MatchClaims and the MatchClaim filter, each a `section` named by
   its heading. While the MatchStamp is potential (unnamed) the name field
   is described by "Naming the MatchStamp stores it; then its lines'
   display can be set." and every toggle of its lines is disabled (3
   timestamps × 5 + 2 anchors × 2 = 19).
2a. **Lines** list every dashed line of the MatchStamp in the one screen
   order (`inScreenOrder`, the arranger's, which its tests prove): each
   timestamp line at its coordinate's place, each anchor line just before
   the line of its lower coordinate (an anchor's second, its coordinates
   being in screen order), anchors meeting one coordinate by their upper
   one; so a chain alternates. The potential MatchStamp of `clt_1` 0 lists,
   as `[kind, label]`: timestamp `clt_1 0 ♩`, anchor `clt_1 – cpt_1`,
   timestamp `cpt_1 0″`, anchor `clt_1 – dpt_1`, timestamp `dpt_1 0 smp` (a
   timestamp labelled by its timeline's name and its pretty coordinate, an
   anchor by its two timelines' names, no ID while potential). A timestamp
   line carries the Timestamp tab's toggles (one component, its words
   Wedge, Name, ID, Coordinate, Line), showing what naming stores
   (TimeToShare's default of a match timestamp: Line alone pressed); an
   anchor line Line and Name, none pressed while potential. Named
   "Downbeat" (item 3) the lines are `clt_1_at_0`, `downbeat_cpt`,
   `cpt_1_at_0`, `downbeat_dpt`, `dpt_1_at_0`, each label followed by its ID;
   the timestamps show Line pressed alone, `downbeat_cpt` Line and Name,
   `downbeat_dpt` Line. Wedge on `cpt_1_at_0`'s line journals exactly one
   `{type: "set", changes: [{target: {block, id: "cpt_1_at_0"}, values:
   {display: ["wedge", "cross_section"]}}]}` and shows Wedge and Line
   pressed; Name on `downbeat_dpt`'s journals the anchor's `display` `["line",
   "name"]`. **A shared match timestamp**: after a second MatchStamp
   "Other" is added by one `add {into: {block}, matchstamp: {name: "Other",
   anchors: [[clt_1 [0, 1], dpt_1 176400]], match_claims: ["claim_3"]}}`,
   which reuses `clt_1_at_0` (core reuses a match timestamp per timeline
   and exact value), Downbeat's `clt_1_at_0` line alone says "Also a line
   of MatchStamp 'Other': a change shows there too."; the other lines say
   nothing of the kind.
2b. **GroupStamps and the coordinates the MatchClaims state.** A new
   match timestamp on a timeline lying in a group is a GroupStamp (core's;
   naming closes the editors in the way, so it is the block's scope), and
   a named MatchStamp's Coordinates read each match timestamp through its
   own pin, so a GroupStamp lists the other members of its groups exactly
   as the Timestamp tab does for that timestamp. Every group of the
   Matchstamp tab's Coordinates says how its timeline takes part: its
   `tbody` carries `data-through` (`claimed`, `ancestor`, `crossed`,
   `group`), and a caption row `tr.through` under the heading says it in
   words: "stated by MatchClaims", "ancestor", "crossed by its line",
   "through group 'G'". Only the row "coordinate" of a `claimed` group is
   the value the MatchClaims state: it alone is set apart (`tr.claimed`,
   bold), its maps' rows and every other group stay plain. The Timestamp
   tab's groups carry none of this. Each timestamp line of the Lines whose
   timeline lies in a group carries the Timestamp tab's GroupStamp toggle
   in `.groupstamp`, described by the same words ("A GroupStamp's line
   crosses every member of 'G'."); a press journals the match timestamp's
   `set {groupstamp}` and nothing else. Specimen "Turn": `bundle_mixed` (its
   `group_1` "Performance" holds `score`, 12 quarters, and `performance`,
   12.5 seconds with `cmap_3` seconds → samples × 44100), the child
   "Second half" added to `score` (4 quarters at offset 4, `SECOND_HALF`),
   `score`'s conversion-maps band hidden (as in item 2), and "Turn" named
   by one `add` with the anchor [`score` `[6, 1]`, `performance` `3.0`],
   claim `claim_1`, the command giving the IDs `turn`, `turn_score`,
   `turn_performance` and `turn_anchor`: core writes `turn_score` on `score` and
   `turn_performance` on `performance`, both `groupstamp: true`.
   - *Lines*, as [label, display toggles pressed, GroupStamp pressed]:
     "Score 6 ♩ turn_score" [Line] pressed; the anchor "Score –
     Performance turn_anchor" [Line, Name] with no GroupStamp toggle;
     "Performance 3″ turn_performance" [Line] pressed; every toggle enabled.
   - *Coordinates with both GroupStamps on*, the coordinates in screen
     order (`score` above `performance`), each coordinate's groups top to
     bottom as core's `timestampRows` lists them, as [heading, through,
     caption, rows (label, text, disabled, unit)]. The coordinate on
     `score`, read from `turn_score`'s pin: "Second half" crossed
     [seconds 3.0 s, ticks 2880 ticks, the maps it inherits, at 6;
     2 ♩, 6 − its offset 4; drawn above `score`'s line]; "Score" claimed
     [6 ♩; no map row, its band is hidden]; "Performance" group "through group
     'Performance'" [samples 275625 smp = 6.25 × 44100, drawn above its
     line; 6.25 s = 6 × 12.5/12, the members' drawn ends]. The coordinate on `performance`, read
     from `turn_performance`'s pin: "Score" group "through group 'Performance'"
     [72/25 ♩ = 3.0 × 12/12.5; "Second half" is not listed, since 72/25
     lies before its offset 4, outside its span]; "Performance" claimed
     [samples 132300 smp; 3.0 s]. Bold: exactly the "coordinate" rows of
     "Score" in the first and of "Performance" in the second coordinate.
   - *The toggle.* Pressing `turn_performance`'s GroupStamp journals exactly
     `{type: "set", changes: [{target: {block, id: "turn_performance"},
     values: {groupstamp: false}}]}`; its toggle then shows not pressed,
     and the coordinate on `performance` lists "Performance" claimed alone
     [samples 132300 smp; 3.0 s], the first coordinate's groups unchanged.
   - *Both tabs alike.* The Timestamp tab showing `turn_score` lists, heading for
     heading and row for row ([label, text, unit]), the first coordinate's
     three groups.
   - *A virtual member.* On `groups/virtual_member` "Turn" named by one
     `add` with the anchor [`allegro_default` `[500, 1]`, `recording`
     `3.0`] (the same IDs): both timestamp lines carry the GroupStamp
     toggle pressed, each described by "A GroupStamp's line crosses every
     member of 'Performance'.", the anchor none; the Coordinates, as
     [heading, through, caption]: "Allegro, default" claimed, "Recording"
     group "through group 'Performance'", then "Allegro, default" group
     "through group 'Performance'", "Recording" claimed. The virtual
     member is read through the group it is listed in, as any member.
   - *Potential.* One rule: a potential MatchStamp's timestamp line and
     its Coordinates both show the match timestamp naming will store
     there (core's `namedAsGroupstamp`): where the manifest holds a match
     timestamp on that timeline at that exact value, naming takes it and
     it keeps its own `groupstamp`; else naming adds one, a GroupStamp
     exactly where the timeline lies in a group. The toggle shows that,
     disabled until the MatchStamp is named, and the Coordinates read the
     group through the arranger's `timelinePin` exactly where it is on,
     nothing stored, so they equal the named MatchStamp's before and after
     naming. On the same manifest, unnamed, with a table of one MatchClaim
     `score` 6 – `performance` 3.0 (timelines `performance` float, `score`
     fraction), the potential MatchStamp shows both timestamp lines'
     GroupStamp pressed and disabled (naming adds two GroupStamps), and its
     Coordinates are exactly those of the named "Turn" with both
     GroupStamps on (above): "Second half" crossed, "Score" claimed,
     "Performance" through group 'Performance', then "Score" through group
     'Performance' [72/25 ♩], "Performance" claimed. Nothing is stored yet,
     and the potential overlay draws no frame line.
   - *Potential, reusing a match timestamp that is no GroupStamp.* With
     "Turn" named and `turn_performance`'s GroupStamp turned off, a table of
     one MatchClaim `claim_2`, `score` 5 – `performance` 3.0, shows the
     potential MatchStamp whose coordinate on `performance` lies on
     `turn_performance`: its line "Performance 3″" shows GroupStamp not
     pressed (naming takes `turn_performance` as it is), the line "Score 5 ♩"
     pressed (naming adds a GroupStamp on `score` at 5), both disabled;
     the coordinate on `performance`, read without its group, lists
     "Performance" claimed alone [samples 132300 smp; 3.0 s], the last
     group of the Coordinates, after the coordinate on `score`, read
     through the group: "Second half" crossed [seconds 2.5 s, `cmap_1`
     2400 ticks, inherited, at 5; 1 ♩, 5 − its offset 4],
     "Score" claimed [5 ♩], "Performance" through group 'Performance'
     [samples 229688 smp: the float below times 44100 is 229687.5 in
     binary64, a tie, which an int axis rounds to the even integer; 125/24
     s = 5 × 12.5/12, written as the float nearest it,
     5.208333333333333]. Naming it then stores
     `turn_performance` unchanged (`groupstamp: false`) and a new
     match timestamp on `score` at 5 with `groupstamp: true` (its ID, the
     MatchStamp's and the anchor's the store's first three mints,
     `storeMints`), and the named
     MatchStamp's lines show exactly the states the potential one
     showed.
   **Screen order follows the raised card.** The tab reads every place
   it shows under the innermost open editor (layout's `raisedRoot`
   of the shown block and that editor, passed to `potentialStamp`,
   `namedStamp`, `stampGroups` and `stampLines`), as the canvas draws the
   matches. On `groups/group_parent_both` with a table of
   one MatchClaim `p_1`, `middle` 1 ↔ `piece` 3 (both fractions), the
   potential MatchStamp of `middle` 1: on the arranger `middle` 1 lies at
   (414.0390625, 47.20703125) and `piece` 3 on `piece`'s ancestor card
   left of the frame, at (210.33544921875, 85.18359375) (the card's line
   from 60.33544921875 at 50 per quarter; the seam at `middle`'s start
   puts what lies left of `middle`'s span outside the frame's left edge,
   drawing.md section 8.8, step 2), so the Coordinates are the groups of
   `middle` 1 (Middle [`1` ♩] at its line, 47.20703125; Piece [`5` ♩],
   its ancestor, at the ancestor line below it, 85.18359375; Recording
   [`1.25` s], through `group_1`, since naming stores a GroupStamp on a
   group member, at 122.5859375), then Piece [`3` ♩]. With `piece`'s
   timeline editor open the card is raised (from (8, 36.20703125),
   1013.0390625 × 63.37890625, its bottom at 99.5859375; the arranger's
   README, "A member in the raised card"): `middle`'s own line at
   47.20703125 lies inside it and is not seen, and a member drawn in the
   raised card is placed on the card's row that holds it, so `middle` 1
   lies on the card's `middle` row at (414.0390625, 51.20703125) and
   `piece` 3 stays on the card's `piece` line at (210.33544921875,
   85.18359375). Topmost first, `middle` 1 comes first, and its pin is
   read on that row: Middle [`1` ♩] at 51.20703125, its ancestor Piece
   [`5` ♩] at the card's `piece` line (85.18359375), Recording [`1.25` s]
   at its member card's line (122.5859375, outside the card); then Piece
   [`3` ♩]: the
   order the arranger shows, since the member's card puts `piece`'s
   ancestor line where `piece`'s own drawing puts its line, below its
   children. Closing the editor (Done) gives the same order. What would
   be wrong: Piece [`3` ♩] ordered by a place the raised card covers.
   **What is stored never follows it.** Naming (`stampToName`, read from
   the potential MatchStamp with nothing raised) and Update
   (`updateCommand`) store each anchor's coordinates, and the anchors, in
   the screen order of nothing raised, whichever editor is open, so one
   MatchStamp is stored one way. On `groups/group_parent_both` the places
   are (the drawing read with nothing raised | with `piece`'s card
   raised): `piece` 3 (210.34, 85.18) | the same, `recording` 2.5
   (464.04, 122.59) | the same, `middle` 1 (414.04, 47.21) | (414.04,
   51.21), the card's `middle` row.
   - Naming "Pickup" the potential MatchStamp of a table of one MatchClaim
     `p_1`, `piece` 3 ↔ `recording` 2.5 (the group partner of `piece`'s
     child `middle`): `piece` 3 lies above `recording` 2.5, so the one
     `add` stores the anchor [`piece` [3, 1], `recording` 2.5],
     MatchClaims `["p_1"]`; the tab shows Piece [`3` ♩]
     first (the card's `piece` line left of the frame, 85.18359375, above
     `recording` 2.5 at 122.5859375), then `recording` 2.5's groups
     (naming stores a GroupStamp on a group member, so its pin reads
     `group_1`'s other member `middle` and its ancestor `piece`) Middle
     [`2` ♩] (its member card's line, 47.20703125), Piece [`6` ♩]
     (`piece`'s ancestor line, 85.18359375), Recording [`2.5` s]. `middle` 2 is `recording` 2.5 scaled by the
     group, 2.5 × 4/5 (`middle` 4 ♩ ↔ `recording` 5 s at the frame's
     common abscissa 460.33544921875), and `piece` 6 is `middle` 2 plus
     `middle`'s offset 4. With `piece`'s timeline editor open the tab
     shows Piece [`3` ♩] first as well (the card's `piece` line,
     85.18359375, above `recording` 2.5 at 122.5859375), then the GroupStamp's groups read
     where the raised card draws them: a member of the group that the
     raised card draws is read on the card's row of it, as its own
     reading is placed there (the arranger's README, "A member in the
     raised card"), so Middle [`2` ♩] (the card's `middle` row,
     51.20703125), Piece [`6` ♩] (the card's `piece` line, 85.18359375),
     Recording [`2.5` s]; naming stores the same command byte for byte
     (`JSON.stringify` of the journal's last command equal to the one
     stored with no editor open). Since the seams of the frame's room put
     `piece` 3 left of the frame, the raised order and the order of
     nothing raised agree here: this case no longer tells the two apart,
     nor does the Update case below, and a manifest whose raised order
     differs is owed to keep the proof.
   - Update of that named MatchStamp against a second table holding `p_1`
     and `p_2`, `middle` 1 ↔ `piece` 3 (out of date: the anchor of `p_2`
     is not in it): with nothing raised each pair's placed coordinate comes
     first and the anchors sort by it, `middle` 1 (y 47.21) above `piece`
     3 (y 85.18), which lies above `recording` 2.5 (y 122.59), so the
     `set` stores the anchors [[`middle` [1, 1], `piece` [3, 1]], [`piece`
     [3, 1], `recording` 2.5]] and `match_claims` `["p_1", "p_2"]`
     (core's update, in row order); raised, `middle` 1 is read on the
     card's row (y 51.21), yet Update with `piece`'s editor open stores
     the command of no editor open byte for byte.
   What would be wrong: the same MatchStamp stored in another orientation
   because an editor happened to be open.
3. **Naming** that potential MatchStamp "Downbeat" through the tab is one
   journal entry, `add` into the block (the six IDs below are those
   `matchstamps.test.ts` gives the `add`; `matchstamp-panel.test.ts`,
   naming through the tab, reads them as the store's first six mints,
   `storeMints`, in core's order): match timestamps `clt_1_at_0`
   (`clt_1` [0, 1]), `cpt_1_at_0` (`cpt_1` 0.0), `dpt_1_at_0` (`dpt_1`
   0), each `matchstamp: true` with the display `["cross_section"]`; the
   MatchStamp `downbeat` "Downbeat" with `downbeat_cpt` [`clt_1_at_0`,
   `cpt_1_at_0`] showing `["line", "name"]` (the middle anchor of two is
   the upper one), `downbeat_dpt` [`clt_1_at_0`, `dpt_1_at_0`] showing
   `["line"]`, MatchClaims `["claim_1", "claim_2"]`; the tab then shows the
   named MatchStamp. Opened in a timeline editor of `cpt_1`, naming first
   closes the editor (the editing path is empty after) and is accepted;
   in a bundle editor of the block it stays open.
   **Under a timelines filter** naming stores the MatchStamp the table
   states, never the part the filter shows: the timelines filter limits
   what is shown, never what is stated. With the timelines `[clt_1,
   dpt_1]` the shown potential MatchStamp of `clt_1` 0 is {`clt_1` 0,
   `dpt_1` 0}, MatchClaim `claim_1`; what naming stores
   (`stampToName`) is the compared index's MatchStamp holding its first
   coordinate, {`clt_1` 0, `cpt_1` 0.0, `dpt_1` 0}, MatchClaims `claim_1`,
   `claim_2`, and the tab says so before the name is typed: "Naming also
   stores 1 anchor on timelines the MatchClaim filter hides." Named
   "Downbeat", it is the MatchStamp above (`downbeat_cpt` [`clt_1_at_0`,
   `cpt_1_at_0`], `downbeat_dpt` [`clt_1_at_0`, `dpt_1_at_0`], MatchClaims
   `["claim_1", "claim_2"]`), and compared with the compared index it is
   not out of date: no difference. Without a timelines filter what naming
   stores is the shown MatchStamp itself (the same object) and the tab
   says nothing.
4. **A named MatchStamp against the table.** With that MatchStamp named
   and the user's belief in `claim_1` changed to `false` (a second table),
   the comparison marks `downbeat_dpt` not stated (its line red, the words "not
   stated by the table"), and the tab lists exactly "MatchClaims the belief
   filter leaves out: claim_1" and "Anchors gone: downbeat_dpt" (the label
   holds under every filter: under the states `["true"]` it also names
   MatchClaims nobody believes either way, core's `claimsFilteredOut`);
   Update is enabled and sends
   one `set` of `anchors` [[`clt_1` [0, 1], `cpt_1` 0.0]] and `match_claims`
   `["claim_2"]` (one journal entry, `downbeat_cpt` kept with its display,
   `dpt_1_at_0` gone); Remove deletes the MatchStamp and its three match
   timestamps in one entry, leaving the tab on the hint. Without a table
   nothing is compared: no anchor is marked, no difference listed, no
   Update shown, Remove offered.
5. **MatchClaims and beliefs.** Each MatchClaim is a disclosure button
   named by its ID, collapsed (`aria-expanded` false, its region
   `hidden`); pressing it expands that MatchClaim alone, pressing it again
   collapses it. Expanded it shows, in this order: its events (item 5a),
   the beliefs with the user's buttons, and a button "Provenance"
   (accessible name "Provenance of <claim>") that alone opens the
   provenance: the paradata, as a Metadata pair's is shown (one data
   shape, one reader: `claimEntryLine` gives the `EntryLine`,
   `paradataRows` its rows, the same words and order as a pair's
   provenance; "A provenance entry" above), never the beliefs again.
   Before its entry is read, each MatchClaim lists the beliefs the table
   states, every actor worded by `whoOf` with the shipped catalogue's and
   the context's names (`claim_4`: "tag:example.org,2026:other believes it
   true"; the user's own by the user's name; an actor that is a
   MusicBrainz IRI by its slug, `https://musicbrainz.org/work/<mbid>` as
   `mbid:<mbid>`, its title the IRI), with no date, no note and no
   paradata; an entry the table does not state reads, behind Provenance,
   "No provenance entry: the table states none for it."; a MatchClaim
   without beliefs "No one has stated a belief.". The buttons True,
   Unlikely, False, the user's own belief pressed (`claim_5`: True); while
   no server can read a table (the tables' `unavailable`, 9e) every button
   is disabled, without a title: the expanded MatchClaim says why beside
   them, exactly once in all its text and attributes, also with its
   Provenance open (the hint under its ID; neither the Provenance region
   nor a button's title repeats it): without a server, and with one
   whose health check is pending, the whole `HOW_TO_START_A_SERVER`, with
   a server whose health check failed (`The server did not answer the
   health check (Failed to fetch).`) that failure followed by it, and the
   server's provenance, events and belief routes are never called; a recorded MatchClaim the table lacks reads "not in the
   MatchClaim table", and without a table "no table loaded".
   **Actors compare as the IRIs they stand for** under the manifest's
   `@context` (core's `actorIri`, the library's rule), in the belief
   filter, in the user's own belief and in the words: the table with the
   user written compact, `tilie:<the default user's name, URI-encoded>`,
   under the context `{tilie: USER_TAG}` gives `claim_5` the belief
   `{actor: the compact text, iri: the user's IRI, who: the user's name,
   belief: "true"}` and the user's own belief `true`; the filter "only what
   I believe true" keeps 1 anchor (`claim_5`'s). Without the context the
   compact actor is no IRI of the user: no belief of the user, 0 anchors.
   `claimEntryLine` is "A provenance entry", item 4.
5a. **A MatchClaim's events** (`claimDetails`, and the tab with the
   server's events route stubbed). Nothing is asked while every MatchClaim
   is collapsed; expanding the first asks the events of every MatchClaim
   the table holds of the MatchStamp, once (`["claim_1", "claim_2"]` for
   the MatchStamp of `clt_1` 0; expanding the second asks nothing more);
   while pending the MatchClaims' one status line (one `role="status"`
   element under the heading, always present, empty while no MatchClaim
   the table holds is expanded or nothing is read) reads "Reading the
   events…", and is empty once the answer arrives; a refusal reads
   `eventsFailure`'s words there; while no server can read a table
   (without a server, and with one whose health check is pending or
   failed) the expanded MatchClaim says `unavailable`'s text and the events
   route is never called. The answer written in the
   test: `claim_1` `clt_1` event `note_1` named "C4" ↔ `dpt_1` event
   `onset_1` without a name, certainty 0.75; `claim_2` `clt_1` `note_1`
   "C4" ↔ `cpt_1` `CHUNK_SENTINEL` named "downbeat 3", no certainty.
   Shown, each side is one
   row of a list headed by its timeline's name, else its ID (the fixture's
   timelines have no name), the ID as the title: `claim_1` `clt_1`
   "note_1 “C4”", `dpt_1` "onset_1", "certainty 0.75"; `claim_2` `clt_1`
   "note_1 “C4”", `cpt_1` "CHUNK “downbeat 3”", the sentinel with the
   title "a position on a timeline that holds no event for it" and the
   name behind it as an event's name stands behind its ID, no certainty
   row. A side with an event is its timeline, event and name, nothing more
   (`claimDetails` gives exactly `{timeline, timelineName, event, name}`).
   A side whose event ID is one of the MatchClaim table's two reserved
   strings is that sentinel, never an event, exactly `{timeline,
   timelineName, event: null, sentinel, name}`, its name the table's (a
   CHUNK side may name the position it states; the table's checks refuse a
   name on a NOMATCH side): `CHUNK_SENTINEL` is `CHUNK` (the anchor states
   that side's position; `claim_2`'s "downbeat 3"), `NOMATCH_SENTINEL` is
   `NOMATCH` (a `claim_3` of `clt_1` `note_1` against `dpt_1`
   `NOMATCH_SENTINEL`, not synchronous, name `null`).
   The sentinel is read from the string alone, never from
   `is_synchronous`. The sentinels' titles in the tab (`SENTINEL_TITLES`):
   `CHUNK` "a position on a timeline that holds no event for it",
   `NOMATCH` "no counterpart on this timeline". A MatchStamp's MatchClaims
   all state anchors, so the tab never lists a NOMATCH; `claimDetails`
   reads one all the same. `claimDetails` of an ID the answer lacks is
   `null`.
6. **The filter** lists the manifest's timelines (`clt_1`, `clt_2`,
   `cpt_1`, `dpt_1`) checked and, in a group named "Beliefs", four toggle
   buttons True, Undecided, Unlikely, False (the Timestamp tab's display
   toggles), the first three pressed; unchecking `cpt_1` configures
   `{timelines: ["clt_1", "clt_2", "dpt_1"], beliefs: ["true",
   "undecided", "unlikely"]}` for the block (outside the journal),
   checking it again `timelines: null`; pressing False adds `false`
   (`["true", "undecided", "unlikely", "false"]`, the states always in
   that order), pressing Undecided then leaves it out (`["true",
   "unlikely", "false"]`), and each pressed state is `aria-pressed`.
   "Load MatchClaims…" is the manual route of the session's tables
   (`choose`, item 9a): it asks the tables dialog for the MatchClaim table
   the manifest names, and for nothing else (the table manifest, which has
   no name and names its registry too: `{manifest: "The manifest",
   table: {url: "match_claims.parquet"}, question: {kind: "table",
   missing: null}}`), opens no file picker of its own, and posts
   what the load says: a file picked (`{file}`, `m.parquet`) is loaded
   ("Loaded the MatchClaims of m.parquet." posted as information), a
   cancelled question says nothing. While no server can read a table "Load MatchClaims…" is
   disabled and described by `unavailable`'s text (9e): without a server,
   and with one whose health check is pending, `HOW_TO_START_A_SERVER`,
   with one whose health check failed the failure first.
7. **The tab rule.** Showing a MatchStamp selects the Matchstamp tab and
   remembers the tab before, letting it go shows that tab again; a named
   MatchStamp is named by its own address and by an anchor's, by nothing
   else; a potential one is shown only while its block's index is the
   object it was read from, a named one only while its address names it
   (`matchOutlived`, which the drawer derives what it shows from).
8. **The overlay** the canvas is given, in the arranger's types: without
   a table `matches` is empty; with the block's table, one entry `{block,
   index, named}` with the block's shown index and every named MatchStamp
   compared against its compared index (the cached comparisons, the same
   object); a block listed as holding a table that the view no longer
   holds, or whose table is gone, gives no entry. Each entry carries the
   indexes' `beliefs` (the same array object), which the canvas colours
   anchors by. Each comparison's
   `stated` follows its MatchStamp's `alignment_anchors`: with "Downbeat"
   named and the user believing `claim_1` false, `stated` of
   `downbeat` is [an index anchor, `null`] for [`downbeat_cpt`, `downbeat_dpt`],
   the order the canvas reads to draw `downbeat_dpt` red. The pinned
   MatchStamp is `{block, matchStamp}` only for a potential MatchStamp
   read from its block's shown index as it is now; read from another
   index, a named one, or none, it is `null`.
9. **Loading** (`matchclaims-loading.test.ts`, the server stubbed as an
   object with `matchClaims`): the pickers offer the MatchClaim table
   beside a manifest or a workspace (`application/vnd.apache.parquet`
   `.parquet`); a table picked with one manifest becomes that block's, its
   request carrying the manifest as its file writes it and the file
   unchanged; with two manifests it goes to the block whose manifest names
   a resource of its file name; every picked Parquet file is a MatchClaim
   table, so with one manifest a file named as its registry
   (`registry.parquet`) goes to the table route too, and the route's
   refusal is the warning. A manifest naming a table that is not loaded
   says nothing on import, with or without a server: Show matches loads
   it. A refused
   table lists each problem with its row; an unreachable server, 501 and
   any other failure each have their message. Opening another workspace
   drops every table; the workspace file never holds one (its text equals
   the text without the table).

9a. **The table a manifest names** (`matchclaims-loading.test.ts`, the
   server stubbed as above, the user's answer to the dialog stubbed as a
   function recording each question, the folder of block `b`'s manifest
   file given as a `BlockPlace`: a folder source held in memory, recording
   each path read, and the file's path in it). The table fixture's manifest names
   `match_claims.parquet` (MatchClaim) and `registry.parquet`
   (Registry); the table it names is the first resource of type
   MatchClaim, `match_claims.parquet` (`namedTable`), and a manifest naming
   none names `null`. Loading it for a block (`loadNamed`, what Show
   matches asks):
   - from a folder holding every file, the manifest at `tables.tts.yaml`,
     exactly one file is read, `match_claims.parquet`, without a
     question: the table route gets the manifest as its file writes it and
     exactly that file, and the messages are exactly `{informed: ["Loaded
     the MatchClaims of match_claims.parquet."], failed: []}`;
   - from a folder lacking it, the user is asked once, for the MatchClaim
     table (`{manifest: "Tables", table: {url: "match_claims.parquet"},
     question: {kind: "table", missing: "tables.tts.yaml", locate}}`, the
     manifest named by its name, `missing` its path in the folder); a file
     picked (`{file}`, `mine.parquet`) is loaded as `mine.parquet`; the URL
     `https://example.org/p/m.parquet` is fetched (`fetch` stubbed, called
     once with that URL) and loaded under `m.parquet`; a URL answered 404
     warns "The MatchClaim table was not loaded:
     https://example.org/p/m.parquet could not be read: 404 Not Found" and
     loads nothing; text that is no URL (`http://`) warns "The MatchClaim
     table was not loaded: 'http://' is no URL";
   - cancelled, nothing is loaded, nothing is said, and the table route is
     not called; a folder whose read rejects warns "match_claims.parquet
     could not be read from the manifest's folder: <its message>" and asks
     for it as if missing;
   - a block already holding a MatchClaim table, a manifest naming no
     MatchClaim table and a session without a server ask nothing and say
     nothing (what no server reading a table says instead is 9e's).
   **The manifest is never touched**: the table fixture's manifest,
   imported with its MatchClaim table picked beside it, keeps its
   `resources` exactly as read (both entries, the registry
   included), and once its table is loaded `saveManifest` of the block's
   manifest equals, byte for byte, `saveManifest` of the fixture's
   manifest as import takes it (`importedManifest`, which only adds the
   default timestamps of a manifest without `graphical`).
   The session's `loadNamedTables` runs it for every block in the
   canvas's one order of blocks (the arranger's `blocksInOrder`: by
   parent, then index, which its own tests prove; three blocks added in
   the order A, B, C, at `y` 200, then `y` 0 and `x` 300, then `y` 0 and
   `x` 0, with the indexes `a2`, `a0`, `a1`, are asked for as B, C, A:
   neither the order they were added in nor where they lie), and posts
   the information
   through `post` as information, the failures as errors (a block whose
   manifest file names no folder, so it asks for the table's file, of kind
   `table`; a URL answered, fetched and loaded). Turning Show matches
   on, by its key or its button, is what calls it
   (`e2e/matchclaim-loading.spec.ts`). The manual route (`choose`, Load
   MatchClaims…) always asks, for the MatchClaim table (with `url` `null`
   where the manifest names none; `{kind: "table", missing: null}`), and
   loads what is chosen the same way; while no server can read a
   table it asks nothing and returns `unavailable` as its failure (9e). The Fixture menu's
   `tables/tables` entry carries its folder (`servedSource`, named
   `tables`) and the manifest's path in it, `tables.tts.yaml`: the folder
   lists exactly `["match_claims.parquet"]`, which is read by fetching the
   URL it is served at; `registry.parquet` and `other.parquet` are not
   served (`null`, nothing fetched).

9d. **In the manifest's folder** (`matchclaims-loading.test.ts`, the
   tables given block `b`'s `BlockPlace`: the manifest LayerIt at
   `story/step1.yaml` in a folder held in memory, recording each path
   read, its MatchClaim table named `step1.match_claims.parquet`).
   - Granted and holding `story/step1.match_claims.parquet`, it is loaded
     with no question, its messages exactly `{informed: ["Loaded the
     MatchClaims of step1.match_claims.parquet."], failed: []}`.
   - Where the folder lacks it: one question `{kind: "table", missing:
     "story/step1.yaml"}`; answered with a picked file `claims.parquet`, it
     is loaded as `claims.parquet`.
   - Where the folder is not granted (`{missing: "LayerIt", path:
     "story/step1.yaml"}`): one question `{kind: "folder", name: "LayerIt",
     locate}`; answered with a folder (`{folder}`), the tables' `grant` is
     called once with that folder and the name `LayerIt`, and the table is
     read in it at `story/step1.match_claims.parquet` and loaded; a folder
     not holding it loads nothing and warns "step1.match_claims.parquet is
     not beside step1.yaml.". Two blocks in the same missing folder in one
     round (`loadNamed` with the same `asked` set) ask once: the second
     asks nothing and waits; cancelled, the first waits too. Once the
     folder is granted, `loadWaiting("LayerIt", …)` loads both, silently,
     each read in the folder; a folder of another name loads nothing.
   - **A folder table** (`url` ending `/`, `tables/MatchClaim/`): the
     Parquet files directly in that folder are its parts, a name starting
     with `.` or `_` or a file in a folder below excluded, all sent in one
     request in code-point order of their paths, and the table is called
     by its location. With one part, `part_a.parquet`, beside
     `_meta.parquet`, `.hidden.parquet` and `sub/z.parquet`, the request
     holds exactly that file and the information is "Loaded the MatchClaims
     of tables/MatchClaim/."; with the parts `part_b.parquet` and
     `part_a.parquet` (given in that order) the request holds exactly
     `[part_a, part_b]`, and the held table's `files` are those two. A
     belief on that table holds the one file the server answers; saving
     it offers `MatchClaim.parquet` (the folder's name).
   - A manifest naming its MatchClaim table by an absolute URL
     (`https://example.org/p/step1.match_claims.parquet`, and the same
     with `http://`): the URL is fetched (`fetch` stubbed, called once with
     exactly that URL), the folder reads nothing, nothing is asked, and the
     table is loaded under `step1.match_claims.parquet`, the messages
     exactly `{informed: ["Loaded the MatchClaims of
     step1.match_claims.parquet."], failed: []}`. A URL answered 404 warns
     "https://example.org/p/step1.match_claims.parquet could not be read:
     404 Not Found" and asks once, as Load MatchClaims… asks (`{kind:
     "table", missing: null}`, so the dialog's title is the plain "Load
     the MatchClaim table of LayerIt", never "… is not beside …"); the
     folder still reads nothing, and cancelled, nothing is loaded.
   - MatchClaims the server lists as not shown (the table answer's
     `not_shown`: the server's columns hold a MatchClaim of two nodes on
     two timelines only): the server stubbed to answer the
     five-claim table with `notShown` `claim_19` "3 nodes" and `claim_20`
     "two nodes on one timeline", the table read from a folder holding it,
     the messages are exactly `{informed: ["Loaded the MatchClaims of
     match_claims.parquet.", "2 MatchClaims of match_claims.parquet not
     shown: claim_19 (3 nodes), claim_20 (two nodes on one timeline)."],
     failed: []}` and the table is held with its five rows, so nothing is
     dropped silently. `notShownMessage` gives `null` for a table listing
     none and for no table, and words one in the singular: "1 MatchClaim
     of t.parquet not shown: c (3 nodes)."

9e. **No server can read a table** (`matchclaims-loading.test.ts`, the
   server stubbed as above, the user's answer stubbed as a function
   counting every question, the manifest the table fixture's, its
   source reaching nothing, so with a reachable server it would be asked
   for). Two sentences, both plain text (no markup, since the message bar,
   hints and titles all show text): the short one,
   `MATCHES_NEED_A_SERVER`, exactly "Matches need a running tilie-server.",
   and `HOW_TO_START_A_SERVER`, exactly "Matches need a running
   tilie-server. To start it, run uv run tilie --static-dir
   ../app/packages/editor/dist in the repository's server folder (or tilie,
   once installed with pip install tilie-server), then open the editor at
   the address it prints." (the command is the one the repository's README
   starts the server from the source tree with); the longer is built from
   the shorter, so the first sentence is written once. The tables know four
   states of the server: none given (no `matchClaims` option); given, its
   health check not answered yet; given, its health check failed (the
   failure the editor's offline mark reads, here "The server did not answer
   the health check (Failed to fetch)."); given and answered (`computes`).
   - In the first three, `unavailable` is `HOW_TO_START_A_SERVER`, the
     failed check's failure first ("The server did not answer the health
     check (Failed to fetch). Matches need a running tilie-server. To start
     it, …" with the sentence whole); `waiting` is true in the second state
     alone; `loadNamed` asks nothing, reads nothing through the server and
     says nothing; `choose` (Load MatchClaims…) asks nothing, reads nothing
     and returns exactly `{informed: [], failed: [unavailable]}`. Proof that nothing was asked: the
     question count stays 0, the table route's request count 0.
   - Everything else read through the server is gated by the same rule,
     in the tables themselves, so no caller can reach a route without a
     server that reads tables: in those three states, with a table held,
     `provenance` and `events` are `null` and `believe` resolves exactly
     `unavailable`, and the server stub (whose provenance and belief
     routes throw if called, whose events route records each call) is
     never called.
   - The session's `loadNamedTables` (what turning Show matches on calls)
     in those states asks nothing and reads nothing. With no server given
     and with a failed check it says, as information, exactly
     `HOW_TO_START_A_SERVER` (`["info", "Matches need a running
     tilie-server. To start it, …"]` with the sentence whole, never a
     warning, never prefixed by the check's failure, which the offline
     mark and the disabled controls name) once per turning on
     whenever no block holds a table or a block names a table it does not
     hold: over a workspace without blocks, then with one block whose
     manifest (`bare`) names no table, then with two more blocks each
     naming a table, again, then with one of the two holding a table, the
     messages posted so far are exactly one, two, three, four and five
     times that information (once per turning on, never once per block);
     with both holding theirs, still five. While the check has not
     answered yet it says nothing at all, in the same steps: the server
     may be slow rather than missing.
   - The check failing later (Show matches turned on while it was pending,
     over the two blocks naming a table): the call while pending says
     nothing; the same call once the failure is given (what the editor
     makes itself when the check fails while Show matches is on) posts
     exactly that information, once, and asks and reads nothing.
   - The check answering later (answered from then on): the same
     tables ask once, `unavailable` is `null` and `waiting` false; the
     session's call then asks once per block naming a table, each for the
     table's file (`table`: the blocks' manifest files name no folder);
     both questions
     cancelled, no block holds a table, so it posts exactly the
     information `NO_MATCHES`, "No MatchClaim table loaded." (what the
     canvas's grey status said before ADR 0037). The editor makes that
     call itself when the check answers while Show matches is on, and
     when it fails then (`e2e/matchclaim-loading.spec.ts`).
   The end-to-end proof is `e2e/matchclaim-loading.spec.ts`: on the
   built page, whose health check is refused (503 Service Unavailable),
   pressing M with a manifest naming its table opens no dialog, the message
   bar shows the information `HOW_TO_START_A_SERVER` alone, and Load
   MatchClaims… is disabled, described by the failed check's failure and
   `HOW_TO_START_A_SERVER`; beside a warning already shown the information
   is drawn in its own card and style and leaves after its reading time
   (`infoDurationOf`) while the warning stays ("The message bar"); with the check held
   unanswered, M posts nothing, and once it answers the table is loaded
   without M being pressed again; once it is refused instead, the message
   bar gets exactly one message, that information, without M being
   pressed again, no dialog opens and no table is requested.

9f. **A manifest in no folder** (`matchclaims-loading.test.ts`, the
   server stubbed as above, answered (`computes` true), the block's
   manifest file naming no folder (`BlockPlace` `null`, as for a file
   picked alone); the user's answer stubbed as a function recording each
   question; the browser's picker the fallback file input, answered in
   jsdom). It reads tables, but there is no folder to look in.
   - `unavailable` is `null` and `waiting` false.
   - `loadNamed` for the table fixture's manifest named "Tables", which
     names `match_claims.parquet` by a relative location: exactly one
     question, `{manifest: "Tables", table: {url: "match_claims.parquet"},
     question: {kind: "table", missing: null, locate}}`. Its `locate` opens
     the browser's picker: the fallback input waits, `accept` `.parquet`,
     not `multiple`; answered with `mine.parquet` it resolves `{file}`,
     that very `File`; cancelled (the input's `cancel`) it resolves `null`.
     The user's answer `{file}` (`mine.parquet`) is loaded: the table route
     gets exactly that file, the messages are exactly `{informed: ["Loaded
     the MatchClaims of mine.parquet."], failed: []}`.
   - A manifest naming `https://example.org/p/m.parquet` has it fetched
     (once, that URL) with no question, and loads as in 9a.
   - `choose` (Load MatchClaims…) asks exactly the question above, and a
     file picked loads.
   - With a table held, `provenance` and `events` each ask the server once
     with the held file, and `believe` resolves `null`, the table now marked
     changed.
   - The session (`WorkspaceSession` given the server, `computes` true)
     over a workspace holding the manifest: Show matches
     (`loadNamedTables`) asks the one question; answered `{file}`
     (`mine.parquet`), it posts exactly `[["info", "Loaded the MatchClaims
     of mine.parquet."]]`, and nothing is kept of where the file lies: the
     workspace's text is the same before and after.

9b. **The dialog** (`tables-dialog.test.ts`, the component mounted in
   jsdom with `showModal` stubbed). Every question locates what it asks for
   through its own `locate`: a folder in the system's folder dialog, a
   table's file in the browser's picker (9f). Asked for the MatchClaim table of "Tables" with the question
   `{kind: "table", missing: null, locate}`, it is titled "Load the
   MatchClaim table of Tables" and shows "Locate…" and one group,
   "MatchClaim table match_claims.parquet", holding one URL field labelled
   "URL of the MatchClaim table" and nothing else to choose (no file of the
   user's system); Load is disabled until a URL is given. A URL resolves
   `{url}`, trimmed. Cancel and Escape (the dialog's `close`) resolve
   `null`. A question asked while one is open resolves the open one
   `null`; a `close` event arriving while the new one is open (the first
   one's, which a browser fires a task after closing) dismisses nothing:
   the new question answers as chosen. The dialog is the editor's one
   dialog shell, the question dialog's too. The URL field is a text field
   (`inputmode="url"`), so a relative URL (`match_claims.parquet`) is taken
   as entered. Asked `{kind: "folder", name: "LayerIt", locate}` it is
   titled "Choose the folder LayerIt", and `{kind: "folder", name: ""}`
   "Choose the workspace's folder"; asked `{kind: "table", missing:
   "story/step1.yaml", locate}` "match_claims.parquet is not beside Tables,
   at story/step1.yaml". A folder question also shows "Locate zip file…",
   which calls the question's `locateZip` once (and `locate` never),
   resolving the folder it answers; a table question shows no such
   button. Locate… calls `locate` once; a folder answered
   resolves `{folder}` at once, the very source answered, `null` (the
   dialog cancelled) keeps the dialog open, a rejection shows "The file
   could not be located: <its message>". A file picked in the browser
   (`locate` answering `{file}`) resolves `{file}` at once, the very `File`
   answered.

9c. **Events on demand** (`matchclaims-loading.test.ts`). `events(block,
   manifest, claims)` asks the server's events route once per table and
   list of claims, with the manifest as its file writes it and the held
   MatchClaim file: asking the same again returns the same promise; a
   refused request is let go, so the next call asks again; without a
   table it is `null`, as it is while no server reads tables (9e). `eventsFailure` words a refusal "The
   MatchClaims' events could not be read: <problems>", 501 "…: this
   server cannot read MatchClaim tables.".

9g. **Reads under way** (`matchclaims-loading.test.ts`, the server stubbed
   so that each table request waits on a promise the test settles by hand,
   `vi.waitFor` awaiting the request; `matchclaim-beliefs.test.ts` for the
   filter; `e2e/matchclaim-loading.spec.ts` end to end). What proves it is
   what the tables and the session say while a request is open, and what
   they hold once it settles, never a delay.
   - **Pending.** While block `b`'s table, read from its folder
     (`match_claims.parquet`, 9a), waits for the server, `pending("b")` is
     exactly `"match_claims.parquet"`, and `pending` of any other block is
     `null`. Answered, it is `null` and the messages are exactly
     `{informed: ["Loaded the MatchClaims of match_claims.parquet."],
     failed: []}`; refused with the error "boom", it is `null` too and the
     messages are exactly `{informed: [], failed: ["match_claims.parquet
     could not be loaded: boom"]}`. Nothing is pending while a question is
     open: with the folder lacking the table, `pending("b")` is `null`
     while the user is asked; the file then picked (`mine.parquet`) is
     pending under its own name while the server reads it.
   - **A late automatic result is dropped.** While Show matches' read of
     block `b`'s table waits, the user's table `mine.parquet`, changed, is
     held for `b` (`hold`, as Load MatchClaims… and a picked table hold
     it). Then the automatic read is answered: `loadNamed` says exactly
     `{informed: [], failed: []}`, `b` holds the very object held before
     (`toBe`), still changed, `changed` lists exactly that one table, and
     the tables told the session of exactly one table held (`held` called
     once, with `mine.parquet`). Another workspace opened while a read
     waits (`clear`) drops the late result the same way: nothing is held
     and nothing is pending afterwards.
   - **Show matches during a load.** A session over block A (named "A",
     asked for its table's file, answered `{file}` `mine.parquet`): Show
     matches (`loadNamedTables`) waits on A's read; block B (named "B") is
     added and Show matches is turned on again: that call returns at once,
     asking nothing. Once A's read is answered, B's table is loaded in the
     same load: exactly two questions (A, then B), two table requests,
     both blocks hold `mine.parquet`, and the session posted exactly
     `[["info", "Loaded the MatchClaims of mine.parquet."], ["info",
     "Loaded the MatchClaims of mine.parquet."]]`. With Show matches turned
     off before A's read settles (`matchesShown` false), what was asked
     meanwhile is dropped: one question, one request, B holds nothing.
   - **Another workspace opened during a load stops it.** Every load of
     named tables runs as one round of the workspace open when it began:
     the tables count every `clear` (`generation`), and a round, a
     `loadNamed` and a question check that count before every step after
     an await. A session opened on the workspace of blocks A and B (each
     the table fixture's manifest under its name, in no folder, each
     question answered `{file}` `mine.parquet`): Show matches waits on A's
     read (one question, "A"; one request); the same workspace text is
     opened again (`open`, so the new workspace has the same block IDs).
     Once the old read is answered, the round stops: exactly one question
     and one request in all, no block holds a table, nothing is pending,
     and the session posted exactly `[]` (no "No MatchClaim table loaded."
     about the new workspace, no "Loaded …" about the old one). Without the
     check the round went on to block B of the new workspace (a second
     question and request) and posted "No MatchClaim table loaded.". Show
     matches turned on again after the reopening, while the old read
     waits, returns at once and runs, once that read settles, for the new
     workspace: questions exactly `["A", "A", "B"]`, three requests, A
     and B both hold `mine.parquet`, and the session posted exactly two
     `["info", "Loaded the MatchClaims of mine.parquet."]`. A question
     open while another workspace is opened (`clear`) and answered
     afterwards takes nothing: for the LayerIt manifest whose folder
     `LayerIt` is not granted (9d), the folder question answered with a
     folder holding the table grants nothing (the `grant` callback is
     never called), reads nothing in it, sends no request, holds nothing,
     and `loadNamed` says exactly `{informed: [], failed: []}`; the block
     does not wait for the folder either (`loadWaiting("LayerIt")` after a
     grant asks nothing and sends nothing). The table question answered
     with a file (`mine.parquet`) after the `clear` likewise sends no
     request and holds nothing, saying exactly `{informed: [], failed:
     []}`; before, the read that followed the question counted the
     workspaces only after it, so that file was held for the new
     workspace's block of the same ID.
   - **The filter** (the Matchstamp tab mounted on a block holding no
     table): the filter keeps one `role="status"` paragraph mounted for
     its whole life and changes only its text, since some screen readers
     announce no live region inserted together with its text. Before the
     read it is there and empty, and Load MatchClaims… is enabled and
     described by nothing. While the block's table is read, the status
     still says "No MatchClaim table loaded." (the block holds none, as the
     Spec's "No table loaded is said" requires), Load MatchClaims… is
     disabled, and its description is exactly "Reading m.parquet…", that
     same paragraph (the very element seen before, `toBe`). Once the read
     settles the status reads "m.parquet: 5 MatchClaims", the button is
     enabled and described by nothing, and the paragraph is still the same
     element, its text exactly `""`. Before, the paragraph was inserted
     with its text and removed after the read. End to end, the table fixture opened from the Fixture menu
     with the server's table route held until the spec answers it: after
     M, the status reads "No MatchClaim table loaded." and Load
     MatchClaims… is disabled, described "Reading match_claims.parquet…";
     answered, the status reads "match_claims.parquet: <rows> MatchClaims"
     and the button is enabled.
   - **A failing load never rejects.** `loadNamedTables` catches what a
     load throws and posts it once as an error: with the user's answer
     rejecting ("the dialog broke"), the session posts exactly
     `[["error", "The MatchClaim tables were not loaded: the dialog
     broke"]]` and the call resolves; answered with a folder where the
     question asked for a table, exactly `[["error", "The MatchClaim
     tables were not loaded: a folder was chosen where the question asked
     for a table"]]`. Nothing is pending afterwards, and the next Show
     matches asks again (the load is not left under way). Blocks shown
     again while Show matches is on take the same path.

10. **Provenance on demand** (`matchclaim-beliefs.test.ts`, the server
    stubbed as an object answering the three calls and recording each
    call). The provenance answers are written in the test: `claim_1` made
    by the service `https://example.org/aligner`, `imported`, on
    2026-11-20; `claim_2` without provenance. Showing the potential
    MatchStamp of `clt_1` 0 asks for the provenance of exactly
    `["claim_1", "claim_2"]` (its MatchClaims, never another row), with
    the manifest as its file writes it and the file the block holds; while
    the answer is pending the list's one status line (item 5a) is empty as
    long as every MatchClaim is collapsed and, `claim_1` expanded (its
    events answered at once), reads "Reading the provenance…", as the
    Provenance region of `claim_1` opened then does; that region **stays
    open** when the answer arrives (the same button, still expanded: the
    MatchClaim's entry is rendered once, the settled read filling it), and
    then `claim_1` lists, behind its Provenance button, "method imported", "service
    https://example.org/aligner", "date 2026-11-20" in that order (the
    Metadata tab's order and words) and `claim_2` "No provenance
    entry: the table states none for it."; the other actor's belief in
    `claim_4`, recorded with the date 2026-11-21 and the note "seen in the
    score", reads "tag:example.org,2026:other believes it true
    (2026-11-21): seen in the score". Showing the same MatchStamp again from the same table asks
    nothing more; a refused request reads "The provenance could not be
    read: <the server's message>", and the next showing asks again. Without
    a server nothing is asked, nor through a server whose health check is
    pending or failed (9e; the tab then says `unavailable` where the
    provenance would be, item 5).
11. **A belief.** With a server the buttons are enabled. Pressing False on
    `claim_2` sends exactly one belief, `{claim: "claim_2", actor: the
    user's IRI, belief: "false", date: today as YYYY-MM-DD}`, with the
    manifest's text and the held file, then reads the answered file through
    the table route (the same manifest text, the answered `Blob`); the block
    then holds that table and file, marked changed: the status reads
    "match_claims.parquet: 5 MatchClaims, changed" and "Save MatchClaims…"
    is offered; the journal is as long as before (nothing is written into
    the workspace). The tab follows the MatchStamp into the new table: the
    stub answers the table with the user's `false` in `claim_2`, so under
    the default filter the MatchStamp of `clt_1` 0 is {`clt_1` 0, `dpt_1`
    0}, the potential MatchStamp reported is that one of the new table's
    shown index, and the message says "Recorded your belief false in
    claim_2; Save MatchClaims… keeps it.". Pressing the user's own belief
    (True on `claim_5`) sends nothing. A refused belief warns "Your belief
    in claim_2 was not recorded: <the problems, each with its row>" and the
    block keeps its table unchanged. "Save MatchClaims…" downloads the held
    file under the table's name (`match_claims.parquet`, its bytes
    unchanged, the Parquet media type) where the browser has no save
    picker; the table is then no longer changed and the button is gone.
12. **A changed table is never dropped unasked** (`matchclaim-beliefs.test.ts`,
    the session built directly, the tab mounted, downloads intercepted).
    What replaces the session's tables asks the one question of the Files
    section, naming everything unsaved: the workspace alone keeps
    "untitled.tle.json has unsaved changes. Save them?"; a changed table
    alone reads "The MatchClaim table match_claims.parquet has unsaved
    changes. Save them?"; both read "untitled.tle.json and the MatchClaim
    table match_claims.parquet have unsaved changes. Save them?"; two
    changed tables "The MatchClaim tables a.parquet and b.parquet have
    unsaved changes. Save them?", in the order they were loaded. A held
    table that is not changed asks nothing (no question). Save saves the
    workspace first and then each changed table, as downloads in exactly
    that order (`untitled.tle.json` with the workspace's text, then
    `match_claims.parquet` with the held file's bytes), after which nothing
    is unsaved and replacing may go on; a cancelled workspace save stops
    before any table (one download attempt, no table written, the table
    still changed, replacing refused); a cancelled table save refuses
    replacing and leaves the table changed; a failed one also warns "The
    MatchClaims were not saved: <the failure>". Load MatchClaims… on a
    changed table asks the table's question below the button first,
    Discard its one `danger` button, Save and Cancel `plain`:
    Cancel asks for no table and keeps the table changed; Discard asks
    the tables dialog. The editor's own question before New is proved end to end
    (`e2e/matchclaim-beliefs.spec.ts`): after the belief, New asks the
    combined question; Cancel keeps the table changed; Save writes the
    workspace through the server's "Save as" dialog (the page's health
    check answered once the table was imported, so the workspace is saved
    on the server) and then downloads the table (the answered bytes
    unchanged) and opens
    the empty workspace; with the workspace saved and only the table
    changed, New asks the table's question and Discard opens the empty
    workspace without asking again.

13. **A table two blocks share** (`matchclaim-beliefs.test.ts`, the
    session built directly with TimeToShare's package fixture `shared`
    imported whole, never copied: Bach and Handel, each manifest's
    resource naming the folder table `tables/MatchClaim/` of the one file
    `part_a.parquet`; the server stubbed so that a belief answers the
    posted file's bytes followed by the line `<claim> <belief>`, and the
    table route answers every request alike and records it). What proves
    one copy is the bytes the server is posted and the blocks then hold,
    never the stub's table. Show matches loads both blocks' tables from
    the folder: Bach's request posts `part_a.parquet`; Handel, loading the
    table Bach holds, posts the very files Bach holds (the same `Blob`).
    The user's `true` in Bach's `claim_1` posts Bach's manifest text and
    `part_a.parquet`; its answer F1 (the file's bytes, then
    `claim_1 true`) is read through the table route with Bach's manifest
    and then with Handel's, and both blocks hold exactly `[F1]`, changed.
    Then the user's `false` in Handel's `claim_3` posts Handel's text and
    `[F1]`, so the answer F2 is the file's bytes followed by `claim_1
    true` and `claim_3 false`: both blocks hold exactly `[F2]`, changed,
    which carries both beliefs. Saving Bach's table writes F2 and leaves
    neither table changed.

14. **Stacks recorded when a table is loaded** (`matchclaims-loading.test.ts`).
    Every pair of the fixture's three roots is linked by a claim (`claim_1`,
    `claim_2`, `claim_5`), none hangs on a root, so the stacks the table
    gives (core's `stacksFromMatchClaims`, whose rule core proves) are
    `[[clt_1, cpt_1, dpt_1]]`, the roots in drawing order. Holding the
    table for a block whose manifest states no `stacks` sends one `set` of
    the block's `stacks` with exactly that value: the manifest then states
    them, the journal holds one entry more, the workspace is unsaved, and
    undo leaves the manifest without the key. Holding a table again, or for
    a manifest stating stacks (`[]` included), sends nothing: the stated
    stacks stay as stated. A table whose claims link no two items sends
    nothing either. The other loading and table cases open the manifest
    with these stacks stated, so that what they prove (the text unchanged,
    nothing unsaved) is not about the stacks.

The Timestamp tab lists, for a match timestamp, the MatchStamps naming it
in a list "MatchStamps" ("Downbeat" and the MatchStamp's ID for its match
timestamp on `clt_1`); an
ordinary timestamp ("Theme" on `clt_1` at 1) has no such list.

## How a read settled (`settlements.test.ts`)

The MatchClaims list reads the events and the provenance of the shown
MatchStamp's claims from promises, and keeps its DOM when one settles
(an open Provenance stays open; `matchclaim-beliefs.test.ts`). What is
proved here is what the holder of those settlements keeps, with promises
the test settles by hand:

- a promise asked for reads as pending (nothing) until it settles, then as
  fulfilled with its value, or as rejected with its failure, the same
  object at every later read;
- only the promise asked for last is held: one asked for after another
  that is still pending reads as pending, and the first one's settling,
  late, shows nowhere; a promise that settled and was then left for
  another is let go, so asked for again it reads as pending until it
  settles anew (one microtask), never from a kept settlement. So the
  holder keeps at most one promise and its value, however many reads the
  list makes while it stays mounted.

## The Metadata tab (`metadata-frame.test.ts`, `metadata-edits.test.ts`, `metadata-panel.test.ts`)

The tab shows and edits the statements of TimeToShare's description
layer: property–value pairs about the thing a bundle, a timeline or a
region stands for, each pair optionally carrying a provenance entry: how
it was made (its paradata: `stated_by`, `method`, `service`, `basis`,
`match`, `note`, `date`) and who believes it (`beliefs`, one `{actor,
belief, date}` per actor, the belief one of the strings `"true"`,
`"unlikely"`, `"false"`). A pair held only in provenance is a
**candidate**; a candidate an actor believes `"false"` is not offered to
that actor again. There is no status: nothing in the tab derives one, and
no text shows one. What a pair means is the schema package's: its statement
functions (`rectangles`, `entries`, `candidates`, `verbOf`, `withPair`,
`withoutPair`, `withBelief`, `withCandidate`, `instantiate`, `recognize`)
and its shipped catalogue, read on core's statement skeleton
(`skeletonOf`); the editor only chooses what to show, in which order and
words, and which one `set` an action dispatches. So the oracles are the
fixture as written, the shipped catalogue's labels and types, and core's
store; every heading below is a catalogue label, and a verb the catalogue
lacks prints the property as written. Two rules the tests hold the editor
to: believing a stated pair `false` records the belief and never removes
the pair (Remove is its own action), and the person who states a pair
through the tab is recorded believing it `"true"`, while TiLiE, writing a
candidate or a tie, holds no belief.

`L` is TimeToShare's `fixtures/0.2.0/statements/layerit_recording.yaml`,
the one block `A` = `0000000000` of a store (`storeOf`), its roots in
canonical order `clt_6`, `cpt_1`, `dpt_1` (paths `["timelines", 0]`, `1`,
`2`), `cpt_2` at `["timelines", 1, "children", 0]`. The user is core's
default, Gerhardt, who states and believes as `G` =
`tag:timetoalign.github.io,2026:tilie:user:Gerhardt`; `T` =
`https://example.org/agents/tilie`, `P` = `https://example.org/people/editor`
(the fixture's annotators, printed as written); `TILIE` =
`https://github.com/TimeToAlign/TimeLineEditor`, TiLiE's own IRI.

**The frame** (`metadata-frame.test.ts`, pure, on `L`'s view):

1. **What is shown.** `cpt_1` selected: a timeline frame, `target`
   `{block: A, id: "cpt_1"}`, words `timeline 'C.Debussy - Clair de Lune,
   Maria João Pires live at Jardin Musical'`, name `C.Debussy - Clair de
   Lune, Maria João Pires live at Jardin Musical`, path `["timelines",
   1]`, key `{"block":"0000000000","id":"cpt_1"}`. The block selected, or
   nothing selected with `A` the only block: the bundle, words `bundle
   'LayerIt, Clair de lune mm. 1–6 (Pires)'`, name `LayerIt, Clair de lune
   mm. 1–6 (Pires)`, path `[]`. `cpt_2`, which has no name, is named by
   its ID `cpt_2`. `group_1` selected: "Group 'recording' has no
   statements: a bundle, a timeline or a region has. Select its block, a
   timeline or a region." Two subjects selected: `SELECT_HINT`.
2. **`cpt_1`'s rectangles**, headings `["is a", "performed by", "same
   as"]` (`rectangles`' order: "is a" first, then by first pair, the pairs
   by property in code-point order). A row's property and value are
   shown as "How IRIs are shown" says (a compact IRI as written with the
   IRI it stands for, an absolute one as its slug); below, a row is
   written by its texts. Each pair's line is its provenance entry,
   whatever beliefs it holds, else `null`:
   - "is a", keyed by its first pair `["type","schema:VideoObject"]`, no
     label, rows `type schema:VideoObject` (to `http://schema.org/VideoObject`),
     `type melod:Manifestation` (to
     `https://lod.academy/melod/vocab/ontology#Manifestation`), `wdt:P31
     wd:Q98069877` (to `http://www.wikidata.org/entity/Q98069877`), no
     entry each.
   - "performed by", label "Maria João Pires", rows `rel:prf
     viaf:113931950` (to `http://viaf.org/viaf/113931950`) and `wdt:P175
     wd:Q235650` (to `http://www.wikidata.org/entity/Q235650`): one
     rectangle, the two values sharing the VIAF cluster through the
     Wikidata node's `schema:sameAs`. Its things, first seen first, are
     the VIAF, Wikidata and GND IRIs, recognised as `viaf`, `wikidata`,
     `gnd`. Lines: `reconciled · T · 2026-11-18` with basis `wd:Q235650`
     and `gnd:124927521` (each with its IRI) and no belief, then `reconciled · P · 2026-11-18` with
     service `https://www.wikidata.org/w/api.php` and the one belief `P`
     `"true"` on 2026-11-18. `addable` is `[musicbrainz, gnd, melody]`:
     the verb's vocabularies in catalogue order (those with a pattern of
     their own, and those whose lookup searches agents where the fallback
     states it with a thing slot) without Wikidata (`wdt:P175` with a
     Wikidata value), VIAF and the fallback (`rel:prf`, the fallback's
     property; the fallback holds no things, the value is VIAF's).
   - "same as", no label, row `schema:sameAs youtube:Ch2mrPm1JnM`, the
     value carrying and linking to
     `https://www.youtube.com/watch?v=Ch2mrPm1JnM`, line `manual · P ·
     2026-11-18`, belief `P` `"true"`. `T` and `P` are shown as written
     (no namespace holds them as a local name) with no IRI.
   The user's own belief (`beliefOf`) in every line is `null`: `G` holds
   none.
2a. **One thumbnail per tile, from whichever thing has one.** A tile
   joins values that are one thing, or carry one label (TimeToShare's
   `rectangles`), so its things may come from several vocabularies of
   which only some give an image. The tile resolves each of its things the
   lookup resolves, each IRI once, and shows the image of the first thing,
   in the tile's thing order, whose answer has one; a tile none of whose
   answers has an image shows none. With a stub lookup resolving
   `wikidata` and `gnd` alone, its Wikidata answer without an image and
   its GND answer with `https://example.org/pires.jpg`: the "performed by"
   tile (things VIAF, Wikidata, GND) shows exactly one `img`, its `src`
   that URL, and `resolve` was called exactly with, in this order,
   `(wikidata, http://www.wikidata.org/entity/Q98069877)` (the "is a"
   tile's one resolvable thing), `(wikidata,
   http://www.wikidata.org/entity/Q235650)` and `(gnd,
   https://d-nb.info/gnd/124927521)` (VIAF is not resolvable), once each.
   With both images `null` its thumbnail holds no `img`. Before, the tile
   resolved only its first resolvable thing (Wikidata) and showed no image,
   which this case fails on.
3. **What the element is.** The first tile's sentence (`typeSentence`)
   names the element and the catalogue types its "is a" states, as few as
   name every pair (`typeLabels`: the types `typesOf` finds, most
   vocabularies agreeing first, each kept only where it names a pair no
   earlier one did; a pair no type names follows as written), each with
   its article: `cpt_1` "C.Debussy - Clair de Lune, Maria João Pires live
   at Jardin Musical is a video." (`video` names all three pairs: fallback
   `schema:VideoObject`, MeLODy `melod:Manifestation`, Wikidata
   `wd:Q98069877`); `clt_6` "Clair de lune, mm. 1–6 (MEI) is a printed or
   scanned edition." (two vocabularies agree on it and on `score_encoding`;
   the first in catalogue order names both pairs); `dpt_1`
   "ClairDeLune_MariaJoaoPires_untilM6.wav is a recorded performance and a
   release." (each type names one pair, `schema:AudioObject` and
   `melod:Manifestation`, the first of each in catalogue order); `cpt_2`
   "Nothing states yet what cpt_2 is.". `typeLabels` of `type
   schema:VideoObject` and `type schema:Painting` is `["video",
   "schema:Painting"]`.
4. **`cpt_1`'s candidates.** Offered: one row, subject `["timelines", 1]`,
   heading "is a recording of", label "Clair de lune" (the label `clt_6`'s
   node gives `wd:Q29117946`), pair `["wdt:P2550", {"id":
   "wd:Q29117946"}]`, line method `inferred`, who `T`, basis `#clt_6`,
   `#dpt_1`, no belief, key the canonical text of
   `[["timelines",1],"wdt:P2550",{"id":"wd:Q29117946"}]`, the label a
   name with no IRI. Believed false by the user: none.
5. **`clt_6`**: headings `["is a", "dcterms:created", "is a version or
   edition of"]`; `dcterms:created` (no verb) labelled by its literal
   "2025-12-05", its line `imported`; "is a version or edition of"
   labelled "Clair de lune", rows `schema:exampleOfWork
   mbid:8d331505-4d88-39ae-81c7-bec5da77af96` (the value carrying and
   linking to `http://musicbrainz.org/work/8d331505-…`) and `wdt:P629
   wd:Q29117946` (one thing shared through the node's `schema:sameAs`),
   its two lines `manual` by `P` with match `broad` (belief `P` `"true"`)
   and `reconciled` by `T` with service Wikidata and basis `mbid:8d331505-…`.
   Its candidate "is a version or edition of" `gnd:1156628156` (no label
   known, so its ID as written, carrying `https://d-nb.info/gnd/1156628156`), method `reconciled`, its note kept, is believed `"false"` by
   `P`, not by the user: it is offered to `G`, its line holding `P`'s
   belief. Believed false by the user: none. The value node's own entry is
   about a pair the node states, so no candidate.
6. **`dpt_1`**: headings `["is a"]`; one candidate offered, "is derived
   from, is based on" naming the element `#cpt_1` by its name.
7. **`cpt_2` and the bundle.** `cpt_2` states nothing: one rectangle, the
   empty "is a", keyed `is_a`, no rows, in words "is a". The bundle: the
   empty "is a", `rdfs:seeAlso` and `schema:about` (`wd:Q29117946`), which
   no verb reads.
   A rectangle in words is its heading and its label, else its first value
   as shown: `cpt_1`'s read "is a schema:VideoObject", "performed by
   Maria João Pires", "same as youtube:Ch2mrPm1JnM".
8. **Who and the entries.** Read by `lineOf` and `whoOf` ("A provenance
   entry").
9. **Choices.** `systemChoices` of "performed by": Wikidata, MusicBrainz,
   GND, "MeLODy / LRMoo", "Other vocabularies", "An element of this
   manifest". `verbChoices` for the types `cpt_1`'s "is a" states begin
   "is a", then the usual verbs of `video` (the type three of its
   vocabularies agree on: fallback, MeLODy and Wikidata) and end with
   "Other property…"; with the system `wikidata` no reading Wikidata cannot
   state is offered.

**The edits** (`metadata-edits.test.ts`, pure, exact commands, the clock
at `2026-11-20T12:00:00Z`):

1. **Stating `cpt_1`'s candidate** by `G` is one `set` with one change on
   `{block: A, id: "cpt_1"}`: `statements` as before plus `"wdt:P2550":
   [{"id": "wd:Q29117946"}]`, `provenance` as before with entry 3 kept as
   made (`stated_by: [T]`, `date: "2026-11-18"`, method, basis and note)
   and given `beliefs: [{actor: G, belief: "true", date: "2026-11-20"}]`.
2. **Believing `dpt_1`'s candidate false** changes only `dpt_1`'s
   `provenance`: its one entry as made plus `beliefs: [{actor: G, belief:
   "false", date: "2026-11-20"}]`; no `statements` member. The frame over
   that skeleton offers no candidate and sets that row apart as believed
   false by the user, its line holding `G`'s belief, `beliefOf` `"false"`.
3. **Believing a stated pair.** `G` believing `cpt_1`'s "same as" pair
   `"false"` changes `provenance` alone (the pair stays stated): entry 0's
   beliefs become `[{actor: P, belief: "true", date: "2026-11-18"},
   {actor: G, belief: "false", date: "2026-11-20"}]`. Believing it then
   `"unlikely"` replaces `G`'s belief in place: two beliefs, `G`'s
   `"unlikely"`.
4. **Removing a pair.** Removing `cpt_1`'s "same as" pair drops it and
   its entry: `statements` without `schema:sameAs`, `provenance` without
   entry 0.
5. **Adding.** `added` on `cpt_2` with the pair `wdt:P175 {id:
   "wd:Q235650", label: "Maria João Pires"}` and fields `manual` by `G`
   states it with one entry `{date: "2026-11-20", method: "manual",
   property: "wdt:P175", stated_by: [G], value: {"id": "wd:Q235650"},
   beliefs: [{actor: G, belief: "true", date: "2026-11-20"}]}`; the
   command changes `cpt_2` alone, both members.
6. **Tying.** `tied` on the pair `rel:prf {id: "gnd:124927521"}` with the
   thing `http://www.wikidata.org/entity/Q235650`, the catalogue's
   prefixes and the day `2026-11-20` gives `{id: "gnd:124927521",
   "schema:sameAs": [{id: "wd:Q235650"}], provenance: [{basis:
   ["http://www.wikidata.org/entity/Q235650"], date: "2026-11-20", method:
   "inferred", note: TIE_NOTE, property: "schema:sameAs", stated_by:
   [TILIE], value: {id: "wd:Q235650"}}]}`: the tie is never silent, and
   TiLiE holds no belief in it. A node naming the thing itself is left
   alone.
7. **Nothing changed.** `commandOf` of the frame's own skeleton is
   `null`. A TimeToShare refusal reaches the caller as the function's
   `Error` (removing from `cpt_2` a pair it does not state throws
   "'schema:sameAs' does not have this value").

**The panel** (`metadata-panel.test.ts`: the Inspector mounted on a store
of `L` inside a wrapper that provides the user (Gerhardt; a `UserDialog`
answering "Change…") and a stub lookup; the Metadata tab chosen; the clock
fixed at `2026-11-20T12:00:00Z`). The stub resolves `wd:Q235650` to
"Maria João Pires" with the cross-reference GND `124927521`, that GND
record to "Pires, Maria João", and searches nothing. A tile's heading is
its sentence: the first tile's says what the element is (frame item 3),
every other one's is its verb and its label.

1. **Collapsed tiles.** `cpt_1` shows the user line "You state as
   Gerhardt.", a list "Statements of timeline 'C.Debussy - …'" of three
   tiles headed "C.Debussy - Clair de Lune, Maria João Pires live at
   Jardin Musical is a video.", "performed by Maria João Pires", "same
   as"; each tile's expand button has `aria-expanded="false"` and its
   pairs are hidden. No "Status" text and no Reject button anywhere. The
   candidates read "Candidates (1)" and "Believed false by you (0)", the
   offered row "is a recording of Clair de lune". The bundle's first tile
   reads "Nothing states yet what LayerIt, Clair de lune mm. 1–6 (Pires)
   is." and offers "State what it is".
2. **Expanded.** One click on "performed by"'s expand button: expanded,
   its pairs shown, each its own row whose pair reads `rel:prf
   viaf:113931950 ↗` and `wdt:P175 wd:Q235650 ↗` (two anchors with
   `rel="noreferrer"`, `target="_blank"`, titled with the IRI each value
   stands for), each row with a button reading "Provenance", named
   "Provenance of rel:prf viaf:113931950" and "Provenance of wdt:P175
   wd:Q235650", collapsed (`aria-expanded="false"`), and one "＋ Add
   vocabulary". A row is its pair and its button, so the pair is read from
   its own span. "same as" reads `schema:sameAs youtube:Ch2mrPm1JnM ↗`,
   the anchor titled and linking to
   `https://www.youtube.com/watch?v=Ch2mrPm1JnM`; on `clt_6` "is a version
   or edition of" reads `schema:exampleOfWork
   mbid:8d331505-4d88-39ae-81c7-bec5da77af96 ↗`, titled with its
   MusicBrainz IRI, and its Wikidata line's basis reads the same slug
   with the same title.
3. **Provenance.** The provenance of `wdt:P175`: the paradata "stated by" `P`,
   "method" reconciled, "service" Wikidata's API, "note" "Portuguese
   pianist; the video's title names her", "date" 2026-11-18; the belief
   "https://example.org/people/editor believes it true (2026-11-18)"; the
   buttons True, Unlikely, False (none pressed) and Remove. The provenance of
   `rel:prf`: "No one has stated a belief.". The provenance of a pair of "is a":
   "No provenance entry: the manifest states it." (a pair listed in
   `statements` is stated by the manifest; no other actor is named).
4. **Believing a stated pair.** False in `wdt:P175`'s provenance: one
   journal entry whose `set` changes `cpt_1`'s `provenance` alone, entry 1
   holding `P`'s and `G`'s beliefs; the tiles unchanged (the pair stays
   stated); False pressed; two beliefs listed. Unlikely then: one more
   entry, Unlikely pressed and False not, still two beliefs.
5. **Remove.** Remove in `rel:prf`'s provenance: the "performed by" tile
   keeps `wdt:P175`, now after "same as" (tiles follow their first pair in
   code-point order), and takes the focus. On `dpt_1`, Remove on both pairs
   of "is a" (the tile expanded again after the first): the empty "is a"
   is left, keyed `is_a`, and the focus is on "＋ Add statement".
6. **Candidates.** On `cpt_1`, True in the candidate's provenance (which
   adds "Believing a candidate true states it."): one
   journal entry, a fourth tile "is a recording of Clair de lune" that has
   the focus, "Candidates (0)". On `dpt_1`, False in its candidate's
   provenance: one entry, "Candidates (0)", "Believed false by you (1)", the
   focus on the Candidates summary; Unlikely in the set-apart row's
   provenance: one entry, "Candidates (1)", "Believed false by you (0)", the
   focus on that list's summary.
7. **Paste.** On `cpt_2`, "＋ Add statement", a paste of
   `https://www.wikidata.org/wiki/Q235650` into Value: Vocabulary reads
   "Wikidata", the Verb field has the focus; "performed by" picked and
   Add: one journal entry, the change on `cpt_2` holding `"wdt:P175":
   [{"id": "wd:Q235650", "label": "Maria João Pires"}]` and one entry
   `manual` by `G` on 2026-11-20 with `G`'s belief `"true"`; the new tile
   has the focus. A paste of `https://example.org/x` posts "The address is
   no identifier the catalogue knows; choose “Other property…” to state
   it."
8. **An element.** On `cpt_2`, verb "is derived from, is based on",
   vocabulary "An element of this manifest", the Value options list the
   other timelines (`clt_6`, `cpt_1`, `dpt_1`), not `cpt_2`; `#clt_6`
   picked and Add states `"dcterms:source": [{"id": "#clt_6"}]`.
9. **Other property.** "Other property…" with `dcterms:subject`, a text
   in a language, "Nocturne" in `fr`: Add states `"dcterms:subject":
   [{"@value": "Nocturne", "@language": "fr"}]`; a property `foo` keeps
   Add disabled with "Write the property as a compact IRI with a known
   prefix or in full."
10. **＋ Add vocabulary.** On `cpt_1`'s "performed by", expanded, "＋ Add
    vocabulary": the Verb field is disabled on "performed by", the
    Vocabulary options are MusicBrainz, GND, "MeLODy / LRMoo"; GND picked,
    the Value options offer "Pires, Maria João" (Wikidata's
    cross-reference resolved in the GND); Add states it in the same
    rectangle (now labelled "Pires, Maria João", the first node label in
    file order) as `rel:prf {id: "gnd:124927521", label: "Pires, Maria
    João", "schema:sameAs": [{id: "wd:Q235650"}], provenance: [the tie of
    edit 6]}` with the entry `reconciled`, service
    `https://www.wikidata.org/w/api.php`, basis
    `http://www.wikidata.org/entity/Q235650`, match `exact`, `G`'s belief
    `"true"`. Cancel instead closes the composer and gives the focus back
    to "＋ Add vocabulary". With a lookup whose Wikidata entity names no
    GND record (so nothing is offered) and which searches the GND,
    finding "Pires, Maria João" for "Pires" after the search's 250 ms:
    picked and added, the value is tied the same way (the user chose it
    for the same thing), but its entry is `manual` by `G` on 2026-11-20
    with no `basis`, `service` or `match`: no service reconciled it with
    the rectangle's thing.
11. **The user.** "Change…" opens the dialog "Your name"; an empty name
    shows "A name is required."; "Clara Wieck" with
    `https://orcid.org/0000-0002-1825-0097` saved reads "You state as
    Clara Wieck (ORCID iD 0000-0002-1825-0097).", and stating the
    candidate then records the belief `"true"` of the actor
    `https://orcid.org/0000-0002-1825-0097`.
12. **Refusals.** A store refusal is posted as information (as every
    refusal of a change to what is open, ADR 0037) with its message, and
    as nothing else; a throw of the statement functions is posted as the
    error "The statement could not be changed: …" and as nothing else;
    neither journals anything.
13. **State belongs to the element.** The composer opened on `cpt_2` is
    hidden on selecting `cpt_1` and not shown again there.

**The user** (`user.test.ts`): a `UserState` under key `K` with nothing
stored is Gerhardt without iD, `statedBy` `G`; `set({name: "Clara
Wieck", orcid: "0000-0002-1825-0097"})` stores `{"name":"Clara
Wieck","orcid":"0000-0002-1825-0097"}` under `K`, and a new `UserState`
from `K` reads it back, `statedBy` `https://orcid.org/0000-0002-1825-0097`.
Stored texts that are no user (`not json`, `[]`, `{"name": ""}`, `{"name":
"A", "orcid": "0000-0002-1825-0098"}`, a wrong check digit) give the
default. Without a key, and with a `localStorage` whose every access
throws, the default is read, `set` holds the user in memory and nothing
throws; without a key nothing is posted, and with the throwing storage
(`getItem` throwing `DOMException("refused")`, `setItem` `Error("refused")`)
the `set` posts exactly the error "Your name
could not be stored in this browser, so it holds only until the editor is
closed: refused" (a failed write of what the user set is an error, as the
autosave's failure in the same storage is), the read posting nothing.
Before, the failed write was swallowed, and then posted as a warning.

## Proposed matches and picking on the canvas (`metadata-proposals.test.ts`)

A name stated without an identifier is a value node with a `label` and no
`id`. Bulk proposals look such names up and write the best match as
TiLiE's candidate, never stated; believing it true states the identified
thing in place of the one name it can be for, found by structure (a name
under a property of the same IRI on the candidate's subject), never by
reading the entry's `note`, which is words. What
proves it is the exact `set` each step builds on the LayerIt store (`L`,
block `A`, the date fixed at 2026-11-20), with `cpt_2` (`["timelines", 1,
"children", 0]`, no statements in the fixture) first given by one accepted
`set` the statements `N` = `{"dcterms:subject": [{"label": "Nocturne"}],
"rel:prf": [{"label": "Maria João Pires"}], "wdt:P2550": [{"label": "Clair de
lune"}]}`. The candidates come from the recorded answers ("Looking values
up"), the lookup created over the replaying `fetch`, so every value below is
read from a recording, never typed from the implementation; `T` is
`https://github.com/TimeToAlign/TimeLineEditor`, `G` the default user's tag.

- **Which names.** Pairs are read in code-point key order. For `cpt_2`'s
  frame the names are `rel:prf` "Maria João Pires" (performed by: kind
  agent) and `wdt:P2550` "Clair de lune" (recording of: kind work), each at
  subject `cpt_2` and held by `cpt_2` (the element whose statements hold
  it), each offered in `["wikidata", "gnd"]` without a server
  and `["wikidata", "gnd", "musicbrainz"]` with one; `dcterms:subject`
  "Nocturne" is no catalogue verb's and is left out. `cpt_1`'s frame finds
  the same two (`cpt_2` lies below it; every node of `cpt_1` has an `id`),
  `clt_6`'s none, and the lookup `NO_LOOKUP` none anywhere. A name inside
  a value node is found at that node: `cpt_2` given `{"rel:prf": [{"label":
  "Maria João Pires"}], "wdt:P2550": [{"id": "wd:Q29117946", "wdt:P175":
  [{"label": "Maria João Pires"}]}]}` yields `rel:prf` at `cpt_2` and
  `wdt:P175` at `[…cpt_2, "statements", "wdt:P2550", 0]`, both held by
  `cpt_2`.
- **One call per system and kind**, systems in the order Wikidata, GND,
  MusicBrainz, each name once: for `N` without a server `[wikidata agent
  ["Maria João Pires"]], [wikidata work ["Clair de lune"]], [gnd agent
  ["Maria João Pires"]], [gnd work ["Clair de lune"]]`; the nested case
  asks "Maria João Pires" once per system.
- **Answers.** Asked over the recordings, Wikidata's first agent is
  `http://www.wikidata.org/entity/Q235650` "Maria João Pires" and its first
  work `…/Q29117946` "Clair de lune"; the GND's first work is
  `https://d-nb.info/gnd/1173441581` and its first agent for "Maria João
  Pires" `https://d-nb.info/gnd/1057057150` (the recording
  `gnd-search-agent-maria-joao-pires.json`); every system answers, so no
  failure is named. A system that fails is named among the failures while
  the other answers stand: with Wikidata unrecorded for "Pires, Maria
  João" (below), the failures are `["wikidata"]`.
- **Proposals.** On `cpt_2`'s frame they become one `set` on `{block: A,
  id: "cpt_2"}` holding `provenance` alone (the statements unchanged): the
  candidates `{property: "rel:prf", value: {id: "wd:Q235650"}, stated_by:
  [T], date: "2026-11-20", method: "reconciled", service:
  "https://www.wikidata.org/w/api.php", note: "found for the name “Maria
  João Pires”"}` and the same for `wdt:P2550` with `wd:Q29117946` and
  "found for the name “Clair de lune”": Wikidata's candidate is preferred
  though the GND answered both too, and Wikidata's search says nothing of
  a match, so the entry states no `match`; TiLiE holds no belief, so none
  is written. Both went to `cpt_2`: `placed` is `[{holder: "cpt_2",
  count: 2}]`. Proposing again proposes nothing (count 0, no command), nor
  after the user believes the first candidate false. With Wikidata
  unreachable, `rel:prf` "Pires, Maria João" gets the GND's first,
  `gnd:1057057150` (lobid ranks "Pires, Maria João Marques" first, not the
  pianist's 124927521: the reason these are candidates), service
  `https://lobid.org/gnd/search`, no `match`. A candidate whose service
  says it matches (MusicBrainz's `match: true` for
  `http://musicbrainz.org/work/199ec7b6-ce07-34e9-85ca-fcf89fe808c9`
  "Clair de Lune", given as the only answer) is written with `match:
  "exact"`, its IRI kept absolute.
- **What the panel says** (`proposedText`, words given by hand). All on
  the element shown (`placed` `[{holder: "cpt_2", count: 2}]`, here
  `cpt_2`): "Proposed 2 matches: they are listed under Candidates.", one:
  "Proposed 1 match: they are listed under Candidates.". Some elsewhere
  (`[{holder: "cpt_1", count: 2}, {holder: "clt_6", count: 1}]`, here
  `cpt_1`, the words of an ID `x` "timeline 'x'"): "Proposed 3 matches: 2
  here, 1 on timeline 'clt_6'; each is listed under Candidates of the
  element it is proposed for."; none here (`[{holder: "cpt_2", count:
  1}]`, here the bundle, `null`): "Proposed 1 match: 0 here, 1 on
  timeline 'cpt_2'; each is listed under Candidates of the element it is
  proposed for.".
- **Stating for a name.** With the two candidates stored, `statedForName`
  of the `rel:prf` row by `G` gives one change on `cpt_2`: `rel:prf`
  becomes `[{id: "wd:Q235650", label: "Maria João Pires"}]` (the name's
  node with the thing's `id`: the label-only node is gone), `wdt:P2550`
  and `dcterms:subject` stay, and its entry is kept as made (`stated_by:
  [T]`, method, service and note) with `beliefs: [{actor: G, belief:
  "true", date: "2026-11-20"}]`. `cpt_1`'s own candidate (no name under
  `wdt:P2550` there) is no such candidate (`null`), nor is the `rel:prf`
  row where `cpt_2` states two names under `rel:prf` ("Maria João Pires"
  and "Clara Wieck"): which one it is for, the structure does not say.
- **The element as it stands.** `frameIn` gives the frame over the
  store's current manifest; after `remove cpt_2`, `null`.
- **The tab** (the Inspector mounted with a stub lookup whose `reconcile`
  answers Wikidata's candidates above and nothing elsewhere, and a
  `Picking`): on `cpt_2` with `N` the Candidates list offers "Propose
  matches for unreconciled names" with "2 names without an identifier
  here and below"; pressed, one journal entry, "Candidates (2)" and the
  information "Proposed 2 matches: they are listed under Candidates.";
  the names stay without an identifier until a candidate is stated, so
  the offer stays. Pressed again, nothing is journalled and "No new match
  was found for the 2 names." is posted. True in the `rel:prf` row's
  provenance: one journal entry whose `set` states `cpt_2`'s statements as
  under Stating for a name, "Candidates (1)", "1 name without an
  identifier here and below". On `cpt_1` (its names all lie on `cpt_2`
  below it; it has one candidate of its own), the count reads "2 names
  without an identifier here and below"; pressed, one journal entry,
  `cpt_1`'s list still "Candidates (1)", and the information "Proposed 2
  matches: 0 here, 2 on timeline 'cpt_2'; each is listed under Candidates
  of the element it is proposed for."; `cpt_2` then shows "Candidates
  (2)".
- **One lookup, the panel's.** With a stub lookup whose `reconcile` waits
  until the test releases it: pressed on `cpt_2`, its count reads "Looking
  them up…" and the button is `aria-busy="true"`; `cpt_1` selected
  meanwhile shows "2 names without an identifier here and below" and
  `aria-busy="false"`; `cpt_2` selected again reads "Looking them up…";
  released, the candidates land on `cpt_2` ("Candidates (2)") and its count
  reads "2 names without an identifier here and below".
- **Picking an element.** On `cpt_2`, "derived from" in the vocabulary "An
  element of this manifest": "Pick on the canvas" shows (and not for
  another vocabulary, and not without a `Picking`). Pressed, the picking
  is active, the button pressed, the status line reads "Pick a timeline or
  a region on the canvas; Escape cancels."; the canvas's answer `{block:
  A, id: "clt_6"}` fills Value with "Clair de lune, mm. 1–6 (MEI)
  (timeline)", gives it the focus and ends the picking; Add states
  `"dcterms:source": [{"id": "#clt_6"}]`. Escape (on the window, wherever
  the focus is) ends a picking with nothing chosen, the composer open and
  the focus on the button. An answer in another block posts "That element
  lies in another block; pick a timeline or a region of this one."; `cpt_2`
  itself "The element shown cannot be its own value; pick another timeline
  or region."; Value stays empty. Closing the composer ends the picking.

## Dispatching from a panel (`dispatch.test.ts`)

Every inspector panel sends its commands through one helper,
`dispatchCommand`, which dispatches a typed command and, where the panel
reports refusals in the message bar, posts the refusal there as
information: a refused change is information (mmt_specs
`application/editor`, "Message levels follow what the user lost"). A
panel that shows the refusal beside its fields (Regions, Elisions, the
group memberships of Properties) passes no post. The helper returns the
store's own refusal, so the panel reverts its field from it. The messages
the panels post keep their texts and levels; the panels' own tests, listed
under their sections, prove them unchanged. What proves the helper, on
`bundles/bundle_ungrouped` with the `style` setting `stroke-width` 5 on
the line of `score`:

1. **Accepted.** Sent to block `A`, it returns `null`, journals exactly
   that command (one entry more) and posts nothing.
   What would be wrong: a message on success, or a command dispatched twice.
2. **Refused.** Sent to the block `missing`, it returns exactly the
   refusal a second store of the same workspace gives that command
   (code, message and path), posts exactly `[["info", <its message>]]`,
   once, and journals nothing.
   What would be wrong: another level, a text other than the store's, a
   post per field, or a refusal swallowed.
3. **No post.** Without a post it returns the same refusal.

## The message bar (`messages.test.ts`, `shell.test.ts`)

The editor has one message system (ADR 0037): one store (`Messages`), one
bar, three levels. What proves it:

- **Levels and order.** Posting a warning, then information, then an error
  shows exactly `[["warning", "Refused."], ["info", "Copied 2.0."],
  ["error", "Not saved."]]` as `[level, text]`, in the order posted.
- **Information leaves, nothing else does** (fake timers): `INFO_DURATION_MS`
  is 3000; at 2999 ms all three are shown, at 3000 ms exactly
  `[["warning", "Refused."], ["error", "Not saved."]]`, and still exactly
  that 60 000 ms later; dismissing each by its id empties the list.
- **Information stays long enough to be read.** One rule gives the time:
  `INFO_MS_PER_WORD` is 300 (200 words a minute), and information stays
  `INFO_DURATION_MS` or `INFO_MS_PER_WORD` for each of its words (parts of
  the text apart by white space), whichever is longer
  (`infoDurationOf`). A text of ten words stays exactly 3000 ms, one of
  eleven 3300 ms; empty or all white space, 3000 ms; words apart by
  several spaces or a line break count once each. `HOW_TO_START_A_SERVER`
  holds 36 words, so it stays `36 × INFO_MS_PER_WORD`, and posted it is
  still shown 1 ms before that time and gone at it; every test of that
  message, end to end too, reads its time from `infoDurationOf`, never
  from a number of its own.
- **The same information shows once.** Information posted while
  information of the same text is shown replaces it: posted at 0 ms and
  again at 2000 ms (a warning of the same text between them), the list is
  `[["warning", "Again."], ["info", "Again."]]` at 2000 ms, the information
  is still shown at 4999 ms and gone at 5000 ms, the warning kept; one
  timer is pending in between. A warning or an error posted twice is shown
  twice.
- **Timers.** Information dismissed before its time leaves no timer
  pending; disposing the store with two pieces of information shown leaves
  none.
- **The bar.** One card (`data-testid="message"`) per message, in the
  store's order, its `data-level` the level, no `role` (no card is a live
  region), its level word ("Info", "Warning", "Error") in `.level`, its
  text alone in the `p`, its problems listed, and a Dismiss button that
  dismisses that card alone. With a warning, information and an error
  shown, the cards read exactly `[["warning", null, "Warning",
  "Refused."], ["info", null, "Info", "Copied."], ["error", null, "Error",
  "Not saved."]]`; the cards are siblings in one column, so none is drawn
  over another (the end-to-end test checks the boxes in the browser). No
  card takes the focus: the focused element before the messages are
  posted is the focused element after.
- **The announcers.** A screen reader announces a live region reliably
  only when the region was in the document before its content changed, so
  the bar holds two regions from its first drawing on, whatever it shows:
  one `role="status"` (`data-testid="messages-status"`) and one
  `role="alert"` (`data-testid="messages-alert"`), both visually hidden
  and in the accessibility tree. Mounted with no message, both exist and
  are empty. Each holds one line per message shown of its levels, the
  level word and the text ("Info: Copied."), so a message posted adds
  exactly its line and a message leaving removes only its own: after a
  warning, information and an error are posted, the status region reads
  exactly `["Info: Copied."]` and the alert region `["Warning: Refused.",
  "Error: Not saved."]`; after the information is dismissed the status
  region is empty and the alert region unchanged. The two are the only
  `role=status` and `role=alert` elements of the bar.
- **Details.** A message posted with details (`post(level, text,
  problems, details)`) holds them in the order given (`Message.details`,
  `[]` without); its card lists them in a `<details>` element, folded,
  its summary "Show all N" (N the number of lines), one list item per
  line: posted with `["a.tts.yaml, in the folder h", "y.tts.yaml, in the
  folder h"]`, the card's summary reads "Show all 2", its items those two
  lines, and the card's one paragraph its text (`messageTexts` reads no
  line of the details).
- **One way to post.** The editor gives its components one function,
  `post(level, text, problems?, details?)`, through the component context; a
  component mounted without it throws "no component above this one
  provides post". In the editor, a Copy in the Timestamp tab (a named
  timestamp selected through the hook: `bundle_mixed`'s `timestamp_9`,
  `score`'s origin; the Copy of the value of its row "coordinate", picked
  by its label, since the rows of `score`'s maps lie above its line and
  come first) posts "Copied 0." as information, and a refused workspace
  file an error.
- **The canvas's refusals are information.** The editor passes the
  arranger's `onrefuse` to the store as information (`shell.test.ts`: in
  the group editor of `bundle_mixed`'s `group_1`, the group selected,
  Delete on the arranger posts exactly `[["info", "Close its editor to
  delete the edited element."]]`); no element of the canvas shows a
  refusal itself.
- **Information beside a warning, end to end** (`e2e/matchclaim-loading.spec.ts`): with the
  health check refused and a warning shown (an address the hook could not
  select), pressing M shows `HOW_TO_START_A_SERVER` as
  information beside the warning: both visible, their boxes not
  overlapping, the information's card `data-level="info"` with the
  information's colours (border `rgb(122, 167, 217)`, background
  `rgb(238, 245, 253)`), the warning's amber (`rgb(201, 162, 39)`,
  `rgb(255, 248, 225)`). 1 ms before `infoDurationOf` its text (the page's
  clock run forward) the information is still shown, at that time it is
  gone, and the warning stays.

The level of every message the editor posts follows ADR 0037's one rule:
every refusal of a change to what is open (a gesture, a key or a pick on
the canvas, a filter, a statement or an arrangement the store refused), a
value copied, a size replaced by its minimum, a table loaded or saved, a
copy that failed, a lookup that could not be searched and
`HOW_TO_START_A_SERVER` / "No MatchClaim table loaded." are information;
a file not opened because of what was picked with it, a table not loaded
for lack of a manifest naming it, addresses a host asked for that could
not be selected and autosave active elsewhere are warnings; a workspace,
manifest, example or table that could not be opened, imported, loaded,
restored, exported or saved, a belief not recorded, a statement that could
not be built and autosave not working are errors.

## The server's warnings (`server-warnings.test.ts`)

`ServerWarnings` turns the warnings the server answered with (the
client's `warned`, its tests README item 12) into messages. It is tested
without the editor: a `post(level, text)` spy records what it posts. By
the Specs' message levels (what was asked was done, with a caveat) each
message is a warning, and a warning stays until closed.

- One call with the action "measure maps" and the warnings `{category:
  "UserWarning", message: "a"}` and `{category: "RuntimeWarning",
  message: "b"}` posts exactly once: `("warning", "The library warned
  while computing the measure maps: a; b")`. The category is not shown.
- The same message twice in one call is shown once: "a", "a" posts
  "…: a".
- A pair already reported is dropped: a second call with "a" and "c"
  for the measure maps (asked again on every pin) posts "…: c" alone,
  and a third call with "a" alone posts nothing. The same message for
  another action is a new pair: "a" for the flow findings posts "The
  library warned while computing the flow findings: a".
- The server's count of the warnings it left out is never dropped: a
  call with "a" and "… and 3 more warnings" posts "…: a; … and 3 more
  warnings", and a second call with the same two posts "…: … and 3 more
  warnings", since the warnings left out the second time need not be the
  first time's.
- An empty list posts nothing.
- Two instances share nothing they have seen: "a" for the measure maps,
  reported by one, is reported again by the other, each through its own
  `post`.
- The editor reports through it (`server-warnings.test.ts`, the
  editor): mounted with a token and a `fetch` stub that answers the
  health check and answers the measure-maps route with no measure map
  and the one warning `{category: "UserWarning", message: "a bar is
  missing"}`, the editor imports `conversion_maps__maps_quarters` (which
  holds a MeasureMap) and selects its named timestamp `timestamp_1`,
  which reads the MeasureMaps through the server. The message bar then
  holds exactly one message at the level warning, its text "The library
  warned while computing the measure maps: a bar is missing".

## Words (`inspector-subject.test.ts`, `journal.test.ts`)

The words are the editor's; what they name is core's resolver's. The
oracles are the committed end-to-end workspaces, a store of
`bundle_mixed` three times (as it is; without its title, with the id
`mixed` and two names dropped; without its title), and a store of the
schema package's `bundles/bundle_matchstamps` as block `0000000000`
(the bundle "MatchStamps": `matchstamp_1` "Bar 2, downbeat (take 1)" with
`anchor_1`, whose `display` lists `name`; `matchstamp_2` "Bar 2, downbeat
(take 2)" with `anchor_2`; the match timestamps `timestamp_1`, without a
name, and `timestamp_3` "Take 2, bar 2"; the ordinary timestamp
`timestamp_4` "origin").

1. **The subject beside the heading.** One address gives the words of what
   it names, then its name, or its id without one: `bmixed0000` "Bundle"
   "Mixed"; its title "Title of bundle"; `group_1` "Group" "Performance"
   and its title "Title of group"; `score` "Timeline" "Score", its card
   "Card of timeline", its name "Name of timeline"; the timestamp `timestamp_9`
   "Timestamp" "origin" and its coordinate label "Coordinate of timestamp"
   "origin"; a segment line and a segment "Timeline"; an anonymous bundle
   "Anonymous bundle" with neither; a bundle given the id `takes` "Bundle"
   with that id, its title "Title of bundle" (the manifest's own id
   addresses nothing, so `{block, id: "takes"}` gives nothing); maps, regions and flow-control elements by their kind, a
   flow-control element's by its role ("Conversion map", "Region", "Break",
   "Jump" with its id, "Jump target") and their parts the
   same way; a measure map added to a block "Measure map" with its id; a
   band `{block, id: T, facet}` "<Facet> band of timeline" (Markers,
   Conversion maps, Children, Regions, Flow control). Several addresses give
   "N selected". Nothing for no selection or an address naming nothing (no
   such ID or block; a part its element does not have, `start` of a region;
   the start of the member `excerpt`, whose marks on its ancestor lines
   are gone (its `origin` groupstamp crosses them instead);
   a part of a card; a band with a part; a band of a group or of a jump;
   the card of a timeline drawn in no card, `{block: "styled0000", id: "a",
   part: ["card"]}`). In the MatchStamps store: `matchstamp_1`
   "MatchStamp" "Bar 2, downbeat (take 1)"; a stored elision
   `elision_1` of `score` (added by `add {into: score, elision: {start: [1,
   1], end: [2, 1]}}`) "Elision" with its id `elision_1`, as an anchor,
   since an elision has no name; `anchor_2` "Alignment anchor"
   with its id `anchor_2` (an anchor has no name); `anchor_1`'s drawn
   label `{part: ["name"]}` "Name of alignment anchor" with the id
   `anchor_1`; the match timestamp `timestamp_1` "Timestamp" with its id,
   `timestamp_3` "Timestamp" "Take 2, bar 2". Mounted, the words stand beside the
   drawer's heading and describe the drawer while shown; an id shows in a
   `code` element; the name follows an applied text without a change of
   selection.
2. **Editor names.** A bundle by its `name`, else its `id`, else "Anonymous
   bundle"; a group or timeline by its `name`, else its id; anything the
   view does not hold by its address's words (core's `addressWords`):
   `{block: A, id: "gone"}` "'gone' in bundle 'Mixed'", `{block:
   "0000000009", id: "score"}` "'score' in block '0000000009'", `{block:
   "0000000009"}` "block '0000000009'". The editing bar, the selection tab's
   title line while an editor stands in for the selection, and the Journal
   use them. The level's word is "Arranger" at the top level, else the
   editor's: "Bundle", "Group", "Timeline".
3. **Each journal entry is one sentence**, with the entry's UTC time as
   `HH:MM:SS` and its author, every address written as its words in the
   view the panel shows (`addressWords`; so a renamed element goes by its
   new name, and one that is gone by its ID): on the three-block store,
   "Added bundle 'mixed'" for a block the view holds; a block the view
   does not hold (its import undone, or the block removed since) by the
   manifest the `add` itself carries, worded as a held block's bundle, so
   an undone import still says what was undone: the three-block store with
   its three `add`s undone holds no block, and its rows still read, newest
   first and each undone, "Added the anonymous bundle", "Added bundle
   'mixed'", "Added bundle 'Mixed'", the sentences they read before the
   undo; only a command carrying no manifest is worded by the block's ID
   ("Added block '0000000003'"); "Added timeline 'Viola' to bundle 'Mixed'"
   (an added element by its name, else its id), "Added region 'region_1'
   to timeline 'Score' in bundle 'Mixed'", "Added a region to timeline
   'Score' in bundle 'Mixed'" for a value without either, "Added
   timestamp 'Upbeat' to timeline 'Score' in bundle 'Mixed'", "Set display
   of timestamp 'origin' in bundle 'Mixed'" (and `name` alike), "Removed
   timestamp 'origin' in bundle 'Mixed'", "Added MatchStamp 'Bar 4' to
   bundle 'Mixed'" (an `add` of a `matchstamp` into the block, by the
   value's name); in the MatchStamps store's view, whose one block needs
   no bundle words, "Set name of MatchStamp 'Bar 2, downbeat (take 1)'",
   "Set display of alignment anchor 'anchor_2'", "Removed MatchStamp
   'Bar 2, downbeat (take 2)'"; an `add` of an elision into `score`, whose value
   states no id, "Added an elision to timeline 'Score' in bundle 'Mixed'"
   (the article is "an" before a vowel); "Set x, y of
   bundle 'Mixed'" (" and 1 more" for more changes), a block's size by the
   Properties form's words ("Set container width, container height of
   bundle 'Mixed'"), "Set place of group 'Performance' in bundle 'Mixed'
   and 2 more", "Removed group 'Facsimile' in bundle 'Mixed', bundle
   'mixed'", a style by its properties and the addresses it lists ("Styled
   stroke of 'score'"; with one block given, "Styled stroke of timeline
   'Score' in bundle 'Mixed'") or else "Styled stroke of matching
   elements", and a session "Edited <kind> <name> (n changes)", counting
   changes at every depth ("Edited bundle Mixed (3 changes)" for a bundle
   session holding a group session of two), ", k undone" while partly
   undone, and without a kind word once its target is gone ("Removed
   'group_1' in bundle 'Mixed'", then "Edited 'group_1' in bundle 'Mixed'
   (1 change)"). A flow-control editor's session is worded as the flow
   control of its root: on the three-block store, the flow-control editor
   of `score` in block `A` opened, `jump_1` named "Volta" in it and Done,
   the newest row reads "Edited flow control of Score (1 change)", and the
   session, unfolded, holds the one row "Set name of jump 'Volta' in
   bundle 'Mixed'" (the element by its new name). A children editor's
   session is worded as the children of its timeline: the children editor
   of `score` opened, `score` renamed "Partitur" in it and Done, the newest
   row reads "Edited children of Partitur (1 change)".
4. **Order.** Rows run newest first at every depth, undone ones at the top;
   in an editor its own rows, then the earlier session of the same target
   read only; with two editors open, the inner level only; a session's rows
   hold its changes as rows; nothing gives no row.

## The combobox (`combobox-keys.test.ts`, `combobox.test.ts`)

The editor's combobox follows the WAI-ARIA Authoring Practices "Combobox
Pattern" in the form of its example "Editable Combobox With List
Autocomplete": the options are given by the component's user, typing never
selects one, and the focus never leaves the text field, which names the
active option through `aria-activedescendant`. The oracles are that pattern
and the key table below; nothing is read off the implementation.

**The key table** (`combobox-keys.test.ts`, pure). A state is closed or
open, with an active option or none; a key arrives with or without Alt,
over a count of options and the field's text. The answer is the next
state, an action (none, pick the active option, enter the text, clear the
text) and whether the key was handled (handled keys are consumed, all
others keep their native meaning). Every row is checked for 0, 1 and 3
options, from closed and from open with no active option and with each
active one, each expected state written out, every open state's list
shown (open with options, a search running or content for no results):

| Key | Closed | Open |
|---|---|---|
| ArrowDown | open; the first option active (none for 0 options) | the next option; after the last, the first; none for 0 options |
| ArrowUp | open; the last option active (none for 0 options) | the previous option; before the first (or from none), the last |
| Alt+ArrowDown | open; still none active | unchanged, handled |
| Alt+ArrowUp | unchanged, not handled | closed, none active, the text kept |
| Enter | the text entered, unchanged | with an active option: closed, that option picked; without: closed, the text entered |
| Escape | with text: the text cleared; without: unchanged, not handled | list shown: closed, none active; no list shown, with text: closed, the text cleared; without: unchanged, not handled |
| Home, End, ArrowLeft, ArrowRight | not handled; none active | not handled; none active, still open |
| Tab | unchanged, not handled | closed, none active, not handled (the focus moves on) |
| any other key ("a", Shift) | unchanged, not handled | unchanged, not handled |

Alt changes only the two arrows: Alt+Enter is Enter, Alt+Escape is
Escape. An open state whose list is not shown (text, no option, no search,
no content for no results) takes Escape as a closed one: with "Clr" it
clears the text and closes, handled, so one press does it; with no text it
is not handled. An active option outside the options (a list that shrank) counts as
none: from open with option 5 of 3 active, ArrowDown makes the first
active, ArrowUp the last, Enter enters the text. Typing makes the next
state from the new text alone: open with text, closed without, none active
either way. The announcement of the options is "Searching…" while
loading, else "No results", "1 result", "2 results", "3 results".

**The component** (`combobox.test.ts`) mounts `ComboboxHarness.svelte`,
which gives the combobox three options ("Clara Schumann", "Clara Wieck",
"Clara Haskil", keys `c1`, `c2`, `c3`; a snippet draws each, marking the
active one), holds the text through a function binding that records every
text the combobox writes, and records every pick, Enter and paste. Keys are
dispatched on the text field as `keydown` events, and each assertion reads
the DOM by role and attribute:

1. **Attributes.** The field has role `combobox`, `aria-autocomplete`
   `list`, `aria-controls` the listbox's id, and the label "Performer" as
   `aria-label`, as does the listbox; ids end in `-input`, `-listbox` and
   `-option-0`, `-option-1`, `-option-2` after one shared prefix. Closed:
   `aria-expanded` `false`, the listbox hidden, no `aria-activedescendant`.
   Typing "Clara" records the text "Clara" and opens it (`aria-expanded`
   `true`, the listbox shown) with none active. ArrowDown makes option 0
   active: `aria-activedescendant` is its id, it alone has `aria-selected`
   `true`, the snippet marks it, and it was scrolled into view
   (`scrollIntoView({block: "nearest"})` on it). Two more ArrowDowns make
   option 2 active, one more option 0 again, ArrowUp option 2. Each
   handled key's event is default-prevented and does not reach the
   field's parent; ArrowLeft is neither and leaves no option active. The
   focus stays on the field throughout.
2. **Enter.** With option 1 active, Enter picks "Clara Wieck" (no Enter
   recorded) and closes. Without an active option (typing "Cl", then
   Enter) it records the Enter of "Cl" and closes, picking nothing.
3. **Escape twice.** Open with option 0 active: the first Escape closes and
   keeps the text, the second records the text "" (cleared); both are
   consumed (not seen by the parent). A third, on the empty closed field,
   is not handled: the parent sees it, and nothing is recorded.
4. **The pointer.** On the listbox, `pointerdown` is default-prevented, so
   the focus stays in the field; so are `pointerdown` and `mousedown` on the
   `empty` snippet's content (item 6), the focus staying in the field. A primary-button `pointerup` on option 2
   picks "Clara Haskil" and closes; a secondary-button one picks nothing.
5. **Leaving.** Focus moving to a button outside the combobox closes it; a
   `focusout` whose related target lies inside it does not.
6. **When the list shows.** With text and no options: the listbox stays
   hidden without the `empty` snippet, and one Escape clears "Clr" (the
   text recorded "", the key consumed, not seen by the parent); with it, the list shows and holds
   the snippet's text "Nothing for 'Clr'", outside the listbox itself
   (a listbox may own options alone). Loading with no options: shown,
   `aria-busy` `true`. With the text cleared and no options, the `empty`
   snippet does not show and the listbox stays hidden. Disabled, the field
   is disabled and the listbox stays hidden.
7. **Announcements.** The status region holds "3 results" while open with
   three options and text, "1 result" with one, "No results" with none
   (and the `empty` snippet), "Searching…" while loading, and nothing while
   closed or without text; a given `announce` replaces the words
   ("3 performers").
8. **Naming.** With `labelledby` and `describedby`, the field and the
   listbox take `aria-labelledby` and no `aria-label`, the field
   `aria-describedby`.
9. **Paste.** A paste whose handler answers `true` is default-prevented
   and the handler got the clipboard's text; one answering `false` is not.
   Without a handler, a paste is not prevented.
10. **Focus.** The component's `focus()` focuses the field.

## Looking values up (`lookup.test.ts`, `lookup-wikidata.test.ts`, `lookup-gnd.test.ts`, `lookup-reconciliation.test.ts`)

The lookup (`src/lookup/`) asks Wikidata, lobid-gnd and YouTube's oEmbed
endpoint from the browser and MusicBrainz through `tilie-server`'s
Reconciliation Service API endpoint, and turns their answers into
candidates. What proves it is the requests it sends and the candidates it
reads from real answers, so no test reaches a network: the services'
answers are recorded once in `tests/lookup/` by `scripts/record-lookup.ts`
(the live services, one request a second under a User-Agent naming the
repository; the server's endpoint answered by `tilie-server`'s own test
application replaying the MusicBrainz answers recorded for the server's
tests, a 3-candidate search served the first 3 entities of the recorded
5-candidate one), and `index.json` maps each request to its file: a GET
by its URL, a POST by `POST <url> <form body>`. The replaying `fetch`
(`lookup-replay.ts`) serves those files, records every call's method, URL,
headers and body, and rejects any other request, so a request the code
was not meant to send fails the test that sent it, and a test asserting
"no request" reads an empty call list. The end-to-end suite fulfils
browser requests from the same index.

Every candidate list below is written out whole, by hand, from the
recorded file named; none is produced by running the code. A candidate is
`{system, iri, label, description, image, crossReferences, service,
match}`; `match` is false and `crossReferences` empty unless stated.

**The support table** (`lookup.test.ts`). With a server, `searchable`
holds for `wikidata` and every kind; for `gnd` and `work`, `agent` only;
for `musicbrainz` and `work`, `agent`, `recording`, `release`; for no
other pair of the catalogue's systems and the six kinds. Without a server
`musicbrainz` searches nothing. `resolvable` holds for `wikidata`, `gnd`,
`youtube`, and `musicbrainz` with a server only. Asking what is not
supported answers `[]`, `null`, or a `null` per text, with no request.
`NO_LOOKUP` supports nothing and answers the same without a request.
Blank text sends no request either.

**Errors** (`lookup.test.ts`), each a `LookupError` with `system`, `code`,
`status` and the exact message, which completes "<System> could not be
searched: …": a fetch rejecting with "Failed to fetch" → `unreachable`,
`null`, "it could not be reached (Failed to fetch)"; 503 Service
Unavailable → `status`, 503, "it answered 503 Service Unavailable"; a JSON
error body with a `detail` (the server's 502) appends it, "it answered 502
Bad Gateway: MusicBrainz could not be reached"; a body that is no JSON →
`malformed`, "its answer is no JSON"; JSON of another form →
`malformed` naming what was expected ("its answer is no list of found
items" for Wikidata pages that are no list, "its answer is no list of
suggestions" for a lobid answer that is no list, "its answer is an error:
<info>" for the Action API's error object). An aborted request rejects
with the signal's reason, never a `LookupError`, so a superseded search is
told from a failed one. YouTube is the exception: a failed oEmbed request
(404) resolves to `null`.

**Wikidata** (`lookup-wikidata.test.ts`). The search request is pinned as
a string: the Action API with `action=query, format=json,
formatversion=2, origin=*, generator=search, gsrnamespace=0, gsrlimit=10,
gsrsearch=<text filter>, prop=entityterms|pageimages,
wbetterms=label|description, wbetlanguage=en, piprop=thumbnail,
pithumbsize=80` in that order; the kind `any` adds no filter. Results are
read from `query.pages` by their `index` (the recordings list them out of
order): iri `http://www.wikidata.org/entity/` + title, the first label
else the title, the first description else `null`, the thumbnail's
`source` else `null`, service `https://www.wikidata.org/w/api.php`.
Searches: agent "Maria João Pires" (3 candidates, Q235650 first), work
"Clair de lune" (10, Q29117946 first, Q25395619 without terms labelled by
its title), class "video" (10). Resolving reads `wbgetentities` (labels,
descriptions, claims in `en` with fallback): the image is P18's file at
`https://commons.wikimedia.org/wiki/Special:FilePath/<file, spaces as
underscores, URI-encoded>?width=80`; cross-references are read from P214,
P227, P435, P4404, P5813, P436, P434, P1651, P839 in that order, each
string through the catalogue thing whose `scheme_uri` is the property
(lower case where the thing says so), the system the one holding it.
Q235650 gives VIAF 113931950, GND 124927521 and the MusicBrainz artist
`64cf3646-…`; Q29117946 gives VIAF 265616918 and the MusicBrainz work
`8d331505-…` (the recorded item states no GND number); Q98069877 gives
none and no image. A wiki page URL (`https://www.wikidata.org/wiki/Q235650`)
resolves as the entity IRI; an IRI of another system resolves to `null`
without a request.

**The GND** (`lookup-gnd.test.ts`). The search request is lobid's
`search?q=<text>&filter=<filter>&format=json:suggest&size=10`, the filter
`type:MusicalWork` for works and `type:Person OR type:CorporateBody` for
agents; a hit's label is cut at the first " | " into label and
description, its `image` kept, service `https://lobid.org/gnd/search`.
Searches: agent "Pires, Maria João" (4), work "Clair de lune" (10).
Resolving reads `https://lobid.org/gnd/<id>.json`: label `preferredName`,
image the first depiction's thumbnail, cross-references every `sameAs`
link the catalogue recognises with an IRI, in order, once: 124927521 gives
VIAF 113931950 and Wikidata Q235650, 300042558 gives GND 7601249-9 and
VIAF 265616918, 1156628156 gives VIAF 180635085.

**YouTube** (`lookup.test.ts`). Resolving
`https://www.youtube.com/watch?v=Ch2mrPm1JnM` asks the oEmbed endpoint for
that URL: label the title, description the channel, image the thumbnail,
service `https://www.youtube.com/oembed`.

**Reconciliation and MusicBrainz** (`lookup-reconciliation.test.ts`), at
the server `http://127.0.0.1:8000/api/` with the token `recorded-token`.
The client reads the manifest once for any number of calls, and asks
again after a failed read; a relative endpoint resolves against the given
base. Suggestions go to the manifest's `service_url` + `service_path`
resolved against the endpoint, with `prefix` and `type`; reconciliation
and extension are POST forms holding one JSON text each. Every request
carries `Authorization: Bearer recorded-token`. Through the lookup: agent
"Pires" (10 artists, iri `http://musicbrainz.org/` + the service's ID,
service `https://musicbrainz.org/ws/2/`, no image); reconcile work "Clair
de lune" and agent "Maria João Pires" in one request each with `limit` 3,
the best candidate each with `match` true; resolving the work
`8d331505-…` gives its MusicBrainz title and the cross-reference Wikidata
Q29117946.

## Type profiles (`profiles.test.ts`, `profiles-dialog.test.ts`)

Type profiles are the viewer's application settings: types of thing with
their "is a" patterns per catalogue system, the verbs usually stated of
such a thing and their preferred lookup systems, and the viewer's lookup
services (Reconciliation Service API endpoints). They are one state per
editor (`ProfilesState`), given to its parts through context, kept in the
browser's `localStorage` only under the key the host names
(`StorageOptions.profilesKey`; the page's `tilie.profiles`), never in a
workspace or a manifest, and travel as a YAML file of the shape `{profiles: [{id, label,
is_a: {<system>: [{pattern}]}, verbs, lookup}], services: [{id, name,
endpoint}]}`. What proves them is that a file is read exactly or refused
with the first problem's path, written back byte for byte, kept across a
page, and that the Metadata tab's choices and the lookup follow the
profiles in force; the expected texts are written out here by hand from
the shipped catalogue (its systems, verbs and types), never produced by
running the code. The tests' profile `lecture_recording` is `{id:
lecture_recording, label: "lecture recording", is_a: {fallback: [{pattern:
{type: ["schema:AudioObject"]}}]}, verbs: [performed_by, recorded_at_on],
lookup: [wikidata]}`, the test service `{id: mb, name: "MusicBrainz route",
endpoint: "http://127.0.0.1:8000/api/reconcile/musicbrainz"}`.

**The file** (`profiles.test.ts`). The file of `lecture_recording` and no
service is, in canonical YAML, the 13 lines `profiles:`, `  -`, `    id:
lecture_recording`, `    is_a:`, `      fallback:`, `        -`, `
pattern:`, `            type: ["schema:AudioObject"]`, `    label: "lecture
recording"`, `    lookup: [wikidata]`, `    verbs: [performed_by,
recorded_at_on]`, `services: []` and an empty line (keys by code point,
scalar lists on one line); reading it and writing it again gives the same
bytes. JSON text with the same value reads alike. Each rule is refused
alone, with the message `<path>: <reason>` (the path's members joined by
`/`, none for the root): a text that is no YAML begins "The file is no
YAML or JSON: "; `[]` → "a profile file is an object"; a root member
`types` → "'types' is no member here"; no `services` → "'services' is
missing"; a service id `m b` → "services/0/id: 'm b' is no service id: use
A–Z, a–z, 0–9, _ and - only"; an endpoint `ftp://x.org/` →
"services/0/endpoint: 'ftp://x.org/' is no http or https URL"; two services
`mb` → "services/1/id: 'mb' is given twice"; a profile id `Lecture` →
"profiles/0/id: 'Lecture' is no profile id: use a–z, 0–9 and _ only"; an
empty label → "profiles/0/label: a label is a non-empty text"; an "is a"
system `discogs` → "profiles/0/is_a/discogs: 'discogs' is no system of the
catalogue"; a type `foo:Bar` → "profiles/0/is_a/fallback/0/pattern/type/0:
'foo:Bar' is no IRI: write it absolute or with a prefix the catalogue
declares"; a pattern `{}` → "profiles/0/is_a/fallback/0/pattern: a pattern
states at least one pair"; a verb `recorded` →
"profiles/0/verbs/0: 'recorded' is no verb of the catalogue"; `performed_by`
twice → "profiles/0/verbs/1: 'performed_by' is given twice"; a lookup
system `service:x` without that service → "profiles/0/lookup/0:
'service:x' is no system of the catalogue and no service of the file",
while `service:mb` with the service `mb` is read; two profiles
`lecture_recording` → "profiles/1/id: 'lecture_recording' is given twice".

**The catalogue offered** (`profiles.test.ts`). With no profile and no
service, the catalogue offered is the shipped one itself. With
`lecture_recording`, the types begin `lecture_recording` and then hold the
shipped seven in their order; a profile `video` (label "film") replaces the
shipped `video` and comes first, the other six following in their order.
The service `mb` is the system `service:mb` named "MusicBrainz route",
after the shipped ten. Through the Metadata tab's own functions, over a
state's `catalogue` (an editor's without storage, the profiles `set` on
it): the "is a" pairs `[["type", "schema:AudioObject"]]` give
the types `lecture_recording`, `recorded_performance`, `dj_set` (each
states it once, the profile first), so the Verb options begin "is a",
"performed by", "recorded at, recorded on", "is a recording of"; without
profiles they begin "is a", "is a recording of", "performed by". The type
options of "Other vocabularies" are "lecture recording", "recorded
performance", "video", "printed or scanned edition", "score encoding",
"DJ set". "performed by"
offers the vocabularies Wikidata, MusicBrainz, GND, MeLODy / LRMoo,
Other vocabularies, MusicBrainz route, An element of this manifest (the
service after the catalogue's systems, since the fallback pattern takes a
thing); "is a", whose fallback takes no thing, offers no service. A change
of the profiles is seen at the next read: a `$derived` over the state's
catalogue's first type, followed outside a component (`follow.svelte.ts`),
gives `musical_work`, then `lecture_recording` after `set`.

**The vocabularies a subject prefers** (`profiles.test.ts`). The
vocabularies of a verb lead with the lookup systems of the subject's types,
the first type's first (each type's `lookup`, profile or catalogue type
alike), the others following in catalogue order. "performed by" offers,
in catalogue order, Wikidata, MusicBrainz, GND, MeLODy / LRMoo, Other
vocabularies, An element of this manifest; for a subject of the shipped
type `release` (lookup `[musicbrainz, wikidata]`) MusicBrainz, Wikidata,
GND, MeLODy / LRMoo, Other vocabularies, An element of this manifest; for
one of `lecture_recording` (lookup `[wikidata]`) and then
`recorded_performance` and `dj_set`, as the "is a" `type
schema:AudioObject` gives them, Wikidata first: Wikidata, MusicBrainz,
GND, MeLODy / LRMoo, Other vocabularies, An element of this manifest; for
one of a profile `lookup: [gnd, wikidata]` GND, Wikidata, MusicBrainz,
MeLODy / LRMoo, Other vocabularies, An element of this manifest. The
element choice stays last whatever the types.

**Kept where the host says** (`profiles.test.ts`, `shell.test.ts`,
`embed.test.ts`). With the key `tilie.profiles`: nothing stored gives no
profiles; `set` stores the file's canonical YAML under the key and a new
state reads it back equal; a stored text that is no profile file (not
YAML, `[]`, a profile naming an unknown verb) gives no profiles, is kept
byte for byte under `tilie.profiles.unreadable` while `tilie.profiles`
still holds it, and posts exactly one message, the warning "The type
profiles stored in this browser could not be read (<reason>), so none are
in force; their text was kept aside.", the reason being `parseProfiles`'s
for that text (that function's, read from it); where the backup write
throws too (`setItem` refusing `tilie.profiles.unreadable` with
`Error("denied")`), the one message is the error "The type profiles stored in this
browser could not be read (<reason>), so none are in force, and their
text could not be kept aside (denied): the next change of the type
profiles replaces it." (the text is lost at the next change: a failed
write, so an error; kept aside, nothing is lost, so a warning). Before, the unreadable text was dropped
without a word and the next change overwrote it. Storage throwing on read
gives no profiles and posts nothing (nothing was lost); `setItem` throwing
(`Error("denied")`; a browser's `DOMException` is an `Error` there, not in
jsdom) leaves the profiles set in memory and posts
exactly the error "The type profiles could not be stored in this
browser, so they hold only until the editor is closed: denied" (a failed
write of what the user set is an error, per the message levels, as the
autosave's failure in the same storage is; before, a warning). Without a key
a state reads and writes no storage at all (`getItem` and `setItem` spied:
not called), holds what is `set` and posts nothing. An embedded editor with `storage:
null` whose "Type profiles…" dialog (awaited: it is loaded when first
opened) adds a profile and saves calls neither
`getItem` nor `setItem` and leaves `localStorage` empty; the page (`App`)
reads a profile file stored under `tilie.profiles` at mount (its dialog,
loaded when first opened and awaited by the test, lists it) and stores the
saved profiles there.

**The services' lookup** (`profiles.test.ts`), through `createLookup` with
the services given and the replaying `fetch` of "Looking values up",
answering requests without a type by hand from the route's recordings. The
service searches every kind and resolves nothing; a system `service:x` no
service names is neither. Searching "Pires" reads the manifest (which
offers suggestions) and asks `…/suggest/entity?prefix=Pires`, without a
type: 10 candidates from `musicbrainz-search-agent-pires.json`, the first
`{system: "service:mb", iri:
"http://musicbrainz.org/artist/7f3a2f7e-6277-4d72-b673-f3a8128a6aa0",
label: "Alexandre Pires", description: "Person · Brazil", image: null,
crossReferences: [], service:
"http://127.0.0.1:8000/api/reconcile/musicbrainz", match: false}`, and no
`Authorization` header. A service whose manifest (written by hand:
identifier space `https://example.org/entity/`) offers no suggestions is
searched by one reconciliation query `{q0: {query, limit: 10}}`.
Reconciling "Clair de lune" and "" sends one request `{q0: {query: "Clair
de lune", limit: 3}}`, answered from
`musicbrainz-reconcile-work-clair-de-lune.json`: the best candidate
`work/199ec7b6-…` "Clair de Lune" with `match` true, and `null` for the
blank text. Without services given, a lookup has none: `service:mb` is
not searchable.

**Editing helpers** (`profiles.test.ts`). The "is a" choices are the
systems the catalogue's "is a" has a pattern in, in catalogue order:
Wikidata, MusicBrainz, GND, MeLODy / LRMoo, Other vocabularies; the
choices of "Other vocabularies" are `type schema:AudioObject` (recorded
performance, DJ set), `type schema:VideoObject` (video), `type
schema:SheetMusic` (printed or scanned edition, score encoding). Stating a
pattern appends it to its system, unstating removes it and a system left
without one; moving the first verb up, or the last down, changes nothing.
Lookup systems are kept in the order of the choices (the catalogue's
systems but the fallback, then the services). A new profile from nothing
is `type_1` "new type" (`type_2` when `type_1` is taken); from the
catalogue type `video` it is `video` with video's patterns (notes
dropped), verbs and lookup, and `video_2` when `video` is taken.

**The dialogue** (`profiles-dialog.test.ts`), mounted alone in jsdom with
an editor's profiles kept under `tilie.profiles` in its context and
`files.ts` replaced by a stub that answers the file picker with a given
text and records saved texts. Opening shows the editor's profiles, the first
selected and focused. Add profile with "an empty profile" adds `type_1`,
selects it and focuses its ID; its label and ID edit the draft; ticking
`type schema:AudioObject` under "Other vocabularies", adding the verbs
"performed by" and "recorded at, recorded on", moving the second up (the
focus stays on its Move up, now disabled, so on its Move down), ticking
Wikidata under lookup, then Save stores exactly the profile so built; the
dialog closes. Cancel and Escape (the dialog's `close`) drop the draft and
store nothing. Delete removes a profile and focuses the next. Save of a
draft with an empty label shows "profiles/0/label: a label is a non-empty
text" as an alert and stores nothing. Import YAML… replaces the draft with
the file's profiles; a file that is no profile file shows "<name> holds no
type profiles: <problem>" and keeps the draft. Export YAML… saves the
draft's canonical YAML as `profiles.yaml`, and refuses a draft with a
problem without saving. Services are added (`service_1`, "service 1",
`https://`), edited and deleted, and a saved service appears among the
lookup choices of the next opening. A service's lookup system follows the
service in every profile: with `lecture_recording` looking up `[wikidata,
service:mb]` and the service `mb`, changing the service's ID to `mbz`
makes the lookup `[wikidata, service:mbz]` (its place kept) and Save
stores it; deleting the service makes it `[wikidata]` and Save stores it.
A helper alone (`withServiceLookup`): renaming or removing a service the
profile does not look up in gives the profile itself.

## Graphic export (`export-size.test.ts`, `export-scope.test.ts`, `export-output.test.ts`, `export-section.test.ts`)

The export section writes what is selected, or the whole canvas, as an SVG
file, a PNG image or TikZ, in the browser alone. The writers own the bytes
(their own tests pin `writeSvg`, `writeTikz` and the cut); these tests prove
what the editor gives them and what it does with their output. A drawing is
in canvas units, CSS pixels at 96 per inch.

**PNG size** (`export-size.test.ts`, pure arithmetic). `pngSize(PW, PH, s)`
is `{width: round(PW × s), height: round(PH × s), dpi: 96 × s}`, `round`
being `Math.round`: `(400, 300, 2)` → `800 × 600`, 192 dpi; `(400, 300,
0.25)` → `100 × 75`, 24 dpi; `bare`'s page `(508.5771484375, 99.37890625,
2)` → `1017 × 199` (`1017.154296875` and `198.7578125` rounded), 192 dpi.
The linked fields go back to a scale: `scaleForWidth(400, 1000) = 2.5`
(then `1000 × 750`, 240 dpi), `scaleForHeight(300, 450) = 1.5` (then `600 ×
450`), `scaleForDpi(300) = 3.125` (then `1250 × 938`, `937.5` rounding up,
300 dpi), and each round trip gives back the value typed: the width typed
is the width shown, the height typed the height, the dpi typed the dpi. A
scale must be finite and above 0: `scaleForWidth(400, 0)`, `(400, −5)`,
`(400, NaN)`, `scaleForHeight(300, Infinity)`, `scaleForDpi(0)` and
`scaleForDpi(−96)` are `null`, and `isScale` holds for `2` and `0.001`, not
for `0`, `−1`, `NaN` or `Infinity`. The verdict on a size
(`sizeVerdict`), from what the browsers' canvases draw: up to `SAFE_AREA` =
16,777,216 pixels in all it is fine (`4096 × 4096` exactly, and `32767 ×
1`); above it a warning, "Safari on iPhone and iPad cannot draw an image
this large." (`4097 × 4096`, `16384 × 16384`, and `32767 × 8192` =
268,427,264, just under `MAX_AREA`), since Safari on iPhone and iPad draws
no larger canvas; a side above `MAX_SIDE` = 32767 (the longest side
Chromium, Firefox and Safari on the desktop draw) is refused, "The image
would be 32768 × 1 pixels; browsers draw at most 32767 pixels a side.",
and so are `1 × 32768` and `32768 × 32768`, the side's wording winning
where both limits are passed; more than `MAX_AREA` = 268,435,456 pixels in
all with both sides allowed is refused, "The image would be 32767 × 8193
pixels; browsers draw at most 268435456 pixels in all." (268,460,031
pixels), and so is `16385 × 16385` (268,468,225); and a side of 0 pixels
(`(400, 300, 0.001)` → `0 × 0`) is refused, "The image would be 0 × 0
pixels; it needs at least one pixel a side.at least one pixel a side."

**What is exported** (`export-scope.test.ts`). `exportScope(view,
subjects, metrics, pane)` takes the selection resolved by the arranger
(`resolveSelection`) and the font metrics and pane the canvas draws with
(none in jsdom: layout's default view). The oracle of every drawing and
position is the canvas's own: `drawingOf(block, view.graphical, metrics,
undefined, pane)` and `nodePosition(block, drawing)` on a free canvas, and
of a subject's rectangle layout's `boxOf`; the test proves the
assembly. The positions are those the arranger's `blockPlaces` gives the
canvas's nodes, so an export lands where the canvas draws; on an arranged
workspace they follow the arranger's documented packing rule (its README,
"Blocks"), not the stated places. An editor that raises ancestor cards
draws them over the rest; the export writes every drawing in drawing
order, not in that raised stacking. Store:
`bare` as block `A` and `bundles/bundle_arranged_roots` as block `B`.
- Nothing selected: both blocks, `A` then `B` (`blocksInOrder`), each
  `{drawing, x, y, scale}` as above, no cut; the stem is the workspace's
  name, `untitled`. `B` hidden: `A` alone. Both hidden: `null`, nothing to
  draw.
- `{block: B}` selected: `B` alone, no cut, stem `Arranged` (the
  manifest's name). `{block: B}` and `{block: A}`: both, in canvas order
  `A`, `B`, no cut, stem `selection`.
- The card of `bare`, `{block: A, id: bare, part: [card]}`: `A` alone, and
  the cut is the card's rectangle on the canvas: with `node` `A`'s node
  position and `box` its card's box, `(node.x + box.x × s, node.y + box.y ×
  s, box.width × s, box.height × s)`, `s` `A`'s scale. At scale 1 the size
  is the card's, `458.5771484375 × 49.37890625` (the layout's derivation of
  `bare`); with `A` set to scale 2 it is `917.154296875 × 98.7578125`. The
  stem is the timeline's name, `Bare`.
- The timestamp `origin` of `bare` (its ID read from the manifest), whose
  resolved subject has no box: the cut is the card of the timeline it lies
  on, `bare`'s, the same rectangle as the card's above; stem `origin`. On
  a store of `with_region` and `conversion_maps__maps_whole_notes`, the
  region `theme` of `clt_1` (no box either) is cut to `clt_1`'s card,
  `(node.x + box.x × s, …)` with `box` that card's `boxOf`, stem `theme`;
  the MeasureMap of the second block, which no one card holds (an
  `element` subject without a box), is cut to that block's whole drawing,
  `(node.x, node.y, W × s, H × s)`.
- The card of `bare` and `{block: B}`: both blocks, and the cut is the
  union of the card's rectangle and `B`'s whole drawing: left and top the
  smaller, right and bottom the larger of the two; stem `selection`.
- **Arranged** (`A` set at (200, 100), `B` at (40, 300), each `P(X)` its
  `nodePosition` there, `wX × hX` its drawing times its scale): the packing
  origin is `O = (min P(X).x, min P(X).y)`; Horizontal places `A` at `O`
  and `B` at `(O.x + wA + 32, O.y)`, and the card of `bare` is cut at `(O.x
  + box.x × s, O.y + box.y × s, …)`, where `A` is drawn, not where it is
  stated. A Matrix of 2 columns over `bare` (`A`, at (300, 50)),
  `bundle_arranged_roots` (`B`, at (10, 400)) and `with_region` (`C`, at
  (500, 700)): `A` at `O`, `B` at `(O.x + max(wA, wC) + 32, O.y)`, `C` at
  `(O.x, O.y + max(hA, hB) + 32)`, each block at its cell's top left.
- File stems (`fileStem`): letters, digits, `-`, `_` and `.` are kept,
  every other run becomes one `-`, and `-` and `.` are trimmed from both
  ends: `Op. 106 / sketch` → `Op.-106-sketch`, `Anonymous bundle` →
  `Anonymous-bundle`, `Étude Nr. 3` → `Étude-Nr.-3`, `  ..a//b..  ` →
  `a-b`, `///` and the empty text → `export`.

**What is written** (`export-output.test.ts`). The fonts are stubbed:
base64 `VA==` and `TQ==` for the SVG, and the four files the ZIP holds as
the bytes of their own names. Each output is compared with the writers'
own call on the same placed drawings and cut, so these tests prove the
choices, names and packaging, not the bytes. With `bare` alone and the
card cut above, whose derived stem is `Bare`:
- SVG: `Bare.svg`, `image/svg+xml`, text equal to `writeSvg(placed,
  {cut})`; with Embed fonts, `writeSvg(placed, {cut, fonts})`. A stem typed
  by the user (`My figure`) names the file `My-figure.svg`; a blank one
  falls back to the derived stem.
- TikZ, standalone with the fonts: `Bare.zip`, `application/zip`, its
  entries exactly `Bare.tex`, `DejaVuSans.ttf`, `NotoMusic-Regular.ttf`,
  `DejaVuSans-LICENSE`, `NotoMusic-LICENSE` in this order, the `.tex` equal
  to `writeTikz(placed, {cut, fontDirectory: "."})` and each font file
  byte for byte the stub's. Standalone without the fonts and the font
  directory `/usr/share/fonts`: `Bare.tex`, equal to `writeTikz(placed,
  {cut, fontDirectory: "/usr/share/fonts"})`. The picture alone:
  `Bare.tex`, `writeTikz(placed, {cut, standalone: false})`. A font
  directory holding `%` is not thrown: the writers' own check
  (`fontDirectoryRefusal`) is asked before writing, and the result is the
  refusal carrying its words, "the font directory "a%b" holds '%', which a
  TikZ document cannot carry"; any other failure of the writer is thrown,
  so no failure is taken for a refusal of a field that may be hidden.
- PNG: `Bare.png`, the blob the stubbed rasteriser returned, which was
  called once with `writeSvg(placed, {cut, fonts})` (fonts always
  embedded), the size `pngSize` gives for the page at the chosen scale,
  the chosen background, and the dpi of that scale, 192 at scale 2.
- Copying: a browser (Safari above all) refuses a clipboard write once the
  press asking for it has expired, and fetching the fonts and rasterising
  take longer; so the clipboard is written before anything is awaited,
  holding what is not made yet as a promise. Proven by reading the stubbed
  clipboard right after the call, before awaiting its result. The SVG and
  the TikZ copy their text with `writeText` (the text recorded), the TikZ
  of the ZIP case the `.tex` it holds; the PNG is written as one
  `ClipboardItem` of type `image/png` holding the promise of the
  rasterised blob, and the SVG with Embed fonts as one of type
  `text/plain` holding the promise of a `text/plain` blob of
  `writeSvg(placed, {cut, fonts})`. The stubbed `write` awaits each
  promise, as a browser reads them. Every failed copy ends "Export saves
  it as a file instead.": without a clipboard "This browser offers no
  clipboard here."; a refused write, `writeText` throwing "Document is not
  focused" or `write` a `DOMException` "Write permission denied.", "The
  browser refused to copy: <its message>." (its own closing point
  dropped); without `ClipboardItem` "This browser cannot copy an image."
  for the PNG and "This browser cannot copy the SVG with its fonts." for
  that SVG. A rasteriser failing makes the copy reject with its own
  `RasterError`, not the clipboard's refusal.
- **The PNG's resolution** (`withResolution`, exact bytes; the CRCs are
  zlib's, the well-known `1f15c489` of a 1 × 1 RGBA `IHDR` and `ae426082`
  of `IEND`): the signature, that `IHDR` and `IEND` at 192 dpi become the
  signature, `IHDR`, the chunk `pHYs` of 7559 pixels per metre on both axes
  (`round(192 / 0.0254)` = `round(7559.055…)`), unit 1, CRC `8fe5f165`,
  then `IEND`; a `pHYs` of 2835 (72 dpi) right after `IHDR` is replaced at
  96 dpi by one of 3780 (`round(3779.527…)`), CRC `952b0e1b`; bytes without
  the signature are refused with the `RasterError` "the browser wrote no
  PNG image.". The rasteriser writes this chunk into every PNG it makes.
- `base64Of` writes standard padded base64: `[]` → ``, `"M"` → `TQ==`,
  `"Ma"` → `TWE=`, `"Man"` → `TWFu`, and 100,000 bytes of 255 (more than one
  chunk of the encoder) → `/` repeated 133,332 times then `/w==`. The
  bundled fonts are loaded once however often they are asked for: two
  requests for the embedded fonts and the files fetch each of the two font
  URLs exactly once (`fetch` stubbed). The two licences are not fetched:
  they are imported as text (a URL of an extensionless file is a module
  request in the development server, which would parse the licence as
  script) and encoded as UTF-8, and each equals the schema package's file
  of its name (`fonts/`) byte for byte, since both files are UTF-8 without
  a byte order mark.

**The section** (`export-section.test.ts`), mounted alone in jsdom with a
recording `post` in its context and the rasteriser and the bundled fonts
replaced by stubs (jsdom decodes no image and has no canvas, so the
rasterisation itself is left to the browser). The format switch is the
shared segmented control, a radio group of role `radio` buttons SVG, PNG
and TikZ, SVG `aria-checked`; choosing PNG shows Scale,
Width, Height and Resolution (dpi), all four linked inputs, prefilled for
scale 2 from the page `page(placed, cut)` gives (`bare` alone, nothing
selected, layout's default view: `1017 × 199`, 192 dpi), with the quick
buttons 1×, 2×, 4× and the background radios, Transparent checked. Typing
1000 into Width sets the scale to `1000 / 508.5771484375` and the other
fields follow (Height `round(99.37890625 × s)` = 195, the dpi rounded to
two decimals, 188.76), while the Width field keeps the text typed; 4×
sets `2034 × 398`. Choosing SVG shows the checkbox "Embed fonts" and its
hint; TikZ the two radios, the checkbox "Include the font files (ZIP)"
checked and, once it is unchecked, the "Font directory" field. The File
name field's placeholder is the derived stem `untitled`, the extension
shown after it as text (`.svg`, `.png`, `.zip`, and `.tex` once the fonts
are not included). Export writes the file through the download and posts
nothing on success; a font directory holding `%` marks the field invalid
(`aria-invalid="true"`), describes it by the writer's message and
downloads nothing. With every block hidden Export and Copy are disabled
and the reason, "Nothing to export: every block is hidden.", is shown. A
PNG size refused (scale 100 on `bare`, `50858 × 9938`) disables Export
and shows the refusal as status text ("… browsers draw at most 32767
pixels a side."). Both status lines (`export-size`, `export-reason`) are
mounted always, `role="status"`, empty when there is nothing to say, so
a screen reader announces a change: empty on SVG, the warning "Warning:
Safari on iPhone and iPad cannot draw an image this large." at PNG scale
30 (`15257 × 2981`), the refusal at 100 with the warning empty again.
The Scale field takes any scale above 0 (`min` "0", `step` "any"; 1, 2
and 4 are no step mismatch). **Busy**: with the rasteriser held pending,
a PNG Export marks both buttons `aria-disabled="true"` but leaves them
enabled, so the focus stays on Export; a second Export and a Copy then
call the rasteriser no more (once in all); once it answers, the one file
is downloaded, both are `aria-disabled="false"` and Export still holds
the focus. **Failures** are posted as errors saying what failed, as the
package export's messages do: the rasteriser rejecting with "the browser
could not draw the SVG as an image." posts "The file was not exported:
the browser could not draw the SVG as an image." for Export and "Nothing
was copied: …" with the same words for Copy; a copy the browser cannot
make is information (ADR 0037): without a clipboard, "This browser offers
no clipboard here. Export saves it as a file instead.". The settings
object a host keeps survives a remount: PNG chosen and scale 4 stay
chosen.

## Choosing what Find found (`find.test.ts`)

`openDownTo` opens the editors to the level that shows a found group or timeline as
double-clicks would, after closing the open ones as Done, each through the canvas's one opening
(its `openEditor`, the same for a double-click and Enter). The tests stand that opening in by what
it does for these openings: the editor `editorOf` names for the target opened in the store, its
refusal posted; none of them opens a window's or a chunk's editor, the only ones the canvas chooses
a focus in. Every message posted is collected and the list is exactly empty in each case. Over the end-to-end workspace
`bundles.tle.json` (blocks Mixed `bmixed0000`, Sonata `bshared000`, Sketches `bungroup00`), with
the bundle editor of Sonata and the timeline editor of its `take_2` open: choosing the group
`group_1` of Mixed leaves exactly the bundle editor of Mixed open, and the journal gains no entry
(the Sonata editors changed nothing); choosing the timeline `score` of Mixed opens the bundle
editor of Mixed and the group editor of `group_1` (kinds `bundle`, `group`); choosing the root
`pages` of Sketches opens its bundle editor alone; choosing the child `page_1` (Page 1) of the
ungrouped root `pages` (Pages) of Sketches, which no group lists, opens the bundle editor of
Sketches, the timeline editor of `pages` and the children editor of `pages` (kinds `bundle`,
`timeline`, `children`, the last opened from the children band of `pages`, as a double-click on that
band opens it). Each answers `true`.

`chooseFound` reports an element the view cannot be centred on. Over the same workspace with
nothing open, choosing `pages` of Sketches with a host that hides Sketches (one `set` of `{hidden:
true}` on the block, accepted) when the canvas is focused, that is after the editors are open and
before the view settles: the bundle editor of Sketches is open, the selection is exactly the card
`{block: "bungroup00", id: "pages", part: ["card"]}`, the canvas's focus is asked for once, the view
is never set, and exactly one message is posted, "The view could not be centred on timeline 'Pages'
in bundle 'Sketches'." (`centringViewport` finds no node for a hidden block and answers `null`; a
`RangeError` of the element's rectangle is answered the same way).
