"""The MatchClaims' events; the expected values are derived in ``README.md``
("MatchClaim events") from the TimeToShare table fixture's rows, written out by
hand."""

from __future__ import annotations

import json
import struct
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from fastapi.testclient import TestClient
from refusals import assert_refused_in_timetoshares_words
from timetoshare import dumps, loads
from timetoshare.tables import fixture_path

from tilie_server.app import create_app
from tilie_server.settings import ServerSettings

TOKEN = "test-token-0123456789"
HOST = "127.0.0.1"
PORT = 8765
AUTH = {"Authorization": f"Bearer {TOKEN}"}
EVENTS = "/api/match-claims/events"


@pytest.fixture
def server(tmp_path: Path) -> TestClient:
    app = create_app(ServerSettings(HOST, PORT, TOKEN, tmp_path))
    return TestClient(app, base_url=f"http://{HOST}:{PORT}")


def fixture_manifest() -> bytes:
    return fixture_path("tables.tts.yaml").read_bytes()


def prefixed(data: bytes) -> bytes:
    return struct.pack("<I", len(data)) + data


def table_body(manifest: bytes | None = None) -> bytes:
    """The table route's body: the manifest and the table, each behind its
    length."""
    table = fixture_path("match_claims.parquet").read_bytes()
    posted = fixture_manifest() if manifest is None else manifest
    return prefixed(posted) + prefixed(table)


def body(parameters: Any, manifest: bytes | None = None) -> bytes:
    """A request: the parameters behind their length, the table route's body."""
    return prefixed(json.dumps(parameters).encode("utf-8")) + table_body(manifest)


def post(server: TestClient, content: bytes) -> Any:
    headers = {**AUTH, "Content-Type": "application/octet-stream"}
    return server.post(EVENTS, headers=headers, content=content)


Cell = dict[str, Any] | None
"""A coordinate cell as the package form writes it, or none."""


def quarters(numerator: int, denominator: int = 1) -> Cell:
    """A ``fraction`` cell in quarters."""
    return {
        "numerator": numerator,
        "denominator": denominator,
        "value": None,
        "unit": "quarters",
        "number_type": "fraction",
    }


def samples(number: int) -> Cell:
    """An ``int`` cell in samples."""
    return {
        "numerator": number,
        "denominator": None,
        "value": None,
        "unit": "samples",
        "number_type": "int",
    }


def seconds(value: float) -> Cell:
    """A ``float`` cell in seconds."""
    return {
        "numerator": None,
        "denominator": None,
        "value": value,
        "unit": "seconds",
        "number_type": "float",
    }


def node(
    timeline: str, event: str, name: str | None, start: Cell = None
) -> dict[str, Any]:
    """An answered node: its timeline, event, name and start (no end, no parse)."""
    return {
        "timeline_id": timeline,
        "event_id": event,
        "event_name": name,
        "start": start,
        "end": None,
        "parse_id": None,
    }


def claim(
    claim_id: str, *nodes: dict[str, Any], synchronous: bool = True
) -> dict[str, Any]:
    """An answered MatchClaim: its nodes in the table's order."""
    return {
        "id": claim_id,
        "nodes": list(nodes),
        "certainty": 1.0,
        "is_synchronous": synchronous,
    }


ASKED = ["claim_1", "claim_4", "claim_7", "claim_11", "claim_12", "claim_15"]
"""The MatchClaims of the README's table."""

CHUNK = "CHUNK_SENTINEL"
NOMATCH = "NOMATCH_SENTINEL"
"""The table's reserved strings, written as the strings they are."""

CLAIM_11 = claim(
    "claim_11",
    node("dpt_1", CHUNK, "downbeat 3", samples(441000)),
    node("cpt_1", CHUNK, None, seconds(10.0)),
)
CLAIM_12 = claim(
    "claim_12",
    node("clt_1", "note_10", "E5"),
    node("dpt_1", NOMATCH, None),
    synchronous=False,
)
CLAIM_16 = claim(
    "claim_16",
    node("cpt_1", CHUNK, None, seconds(1.0)),
    node("clt_1", "note_2", "D4", quarters(1)),
)
CLAIM_18 = claim(
    "claim_18",
    node("dpt_1", "inserted_1", None),
    node("clt_1", NOMATCH, None),
    synchronous=False,
)
CLAIM_19 = claim(
    "claim_19",
    node("cpt_1", "onset_6", None, seconds(12.0)),
    node("clt_1", "note_15", "D6", quarters(12)),
    node("dpt_1", CHUNK, None, samples(529200)),
)
"""Three nodes on three timelines: one MatchClaim joining all of them."""
CLAIM_20 = claim(
    "claim_20",
    node("clt_1", "note_18", "E6", quarters(13)),
    node("clt_1", "note_19", "E6", quarters(15)),
    synchronous=False,
)
"""Two nodes on one timeline, each with its coordinate."""

ANSWERED = [
    claim(
        "claim_1",
        node("clt_1", "note_1", "C4", quarters(0)),
        node("dpt_1", "projection_1", None, samples(0)),
    ),
    claim(
        "claim_4",
        node("dpt_1", "projection_4", None, samples(132300)),
        node("clt_1", "note_4", "G4", quarters(3)),
    ),
    claim(
        "claim_7",
        node("clt_1", "note_6", "A4", quarters(5)),
        node("cpt_1", "onset_2", None, seconds(5.0)),
    ),
    CLAIM_11,
    CLAIM_12,
    claim(
        "claim_15",
        node("clt_2", "note_13", "A5", quarters(1)),
        node("dpt_1", "projection_9", None, samples(396900)),
    ),
]
"""The answer to :data:`ASKED`, written from the README's table."""


def test_the_events_of_the_claims_asked_for_in_their_order(server: TestClient) -> None:
    response = post(server, body({"claims": ASKED}))
    assert response.status_code == 200
    answer = response.json()
    assert answer == {"claims": ANSWERED, "warnings": []}
    assert [list(item) for item in answer["claims"]] == [list(ANSWERED[0])] * 6
    assert [list(n) for c in answer["claims"] for n in c["nodes"]] == [
        list(ANSWERED[0]["nodes"][0])
    ] * 12


def test_a_claim_of_three_nodes_answers_every_node(server: TestClient) -> None:
    response = post(server, body({"claims": ["claim_19"]}))
    assert response.status_code == 200
    assert response.json() == {"claims": [CLAIM_19], "warnings": []}


def test_two_nodes_on_one_timeline_answer_as_the_table_has_them(
    server: TestClient,
) -> None:
    response = post(server, body({"claims": ["claim_20"]}))
    assert response.status_code == 200
    assert response.json() == {"claims": [CLAIM_20], "warnings": []}


def test_a_sentinel_side_is_answered_as_its_reserved_string(server: TestClient) -> None:
    asked = ["claim_16", "claim_11", "claim_12", "claim_18"]
    response = post(server, body({"claims": asked}))
    assert response.status_code == 200
    assert response.json() == {
        "claims": [CLAIM_16, CLAIM_11, CLAIM_12, CLAIM_18],
        "warnings": [],
    }


def folder_body(parameters: Any, *tables: pa.Table) -> bytes:
    """A request posting the MatchClaim table as ``tables``, each one file."""
    files = []
    for table in tables:
        sink = pa.BufferOutputStream()
        pq.write_table(table, sink)
        files.append(prefixed(sink.getvalue().to_pybytes()))
    text = json.dumps(parameters).encode("utf-8")
    return prefixed(text) + prefixed(fixture_manifest()) + b"".join(files)


def fixture_rows(start: int, stop: int) -> pa.Table:
    """The rows ``start`` to ``stop - 1`` of the fixture's table."""
    return pq.read_table(fixture_path("match_claims.parquet")).slice(
        start, stop - start
    )


def test_a_folder_table_answers_as_its_one_file(server: TestClient) -> None:
    asked = {"claims": ["claim_1", "claim_11", "claim_12"]}
    response = post(server, folder_body(asked, fixture_rows(0, 9), fixture_rows(9, 18)))
    assert response.status_code == 200
    assert response.json() == {
        "claims": [ANSWERED[0], CLAIM_11, CLAIM_12],
        "warnings": [],
    }


def test_a_column_a_file_lacks_reads_as_null(server: TestClient) -> None:
    second = fixture_rows(9, 18).drop_columns(["certainty"])
    asked = {"claims": ["claim_1", "claim_11"]}
    response = post(server, folder_body(asked, fixture_rows(0, 9), second))
    assert response.status_code == 200
    assert response.json() == {
        "claims": [ANSWERED[0], {**CLAIM_11, "certainty": None}],
        "warnings": [],
    }


def test_no_claims_asked_for_answer_none(server: TestClient) -> None:
    response = post(server, body({"claims": []}))
    assert response.status_code == 200
    assert response.json() == {"claims": [], "warnings": []}


@pytest.mark.parametrize(
    ("parameters", "path", "message"),
    [
        (
            {"claims": ["claim_1", "claim_99"]},
            ["claims", 1],
            "the MatchClaim table has no MatchClaim 'claim_99'",
        ),
        (
            {"claims": "claim_1"},
            ["claims"],
            "the parameter 'claims' is no list of MatchClaim IDs",
        ),
        (
            {"claims": [], "note": "x"},
            ["note"],
            "'note' is no parameter of this route",
        ),
    ],
)
def test_parameters_are_refused_at_their_name(
    server: TestClient, parameters: Any, path: list[Any], message: str
) -> None:
    response = post(server, body(parameters))
    assert response.status_code == 422
    assert response.json() == {"detail": {"path": path, "message": message}}


EMPTY_MANIFEST = "the manifest is not an object"
"""The table route's refusal of a manifest of length 0."""


def test_a_second_table_before_the_manifest_is_refused(server: TestClient) -> None:
    content = prefixed(b'{"claims": []}') + prefixed(b"") + table_body()
    response = post(server, content)
    assert response.status_code == 422
    assert response.json() == {"detail": {"path": [], "message": EMPTY_MANIFEST}}


def test_a_match_claim_table_the_checks_refuse_is_refused(server: TestClient) -> None:
    manifest = loads(fixture_manifest().decode())
    del manifest["timelines"][0]["children"]
    response = post(
        server, body({"claims": ["claim_1"]}, manifest=dumps(manifest).encode())
    )
    assert_refused_in_timetoshares_words(
        response,
        [],
        ["'clt_2'"],
        [
            {
                "code": "unknown_timeline",
                "row": 14,
                "column": ["nodes", 0, "timeline_id"],
            }
        ],
    )


def test_the_route_needs_the_token(server: TestClient) -> None:
    response = server.post(EVENTS, content=body({"claims": []}))
    assert response.status_code == 401
    assert response.json() == {"detail": "missing or invalid token"}
