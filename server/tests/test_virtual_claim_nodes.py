"""MatchClaims with a node on a virtual timeline; the expected values are
derived in ``README.md`` ("A MatchClaim on a virtual timeline") from a table
written out by hand."""

from __future__ import annotations

import json
import struct
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from fastapi.testclient import TestClient
from timetoshare.tables import MATCH_CLAIM_SCHEMA
from timetoshare.validate import SCHEMA_VERSION, data_root

from tilie_server.app import create_app
from tilie_server.settings import ServerSettings

TOKEN = "test-token-0123456789"
HOST = "127.0.0.1"
PORT = 8765
AUTH = {"Authorization": f"Bearer {TOKEN}"}
COLUMNS = "/api/match-claims"
EVENTS = "/api/match-claims/events"
BELIEF = "/api/match-claims/belief"

EDITOR = "https://example.org/people/editor"
DAY = "2026-11-22"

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


def manifest() -> bytes:
    """TimeToShare's fixture of virtual timelines, as its package holds it."""
    path = data_root() / "fixtures" / SCHEMA_VERSION / "groups"
    return (path / "virtual_member.minimal.yaml").read_bytes()


def cell(
    unit: str, number_type: str, number: int | float, denominator: int = 1
) -> dict:
    """A coordinate cell in the package form: the number once, as its type says."""
    if number_type == "float":
        members = dict(numerator=None, denominator=None, value=float(number))
    else:
        members = dict(numerator=number, denominator=denominator, value=None)
    return dict(**members, unit=unit, number_type=number_type)


def node(timeline: str, event: str, start: dict[str, Any]) -> dict[str, Any]:
    """A node with its start, no name, no end and no parse."""
    return {
        "timeline_id": timeline,
        "event_id": event,
        "event_name": None,
        "start": start,
        "end": None,
        "parse_id": None,
    }


def fraction(numerator: int, denominator: int) -> dict:
    """A ``fraction`` cell in quarters, as the events route answers it."""
    return cell("quarters", "fraction", numerator, denominator)


def seconds(value: float) -> dict:
    """A ``float`` cell in seconds, as the events route answers it."""
    return cell("seconds", "float", value)


def row(
    claim_id: str,
    a: tuple[str, str, dict[str, Any]],
    b: tuple[str, str, dict[str, Any]],
) -> dict[str, Any]:
    """A synchronous MatchClaim of two nodes, each with its start."""
    stated: dict[str, Any] = dict.fromkeys(MATCH_CLAIM_SCHEMA.names)
    stated.update(
        id=claim_id,
        is_synchronous=True,
        certainty=1.0,
        nodes=[node(*a), node(*b)],
    )
    return stated


def table() -> pa.Table:
    rows = [
        row(
            "claim_1",
            ("recording", "onset_1", seconds(1.5)),
            ("allegro_default", "note_1", fraction(3, 2)),
        ),
        row(
            "claim_2",
            ("allegro_by_hand", "note_2", fraction(7, 2)),
            ("recording", "onset_2", seconds(2.25)),
        ),
    ]
    return pa.Table.from_pylist(rows, schema=MATCH_CLAIM_SCHEMA)


def parquet(posted: pa.Table) -> bytes:
    sink = pa.BufferOutputStream()
    pq.write_table(posted, sink)
    return sink.getvalue().to_pybytes()


def prefixed(data: bytes) -> bytes:
    return struct.pack("<I", len(data)) + data


def table_body(posted: pa.Table | bytes) -> bytes:
    """The table route's body: the manifest and the table, each behind its length."""
    data = posted if isinstance(posted, bytes) else parquet(posted)
    return prefixed(manifest()) + prefixed(data)


def with_parameters(parameters: dict[str, Any], posted: pa.Table) -> bytes:
    """A request: the parameters behind their length, the table route's body."""
    return prefixed(json.dumps(parameters).encode("utf-8")) + table_body(posted)


def post(server: TestClient, route: str, content: bytes) -> Any:
    headers = {**AUTH, "Content-Type": "application/octet-stream"}
    return server.post(route, headers=headers, content=content)


def decoded(answer: bytes) -> tuple[dict[str, Any], dict[str, Any]]:
    """The header and the arrays of an answer, read by decision 0030's layout."""
    (length,) = struct.unpack_from("<I", answer)
    header = json.loads(answer[4 : 4 + length].decode("utf-8"))
    base = -(-(4 + length) // 8) * 8
    placed = header.pop("arrays")
    assert list(placed) == [name for name, _ in ARRAYS]
    arrays: dict[str, Any] = {}
    for name, kind in ARRAYS:
        start, count = placed[name]
        data = answer[base + start : base + start + count * struct.calcsize(kind)]
        arrays[name] = (
            data.decode("utf-8")
            if name == "claim_ids"
            else list(struct.unpack(f"<{count}{kind}", data))
        )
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


NONE = (0.0, 0, 0)

HEADER = {
    "format": "tilie-match-claims",
    "warnings": [],
    "version": 1,
    "rows": 2,
    "timelines": [
        {"id": "allegro_by_hand", "number_type": "fraction"},
        {"id": "allegro_default", "number_type": "fraction"},
        {"id": "recording", "number_type": "float"},
    ],
    "actors": [],
    "beliefs": ["true", "false", "unlikely"],
    "not_shown": [],
}

EXPECTED: dict[str, Any] = {
    "claim_ids": "claim_1\nclaim_2",
    "a.timeline": [1, 0],
    "b.timeline": [2, 2],
    "start_present": [1, 1],
    "end_present": [0, 0],
    "belief_offsets": [0, 0, 0],
    "belief_actors": [],
    "belief_words": [],
}

VALUES = {
    "a.start": [(1.5, 3, 2), (3.5, 7, 2)],
    "b.start": [(1.5, 0, 0), (2.25, 0, 0)],
    "a.end": [NONE, NONE],
    "b.end": [NONE, NONE],
}


def assert_answers(
    response: Any, header: dict[str, Any], arrays: dict[str, Any]
) -> None:
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/octet-stream"
    answered_header, answered = decoded(response.content)
    assert answered_header == header
    for name, expected in arrays.items():
        assert answered[name] == expected, name
    for column, expected in VALUES.items():
        assert values(answered, column) == expected, column


def test_the_table_route_answers_a_virtual_timeline_on_its_own_axis(
    server: TestClient,
) -> None:
    assert_answers(post(server, COLUMNS, table_body(table())), HEADER, EXPECTED)


def test_the_events_route_reads_a_virtual_node_back(server: TestClient) -> None:
    asked = {"claims": ["claim_2", "claim_1"]}
    response = post(server, EVENTS, with_parameters(asked, table()))
    assert response.status_code == 200, response.text
    assert response.json() == {
        "warnings": [],
        "claims": [
            {
                "id": "claim_2",
                "nodes": [
                    node("allegro_by_hand", "note_2", fraction(7, 2)),
                    node("recording", "onset_2", seconds(2.25)),
                ],
                "certainty": 1.0,
                "is_synchronous": True,
            },
            {
                "id": "claim_1",
                "nodes": [
                    node("recording", "onset_1", seconds(1.5)),
                    node("allegro_default", "note_1", fraction(3, 2)),
                ],
                "certainty": 1.0,
                "is_synchronous": True,
            },
        ],
    }


def test_a_belief_on_a_virtual_node_round_trips(server: TestClient) -> None:
    stated = {"claim": "claim_1", "actor": EDITOR, "belief": "false", "date": DAY}
    response = post(server, BELIEF, with_parameters(stated, table()))
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/vnd.apache.parquet"
    believed = pq.read_table(pa.BufferReader(response.content))
    posted = table()
    assert believed.column_names == posted.column_names
    assert (
        believed.drop_columns(["provenance"]).to_pylist()
        == posted.drop_columns(["provenance"]).to_pylist()
    )
    entry = {
        "stated_by": None,
        "date": None,
        "method": None,
        "service": None,
        "basis": None,
        "match": None,
        "note": None,
        "beliefs": [{"actor": EDITOR, "belief": "false", "date": DAY, "note": None}],
    }
    assert believed.column("provenance").to_pylist() == [entry, None]
    again = post(server, COLUMNS, table_body(response.content))
    header = {**HEADER, "actors": [EDITOR]}
    arrays = {
        **EXPECTED,
        "belief_offsets": [0, 1, 1],
        "belief_actors": [0],
        "belief_words": [1],
    }
    assert_answers(again, header, arrays)
