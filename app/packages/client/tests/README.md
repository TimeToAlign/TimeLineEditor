# `@timetoalign/tilie-client` tests

The package is the editor's port to `tilie-server`: `connect({ url, token })`
returns a `Server` whose `health()` asks the server for its `Health`. The
oracle is the server's documented contract (the `GET /api/health` route and
the bearer rule of `AGENTS.md`); `fetch` is stubbed, so no request leaves
the process, and each test compares the exact arguments of the one `fetch`
call or the exact result.

1. **The request.** `health()` sends one request to the base URL with
   `health` appended: the page's relative base `api/` asks `api/health`, an
   absolute base asks below it. The `Authorization` header is
   `Bearer <token>` for a token, `Bearer ` for the empty token, and absent
   for `null`.
2. **The answer.** A 2xx answer resolves to its three members, `name`,
   `version` and `timetoalign`, compared whole, `timetoalign` a version
   string or `null` (the server imports no timetoalign: `"timetoalign":
   null` resolves with `timetoalign` `null`), and to `timetoshare` where
   the answer has one, a version string or `null` (the server imports no
   timetoshare), kept as it is, and to `files` where the answer has one,
   `true` or `false` (whether the server offers its file routes), kept as
   it is: `"files": false` resolves with `files` `false`, `"files": true`
   with `true`, and an answer without the member resolves without it
   (`files` undefined, which the editor reads as `true`, the answer of a
   server that does not name it); an extra member is dropped. The server's
   recorded answer (item 9) resolves to exactly its five members, four
   strings and `files` a boolean; its values are the versions of the server
   that recorded it, so the test compares the answer with the recording and
   the members' types, never a version written out.
3. **The two failures.** A `fetch` that rejects rejects with a
   `ServerError` of code `unreachable`, status `null`, the cause's message
   and the cause itself; an answer outside 2xx rejects with code `status`,
   the HTTP status and the message `<status> <status text>` (`502 Bad
   Gateway`, or `401` when the text is empty). A 2xx body that is not those
   three members (a member missing, a `name` or `version` no string, a
   `timetoalign` neither a string nor `null`, a list, `null`, text that
   is no JSON), whose `timetoshare` is neither a string nor `null`, or
   whose `files` is not a boolean (the string `"false"`, `null`) (2),
   rejects with code `status`, its status and the message "the health
   answer is not a name, a version and a timetoalign version".
   A server that takes the request and never answers is a third failure,
   the same to the editor as one it cannot reach: `health()` sends an
   `AbortSignal` with its request (so the request's init is the headers
   and that signal), and 10 seconds after the call, under fake timers and
   a `fetch` that never settles, it rejects with code `unreachable`,
   status `null` and the message "the server did not answer within 10
   seconds", the signal aborted. At 9,999 ms it has not settled: the test
   records the promise's state at both times, so a deadline earlier or
   later than 10 s fails.

4. **Measure maps.** `measureMaps(manifest)` takes a manifest's JSON text,
   as the schema package's writer spells it, and sends it unchanged as the
   body of one `POST` to the base URL with `measure-maps` appended, with
   `Content-Type: application/json` and the same `Authorization` rule as
   `health()`; the client never parses or rewrites a manifest. Each call
   sends exactly one request: asking once per version of a manifest is the
   caller's, and nothing is kept between calls. A 2xx answer of the route's
   form (the server's tests README, "Measure maps") resolves to its
   `measure_maps` list compared whole, rows included (the answer to the
   TimeToShare fixture `group_measure_map`, four rows, is the case, and
   the server's recorded answer to that fixture resolves to the same
   list); an
   answer outside 2xx rejects with code `status` and its status, so a
   server whose timetoalign cannot expand measure maps (501) rejects with
   status 501, which the editor tells apart from an unreachable server.
   The route states why it refuses (`{"detail": {"path", "message"}}`),
   and its message is the rejection's, as for the flow routes: the 501
   with "the installed timetoalign 1.2.0 cannot expand measure maps"
   rejects with that message, a 422 whose detail is `{path:
   ["measure_maps", 0], message: "the MeasureMap 'measuremap_1' counts
   measure 3 twice"}` rejects with that message and the refusal `{path:
   ["measure_maps", 0], message: …, problems: []}`; an answer outside
   2xx without such a body (no body) rejects with `<status> <status
   text>`, "422 Unprocessable Content" (no recorded answer of the server
   is a refusal, so these bodies are written in the test);
   a 2xx body not of that
   form (no `measure_maps` list, an entry without a string `id` or a `rows`
   list, a row whose `qstamp` is not a pair of safe integers or `null`, a
   row whose `count` is no safe integer, a number beyond 2^53 that JSON
   parsing would round) rejects with code `status`, its status and the
   message "the measure-maps answer is not a list of expanded measure
   maps". A row is checked member by member, so an answer the client
   accepts holds exact integers only. A row's `volta` is what the format
   lets a measure map write: `null`, the number of a pass from 1 on, or a
   non-empty list of distinct such numbers, and it resolves as the answer
   wrote it: `2` stays `2`, `[1]` stays `[1]`, `[3, 1]` stays `[3, 1]`. A
   `volta` that is none of these (`0`, `1.5`, `"1"`, `[]`, `[0]`,
   `[1, 1]`, `[1, 1.5]`, `[[1]]`) makes the answer malformed.

   A row's `offset_within_measure` is `null` where the measure map states
   no offset and a Fraction pair where it states one, a stated 0 included:
   the two are different statements (core reads `null` as "not stated",
   so a short first row stating none can be an anacrusis, and a stated
   `[0, 1]` as a row beginning where its bar begins), and the client keeps
   them apart. The fixture `group_measure_map` states no offset, so each of
   its four rows answers `null`. A row with `offset_within_measure` `null`
   and a row with `[0, 1]` are each accepted and resolve as written, compared
   whole with `toStrictEqual` (`null` stays `null`, `[0, 1]` stays `[0, 1]`,
   never one read as the other); an offset that is neither (`0`, `[0]`,
   `[0, 0]`) makes the answer malformed.

5. **MatchClaims.** `matchClaims(manifest, table)` takes a manifest's
   text and the MatchClaim table's files (a list of `Blob`s: the one
   `match_claims.parquet`, or the files of a folder) and sends one
   `POST` to the base URL with `match-claims` appended, with
   `Content-Type: application/octet-stream` and the `Authorization` rule
   above. Its body is the request of `decisions/0030-match-claims-answer.md`,
   compared byte for byte: the manifest's UTF-8 length as a little-endian
   32-bit integer (a manifest with a non-ASCII character counts bytes, not
   characters), the manifest's bytes, then for each file its length in
   bytes as a little-endian 32-bit integer and its bytes unchanged, in the
   order given. The cases are one file of nine bytes (`PAR1`, a zero,
   `PAR1`), two files (those nine bytes, then five: `PAR1` and 7), whose
   lengths 9 and 5 stand before each, and no file, which sends the
   manifest's part alone (the server refuses it: its tests README,
   "MatchClaims").

   A length prefix states 0 to 4,294,967,295 bytes, the most a 32-bit
   integer holds (that length is `ff ff ff ff`), and every route's parts
   share it. A part of 2^32 bytes or more, a negative length or one that is
   no integer (−1, 1.5) throws a `RangeError` with the message `a part's
   length is an integer from 0 to 4294967295, not <length>`, never a
   prefix that wraps around to a shorter length: a call given a file whose
   size is 2^32 rejects with that error (`not 4294967296`) and sends no
   request.

   The server's recorded answer to the fixture's table posted as two files
   (its rows 0 to 8 and 9 to 19, `data/match-claims-folder.answer.bin`) is
   byte for byte its recorded answer to the one file, and resolves to the
   same columns and beliefs: a folder's files are one table.

   The oracle of the answer is TimeToShare's table fixture `tables/0.2.0`,
   twenty MatchClaims read off by hand (the server's tests README,
   "MatchClaims", has the table and the rule of the MatchClaims drawn): `data/match-claims.answer.bin` is the
   server's recorded answer to it (item 9). Decoded, it resolves to `rows` 18, the claim IDs
   `claim_1` to `claim_18`, `notShown` exactly `[{id: "claim_19", reason:
   "3 nodes"}, {id: "claim_20", reason: "two nodes on one timeline"}]`
   (the two MatchClaims the columns cannot hold, which the
   editor reports), the timelines `clt_1` (fraction), `clt_2`
   (fraction), `cpt_1` (float), `dpt_1` (int), and every array compared
   whole with the values written in the test: the timeline numbers, the
   presence flags, each value column's positions, numerators and
   denominators (`15/2` on `clt_1` as 7.5, 15n, 2n; `5.25` seconds on
   `cpt_1` as 5.25, 0n, 0n), and the beliefs (actors
   `…0001-5109-3700`, `…0002-1825-0097`; offsets, actor and word numbers
   per belief). The arrays are views into the answer's one buffer, never
   copies: each one's `buffer` is the same object. The decoded columns
   are what core's anchor index takes: `anchorIndexOf` builds from them
   (it checks them against decision 0029 first) and gives the fixture's
   `expected.yaml` count of unique anchors (16 with nothing filtered).

   **The belief filter** is core's (`beliefMask`, tested there on these
   beliefs): for each of `expected.yaml`'s cases (nothing filtered, then
   `…0002-1825-0097` not false and true, `…0001-5109-3700` true) the
   anchor index built from the decoded columns under core's mask of the
   decoded beliefs has the case's count of unique anchors and potential
   MatchStamps (16 and 12, 15 and 12, 2 and 2, 1 and 1).

   **Refusals.** An answer outside 2xx rejects with code `status` and its
   status; a 422 whose body is `{"detail": {"path", "message",
   problems?}}` rejects with the server's message and that detail as the
   error's `refusal` (the check's problems listed), so the editor can say
   what is wrong with the table. A 2xx answer that is not of decision
   0030's layout rejects with code `status` and the message "the
   match-claims answer is not of the tilie-match-claims layout": fewer
   than four bytes, a header length beyond the answer, a header that is no
   JSON object, another `format` or `version` (2), other belief words, an
   array missing, out of bounds, at an offset that is not a multiple of
   eight, or of another length than its name requires (`a.timeline` of 17
   entries for 18 rows), claim IDs that are not `rows` lines, and a belief
   naming no actor of the header, a header without `not_shown`, and an
   entry of `not_shown` without its `reason`.

6. **Provenance and beliefs** (`decisions/0031-match-claim-provenance.md`).
   `matchClaimProvenance(manifest, table, claims)` sends one `POST` to the
   base URL with `match-claims/provenance` appended, and
   `believeMatchClaim(manifest, table, belief)` one to
   `match-claims/belief`, both with `Content-Type:
   application/octet-stream` and the `Authorization` rule above. Each body
   is compared byte for byte: the parameters' UTF-8 length as a
   little-endian 32-bit integer, the parameters as JSON (`{"claims":
   [...]}` in the order given; `{"claim", "actor", "belief", "date"}` in
   that order), then exactly the body `matchClaims` sends for the same
   manifest and files (one file is the case; the parts after the
   parameters are `matchClaimsRequest`'s, proved in item 5).

   The provenance answer's oracle is the server's (its tests README,
   "MatchClaim provenance and beliefs"): the answer to `claim_6`,
   `claim_15`, `claim_1` of TimeToShare's table fixture, the server's
   recorded answer (item 9), resolves to the three entries written in the
   test as that README lists them, compared whole,
   `claim_15`'s `null`, absent members absent. A 2xx body not of the
   route's form rejects with code `status` and the message "the provenance
   answer is not the provenance of the MatchClaims asked for": an answer
   for other IDs or in another order, one entry too few, a provenance that
   is neither `null` nor an object, a member of an unknown name, a
   `stated_by` that is no list of strings, a belief word that is none of
   the three, a belief's `note` that is no string. A refusal (422,
   `["claims", 1]`) rejects with the server's message and path.

   The belief answer is a Parquet file, which the client checks only for
   the four bytes `PAR1` at its start and at its end and hands on
   unchanged: the answer's bytes come back as a `Blob` of type
   `application/vnd.apache.parquet` holding exactly those bytes, the
   server's recorded answer (A's `false` in `claim_6`, item 9) among them. Fewer
   than eight bytes, or bytes without `PAR1` at either end, reject with
   code `status` and the message "the belief answer is not a Parquet
   file"; a refusal rejects with the server's message, path and problems
   (a succession problem listed).

7. **Events** (`decisions/0032-match-claim-events.md`).
   `matchClaimEvents(manifest, table, claims)` sends one `POST` to the base
   URL with `match-claims/events` appended, with `Content-Type:
   application/octet-stream` and the `Authorization` rule above. Its body
   is compared byte for byte: the parameters `{"claims": [...]}` behind
   their length (a little-endian 32-bit integer) as for the provenance
   route, then exactly the body `matchClaims` sends for the same manifest
   and files, nothing between them.

   The answer's oracle is the server's (its tests README, "MatchClaim
   events"): the answer to `claim_1`, `claim_11`, `claim_12` of
   TimeToShare's table fixture, the server's recorded answer (item 9),
   resolves to the three MatchClaims written in the test from that README,
   compared whole, each of exactly the members `id`, `nodes`,
   `certainty`, `is_synchronous`, each node read as `timeline_id`,
   `event_id`, `event_name`, `parse_id` (the answer's `start` and `end`
   cells are checked for form and not kept): `claim_1` `clt_1` `note_1`
   "C4" and `dpt_1` `projection_1` without a name, `claim_11` `dpt_1`
   `CHUNK_SENTINEL` named "downbeat 3" (a CHUNK node may name the position
   it states) and `cpt_1` `CHUNK_SENTINEL` without a name, `claim_12`'s
   second node `dpt_1` `NOMATCH_SENTINEL` (the MatchClaim table's reserved
   string for the NOMATCH sentinel), no name, and not synchronous. An event ID is always a string: a node naming no event
   holds one of the table's two reserved strings, `NOMATCH_SENTINEL` or
   `CHUNK_SENTINEL`, which the client passes on as it reads them, and
   `is_synchronous` is always a boolean, since the table's checks refuse
   a null in either. A 2xx body not of the route's form
   rejects with code `status` and the message "the events answer is not
   the events of the MatchClaims asked for": an answer for other IDs or in
   another order, one MatchClaim too few, a member missing or of an
   unknown name (`is_explicit`, and the former two sides' `timeline_a_id`),
   one node only, a node's member of an unknown name, an event ID that is
   a number or `null`, a start that is no object, an `is_synchronous` that
   is `null`, a certainty that is no number. A refusal (422, `["claims", 1]`) rejects
   with the server's message and path.

8. **Files** (`decisions/0033-server-file-access.md`). `fileCalls(transport)`
   gives the three calls of the server's file routes over `connect`'s
   transport: its headers, its request (which resolves a 2xx answer and
   rejects anything else with a `ServerError`, the server's refusal as its
   `refusal`, as items 3 to 7 prove) and its error for an answer not of a
   route's form. The tests stand a transport over the stubbed `fetch` in for
   `connect`'s, recording every request it is given, so what is proved is
   the calls' own part: the exact route, method, headers and body, that
   every call asks for the server's explained refusal, and how each answer
   is read.

   - `listFolder("sub dir/ä")` asks `folders?path=sub+dir%2F%C3%A4`, the
     path as one form-encoded query parameter, with the transport's headers
     and no other member of the request; `listFolder("")` asks
     `folders?path=`. The answer `{"path": "sub dir/ä", "entries":
     [{"name": "d", "kind": "folder"}, {"name": "a.yaml", "kind": "file"}]}`,
     the server's recorded answer (item 9), resolves to exactly that
     listing.
   - `readFile("a.yaml")` asks `files?path=a.yaml` and resolves to a `Blob`
     holding exactly the answer's bytes (`x: 1\n`, the recorded answer).
   - `writeFile("sub/new.tle.json", "y: ä\n")` asks
     `files?path=sub%2Fnew.tle.json` with method `PUT`, the transport's
     headers and `Content-Type: application/octet-stream`, and the string
     as its body, sent as UTF-8
     (six bytes); a `Blob` is sent unchanged. The answer `{"path":
     "sub/new.tle.json", "size": 6}`, the recorded answer, resolves to
     exactly that. The calls
     check no kind: the server reads only workspace, manifest and table
     files and writes only workspace files (`.tle.json`), which is why the
     cases name those.
   - Every call passes `explained` true, so a refusal (400 `path outside the
     root`, 403 `hidden files are not served`, 403 for a foreign kind, here
     "TimeLineEditor writes only workspace files", 404 `no such file`)
     reaches the caller with the server's message, and an answer outside
     2xx is never read.
   - A 2xx answer not of the route's form rejects with the transport's error
     for its status and the message "the folder answer is not a listing of
     the folder asked for" (another `path` than the one asked, an entry of
     another `kind`, an entry with a member more, `entries` no list, text
     that is no JSON) or "the write answer is not the file written" (another
     `path`, a `size` that is negative, fractional or a string).
   - `connect` gives its `Server` these calls over its own transport:
     `connect({url: "api/", token: "t"}).listFolder("sub")` asks
     `api/folders?path=sub` with exactly `{headers: {Authorization: "Bearer
     t"}}`, and a 400 answer `{"detail": {"path": ["path"], "message": "path
     outside the root"}}` rejects with a `ServerError` whose code, status and
     message are `status`, 400 and "path outside the root" and whose
     `refusal.path` is `["path"]`.

9. **Recorded answers.** The recorded answer an item above names is
   `data/<name>.answer.bin`, the body of the route's answer to one fixed
   request, byte for byte, written by the server's
   `scripts/record_answers.py`: `health`, `measure-maps`, `match-claims`,
   `match-claims-folder`,
   `match-claims-provenance`, `match-claims-belief`, `match-claims-events`,
   `folders`, `files-get`, `files-put`, `flows`, `flows-findings`,
   `flows-flow-maps` and `packages`, the requests being the cases of items
   2, 4 to 8, 10 and 11. The server's tests prove that each recording is
   still its route's answer and that every route the client calls has one
   (its tests README, "Recorded answers"); these tests prove the client
   reads each into the value its item writes out. A recording holds a
   body only: a test serving the recording of a file answer
   (`flows-flow-maps`, `match-claims-belief`, `packages`) adds the header
   `Tilie-Warnings: []` the server sent with it (item 12). A recorded answer the
   client's type disagrees with fails here, never quietly: no recording is
   edited by hand, and none is read through anything but the call it
   answers.

10. **Flows.** `flows(manifest, timeline, options?)` asks for the flows of
    one timeline of a manifest and `withFlowMaps(manifest, timeline,
    options?)` for the manifest with those flows written. Each sends one
    `POST`, to the base URL with `flows` and with `flows/flow-maps`
    appended, with `Content-Type: application/octet-stream` and the
    `Authorization` rule above. Each
    body is compared byte for byte: the parameters' UTF-8 length as a
    little-endian 32-bit integer, the parameters as JSON, then the
    manifest's text as UTF-8, unchanged (a manifest with a non-ASCII
    character is the case). The parameters are `{"timeline"}`, then
    `"convention"`, then the reading's `"believer"` and `"beliefs"` (core's
    reading: the editor's user and the states read, here `true` and
    `unlikely`, sent as the list it holds), in that order where the
    options give them; `withFlowMaps` takes no `convention` and, after the
    reading, `"actor"` and `"date"` (who asks for the flows to be written
    again, and on which day). An option not given is not sent.

    The answers' oracle is the server's (its tests README, "Flows"), whose
    own oracle is the flows TimeToShare states for its flow fixtures; the
    values below are copied from those expected-flows files by hand, their
    runs joined as the server joins them.

    - The recorded answer `flows` (the fixture `flow/sonata_exposition`,
      timeline `score`, no convention) resolves to: `timeline` `score`,
      `number_type` `fraction`; the atomic sections A `[0, 1]`–`[12, 1]`,
      B `[12, 1]`–`[16, 1]`, C `[16, 1]`–`[24, 1]`; `default` with the
      runs `[0, 16]`, `[0, 12]`, `[16, 24]` (each a pair of pairs over 1),
      the sections A, B, A, C and no finding; `single` with the runs
      `[0, 12]`, `[16, 24]`, the sections A, C and one finding,
      `never_played` at `[12, 1]` with `end` `[16, 1]` and the cause
      `single_playback` (going through once leaves B out, the `default`
      flow plays it) and timetoalign's sentence; `printed` with the run
      `[0, 24]`, the sections A, B, C and no finding. Compared whole.
    - The recorded answer `flows-findings` (`flow/ossia`, `score`, asked
      with the convention `default`) resolves to four atomic sections (A
      to 4, B to 12, C to 16, D to 24) and `default` alone: the run
      `[0, 16]`, the sections A, B, C and three findings, compared whole
      but for their sentences: `undetermined_target` at `[4, 1]`,
      `flow_ends_at_break` at `[16, 1]`, neither with an `end`, and
      `never_played` at `[16, 1]` with `end` `[24, 1]`. A finding's
      `message` is timetoalign's sentence: each is a string naming what
      it is about (`'jump_1'`, `'break_1'`, `[16, 24)`).
    - A value is read as the answer's `number_type` says. An answer of
      `int` (a timeline of 100 samples: sections A 0–60, B 60–100, the
      runs `[0, 60]`, `[0, 100]`, no finding in any flow) resolves with its
      integers; an answer of `float` (sections A 0–2.5, B 2.5–10) with its
      numbers.
    - A 2xx body not of the route's form rejects with code `status` and
      the message "the flows answer is not the flows of the timeline asked
      for": another `timeline` than the one asked; a `number_type` that is
      none of the three; conventions other than those asked (all three
      for no convention, a missing one, another one than the one asked);
      a value not of the number type (under `fraction` a bare number, a
      pair with denominator 0, a pair holding 2^53; under `int` 1.5 or a
      pair; under `float` a pair); a run of three values; a section of a
      flow that names no atomic section; a flow without `findings` (every
      flow has them, `printed`'s empty); a finding of an unknown `kind` or
      an unknown `cause`, with an unknown member or without its
      `message`; an unknown member of the
      answer or of a section; text that is no JSON.
    - `withFlowMaps` resolves to the answer's text, unchanged: the
      recorded answer `flows-flow-maps` (`flow/da_capo_al_fine`, `score`)
      resolves to exactly the recording's text, which, parsed in the test,
      is the manifest written: the timeline's Regions are named A and B,
      and the FlowMaps, their chunks read as the names of the Regions they
      name, are `default` A, B, A, `single` A, B and `printed` A, B, each
      read by its convention (the manifest lists them by the IDs the
      server mints, so their order is not the test's to fix). The
      client reads the text only to check that it is JSON holding an
      object with a `timelines` list; anything else (a list, an object
      without `timelines`, text that is no JSON) rejects with code
      `status` and the message "the flow-maps answer is not a manifest".
    - A refusal of either route (422 at `["timeline"]`, `the manifest has
      no timeline 'nothing'`) rejects with the server's message and path.

11. **Packages** (`decisions/0041-exporting-packages.md`, `packages.test.ts`).
    `exportPackage(header, parts)` posts to `<url>packages` with the
    token, when there is one, and `Content-Type: application/octet-stream`,
    one request whose body is the header's compact JSON (`JSON.stringify`)
    in UTF-8, then each of `parts` in order, every part behind its length
    (u32 little-endian), the parts' bytes as given and unread: for the
    header `{"name":null,"manifests":[{"file":"a.tts.yaml","text":1,"source":null,"path":null}],"sources":[]}`
    and the one part `name: Café\n` (12 bytes in UTF-8), the body is
    exactly the header's length, the header, `0c 00 00 00` and the text.
    The header names part `k + 1` for `parts[k]`, part 0 being the header;
    the client checks no index.
    - A 200 answer resolves to a `Blob` of type `application/zip` holding
      the answer's bytes unchanged: the recorded answer `packages` (the
      server's export of TimeToShare's package fixture `shared/`, both
      manifests unchanged from its one source, carrying the source file of
      its parse) is a zip whose stored entries are, in this order,
      `package.yaml`, `bach.tts.yaml`, `handel.tts.yaml`,
      `bach/alignment.csv`, `registry.parquet`,
      `tables/MatchClaim/part_a.parquet`, `tables/MidiNote/part_a.parquet`,
      `tables/ScoreNote/part_a.parquet`, `tables/ScoreNote/part_b.parquet`
      and `tables/parses.parquet`, each the
      fixture's file byte for byte (read from the TimeToShare checkout
      beside the repository, as CI lays it out).
    - An answer that does not start with a zip's signature (`PK` and
      `03 04`, or `05 06` for an empty zip) rejects with code `status`
      and the message "the package answer is not a zip".
    - A refusal rejects with the server's message and its `refusal`, its
      problems with their `file` where the package check names one: the
      answer `{"detail": {"path": [], "message": "registry.parquet: m",
      "problems": [{"code": "duplicate_id", "file": "registry.parquet",
      "row": 3, "column": ["id"], "message": "m"}]}}` rejects with status
      422, that message and that refusal; a problem whose `file` is no
      string makes the refusal unreadable, so the error's message is the
      status line and `refusal` is `null`.
    - A refusal naming the files an export needs holds them in `needed`:
      the answer `{"detail": {"path": ["sources"], "message": "m",
      "needed": [{"source": 0, "path": "bach/alignment.csv"}]}}` rejects
      with the refusal `{path: ["sources"], message: "m", problems: [],
      needed: [{source: 0, path: "bach/alignment.csv"}]}`; a refusal
      without `needed` has no such member (the refusals above); a needed
      file whose `source` is no integer, or whose `path` is no string,
      makes the refusal unreadable (`refusal` `null`).

12. **Warnings** (`warnings.test.ts`). Every computing route answers the
    Python warnings the library raised while it computed, a list of
    `{category, message}` in the order raised, `[]` when none was: as the
    member `warnings` of a JSON answer (measure maps, flows, provenance,
    events), as the member `warnings` of the MatchClaim table answer's
    JSON header, and as the response header `Tilie-Warnings`, the list as
    JSON, of a file answer (`withFlowMaps`, `believeMatchClaim`,
    `exportPackage`). The client and the server ship together, so the
    list is part of every such answer's form.
    - Each of the eight calls, answered with its route's form and the list
      `[{category: "UserWarning", message: "first"}, {category:
      "RuntimeWarning", message: "second"}]`, resolves to exactly what it
      resolves to without warnings (the value its item writes out: the
      recorded answer's value, the same blob bytes), and calls
      `connect`'s `warned` exactly once, with that list, compared whole,
      and the call's action: `measureMaps` "measure maps", `flows` "flow
      findings", `withFlowMaps` "flow maps", `matchClaims` "MatchClaim
      table", `matchClaimProvenance` "MatchClaim provenance",
      `matchClaimEvents` "MatchClaim events", `believeMatchClaim`
      "beliefs", `exportPackage` "package export". The answers are the
      recorded ones with the list put in (JSON members replaced, the
      MatchClaim header rewritten with its arrays' offsets kept, since
      they count from the first array after the header), so a value the
      list leaked into would differ from the recording's.
    - An empty list (every recorded answer) calls `warned` never; a
      `connect` without `warned` resolves the same with the list given.
    - A `warned` that throws (`Error("cannot report")`) does not fail
      the call: it still resolves to exactly the value without the list,
      `warned` called once; a failure to report a caveat is no failure
      of the answer.
    - A refusal, an unreachable server and a malformed answer call
      `warned` never.
    - A missing list is a malformed answer: a JSON answer without the
      member `warnings`, a MatchClaim header without it, a file answer
      without the header, each rejects with code `status` and the route's
      own malformed message (items 4 to 8, 10, 11). So does a list of the
      wrong shape, for each place: not a list (`{}`), an entry that is not
      an object (`"w"`), an entry missing `message`, an entry whose
      `category` is no string (`1`), an entry with a third member
      (`line`), and a header that is no JSON (`[`).
    - The readers checking an exact member set (flows, events) accept
      `warnings` beside their members and still refuse any other extra
      member (items 7 and 10).

`pnpm typecheck` runs `tsc` under the workspace's strict settings, and the
ladder (this package depends on `core` at most, and on no Svelte, layout or
rendering code) is enforced by `.dependency-cruiser.cjs` and proven by
`tests/ladder.test.ts` at the workspace root.
