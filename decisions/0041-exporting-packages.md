---
status: accepted
date: 2026-11-28
---

# The server composes an exported package and answers it as a zip

## Context

The editor exports the whole workspace, or the selected blocks, as one
TimeToShare package: `package.yaml`, each manifest as `<name>.tts.yaml` at
the package's root, and at most one local table of each type (the
registry, the Parse table, the MatchClaim table and a pre-parsed table per
event type), as TimeToShare's README, "Packages", requires. The manifests
are the editor's; the tables are Parquet files the editor read from the
packages and folders the manifests came from. The browser writes no
Parquet, so it cannot join or filter a table.

A person checks an export by unpacking the zip into a git clone of the
source package and reading `git diff`. A file whose content did not change
must therefore come out byte for byte as it went in: a table copied, never
rewritten, and a manifest the editor did not change in its own text.

## Considered options

- **timetoalign's `Package`**: read each manifest as an `AlignmentBundle`
  from its source (`Package.from_file(...).bundle(url)`), write it into a
  new package (`write_bundle`) and lay the package out (`to_file`). It
  checks IDs, sorts the registry, names files from their content and
  builds the non-event rows. Tried on TimeToShare's package fixture
  `shared/`, it loses what the export must keep: the registry's and the
  Parse table's further columns (the format keeps them, "never checked"),
  and a parse's `source` stated relative to the source package
  (`bach/alignment.csv`), which it writes as the `file:` URI of the
  folder the server read the source from, naming a path of the server's
  machine. Its manifest is timetoalign's rendering of the bundle (with the
  whole `@context`), not the editor's text, and a manifest timetoalign
  refuses could not be exported at all.
- **The server joining the Parquet files itself**, as bytes, without a
  reader of the format: a table's folder unified by column name, a shared
  provenance filled into each MatchClaim row, the registry's order and
  non-event rows: every rule TimeToShare's tables already implement,
  written a second time.
- **TimeToShare's readers and writers**: `read_table` reads a table, a file
  or a folder, filtered by timelines or IDs, exactly as the format reads
  it; `write_registry` writes the registry in the format's order;
  `write_non_event_rows` rebuilds the non-event rows from the manifests and
  tables; `package_problems` checks the package whole. The rows travel as
  read, every column kept, no value reinterpreted.

## Decision

`POST /api/packages`, local and public, composes the package with
TimeToShare's readers and writers and answers it as a zip.

- **Request.** The parts of the MatchClaim routes, each behind its u32
  little-endian length, read by the one part reader: part 0 a JSON header
  `{name, manifests: [{file, text, source, path}], sources: [{files:
  {<path>: <part>}}]}`, every other part a file. `text` is the part of the
  editor's text of the manifest; `source` and `path` where it came from
  (both `null` for a manifest of no source); each source lists, by their
  paths in it, the files the editor read: `package.yaml` and every file of
  every local table entry the export reads. `file` is one segment,
  `<name>.tts.yaml`, `.tts.yml` or `.tts.json`.
- **Manifests** are written at the root under `file`, from the editor's
  text. Only `resources` are rewritten: every relative URL to name the same
  file from the root (the folder a manifest lay in may differ), and in a
  composed package the registry and the MatchClaim table to name the new
  package's (`registry.parquet`, `tables/MatchClaim/`, without `size` and
  `integrity`). A manifest whose resources need no change is the posted
  text byte for byte; one that changed is written in canonical YAML (or
  pretty JSON for `.tts.json`) by TimeToShare's writer.
- **One whole source package.** When every manifest comes from one source
  package and that package's manifests are exactly those exported, the
  package is copied: every posted file of it at its own path, byte for
  byte, and `package.yaml` the source's, rewritten only where a
  manifest's file name changed (its entry's `url`, `media_type`, and a
  stated `size` and `integrity` recomputed). The registry's non-event rows
  are rebuilt only where the manifests no longer give the rows it holds
  (an element renamed, a manifest moved).
- **Any other export** is composed: for each source table a manifest's
  resources name, the rows of the timelines they list, read once per table
  (a timeline two manifests share is read once); the event rows of the
  registry, the content of those events from the pre-parsed tables their
  rows locate, the parses they name, and the MatchClaims either of whose
  timelines the MatchClaim resources list. Laid out as `Package.to_file`
  lays out a package: `registry.parquet`, `tables/parses.parquet`,
  `tables/MatchClaim/part_<id>.parquet`, `tables/<Type>/part_<id>.parquet`,
  each file named from its content by timetoalign's ID minter, seeded
  afresh for each request so that equal requests name equal files; the
  non-event rows built by `write_non_event_rows`. A parse keeps its
  `source` as its package stated it, so that unpacked into a clone of the
  source it names the same file. External table entries a manifest names
  are listed as the source lists them. A table resource of another type
  than the registry and the MatchClaim table is refused, since nothing
  composes it.
- **Paths.** Every path a request names (a source's file, a manifest's
  `path`) is relative, `/`-separated, with no empty, `.` or `..` segment and
  no backslash, colon or NUL character, so that it names one place on every
  system (Windows reads `D:x`, `C:\x` and `\\host\x` as other drives and
  hosts); a manifest's `file` is one such segment, not hidden. A source's
  file that is also the folder of another is refused. The server writes the
  posted files into a temporary folder it makes for the request, and the
  package into another one there, every file through one function that
  refuses a path lying outside its folder once resolved with every link
  followed, which every entry name of the zip passes too; the MatchClaim
  routes write a folder table's files through the same function. A
  registry row's `kind` names a folder of a composed package,
  `tables/<kind>/`, so a kind that is not one plain segment (a `/`, a
  backslash, a colon, `.`, `..`, empty, a leading `.`) is refused before
  anything is written; a kind is written into a URL percent-encoded and
  into a path as it is.
- **Errors.** A posted file a reader cannot read (no Parquet file, a
  corrupt one), a file the server cannot write, and a `package.yaml`
  stating an integrity by an algorithm the server cannot compute are
  refused 422 naming the file in its source, never the server's temporary
  folder, as every refusal of the route is.
- **Check.** The package is written into a temporary folder and checked by
  `package_problems` before it is answered; any problem is a 422 at `[]`
  whose message is `<file>: <message>` of the first problem and whose
  `problems` are all of them, each `{code, file, row, column, message}`.
  Nothing is answered of a package that fails.
- **Refusals** at the header's member at fault: a file name that is no
  manifest's at the root or is given twice, a part (0 is the header) or a
  source out of range, a path given without a source or missing with one,
  a text that is no manifest file. A table resource whose file or folder the
  source does not hold, or that leads outside its package, is refused
  naming the resource and the path.
- **Answer.** `application/zip`: `package.yaml`, the manifests in the
  header's order, then the tables by path; every entry stored, not
  deflated, and dated 1980-01-01, so that one package gives one zip on
  every machine.
- **Public mode** bounds the posted Parquet files as a posted MatchClaim
  table is bounded (decision 0038), their rows and decoded bytes counted
  over all files together, every posted file the Parquet reader opens
  counted whatever its name, since a manifest may name a table file
  anything; the route is a computing route behind the
  server's limit of computations at once.
- **Client.** `exportPackage(header, parts)` sends the request, `parts[k]`
  being part `k + 1`, and resolves to the zip as a `Blob`; a refusal's
  problems carry their `file`.

## Consequences

- An unchanged package, exported whole, unpacks over its clone with no
  difference; an edited manifest differs alone, and the registry only where
  its non-event rows had to follow. The editor sends an edited manifest as
  its canonical YAML of it, with the format's whole `@context`, so such a
  file differs from its original in more lines than the edit.
- The editor sends `package.yaml` and table files only. A file a manifest
  names that is no table (a recording, a score, a parse's source) is not in
  the zip: the package stands alone only where it is unpacked over its
  source.
- A composed package rewrites its tables: their rows equal the sources'
  rows, but their files are new, and `git diff` shows them changed.
- ID clashes between merged packages are not resolved: the package check
  refuses them, naming each.
- The editor posts every file of the tables an export reads; a large
  package travels to the server whole, within the public server's body
  limit.
- `Package` would serve this route once it keeps further registry and
  Parse columns and can write a parse's source relative to a package root
  other than the one it writes into; until then the server does not use it.

## Review date

2027-05-28.
