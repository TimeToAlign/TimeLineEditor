"""A package's shared MatchClaim table, read for each manifest; the expected
values are written out in ``README.md`` ("A package's shared MatchClaim
table") from the rows of TimeToShare's package fixture ``shared``."""

from __future__ import annotations

import json
import struct
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
import timetoshare.tables as tables
from fastapi.testclient import TestClient
from test_match_claims import NONE, decoded, exact, values
from timetoshare import loads
from timetoshare.tables import package_fixture_path

from tilie_server.app import create_app
from tilie_server.settings import ServerSettings

TOKEN = "test-token-0123456789"
HOST = "127.0.0.1"
PORT = 8765
AUTH = {"Authorization": f"Bearer {TOKEN}"}
TABLE = "/api/match-claims"
EVENTS = "/api/match-claims/events"
PROVENANCE = "/api/match-claims/provenance"
BELIEF = "/api/match-claims/belief"

A = "https://orcid.org/0000-0002-1825-0097"
DAY = "2026-11-22"
SHARED = {
    "date": "2026-11-20",
    "method": "imported",
    "service": "https://example.org/aligner",
}
"""S: the provenance every row of the fixture states."""

PROVENANCE_KEYS = (
    "stated_by",
    "date",
    "method",
    "service",
    "basis",
    "match",
    "note",
    "beliefs",
)

BELIEFS = ["true", "false", "unlikely"]

BACH = ["claim_1", "claim_2", "claim_5"]
HANDEL = ["claim_3", "claim_4"]


def quarters(number: int) -> dict[str, Any]:
    """A ``fraction`` cell in quarters, as the package form writes it."""
    return {
        "numerator": number,
        "denominator": 1,
        "value": None,
        "unit": "quarters",
        "number_type": "fraction",
    }


def samples(number: int) -> dict[str, Any]:
    """An ``int`` cell in samples, as the package form writes it."""
    return {
        "numerator": number,
        "denominator": None,
        "value": None,
        "unit": "samples",
        "number_type": "int",
    }


def node(
    timeline: str, event: str, start: dict[str, Any], end: dict[str, Any] | None = None
) -> dict[str, Any]:
    """A node as the table holds it and the events route answers it."""
    return {
        "timeline_id": timeline,
        "event_id": event,
        "event_name": None,
        "start": start,
        "end": end,
        "parse_id": None,
    }


ROWS = {
    "claim_1": [
        node("clt_1", "note_1", quarters(0)),
        node("dpt_1", "projection_1", samples(0)),
    ],
    "claim_2": [
        node("clt_1", "note_2", quarters(1)),
        node("dpt_1", "projection_2", samples(44100)),
    ],
    "claim_3": [
        node("clt_2", "note_5", quarters(0)),
        node("dpt_2", "projection_3", samples(0)),
    ],
    "claim_4": [
        node("clt_2", "note_6", quarters(2), quarters(3)),
        node("dpt_2", "projection_4", samples(88200), samples(132300)),
    ],
    "claim_5": [
        node("dpt_1", "projection_7", samples(132300)),
        node("clt_1", "note_3", quarters(3)),
    ],
}
"""The fixture's rows' nodes, written out from the README's table."""


@pytest.fixture
def server(tmp_path: Path) -> TestClient:
    app = create_app(ServerSettings(HOST, PORT, TOKEN, tmp_path))
    return TestClient(app, base_url=f"http://{HOST}:{PORT}")


def manifest(name: str) -> bytes:
    return package_fixture_path("shared", f"{name}.tts.yaml").read_bytes()


def table_file() -> bytes:
    path = package_fixture_path("shared", "tables", "MatchClaim", "part_a.parquet")
    return path.read_bytes()


def posted_table() -> pa.Table:
    return pq.read_table(pa.BufferReader(table_file()))


def parquet(table: pa.Table) -> bytes:
    sink = pa.BufferOutputStream()
    pq.write_table(table, sink)
    return sink.getvalue().to_pybytes()


def prefixed(data: bytes) -> bytes:
    return struct.pack("<I", len(data)) + data


def table_body(name: str, table: bytes | None = None) -> bytes:
    """The table route's body: the manifest ``name``, then the table's file."""
    posted = table_file() if table is None else table
    return prefixed(manifest(name)) + prefixed(posted)


def body(parameters: Any, name: str, table: bytes | None = None) -> bytes:
    """A request of the parameter routes: the parameters, then the table
    route's body."""
    return prefixed(json.dumps(parameters).encode("utf-8")) + table_body(name, table)


def post(server: TestClient, route: str, content: bytes) -> Any:
    headers = {**AUTH, "Content-Type": "application/octet-stream"}
    return server.post(route, headers=headers, content=content)


def answer(server: TestClient, name: str, table: bytes | None = None) -> bytes:
    response = post(server, TABLE, table_body(name, table))
    assert response.status_code == 200, response.text
    return response.content


def cell(entry: dict[str, Any]) -> dict[str, Any]:
    """A provenance cell holding ``entry``: every member, the absent ones null."""
    return {key: entry.get(key) for key in PROVENANCE_KEYS}


def believed(claim: str) -> dict[str, Any]:
    return {"claim": claim, "actor": A, "belief": "true", "date": DAY}


def test_the_fixture_is_as_the_readme_writes_it() -> None:
    table = posted_table()
    assert table.schema.metadata == {
        b"timetoshare:type": b"MatchClaim",
        b"timetoshare:version": b"0.2.0",
    }
    assert table.column("provenance").to_pylist() == [cell(SHARED)] * 5
    assert table.column("id").to_pylist() == [f"claim_{n}" for n in range(1, 6)]
    assert {row["id"]: row["nodes"] for row in table.to_pylist()} == ROWS


BACH_HEADER = {
    "format": "tilie-match-claims",
    "warnings": [],
    "version": 1,
    "rows": 3,
    "timelines": [
        {"id": "clt_1", "number_type": "fraction"},
        {"id": "dpt_1", "number_type": "int"},
    ],
    "actors": [],
    "beliefs": BELIEFS,
    "not_shown": [],
}

BACH_ARRAYS: dict[str, Any] = {
    "claim_ids": "\n".join(BACH),
    "a.timeline": [0, 0, 0],
    "b.timeline": [1, 1, 1],
    "start_present": [1, 1, 1],
    "end_present": [0, 0, 0],
    "belief_offsets": [0, 0, 0, 0],
    "belief_actors": [],
    "belief_words": [],
}

BACH_VALUES = {
    "a.start": [exact(0), exact(1), exact(3)],
    "b.start": [exact(0), exact(44100), exact(132300)],
    "a.end": [NONE] * 3,
    "b.end": [NONE] * 3,
}


def assert_bach(content: bytes, **beliefs: Any) -> None:
    header, arrays = decoded(content)
    assert header == {**BACH_HEADER, **beliefs.pop("header", {})}
    assert {name: arrays[name] for name in BACH_ARRAYS} == {**BACH_ARRAYS, **beliefs}
    assert {column: values(arrays, column) for column in BACH_VALUES} == BACH_VALUES


def test_the_table_route_answers_bachs_rows_against_bach(server: TestClient) -> None:
    assert_bach(answer(server, "bach"))


HANDEL_HEADER = {
    "format": "tilie-match-claims",
    "warnings": [],
    "version": 1,
    "rows": 2,
    "timelines": [
        {"id": "clt_2", "number_type": "fraction"},
        {"id": "dpt_2", "number_type": "int"},
    ],
    "actors": [],
    "beliefs": BELIEFS,
    "not_shown": [],
}

HANDEL_ARRAYS: dict[str, Any] = {
    "claim_ids": "\n".join(HANDEL),
    "a.timeline": [0, 0],
    "b.timeline": [1, 1],
    "start_present": [1, 1],
    "end_present": [0, 1],
    "belief_offsets": [0, 0, 0],
    "belief_actors": [],
    "belief_words": [],
}

HANDEL_VALUES = {
    "a.start": [exact(0), exact(2)],
    "b.start": [exact(0), exact(88200)],
    "a.end": [NONE, exact(3)],
    "b.end": [NONE, exact(132300)],
}


def assert_handel(content: bytes) -> None:
    header, arrays = decoded(content)
    assert header == HANDEL_HEADER
    assert {name: arrays[name] for name in HANDEL_ARRAYS} == HANDEL_ARRAYS
    assert {column: values(arrays, column) for column in HANDEL_VALUES} == HANDEL_VALUES


def test_the_table_route_answers_handels_rows_against_handel(
    server: TestClient,
) -> None:
    assert_handel(answer(server, "handel"))


def events(claim: str) -> dict[str, Any]:
    return {
        "id": claim,
        "nodes": ROWS[claim],
        "certainty": 1.0,
        "is_synchronous": True,
    }


@pytest.mark.parametrize(("name", "claims"), [("bach", BACH), ("handel", HANDEL)])
def test_the_events_route_answers_the_manifests_rows(
    server: TestClient, name: str, claims: list[str]
) -> None:
    response = post(server, EVENTS, body({"claims": claims}, name))
    assert response.status_code == 200
    assert response.json() == {
        "claims": [events(claim) for claim in claims],
        "warnings": [],
    }


def passed_over(claim: str) -> str:
    """The refusal of an ID the table holds in a row Bach passes over."""
    return (
        f"the MatchClaim '{claim}' is no MatchClaim of the manifest; a "
        "MatchClaim belongs to a manifest whose MatchClaim resource lists "
        "at least two of its timelines or the one timeline all its nodes "
        "lie on"
    )


def lacked(claim: str) -> str:
    """The refusal of an ID the table lacks."""
    return f"the MatchClaim table has no MatchClaim '{claim}'"


@pytest.mark.parametrize(
    ("route", "claim", "message"),
    [
        (EVENTS, "claim_3", passed_over("claim_3")),
        (PROVENANCE, "claim_4", passed_over("claim_4")),
        (EVENTS, "claim_99", lacked("claim_99")),
        (PROVENANCE, "claim_99", lacked("claim_99")),
    ],
)
def test_a_row_passed_over_is_no_row_of_the_manifests_table(
    server: TestClient, route: str, claim: str, message: str
) -> None:
    response = post(server, route, body({"claims": [claim]}, "bach"))
    assert response.status_code == 422
    assert response.json() == {"detail": {"path": ["claims", 0], "message": message}}


@pytest.mark.parametrize(("name", "claims"), [("bach", BACH), ("handel", HANDEL)])
def test_the_provenance_route_answers_the_manifests_rows(
    server: TestClient, name: str, claims: list[str]
) -> None:
    response = post(server, PROVENANCE, body({"claims": claims}, name))
    assert response.status_code == 200
    assert response.json() == {
        "claims": [{"id": claim, "provenance": SHARED} for claim in claims],
        "warnings": [],
    }


def believed_file(server: TestClient, table: bytes | None = None) -> pa.Table:
    response = post(server, BELIEF, body(believed("claim_1"), "bach", table))
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/vnd.apache.parquet"
    return pq.read_table(pa.BufferReader(response.content))


def test_a_belief_keeps_every_row_passed_over_in_its_place(
    server: TestClient,
) -> None:
    posted = posted_table()
    new = believed_file(server)
    others = [name for name in posted.column_names if name != "provenance"]
    assert new.select(others).equals(posted.select(others))
    assert new.schema.metadata == {
        b"timetoshare:type": b"MatchClaim",
        b"timetoshare:version": b"0.2.0",
    }
    belief = {"actor": A, "belief": "true", "date": DAY, "note": None}
    first = cell({**SHARED, "beliefs": [belief]})
    assert new.column("provenance").to_pylist() == [first] + [cell(SHARED)] * 4
    assert new.slice(2, 2).equals(posted.slice(2, 2))


def test_handels_rows_read_as_they_did_after_a_belief_in_bach(
    server: TestClient,
) -> None:
    written = parquet(believed_file(server))
    assert answer(server, "handel", written) == answer(server, "handel")
    assert_bach(
        answer(server, "bach", written),
        header={"actors": [A]},
        belief_offsets=[0, 1, 1, 1],
        belief_actors=[0],
        belief_words=[0],
    )


@pytest.mark.parametrize(
    ("claim", "message"),
    [("claim_3", passed_over("claim_3")), ("claim_99", lacked("claim_99"))],
)
def test_a_belief_in_a_row_passed_over_is_refused(
    server: TestClient, claim: str, message: str
) -> None:
    response = post(server, BELIEF, body(believed(claim), "bach"))
    assert response.status_code == 422
    assert response.json() == {"detail": {"path": ["claim"], "message": message}}


def with_rows(*nodes_of: tuple[str, list[dict[str, Any]], bool]) -> bytes:
    """The fixture's file with further rows, each (ID, nodes, synchronous),
    copying ``claim_1``'s other cells."""
    posted = posted_table()
    first = posted.slice(0, 1).to_pylist()[0]
    extra = pa.Table.from_pylist(
        [
            {**first, "id": claim, "nodes": nodes, "is_synchronous": synchronous}
            for claim, nodes, synchronous in nodes_of
        ],
        schema=posted.schema,
    )
    return parquet(pa.concat_tables([posted, extra]))


def reaching_out() -> bytes:
    """The fixture's file with a sixth row, ``claim_6``, from ``clt_1`` 0/1 to
    ``dpt_9`` 0, a timeline no manifest of the package holds."""
    nodes = [
        node("clt_1", "note_1", quarters(0)),
        node("dpt_9", "projection_99", samples(0)),
    ]
    return with_rows(("claim_6", nodes, True))


def test_timetoshare_reads_for_bach_without_the_claim_reaching_out(
    tmp_path: Path,
) -> None:
    (tmp_path / "part_a.parquet").write_bytes(reaching_out())
    bach = loads(manifest("bach").decode())
    kept = tables.read_table(tmp_path, timelines=["clt_1", "dpt_1"], type="MatchClaim")
    assert kept.column("id").to_pylist() == ["claim_1", "claim_2", "claim_5"]
    assert tables.match_claim_problems(kept, bach) == []


def test_a_matchclaim_belonging_to_no_manifest_is_passed_over(
    server: TestClient,
) -> None:
    assert_bach(answer(server, "bach", reaching_out()))
    assert_handel(answer(server, "handel", reaching_out()))
    response = post(
        server, EVENTS, body({"claims": ["claim_6"]}, "bach", reaching_out())
    )
    assert response.status_code == 422
    assert response.json() == {
        "detail": {"path": ["claims", 0], "message": passed_over("claim_6")}
    }


def many_nodes() -> bytes:
    """The fixture's file with ``claim_7`` on ``clt_1``, ``dpt_1`` and
    ``clt_2`` and ``claim_8``, two nodes on ``clt_1``."""
    three = [
        node("clt_1", "note_1", quarters(0)),
        node("dpt_1", "projection_1", samples(0)),
        node("clt_2", "note_5", quarters(0)),
    ]
    one_timeline = [
        node("clt_1", "note_1", quarters(0)),
        node("clt_1", "note_2", quarters(1)),
    ]
    return with_rows(("claim_7", three, True), ("claim_8", one_timeline, False))


def test_a_matchclaim_belongs_where_two_of_its_timelines_are_listed(
    server: TestClient,
) -> None:
    header, _ = decoded(answer(server, "bach", many_nodes()))
    assert header["not_shown"] == [
        {"id": "claim_7", "reason": "3 nodes"},
        {"id": "claim_8", "reason": "two nodes on one timeline"},
    ]
    assert_bach(
        answer(server, "bach", many_nodes()),
        header={"not_shown": header["not_shown"]},
    )
    assert_handel(answer(server, "handel", many_nodes()))


def alone(name: str) -> bytes:
    """The manifest ``name`` with its ``resources`` left out, as JSON: a
    manifest alone, naming no MatchClaim resource."""
    read = loads(manifest(name).decode())
    del read["resources"]
    return json.dumps(read).encode("utf-8")


def unknown(row: int, at: int, timeline: str) -> dict[str, Any]:
    return {
        "code": "unknown_timeline",
        "row": row,
        "column": ["nodes", at, "timeline_id"],
        "message": f"the manifest has no timeline '{timeline}'",
    }


@pytest.mark.parametrize(
    ("route", "parameters"),
    [
        (TABLE, None),
        (EVENTS, {"claims": []}),
        (PROVENANCE, {"claims": []}),
        (BELIEF, believed("claim_1")),
    ],
)
def test_a_manifest_naming_no_matchclaim_resource_reads_every_row(
    server: TestClient, route: str, parameters: Any
) -> None:
    content = prefixed(alone("bach")) + prefixed(table_file())
    if parameters is not None:
        content = prefixed(json.dumps(parameters).encode("utf-8")) + content
    response = post(server, route, content)
    assert response.status_code == 422
    assert response.json() == {
        "detail": {
            "path": [],
            "message": "the manifest has no timeline 'clt_2'",
            "problems": [
                unknown(2, 0, "clt_2"),
                unknown(2, 1, "dpt_2"),
                unknown(3, 0, "clt_2"),
                unknown(3, 1, "dpt_2"),
            ],
        }
    }
