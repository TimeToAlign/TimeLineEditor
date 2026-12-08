"""The warnings in the computing routes' answers (README, "Warnings in the
answers")."""

from __future__ import annotations

import importlib.util
import json
import logging
import sys
import threading
import warnings
from collections.abc import Callable
from importlib.metadata import PackageNotFoundError
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from fastapi.testclient import TestClient
from test_match_claims import decoded

import tilie_server.manifests
import tilie_server.routers.claim_events
import tilie_server.routers.claim_provenance
import tilie_server.routers.flows
import tilie_server.routers.match_claims
import tilie_server.routers.measure_maps
import tilie_server.routers.packages
from tilie_server.answers import (
    WARNINGS_HEADER,
    Recorder,
    Recording,
    answered,
)
from tilie_server.app import create_app
from tilie_server.manifests import Refusal
from tilie_server.settings import ServerSettings

SCRIPT = Path(__file__).parent.parent / "scripts" / "record_answers.py"
HOST = "127.0.0.1"
PORT = 8765
TOKEN = "recording-token"
PUBLIC_HOST = "tilie.example.org"
AUTH = {"Authorization": f"Bearer {TOKEN}"}
TIMEOUT = 60.0
"""A safety net only: how long a step may take before the test gives up."""

JSON = "json"
HEADER = "header"
TABLE = "table"

COMPUTING = {
    "measure-maps": (tilie_server.routers.measure_maps, "read_manifest", JSON),
    "flows": (tilie_server.routers.flows, "read_manifest", JSON),
    "flows-findings": (tilie_server.routers.flows, "read_manifest", JSON),
    "flows-flow-maps": (tilie_server.routers.flows, "read_manifest", HEADER),
    "match-claims": (tilie_server.routers.match_claims, "read_manifest", TABLE),
    "match-claims-folder": (tilie_server.routers.match_claims, "read_manifest", TABLE),
    "match-claims-provenance": (
        tilie_server.routers.claim_provenance,
        "read_manifest",
        JSON,
    ),
    "match-claims-belief": (
        tilie_server.routers.claim_provenance,
        "read_manifest",
        HEADER,
    ),
    "match-claims-events": (
        tilie_server.routers.claim_events,
        "read_manifest",
        JSON,
    ),
    "packages": (tilie_server.routers.packages, "read_header", HEADER),
}
"""Each recording of a computing route: the module and name of the function the
route reads its input through, and where its answer carries the warnings."""

RAISED = [
    {"category": "UserWarning", "message": "read once"},
    {"category": "RuntimeWarning", "message": "read twice"},
]
"""What an answer gives of the replaced reader's warnings: each pair once, in
the order first raised."""


@pytest.fixture(scope="module")
def script() -> ModuleType:
    """The recording script, loaded as a module."""
    spec = importlib.util.spec_from_file_location("record_answers", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def client(root: Path) -> TestClient:
    app = create_app(ServerSettings(HOST, PORT, TOKEN, root))
    return TestClient(app, base_url=f"http://{HOST}:{PORT}")


def warnings_of(carrier: str, response: Any) -> tuple[list[Any], Any]:
    """The answer's warnings, and the answer without them."""
    if carrier == JSON:
        answer = response.json()
        return answer.pop("warnings"), answer
    if carrier == TABLE:
        header, arrays = decoded(response.content)
        return header.pop("warnings"), (header, arrays)
    return json.loads(response.headers[WARNINGS_HEADER]), response.content


def warning_reader(read: Callable[..., Any]) -> Callable[..., Any]:
    """``read``, raising :data:`RAISED` first."""

    def warned(*args: Any, **kwargs: Any) -> Any:
        for _ in range(2):
            warnings.warn("read once", UserWarning, stacklevel=1)
        warnings.warn("read twice", RuntimeWarning, stacklevel=1)
        return read(*args, **kwargs)

    return warned


@pytest.mark.parametrize("name", list(COMPUTING))
def test_every_computing_route_answers_the_warnings_raised(
    script: ModuleType,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    name: str,
) -> None:
    module, reader, carrier = COMPUTING[name]
    _, _, request = script.RECORDINGS[name]
    plain = request(client(tmp_path))
    assert plain.status_code == 200, plain.text
    plain_warnings, plain_answer = warnings_of(carrier, plain)
    monkeypatch.setattr(module, reader, warning_reader(getattr(module, reader)))
    for _ in range(2):
        warned = request(client(tmp_path))
        assert warned.status_code == 200, warned.text
        warned_warnings, warned_answer = warnings_of(carrier, warned)
        assert warned_warnings == RAISED + plain_warnings
        assert warned_answer == plain_answer


def test_two_requests_at_once_keep_their_own_warnings(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    both_raised = threading.Barrier(2, timeout=TIMEOUT)
    categories = {"a": UserWarning, "b": RuntimeWarning}

    def expanded(manifest: dict[str, Any], _measure_map: Any) -> list[Any]:
        name = manifest["name"]
        for _ in range(2):
            warnings.warn(name, categories[name], stacklevel=1)
            both_raised.wait()
        return []

    monkeypatch.setattr(
        tilie_server.routers.measure_maps, "expanded_measure_maps", expanded
    )
    answers: dict[str, Any] = {}
    with client(tmp_path) as shared:

        def ask(name: str) -> None:
            answers[name] = shared.post(
                "/api/measure-maps", headers=AUTH, json={"name": name}
            )

        threads = [threading.Thread(target=ask, args=(name,)) for name in "ab"]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(TIMEOUT)
    assert {name: answer.json() for name, answer in answers.items()} == {
        "a": {
            "measure_maps": [],
            "warnings": [{"category": "UserWarning", "message": "a"}],
        },
        "b": {
            "measure_maps": [],
            "warnings": [{"category": "RuntimeWarning", "message": "b"}],
        },
    }


def displayed_by(
    monkeypatch: pytest.MonkeyPatch,
) -> list[tuple[str, type[Warning]]]:
    """What the display the server replaced is handed from now on; call it
    after the application is built."""
    displayed: list[tuple[str, type[Warning]]] = []

    def display(message: Any, category: type[Warning], *_: Any) -> None:
        displayed.append((str(message), category))

    recorder = warnings.showwarning
    assert isinstance(recorder, Recorder)
    monkeypatch.setattr(recorder, "shown", display)
    return displayed


def test_a_refusal_carries_no_warnings_and_displays_them(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def refused(_manifest: Any, _measure_map: Any) -> list[Any]:
        warnings.warn("before the refusal", UserWarning, stacklevel=1)
        raise Refusal(["measure_maps"], "refused")

    monkeypatch.setattr(
        tilie_server.routers.measure_maps, "expanded_measure_maps", refused
    )
    app = client(tmp_path)
    displayed = displayed_by(monkeypatch)
    response = app.post("/api/measure-maps", headers=AUTH, json={})
    assert response.status_code == 422
    assert response.json() == {
        "detail": {"path": ["measure_maps"], "message": "refused"}
    }
    assert WARNINGS_HEADER.lower() not in response.headers
    assert displayed == [("before the refusal", UserWarning)]


def test_a_failure_displays_the_warnings_raised_before(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def failing(_manifest: Any, _measure_map: Any) -> list[Any]:
        warnings.warn("before the failure", UserWarning, stacklevel=1)
        raise KeyError("x")

    monkeypatch.setattr(
        tilie_server.routers.measure_maps, "expanded_measure_maps", failing
    )
    app = client(tmp_path)
    displayed = displayed_by(monkeypatch)
    response = app.post("/api/measure-maps", headers=AUTH, json={})
    assert response.status_code == 500
    assert response.json() == {
        "detail": {"path": [], "message": "the server failed: KeyError: 'x'"}
    }
    assert displayed == [("before the failure", UserWarning)]


def test_a_failing_encoding_displays_the_warnings(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    client(tmp_path)
    displayed = displayed_by(monkeypatch)

    def compute() -> dict[str, Any]:
        warnings.warn("before the encoding", UserWarning, stacklevel=1)
        return {}

    def respond(_value: dict[str, Any], _raised: Any) -> Any:
        raise RuntimeError("cannot encode")

    with pytest.raises(RuntimeError, match="cannot encode"):
        answered(compute, respond)
    assert displayed == [("before the encoding", UserWarning)]


def test_the_recorder_is_put_back_before_a_request(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def expanded(_manifest: Any, _measure_map: Any) -> list[Any]:
        warnings.warn("recorded again", UserWarning, stacklevel=1)
        return []

    monkeypatch.setattr(
        tilie_server.routers.measure_maps, "expanded_measure_maps", expanded
    )
    app = client(tmp_path)
    recorder = warnings.showwarning
    assert isinstance(recorder, Recorder)
    stood_in: list[Any] = []
    monkeypatch.setattr(warnings, "showwarning", lambda *shown: stood_in.append(shown))
    response = app.post("/api/measure-maps", headers=AUTH, json={})
    assert response.status_code == 200, response.text
    assert response.json() == {
        "measure_maps": [],
        "warnings": [{"category": "UserWarning", "message": "recorded again"}],
    }
    assert stood_in == []
    assert warnings.showwarning is recorder


def test_a_warning_raised_again_is_answered_once(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def repeating(_manifest: Any, _measure_map: Any) -> list[Any]:
        for _ in range(1000):
            warnings.warn("again", UserWarning, stacklevel=1)
        return []

    monkeypatch.setattr(
        tilie_server.routers.measure_maps, "expanded_measure_maps", repeating
    )
    response = client(tmp_path).post("/api/measure-maps", headers=AUTH, json={})
    assert response.status_code == 200, response.text
    assert response.json() == {
        "measure_maps": [],
        "warnings": [{"category": "UserWarning", "message": "again"}],
    }


DISTINCT = 30
"""How many distinct warnings the bounded answers' reader raises."""

BOUNDED = [
    *({"category": "UserWarning", "message": f"w{index}"} for index in range(19)),
    {"category": "UserWarning", "message": "… and 11 more warnings"},
]
"""The warnings answered for :data:`DISTINCT` distinct ones: 19 and a count."""


@pytest.mark.parametrize("name", ["measure-maps", "match-claims", "flows-flow-maps"])
def test_the_warnings_are_bounded_in_every_carrier(
    script: ModuleType,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    name: str,
) -> None:
    module, reader, carrier = COMPUTING[name]
    _, _, request = script.RECORDINGS[name]
    plain = request(client(tmp_path))
    assert plain.status_code == 200, plain.text
    assert warnings_of(carrier, plain)[0] == []
    read = getattr(module, reader)

    def warned(*args: Any, **kwargs: Any) -> Any:
        for index in range(DISTINCT):
            warnings.warn(f"w{index}", UserWarning, stacklevel=1)
        return read(*args, **kwargs)

    monkeypatch.setattr(module, reader, warned)
    app = client(tmp_path)
    displayed = displayed_by(monkeypatch)
    response = request(app)
    assert response.status_code == 200, response.text
    assert warnings_of(carrier, response)[0] == BOUNDED
    assert displayed == [(f"w{index}", UserWarning) for index in range(19, 30)]


def long_message(index: int) -> str:
    """The message of the ``index``-th long warning: 601 or more characters."""
    return f"{index}" + "x" * 600


LONG_BOUNDED = [
    *(
        {"category": "UserWarning", "message": long_message(index)[:499] + "…"}
        for index in range(7)
    ),
    {"category": "UserWarning", "message": "… and 3 more warnings"},
]
"""The warnings answered for ten long ones: seven cut, and a count."""


@pytest.mark.parametrize("name", ["measure-maps", "match-claims-belief"])
def test_long_messages_are_cut_and_bounded_in_bytes(
    script: ModuleType,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    name: str,
) -> None:
    module, reader, carrier = COMPUTING[name]
    _, _, request = script.RECORDINGS[name]
    read = getattr(module, reader)

    def warned(*args: Any, **kwargs: Any) -> Any:
        for index in range(10):
            warnings.warn(long_message(index), UserWarning, stacklevel=1)
        return read(*args, **kwargs)

    monkeypatch.setattr(module, reader, warned)
    app = client(tmp_path)
    displayed = displayed_by(monkeypatch)
    response = request(app)
    assert response.status_code == 200, response.text
    assert warnings_of(carrier, response)[0] == LONG_BOUNDED
    if carrier == HEADER:
        assert len(response.headers[WARNINGS_HEADER]) == 3882
    assert displayed == [(long_message(index), UserWarning) for index in (7, 8, 9)]


def test_repeats_keep_the_order_first_raised() -> None:
    recorder = Recorder(lambda *_: None)
    with Recording() as recorded:
        for index, message in enumerate("abacb"):
            recorder(UserWarning(message), UserWarning, "file.py", index)
    assert recorded.answer().given == [
        {"category": "UserWarning", "message": message} for message in "abc"
    ]


def test_a_warning_outside_a_request_is_displayed_as_before() -> None:
    displayed: list[tuple[str, type[Warning]]] = []

    def display(message: Any, category: type[Warning], *_: Any) -> None:
        displayed.append((str(message), category))

    recorder = Recorder(display)
    recorder(UserWarning("outside"), UserWarning, "file.py", 1)
    with Recording() as recorded:
        recorder(RuntimeWarning("inside"), RuntimeWarning, "file.py", 2)
    recorder(UserWarning("after"), UserWarning, "file.py", 3)
    assert displayed == [("outside", UserWarning), ("after", UserWarning)]
    assert recorded.answer().given == [
        {"category": "RuntimeWarning", "message": "inside"}
    ]


JSON_ROUTES = [
    "/api/measure-maps",
    "/api/flows",
    "/api/match-claims/provenance",
    "/api/match-claims/events",
]
FILE_ROUTES = [
    "/api/flows/flow-maps",
    "/api/match-claims/belief",
    "/api/packages",
]


def test_the_openapi_description_names_the_warnings(tmp_path: Path) -> None:
    paths = create_app(ServerSettings(HOST, PORT, TOKEN, tmp_path)).openapi()["paths"]
    for route in JSON_ROUTES:
        (content,) = paths[route]["post"]["responses"]["200"]["content"].values()
        schema = content["schema"]
        assert schema["required"] == ["warnings"], route
        assert schema["properties"]["warnings"]["items"]["required"] == [
            "category",
            "message",
        ], route
    for route in FILE_ROUTES:
        headers = paths[route]["post"]["responses"]["200"]["headers"]
        assert list(headers) == [WARNINGS_HEADER], route
    table = paths["/api/match-claims"]["post"]["responses"]["200"]
    assert table["description"] == (
        "The columns; the JSON header holds the member ``warnings``, the "
        "warnings raised while they were computed."
    )


@pytest.mark.parametrize(
    ("error", "message"),
    [
        (KeyError("x"), "the server failed: KeyError: 'x'"),
        (RuntimeError(), "the server failed: RuntimeError"),
    ],
    ids=["with text", "without text"],
)
def test_an_unexpected_failure_answers_its_class_and_text(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
    error: Exception,
    message: str,
) -> None:
    def failing(_manifest: Any, _measure_map: Any) -> list[Any]:
        raise error

    monkeypatch.setattr(
        tilie_server.routers.measure_maps, "expanded_measure_maps", failing
    )
    with caplog.at_level(logging.ERROR, logger="tilie_server"):
        response = client(tmp_path).post("/api/measure-maps", headers=AUTH, json={})
    assert response.status_code == 500
    assert response.json() == {"detail": {"path": [], "message": message}}
    assert response.headers.get_list("referrer-policy") == ["no-referrer"]
    (record,) = caplog.records
    assert (record.name, record.levelno) == ("tilie_server", logging.ERROR)
    assert record.exc_info is not None and record.exc_info[1] is error


def test_a_public_server_names_the_class_alone(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    text = "cannot write /srv/tilie/tmp/tilie-table-x/0.parquet"

    def failing(_manifest: Any, _measure_map: Any) -> list[Any]:
        raise OSError(text)

    monkeypatch.setattr(
        tilie_server.routers.measure_maps, "expanded_measure_maps", failing
    )
    settings = ServerSettings(
        "0.0.0.0",
        8000,
        None,
        tmp_path,
        tmp_path,
        public_hosts=(PUBLIC_HOST,),
        files=False,
    )
    public = TestClient(create_app(settings), base_url=f"http://{PUBLIC_HOST}")
    with caplog.at_level(logging.ERROR, logger="tilie_server"):
        response = public.post("/api/measure-maps", json={})
    assert response.status_code == 500
    assert response.json() == {
        "detail": {"path": [], "message": "the server failed: OSError"}
    }
    assert "/srv/" not in response.text
    (record,) = caplog.records
    assert (record.name, record.levelno) == ("tilie_server", logging.ERROR)
    assert record.getMessage() == (
        f"POST /api/measure-maps failed: the server failed: OSError: {text}"
    )


def test_a_missing_timetoalign_is_named(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def missing(name: str) -> str:
        raise PackageNotFoundError(name)

    monkeypatch.setattr(tilie_server.manifests, "version", missing)
    health = client(tmp_path).get("/api/health", headers=AUTH)
    assert health.status_code == 200
    assert health.json()["timetoalign"] is None
    # None in sys.modules makes the import raise ImportError.
    monkeypatch.setitem(sys.modules, "timetoalign.timelines.structure", None)
    response = client(tmp_path).post("/api/measure-maps", headers=AUTH, json={})
    assert response.status_code == 501
    assert response.json() == {
        "detail": {
            "path": [],
            "message": "timetoalign is not installed, "
            "so the server cannot expand measure maps",
        }
    }


def test_the_openapi_description_names_the_failure(tmp_path: Path) -> None:
    paths = create_app(ServerSettings(HOST, PORT, TOKEN, tmp_path)).openapi()["paths"]
    api = {route: methods for route, methods in paths.items() if "/api/" in route}
    for route, methods in api.items():
        for method, operation in methods.items():
            failure = operation["responses"]["500"]["content"]["application/json"]
            detail = failure["schema"]["properties"]["detail"]
            assert detail["required"] == ["path", "message"], (method, route)
