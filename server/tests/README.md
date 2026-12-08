# `tilie-server` test strategy

HTTP status, JSON bodies, headers, process output and exit codes are exact.
Application tests use an in-process client at the configured loopback
origin; command tests run the installed `tilie` script on a free loopback
port. Installed package metadata is the oracle for the server's and
timetoalign's versions; the `timetoshare` member is the schema version, the
version marker its bundled schema demands of a manifest (`$defs.Manifest.properties.timetoshare.const`),
since an editable install keeps the metadata of the version it was
installed at. uvicorn's own log lines are the oracle for the access log and
a graceful shutdown, and temporary directories stand in for built and
missing editors.

**Words that are timetoshare's.** A refusal worded by timetoshare (its
manifest validator, its MatchClaim table checks, its date reader) is proved
by what the server owns and what is stable: the status, the `path`, each
problem's `code`, `row` and `column`, that each problem's message is the
answer's message, and the substrings that name what is refused (the ID, the
date or the offending text). The sentence around them is timetoshare's to
rephrase, and a test that pinned it would fail on every rewording there
while no behaviour of the server changed. The words the server itself
words stay exact.

## Security and routes

| Request | Answer |
| --- | --- |
| `/api/` path without exactly `Authorization: Bearer <run token>` (missing, wrong, `Basic`, `bearer`, a doubled space, a trailing space, an unknown path) | 401 `{"detail": "missing or invalid token"}`, before routing |
| foreign `Host` (also absent, sent through raw ASGI since the test client always supplies one) | 403 `{"detail": "forbidden host"}` |
| foreign `Origin` | 403 `{"detail": "forbidden origin"}` |
| authorized `GET /api/health` | 200 `{"name": "tilie-server", "version": …, "timetoalign": …, "timetoshare": …, "files": true}`, the server's and timetoalign's installed versions and the schema version of the timetoshare imported (`SCHEMA_VERSION`, not the installed package's metadata), and `files` true, since this server serves the file routes; `"timetoshare": null` where timetoshare cannot be imported, whatever the import raises: an `ImportError`, or any other exception, proven by an import that raises `RuntimeError` |
| authorized `GET /api/openapi.json` | 404 `{"detail": "Not Found"}`; a generated document is no part of the interface |
| `GET /` without a built editor | 503 `{"detail": "app not built"}` |
| `GET /` and assets of a built editor | 200, byte for byte, `index.html` as `text/html; charset=utf-8` |

The configured host and its `localhost` alias are accepted as `Host` and as
`Origin`, and the host and origin checks hold for the editor's files as for
the API. Every answer above, success or rejection, carries exactly one
`Referrer-Policy: no-referrer` header.

**A long computation holds no other route.** The routes that compute their
answer from a posted body (measure maps, the two flow routes, the four
MatchClaim routes, the package export, the file write) run on the framework's thread pool, so that the event loop
stays free while they compute. Proved without a clock: through one client
whose requests share one event loop, a request to each of those routes is
held inside its computation (the manifest reader, or the file writer,
replaced by one that announces it was entered and then waits for a
release), and while it is held `GET /api/health` answers 200; then the held
request is released and answers. Run inside the event loop, the held
request would keep the health request from ever being read, and the test
fails at its safety timeout instead of hanging.

**pyarrow is loaded where the application is built.** Those routes import
timetoalign, and pyarrow with it, when a request needs them, on a worker
thread that ends once it is idle. A process in which pyarrow was first
imported on a thread that has since ended is ended by a segmentation fault
when another thread allocates Arrow memory (seen with pyarrow 25.0.0), so
building the application imports pyarrow on the building thread. Proved in
a fresh interpreter, since this one has long imported pyarrow: there,
pyarrow is not imported once the server's modules are, and is imported
once the application is built; then thirty requests to
`POST /api/match-claims` (TimeToShare's table fixture, whose reading
allocates Arrow memory), each through a client of its own and so on threads
that end with it, all answer 200 and the interpreter exits with status 0.
Without the import the interpreter dies of the signal within those
requests.

## Warnings in the answers

Every answer of a computing route (measure maps, both flow routes, the four
MatchClaim routes, the package export) carries the Python warnings raised
while it was computed, each `{"category": <the warning class's name>,
"message": <its text>}`, each distinct pair once, in the order first raised,
at most 20 entries, each message at most 500 characters (a longer one cut
to its first 499 and `…`), the list's compact ASCII JSON at most 4,000
bytes, the list empty when none was and always present: a JSON answer as its member `warnings`, the MatchClaim
table route as the member `warnings` of its JSON header, and the routes
answering a file (the manifest of `flows/flow-maps`, the Parquet file of
`match-claims/belief`, the zip of `packages`) in the response header
`Tilie-Warnings`, the list as JSON, the file unchanged. A refusal carries
none. Every expected JSON answer and header in the route sections above
holds `"warnings": []` unless it names a warning.

- **Repeats collapse, the list is bounded.** A measure-map request whose
  expansion raises `UserWarning("again")` 1,000 times from one line answers
  exactly one entry, `{"category": "UserWarning", "message": "again"}`: a
  library warning once per measure would otherwise put hundreds of equal
  entries into one answer, and on the file routes into one response header,
  which a proxy or the browser refuses. A request whose input reader (as in
  "Every computing route records") first raises 30 distinct warnings,
  `UserWarning("w0")` to `UserWarning("w29")`, answers exactly 20 entries:
  `w0` to `w18` in that order, then `{"category": "UserWarning",
  "message": "… and 11 more warnings"}`, the 11 being `w19` to `w29`, left
  out of the answer and handed, each once and in that order, to the display
  the server replaced (observed by replacing that display), so none is
  lost. This is asserted for one route of each carrier, measure maps (JSON
  member), the MatchClaim table (its header's member) and
  `flows/flow-maps` (`Tilie-Warnings`), each answering no warning of its
  own: the bound is applied where the answer is made, the same for all.
  With repeats interleaved (`a`, `b`, `a`, `c`, `b`) the entries are `a`,
  `b`, `c`: the order of first raising.
- **Long messages are cut, and the header stays below its bound.** A
  request whose input reader first raises 10 distinct warnings, each
  `UserWarning(f"{i}" + "x" * 600)` for `i` from 0 to 9, answers exactly 8
  entries: for `i` from 0 to 6 the message's first 499 characters and `…`
  (500 characters), then `"… and 3 more warnings"`. The arithmetic: in
  compact ASCII JSON a cut entry is 39 bytes of frame and 499 + 6 of
  message (`…` is `\u2026`), 544 bytes; the count entry 65; with brackets
  and commas `k` cut entries and the count take 67 + 545 `k` bytes, at most
  4,000 for `k` = 7 (3,882 bytes), not for 8. The three left out (`7`,
  `8`, `9`, their messages whole) reach the replaced display. Asserted for
  measure maps (JSON member) and `match-claims/belief` (`Tilie-Warnings`,
  whose value is checked to parse and to be 3,882 bytes): the per-message
  and byte bounds are applied where the answer is made, so every carrier
  gives the same list.

- **Every computing route records.** For each route the client calls, its
  recorded request (the recording script's) is sent once as it is and once
  with the function the route reads its input through (the manifest reader,
  for the package export the header reader) replaced by one that raises
  `UserWarning("read once")` twice from one line of code and
  `RuntimeWarning("read twice")` once, then reads as before; that request
  is sent twice. Each of the two answers' warnings is exactly `read once`
  then `read twice`, each once (repeats collapse, below), followed by the
  first answer's; the rest of the answer is the first answer's. The second
  warned request answering the same as the first proves that a warning
  raised before from the same place, in an earlier request, is not
  swallowed.
- **Two requests at once keep their own.** Two measure-map requests run at
  the same time on one client, each through an expansion replaced by one
  that raises a warning naming the request (`UserWarning("a")` for one,
  `RuntimeWarning("b")` for the other), waits until the other request has
  raised its own, and raises it again. Each answer's warnings are exactly
  its own, once, `[a]` and `[b]`: interleaved in time, recorded apart.
  Without a per-request record one answer would hold both or none.
- **A refusal carries none, and loses none.** A measure-map request whose
  expansion warns (`UserWarning("before the refusal")`) and then is refused
  answers exactly the refusal's body, without `warnings`, and without the
  header. The warning is handed, once, to the display the server replaced
  (observed by replacing that display), so it still reaches the server's
  standard error. The same holds for an expansion that warns
  (`UserWarning("before the failure")`) and then raises `KeyError("x")`:
  the answer is the 500 of an unexpected failure, and the warning reaches
  the replaced display once. When the computation succeeds and encoding
  its answer raises (`answered` called directly, its computation warning
  `UserWarning("before the encoding")`, its `respond` raising
  `RuntimeError`), the `RuntimeError` goes on and the warning reaches the
  replaced display once.
- **The recorder comes back.** A `warnings.catch_warnings` block ending
  after another one begun later puts back a display that is not the
  server's for good. With `warnings.showwarning` replaced after the
  application is built (a stand-in for that), a measure-map request whose
  expansion raises `UserWarning("recorded again")` answers it in its
  `warnings`, the stand-in is handed nothing, and the server's recorder is
  in place afterwards: each request puts it back before it computes.
- **Outside a request a warning is displayed as before.** The display the
  server installs hands a warning raised outside any request to the display
  it replaced, and a warning inside one to that request's list alone.
- **The library's own warnings arrive.** A MatchClaim table file whose
  schema metadata states a provenance for all its rows (an earlier format)
  is answered with timetoalign's one `UserWarning` saying it is not read, by
  the table route and the provenance route (MatchClaims section); its
  words are timetoalign's, so the category and the substrings naming the
  key and "it is not read" are asserted.
- **The description.** The application's generated OpenAPI description
  names, for every JSON computing route, a `200` answer whose object
  requires `warnings` with the schema above, for every file route the
  `Tilie-Warnings` header, and for the MatchClaim table route a `200`
  answer whose description names the header's member `warnings`.

## Unexpected failures and missing packages

- **No bare 500.** A route whose computation raises an exception it does
  not expect (the measure-map expansion replaced by one raising
  `KeyError("x")`, then one raising `RuntimeError()`) answers 500 with
  exactly `{"detail": {"path": [], "message": "the server failed: KeyError:
  'x'"}}`, and `... RuntimeError"` for the exception without text: the
  refusal's form, which the client reads. No traceback is in the body; it
  is logged once at level ERROR on the logger `tilie_server`, with the
  exception attached. The answer carries `Referrer-Policy: no-referrer`
  like every other.
- **A public server names the class alone.** A public app (the public
  settings of "Public mode") whose measure-map expansion raises
  `OSError("cannot write /srv/tilie/tmp/tilie-table-x/0.parquet")` answers
  500 with exactly `{"detail": {"path": [], "message": "the server failed:
  OSError"}}`: an anonymous client never learns a path of the server's
  disk, which an `OSError` in a temporary folder names. The log record at
  level ERROR on `tilie_server` holds the full text, path included, so the
  operator still reads it. The local control above keeps the text.
- **A missing package is named, never a second failure.** With the
  installed metadata reporting no `timetoalign`, `GET /api/health` answers
  200 with `"timetoalign": null`. With the import of timetoalign's measure
  maps failing as well (the module made unimportable, so the import raises
  `ImportError`), `POST /api/measure-maps` answers 501 with exactly
  `{"detail": {"path": [], "message": "timetoalign is not installed, so the
  server cannot expand measure maps"}}` (the installed version where there
  is one, as each route section says): the route reports the missing
  package instead of failing a second time on its version. The package
  export names the package alone too, never the import's text, which can
  hold a path of the server's disk: with `timetoshare.tables` made
  unimportable, `POST /api/packages` (`test_packages.py`) answers 501 with
  exactly `{"detail": {"path": [], "message": "the installed timetoshare
  <version> cannot compose packages"}}`, the version the installed metadata
  reports.
- **A broken library does not stop the server.** A library module that
  raises `RuntimeError` on import (one of the modules the server imports
  before its first request, replaced by one raising
  `RuntimeError("broken")`) does not stop the application from being built
  (`test_app.py`): the failure is logged once at level ERROR on the logger
  `tilie_server`, with its traceback, naming the module, and
  `GET /api/health` answers 200. The module is left to its route's guard.
- **The description.** Every `/api/` route of the generated OpenAPI description
  names the `500` answer with that body's schema.

## Public mode

`tilie --public-host <host>` (the option repeatable) serves the editor to
anyone who reaches the host: no token, no file routes, a bounded request
body, and the host and origin checks kept against the given host names in
place of the loopback address. The application is proved in process
(`test_public.py`), with the two public hosts `tilie.example.org` and
`localhost:8000` and the settings a public run uses (`ServerSettings` with
those `public_hosts`, no token, `files` false), and a body limit of 8 bytes
in place of the real one, so that no test allocates 16 MiB. Where a local
app answers a request otherwise, the case sends the same request to a
local-mode app as its control, so that a case cannot pass because the
request never reached what it tests: the token cases (a local app answers
401), the given hosts and their origins (a local app answers 403 to each),
the loopback host `127.0.0.1:8000` and its origin (a local app on port 8000
answers 200 to both), the file requests (200), the unserved methods (405),
the body limit (the 9 bytes reach the route), the table bounds (the tables
reach the route) and the gate of computations (both enter at once). A
request both kinds of app refuse alike (`evil.example`, `null`, a host
with a port appended) has no control: its answer does not depend on the
mode.

**Settings.** `ServerSettings` refuses to be built without a token while it
serves the file routes (`token=None` with `files` true): `ValueError` with
exactly `file routes need a token`, since that combination would hand the
root's files to anyone who reaches the server. A public run's settings
(no token, `files` false) and a local run's (a token, `files` true) are
built as before.

**No token.** `GET /api/health` without any `Authorization` header, with
`Authorization: Bearer ` (the empty token the editor's page sends where no
token was handed to it) and with `Authorization: Bearer wrong` answers 200
with the installation's health and `"files": false` (a local app answers
each 401). The other
members are the local answer's, so a host reading `files` learns from the
one answer which file access the editor has.

**Hosts.** The `Host` header must equal one of the given hosts as given,
character for character:

| `Host` | Answer |
| --- | --- |
| `tilie.example.org`, `localhost:8000` | 200 |
| `127.0.0.1:8000` (the loopback origin a local run answers to), `tilie.example.org:443` (a given host with a port appended), `localhost`, `evil.example` | 403 `{"detail": "forbidden host"}` |
| none (raw ASGI, as for the local guard) | 403 `{"detail": "forbidden host"}` |

The controls: a local app (port 8765) answers 403 `forbidden host` to
`tilie.example.org` and to `localhost:8000`, and a local app on port 8000
answers 200 to `127.0.0.1:8000`.

**Origins.** An `Origin`, when sent, must be `https://<host>` or
`http://<host>` for a given host: the four origins `https://tilie.example.org`,
`http://tilie.example.org`, `https://localhost:8000` and
`http://localhost:8000` answer 200; `https://evil.example`,
`http://127.0.0.1:8000`, `https://tilie.example.org:443` and `null` answer
403 `{"detail": "forbidden origin"}`. The controls: a local app (port
8765) answers 403 `forbidden origin` to each of the four accepted origins,
and a local app on port 8000 answers 200 to `http://127.0.0.1:8000`. The
settings state the same sets:
`allowed_hosts()` is exactly the two hosts, `allowed_origins()` exactly the
four origins; in local mode `allowed_origins()` is `http://` before each
allowed host (`http://127.0.0.1:8765` and `http://localhost:8765` for the
test's port), the origins the guard accepted before it took them from the
settings.

**No files.** A root holding `a.yaml` (`x: 1`) is given, so a routed file
request would answer 200, as the local control does for `GET
/api/folders?path=` and `GET /api/files?path=a.yaml`. In public mode `GET
/api/folders?path=`, `GET /api/files?path=a.yaml` and `PUT
/api/files?path=b.tle.json` (body `{}`) answer 404 `{"detail": "Not
Found"}`, without a built editor and with one, and `b.tle.json` is never
written. With a built editor mounted at `/`, a `PUT` to a path the editor's
files do not hold would be the mount's 405 `Method Not Allowed`; in public
mode every `/api/` path that no route serves answers 404 `{"detail": "Not
Found"}` for each of the seven methods GET, HEAD, POST, PUT, PATCH, DELETE
and OPTIONS, so the API never falls through to the editor's files. A
method outside the seven (`TRACE`, or one made up) is no method of any
`/api/` route and answers 405 `{"detail": "Method Not Allowed"}`, as the
framework answers a path no route serves with that method; it does not
reach the editor's files either. The answers, with and without a built
editor:

| Request | Public | Local (with the token) |
| --- | --- | --- |
| `PUT /api/files?path=b.tle.json` (above) | 404 `{"detail": "Not Found"}` | (the file route) |
| `POST /api/health`, `OPTIONS /api/health` | 404 `{"detail": "Not Found"}` | 405 `{"detail": "Method Not Allowed"}` |
| `DELETE /api/x` | 404 `{"detail": "Not Found"}` | 404 `{"detail": "Not Found"}` without a built editor, the mount's 405 `{"detail": "Method Not Allowed"}` with one |
| `TRACE /api/x` | 405 `{"detail": "Method Not Allowed"}` | 404 `{"detail": "Not Found"}` without a built editor, 405 as public with one |

**WebSockets.** The server has no WebSocket route, and the guard checks a
handshake as it checks a request, closing a refused one with code 1008
before accepting it. Through the test client, with `Host` sent explicitly
(the client otherwise sends `testserver`), a handshake to `/ws` and to
`/api/ws` with a foreign `Host` (`evil.example`) or a foreign `Origin`
(`https://evil.example`) is closed with 1008; with the given host
`tilie.example.org`, with and without its origin, it passes the guard and
reaches the routing, which finds no route and closes it with 1000, with and
without a built editor. A local app closes the handshake with the given
host with 1008 (`forbidden host`), the control.

**Body limit.** A request body longer than the limit is refused with 413
before the route runs. The route proving it is `POST /api/measure-maps`,
its manifest reader replaced by one that records the body it is given and
refuses it (422 `{"detail": {"path": [], "message": "seen"}}`), so the
record shows whether the route ran and with which bytes. The message names
the limit: `body larger than <n> MiB` when the limit is a whole number of
MiB (so the real limit, `16 * 1024 * 1024`, gives exactly `body larger
than 16 MiB`), else `body larger than <n> bytes` (`1 byte` for one); the
test limit of 8 gives `body larger than 8 bytes`, and the rule itself is
pinned for 16 MiB, 1 MiB, 8 bytes and 1 byte.

| Request (limit 8) | Answer | Route |
| --- | --- | --- |
| 9 bytes with `Content-Length: 9` | 413 `{"detail": "body larger than 8 bytes"}` | not run |
| `Content-Length: 9` through raw ASGI, whose `receive` records every call | 413 as above | not run, and `receive` never called: the length alone refuses |
| 9 bytes sent chunked by the test client (no `Content-Length`) | 413 as above | not run |
| three chunks of 4 bytes through raw ASGI, no `Content-Length` | 413 as above, once the third chunk passes 8 | not run |
| exactly 8 bytes, with `Content-Length` and as two chunks of 4 | 422 `seen` | run once, with exactly those 8 bytes |
| `Content-Length: 4` and three chunks of 4 bytes through raw ASGI (a length smaller than the body) | 413 as above, once the third chunk passes 8 | not run |
| `Content-Length: 4` and two chunks of 4 bytes through raw ASGI | 422 `seen` | run once, with the 8 bytes received |
| an empty `GET /api/health` | 200 | |

The counted bytes decide, never the header: a `Content-Length` over the
limit only refuses early, and one smaller than the body sent neither
shortens nor admits it, so no more than the limit reaches the route.
(Over a real connection uvicorn's HTTP parser reads exactly the declared
length as the body; the raw ASGI cases prove the server keeps the limit
even where an ASGI server would pass more.) A local app takes the 9 bytes
to the route (the middleware is not added without a limit). The CLI sets the real limit: the settings a public
command line builds carry `body_limit` exactly `16 * 1024 * 1024` (below).

**Table bounds.** The body limit bounds the bytes received, not what a
Parquet file decodes to: a column of zeros, or one long string repeated,
compresses a thousandfold and more. So a public server also bounds a posted
MatchClaim table by its rows and by its size uncompressed, on each of the
four routes that read one (`POST /api/match-claims`, `…/events`,
`…/provenance` and `…/belief`), all of which read the table through one
function. Two measures are taken against the bounds:

1. **The footer, before any row is decoded.** The rows are the larger of
   the file's row count and the sum of its row groups' row counts (a reader
   follows the row groups', so a file whose file-level count says fewer is
   caught); the size is the sum of the row groups' `total_byte_size`.
2. **The decoded table, batch by batch.** The footer is the sender's
   statement, and even an honest one measures the encoded pages: a string
   repeated through dictionary encoding is stated once, however many rows
   repeat it. So the table is decoded in batches of 1,024 rows, the bytes
   of each batch's Arrow buffers are added up, and the read stops at the
   batch that passes the size bound, decoding no further batch.

A table within both bounds answers exactly as on a local server. The
refusal is 413 in the routes' own form, `{"detail": {"path": [], "message":
…}}`, at the path of their other table refusals (`[]`), worded from the
bounds: `table of more than <n> rows` (`n` with a comma between thousands,
`1 row` for one) and `table larger than <size> uncompressed` (`<size>` named
as the body limit names its limit: `<n> MiB` for a whole number of MiB,
else `<n> bytes`, `1 byte` for one, `n` with a comma between thousands in
both). The public bounds give exactly `table
of more than 1,000,000 rows` and `table larger than 128 MiB uncompressed`;
the rule is pinned for those and for 1 row, 1,234 rows, 1,234 bytes, 8 bytes
and 1 byte, and the body limit's message names 1,234 bytes alike (`body
larger than 1,234 bytes`).
A local server has neither bound and reads the table as it always did.

The cases post TimeToShare's MatchClaim table fixture (20 rows) and its
manifest, the table written by pyarrow in the test, with small bounds
injected into the settings. The facts the cases rest on are read from the
file by pyarrow in the test and asserted as preconditions, so each case
shows which measure refuses: the footer's size and rows from its metadata,
and the decoded size as the buffers of the whole table read at once, which
for a table of at most 1,024 rows is the one batch. "Not decoded" is proved
by replacing pyarrow's batch reader and its whole-table reader with ones
that fail the test when called.

| Table | Bounds | Answer |
| --- | --- | --- |
| the fixture | 20 rows, the decoded size | 200, byte for byte the local answer, on each of the four routes (the events and provenance of `claim_1`, the belief `claim_6`, `false`) |
| the fixture | 19 rows | 413 `table of more than 19 rows`, on each of the four routes; not decoded |
| the fixture, its footer's file-level row count rewritten from 20 to 19 in the test (its row group still says 20) | 19 rows | 413 `table of more than 19 rows`; not decoded |
| the fixture | the decoded size less one (the footer states less) | 413 `table larger than <n> bytes uncompressed` (`n` that bound), by the decoded count |
| the fixture with a column `note` of 100,000 `a` per row, plain encoding, zstd: the file under 16 KiB, its footer stating more than 1 MiB | 1 MiB | 413 `table larger than 1 MiB uncompressed`; not decoded |
| the same column dictionary-encoded: the footer states under 1 MiB, the decoded table holds more | 1 MiB | 413 `table larger than 1 MiB uncompressed`, by the decoded count |
| one column of 5,000 strings of 100 `a`, dictionary-encoded | 150,000 bytes | 413 `table larger than 150,000 bytes uncompressed` once the second batch is decoded: each batch of 1,024 rows holds 1,024 × 100 bytes of text and 1,025 four-byte offsets, 106,500 bytes, so the sum passes the bound at the second (213,000); the batch reader yields 2 of the file's 5 batches |

**A table of several files** is bounded as a whole: its rows and its
sizes are summed over its files, the footers first, then every file's
batches in one count. The fixture split in two files by rows, `F[0:9]` and
`F[9:20]` (as in "MatchClaims", "A folder"), each file's facts read by
pyarrow in the test:

| Bounds | Answer |
| --- | --- |
| 20 rows, and the larger of the two files' summed footer sizes and summed decoded sizes (for files this small the footers state more than the decoded tables hold) | 200, byte for byte the local answer to the same two files |
| 19 rows (9 in the first file, 11 in the second) | 413 `table of more than 19 rows`; not decoded |
| 1 MiB, the two files being the fixture with the dictionary-encoded `note` column above split in two of 10 rows each, `F[0:10]` and `F[10:20]` (11 rows of the column hold more than 1 MiB): the footers' sum states under 1 MiB, each file's decoded table holds under 1 MiB, both together more | 413 `table larger than 1 MiB uncompressed`, by the decoded count of both files |

Each of these tables reaches the route on a local app: the fixture's
answers 200, the fixture with a `note` column answers 200 with the
fixture's own answer (a column the table type does not declare changes
nothing), and the table of one column reaches the table checks, which
refuse it with 422 at `[]`.

What the two measures leave open: one batch is decoded before it is
counted, so a single batch can pass the bound by its own size, at most
1,024 rows times the longest value in it. A value's length is bounded only
by the page that holds it, whose decoded size the page's own header states
(up to 2 GiB) and which pyarrow decodes without exposing that header first;
dictionary and `DELTA_BYTE_ARRAY` encoding repeat one such value in every
row at the cost of a few bytes each. No test can bound that without a
reader of page headers, which the server does not have.

**Computations and connections.** A public run lets at most two posted-body
computations run at once (measure maps, the two flow routes and the four
MatchClaim routes; the file write is not served there); further ones wait their turn, they are
not refused, and they wait on the event loop, holding no worker thread.
`GET /api/health`, the 404 of an unserved `/api/` path and the editor's
files never wait: only the routes taking a posted body pass the gate. A
local app has no gate. Proved without a clock, through one client whose
requests share one event loop, on a public app whose gate admits one
computation and a built editor:

- `POST /api/measure-maps`, its manifest reader replaced by one that
  records `enter`, waits for a release and records `leave`, is sent twice.
  The app's gate is observed by a wrapper that records, for each
  computation arriving at it, whether the gate was full, and signals the
  arrival. Once the first request has entered and the second has arrived,
  the arrivals are exactly `[not full, full]` and the record is exactly
  `[enter]`: the second waits at the gate, not on its way to it.
- While it waits, `GET /api/health` answers 200, `GET /api/nothing` 404
  `{"detail": "Not Found"}` and `GET /` 200 with the editor's
  `index.html`.
- Released, the record is exactly `[enter, leave, enter, leave]`: the
  second entered only after the first had left. Both answer 422
  `{"detail": {"path": [], "message": "held"}}`.

As the control, a local app takes the same two requests into the reader at
once: both have entered before either is released. A gate admitting more
than one would fail the arrivals (`[not full, not full]`), and none would
fail at the safety timeout waiting for the second arrival.

The number of connections a public run serves at once is uvicorn's
`limit_concurrency`, beyond which uvicorn answers 503 itself (uvicorn's
behaviour, not tested here): the uvicorn configuration the command builds
from public settings carries `limit_concurrency` exactly 32, from local
settings none.

**Referrer policy.** The 403 (host and origin), the 404 of a file route and
the 413 each carry exactly one `Referrer-Policy: no-referrer` header.

**The command.** `--public-host` together with `--check`, `--root`,
`--no-browser` or a `PATH` is refused by the option parser: exit code 2,
nothing on stdout, and stderr ending in `tilie: error: argument <option>:
not allowed with argument --public-host` (argparse's own wording for
options that exclude each other), naming both, `PATH` by that name. An empty `--public-host ""`
is refused the same way, `argument --public-host: a host name is not
empty`, since an empty name would admit a request with an empty `Host`
header. The settings a command line builds are compared whole: `tilie
--public-host tilie.example.org --public-host localhost:8000 --port 8001`
builds `ServerSettings(host="0.0.0.0", port=8001, token=None, static_dir=None,
root=<home folder>, public_hosts=("tilie.example.org", "localhost:8000"),
files=False, body_limit=16 * 1024 * 1024, table_rows=1_000_000,
table_bytes=128 * 1024 * 1024, computations=2, connections=32)`, the
numbers written out in the test, so that the constants they come from are
pinned too; without `--public-host` the settings are the local ones
(`127.0.0.1`, a token of 43 URL-safe characters, no public hosts, `files`
true, no body limit, no table bounds, no limit of computations or
connections). The notice line
for those two hosts is exactly `tilie: public mode on port 8001, answering
as tilie.example.org, localhost:8000; no token, no file access`.

Started as a process with `--public-host localhost:<p> --port <p>` (a free
port) and a built editor, the command prints that line for its one host on
stderr once uvicorn listens; then `GET /api/health` with `Host:
localhost:<p>` and no `Authorization` answers 200, its `files` false;
SIGTERM ends it with exit code 0 and stderr exactly uvicorn's startup lines,
`Uvicorn running on http://0.0.0.0:<p>` among them (the address bound),
the notice line, and uvicorn's graceful-shutdown lines; stdout holds only
the access line of the health request, no URL. **No browser opens**: the
`BROWSER` variable names a command that writes the URL it is given into a
marker file; the public run leaves no marker, and as the control the local
command started with the same variable and without `--no-browser` writes
its printed URL into the marker. The marker is looked for once the public
process has ended; an opener started at the notice line would have run
while the test's health request and the shutdown took place.

## Measure maps

`POST /api/measure-maps` takes the text of a manifest file in any of its
serializations (canonical YAML, as the editor posts it, pretty JSON or RFC
8785 JSON), read by timetoshare's `loads`, and answers, for each entry of
its `measure_maps` in the manifest's order, the entry's ID and its rows
expanded by timetoalign (`MeasureMap.expand_rows`): every measure the
compressed rows imply, with every member of its decompressed form. What
proves the route is the expansion read off the Measure Map standard by
hand, not the library's output: a compressed map is short enough to expand
on paper, and an answer equal to that expansion cannot be a restatement of
the code. The library's own expansion of the same rows is checked as well,
to show the route adds or drops nothing beyond the stated serialization.

The answer's form is fixed: `{"measure_maps": [{"id", "rows"}]}`; each row
holds `ID`, `count`, `qstamp`, `number`, `name`, `time_signature`,
`nominal_length`, `actual_length`, `start_repeat`, `end_repeat`, `next`,
`volta` and `offset_within_measure`, in that order. The four quarter-note
values (`qstamp`, the two lengths, `offset_within_measure`) are Fraction
pairs `[numerator, denominator]`, `null` where the map gives none; `next`
lists the successors' counts. `offset_within_measure` is `null` where a row
states no offset and its pair where it states one, a stated 0 answering
`[0, 1]`: the two are different statements, and the answer keeps them apart.
A row leaving the key out keeps its predecessor's stated 0 (the measure map's
default row repeats the row before it), so it answers `[0, 1]` too; a row
writing `offset_within_measure: null` states no offset and answers `null`. A row's keys outside the row form are kept by
the expansion and left out of the answer: they are no member of a measure.

**IDs.** A manifest file writes every ID as `#id`; the answer is the
editor's own interface, no manifest file, and names each map by its bare
ID, the one the editor matches a measure view's `measure_map` against. The
whole manifest is read into bare IDs (timetoshare's `with_bare_ids`), so a
file whose IDs are not in the file form is refused at the first such ID,
with timetoshare's path and message, before any map is expanded.

| Manifest | Answer |
| --- | --- |
| TimeToShare 0.2.0's fixture `groups/group_measure_map.minimal.yaml`, copied byte for byte into `data/` and posted as it is, canonical YAML in the minimal form with `#` IDs, as the editor posts a manifest (rows count 1 and count 4, both 4/4 and four quarters long, row 1 naming `next` `["2"]`, row 4 stating qstamp 12; the map's ID `"#measuremap_1"`) | 200, one map `measuremap_1` (bare) with four rows, compared whole with `data/group_measure_map.answer.json`: counts and numbers 1 to 4, IDs and names `"1"` to `"4"`, qstamps `[0, 1]`, `[4, 1]`, `[8, 1]`, `[12, 1]`, both lengths `[4, 1]`, `next` `[2]`, `[3]`, `[4]`, `[]`, `volta` `null`, `offset_within_measure` `null` (the fixture states no offset), no repeats |
| two rows of 3/4 in a map `"#bars"`: count 1 with `actual_length` 0.5 and `offset_within_measure` 2.5 (floats), count 2 with `volta` 1 and an unknown key `"extra"`; posted once as pretty JSON and once as canonical YAML | 200, both alike: one map `bars` of two rows: row 1 qstamp `[0, 1]`, number 0 and name `"0"` (a first row shorter than its nominal length is the anacrusis), lengths `[3, 1]` and `[1, 2]`, offset `[5, 2]` (each float read as its exact binary value), `next` `[2]`; row 2 qstamp `[1, 2]`, number and name 2, lengths `[3, 1]`, `next` `[]`, `volta` 1, offset `null` (it states none); no `"extra"` |
| three rows of 4/4 in a map `"#bars"`, each four quarters long: count 1 with `volta` `[1, 3]`, count 2 with `volta` `[1]`, count 3 with `volta` `[3, 1]`; posted once as pretty JSON and once as canonical YAML | 200, both alike: the three rows' `volta` as written, `[1, 3]`, `[1]` (a list, not `1`) and `[3, 1]` (not sorted); qstamps `[0, 1]`, `[4, 1]`, `[8, 1]` |
| a map `"#measuremap_1"` of three 9/8 rows written as a score importer writes them, each stating its own `ID` (`qhghzyb`, `t1ajik95`, `l1lqnom3`), `count` and `number` 1 to 3, `name` `"1"` to `"3"`, qstamps `[0, 1]`, `[9, 2]`, `[9, 1]`, both lengths `[9, 2]`, no repeats, `next` naming the following row's `ID` (`["t1ajik95"]`, `["l1lqnom3"]`, `[]`), read by a quarters timeline's `MeasureRecordMap` with `target_unit: null`; posted as canonical YAML under the editor's `Content-Type: application/json` | 200, one map `measuremap_1` of three rows: each row's `ID`, count, number, name, qstamp, lengths and time signature as written, `next` the following row's count (`[2]`, `[3]`, `[]`), `volta` `null`, `offset_within_measure` `null` (none stated) |
| two rows of 4/4 in a map `"#bars"`, each four quarters long: count 1 stating `offset_within_measure` 0, count 2 leaving the key out; posted once as pretty JSON and once as canonical YAML | 200, both alike: offsets `[0, 1]` and `[0, 1]`, the second row keeping the stated 0 of the row before it |
| the same two rows, count 2 writing `offset_within_measure: null`; posted once as pretty JSON and once as canonical YAML | 200, both alike: offsets `[0, 1]` and `null`, a stated 0 never read as an absent offset nor the reverse |
| no `measure_maps`, or an empty list | 200 `{"measure_maps": []}` |
| a body that is no UTF-8 (the byte `0xff`) | 422 `{"detail": {"path": [], "message": "the body is not UTF-8 text"}}` |
| a body neither serialization reads (`{not json`) | 422 at path `[]`; the server's words `the body is neither JSON nor YAML: ` exact, then timetoshare's message, of which `line 1, column 2` is asserted |
| a body that is no object (the JSON list `[]`, the YAML list `- 1`) | 422 `{"detail": {"path": [], "message": "the body is not an object"}}` |
| `measure_maps` that is no list (an object) | 422 `{"detail": {"path": ["measure_maps"], "message": "measure_maps is not a list"}}` |
| a map whose ID is bare (`"bars"`) | 422 at path `["measure_maps", 0, "id"]`, timetoshare's words, of which `'bars'` and `'#'` are asserted |
| the fixture with a second entry `"#broken"` whose rows state count 2, then count 1 | 422 at path `["measure_maps", 1]`, the library's words, of which `count 1`, `does not increase` and `count 2` are asserted, nothing for the valid first entry |
| without the bearer token | 401 `{"detail": "missing or invalid token"}`, as every `/api/` path |

The route reads nothing of the manifest but `measure_maps`; checking the
rest of a manifest is the editor's, which sends only manifests it holds. It
keeps nothing between requests: the editor asks once per version of a
manifest, and two requests with one manifest answer the same.

**A timetoalign without the expansion.** The expansion is in timetoalign's
`timetoalign.timelines.structure`, which a released timetoalign may lack;
the server is still started then, and only this route says so. With that
module made unimportable, the server's modules import and the app is built
anew from them: `GET /api/health` still answers 200 with its four
versions, and every authorized `POST /api/measure-maps`, whatever its body,
answers 501 `{"detail": {"path": [], "message": "the installed timetoalign
<version> cannot expand measure maps"}}`, the version being the installed
package's. The table's other cases are never skipped: they run against
the timetoalign the server is locked to, and a timetoalign without the
expansion fails them.

**A timetoshare without the manifest reader.** The route reads the body
through timetoshare's `loads` and `with_bare_ids`, which timetoshare 0.2.0
holds and timetoalign brings in (the server requires timetoshare only
through timetoalign); a released timetoshare may lack them, and the server
is still started then. With `timetoshare` made unimportable, the app built
anew answers `GET /api/health` 200, its `timetoshare` `null`, and every authorized `POST
/api/measure-maps`, whatever its body, 501 `{"detail": {"path": [],
"message": "the installed timetoshare <version> cannot read manifest
files"}}`, the version being the installed package's; when no timetoshare
is installed at all, the message is `timetoshare is not installed, so the
server cannot read manifest files`.

## Flows

`POST /api/flows` answers the flows of one timeline of a posted manifest:
its flow control played by timetoalign (`play` and `atomic_sections` of
`timetoalign.timelines.flow.engine`). `POST /api/flows/flow-maps` answers
the manifest with that timeline's atomic sections written as Regions and
its computed FlowMaps written (timetoalign's
`Timeline.create_flow_maps_from_flow_control`). Neither stores anything:
two requests with one body answer the same bytes.

Both bodies are the parameters behind their length, as the MatchClaim
provenance routes take them (a little-endian 32-bit length, then a JSON
object), then the manifest file's text to the end of the body, in any
serialization. The parameters: `timeline`, the bare ID of a timeline of the
manifest at any depth, required; `believer`, an actor, and `beliefs`,
the belief states read for it, both optional, `beliefs` only with
`believer` (an element is read when the believer's state in it,
`undecided` where they hold no belief, is one of `beliefs`, every state
but `false` without them; without a believer the elements no actor
rejects; the editor sends its user and the states its belief filter
derives); for `POST /api/flows` alone, `convention`, one of
`default`, `single` and `printed`, optional (all three without it); and,
for `POST /api/flows/flow-maps` alone, `actor`, who asks, and `date`, the
day (`YYYY-MM-DD`), both optional: the actor whose belief `false`, on that
day, rejects an atomic section written before that is none any more.

**The oracle** is not the library's output: TimeToShare states, for ten
of its `flow/` manifest fixtures, the flows expected of them
(`fixtures/flows/0.2.0/<name>.yaml`), each derived by hand in the trace
beside it (`<name>.md`) from the format's rules alone. An expected-flows
file names its manifest fixture and timeline and holds the atomic sections
(`name`, `start`, `end`), and per convention the `runs` (`[start, end]`
pairs, one for each stretch played up to a jump, a break or the end), the
`sections` (the atomic sections the runs cover, in the order played) and
the `findings` (`kind`, `coordinate`, the `end` of a stretch never played
and, where one is stated, the `cause`: `single_playback` for a stretch the
`single` flow leaves out that the `default` flow plays). The answer takes
that form:

```
{"timeline": <bare ID>, "number_type": "int" | "float" | "fraction",
 "atomic_sections": [{"name", "start", "end"}],
 "conventions": {"default": {"runs", "sections", "findings"},
                 "single": {"runs", "sections", "findings"},
                 "printed": {"runs", "sections", "findings"}}}
```

Every value on the axis (a section's `start` and `end`, a run's two ends, a
finding's `coordinate` and `end`) is spelled as a manifest spells a value
on that timeline's own axis: an integer, a number or a `[numerator,
denominator]` pair, as `number_type`, the timeline's, says. The answer
differs from a file in three places, each compared by its rule. It names no
manifest. Its runs are the library's, in which stretches played one after
the other without a jump between them are one run; a file's runs are
compared after joining each run to the one before where it begins at that
one's end, and the `sections` lists, which do not depend on the joining,
are compared as they are. A finding holds, beside the file's `kind`,
`coordinate`, `end` and `cause`, its `message` (the library's sentence).
Every convention has its findings; `printed` plays the whole axis and
finds nothing.

**Every expected-flows file.** For each of the ten files (`da_capo_al_fine`,
`dal_segno_al_coda`, `loop`, `ossia`, `repairs`, `repeat_end_and_dal_segno`,
`sections`, `sonata_exposition`, `virtual_cards`, `volta_passes`; the test fails when the
folder holds another list), the manifest fixture it names is posted with
its timeline and no convention, once in the minimal form and once in the
complete form, both canonical YAML as they lie in the format's package.
Each answers 200 with: `timeline` the file's; `number_type` the type the
file spells its values in (`float` for `loop`, `fraction` for the others);
`atomic_sections` the file's, value for value and kind for kind (a float
is no integer); `conventions` exactly `default`, `single` and `printed`,
each with the file's `sections`, the file's `runs` joined and the file's
findings, in order, each but its `message` (`kind`, `coordinate`, `end`
and `cause` where stated: `sonata_exposition` and `volta_passes` state
`single_playback` under `single`). Kinds
are compared too: `[0, 1]` is not `0`, and `0.0` is not `0`.

**Findings whole.** `ossia`'s `default` findings are written out: `undetermined_target` at `[4, 1]` (the message names
`'jump_1'`), `flow_ends_at_break` at `[16, 1]` (the message names
`'break_1'`), `never_played` at `[16, 1]` with `end` `[24, 1]`, the
timeline's length (the message names `[16, 24)`); only the last has an
`end`. The sentences are timetoalign's, so the substrings alone are
asserted.

**One convention.** `ossia` asked with `convention` `default`, `single`
and `printed` in turn answers `conventions` with that one member, equal to
the same member of the answer to all three; sections and the rest are
unchanged.

**Other axes, other timelines.**

| Request | Answer |
| --- | --- |
| a timeline `take` of 100 samples whose one jump at 60 goes back to the start once (`repeat_count` 1, no place), derived by hand: the flow plays to 60, goes back, plays to 100; posted as canonical YAML, as pretty JSON and as RFC 8785 JSON | 200: `number_type` `int`; sections A `0` to `60`, B `60` to `100`, every value a JSON integer; `default` runs `[[0, 60], [0, 100]]`, sections A, A, B, no finding; `single` and `printed` one run `[0, 100]`, sections A, B, no finding (going through once plays the whole axis) |
| `flow/flow_map_by_hand`, timeline `set` (20 quarters, two children, no flow control) | 200: one section A `[0, 1]` to `[20, 1]`; each convention one run over it, sections A, findings `[]` |
| the same manifest, its child timeline `second` (12 quarters) | 200: one section A `[0, 1]` to `[12, 1]` and one run over it, on the child's own axis |
| `child_jumps`, the child `verse` (8 quarters at offset 4 in `piece`; a jump target at 2, a jump at 4 going back to the start twice, a jump at 8 to the target once, without `reset`), derived by hand: three times to 4, on to 8, back to 2, on to 8 | 200: sections A `[0, 1]`–`[2, 1]`, B –`[4, 1]`, C –`[8, 1]`, on the child's axis (not 4 to 12); `default` runs `[0, 4]`, `[0, 4]`, `[0, 8]`, `[2, 8]`, sections A B, A B, A B C, B C, no finding; `single` and `printed` one run `[0, 8]`, sections A B C, no finding |
| `flow/repairs` with `believer` `https://example.org/people/editor`, who rejects the imported jump `jump_1` | 200, the answer without a believer: the file's flows |
| `flow/repairs` with `believer` `https://example.org/people/other`, who rejects nothing, so two jumps are read at 16 | 422 at `["timeline"]`, timetoalign's words, of which `'jump_1'`, `'jump_2'` and `16` are asserted |
| `flow/repairs` with `believer` `https://example.org/people/editor` and `beliefs` `true`, `unlikely` (the editor's `true` in `jump_target_1` and `jump_2` read, their `false` in `jump_1` not, the undecided `barline_1` not, which divides no section) | 200, the answer without a believer: the file's flows |
| `flow/repairs` with `believer` `https://example.org/people/other` and `beliefs` `true`, `unlikely` (the other holds no belief, so no element is read) | 200: one section A `[0, 1]` to `[16, 1]`; each convention one run over it, sections A, findings `[]` |

**Refusals.** Each answers 422 `{"detail": {"path", "message"}}`; the
server's own words are exact, a library's are asserted by the substrings
naming what is refused.

| Request | Path and message |
| --- | --- |
| no `timeline` | `["timeline"]`, `the parameter 'timeline' is missing` |
| a parameter `note` | `["note"]`, `'note' is no parameter of this route` |
| `timeline` `7` | `["timeline"]`, `the parameter 'timeline' is no timeline ID` |
| `timeline` `nothing`; `#score` (the file form of an ID the manifest holds); `virtual_1` (a virtual timeline of `flow/sonata_exposition`) | `["timeline"]`, `the manifest has no timeline '<the ID asked>'` |
| `convention` `twice`; `convention` `7` | `["convention"]`, `the parameter 'convention' is none of 'default', 'single', 'printed'` |
| `believer` `7` | `["believer"]`, `the parameter 'believer' is no actor` |
| `beliefs` `["true"]` without `believer` | `["beliefs"]`, `the parameter 'beliefs' needs a 'believer'` |
| with `believer`, `beliefs` `"true"`; `["maybe"]`; `[1]` | `["beliefs"]`, `the parameter 'beliefs' is no list of belief states` |
| a body of two bytes; a prefix stating 100 bytes before 10; parameters `[1]`; parameters `{` | `[]`, the words of the MatchClaim provenance routes' parameters |
| a manifest that is no UTF-8 (the byte `0xff`); a JSON list | `[]`, `the manifest is not UTF-8 text`; `the manifest is not an object` |

The last two rows above (the body and the manifest's text) and the rows below are
asked of both routes.

| Request | Path and message |
| --- | --- |
| `flow/volta_passes` with its timeline's `unit` removed (the schema requires it) | at `["timelines", 0]`, timetoshare's words, of which `unit` is asserted |
| `flow/volta_passes` with a destination's `to` naming `#nothing` | at that destination's `to` (`["timelines", 0, "flow_control", <jump>, "targets", <destination>, "to"]`), timetoshare's words, of which `'nothing'` is asserted |
| `flow/repairs` with its timeline's `length` `null` | `["timeline"]`, timetoalign's words, of which `'score'` and `unknown` are asserted |
| without the bearer token | 401 `{"detail": "missing or invalid token"}` |

A manifest is read whole by timetoalign before its timeline is looked for,
so a manifest it refuses is refused at the place the refusal names,
whatever timeline is asked.

**The manifest written.** `POST /api/flows/flow-maps` answers a manifest
file's text: the manifest as timetoalign writes it after the call, in the
minimal form, in timetoshare's JSON serialization (`application/json`).
For each expected-flows file but `virtual_cards` the minimal fixture is
posted with the file's timeline, and the answer, read by timetoshare's
`loads` (`virtual_cards` holds a FlowMap made by hand and the virtual
timelines applying them, which writing the flows keeps, so "no other
FlowMap" below does not describe it):

- is accepted by timetoshare's validator (`validate`);
- holds, as the timeline's `regions`, the file's atomic sections in order
  (`name`, `start`, `end`), each stating the type `tts:AtomicSection` with
  the provenance method `inferred`;
- holds a FlowMap of the timeline with `convention` `default` whose chunks,
  read as the names of the Regions they name, are the file's `default`
  `sections`; one for `single` and one for `printed` exactly where the
  file's `sections` of that convention differ from `default`'s (`ossia` has
  no `single`), with those sections; and no other FlowMap. The FlowMaps
  are compared in the order `default`, `single`, `printed`: a manifest
  lists them in canonical order, by ID, and minted IDs are random;
- is otherwise the posted manifest: with the timeline's `regions`, the
  manifest's `flow_maps` and the `@context` taken out of both, the two are
  equal, and the answer's `@context` holds every entry of the posted one.

**IDs written anew.** The Regions and FlowMaps the route writes anew get
random IDs, minted at construction from one seed, the Regions first in the
order of the axis, then the FlowMaps `default`, `single`, `printed`. The
seed is timetoalign's `seed_from` of what decides the flows: the posted
manifest as timetoalign writes it before the call (`AlignmentBundle.from_dict`,
then `to_dict`, in timetoshare's JSON serialization), the timeline's ID,
`believer` and `beliefs` (null where not given). A server answers many
requests in one process, so without it two equal requests would mint
different IDs. The minting test asserts the IDs of `child_jumps`, child
`verse`, exactly as an `IdMinter` of that seed mints them: three `region`
IDs, then three `flow` IDs, the FlowMap of `default` first. Two requests
with one body answer the same bytes, the complete form of a manifest
answers its minimal form's bytes, and asking with `actor` and `date` mints
the IDs asking without them mints. Every other test names a minted ID
through the answer (a Region by its interval, a FlowMap by its convention),
never by its spelling.

**Flows written before.** `flow/sonata_exposition` is the one fixture that
holds its atomic sections and its computed FlowMaps already, and a virtual
timeline applying one of them. Posted as it is, it answers itself: every
member of the answer, the `@context` included, equals the fixture's.
Posted with its Regions, its FlowMaps and its virtual timeline removed, it
answers the fixture without its virtual timeline, member for member, once
each ID the answer mints is read as the fixture's ID of the same element (a
Region by its interval, a FlowMap by its convention) and the FlowMaps stand
in the order of those IDs: what the library writes from nothing is what the
format states, the IDs aside, which are minted anew and are none the
fixture holds.

Its flow control changed, the flows are written again. A jump target added
at 4 divides the first section; derived by hand from the fixture (24
quarters; a jump at 12 going on at the first pass and to the target at 16
at the second, a repeat end at 16 without a place): the boundaries are 0,
4, 12, 16 and 24, so the sections are A 0 to 4, B 4 to 12, C 12 to 16 and
D 16 to 24; the `default` flow plays 0 to 16, 0 to 12 and 16 to 24 as
before, which is A B C A B D; `single` A B D; `printed` A B C D. The
Regions of 12 to 16 and of 16 to 24 are still sections and keep their IDs
under the new letters C and D; 0 to 4 and 4 to 12 are new and get IDs
minted anew, held by nothing posted; the Region of 0 to 12 is no section
any more and stays.

| Request | Answer |
| --- | --- |
| that manifest, no `actor` | 422 at `["timeline"]`, timetoalign's words, of which `'score'`, `region_1` and `actor` are asserted |
| with `actor` `https://example.org/people/editor` and `date` `2026-11-26` | 200, accepted by `validate`; the timeline's `regions`, whole and in order: a new Region A 0 to 4, `region_1` A 0 to 12, a new Region B 4 to 12, `region_2` C 12 to 16, `region_3` D 16 to 24, each as an atomic section is stated, the two new ones with distinct IDs none of the posted manifest's, and `region_1`'s one provenance entry holding besides the `beliefs` `[{actor, belief: "false", date}]` of the request; `flow_maps`, whole, in this order: `flow_map_1` (`default`) the Regions new A, new B, 2, new A, new B, 3, `flow_map_2` (`single`) new A, new B, 3, `flow_map_3` (`printed`) new A, new B, 2, 3, each with its `inferred` entry; `virtual_timelines` the fixture's (its length is still 36 = 4 + 8 + 4 + 4 + 8 + 8); every other member the posted one's |
| with that `actor` and no `date` | 200; the belief's `date` is the server's day, read before and after the request |
| the fixture as it is, with that `actor` and `date` | 200, the fixture: where no section is rejected nobody's belief is written |
| `actor` `""`; `actor` `7` | 422 at `["actor"]`, `an actor is named by a non-empty string` |
| `date` `7` | 422 at `["date"]`, `a date is a string written YYYY-MM-DD` |
| `date` `2026-13-26` | 422 at `["date"]`, timetoshare's words, of which `'2026-13-26'` is asserted |

| Request | Answer |
| --- | --- |
| `flow/da_capo_al_fine` in the complete form | 200, byte for byte the answer to its minimal form |
| `flow/flow_map_by_hand`, timeline `set` (no flow control) | 200, the posted manifest: nothing is written |
| `child_jumps`, the child `verse` (its sections and flows derived by hand in the computing route's table above) | 200, accepted by `validate`; the child's `regions`, whole and in order: A 0 to 2, B 2 to 4, C 4 to 8, each as an atomic section is stated, their IDs minted anew; the root `piece` no `regions`; `flow_maps`, whole and in the order of their conventions, each naming the root `piece`, named after the child `Verse` and its convention, with its `inferred` entry and an ID minted anew: `Verse, default` the Regions A, B, A, B, A, B, C, B, C, `Verse, single` A, B, C, `Verse, printed` A, B, C (a FlowMap names a root timeline, so a child's flows are written on its root and list the child's Regions); with the child's `regions`, the `flow_maps` and the `@context` taken out of both, the answer is the posted manifest, and its `@context` holds every entry of the posted one |
| `flow/repairs` with `believer` `https://example.org/people/other` | 422 at `["timeline"]`, as the computing route |
| a parameter `convention` | 422 at `["convention"]`, `'convention' is no parameter of this route` |
| `timeline` `nothing` | 422 at `["timeline"]`, `the manifest has no timeline 'nothing'` |
| without the bearer token | 401 |

**A timetoalign that cannot play flow control.** With
`timetoalign.timelines.flow.engine` made unimportable, the server's modules
import and the app is built anew: `GET /api/health` answers 200, and both
routes, whatever their body, answer 501 `{"detail": {"path": [],
"message": "the installed timetoalign <version> cannot play flow
control"}}`.

## MatchClaims

`POST /api/match-claims` takes a manifest file's text together with the
package's MatchClaim table, its one `match_claims.parquet` or the files of
a folder (the request's bytes: the manifest, then each Parquet file, every
part behind its length as a little-endian 32-bit integer;
`decisions/0030-match-claims-answer.md`) and answers the columns of
decision 0029 and every row's beliefs as aligned little-endian arrays
behind a JSON header (decision 0030). What proves the route is the table
read off by hand: the TimeToShare fixture `tables/0.2.0`
(`timetoshare.tables.fixture_path`, never copied) has twenty MatchClaims,
few enough to write every array out from its rows, so the expected arrays
are the fixture's coordinates in the encoding of decision 0029, written in
the test, never the route's output. The tests decode the answer with
their own reader of decision 0030's layout, so the layout is proved as
well: the first four bytes are the header's length; the header is compact
JSON; the arrays start at the first multiple of eight after it, each
array's offset from there is the previous one's plus its byte length
rounded up to eight (the first 0), in the order of decision 0030's table,
and every byte between the header and an array or between two arrays is
zero.

**The MatchClaims drawn, and those not shown.** A MatchClaim holds a list
of nodes; the columns hold two (decision 0029, amended 2026-11-30). Every
MatchClaim of exactly two nodes on two distinct timelines is a row: the
`a.` columns hold the node whose timeline ID sorts first by code point,
the `b.` columns the other, whatever the table's order, and an anchor is
present where the MatchClaim is synchronous and both nodes state it, so a
row whose nodes do not both state an anchor is drawn without it. Every
other MatchClaim is no row and stands in the header's `not_shown`, in the
table's order, as `{"id", "reason"}`, the reason `"<n> nodes"` or `"two
nodes on one timeline"`. Nothing is dropped silently: every MatchClaim of
the manifest is a row or listed.

**The fixture.** Posted with its `tables.tts.yaml` as it is (canonical YAML,
`#` IDs), the answer is 200 `application/octet-stream`, and its header,
without `arrays`, is exactly `{"format": "tilie-match-claims", "version":
1, "rows": 18, "timelines": [clt_1 fraction, clt_2 fraction, cpt_1 float,
dpt_1 int], "actors": ["https://orcid.org/0000-0001-5109-3700",
"https://orcid.org/0000-0002-1825-0097"], "beliefs": ["true", "false",
"unlikely"], "not_shown": [{"id": "claim_19", "reason": "3 nodes"},
{"id": "claim_20", "reason": "two nodes on one timeline"}]}` (`clt_2` is a
child of `clt_1`, found at its depth; the number types are the units'
defaults the manifest leaves unstated; `claim_19` joins `cpt_1`, `clt_1`
and `dpt_1`, `claim_20` two notes of `clt_1`). The arrays, row by row
(`claim_1` to `claim_18`); rows 3, 5, 10, 15 and 17 (`claim_4`, `claim_6`,
`claim_11`, `claim_16`, `claim_18`) state the node of the later timeline
ID first, so their `a.` and `b.` nodes are the table's nodes swapped:

| Array | Values |
| --- | --- |
| `claim_ids` | `claim_1` … `claim_18` joined by a line feed |
| `a.timeline` | 0 0 0 0 0 2 0 0 0 0 2 0 0 0 1 0 0 0 |
| `b.timeline` | 3 3 3 3 3 3 2 2 2 2 3 3 3 2 3 2 2 3 |
| `start_present` | 1 everywhere but rows 11 and 17 (`claim_12` and `claim_18`, NOMATCHes) and 13 (`claim_14`, conceptual) |
| `end_present` | 1 in rows 1 (`claim_2`) and 8 (`claim_9`), the interval claims |
| `a.start` | 0/1, 1, 3, 3, 4, 4.0, 5, 5, 6, 15/2, 10.0, –, 10, –, 1, 1, 45/4, – |
| `b.start` | 0, 44100, 132300, 132300, 176400, 176400, 5.0, 5.25, 6.0, 7.5, 441000, –, 441000, –, 396900, 1.0, 11.25, – |
| `a.end` | row 1: 2; row 8: 8 |
| `b.end` | row 1: 88200; row 8: 8.0 |
| `belief_offsets` | 0 1 1 1 1 1 2 2 2 2 2 3 3 5 6 6 6 6 6 |
| `belief_actors` | 1 1 1 1 0 0 |
| `belief_words` | 0 2 0 1 0 0 (row 0 true, row 5 unlikely, row 10 true, row 12 false and true, row 13 true) |

A value on a quarters (`fraction`) or samples (`int`) axis is its integer
or lowest terms with the double nearest it as `position`; one on the
seconds (`float`) axis is its double over `0/0`; the cells of a missing
anchor are zero.

| Request | Answer |
| --- | --- |
| the fixture's manifest written as pretty JSON | the same bytes as for the YAML |
| the fixture's table with one more column, `note` | the same bytes: a column the table type does not declare is kept by the checks and no part of a MatchClaim |
| the fixture's table with one more column, `scope`, holding `bundle_1` in the even rows and `bundle_2` in the odd ones | the same bytes: a MatchClaim is its ID alone, so a `scope` column is a further column like `note`, kept and never checked |
| the fixture's table with `claim_2`'s ID written `claim_1` and the same `scope` column, which gives the two rows two scopes | 422 at path `[]` with the one problem `duplicate_id` at row 1, column `["id"]`, whose message is the answer's and quotes `'claim_1'`: a scope tells no two MatchClaims apart, TimeToShare's check |
| the fixture's table, the file's metadata also holding the key `timetoshare:provenance` with `{"method": "imported", "date": "2026-11-20", "beliefs": [A false, B true]}` (A, B the two actors) | the fixture's bytes: a MatchClaim's provenance lies in its row alone, and nothing of a file's metadata but its type and version is read |
| the fixture's table with its `provenance` column all null, the file's metadata holding that key | the fixture's header but `actors` `[]`, and every array of its answer but the beliefs: `belief_offsets` 0 nineteen times, no `belief_actors` and no `belief_words`: no row states a belief |
| the fixture's table with A in `claim_1`'s belief written compactly, `orcid:0000-0002-1825-0097`, against the fixture's manifest, whose `@context` declares `orcid` as `https://orcid.org/`, a prefix no statement uses (timetoalign compares actors under every prefix a manifest declares) | the fixture's bytes: actors are answered as timetoalign compares them, expanded under the manifest's `@context`, so the compact and the full spelling are one actor, A |
| the same table against the fixture's manifest with `orcid` left out of its `@context` | `actors` `[B, A, "orcid:0000-0002-1825-0097"]` and `belief_actors` `2 1 1 1 0 0`: a prefix the context does not declare expands to nothing, and the actor is compared as written |
| a table built in the test on the timelines `clt` (quarters), `cpt` (seconds) and `dpt` (samples) with seven MatchClaims: `shown`, synchronous, `dpt` 7 then `clt` 1; `three`, not synchronous, on all three (no start on `dpt`); `one_timeline`, two nodes on `clt`; `one_start`, not synchronous, a start on its `clt` node alone; `no_starts` and `both_starts`, not synchronous, `cpt` then `clt`, without starts and with both; `one_end`, not synchronous, both starts and an end on `cpt` alone (the checks refuse a synchronous MatchClaim whose nodes do not all state an anchor) | `rows` 5, `claim_ids` `shown`, `one_start`, `no_starts`, `both_starts`, `one_end` (a MatchClaim of two nodes on two timelines is drawn whatever its nodes state); `a.timeline` 0 0 0 0 0 and `b.timeline` 2 1 1 1 1 (the `a.` node the one on `clt`, which sorts first); `start_present` 1 0 0 0 0 (a MatchClaim that is not synchronous has no anchor, whatever its nodes state), `end_present` 0 0 0 0 0; `a.start` 1, –, –, –, – and `b.start` 7, –, –, –, –; `b.end` zeros; `not_shown` `three` "3 nodes", `one_timeline` "two nodes on one timeline" |
| a table built in the test on a samples, a quarters and a seconds timeline: 2^53 + 1 samples, the unreduced `[2, 4]` quarters, `[2^62 + 1, 3]` quarters and −0.0 seconds, each cell in the package form (its number once, in the member its number type names) | numerator 9007199254740993 with position 2^53 (the double nearest it, ties to even); the stated `[2, 4]` read by value and answered reduced as `1/2` with 0.5; the pair unchanged with Python's `float` of the fraction, the correctly rounded quotient; 0.0 with its sign bit clear |
| the fixture against its manifest without the child `clt_2` | 422 at path `[]` with the one problem `unknown_timeline` at row 14, column `["nodes", 0, "timeline_id"]`, whose message is the answer's and quotes `'clt_2'`: TimeToShare's check, every problem, as its own `match_claim_problems` lists them |
| the fixture's table without its `certainty` column | 422, the one problem `schema_violation` at row `null`, column `["certainty"]`, whose message is the answer's and quotes `'certainty'` |
| two bytes | 422 `{"detail": {"path": [], "message": "the body does not start with the manifest's length"}}` |
| a prefix stating 100 bytes before 10 | 422 message `the body states a manifest of 100 bytes and holds 10` |
| the manifest alone, no part after it | 422 message `the body holds no file of the MatchClaim table` |
| the manifest, a prefix stating 100 bytes, then 10 bytes | 422 message `the body states file 0 of the MatchClaim table of 100 bytes and holds 10` |
| the manifest and the fixture's file, then two bytes | 422 message `the body ends inside the length of file 1 of the MatchClaim table` |
| the manifest and the fixture's file, then a prefix stating 10 bytes and 3 bytes | 422 message `the body states file 1 of the MatchClaim table of 10 bytes and holds 3` |
| a manifest that is no UTF-8 (`0xff`) | 422 message `the manifest is not UTF-8 text` |
| a manifest whose first timeline's ID is bare (`clt_1`) | 422 at path `["timelines", 0, "id"]`, timetoshare's words, of which `'clt_1'` and `'#'` are asserted |
| the fixture with its manifest naming itself `5`, which TimeToShare's checks of the table accept and timetoalign's reading of the manifest refuses through TimeToShare's validator | 422 at path `["name"]`, the validator's words, of which `#/name` and `5` are asserted: the refusal keeps the validator's path; the provenance and the belief routes answer the same |
| table bytes that are no Parquet file (`not parquet`, or an empty part) | 422 message `the MatchClaim table is no Parquet file` |
| the fixture's file, then `not parquet` as a second file | 422 message `file 1 of the MatchClaim table is no Parquet file` |
| without the bearer token | 401 `{"detail": "missing or invalid token"}` |

**A folder.** Several files are one table, read as TimeToShare reads a
folder (its README, "Resources"), and the route reads them through
TimeToShare's own reader, `timetoshare.tables.read_table`, so what these
cases prove is that the request reaches that reader whole and in order,
and that its answer and refusals come back unchanged. Each case splits
the fixture's table by rows, `F[i:j]` the rows `i` to `j - 1` written as a
Parquet file of the fixture's schema:

| Files posted | Answer |
| --- | --- |
| `F[0:9]`, `F[9:20]` | the fixture's bytes: two files holding the fixture's rows in order are the fixture's table |
| `F[0:1]`, `F[1:2]`, … `F[9:10]`, `F[10:20]` (eleven files) | the fixture's bytes: the eleventh file's rows come last, after the tenth's, as posted |
| `F[9:20]`, `F[0:9]` | the bytes the route answers for the one file of those rows in that order: `claim_10` … `claim_18`, then `claim_1` … `claim_9` |
| `F[0:9]` with its `provenance` column all null and the file's metadata holding the key `timetoshare:provenance` with `{"method": "imported", "date": "2026-11-20", "beliefs": [B false]}`, then `F[9:20]` | every array of the fixture's answer but the beliefs; `actors` the fixture's `[B, A]`; `belief_offsets` 0 eleven times then 1 1 3 4 4 4 4 4, `belief_actors` 1 1 0 0, `belief_words` 0 1 0 0: the first file's nine rows state no belief, whatever its metadata holds, the second file's rows keep theirs (`claim_11` A true, `claim_13` A false and B true, `claim_14` B true) |
| `F[0:9]`, then `F[9:20]` with the same key in its metadata | the fixture's bytes: a file's metadata states no provenance beside its rows' |
| `F[0:9]`, then `F[9:20]` without its `certainty` column | 200; the events route answers `claim_1`'s certainty 1.0 and `claim_11`'s `null`, every other member as for the one file: a column a file lacks reads as null |
| `F[0:9]`, then `F[9:20]` with `certainty` as strings (`"1.0"`) | 422 at path `[]` with the one problem `column_type_mismatch` at row `null`, column `["certainty"]`, the answer's message, quoting `'certainty'`, `'0.parquet'` and `'1.parquet'`: the files are named by their index |

The same split `F[0:9]`, `F[9:20]` answers the events of `claim_1`,
`claim_11`, `claim_12` and the provenance of `claim_6`, `claim_15`,
`claim_1` exactly as the one file does; A's belief `false` in `claim_6` on
2026-11-22 answers one Parquet file, whose table equals the one-file
answer's column for column and row for row, its schema metadata exactly
`{"timetoshare:type": "MatchClaim"}`, the type TimeToShare's reader states
for the table it read. Every temporary folder the reader was given is gone
once the answer is in: the system's temporary folder, a fresh one for the
test, is empty again.

**A timetoshare or timetoalign that cannot.** With `timetoshare.tables`
made unimportable, the app built anew answers `GET /api/health` 200 and
the route 501 `{"detail": {"path": [], "message": "the installed
timetoshare <version> cannot check MatchClaim tables"}}`; with
`timetoalign.alignment.claims` made unimportable, 501 `the installed
timetoalign <version> cannot read MatchClaim tables`; both whatever the
body, each version the installed package's.


## MatchClaim provenance and beliefs

`POST /api/match-claims/provenance` answers the provenance of the
MatchClaims it is asked for, and `POST /api/match-claims/belief` answers
the posted table with one actor's belief recorded
(`decisions/0031-match-claim-provenance.md`). Both bodies are the
parameters' length (a little-endian 32-bit integer), the parameters as a
JSON object, then the body of `POST /api/match-claims` unchanged; the
table is checked against the manifest as that route checks it. The oracle
is again TimeToShare's table fixture, whose rows' provenance is few enough
to write out by hand (A is `…0002-1825-0097`, B `…0001-5109-3700`):
`claim_1` and `claim_11` stated by A on 2026-11-20 `manual` with A's
`true` of that day; `claim_14` stated by B, the same date, `manual`, the
note "the same gesture, not the same moment", B's `true` of 2026-11-21;
`claim_15` without provenance; every other row `imported` on 2026-11-20
from the service `https://example.org/aligner`, `claim_6` with A's
`unlikely` of 2026-11-21 noted "the onset is blurred", `claim_13` with A's
`false` of 2026-11-21 noted "a grace note, played late" and then B's
`true` of 2026-11-21. Every expected value is written in the test from
this list, never read off an answer.

**Provenance.** An entry is answered as TimeToShare's provenance entry,
its absent members left out, each belief's actor as the MatchClaims route
answers it: expanded under the manifest's `@context` as timetoalign
compares actors (`stated_by` is answered as written).

| Request | Answer |
| --- | --- |
| `claims` `["claim_6", "claim_15", "claim_1"]` | 200 `{"claims": [{"id": "claim_6", "provenance": {"date": "2026-11-20", "method": "imported", "service": "https://example.org/aligner", "beliefs": [{"actor": A, "belief": "unlikely", "date": "2026-11-21", "note": "the onset is blurred"}]}}, {"id": "claim_15", "provenance": null}, {"id": "claim_1", "provenance": {"stated_by": [A], "date": "2026-11-20", "method": "manual", "beliefs": [{"actor": A, "belief": "true", "date": "2026-11-20"}]}}]}`: in the order asked, never more than asked |
| `claims` `[]` | 200 `{"claims": []}` |
| the fixture's table with its `provenance` column all null, the file's metadata holding the key `timetoshare:provenance` with `{"method": "imported", "date": "2026-11-20", "beliefs": [A false, B true]}`, both beliefs of 2026-11-21; `claims` `["claim_4"]` | `claim_4`'s provenance `null`: a row states its provenance in its cell alone |
| `claims` `["claim_1", "claim_99"]` | 422 `{"detail": {"path": ["claims", 1], "message": "the MatchClaim table has no MatchClaim 'claim_99'"}}` |
| `claims` `"claim_1"` | 422 at `["claims"]`, `the parameter 'claims' is no list of MatchClaim IDs` |
| the fixture against its manifest without `clt_2` | 422 with the table route's problems (`unknown_timeline`, row 14) |
| the fixture's table with A in `claim_13`'s belief written `orcid:0000-0002-1825-0097`, against the fixture's manifest, which declares `orcid` (as for the MatchClaims route); `claims` `["claim_13"]` | `claim_13`'s entry with its beliefs `[A false 2026-11-21 "a grace note, played late", B true 2026-11-21]`: A expanded |
| the same against the fixture's manifest with `orcid` left out of its `@context` | the actor `orcid:0000-0002-1825-0097` as written |

**A belief.** The belief is recorded by timetoalign: the server reads the
manifest as an `AlignmentBundle`, adds the table's MatchClaims and calls
its `add_match_claim_belief`, so the belief replaces the earlier one of the same actor
as timetoalign compares actors, expanded under the manifest's `@context`. The answer is 200 `application/vnd.apache.parquet`, a
Parquet file read back in the test. Every column but `provenance` equals
the fixture's, compared whole; so do the provenance cells of every row but
the believed one; the believed row's cell is written in the test:

| Belief | The believed row's `beliefs` |
| --- | --- |
| A `false` in `claim_6` on 2026-11-22 | `[A false 2026-11-22]`: A's earlier `unlikely` replaced in its place, the note gone with it; the paradata kept |
| B `unlikely` in `claim_13` | `[A false 2026-11-21 "a grace note, played late", B unlikely 2026-11-22]`: A's stands |
| A `unlikely` in `claim_2` (no beliefs) | `[A unlikely 2026-11-22]`, the paradata kept |
| B `true` in `claim_15` (no provenance) | an entry holding `[B true 2026-11-22]` alone, every other member null |

In every case above the answer's schema metadata is the posted file's.
The table with its `provenance` column all null and that key in its
metadata (as above), and B's `false` in `claim_3`: row 2 holds an entry of
`[B false 2026-11-22]` alone, every other member null, every other row
null, and the schema metadata is the posted file's, the key kept as one
more entry no reader reads. A column the table
type does not declare (`note`, and so `scope`, two scopes over the rows)
is kept with its values. The answer posted
to `POST /api/match-claims` is accepted, and its beliefs are the
fixture's but in row 5: A's `false` (`belief_words` `0 1 0 1 0 0`).

**One actor, two spellings.** Against the fixture's manifest, which
declares `orcid` (as above), with C the compact `orcid:0000-0002-1825-0097`, each table compared
whole before and after (every column, every row, the believed cell written
in the test):

| Posted | Belief | The believed row's `beliefs` |
| --- | --- | --- |
| the fixture's table | C `false` in `claim_6` | `[C false 2026-11-22]`: A's `unlikely` replaced, the actor recorded as the request names it |
| the fixture's table, `claim_6`'s belief by C | A `false` in `claim_6` | `[A false 2026-11-22]`: C's replaced |
| the fixture's table, against the fixture's manifest with `orcid` left out of its `@context` | C `false` in `claim_6` | `[A unlikely 2026-11-21 "the onset is blurred", C false 2026-11-22]`: undeclared, C is another actor beside A |

Refusals, each 422 at the parameter's name with this message: `claim`
`claim_99`, `the MatchClaim table has no MatchClaim 'claim_99'`; `actor`
`""` or `3`, `an actor is named by a non-empty string`; `belief` `maybe`
or the JSON `true`, `a belief is one of the strings 'true', 'false',
'unlikely'`; `date` `2026-02-30` or `20261122` (path `["date"]`), timetoshare's
words, of which the text quoted in single quotes is asserted; `date` 20261122 (a number), `a date is a string
written YYYY-MM-DD`; a parameter `note`, `'note' is no parameter of this
route`; without `date`, `the parameter 'date' is missing`. An actor that is
no IRI reference (`not an iri`) passes these and makes a table that
TimeToShare's checks refuse: 422 with the one problem `invalid_provenance`
at row 5, column `["provenance"]`, whose message (timetoshare's, equal to
the answer's) points at `#/beliefs/1/actor` and quotes `'not an iri'`: the
new actor's belief follows A's.

**The parameters**, for both routes: two bytes, `the body does not start
with the parameters' length`; a prefix stating 100 bytes before 10, `the
body states parameters of 100 bytes and holds 10`; parameters `[1]`, `the
parameters are no JSON object`; `{` or bytes that are no UTF-8, `the
parameters are no JSON text`; each 422 at `[]`. Both routes answer 401
without the token, and 501 `the installed timetoalign <version> cannot
record provenance` with `timetoalign.core.provenance` made unimportable.

**The succession rule.** The belief route cannot make a table that breaks
it, so the rule's check is proved on its own: written over the fixture, the
fixture without its last row is refused 422 `{"path": [], "message": "the
MatchClaim 'claim_18' is missing", "problems": [{"code":
"succession_missing", "row": null, "column": ["id"], "message": …}]}`; the
fixture with `claim_1`'s certainty 0.5 with `succession_changed` at row 0,
column `["certainty"]`, `the MatchClaim 'claim_1' changed its
'certainty'`; the fixture with A's `false` recorded in `claim_6` is
accepted.

## MatchClaim events

`POST /api/match-claims/events` answers, for the MatchClaims it is asked
for, the events on their nodes (`decisions/0032-match-claim-events.md`).
Its body is the parameters' length and the parameters (`{"claims": […]}`)
as the provenance routes take them, then the body of `POST
/api/match-claims` unchanged; nothing lies between the two. The oracle is
again TimeToShare's table fixture and its MatchClaim table, whose rows are
written out by hand in the test, never read off an answer:

| MatchClaim | First node: timeline, event, name | Second node: timeline, event, name | Synchronous |
| --- | --- | --- | --- |
| `claim_1` | `clt_1` `note_1` `C4` | `dpt_1` `projection_1` – | yes |
| `claim_4` | `dpt_1` `projection_4` – | `clt_1` `note_4` `G4` | yes |
| `claim_7` | `clt_1` `note_6` `A4` | `cpt_1` `onset_2` – | yes |
| `claim_11` | `dpt_1` `CHUNK_SENTINEL` `downbeat 3` | `cpt_1` `CHUNK_SENTINEL` – | yes |
| `claim_12` | `clt_1` `note_10` `E5` | `dpt_1` `NOMATCH_SENTINEL` – | no |
| `claim_15` | `clt_2` `note_13` `A5` | `dpt_1` `projection_9` – | yes |
| `claim_16` | `cpt_1` `CHUNK_SENTINEL` – | `clt_1` `note_2` `D4` | yes |
| `claim_18` | `dpt_1` `inserted_1` – | `clt_1` `NOMATCH_SENTINEL` – | no |

Every certainty is 1.0. Each answered MatchClaim has exactly the members
`{"id", "nodes", "certainty", "is_synchronous"}`, its nodes in the table's
order, each node exactly `{"timeline_id", "event_id", "event_name",
"start", "end", "parse_id"}`, a coordinate in the package form, a null cell
`null`. `claim_19` answers its three nodes (`cpt_1` `onset_6` 12.0, `clt_1`
`note_15` `D6` 12, `dpt_1` CHUNK 529200), `claim_20` its two nodes on
`clt_1` (`note_18` `E6` 13, `note_19` `E6` 15), as the table holds them,
although the table route lists both as not shown. An event ID is never null: a node naming no event holds the
table's reserved string, answered as written, `NOMATCH_SENTINEL` on a
MatchClaim that is not synchronous (`claim_12`, and `claim_18`, stated from
`inserted_1`, a Projection of no event the package holds) and `CHUNK_SENTINEL` on a
synchronous one, on both nodes (`claim_11`) or on one (`claim_16`). A
CHUNK node may carry a name, the position it states (`claim_11`'s first
node `downbeat 3`), answered as written; a NOMATCH node has none. The
table is posted as the fixture has it, never edited for a sentinel. The sentinels are written in the test as
the strings they are, never read from a package. The route reads no table but the MatchClaim table: the request
leaves no place for another, so a body that once carried a second table
between the parameters and the manifest's length is read as the
manifest's length and refused by the table route's own split.

| Request | Answer |
| --- | --- |
| `claims` `["claim_1", "claim_4", "claim_7", "claim_11", "claim_12", "claim_15"]` | 200, the six rows above in that order, each of exactly the four members |
| `claims` `["claim_16", "claim_11", "claim_12", "claim_18"]` | 200, those four rows above in that order: a CHUNK on the first node beside an event, a CHUNK on both nodes (the first named), a NOMATCH beside an event, a NOMATCH beside a Projection without a source |
| `claims` `[]` | 200 `{"claims": []}` |
| `claims` `["claim_1", "claim_99"]` | 422 `{"detail": {"path": ["claims", 1], "message": "the MatchClaim table has no MatchClaim 'claim_99'"}}` |
| `claims` `"claim_1"` | 422 at `["claims"]`, `the parameter 'claims' is no list of MatchClaim IDs` |
| a parameter `note` | 422 at `["note"]`, `'note' is no parameter of this route` |
| the parameters, then a length 0 and the table route's body (the former empty Projections part) | 422 at `[]`, `the manifest is not an object`: the table route's refusal of a manifest of length 0 |
| the fixture against its manifest without `clt_2` | 422 with the table route's problems (`unknown_timeline`, row 14) |
| without the bearer token | 401 |

## A MatchClaim on a virtual timeline

A node of a MatchClaim may name a virtual timeline of the manifest, read on
its own axis: the unit and number type its `virtual_timelines` entry
states (TimeToShare's table checks read a node so). What proves that the
MatchClaim routes read such a node is a table no real timeline could
stand in for: each of its two rows has one node on a virtual timeline, so
a route that looked a node up among the real timelines alone would find
neither row's timeline. The manifest is TimeToShare's fixture
`groups/virtual_member.minimal.yaml` as it lies in the format's package:
the real timelines `allegro` (quarters) and `recording` (seconds, `float`)
and the virtual timelines `allegro_by_hand`, `allegro_default` and
`allegro_single` of `allegro`, each `fraction`. The table is built in the
test, both rows synchronous, certainty 1.0, without event names or
provenance, each cell in the package form:

| Row | MatchClaim | First node: timeline, event, start | Second node: timeline, event, start |
| --- | --- | --- | --- |
| 0 | `claim_1` | `recording` `onset_1` 1.5 | `allegro_default` `note_1` 3/2 |
| 1 | `claim_2` | `allegro_by_hand` `note_2` 7/2 | `recording` `onset_2` 2.25 |

**The table route** answers 200, its header without `arrays` exactly
`{"format": "tilie-match-claims", "version": 1, "rows": 2, "timelines":
[allegro_by_hand fraction, allegro_default fraction, recording float],
"actors": [], "beliefs": ["true", "false", "unlikely"], "not_shown":
[]}`, the virtual timelines with the number type of their entries, and the
arrays `claim_ids` `claim_1` and `claim_2` joined by a line feed,
`a.timeline` 1 0, `b.timeline` 2 2 (the `a.` node the one whose timeline
ID sorts first, so `claim_1`'s nodes are swapped), `start_present` 1 1,
`end_present` 0 0, `a.start` 3/2 and 7/2, `b.start` 1.5 (over `0/0`) and
2.25, both end columns zeros,
`belief_offsets` 0 0 0 and no belief.

**The events route**, asked `["claim_2", "claim_1"]`, answers 200 the two
rows above in that order, each its nodes in the table's order, each node
of exactly its six members: the virtual timeline's ID read back as the
table states it.

**The belief route**, `https://example.org/people/editor` `false` in
`claim_1` on 2026-11-22, answers 200 a Parquet file whose columns are the
posted table's, in its order, every column but `provenance` equal to the
posted one row for row, `claim_1`'s provenance an entry holding `[editor
false 2026-11-22]` alone, every other member null, and `claim_2`'s null.
Posted back to the table route, it is accepted: `actors` `[editor]`,
`belief_offsets` 0 1 1, `belief_actors` 0, `belief_words` 1, every other
array as above.

## A package's shared MatchClaim table

A package's manifests may share one MatchClaim table, each manifest's
`MatchClaim` resource listing the timelines whose rows it reads. A
MatchClaim belongs to every manifest holding at least two of its distinct
timelines, one whose nodes all lie on one timeline to the manifest holding
it (TimeToShare's README, "Packages"). The four MatchClaim routes read a
posted table so: before the checks, they keep the MatchClaims at least two
of whose timelines the manifest's first `MatchClaim` resource lists (the
one whose table the editor loads), or the one timeline all their nodes lie
on, and pass over the others. A manifest naming no such
resource is a manifest alone and reads every row, so a row of a timeline
it does not hold is refused, as it was before tables were shared
(TimeToShare's README, "Packages"). A MatchClaim with one timeline listed
and the other not belongs to no manifest holding the other and is passed
over, as TimeToShare's own reader leaves it out. A
problem's `row` is the row's index
in the table posted, so it names the row in the file the user holds.

The oracle is TimeToShare's package fixture `packages/0.2.0/shared`
(`timetoshare.tables.package_fixture_path`, never copied): two manifests,
`bach.tts.yaml` (`clt_1` quarters, `dpt_1` samples, its resource listing
both) and `handel.tts.yaml` (`clt_2` quarters with the child `clt_3`,
`dpt_2` samples, its resource listing `clt_2` and `dpt_2`), sharing the
folder `tables/MatchClaim/` of the one file `part_a.parquet`, whose
metadata states its type and version alone and every one of whose rows
states in its `provenance` cell `{"date": "2026-11-20", "method":
"imported", "service": "https://example.org/aligner"}` (S below), every
other member null. Its five rows, written
out by hand in the test, never read off an answer; every one synchronous,
certainty 1.0, without event names:

| Row | MatchClaim | First node: timeline, event, start | Second node: timeline, event, start | End |
| --- | --- | --- | --- | --- |
| 0 | `claim_1` | `clt_1` `note_1` 0/1 | `dpt_1` `projection_1` 0 | – |
| 1 | `claim_2` | `clt_1` `note_2` 1/1 | `dpt_1` `projection_2` 44100 | – |
| 2 | `claim_3` | `clt_2` `note_5` 0/1 | `dpt_2` `projection_3` 0 | – |
| 3 | `claim_4` | `clt_2` `note_6` 2/1 | `dpt_2` `projection_4` 88200 | 3/1, 132300 |
| 4 | `claim_5` | `dpt_1` `projection_7` 132300 | `clt_1` `note_3` 3/1 | – |

Bach's MatchClaims are rows 0, 1 and 4, Handel's rows 2 and 3. Each
manifest is posted as its file holds it, the table as the editor posts a
folder table: its one file.

**The table route.** Against `bach.tts.yaml` the answer's header, without
`arrays`, is exactly `{"format": "tilie-match-claims", "version": 1,
"rows": 3, "timelines": [clt_1 fraction, dpt_1 int], "actors": [],
"beliefs": ["true", "false", "unlikely"], "not_shown": []}` and its
arrays `claim_ids` `claim_1`, `claim_2`, `claim_5`; `a.timeline` 0 0 0;
`b.timeline` 1 1 1 (the `a.` node on `clt_1`, which sorts first, so
`claim_5`'s nodes are swapped); `a.start` 0/1, 1/1, 3/1; `b.start` 0, 44100, 132300;
`start_present` 1 1
1; `end_present` 0 0 0, the ends zero; `belief_offsets` 0 0 0 0, no
`belief_actors` and no `belief_words` (S states no belief). Against
`handel.tts.yaml`: `rows` 2, `timelines` `[clt_2 fraction, dpt_2 int]`,
`actors` `[]`; `claim_ids` `claim_3`, `claim_4`; `a.timeline` 0 0;
`b.timeline` 1 1; `a.start` 0/1, 2/1; `b.start` 0, 88200;
`start_present` 1 1; `end_present` 0 1; `a.end` row 1 3/1; `b.end` row 1
132300; `belief_offsets` 0 0 0. The count the editor shows is the
answer's `rows`, so it counts the manifest's MatchClaims alone.

**The events route.** Against Bach, `claims` `["claim_1", "claim_2",
"claim_5"]` answers rows 0, 1 and 4 above, the nodes in the table's
order, each node of exactly its six members, `event_name` and `parse_id`
`null`; against Handel, `["claim_3",
"claim_4"]` answers rows 2 and 3. Against Bach, `["claim_3"]` answers 422
`{"detail": {"path": ["claims", 0], "message": "the MatchClaim 'claim_3'
is no MatchClaim of the manifest; a MatchClaim belongs to a manifest whose MatchClaim resource lists at least two of its timelines or the one timeline all its nodes lie on"}}`: a row passed over is no row of the table the manifest
reads, and the refusal says so, apart from an ID the table lacks:
`["claim_99"]` answers 422 at `["claims", 0]` with `the MatchClaim table
has no MatchClaim 'claim_99'`.

**The provenance route.** Against Bach, `claims` `["claim_1", "claim_2",
"claim_5"]` answers each with S as its provenance (`{"date":
"2026-11-20", "method": "imported", "service":
"https://example.org/aligner"}`, the absent members left out); against
Handel, `["claim_3", "claim_4"]` likewise; against Bach, `["claim_4"]`
answers 422 at `["claims", 0]` with `the MatchClaim 'claim_4' is no
MatchClaim of the manifest; a MatchClaim belongs to a manifest whose MatchClaim resource lists at least two of its timelines or the one timeline all its nodes lie on`, and `["claim_99"]` with `the MatchClaim table has no
MatchClaim 'claim_99'`.

**The belief route** writes the whole table: the rows it passed over
stay in the file it answers, in their place, so saving a belief in one
manifest loses no other manifest's MatchClaims. A's `true` in `claim_1` on
2026-11-22 against Bach answers a Parquet file of five rows, `claim_1` …
`claim_5` in the file's order, every column but `provenance` equal to the
posted file's (the columns compared whole), its schema metadata exactly
the posted file's `timetoshare:type` and `timetoshare:version`: `claim_1`
S with the beliefs `[A true 2026-11-22]` (every other member of the cell
null), the four others S itself, each cell's members S's and every other
null, and rows 2 and 3 equal the posted file's rows 2 and 3 in every
column, `provenance` included, compared whole: a row passed over is
written back as it was read. So
Handel's rows read as they did: posted again with `handel.tts.yaml` to the
table route, the answer equals, byte for byte, the answer to the posted
file; with `bach.tts.yaml`, it is the Bach answer above but `actors` `[A]`,
`belief_offsets` 0 1 1 1, `belief_actors` 0 and `belief_words` 0.

Against Bach, A's `true` in
`claim_3` answers 422 at `["claim"]`, `the MatchClaim 'claim_3' is no
MatchClaim of the manifest; a MatchClaim belongs to a manifest whose MatchClaim resource lists at least two of its timelines or the one timeline all its nodes lie on`; in `claim_99`, `the MatchClaim table has no MatchClaim
'claim_99'`.

**A MatchClaim belonging to no manifest.** The fixture's file with a sixth
row, `claim_6`, synchronous, from `clt_1` 0/1 to `dpt_9` 0 (a timeline no
manifest of the package holds): Bach's resource lists one of its two
timelines, so it is no MatchClaim of Bach's and is passed over; the table
route answers Bach's answer above against `bach.tts.yaml` and Handel's
against `handel.tts.yaml`, and the events route asked `["claim_6"]`
against Bach answers 422 at `["claims", 0]` with the passed-over message
above. TimeToShare's own reader, `read_table` with Bach's timelines, leaves
the row out likewise: it keeps `claim_1`, `claim_2` and `claim_5`, and its
`match_claim_problems` finds nothing in them.

**MatchClaims of more than two nodes, or on one timeline.** The fixture's
file with two more rows, copying `claim_1`'s other cells: `claim_7`,
synchronous, on `clt_1` (`note_1` 0/1), `dpt_1` (`projection_1` 0) and
`clt_2` (`note_5` 0/1), and `claim_8`, not synchronous, two nodes on
`clt_1` (`note_1` 0/1, `note_2` 1/1). Bach's resource lists two of
`claim_7`'s timelines and the one of `claim_8`, so both are Bach's: the
table route answers Bach's arrays above, its header with `not_shown`
`[{"id": "claim_7", "reason": "3 nodes"}, {"id": "claim_8", "reason": "two
nodes on one timeline"}]`. Handel's lists one of `claim_7`'s timelines and
not `claim_8`'s: both are passed over and the table route answers
Handel's answer above.

**A manifest naming no MatchClaim resource.** `bach.tts.yaml` with its
`resources` left out (posted as JSON), with the fixture's file: every
route answers 422 at path `[]`, message `the manifest has no timeline
'clt_2'`, and exactly the four problems `unknown_timeline` at row 2
column `["nodes", 0, "timeline_id"]`, row 2 `["nodes", 1, "timeline_id"]`,
row 3 `["nodes", 0, "timeline_id"]` and row 3 `["nodes", 1,
"timeline_id"]`, their messages `the
manifest has no timeline 'clt_2'`, `… 'dpt_2'`, `… 'clt_2'`, `…
'dpt_2'`: Handel's rows are refused, never passed over, as TimeToShare's
`match_claim_problems` refuses them for the whole table.

## Files

`GET /api/folders`, `GET /api/files` and `PUT /api/files` serve the user's
files below the server's root folder (`decisions/0033-server-file-access.md`):
the user's home folder unless `tilie --root <folder>` names another. A path
is the query parameter `path`, POSIX and relative to the root, `""` the root
itself. What these tests prove first is the boundary, for a holder of the
run's token: no request reaches a file outside the root; no request reaches
a hidden file or folder (a segment starting with `.`) below it, whether
named or reached through a link; a read answers only the files the editor
opens, workspace, manifest and table files (`.tle.json`, `.yaml`, `.yml`,
`.json`, `.parquet`, by the end of the name in any case); and a write
writes only workspace files (`.tle.json`), the one file the editor saves
through the server. Kinds are checked on the name asked for and on the
file a link leads to. The oracle is the temporary folder the test builds
and then inspects on disk, never the route's own answer: a refusal is
proved by its exact answer and by the whole tree below the root being
unchanged beside it (every folder, every file's bytes and mode, every
link's target, read without following links), a write by the bytes the
test reads back.

Each test's root is a fresh temporary folder `R` holding:

- `a.yaml` holding `b"x: 1\n"` and `notes.txt`,
- `sub/b.tle.json` holding `b"{}"` and `sub/c.txt`,
- the hidden files and folders a home folder holds: `.hidden.yaml`,
  `.ssh/id_rsa`, `.claude.json`, `.claude/settings.json`, `.config/x.yaml`,
  and `sub/.hidden/a.yaml`,
- links inside the root leading into hidden places: `sub/key.yaml` to
  `R/.config/x.yaml`, `sub/conf` to the folder `R/.config`, and
  `sub/hid.tle.json` to `R/.config/hid.tle.json`, which does not exist,
- the empty folder `d/`,
- `out`, a symbolic link to `R`'s parent folder, which lies outside the root.

**Listing.**

| Request | Answer |
| --- | --- |
| `GET folders` `path=""` | 200 `{"path": "", "entries": [{"name": "d", "kind": "folder"}, {"name": "sub", "kind": "folder"}, {"name": "a.yaml", "kind": "file"}]}`: folders first, then files; the hidden names left out, `notes.txt` left out (none of the readable kinds), `out` left out (its target lies outside the root) |
| `GET folders` `path="sub"` | `{"path": "sub", "entries": [{"name": "b.tle.json", "kind": "file"}]}`: `c.txt` is none of the readable kinds, `.hidden` is hidden, and `key.yaml`, `conf` and `hid.tle.json` lead into a hidden place |
| `GET folders` `path="d"` | `{"path": "d", "entries": []}` |
| `GET folders` on a folder holding the folders `y` and `Z`, the files `b.yaml`, `B.json`, `a.PARQUET` and `n.txt`, a link `inner` to `R/sub`, a link `alias.yaml` to `R/a.yaml`, a link `text.yaml` to `R/notes.txt`, a link `gone.yaml` to nothing and a link `loop.yaml` to itself | folders `Z`, `inner`, `y`, then files `B.json`, `a.PARQUET`, `alias.yaml`, `b.yaml`: each group sorted by code point (upper case before lower), a link inside the root listed as what it leads to, a link leading to a file of another kind, to nothing or into a loop left out |
| `GET folders` `path="a.yaml"` (a file) or `path="nope"` | 404 `{"detail": {"path": ["path"], "message": "no such folder"}}` |

**Reading.**

| Request | Answer |
| --- | --- |
| `GET files` `path="a.yaml"` | 200, `Content-Type: application/octet-stream`, the bytes `b"x: 1\n"` |
| `GET files` `path="sub/../a.yaml"` | the same: `..` that stays inside the root is allowed |
| `GET files` `path="sub/b.tle.json"` | 200, `b"{}"` |
| `GET files` `path="nope.yaml"` | 404 `{"detail": {"path": ["path"], "message": "no such file"}}` |
| `GET files` `path="notes.txt"`, `path="sub/c.txt"` and `path="sub"` (a folder: its name is none of the kinds) | 403 `{"detail": {"path": ["path"], "message": "TimeLineEditor reads only workspace, manifest and table files"}}` |
| `GET files` `path="sub/text.yaml"`, a link to `R/notes.txt` | 403 with the same message: the kind of the file read is checked, not only the name asked for |

**Writing.**

| Request | Answer |
| --- | --- |
| `PUT files` `path="sub/new.tle.json"`, body `b"{\"a\": 1}"` | 200 `{"path": "sub/new.tle.json", "size": 8}`; `R/sub/new.tle.json` holds exactly the body, and `R/sub` holds exactly what it held and `new.tle.json` (no temporary file left behind) |
| `PUT files` `path="sub/b.tle.json"`, body `b"{\"b\": 2}"`, after `R/sub/b.tle.json` was given the mode `0o640` | 200 `{"path": "sub/b.tle.json", "size": 8}`; the file holds the new bytes and keeps the mode `0o640` |
| `PUT files` `path="sub/X.TLE.JSON"`, body `b"{}"` | 200 `{"path": "sub/X.TLE.JSON", "size": 2}`: the kind is matched in any case |
| `PUT files` `path="a.yaml"`, `"x.yaml"`, `"package.json"`, `"m.parquet"`, `"sub/c.txt"` and `"a.yaml.txt"` | 403 `{"detail": {"path": ["path"], "message": "TimeLineEditor writes only workspace files"}}`: a manifest, a table or any other file is never written, an existing one (`a.yaml`) never replaced |
| `PUT files` `path="sub/alias.tle.json"`, a link inside the root to `R/sub/c.txt`, and `path="sub/m.tle.json"`, a link to `R/a.yaml` | 403 with the same message: the kind of the file written is checked, not only the name asked for |
| `PUT files` `path="nope/x.tle.json"` | 404 `{"detail": {"path": ["path"], "message": "no such folder"}}`, nothing created |
| `PUT files` `path="d.tle.json"` where `R/d.tle.json` is a folder | 409 `{"detail": {"path": ["path"], "message": "a folder lies at the path"}}`, the folder unchanged |
| `GET files` `path="a.yaml/"` and `PUT files` `path="w.tle.json/"` | 400 `{"detail": {"path": ["path"], "message": "a file's path does not end in /"}}`: the slash is not dropped, so `a.yaml` is not read and no `w.tle.json` written |

**Links in a loop.** The answers below are the same on every Python the
server supports: `Path.resolve` raises on a loop up to Python 3.12 and
leaves the looping link in the path it returns from 3.13 on, so the
routes resolve a path as the latter does on every version. A path whose
last segment is a link in a loop is refused as one; a path that leads
through such a link to a further segment names nothing, as a path through
a missing folder does. Each request is made with two loops below `R`:
`loop.tle.json`, a link to itself, and `ring.tle.json` and `ring2`, two
links leading to each other.

| Request | Answer |
| --- | --- |
| `PUT files` (body `b"{}"`) and `GET files`, each on `path="loop.tle.json"` and on `path="ring.tle.json"` | 400 `{"detail": {"path": ["path"], "message": "the links at the path form a loop"}}` |
| `GET folders` `path="loop.tle.json"` and `path="ring2"` | 400 with the same message |
| `GET files` `path="ring2/x.yaml"` | 404 `{"detail": {"path": ["path"], "message": "no such file"}}` |
| `PUT files` `path="ring2/x.tle.json"` | 404 `{"detail": {"path": ["path"], "message": "no such folder"}}` |
| `GET folders` `path="ring2/d"` | 404 with the same message |

Every refusal of this section and the next two leaves the tree below `R`
exactly as it was.

**Hidden files.** A path is refused with 403 `{"detail": {"path":
["path"], "message": "hidden files are not served"}}` when one of its
segments starts with `.` and is not `..` (checked on the path as asked,
before anything is resolved: `.ssh/../a.yaml` is refused though it resolves
to `a.yaml`), or when the place it resolves to, every link followed, has
such a segment below the root (a link leading into `.config`). A hidden
folder above the root is no concern: only segments below the root are
looked at, so a root inside a hidden folder serves its files.

| Request | Paths |
| --- | --- |
| `GET files` | `.ssh/id_rsa`, `.claude.json`, `.claude/settings.json`, `.config/x.yaml`, `.hidden.yaml`, `sub/.hidden/a.yaml`, `.ssh/../a.yaml`, and `sub/key.yaml` (a link into `.config`) |
| `PUT files` | `.claude.json`, `.claude/settings.json`, `.config/x.yaml`, `sub/.hidden/a.yaml`, `.ssh/w.tle.json`, `.w.tle.json`, `sub/key.yaml`, and `sub/hid.tle.json` (a link to the missing `R/.config/hid.tle.json`, which is not created): a hidden path is refused as hidden, before its kind is looked at |
| `GET folders` | `.ssh`, `.claude`, `sub/.hidden`, and `sub/conf` (a link to `R/.config`) |

The refusal holds under a root that is itself inside a hidden folder:
with `--root` naming `R/.config`, `GET files` `path="x.yaml"` answers 200.

**Permissions.** A file or folder the user running the server may not read
or write answers 403 `{"detail": {"path": ["path"], "message": "permission
denied"}}`, never a server error. In `R`, the file `locked.yaml` (bytes
`b"l: 1\n"`), the workspace `locked.tle.json` (bytes `b"{}"`), both mode
`0o000`, and the folder `shut/` holding `in.yaml`, mode `0o000`, and the
folder `ro/`, mode `0o555`:

| Request | Answer |
| --- | --- |
| `GET files` `path="locked.yaml"` | 403 `permission denied` |
| `GET files` `path="shut/in.yaml"` | 403 `permission denied` |
| `GET folders` `path="shut"` and `path="shut/x"` | 403 `permission denied` |
| `PUT files` `path="shut/new.tle.json"` | 403 `permission denied`, nothing created |
| `PUT files` `path="ro/new.tle.json"` | 403 `permission denied`, nothing created, no temporary file left |
| `PUT files` `path="locked.tle.json"` | 403 `permission denied`: a file the user may not write is not replaced, though its folder would let a new file take its place |

Each answer leaves the tree unchanged (inspected after the modes are given
back). These tests are skipped when the tests run as the superuser, whom no
mode stops, and on Windows, which has no POSIX modes.

**Outside the root.** Each of `path="../x.yaml"`, `"/etc/passwd"`,
`"out/anything.yaml"`, `"out"`, `"sub/../../x.yaml"` and `"a\u0000.yaml"`
(a NUL character names no file) is refused by all three routes with 400
`{"detail": {"path": ["path"], "message": "path outside the root"}}`, before
anything else is looked at: a `PUT` of `"../x.tle.json"` or
`"out/x.tle.json"` creates no `x.tle.json` in `R`'s parent folder, and one
of `"../x.txt"` is refused as outside, not as a foreign kind. A path is
outside when the absolute path it resolves to, every symbolic link
followed, does not lie in the root's resolved path; a root given through a
symbolic link is resolved once, so `a.yaml` is read through it.

**The guard.** Without the bearer token every route answers 401
`{"detail": "missing or invalid token"}`, and a `PUT` with a foreign
`Origin` 403 `{"detail": "forbidden origin"}`, neither writing anything, as
for every `/api/` path.

**The root.** `ServerSettings` holds the root, the user's home folder
unless one is given. `tilie` without `--root` takes the home folder,
`--root <R>` takes `R`; `--root` naming a missing folder or a file exits
with code 2 and the message `tilie: error: argument --root: '<given>' is
no existing folder` on stderr, after argparse's usage line.

## MusicBrainz lookup

`/api/reconcile/musicbrainz` is a Reconciliation Service API 0.2 endpoint
(W3C Entity Reconciliation Community Group) over MusicBrainz's web
service. What proves it is MusicBrainz's own answers, recorded once and
replayed: every expected answer is written out by hand from the recorded
JSON, by the mapping below, never read off the route's output. The tests
never reach the network. A replaying fetch serves the URLs of
`data/musicbrainz/index.json`, each mapped to the recorded answer in its
file, records every call's URL and headers, and fails the test on any other
URL; so the URLs the route builds are proved exactly as well, and a request
the route refuses is proved to send none. `scripts/record_musicbrainz.py`
(not packaged) wrote the recordings on 2026-11-19 with the server's own URL
functions and User-Agent, one request a second; it records exactly these
four URLs under `https://musicbrainz.org/ws/2/`:

| URL | Used by |
| --- | --- |
| `work?query=Clair+de+lune&limit=5&offset=0&fmt=json` | the work query |
| `artist?query=Maria+Jo%C3%A3o+Pires&limit=5&offset=0&fmt=json` | the artist query |
| `artist?query=Pires&limit=10&offset=0&fmt=json` | the suggestion |
| `work/8d331505-4d88-39ae-81c7-bec5da77af96?inc=url-rels&fmt=json` | data extension |

**The mapping.** An identifier is `<type>/<mbid>`, so the identifier space
`http://musicbrainz.org/` followed by it is the entity's IRI. A candidate is
`{id, name, description?, score, match, type}` in that order: `name` the
title (an artist's name); `description` the non-empty parts joined with
` · `: a work's type and disambiguation, an artist's type, disambiguation
and area name, a recording's artist credit (each credited name followed by
its join phrase) and disambiguation, a release group's primary type and
artist credit, and absent when no part is left; `score` MusicBrainz's;
`match` true only for a score of 100 that no other candidate reaches (so the
first candidate, the next one scoring below 100, or none following); `type` `[{id, name}]` of the
queried type. Search text is escaped for MusicBrainz's search syntax (each
of `+ - & | ! ( ) { } [ ] ^ " ~ * ? : \ /` preceded by `\`), so
`'AC/DC: "Live" (1+1)'` searched for 10 artists from 20 is the URL
`artist?query=AC%5C%2FDC%5C%3A+%5C%22Live%5C%22+%5C%281%5C%2B1%5C%29&limit=10&offset=20&fmt=json`.

| Request | Answer |
| --- | --- |
| `GET /api/reconcile/musicbrainz` | 200, the service manifest compared whole with the one written in the test: versions `["0.2"]`, name `MusicBrainz through tilie-server`, identifier space `http://musicbrainz.org/`, schema space `http://schema.org/`, the four default types work, artist, recording and release-group (named "release group"), view `https://musicbrainz.org/{{id}}`, suggest and property proposal at the root-relative `/api/reconcile/musicbrainz` with `/suggest/entity` and `/properties`, `property_settings` `[]`; no upstream request |
| `POST` form `queries` `{"q0": {"query": "Clair de lune", "type": "work"}, "q1": {"query": "Maria João Pires", "type": "artist"}}` | 200 `{"q0": {"result": […]}, "q1": {"result": […]}}`, five candidates each. q0: `work/199ec7b6-…` "Clair de Lune" score 100, the one match (the next scores 99), no description; then three "Song" works and one "for organ, Anna Lapwood" at 99, 99, 98, 98. q1: `artist/64cf3646-fde3-4f5e-8741-8b4d21917785` "Maria João Pires" "Person · pianist · Portugal" 100, a match (the next scores 50); then 50, 48, 44 and "Maria Cándida Pires" at 41 without a description. Two upstream requests, the first two URLs |
| `GET` with `queries` `{"q0": {"query": "Clair de lune", "limit": 5}}` | 200, q0 as above: a query without a type searches works |
| `GET /api/reconcile/musicbrainz/suggest/entity?prefix=Pires&type=artist` | 200 `{"result": [ten {id, name, description?}]}`, from "Alexandre Pires" "Person · Brazil" to "Barbara Pires" "Person · Gospel singer · New Bedford"; "Djalma Pires" without a description; no score, match or type |
| `GET …/properties?type=artist` (and without a type) | 200 `{"type": "artist" (`"work"`), "properties": [{"id": "name", "name": "name"}, {"id": "sameAs", "name": "same as"}]}`; no upstream request |
| `POST` form `extend` `{"ids": ["work/8d331505-4d88-39ae-81c7-bec5da77af96"], "properties": [{"id": "name"}, {"id": "sameAs"}]}` | 200 `{"meta": [{"id": "name", "name": "name"}, {"id": "sameAs", "name": "same as"}], "rows": {"work/8d331505-…": {"name": [{"str": "Suite bergamasque, L. 75, CD 82 : III. Clair de lune"}], "sameAs": [{"str": "http://www.wikidata.org/entity/Q29117946"}]}}}`: the work's one URL relationship, `https://www.wikidata.org/wiki/Q29117946`, recognised by timetoshare's catalogue as that IRI. The properties asked in the other order answer `meta` and each row in that order |

Recording and release-group candidates are proved against two search
answers written in the test in MusicBrainz's JSON form (no recording of
these types is needed for the editor): a recording credited to "Maria João
Pires" with the join phrase " & " and "Augustin Dumay", disambiguation
"live", is described "Maria João Pires & Augustin Dumay · live", one with
neither credit nor disambiguation has no description; a release group of
primary type "Album" credited to "Maria João Pires" is "Album · Maria João
Pires", and of two release groups both scoring 100 neither is a match.

**The rules of use.** MusicBrainz asks for one request a second and a
User-Agent naming the application. Every upstream request carries exactly
`User-Agent: tilie-server/<installed version> (
https://github.com/TimeToAlign/TimeLineEditor )` and `Accept:
application/json`, and no personal data. The pacing is proved with an
injected clock and an injected sleep that advances it, never by waiting:
three requests for three different URLs, the clock standing still, sleep
exactly `[1.0, 1.0]`; with the clock moved 0.25 s after the first request,
the second sleeps exactly `[0.75]`; moved 1 s, it sleeps not at all. Two
equal queries (the second through `GET`, the first through `POST`) make one
upstream request and answer alike; a suggestion is cached by its own URL.
The cache keeps the least recently used answers: with room for two, after
`a`, `b`, `a` and `c`, asking `a` again makes no request and asking `b` does.
A failure is not cached.

**Refusals and failures.** Each refusal below answers 422 `{"detail":
<message>}` and makes no upstream request:

| Request | Message |
| --- | --- |
| `queries` that is no JSON, a JSON list, an object holding a string, or a `POST` with neither `queries` nor `extend` | `queries is no JSON object of queries` |
| a query without `query`, or with blank text | `query 'q0' has no text` |
| a query, suggestion or property proposal of type `place` | `'place' is no type of this service; the types are work, artist, recording and release-group` |
| `limit` 0, 26, `"5"` or `true` | `limit is an integer from 1 to 25` |
| a suggestion without `prefix`, or with an empty one | `prefix is required` |
| a suggestion with `cursor` `-1` or `x` | `cursor is an integer from 0` |
| `extend` that is no JSON, lacks `properties`, or whose `ids` is no list of strings | `extend is no JSON object with ids and properties` |
| the property `title` | `'title' is no property of this service; the properties are name and sameAs` |
| the identifiers `work/8D331505-…` (upper case), `place/8d331505-…` and the bare `8d331505-…` | `'<id>' is no identifier of this service` |

An upstream answer 503 is answered 502 `{"detail": "MusicBrainz answered
503"}`, and the same request asked again reaches MusicBrainz again; a fetch
that raises `TimeoutError` or `urllib`'s `URLError` is answered 502
`{"detail": "MusicBrainz could not be reached"}`; an answer 200 that is no
JSON 502 `{"detail": "MusicBrainz answered no JSON"}`. With
`timetoshare.catalogue` made unimportable, data extension asking `sameAs`
answers 501 `{"detail": "the installed timetoshare has no catalogue"}`
without an upstream request, and asking only `name` still answers 200.
Every route answers 401 without the token, and a `POST` with a foreign
`Origin` 403 `{"detail": "forbidden origin"}`, as every `/api/` path.

**The fetch.** The standard library's fetch is proved on the loopback
interface against a server the test runs: an answer 200 and an answer 503
are returned with their status and body, the request carries the given
User-Agent, and a port nothing listens on raises `OSError`. The app built
without a client holds a `MusicBrainz` of its own.

## Packages

`POST /api/packages` (`test_packages.py`) composes a package from the
manifests the editor exports and the files it read from their sources and
answers it as a zip. The oracle is TimeToShare's package fixture
`fixtures/packages/<version>/shared/` (two manifests, `bach.tts.yaml` and
`handel.tts.yaml`, sharing `registry.parquet`, `tables/parses.parquet`,
`tables/MatchClaim/part_a.parquet`, Bach's notes in
`tables/ScoreNote/part_a.parquet` and `part_b.parquet` (the kind
`ScoreNote`), Handel's in `tables/MidiNote/part_a.parquet` (the kind
`MidiNote`), and `bach/alignment.csv`, the source file `parse_1` names, no
table), posted as the editor posts it: each manifest's text as a
part, and every file of `package.yaml` and of its table entries as a part
of the one source, with `bach/alignment.csv`, which the editor sends once
the server named it (it reads no Parquet, so it cannot know a parse's
source file before). What proves the route right is what a person sees who
unpacks the zip into a clone of the source package and reads `git diff`: a
file whose content did not change comes out byte for byte, so the tests
compare the SHA-256 of every zip entry with the source file's, and where
content changes they compare the tables row by row with the source's,
never with the server's own output. What proves that a package stands
alone is that every local file its manifests' resources and its parses
name lies in the zip, at the path the manifest or the parse names it by
from the package root, byte for byte the source's file; and that a request
not carrying such a file is answered with no zip pointing at nothing.

`take.flac` below is a file of the bytes `fLaC take` posted beside the
fixture's files, and "bach with a recording" the fixture's `bach.tts.yaml`
with a third resource after `#resource_2`, in canonical YAML: `id:
"#resource_3"`, `media_type: audio/flac`, `timelines: ["#dpt_1"]`, `type:
Audio`, `url: take.flac`
(a resource no table, by the format's rule).

| Case | Answer |
| --- | --- |
| both manifests, unchanged | 200 `application/zip`; the entries, in this order, `package.yaml`, `bach.tts.yaml`, `handel.tts.yaml`, `bach/alignment.csv`, `registry.parquet`, `tables/MatchClaim/part_a.parquet`, `tables/MidiNote/part_a.parquet`, `tables/ScoreNote/part_a.parquet`, `tables/ScoreNote/part_b.parquet`, `tables/parses.parquet`, each the source file's SHA-256; every entry stored, dated 1980-01-01 00:00:00; two equal requests answer equal bytes |
| both manifests, `bach/alignment.csv` not posted | 422 at `["sources"]`, `the parses name source files the request does not carry: 'bach/alignment.csv' of source 0`, and `needed` `[{"source": 0, "path": "bach/alignment.csv"}]` (no `problems`) |
| both manifests, `bach/alignment.csv` not posted and the source stating `absent: ["bach/alignment.csv"]` | 200; the entries of the unchanged case but `bach/alignment.csv`, each the source file's SHA-256: the format lets a package leave a parse's source file out, and the source package did |
| bach with a recording and handel, `take.flac` posted | 200; the entries of the unchanged case with `take.flac` last (after `tables/parses.parquet`, by path), its bytes `fLaC take`; `bach.tts.yaml` the posted text byte for byte |
| bach with a recording, its URL `https://example.org/take.flac`, and handel, nothing more posted | 200, the entries of the unchanged case: a remote resource is carried by no package |
| bach with a recording and handel, `take.flac` not posted | 422 at `[]`, `the resource '#resource_3' of 'bach.tts.yaml' names 'take.flac', but source 0 holds not the file 'take.flac'` |
| bach with a recording whose URL is `../take.flac`, and handel | 422 at `[]`, `the resource '#resource_3' of 'bach.tts.yaml' names '../take.flac', which leads outside its package` |
| the same with the URL percent-encoded, `%2e%2e/take.flac`, and `bach%2F..%2F..%2Ftake.flac` | the same refusal naming the URL as stated: a URL is decoded before it is resolved, so an encoded `..` or `/` leads outside as a plain one does |
| bach with a recording whose URL is `.git/hooks/pre-commit`, that file posted; once with handel (a whole package), once bach alone (composed) | 422 at `[]`, `the file '.git/hooks/pre-commit' of source 0 would lie at '.git/hooks/pre-commit', a hidden path no package holds`: a person unpacks the zip into a git clone, so no entry may write into its `.git` folder |
| the fixture's `tables/parses.parquet` with `parse_1`'s `source` one of `https://example.org/alignment.csv` (absolute), `../alignment.csv` (outside the package), `c%3Ax.csv`, `a%00b.csv`, `a\b.csv` (decoding to a colon, a NUL character, a backslash), `.` and the empty string (naming no file), and `.cache/alignment.csv` (hidden); `bach/alignment.csv` not posted, nothing stated absent; once both manifests (a whole package), once `bach.tts.yaml` alone (composed) | 200, never a `needed` refusal: no request could carry such a file, and the format lets a package leave a parse's source file out. The whole package's entries are those of the stated-absent case, each the posted file's SHA-256; the composed one's Parse table names `parse_1`'s `source` as stated |
| the same with `parse_1`'s `source` `.cache/alignment.csv` and that file posted; both rules | 422 at `[]`, `the file '.cache/alignment.csv' of source 0 would lie at '.cache/alignment.csv', a hidden path no package holds` |
| `bach.tts.yaml`'s `name: Bach` edited to `name: Bach edited` | only `bach.tts.yaml` differs, and it is the posted text byte for byte; every other entry is the source's SHA-256 |
| `bach.tts.yaml`'s resource `#resource_2` renamed `#resource_9` | `bach.tts.yaml` (the posted text) and `registry.parquet` differ, the registry's non-event rows rebuilt: its rows equal the source's but the row `resource_2` at `bach.tts.yaml`, which is `resource_9`; every other entry is the source's SHA-256 |
| both manifests, `bach.tts.yaml` exported as `bach_moved.tts.yaml` | `package.yaml` is the source's with the one line `url: bach.tts.yaml` now `url: bach_moved.tts.yaml`; the registry's non-event rows of `bach.tts.yaml` lie at `bach_moved.tts.yaml`; the tables' entries are the source's SHA-256 |
| a source listing `pieces/bach.tts.yaml` (the fixture's `bach.tts.yaml`, its table resources written `../tables/MatchClaim/` and `../registry.parquet`) and `handel.tts.yaml`, both exported, bach as `bach.tts.yaml` | `bach.tts.yaml` is the fixture's file byte for byte (the resources rewritten to name the same tables from the root, in canonical YAML); `package.yaml` is the fixture's |
| the same with bach with a recording, `take.flac` posted at `pieces/take.flac`; once with handel (a whole package), once bach alone (composed) | `bach.tts.yaml` is the text of bach with a recording but the one line `url: pieces/take.flac` (the recording's URL rewritten to name the same file from the root, the tables' as above), and composed also `url: tables/registry.parquet` (the composed registry); the entry `pieces/take.flac` is `fLaC take` |
| bach with a recording in RFC 8785 JSON as `bach.tts.json`, from `pieces/bach.tts.json` (its table resources as above), alone | the entry `bach.tts.json` is RFC 8785 JSON (`serialization_of` it is `jcs`) and its value the posted one with the URLs `tables/MatchClaim/`, `tables/registry.parquet` and `pieces/take.flac`: a rewritten manifest stays in the serialization its text is in |
| the fixture with its registry a folder of parts: `registry/part_a.parquet` its 17 non-event rows and `registry/part_b.parquet` its 16 event rows, each written by TimeToShare's `write_registry`, named `registry/` by `package.yaml` and by both manifests' Registry resources; both manifests, `bach.tts.yaml`'s resource `#resource_2` renamed `#resource_9` | the non-event rows rebuilt in the part holding them: the parts' rows, read as one table, equal the source's but the row `resource_2` at `bach.tts.yaml`, which is `resource_9`; `registry/part_a.parquet` differs, and every other entry, `registry/part_b.parquet` among them, is the posted file's SHA-256 |
| the same folder of parts, `bach.tts.yaml` alone (its Registry resource naming `registry/`) | byte for byte the zip of `bach.tts.yaml` alone from the fixture as it is: a registry in parts is read as one table, and the composed package's registry is one file, `tables/registry.parquet`, which the manifest's resource is rewritten to name |
| `bach.tts.yaml` alone, `bach/alignment.csv` not posted | 422 at `["sources"]` with `needed` `[{"source": 0, "path": "bach/alignment.csv"}]`, as for the whole package; stated `absent`, the package of the next case without the entry `bach/alignment.csv` |
| `bach.tts.yaml` alone | a composed package, every table in `tables/` as timetoalign lays a package out: the entries `package.yaml`, `bach.tts.yaml`, `bach/alignment.csv` (the fixture's bytes), then the MatchClaim, ScoreNote and Parse tables and `tables/registry.parquet`: every file after the manifests by path; `package.yaml` lists `bach.tts.yaml` and `Registry tables/registry.parquet`, `Parse tables/parses.parquet`, `MatchClaim tables/MatchClaim/`, `ScoreNote tables/ScoreNote/`, in this order, and no name (no MidiNote table: Bach holds no MidiNote); `bach.tts.yaml` is the posted text but the one line `url: registry.parquet`, now `url: tables/registry.parquet` (its other resources already name these tables); the registry holds the 9 non-event rows of `clt_1`, `dpt_1`, `resource_1`, `resource_2` at `bach.tts.yaml`, `claim_1`, `claim_2`, `claim_5`, `parse_1`, `parse_3`, and the 8 event rows `note_1` to `note_4` and `projection_1`, `projection_2`, `projection_7`, `projection_9`, each equal to the source's row but the `location` of a note, `tables/ScoreNote/`; the MatchClaim table `claim_1`, `claim_2`, `claim_5`, the ScoreNote table `note_1` to `note_4` (from both parts of the source's folder), the Parse table `parse_1` (its `source` `bach/alignment.csv`, as the source states it) and `parse_3`, each row equal to the source's; the MatchClaim and ScoreNote tables one file each, named `part_` and 13 base-36 characters |
| both manifests from a source with no `package.yaml` (the fixture's files but `package.yaml`, its registry posted at `tables/registry.parquet` and both manifests' Registry URLs naming it), every file posted | a composed package (no source package lists the manifests): the entries `package.yaml`, `bach.tts.yaml`, `handel.tts.yaml`, `bach/alignment.csv`, then one file each in `tables/MatchClaim/`, `tables/MidiNote/` and `tables/ScoreNote/`, `tables/parses.parquet` and `tables/registry.parquet`: every table in `tables/`; `package.yaml` at the top lists `bach.tts.yaml` and `handel.tts.yaml` and the tables `Registry tables/registry.parquet`, `Parse tables/parses.parquet`, `MatchClaim tables/MatchClaim/`, `MidiNote tables/MidiNote/`, `ScoreNote tables/ScoreNote/`, in this order; both manifests the posted texts byte for byte (their resources already name these tables); the registry the source's 33 rows, each ID's row equal to the source's |
| a folder with no `package.yaml` holding the fixture's files but `package.yaml`, its registry at `tables/registry.parquet` (written by TimeToShare's `write_registry`, the non-event rows of Handel's manifest at `manifests/handel.tts.yaml`), `bach.tts.yaml` at the top, its Registry URL `tables/registry.parquet`, and `handel.tts.yaml` at `manifests/handel.tts.yaml`, its URLs `../tables/registry.parquet` and `../tables/MatchClaim/`; posted as the editor first posts it: both manifests' texts, the registry and `tables/MatchClaim/part_a.parquet`, the tables the manifests' resources name | Handel's root is the top folder, the nearest one holding the manifest and every table it names, so nothing leads outside its package. 422 at `["sources"]`, `the registries locate tables the request does not carry: 'tables/ScoreNote/' of source 0, 'tables/MidiNote/' of source 0, 'tables/parses.parquet' of source 0`, `needed` those three in that order (the registry's order: Bach's notes on `clt_1`, Handel's on `clt_2`, then the Parse table its Parse rows locate), the folders ending in `/`: the editor reads no Parquet, so it cannot know a table only the registry locates. Posted again with every file of those tables, 422 with `needed` `[{"source": 0, "path": "bach/alignment.csv"}]` and the message of a parse's source file not posted; posted with it as well, a composed package with the entries of the previous case in the same order, `package.yaml` at the top listing `bach.tts.yaml` and `handel.tts.yaml` and the same five tables; `bach.tts.yaml` the posted text, `handel.tts.yaml` the fixture's file but the one line `url: tables/registry.parquet` (its URLs rewritten from the package root); the registry the fixture's 33 rows, each ID's row equal to the fixture's (Handel's non-event rows back at `handel.tts.yaml`, where the package holds it), and the Parse, MatchClaim, ScoreNote and MidiNote tables each the source's rows |
| the same, the second request stating `tables/MidiNote/` absent | 422 at `[]`, `the event 'note_5' of source 0 names its content at 'tables/MidiNote/', a table the source does not hold` |
| the fixture, `bach.tts.yaml` alone (composed), its `package.yaml` without the entry of `tables/ScoreNote/` and no file of that folder posted: a table the registry locates that `package.yaml` does not list, which the editor never sends | 422 at `[]`, `the event 'note_1' of source 0 names its content at 'tables/ScoreNote/', a table the source does not hold`, no `needed`: only a manifest no `package.yaml` lists is asked for the tables its registry locates, since a `package.yaml` lists every table of its package |
| the same with `tables/parses.parquet` in place of `tables/ScoreNote/` | 422 at `[]`, `the events of source 0 name the parse 'parse_3', which no Parse table of the source holds` (the first parse its registry rows name), no `needed`, for the same reason |
| `bach.tts.yaml` from one source and `handel.tts.yaml` from another (both the fixture) | a composed package of every row of the fixture once: 33 registry rows, 3 parses, 5 MatchClaims, 4 ScoreNotes and 3 MidiNotes, each ID's row equal to the source's; the package's name the header's `name`, `Two sources`; `bach/alignment.csv` once, though both sources carry it |
| the same, both manifests with a recording (handel's of its timeline `dpt_2`), `take.flac` posted in both sources | `take.flac` once, `fLaC take`; with `fLaC other` in the second source, 422 at `[]`, `the file 'take.flac' of source 1 would lie at 'take.flac', where a file lies already` |
| the same with bach's recording at `a` and handel's at `a/b`, each posted in its own source; and the other way round | 422 at `[]`, `the file 'a/b' of source 1 would lie at 'a/b', below the file 'a'`; the other way round `the file 'a' of source 1 would lie at 'a', the folder of the file 'a/b'`: each refusal names both paths |
| `solo.tts.yaml`, a manifest of no source with the one timeline `dpt_1` and the recording's resource alone | 422 at `[]`, `the resource '#resource_3' of 'solo.tts.yaml' names 'take.flac', but the manifest has no source` |
| `bach.tts.yaml` from one source and again, as `bach_again.tts.yaml`, from another | 422 at `[]`, the message `tables/registry.parquet: ` and the check's first problem's message; `problems` the check's, each `{code, file, row, column, message}`, the first `duplicate_id` in `tables/registry.parquet` |
| the file name `bach.tts.yaml` given twice | 422 at `["manifests", 1, "file"]`, `the file name 'bach.tts.yaml' is given twice, first by manifest 0` |
| the file name `pieces/bach.tts.yaml`, and `bach.yaml` | 422 at `["manifests", 0, "file"]`, `a manifest lies at the package's root as <name>.tts.yaml, <name>.tts.yml or <name>.tts.json, not '<file>'` |
| a manifest's `text` 9 in a body of parts 0 to 4 | 422 at `["manifests", 0, "text"]`, `part 9 is out of range: the body holds the parts 1 to 4`; `0`, the header, likewise `part 0 is out of range: …` |
| a source's file at part 9 | 422 at `["sources", 0, "files", "registry.parquet"]`, the same message |
| a manifest's `source` 1 with one source | 422 at `["manifests", 0, "source"]`, `source 1 is out of range: the header lists the sources 0 to 0` |
| `bach.tts.yaml` alone, `registry.parquet` not posted | 422 at `[]`, `the resource '#resource_2' of 'bach.tts.yaml' names 'registry.parquet', but source 0 holds not the file 'registry.parquet'` |
| an empty body; a header that is no JSON | 422 at `[]`, `the body holds no header`; `the header is no JSON text` |
| a source's file posted at `D:x`, `C:\x`, `\\host\x` or `a\b` (beside the fixture's files) | 422 at `["sources", 0, "files", <path>]`, `<path> is no path relative to the source's root`, the path quoted as Python quotes it: a backslash and a colon are refused in every posted path, since Windows reads them as a separator and a drive |
| a manifest's `path` `D:bach.tts.yaml` | 422 at `["manifests", 0, "path"]`, `'D:bach.tts.yaml' is no path relative to the source's root` |
| the file name `D:evil.tts.yaml` | 422 at `["manifests", 0, "file"]`, the message of a file name no manifest's at the root, `not 'D:evil.tts.yaml'` |
| the fixture's files and a file at `tables/MatchClaim` | 422 at `["sources", 0, "files", "tables/MatchClaim"]`, `'tables/MatchClaim' is a file and the folder of 'tables/MatchClaim/part_a.parquet'` |
| a source's `absent` `"bach/alignment.csv"` (no list); `["D:x"]` | 422 at `["sources", 0, "absent"]`, `'absent' is a list of paths`; at `["sources", 0, "absent", 0]`, `'D:x' is no path relative to the source's root` |

**The root of a manifest alone.** The function the route finds a root by
for a manifest no `package.yaml` lists is tested on its own, against
TimeToShare's `package_root_of`, which defines it: the nearest folder
holding the manifest and every file or folder its table resources name
by a relative URL, a folder URL naming the folder itself (never the
folder above it), a fragment no part of the path; a URL with a scheme, a
host, a query or a path from `/`, or one leading above the source's top,
moves the root nowhere. For the manifest `top/sub/m.tts.yaml` with one
Parse resource: `/data/t.parquet`, `https://example.org/t.parquet`,
`../t.parquet?v=2` and `../../../t.parquet` give `top/sub`; `./` gives
`top/sub` (was `top`); `../` and `../t.parquet#part` give `top` (`../`
was the source's top); `../../t.parquet` gives the source's top.

**Where the server writes.** The server reads the posted files with
TimeToShare's readers, which read files on disk, so it writes them into a
temporary folder it makes for the request, and the package it composes into
another one there. Every file it writes and every entry of the zip passes
one function, which refuses a path that, resolved with every link
followed, lies outside the folder it is written to, and refuses every form
a request may not name (`../x`, `a/../../x`, `/x`, `D:x`, `a\b`, an empty
path), 422 at `[]` with `<path> names no place in the folder of the
request`; tested on its own on those paths and on `l/x`, `l` a link in the
folder to a folder outside it (skipped where links need a privilege), and
answering `<folder>/a/b` for `a/b`. Through the route, what proves it is a
request that tried, the one that wrote outside the folder before:
`bach.tts.yaml` alone from the fixture whose registry's rows of the kind
`ScoreNote` name another kind K and lie at `tables/Evil/`, the registry
otherwise the fixture's (written by pyarrow with its schema), and a file
`tables/Evil/a.parquet` holding the fixture's ScoreNotes without type
metadata, which the reader takes as a table of any type. For K the path of a folder outside the temporary folder,
reached by twenty `../` and the test's own folder `pwn`, and for `../x`,
`a/b`, `a\b`, `..`, `.`, the empty name, `D:x` and `.hidden`, the answer
is 422 at `[]`, `the event 'note_1' of source 0 is of the kind <K>, which
names no folder of the package's tables` (K quoted as Python quotes it):
a kind names a folder of the composed package, `tables/<kind>/`, so it is
one plain segment of a path. Afterwards nothing lies at `pwn`, and the
system's temporary folder, a fresh one for the test, is empty again.

**Readers' errors.** A posted file a reader cannot read is refused 422,
never answered 500, and the answer never names the server's temporary
folder: `bach.tts.yaml` alone with `tables/ScoreNote/part_a.parquet` (or
`registry.parquet`) the seven bytes `garbage` answers at `[]` `the table
'tables/ScoreNote/' of source 0 cannot be read: <reason>` (`'registry.parquet'`
for the registry), the reason pyarrow's own message for those bytes read
as a Parquet file (its words, not the server's). Both manifests with the
fixture's `package.yaml` stating `integrity: {algorithm: md6, digest:
"00"}` for `bach.tts.yaml` answer 422 at `[]` `package.yaml states the
integrity of 'bach.tts.yaml' by the algorithm 'md6', which the server
cannot compute`.
`bach.tts.yaml` alone with TimeToShare's registry writer replaced by one
raising `OSError` `[Errno 28] No space left on device: '<file>'`, `<file>`
the path it was given in the server's temporary folder, answers 422 at
`[]` `the registry cannot be written: [Errno 28] No space left on device:
'tables/registry.parquet'`: the folder is taken out of the writer's message.

**Encoded paths.** A URL in a manifest or `package.yaml` names its file
percent-encoded, as the format reads URLs, and the server finds the file
it decodes to. The subfolder case above passes as well with the folder
`stücke mit raum/`, listed as `st%C3%BCcke%20mit%20raum/bach.tts.yaml`,
`bach.tts.yaml` and `package.yaml` again the fixture's files byte for byte.
`bach.tts.yaml` alone, from the fixture with its registry posted at
`Ä dir/registry.parquet` and named `%C3%84%20dir/registry.parquet` by
`bach.tts.yaml`'s resource and by `package.yaml`'s Registry entry, answers
byte for byte the zip of `bach.tts.yaml` alone from the fixture as it is. A URL's
segments are resolved one by one, every decoded character kept: bach
with a recording whose URL is `%74ake.flac%00.txt`, and handel, `take.flac`
posted, answers 422 at `[]` `the resource '#resource_3' of 'bach.tts.yaml'
names '%74ake.flac%00.txt', but source 0 holds not the file
'take.flac<NUL>.txt'` (a NUL character there), never the file `take.flac`,
at which a path reader ending at the NUL would stop.

**Public mode.** A public server bounds the posted Parquet files as a
posted MatchClaim table, counted over all files of all sources together:
with a row bound of 48 (the fixture's 33 registry rows, 3 parses, 5
MatchClaims and 4 plus 3 notes) the whole fixture answers as a local
server does, byte for byte; with 47 it is refused 413 `table of more than 47
rows`, without a file decoded (pyarrow's batch and table readers replaced by
ones failing the test). Every posted file Parquet's reader opens is counted,
whatever its name: `bach.tts.yaml` alone with the fixture's registry posted
as `registry.bin`, which its resource and `package.yaml` name, answers with
a bound of 48 as a local server does and is refused 413 with 47. The body
bound covers the carried files: bach with a recording and handel, with
`take.flac`, answers with a body limit of exactly the request's length as
a local server does, and one byte less is refused 413 with the server's
body-limit message. The route takes its body as the other computing
routes do, so a held export leaves health answering (`test_app.py`).

## Recorded answers

The client package's tests replay the server's answers instead of a
running server: `scripts/record_answers.py [folder]` sends every route the
client calls one fixed request through the application, in process, and
writes each answer's body byte for byte to
`app/packages/client/tests/data/<name>.answer.bin` (or into the folder
given). The requests are the cases the client's tests README derives:
`GET /api/health`; `POST /api/measure-maps` with `data/`'s copy of
`group_measure_map.minimal.yaml`; `POST /api/flows` with TimeToShare's
fixture `flow/sonata_exposition.minimal.yaml` and its timeline `score`, and
once more with `flow/ossia.minimal.yaml`, `score` and the convention
`default` (two recordings of one route: the second holds findings);
`POST /api/flows/flow-maps` with `flow/da_capo_al_fine.minimal.yaml` and
`score`; with TimeToShare's table fixture as it
is, `POST /api/match-claims`, the provenance of `claim_6`, `claim_15`,
`claim_1`, A's belief `false` in `claim_6` on 2026-11-22, the events of
`claim_1`, `claim_11`, `claim_12`; `POST /api/match-claims` once more with
the fixture's table posted as two files, its rows 0 to 8 and 9 to 17 each
written by pyarrow with the fixture's schema (`match-claims-folder`, a
folder table, whose answer is the first one's byte for byte, which the
test asserts too); and below a root made for the run, the
listing of `sub dir/ä` (a folder `d`, a file `a.yaml`), the file `a.yaml`
holding `x: 1` and the write of `y: ä` into `sub/new.tle.json`; and
`POST /api/packages` with TimeToShare's package fixture `shared/`, both
manifests exported unchanged from the one source, carrying the source file
`bach/alignment.csv` its parse names, as the editor sends the request once
the server named that file (`packages`, a zip of the fixture's files, which
stores them byte for byte). A route that
does not answer 200 stops the script. The MusicBrainz routes are the
editor's lookup, not the client's, and replay their own recordings.

Two facts are proved. **Every recording is the route's answer:** the test
runs the script into a temporary folder and compares each file with the
committed one byte for byte, so a change of an answer fails until it is
recorded again. Two exceptions: the health answer, whose values are the
installed versions, is compared by its member names and the JSON type of
each value (a string each, `files` a boolean), since a version moves with every release
and the answer's form does not; and a Parquet answer (the belief route's)
is compared as a table, with its columns, values, schema and field metadata
and the footer's key/value metadata, since its footer also names the
writing library's version (`parquet-cpp-arrow version …`), and a pyarrow
upgrade must not fail a test while no answer changed. The folder holds exactly the recordings
the script writes, no stale file. **Every route the client calls is
recorded:** the methods and paths of the application's routes below
`/api/`, the MusicBrainz ones aside, are exactly the recordings' methods
and paths, so a new route without a recording fails.

## The command

**The port.** Without `--port`, `tilie` listens on port 8000, so that the
editor keeps one address from run to run and the browser keeps what it
remembers for that address (the identity that asserts the viewer's links,
for one); when 8000 cannot be bound, it listens on a free port instead and
says so on stderr: `tilie: port 8000 is in use, so the server runs on port
<port>; the browser remembers the editor's settings, your identity among
them, for each port apart`. A port is free when it can be bound as the
server binds it, with `SO_REUSEADDR` outside Windows, so that the
connections of a run just stopped do not hold it. The choice is proved on
its own with a default the test controls: a port the test found free is
chosen as it is, without a notice; a port the test holds listening gives
another port, one the test can then bind, and that notice exactly; a port
given with `--port` is kept even while it is held, without a notice (the
server then fails to start, as below). The command itself, run with
`--check` and no `--port` while port 8000 is held (by the test, or by
another process already), exits 0, prints the health JSON and on stderr
exactly the notice, naming a port other than 8000.

`tilie --check` against a built editor prints the health JSON and nothing
on stderr, exit code 0; without a built editor it prints `tilie --check
failed: GET / answered 503: {"detail":"app not built"}` with exit code 1; on
an occupied port it ends with `tilie: could not start the server on
127.0.0.1:<port>`, exit code 1.

The long-running command prints `http://127.0.0.1:<port>/#token=<token>`,
the token 43 URL-safe characters. Requesting that URL, as a browser would,
sends no fragment, and an authorized health request with the token as the
bearer succeeds; the complete output then holds exactly the access lines
`GET / HTTP/1.1` 200 and `GET /api/health HTTP/1.1` 200, and the token
only once, in the printed URL.

**What to open.** `tilie PATH` names what the editor opens, as a desktop
program is started with a file: a folder, or a file whose name ends (in
any case) in `.yaml`, `.yml` or `.json` (a `package.yaml`, a manifest, a
workspace file `.tle.json`). The command line is proved in process,
through the option parser and the function writing the editor's address
from what it parsed, with a temporary folder `T` holding `scores/a.tts.yaml`,
`scores/w.tle.json`, `scores/package.yaml`, `scores/notes.txt`, a folder
`sub dir/ä` holding `m.yaml`, and a symbolic link `link.yaml` in `T` to
`scores/a.tts.yaml`; the token is `tok`, the base address
`http://127.0.0.1:8000`. Each refusal exits with code 2, prints nothing on
stdout, and ends stderr with the line given, after argparse's usage line:

| Command line | Root | Address |
| --- | --- | --- |
| (no `PATH`) | the home folder | `http://127.0.0.1:8000/#token=tok`, as before |
| `T/scores` | `T/scores` | `…/#token=tok&folder=scores`: the root itself has no `open` |
| `T/scores/a.tts.yaml` | `T/scores` | `…/#token=tok&folder=scores&open=a.tts.yaml` |
| `T/scores/package.yaml`, `T/scores/w.tle.json` | `T/scores` | `open=package.yaml`, `open=w.tle.json` |
| `T/sub dir/ä/m.yaml` | `T/sub dir/ä` | `…&folder=%C3%A4&open=m.yaml`: percent-encoded as UTF-8 |
| `--root T T/sub dir/ä/m.yaml` | `T` | `…&folder=<T's last segment>&open=sub%20dir/%C3%A4/m.yaml`: `/` kept |
| `--root T T` | `T` | `…&folder=<T's last segment>`, no `open` |
| `T/link.yaml` | `T/scores` | `open=a.tts.yaml`: a link is followed before the root is taken |
| `--root T/scores T/link.yaml` | `T/scores` | `open=a.tts.yaml`: the link's target lies in the root |
| `T/missing.yaml` | refused | `tilie: error: argument PATH: '<given>' is no existing folder or file` |
| `T/scores/notes.txt` | refused | `tilie: error: argument PATH: '<given>' is no folder, package.yaml, manifest (.yaml, .yml, .json) or workspace file (.tle.json)` |
| `--root T/scores T/sub dir/ä/m.yaml` | refused | `tilie: error: argument PATH: '<given>' does not lie in the root '<T/scores>'` |
| `--root T/scores T/scores/..` | refused | the same message: `..` is resolved before the check |
| `--public-host tilie.example.org T/scores` | refused | `tilie: error: argument PATH: not allowed with argument --public-host` |
| `/`, and `--root / T/scores` | refused | `tilie: error: argument PATH: the root has no name`: the editor names the folder it opens by the root's last segment, and the file system's root has none |

**A manifest's package.** Without `--root`, a manifest file's root is the
root of the package it lies in, so that the editor reaches the tables its
package lists beside it: the nearest folder, at or above the file's own,
whose `package.yaml` lists the file among its `manifests` (an entry's
`url` resolved from that folder, percent-decoded, links followed, equal to
the file's resolved path); else the file's own folder. A `package.yaml`
and a workspace file are no manifests and keep their own folder. The
cases lie in a temporary folder `P` holding `pkg/package.yaml`, which
lists `bach/m.tts.yaml`, `st%C3%BCcke/n.tts.yaml` and `inner/x.tts.yaml`;
`pkg/inner/package.yaml`, which lists `x.tts.yaml`; `pkg/bach/m.tts.yaml`,
`pkg/bach/unlisted.tts.yaml`, `pkg/bach/w.tle.json`,
`pkg/stücke/n.tts.yaml`, `pkg/inner/x.tts.yaml`; `broken/package.yaml`,
which is no YAML, and `broken/b.tts.yaml`; and a link `P/linked.tts.yaml`
to `pkg/bach/m.tts.yaml` (skipped where links need a privilege):

| Command line | Root | Fragment after the token |
| --- | --- | --- |
| `P/pkg/bach/m.tts.yaml` | `P/pkg` | `&folder=pkg&open=bach/m.tts.yaml` |
| `P/pkg/stücke/n.tts.yaml` | `P/pkg` | `&folder=pkg&open=st%C3%BCcke/n.tts.yaml`: the listed URL is decoded |
| `P/pkg/inner/x.tts.yaml` | `P/pkg/inner` | `&folder=inner&open=x.tts.yaml`: the nearest listing wins |
| `P/pkg/bach/unlisted.tts.yaml` | `P/pkg/bach` | `&folder=bach&open=unlisted.tts.yaml`: no listing names it |
| `P/pkg/bach/w.tle.json`, `P/pkg/package.yaml` | `P/pkg/bach`, `P/pkg` | `&folder=bach&open=w.tle.json`, `&folder=pkg&open=package.yaml` |
| `P/broken/b.tts.yaml` | `P/broken` | `&folder=broken&open=b.tts.yaml`: a listing that cannot be read lists nothing |
| `P/linked.tts.yaml` | `P/pkg` | `&folder=pkg&open=bach/m.tts.yaml`: the link is followed first |
| `--root P/pkg/bach P/pkg/bach/m.tts.yaml` | `P/pkg/bach` | `&folder=bach&open=m.tts.yaml`: a root given is kept |

The settings built with a `PATH` and no `--root` hold the resolved root
the table names; the token stays in the fragment, never in a path or a
query. Started as a process with `T/scores/a.tts.yaml` and a built editor,
the long-running command prints exactly
`http://127.0.0.1:<port>/#token=<token>&folder=scores&open=a.tts.yaml`,
and `GET /api/files?path=a.tts.yaml` with that token answers the file's
bytes: the root is the file's folder.

SIGINT, SIGINT to a command started as a background job (which inherits
SIGINT as ignored, as every background job of a non-interactive shell
does), and SIGTERM each end the run within five seconds with exit code 0,
nothing more on stdout and exactly uvicorn's startup and graceful-shutdown
lines on stderr. Whatever the outcome, every test stops the process it
started before it ends: one that outlives the deadline, or one the signal
cannot be sent to, is killed, so a failure can neither stall the suite nor
leave a server running after it. These signals are POSIX ones: Windows
cannot send SIGINT to another process, nor start one with SIGINT ignored,
and ends one at SIGTERM without a graceful shutdown, so the tests that stop
the long-running command with a signal (this one and the access log's
above) run only on POSIX systems (CI runs them on Linux).

## Release version check

`scripts/check_versions.py --tag vX.Y.Z` succeeds only when the tag equals
the versions of `server/pyproject.toml` and `app/package.json`; a mismatch
names both files with their declared and expected versions, and a tag that
is not strictly `vX.Y.Z` (no `v`, a leading zero, a prerelease suffix, two
parts) is refused with `invalid release tag: <tag>; expected vX.Y.Z`, both
with exit code 1.
