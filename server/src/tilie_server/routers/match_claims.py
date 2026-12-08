"""The MatchClaims route: a package's MatchClaim table as the editor's columns.

The editor has no Parquet reader. It posts the manifest file's text together
with the MatchClaim table's files: the one ``match_claims.parquet``, or the
files of a folder the manifest names, which are read as one table as
TimeToShare reads a folder. The route checks the table against the manifest
with TimeToShare's table checks, reads it with timetoalign and answers with
the columns the editor's anchor index takes, as raw little-endian arrays
behind a small header, which the browser views where they lie. The
repository's ``decisions/0029-match-claim-columns.md`` fixes the arrays and
their encoding, ``decisions/0030-match-claims-answer.md`` the
bytes of the request and of the answer.

A package's manifests may share one MatchClaim table, so every MatchClaim
route reads of a posted table the manifest's rows alone, the MatchClaims
belonging to it (at least two of whose timelines its MatchClaim resource
lists, or the one timeline all their nodes lie on), and passes over the
others (:func:`checked_rows`).

Besides the columns the answer holds every row's beliefs, from which the
editor computes the belief filter's row mask; the route filters no belief.

A server may bound the tables it reads (:class:`TableBounds`): a public
server does, since a small Parquet file can decode to a table many times its
size. Every route that reads a posted table reads it through the reader
:func:`table_reader` returns, which keeps to the server's bounds.

pyarrow, TimeToShare's table checks and timetoalign's MatchClaim table are
imported when a request needs them, so a server whose installed timetoalign
or timetoshare lacks them still starts and answers every other route; this
route then answers 501.
"""

from __future__ import annotations

import json
import struct
import tempfile
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from importlib.metadata import version
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response

from tilie_server.answers import RaisedWarning, answered
from tilie_server.manifests import PostedBody, Refusal, read_manifest
from tilie_server.paths import write_placed
from tilie_server.settings import API_PREFIX, size_named

router = APIRouter()

FORMAT = "tilie-match-claims"
"""The answer's ``format``."""

FORMAT_VERSION = 1
"""The answer's ``version``, the layout of ADR 0030."""

MEDIA_TYPE = "application/octet-stream"
"""The media type of the request and of the answer."""

ALIGNMENT = 8
"""Every array starts at a multiple of eight bytes from the answer's start."""

PREFIX = struct.Struct("<I")
"""The little-endian 32-bit length opening the answer and each part of the
request."""

BATCH_ROWS = 1024
"""The rows of a bounded table decoded at a time, each batch counted before
the next is decoded."""

TOO_LARGE = 413
"""The status of a table beyond the server's bounds."""


@dataclass(frozen=True)
class TableBounds:
    """The most rows, and the most bytes uncompressed, of a posted table the
    server reads; ``None`` for no bound.

    Attributes:
        rows: The most rows.
        size: The most bytes, as the file's footer states its row groups'
            uncompressed size and as the decoded table's Arrow buffers hold.
    """

    rows: int | None = None
    size: int | None = None

    def check_rows(self, rows: int) -> None:
        """Refuse ``rows`` rows beyond the bound.

        Raises:
            Refusal: 413, ``table of more than <n> rows``.
        """
        if self.rows is not None and rows > self.rows:
            plural = "" if self.rows == 1 else "s"
            message = f"table of more than {self.rows:,} row{plural}"
            raise Refusal([], message, status_code=TOO_LARGE)

    def check_size(self, size: int) -> None:
        """Refuse ``size`` bytes beyond the bound.

        Raises:
            Refusal: 413, ``table larger than <size> uncompressed``.
        """
        if self.size is not None and size > self.size:
            message = f"table larger than {size_named(self.size)} uncompressed"
            raise Refusal([], message, status_code=TOO_LARGE)


async def table_bounds(request: Request) -> TableBounds:
    """The server's bounds of a posted table: the dependency through which a
    route reading one takes them."""
    bounds: TableBounds = request.app.state.table_bounds
    return bounds


PostedTableBounds = Annotated[TableBounds, Depends(table_bounds)]
"""A route's parameter taking the server's bounds of a posted table."""


def bounded_tables(
    parquet: Any, pyarrow: Any, files: Sequence[Any], bounds: TableBounds
) -> list[Any]:
    """Read opened Parquet files into Arrow tables, within ``bounds`` counted
    over all of them together.

    The footers are checked first, before any row is decoded: their rows
    (each file's count, or the sum of its row groups' where that is larger,
    since the reader follows the row groups) and their row groups' summed
    ``total_byte_size``. A footer is the sender's statement and measures
    encoded pages, so the files are then decoded :data:`BATCH_ROWS` rows at
    a time and the bytes of the decoded batches are summed; the read stops
    at the batch that passes the size bound. One batch is thus decoded
    before it is counted.

    Args:
        parquet: The module ``pyarrow.parquet``.
        pyarrow: The module ``pyarrow``.
        files: The files, each a ``pyarrow.parquet.ParquetFile``.
        bounds: The bounds, at least one of them set.

    Raises:
        Refusal: 413 as :meth:`TableBounds.check_rows` and
            :meth:`TableBounds.check_size`.
    """
    rows = 0
    size = 0
    for file in files:
        footer = file.metadata
        groups = [footer.row_group(index) for index in range(footer.num_row_groups)]
        rows += max(footer.num_rows, sum(group.num_rows for group in groups))
        size += sum(group.total_byte_size for group in groups)
    bounds.check_rows(rows)
    bounds.check_size(size)
    decoded = 0
    read = []
    for file in files:
        batches = []
        for batch in file.iter_batches(batch_size=BATCH_ROWS):
            decoded += batch.get_total_buffer_size()
            bounds.check_size(decoded)
            batches.append(batch)
        read.append(pyarrow.Table.from_batches(batches, schema=file.schema_arrow))
    return read


def folder_table(tables: Any, files: Sequence[bytes]) -> Any:
    """Read several Parquet files as one MatchClaim table, as TimeToShare
    reads a folder.

    TimeToShare's ``read_table`` is the reader: the files' schemas unified
    by column name, a column a file lacks read as null, one column of two
    Arrow types in two files refused. It reads a folder on disk, so the
    files are written, in the order posted, into a temporary folder that is
    removed before this returns, each named by its index (``0.parquet``,
    ``1.parquet``, …, padded with zeros to one width, so that the folder's
    order is the order posted and a refusal names a file by its index),
    each through :func:`~tilie_server.paths.write_placed`, as every file
    the server writes for a request.

    Raises:
        Refusal: 422 with the reader's problem, if it refuses the files.
    """
    width = len(str(len(files) - 1))
    with tempfile.TemporaryDirectory(prefix="tilie-table-") as folder:
        for index, data in enumerate(files):
            write_placed(Path(folder), f"{index:0{width}}.parquet", data)
        try:
            return tables.read_table(folder, type="MatchClaim")
        except tables.TableError as error:
            raise refused([error.problem]) from error


def table_reader(
    bounds: TableBounds,
) -> tuple[Callable[[Sequence[bytes]], Any], Any, Any, Any]:
    """Return what reads, checks and encodes a MatchClaim table.

    Args:
        bounds: The server's bounds of a posted table, which the reader keeps.

    Returns:
        A reader of a table's Parquet files, one or more, into one Arrow
        table (:func:`bounded_tables`, :func:`folder_table`),
        the module ``timetoshare.tables``, timetoalign's ``MatchClaimField``
        and :func:`tilie_server.claim_columns.columns_of`.

    Raises:
        Refusal: 501, if timetoshare cannot check MatchClaim tables (it or
            pyarrow is missing), or timetoalign cannot read them.
    """
    try:
        import pyarrow
        import pyarrow.parquet as parquet
        import timetoshare.tables as tables
    except ImportError as error:
        message = (
            f"the installed timetoshare {version('timetoshare')} cannot check "
            "MatchClaim tables"
        )
        raise Refusal([], message, status_code=501) from error
    try:
        from timetoalign.alignment.claims import MatchClaimField

        from tilie_server.claim_columns import columns_of
    except ImportError as error:
        message = (
            f"the installed timetoalign {version('timetoalign')} cannot read "
            "MatchClaim tables"
        )
        raise Refusal([], message, status_code=501) from error

    bounded = bounds.rows is not None or bounds.size is not None

    def read(files: Sequence[bytes]) -> Any:
        """Read a MatchClaim table from its Parquet files, within the bounds.

        One file is the table, read as it is; several are read as one table,
        as a folder is (:func:`folder_table`).
        """
        one = len(files) == 1
        what = "the MatchClaim table" if one else "a file of the MatchClaim table"
        try:
            if one and not bounded:
                return parquet.read_table(pyarrow.BufferReader(files[0]))
            held = []
            for index, data in enumerate(files):
                try:
                    held.append(parquet.ParquetFile(pyarrow.BufferReader(data)))
                except (pyarrow.ArrowException, OSError, ValueError) as error:
                    named = what if one else f"file {index} of the MatchClaim table"
                    raise Refusal([], f"{named} is no Parquet file") from error
            if bounded:
                decoded = bounded_tables(parquet, pyarrow, held, bounds)
                if one:
                    return decoded[0]
                del decoded
            return folder_table(tables, files)
        except (pyarrow.ArrowException, OSError, ValueError) as error:
            raise Refusal([], f"{what} is no Parquet file") from error

    return read, tables, MatchClaimField, columns_of


def split_parts(body: bytes, at: int, named: Callable[[int], str]) -> list[bytes]:
    """Split a body, from the byte ``at`` on, into its parts.

    The parts follow one another until the body ends, each its length in
    bytes (a little-endian 32-bit integer) followed by that many bytes. This
    is the one reader of the parts of every route that posts several files.

    Args:
        body: The request's body.
        at: Where the first part's length starts.
        named: What the messages call the part of an index, counted from 0.

    Raises:
        Refusal: 422, if the body ends inside a part's length or before a
            part's length it states.
    """
    parts: list[bytes] = []
    while at < len(body):
        index = len(parts)
        if len(body) - at < PREFIX.size:
            raise Refusal([], f"the body ends inside the length of {named(index)}")
        (length,) = PREFIX.unpack_from(body, at)
        at += PREFIX.size
        if length > len(body) - at:
            raise Refusal(
                [],
                f"the body states {named(index)} of {length} bytes and holds "
                f"{len(body) - at}",
            )
        parts.append(body[at : at + length])
        at += length
    return parts


def split_body(body: bytes) -> tuple[bytes, list[bytes]]:
    """Split a request into the manifest file's bytes and the table's files.

    The body is a sequence of parts (:func:`split_parts`): the manifest file
    first, then each Parquet file of the MatchClaim table, at least one,
    until the body ends.

    Raises:
        Refusal: 422, if the body is shorter than the manifest's prefix or
            than the manifest's length it states, holds no file after the
            manifest, or ends inside a file's prefix or before a file's
            length it states (the file named by its index, from 0).
    """
    if len(body) < PREFIX.size:
        raise Refusal([], "the body does not start with the manifest's length")
    (length,) = PREFIX.unpack_from(body)
    at = PREFIX.size
    if length > len(body) - at:
        raise Refusal(
            [],
            f"the body states a manifest of {length} bytes and holds {len(body) - at}",
        )
    manifest = body[at : at + length]
    at += length
    if at == len(body):
        raise Refusal([], "the body holds no file of the MatchClaim table")
    files = split_parts(body, at, lambda index: f"file {index} of the MatchClaim table")
    return manifest, files


def node_timelines(posted: Any) -> tuple[Any, Any] | None:
    """Each node's timeline in a posted MatchClaim table, with its row.

    Returns:
        The timeline IDs of every node and, per node, the index of its row,
        in the order of the rows and of their nodes; ``None`` where the
        table holds no ``nodes`` column that is a list of structs with a
        string ``timeline_id``, so that the checks report its schema.
    """
    import pyarrow as pa
    import pyarrow.compute as pc

    if "nodes" not in posted.schema.names:
        return None
    kind = posted.schema.field("nodes").type
    if not (pa.types.is_list(kind) or pa.types.is_large_list(kind)):
        return None
    member = kind.value_type
    if not pa.types.is_struct(member) or member.get_field_index("timeline_id") < 0:
        return None
    timeline = member.field("timeline_id").type
    if not (pa.types.is_string(timeline) or pa.types.is_large_string(timeline)):
        return None
    nodes = posted.column("nodes").combine_chunks()
    flat = pc.list_flatten(nodes)
    return pc.struct_field(flat, "timeline_id"), pc.list_parent_indices(nodes)


def refused(problems: Sequence[Any], positions: Any = None) -> Refusal:
    """The refusal of a table for TimeToShare's table problems: 422, the first
    one's message, every problem listed as ``{code, row, column, message}``.

    Args:
        problems: The problems, at least one.
        positions: Where given, the index in the table posted of each row
            the problems count, so that a problem names the row of the
            posted table.
    """
    listed = [
        {
            "code": problem.code,
            "row": (
                problem.row
                if problem.row is None or positions is None
                else positions[problem.row].as_py()
            ),
            "column": list(problem.column),
            "message": problem.message,
        }
        for problem in problems
    ]
    return Refusal([], problems[0].message, problems=listed)


def read_timelines(manifest: Mapping[str, Any]) -> list[str] | None:
    """The timelines whose MatchClaims a manifest reads from a MatchClaim
    table its package shares, IDs bare.

    They are the timelines its first resource of type ``MatchClaim`` lists,
    the resource whose table the editor loads. A manifest naming no such
    resource reads its table alone: ``None``, every row is the manifest's,
    and a row of a timeline it does not hold is refused.

    Args:
        manifest: The manifest as its file writes it (IDs ``#id``).
    """
    from timetoshare import with_bare_ids

    resources = with_bare_ids(manifest).get("resources")
    for resource in resources if isinstance(resources, list) else ():
        if isinstance(resource, Mapping) and resource.get("type") == "MatchClaim":
            listed = resource.get("timelines")
            return [
                timeline
                for timeline in (listed if isinstance(listed, list) else ())
                if isinstance(timeline, str)
            ]
    return None


@dataclass(frozen=True)
class ManifestRows:
    """A posted MatchClaim table and the manifest's rows of it.

    Attributes:
        posted: The table as posted, every row.
        positions: The index in ``posted`` of each of the manifest's rows,
            ascending (an Arrow ``int64`` array).
        passed: The index in ``posted`` of each row passed over, ascending.
        rows: The manifest's rows of ``posted``, as posted.
        checked: Those rows as timetoalign gives them back, once the checks
            accept them (:func:`checked_rows`).
    """

    posted: Any
    positions: Any
    passed: Any
    rows: Any
    checked: Any


def checked_rows(
    tables: Any, field_class: Any, posted: Any, manifest: Mapping[str, Any]
) -> ManifestRows:
    """The manifest's rows of a posted table, as timetoalign reads them once
    TimeToShare's checks accept them.

    A package's manifests may share one MatchClaim table: a reader of a
    manifest keeps the MatchClaims belonging to it and passes over the
    others. A MatchClaim belongs to the manifest where at least two of its
    distinct timelines are among those its resource lists
    (:func:`read_timelines`), or the one timeline all its nodes lie on is;
    its other nodes may lie on timelines another manifest holds, and it is
    checked as a whole. A manifest naming no ``MatchClaim`` resource keeps
    every row, so that a row of a timeline it does not hold is refused; so
    does a table lacking the ``nodes`` column, or holding one of another
    shape (:func:`node_timelines`), so that the checks report its schema.

    The checks run on the kept rows against the manifest; timetoalign then
    reads the columns the table type declares (a table may hold others,
    which are no part of a MatchClaim) in the package form, each coordinate
    cell's number written once as its ``number_type`` says, and gives back
    the same rows in that form.

    Raises:
        Refusal: 422 with every problem the checks find, each at the row's
            index in the table posted, or with timetoalign's message if it
            refuses a table the checks accept.
    """
    import pyarrow as pa
    import pyarrow.compute as pc

    listed = read_timelines(manifest)
    held = None if listed is None else node_timelines(posted)
    if held is not None:
        timelines, parents = held
        named = pa.table(
            {
                "row": parents.cast(pa.int64()),
                "timeline": timelines,
                "held": pc.is_in(
                    timelines, value_set=pa.array(listed, pa.string())
                ).cast(pa.int64()),
            }
        ).filter(pc.is_valid(timelines))
        counted = (
            named.group_by(["row", "timeline", "held"])
            .aggregate([])
            .group_by("row")
            .aggregate([("timeline", "count"), ("held", "sum")])
        )
        held_count = counted["held_sum"]
        belonging = pc.or_(
            pc.greater_equal(held_count, 2),
            pc.and_(pc.equal(counted["timeline_count"], 1), pc.equal(held_count, 1)),
        )
        kept = pc.is_in(
            pa.array(range(posted.num_rows), pa.int64()),
            value_set=counted["row"].filter(belonging).combine_chunks(),
        )
    else:
        kept = pa.repeat(pa.scalar(True), posted.num_rows)
    positions = pc.indices_nonzero(kept)
    passed = pc.indices_nonzero(pc.invert(kept))
    rows = posted if len(passed) == 0 else posted.filter(kept)
    problems = tables.match_claim_problems(rows, manifest)
    if problems:
        raise refused(problems, positions)
    try:
        field = field_class.from_package_table(
            rows.select(list(tables.MATCH_CLAIM_COLUMNS))
        )
    except ValueError as error:
        raise Refusal([], str(error)) from error
    return ManifestRows(posted, positions, passed, rows, field.package_table)


def answer_bytes(header: dict[str, Any], arrays: list[tuple[str, bytes, int]]) -> bytes:
    """Write the answer: the header's length, the header, then the arrays.

    The first array starts at the first multiple of :data:`ALIGNMENT` after
    the header; each array's offset from there is a multiple of it too, so
    every array starts at a multiple of eight bytes from the answer's start.
    The header names each array's offset and number of entries. Padding is
    zero bytes.
    """
    placed: dict[str, list[int]] = {}
    offset = 0
    for name, data, length in arrays:
        placed[name] = [offset, length]
        offset += -(-len(data) // ALIGNMENT) * ALIGNMENT
    text = json.dumps(
        {"format": FORMAT, "version": FORMAT_VERSION, **header, "arrays": placed},
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")
    base = -(-(PREFIX.size + len(text)) // ALIGNMENT) * ALIGNMENT
    out = bytearray(base + offset)
    PREFIX.pack_into(out, 0, len(text))
    out[PREFIX.size : PREFIX.size + len(text)] = text
    for name, data, _ in arrays:
        start = base + placed[name][0]
        out[start : start + len(data)] = data
    return bytes(out)


def match_claims_answer(
    body: bytes, bounds: TableBounds
) -> tuple[dict[str, Any], list[tuple[str, bytes, int]]]:
    """The answer's header and arrays for a request's body, its table read
    within ``bounds`` (:func:`answer_bytes` writes them).

    Raises:
        Refusal: As :func:`table_reader`, its reader, :func:`split_body`,
            :func:`tilie_server.manifests.read_manifest` and
            :func:`checked_rows`.
    """
    read, tables, field_class, columns_of = table_reader(bounds)
    manifest_data, files = split_body(body)
    manifest, bare = read_manifest(manifest_data, "the manifest")
    read_rows = checked_rows(tables, field_class, read(files), manifest)
    return columns_of(read_rows.checked, bare)


@router.post(
    f"{API_PREFIX}match-claims",
    responses={
        200: {
            "description": "The columns; the JSON header holds the member "
            "``warnings``, the warnings raised while they were computed.",
            "content": {MEDIA_TYPE: {}},
        }
    },
)
def match_claims(body: PostedBody, bounds: PostedTableBounds) -> Response:
    """Answer the columns of the posted MatchClaim table, checked against the
    posted manifest.

    The body is the manifest file's text in any serialization, then each
    Parquet file of the MatchClaim table, one or more, each part behind its
    length in bytes (a little-endian 32-bit integer); several files are read
    as one table, as a folder is. The answer holds the manifest's
    MatchClaims, those belonging to it (:func:`checked_rows`), those of two
    nodes on two distinct timelines in the arrays and the others listed in
    ``not_shown`` with the reason
    (:func:`tilie_server.claim_columns.columns_of`). A body that cannot be
    split or read, or a table the checks refuse, is answered 422
    with ``{"detail": {"path", "message"}}``, a refused table with
    ``problems`` besides (each ``{code, row, column, message}``, the checks'
    own, ``row`` counted in the table posted); a table beyond the server's
    bounds 413 in the same form; a server that cannot read or check
    MatchClaim tables, or read manifest files, 501.
    """

    def respond(
        answer: tuple[dict[str, Any], list[tuple[str, bytes, int]]],
        raised: list[RaisedWarning],
    ) -> Response:
        header, arrays = answer
        return Response(
            answer_bytes({**header, "warnings": raised}, arrays), media_type=MEDIA_TYPE
        )

    return answered(lambda: match_claims_answer(body, bounds), respond)
