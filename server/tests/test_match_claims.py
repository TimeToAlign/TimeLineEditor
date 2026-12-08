from __future__ import annotations

import importlib
import json
import math
import struct
import sys
from fractions import Fraction
from importlib.metadata import version
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from fastapi.testclient import TestClient
from refusals import (
    assert_refused_in_timetoshares_words,
    assert_warned_of_file_provenance,
)
from timetoshare import FORMAT_CONTEXT, dumps, loads
from timetoshare.tables import MATCH_CLAIM_SCHEMA, fixture_path

import tilie_server.app
import tilie_server.routers.match_claims
from tilie_server.app import create_app
from tilie_server.settings import ServerSettings

TOKEN = "test-token-0123456789"
HOST = "127.0.0.1"
PORT = 8765
AUTH = {"Authorization": f"Bearer {TOKEN}"}
ROUTE = "/api/match-claims"

A = "https://orcid.org/0000-0002-1825-0097"
B = "https://orcid.org/0000-0001-5109-3700"

ARRAYS = [
    ("claim_ids", "B"),
    ("a.timeline", "I"),
    ("b.timeline", "I"),
    *(
        (f"{side}.{anchor}.{part}", kind)
        for anchor in ("start", "end")
        for side in ("a", "b")
        for part, kind in (("position", "d"), ("numerator", "q"), ("denominator", "q"))
    ),
    ("start_present", "B"),
    ("end_present", "B"),
    ("belief_offsets", "I"),
    ("belief_actors", "I"),
    ("belief_words", "B"),
]
"""Decision 0030's arrays in their order, each with its struct format."""


@pytest.fixture
def server(tmp_path: Path) -> TestClient:
    app = create_app(ServerSettings(HOST, PORT, TOKEN, tmp_path))
    return TestClient(app, base_url=f"http://{HOST}:{PORT}")


def fixture_manifest() -> bytes:
    return fixture_path("tables.tts.yaml").read_bytes()


def fixture_table() -> pa.Table:
    return pq.read_table(fixture_path("match_claims.parquet"))


def parquet(table: pa.Table) -> bytes:
    sink = pa.BufferOutputStream()
    pq.write_table(table, sink)
    return sink.getvalue().to_pybytes()


def prefixed(data: bytes) -> bytes:
    return struct.pack("<I", len(data)) + data


def body(manifest: bytes, *files: bytes) -> bytes:
    """The route's body: the manifest, then each of the table's files, every
    part behind its length."""
    return b"".join(prefixed(part) for part in (manifest, *files))


def post(server: TestClient, content: bytes) -> Any:
    headers = {**AUTH, "Content-Type": "application/octet-stream"}
    return server.post(ROUTE, headers=headers, content=content)


def decoded(answer: bytes) -> tuple[dict[str, Any], dict[str, Any]]:
    """The header and the arrays of an answer, read by decision 0030's layout.

    Asserts the layout on the way: the arrays in their order, each at the
    previous one's offset plus its byte length rounded up to eight, the
    first at the first multiple of eight after the header, zero bytes in
    every gap, nothing after the last array's padding.
    """
    (length,) = struct.unpack_from("<I", answer)
    header = json.loads(answer[4 : 4 + length].decode("utf-8"))
    base = -(-(4 + length) // 8) * 8
    assert answer[4 + length : base] == bytes(base - 4 - length)
    placed = header.pop("arrays")
    assert list(placed) == [name for name, _ in ARRAYS]
    arrays: dict[str, Any] = {}
    offset = 0
    for name, kind in ARRAYS:
        start, count = placed[name]
        assert start == offset
        size = count * struct.calcsize(kind)
        data = answer[base + start : base + start + size]
        assert len(data) == size
        arrays[name] = (
            data.decode("utf-8")
            if name == "claim_ids"
            else list(struct.unpack(f"<{count}{kind}", data))
        )
        offset = start + -(-size // 8) * 8
        assert answer[base + start + size : base + offset] == bytes(
            offset - start - size
        )
    assert len(answer) == base + offset
    return header, arrays


def values(arrays: dict[str, Any], column: str) -> list[tuple[float, int, int]]:
    """A value column's rows as (position, numerator, denominator)."""
    return list(
        zip(
            arrays[f"{column}.position"],
            arrays[f"{column}.numerator"],
            arrays[f"{column}.denominator"],
            strict=True,
        )
    )


def exact(n: int, d: int = 1) -> tuple[float, int, int]:
    return (n / d, n, d)


def real(value: float) -> tuple[float, int, int]:
    return (value, 0, 0)


NONE = (0.0, 0, 0)

FIXTURE_HEADER = {
    "format": "tilie-match-claims",
    "warnings": [],
    "version": 1,
    "rows": 18,
    "timelines": [
        {"id": "clt_1", "number_type": "fraction"},
        {"id": "clt_2", "number_type": "fraction"},
        {"id": "cpt_1", "number_type": "float"},
        {"id": "dpt_1", "number_type": "int"},
    ],
    "actors": [B, A],
    "beliefs": ["true", "false", "unlikely"],
    "not_shown": [
        {"id": "claim_19", "reason": "3 nodes"},
        {"id": "claim_20", "reason": "two nodes on one timeline"},
    ],
}
"""The fixture's header: ``claim_19`` and ``claim_20`` are not shown."""

FIXTURE_ARRAYS: dict[str, Any] = {
    "claim_ids": "\n".join(f"claim_{row}" for row in range(1, 19)),
    "a.timeline": [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0],
    "b.timeline": [3, 3, 3, 3, 3, 3, 2, 2, 2, 2, 3, 3, 3, 2, 3, 2, 2, 3],
    "start_present": [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 0],
    "end_present": [0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    "belief_offsets": [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 5, 6, 6, 6, 6, 6],
    "belief_actors": [1, 1, 1, 1, 0, 0],
    "belief_words": [0, 2, 0, 1, 0, 0],
}

FIXTURE_VALUES = {
    "a.start": [
        exact(0),
        exact(1),
        exact(3),
        exact(3),
        exact(4),
        real(4.0),
        exact(5),
        exact(5),
        exact(6),
        exact(15, 2),
        real(10.0),
        NONE,
        exact(10),
        NONE,
        exact(1),
        exact(1),
        exact(45, 4),
        NONE,
    ],
    "b.start": [
        exact(0),
        exact(44100),
        exact(132300),
        exact(132300),
        exact(176400),
        exact(176400),
        real(5.0),
        real(5.25),
        real(6.0),
        real(7.5),
        exact(441000),
        NONE,
        exact(441000),
        NONE,
        exact(396900),
        real(1.0),
        real(11.25),
        NONE,
    ],
    "a.end": [NONE, exact(2), *[NONE] * 6, exact(8), *[NONE] * 9],
    "b.end": [NONE, exact(88200), *[NONE] * 6, real(8.0), *[NONE] * 9],
}


def fixture_answer(server: TestClient) -> bytes:
    response = post(server, body(fixture_manifest(), parquet(fixture_table())))
    assert response.status_code == 200
    return response.content


def test_the_fixture_answers_its_rows_written_out_by_hand(server: TestClient) -> None:
    response = post(
        server,
        body(fixture_manifest(), fixture_path("match_claims.parquet").read_bytes()),
    )
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/octet-stream"
    header, arrays = decoded(response.content)
    assert header == FIXTURE_HEADER
    for name, expected in FIXTURE_ARRAYS.items():
        assert arrays[name] == expected, name
    for column, expected in FIXTURE_VALUES.items():
        assert values(arrays, column) == expected, column


def test_any_serialization_of_the_manifest_answers_alike(server: TestClient) -> None:
    pretty = dumps(loads(fixture_manifest().decode()), serialization="json")
    response = post(server, body(pretty.encode(), parquet(fixture_table())))
    assert response.status_code == 200
    assert response.content == fixture_answer(server)


def test_a_column_the_type_does_not_declare_changes_nothing(server: TestClient) -> None:
    table = fixture_table()
    table = table.append_column("note", pa.array(["n"] * table.num_rows))
    response = post(server, body(fixture_manifest(), parquet(table)))
    assert response.status_code == 200
    assert response.content == fixture_answer(server)


def scoped(table: pa.Table) -> pa.Table:
    """``table`` with a ``scope`` column: ``bundle_1`` in the even rows, ``bundle_2``
    in the odd ones."""
    scopes = [f"bundle_{row % 2 + 1}" for row in range(table.num_rows)]
    return table.append_column("scope", pa.array(scopes))


def test_a_scope_column_is_a_further_column(server: TestClient) -> None:
    response = post(server, body(fixture_manifest(), parquet(scoped(fixture_table()))))
    assert response.status_code == 200
    assert response.content == fixture_answer(server)


def test_a_scope_tells_no_two_ids_apart(server: TestClient) -> None:
    table = fixture_table()
    ids = table.column("id").to_pylist()
    assert ids[:2] == ["claim_1", "claim_2"]
    index = table.schema.get_field_index("id")
    table = table.set_column(
        index, table.schema.field(index), pa.array(["claim_1", "claim_1", *ids[2:]])
    )
    response = post(server, body(fixture_manifest(), parquet(scoped(table))))
    assert_refused_in_timetoshares_words(
        response,
        [],
        ["'claim_1'"],
        [{"code": "duplicate_id", "row": 1, "column": ["id"]}],
    )


SHARED_A_FALSE_B_TRUE = {
    "method": "imported",
    "date": "2026-11-20",
    "beliefs": [
        {"actor": A, "belief": "false", "date": "2026-11-21"},
        {"actor": B, "belief": "true", "date": "2026-11-21"},
    ],
}
"""A provenance written under the key ``timetoshare:provenance`` of a file's
metadata, which no reader reads."""


def with_provenance_key(table: pa.Table, entry: dict[str, Any]) -> pa.Table:
    """The table, its metadata also holding ``entry`` under the key
    ``timetoshare:provenance``."""
    metadata = {
        **(table.schema.metadata or {}),
        b"timetoshare:provenance": json.dumps(entry).encode(),
    }
    return table.replace_schema_metadata(metadata)


def test_a_files_metadata_states_no_provenance(server: TestClient) -> None:
    table = with_provenance_key(fixture_table(), SHARED_A_FALSE_B_TRUE)
    response = post(server, body(fixture_manifest(), parquet(table)))
    assert response.status_code == 200
    header, arrays = decoded(response.content)
    assert_warned_of_file_provenance(header["warnings"])
    fixture_header, fixture_arrays = decoded(fixture_answer(server))
    assert header == {**fixture_header, "warnings": header["warnings"]}
    assert arrays == fixture_arrays


def test_rows_stating_no_provenance_hold_no_beliefs(server: TestClient) -> None:
    table = with_provenance_key(
        without_row_provenance(fixture_table()), SHARED_A_FALSE_B_TRUE
    )
    response = post(server, body(fixture_manifest(), parquet(table)))
    assert response.status_code == 200
    header, arrays = decoded(response.content)
    _, fixture_arrays = decoded(fixture_answer(server))
    assert_warned_of_file_provenance(header["warnings"])
    assert header == {**FIXTURE_HEADER, "actors": [], "warnings": header["warnings"]}
    beliefs = {"belief_offsets": [0] * 19, "belief_actors": [], "belief_words": []}
    assert arrays == {**fixture_arrays, **beliefs}


COMPACT_A = "orcid:0000-0002-1825-0097"
"""A written compactly under the prefix ``orcid``."""


def undeclared_manifest() -> bytes:
    """The fixture's manifest without the prefix ``orcid`` in its ``@context``.

    The fixture's manifest declares ``orcid`` for the actors of its
    MatchClaim table alone; no statement uses it.
    """
    manifest = loads(fixture_manifest().decode())
    manifest["@context"] = dict(FORMAT_CONTEXT)
    return dumps(manifest).encode()


def with_belief_actor(table: pa.Table, row: int, at: int, actor: str) -> pa.Table:
    """The table with the actor of row ``row``'s belief ``at`` replaced."""
    index = table.schema.get_field_index("provenance")
    field = table.schema.field(index)
    cells = table.column(index).to_pylist()
    cells[row]["beliefs"][at]["actor"] = actor
    return table.set_column(index, field, pa.array(cells, field.type))


def test_actors_are_answered_expanded_under_the_manifests_context(
    server: TestClient,
) -> None:
    table = parquet(with_belief_actor(fixture_table(), 0, 0, COMPACT_A))
    response = post(server, body(fixture_manifest(), table))
    assert response.status_code == 200
    assert response.content == fixture_answer(server)


def test_an_actor_whose_prefix_is_undeclared_is_answered_as_written(
    server: TestClient,
) -> None:
    table = parquet(with_belief_actor(fixture_table(), 0, 0, COMPACT_A))
    response = post(server, body(undeclared_manifest(), table))
    assert response.status_code == 200
    header, arrays = decoded(response.content)
    assert header == {**FIXTURE_HEADER, "actors": [B, A, COMPACT_A]}
    assert arrays["belief_actors"] == [2, 1, 1, 1, 0, 0]
    assert arrays["belief_words"] == FIXTURE_ARRAYS["belief_words"]


THREE_AXES = {
    "timetoshare": "0.2.0",
    "timelines": [
        {"id": "#clt", "unit": "quarters", "length": None},
        {"id": "#cpt", "unit": "seconds", "length": None},
        {"id": "#dpt", "unit": "samples", "length": None},
    ],
}
"""A manifest of three timelines, one on each number type."""


def node(
    timeline: str, event: str, start: dict | None = None, end: dict | None = None
) -> dict[str, Any]:
    """A node of a MatchClaim row: its timeline, event, start and end."""
    return {
        "timeline_id": timeline,
        "event_id": event,
        "event_name": None,
        "start": start,
        "end": end,
        "parse_id": None,
    }


def claim(
    claim_id: str, *nodes: tuple[str, str, dict[str, Any]], synchronous: bool = True
) -> dict[str, Any]:
    """A MatchClaim row of ``nodes``, each (timeline, event, start)."""
    row: dict[str, Any] = dict.fromkeys(MATCH_CLAIM_SCHEMA.names)
    row.update(
        id=claim_id,
        is_synchronous=synchronous,
        nodes=[node(*n) for n in nodes],
    )
    return row


def cell(
    unit: str, number_type: str, number: int | float, denominator: int = 1
) -> dict:
    """A coordinate cell in the package form: the number once, as its type says."""
    if number_type == "float":
        members = dict(numerator=None, denominator=None, value=float(number))
    elif number_type == "int":
        members = dict(numerator=number, denominator=None, value=None)
    else:
        members = dict(numerator=number, denominator=denominator, value=None)
    return dict(**members, unit=unit, number_type=number_type)


def test_values_keep_their_axis_exactly(server: TestClient) -> None:
    big = 2**53 + 1
    huge = 2**62 + 1
    negative_zero = cell("seconds", "float", -0.0)
    rows = [
        claim(
            "c1",
            ("dpt", "e1", cell("samples", "int", big)),
            ("clt", "e2", cell("quarters", "fraction", 2, 4)),
        ),
        claim(
            "c2",
            ("clt", "e3", cell("quarters", "fraction", huge, 3)),
            ("cpt", "e4", negative_zero),
        ),
    ]
    table = pa.Table.from_pylist(rows, schema=MATCH_CLAIM_SCHEMA)
    response = post(server, body(dumps(THREE_AXES).encode(), parquet(table)))
    assert response.status_code == 200
    header, arrays = decoded(response.content)
    assert header["timelines"] == [
        {"id": "clt", "number_type": "fraction"},
        {"id": "cpt", "number_type": "float"},
        {"id": "dpt", "number_type": "int"},
    ]
    assert arrays["a.timeline"] == [0, 0]
    assert arrays["b.timeline"] == [2, 1]
    assert values(arrays, "a.start") == [
        (0.5, 1, 2),
        (float(Fraction(huge, 3)), huge, 3),
    ]
    assert values(arrays, "b.start") == [(9007199254740992.0, big, 1), (0.0, 0, 0)]
    assert math.copysign(1.0, arrays["b.start.position"][1]) == 1.0
    assert header["actors"] == []
    assert arrays["belief_offsets"] == [0, 0, 0]


def test_claims_of_two_nodes_on_two_timelines_are_drawn_and_the_others_listed(
    server: TestClient,
) -> None:
    q = cell("quarters", "fraction", 1)
    sec = cell("seconds", "float", 2.0)
    rows = [
        claim("shown", ("dpt", "e1", cell("samples", "int", 7)), ("clt", "e2", q)),
        claim("three", ("clt", "e3", q), ("cpt", "e4", sec), ("dpt", "e5", None)),
        claim("one_timeline", ("clt", "e6", q), ("clt", "e7", q), synchronous=False),
        claim("one_start", ("clt", "e8", q), ("cpt", "e9", None), synchronous=False),
        claim(
            "no_starts", ("cpt", "e10", None), ("clt", "e11", None), synchronous=False
        ),
        claim("both_starts", ("cpt", "e12", sec), ("clt", "e13", q), synchronous=False),
    ]
    rows[1]["is_synchronous"] = False
    ended = claim("one_end", ("clt", "e14", q), ("cpt", "e15", sec), synchronous=False)
    ended["nodes"][1]["end"] = cell("seconds", "float", 3.0)
    rows.append(ended)
    table = pa.Table.from_pylist(rows, schema=MATCH_CLAIM_SCHEMA)
    response = post(server, body(dumps(THREE_AXES).encode(), parquet(table)))
    assert response.status_code == 200, response.text
    header, arrays = decoded(response.content)
    assert header["not_shown"] == [
        {"id": "three", "reason": "3 nodes"},
        {"id": "one_timeline", "reason": "two nodes on one timeline"},
    ]
    assert header["rows"] == 5
    assert arrays["claim_ids"] == "shown\none_start\nno_starts\nboth_starts\none_end"
    assert arrays["a.timeline"] == [0, 0, 0, 0, 0]
    assert arrays["b.timeline"] == [2, 1, 1, 1, 1]
    assert arrays["start_present"] == [1, 0, 0, 0, 0]
    assert arrays["end_present"] == [0, 0, 0, 0, 0]
    assert values(arrays, "a.start") == [exact(1), NONE, NONE, NONE, NONE]
    assert values(arrays, "b.start") == [exact(7), NONE, NONE, NONE, NONE]
    assert values(arrays, "b.end") == [NONE] * 5


def test_a_table_the_checks_refuse_answers_every_problem(server: TestClient) -> None:
    manifest = loads(fixture_manifest().decode())
    del manifest["timelines"][0]["children"]
    from timetoshare.tables import match_claim_problems

    problem = {
        "code": "unknown_timeline",
        "row": 14,
        "column": ["nodes", 0, "timeline_id"],
    }
    found = match_claim_problems(fixture_table(), manifest)
    assert [
        {"code": p.code, "row": p.row, "column": list(p.column)} for p in found
    ] == [problem]
    response = post(server, body(dumps(manifest).encode(), parquet(fixture_table())))
    assert_refused_in_timetoshares_words(response, [], ["'clt_2'"], [problem])


def test_a_table_without_a_column_answers_the_schema_problem(
    server: TestClient,
) -> None:
    table = fixture_table().drop_columns(["certainty"])
    response = post(server, body(fixture_manifest(), parquet(table)))
    assert_refused_in_timetoshares_words(
        response,
        [],
        ["'certainty'"],
        [{"code": "schema_violation", "row": None, "column": ["certainty"]}],
    )


@pytest.mark.parametrize(
    ("content", "path", "message"),
    [
        (b"\x01\x00", [], "the body does not start with the manifest's length"),
        (
            struct.pack("<I", 100) + bytes(10),
            [],
            "the body states a manifest of 100 bytes and holds 10",
        ),
        (body(b"\xff", b""), [], "the manifest is not UTF-8 text"),
        (
            body(fixture_manifest(), b"not parquet"),
            [],
            "the MatchClaim table is no Parquet file",
        ),
        (body(fixture_manifest(), b""), [], "the MatchClaim table is no Parquet file"),
        (
            body(fixture_manifest()),
            [],
            "the body holds no file of the MatchClaim table",
        ),
        (
            body(fixture_manifest()) + struct.pack("<I", 100) + bytes(10),
            [],
            "the body states file 0 of the MatchClaim table of 100 bytes and holds 10",
        ),
        (
            body(fixture_manifest(), parquet(fixture_table())) + b"\x01\x00",
            [],
            "the body ends inside the length of file 1 of the MatchClaim table",
        ),
        (
            body(fixture_manifest(), parquet(fixture_table()))
            + struct.pack("<I", 10)
            + b"abc",
            [],
            "the body states file 1 of the MatchClaim table of 10 bytes and holds 3",
        ),
        (
            body(fixture_manifest(), parquet(fixture_table()), b"not parquet"),
            [],
            "file 1 of the MatchClaim table is no Parquet file",
        ),
    ],
    ids=[
        "short",
        "long manifest",
        "no UTF-8",
        "no Parquet",
        "no table",
        "no file",
        "long file",
        "short file prefix",
        "long second file",
        "second no Parquet",
    ],
)
def test_a_body_that_cannot_be_read_is_refused(
    server: TestClient, content: bytes, path: list[Any], message: str
) -> None:
    response = post(server, content)
    assert response.status_code == 422
    assert response.json() == {"detail": {"path": path, "message": message}}


def test_a_bare_id_in_the_manifest_is_refused_at_its_path(server: TestClient) -> None:
    manifest = fixture_manifest().replace(b'"#clt_1"\n', b'"clt_1"\n')
    response = post(server, body(manifest, b""))
    assert_refused_in_timetoshares_words(
        response, ["timelines", 0, "id"], ["'clt_1'", "'#'"]
    )


def test_timetoalign_refusing_the_manifest_keeps_the_validators_path(
    server: TestClient,
) -> None:
    manifest = fixture_manifest() + b"name: 5\n"
    response = post(server, body(manifest, parquet(fixture_table())))
    assert_refused_in_timetoshares_words(response, ["name"], ["#/name", "5"])


# A folder: several files read as one table.


def rows(start: int, stop: int, table: pa.Table | None = None) -> pa.Table:
    """The rows ``start`` to ``stop - 1`` of the fixture's table, or of ``table``."""
    whole = fixture_table() if table is None else table
    return whole.slice(start, stop - start)


def folder(server: TestClient, *tables: pa.Table) -> Any:
    """The answer to the fixture's manifest with ``tables``, each one file."""
    return post(server, body(fixture_manifest(), *(parquet(t) for t in tables)))


def test_two_files_of_the_fixtures_rows_are_the_fixtures_table(
    server: TestClient,
) -> None:
    response = folder(server, rows(0, 9), rows(9, 20))
    assert response.status_code == 200
    assert response.content == fixture_answer(server)


def test_eleven_files_are_read_in_the_order_posted(server: TestClient) -> None:
    files = [rows(index, index + 1) for index in range(10)] + [rows(10, 20)]
    response = folder(server, *files)
    assert response.status_code == 200
    assert response.content == fixture_answer(server)


def test_the_rows_come_in_the_order_of_the_files(server: TestClient) -> None:
    response = folder(server, rows(9, 20), rows(0, 9))
    reordered = pa.concat_tables([rows(9, 20), rows(0, 9)])
    one = post(server, body(fixture_manifest(), parquet(reordered)))
    assert (response.status_code, one.status_code) == (200, 200)
    assert response.content == one.content
    _, arrays = decoded(response.content)
    assert arrays["claim_ids"] == "\n".join(
        f"claim_{n}" for n in [*range(10, 19), *range(1, 10)]
    )


SHARED_B_FALSE = {
    "method": "imported",
    "date": "2026-11-20",
    "beliefs": [{"actor": B, "belief": "false", "date": "2026-11-20"}],
}
"""A provenance under the metadata key ``timetoshare:provenance``: B believes
it false."""


def without_row_provenance(table: pa.Table) -> pa.Table:
    index = table.schema.get_field_index("provenance")
    field = table.schema.field(index)
    return table.set_column(index, field, pa.nulls(table.num_rows, field.type))


def test_a_files_metadata_gives_its_rows_no_provenance(server: TestClient) -> None:
    first = with_provenance_key(without_row_provenance(rows(0, 9)), SHARED_B_FALSE)
    response = folder(server, first, rows(9, 20))
    assert response.status_code == 200
    header, arrays = decoded(response.content)
    fixture_header, fixture_arrays = decoded(fixture_answer(server))
    assert header == fixture_header == FIXTURE_HEADER
    beliefs = ("belief_offsets", "belief_actors", "belief_words")
    assert {k: v for k, v in arrays.items() if k not in beliefs} == {
        k: v for k, v in fixture_arrays.items() if k not in beliefs
    }
    assert arrays["belief_offsets"] == [0] * 11 + [1, 1, 3, 4, 4, 4, 4, 4]
    assert arrays["belief_actors"] == [1, 1, 0, 0]
    assert arrays["belief_words"] == [0, 1, 0, 0]


def test_a_files_metadata_states_no_provenance_beside_its_rows(
    server: TestClient,
) -> None:
    response = folder(
        server, rows(0, 9), with_provenance_key(rows(9, 20), SHARED_B_FALSE)
    )
    assert response.status_code == 200
    assert response.content == fixture_answer(server)


def test_one_column_of_two_types_in_two_files_is_refused(server: TestClient) -> None:
    second = rows(9, 20)
    index = second.schema.get_field_index("certainty")
    second = second.set_column(index, "certainty", pa.array(["1.0"] * 11))
    response = folder(server, rows(0, 9), second)
    assert_refused_in_timetoshares_words(
        response,
        [],
        ["'certainty'", "'0.parquet'", "'1.parquet'"],
        [{"code": "column_type_mismatch", "row": None, "column": ["certainty"]}],
    )


def test_the_files_are_read_in_a_temporary_folder_then_removed(
    server: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import tempfile

    import timetoshare.tables

    temporary = tmp_path / "temporary"
    temporary.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(temporary))
    read = timetoshare.tables.read_table
    given: list[tuple[Path, list[str]]] = []

    def reading(path: Any, **options: Any) -> Any:
        given.append((Path(path).parent, sorted(p.name for p in Path(path).iterdir())))
        return read(path, **options)

    monkeypatch.setattr(timetoshare.tables, "read_table", reading)
    response = folder(server, rows(0, 9), rows(9, 20))
    assert response.status_code == 200
    assert given == [(temporary, ["0.parquet", "1.parquet"])]
    assert list(temporary.iterdir()) == []


def test_the_route_needs_the_token(server: TestClient) -> None:
    content = body(fixture_manifest(), parquet(fixture_table()))
    response = server.post(ROUTE, content=content)
    assert response.status_code == 401
    assert response.json() == {"detail": "missing or invalid token"}


@pytest.mark.parametrize(
    ("module", "package", "message"),
    [
        ("timetoshare.tables", "timetoshare", "cannot check MatchClaim tables"),
        (
            "timetoalign.alignment.claims",
            "timetoalign",
            "cannot read MatchClaim tables",
        ),
    ],
)
@pytest.mark.parametrize("content", [b"", b"\x01\x00"], ids=["empty", "short"])
def test_without_the_table_modules_the_route_says_so(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    module: str,
    package: str,
    message: str,
    content: bytes,
) -> None:
    # A None entry makes every import of the module raise ImportError.
    monkeypatch.setitem(sys.modules, module, None)
    importlib.reload(tilie_server.routers.match_claims)
    app = importlib.reload(tilie_server.app).create_app(
        ServerSettings(HOST, PORT, TOKEN, tmp_path)
    )
    server = TestClient(app, base_url=f"http://{HOST}:{PORT}")
    assert server.get("/api/health", headers=AUTH).status_code == 200
    response = post(server, content)
    assert response.status_code == 501
    assert response.json() == {
        "detail": {
            "path": [],
            "message": f"the installed {package} {version(package)} {message}",
        }
    }
