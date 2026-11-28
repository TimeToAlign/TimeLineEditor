---
status: accepted
date: 2026-11-28
---

# Reading zip files in `editor`

## Context

The editor reaches the files beside a manifest (its MatchClaim table, a
package's other manifests) only inside a folder the user hands over as a
whole (`editor/src/sources.ts`). A folder often arrives packed in one file:
a dataset's release archive (GitHub packs every release as a zip whose
entries all lie in one folder), or a folder a colleague sent. The editor
must list such a zip's entries and read the bytes of the few it needs (a
`package.yaml`, the manifests, one MatchClaim table), in the browser, with
no server. The entries are compressed with Deflate or stored; archives of
packages run to a few hundred megabytes, the hosted limit being 512 MB.

The required surface is two operations: list the names of the entries, and
decompress one entry by name.

The npm registry and the repositories were checked on 2026-11-28.

## Considered options

- `fflate` 0.8.3 (released 2026-05-16, MIT, no runtime dependencies,
  796,742 bytes unpacked for all its builds, one maintainer on the
  registry, repository `101arrowz/fflate` with 3,112 stars, 61 open issues,
  last push 2026-05-16): Deflate, gzip and zlib, and zip reading and writing,
  synchronous and asynchronous; `unzipSync(data, {filter})` reads the
  central directory, hands every entry's name and sizes to `filter`, and
  decompresses only the entries it accepts; `sideEffects: false`, so the
  bundle carries only what `unzipSync` reaches.
- `jszip` 3.10.2 (MIT or GPL-3.0-or-later, four runtime dependencies:
  `lie`, `pako`, `readable-stream`, `setimmediate`): a promise interface over the whole archive,
  larger and slower than `fflate`, and its dependencies would enter the
  bundle and the notices file.
- `@zip.js/zip.js` 2.25.0 (BSD-3-Clause, no runtime dependencies): streaming readers with web workers and
  encryption; far more than the editor uses, and its worker setup needs
  its own configuration in both builds.
- Write it ourselves in `editor/src/sources.ts`: find the end of central
  directory record, read the central directory (and its ZIP64 forms),
  and decompress an entry with the browser's `DecompressionStream`
  (`deflate-raw`). Some 150 lines, every one of them format parsing that
  the editor would own and test: ZIP64 sizes, data descriptors, file name
  encodings and entries a zip writer may order freely.

Scores run from 1 (least suitable) to 5 (most suitable). For maintenance and
size, a higher score means less code or package surface to carry.

| Criterion | `fflate` | `jszip` | `@zip.js/zip.js` | Own code |
| --- | ---: | ---: | ---: | ---: |
| Maintenance cost (bus factor, churn) | 3 | 3 | 3 | 2 |
| Size in the bundle | 5 | 2 | 2 | 5 |
| Transitive dependencies | 5 | 2 | 5 | 5 |
| Licence | 5 | 4 | 5 | 5 |
| Fit (list names, read one entry lazily) | 5 | 3 | 4 | 4 |
| **Total** | **23** | **14** | **19** | **21** |

The format parsing is the risk of the own code: a release archive written
by another tool may use ZIP64 or data descriptors, and each would be a
defect found by a user. `fflate` reads them, has no dependency, and its
filter gives exactly the two operations the editor needs.

Primary sources:
<https://registry.npmjs.org/fflate>,
<https://github.com/101arrowz/fflate>,
<https://github.com/101arrowz/fflate/blob/master/LICENSE>,
<https://registry.npmjs.org/jszip>,
<https://registry.npmjs.org/@zip.js/zip.js>,
<https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT>,
<https://wicg.github.io/compression/>.

## Decision

`editor` depends on `fflate` (`^0.8.3`). `fromZip(file)` in
`editor/src/sources.ts` imports it on demand (a chunk of its own, loaded
when a zip is opened), reads the archive's bytes once, lists the entries
through `unzipSync`'s filter without decompressing any, and decompresses
an entry only when it is read. No other module imports `fflate`.

## Consequences

One runtime dependency is added, listed in the About pane and the notices
file (`attributions.ts`). An archive is held in memory while its folder is
granted. The unit tests build their zips with `fflate`'s `zipSync`, so the
writer and the reader of the tests are one library; the archives the tests
build hold only stored and deflated entries. The exit cost is small: the
library is called in one function, which keeps its signature if its body
is replaced by the own code above.

Amended 2026-11-29: the scope now includes writing one zip. The graphic
export of the inspector's first tab writes a standalone TikZ document as a
zip holding the `.tex`, the two font files and their licences, in the
browser, through `fflate`'s `zipSync`, which
`editor/src/inspector/export/output.ts` imports statically. Reading stays
in `fromZip` as decided above, so two modules now import `fflate`, where
the decision said one. No dependency is added and the version range is
unchanged; the exit cost grows by that one call.

## Review date

2027-05-28.
