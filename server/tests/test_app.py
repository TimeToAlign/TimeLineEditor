from __future__ import annotations

import asyncio
import builtins
import json
import logging
import struct
import subprocess
import sys
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

import tilie_server.app
import tilie_server.routers.claim_events
import tilie_server.routers.claim_provenance
import tilie_server.routers.files
import tilie_server.routers.flows
import tilie_server.routers.match_claims
import tilie_server.routers.measure_maps
import tilie_server.routers.packages
from tilie_server.app import create_app
from tilie_server.manifests import Refusal
from tilie_server.settings import ServerSettings

TOKEN = "test-token-0123456789"
HOST = "127.0.0.1"
PORT = 8765
AUTH = {"Authorization": f"Bearer {TOKEN}"}


def client(static_dir: Path) -> TestClient:
    app = create_app(ServerSettings(HOST, PORT, TOKEN, static_dir))
    return TestClient(app, base_url=f"http://{HOST}:{PORT}")


@pytest.fixture
def unbuilt(tmp_path: Path) -> TestClient:
    return client(tmp_path)


@pytest.fixture
def built(tmp_path: Path) -> tuple[TestClient, str]:
    html = "<!doctype html><title>TimeLineEditor</title>"
    (tmp_path / "index.html").write_text(html)
    return client(tmp_path), html


def test_health_answers_the_installed_versions(
    unbuilt: TestClient, installed_health: dict[str, str | bool | None]
) -> None:
    response = unbuilt.get("/api/health", headers=AUTH)
    assert response.status_code == 200
    assert response.json() == installed_health


def test_health_answers_without_a_timetoshare_that_fails_to_import(
    unbuilt: TestClient,
    installed_health: dict[str, str | bool | None],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    imported = builtins.__import__

    def failing(name: str, *args: Any, **kwargs: Any) -> Any:
        if name == "timetoshare" or name.startswith("timetoshare."):
            raise RuntimeError("timetoshare fails while it is imported")
        return imported(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", failing)
    response = unbuilt.get("/api/health", headers=AUTH)
    assert response.status_code == 200
    assert response.json() == {**installed_health, "timetoshare": None}


def test_a_library_failing_on_import_does_not_stop_the_server(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    name = "tilie_test_broken_library"
    (tmp_path / f"{name}.py").write_text('raise RuntimeError("broken")\n')
    monkeypatch.syspath_prepend(str(tmp_path))
    monkeypatch.delitem(sys.modules, name, raising=False)
    monkeypatch.setattr(tilie_server.app, "MODULES", (name,))
    with caplog.at_level(logging.ERROR, logger="tilie_server"):
        built = client(tmp_path)
    (record,) = caplog.records
    assert (record.name, record.levelno) == ("tilie_server", logging.ERROR)
    assert record.getMessage() == f"importing {name} failed"
    assert record.exc_info is not None
    assert isinstance(record.exc_info[1], RuntimeError)
    assert str(record.exc_info[1]) == "broken"
    assert built.get("/api/health", headers=AUTH).status_code == 200


def test_api_without_token_is_unauthorized(unbuilt: TestClient) -> None:
    response = unbuilt.get("/api/health")
    assert response.status_code == 401
    assert response.json() == {"detail": "missing or invalid token"}


def test_api_with_wrong_token_is_unauthorized(unbuilt: TestClient) -> None:
    wrong = {"Authorization": f"Bearer {TOKEN[:-1]}X"}
    response = unbuilt.get("/api/health", headers=wrong)
    assert response.status_code == 401
    assert response.json() == {"detail": "missing or invalid token"}


@pytest.mark.parametrize(
    "authorization",
    [f"Basic {TOKEN}", f"bearer {TOKEN}", f"Bearer  {TOKEN}", f"Bearer {TOKEN} "],
)
def test_authorization_must_match_exactly(
    unbuilt: TestClient, authorization: str
) -> None:
    response = unbuilt.get("/api/health", headers={"Authorization": authorization})
    assert response.status_code == 401
    assert response.json() == {"detail": "missing or invalid token"}


def test_unknown_api_route_without_token_is_unauthorized(unbuilt: TestClient) -> None:
    response = unbuilt.get("/api/does-not-exist")
    assert response.status_code == 401
    assert response.json() == {"detail": "missing or invalid token"}


def test_generated_openapi_document_is_not_exposed(unbuilt: TestClient) -> None:
    response = unbuilt.get("/api/openapi.json", headers=AUTH)
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}


def test_foreign_origin_is_forbidden(unbuilt: TestClient) -> None:
    response = unbuilt.get(
        "/api/health", headers={**AUTH, "Origin": "http://evil.example"}
    )
    assert response.status_code == 403
    assert response.json() == {"detail": "forbidden origin"}


@pytest.mark.parametrize(
    "origin", [f"http://{HOST}:{PORT}", f"http://localhost:{PORT}"]
)
def test_own_origin_is_accepted(unbuilt: TestClient, origin: str) -> None:
    response = unbuilt.get("/api/health", headers={**AUTH, "Origin": origin})
    assert response.status_code == 200


def test_foreign_host_is_forbidden(unbuilt: TestClient) -> None:
    response = unbuilt.get("/api/health", headers={**AUTH, "Host": "evil.example:80"})
    assert response.status_code == 403
    assert response.json() == {"detail": "forbidden host"}


def test_missing_host_is_forbidden(tmp_path: Path) -> None:
    # Starlette's TestClient always supplies a Host header, so the guard is
    # exercised through the raw ASGI interface with no Host header at all.
    app = create_app(ServerSettings(HOST, PORT, TOKEN, tmp_path))
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": "/api/health",
        "raw_path": b"/api/health",
        "query_string": b"",
        "headers": [(b"authorization", f"Bearer {TOKEN}".encode())],
        "server": (HOST, PORT),
        "client": ("127.0.0.1", 50000),
    }
    messages: list[dict[str, object]] = []

    async def receive() -> dict[str, object]:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: dict[str, object]) -> None:
        messages.append(message)

    asyncio.run(app(scope, receive, send))
    start = next(m for m in messages if m["type"] == "http.response.start")
    body = b"".join(
        bytes(m.get("body", b""))  # type: ignore[arg-type]
        for m in messages
        if m["type"] == "http.response.body"
    )
    assert start["status"] == 403
    assert json.loads(body) == {"detail": "forbidden host"}


def test_localhost_alias_is_accepted(unbuilt: TestClient) -> None:
    response = unbuilt.get("/api/health", headers={**AUTH, "Host": f"localhost:{PORT}"})
    assert response.status_code == 200


def test_root_without_built_app_is_unavailable(unbuilt: TestClient) -> None:
    response = unbuilt.get("/")
    assert response.status_code == 503
    assert response.json() == {"detail": "app not built"}


def test_root_serves_the_built_app(built: tuple[TestClient, str]) -> None:
    test_client, html = built
    response = test_client.get("/")
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/html; charset=utf-8"
    assert response.text == html


def test_built_app_still_checks_the_host(built: tuple[TestClient, str]) -> None:
    test_client, _ = built
    response = test_client.get("/", headers={"Host": "evil.example:80"})
    assert response.status_code == 403
    assert response.json() == {"detail": "forbidden host"}


def test_built_app_still_checks_the_origin(built: tuple[TestClient, str]) -> None:
    test_client, _ = built
    response = test_client.get("/", headers={"Origin": "http://evil.example"})
    assert response.status_code == 403
    assert response.json() == {"detail": "forbidden origin"}


def test_static_assets_are_served(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<!doctype html>")
    (tmp_path / "assets").mkdir()
    source = b'console.log("TimeLineEditor");'
    (tmp_path / "assets/app.js").write_bytes(source)
    response = client(tmp_path).get("/assets/app.js")
    assert response.status_code == 200
    assert response.content == source


def test_every_response_sends_no_referrer(tmp_path: Path) -> None:
    built_dir = tmp_path / "built"
    (built_dir / "assets").mkdir(parents=True)
    (built_dir / "index.html").write_text("<!doctype html>")
    (built_dir / "assets/app.js").write_text('console.log("TimeLineEditor");')
    built_client = client(built_dir)
    unbuilt_dir = tmp_path / "unbuilt"
    unbuilt_dir.mkdir()
    responses = {
        "editor": built_client.get("/"),
        "asset": built_client.get("/assets/app.js"),
        "api": built_client.get("/api/health", headers=AUTH),
        "no token": built_client.get("/api/health"),
        "foreign origin": built_client.get(
            "/", headers={"Origin": "http://evil.example"}
        ),
        "foreign host": built_client.get("/", headers={"Host": "evil.example:80"}),
        "not built": client(unbuilt_dir).get("/"),
    }
    assert {kind: r.status_code for kind, r in responses.items()} == {
        "editor": 200,
        "asset": 200,
        "api": 200,
        "no token": 401,
        "foreign origin": 403,
        "foreign host": 403,
        "not built": 503,
    }
    policies = {
        kind: r.headers.get_list("referrer-policy") for kind, r in responses.items()
    }
    assert policies == {kind: ["no-referrer"] for kind in responses}


HELD_TIMEOUT = 60.0
"""A safety net only: how long a step may take before the test gives up
instead of hanging. No duration is measured."""


def parameters(value: dict[str, object]) -> bytes:
    """Parameters behind their length, then an empty manifest and an empty
    table file, each behind its length."""
    text = json.dumps(value).encode()
    return struct.pack("<I", len(text)) + text + struct.pack("<II", 0, 0)


def flow_parameters() -> bytes:
    """The parameters of a flow route behind their length, and no manifest."""
    text = json.dumps({"timeline": "t"}).encode()
    return struct.pack("<I", len(text)) + text


BELIEF = {"claim": "c", "actor": "a", "belief": "true", "date": "2026-11-22"}

HELD_ROUTES = [
    (
        tilie_server.routers.measure_maps,
        "read_manifest",
        "POST",
        "/api/measure-maps",
        b"",
    ),
    (
        tilie_server.routers.flows,
        "read_manifest",
        "POST",
        "/api/flows",
        flow_parameters(),
    ),
    (
        tilie_server.routers.flows,
        "read_manifest",
        "POST",
        "/api/flows/flow-maps",
        flow_parameters(),
    ),
    (
        tilie_server.routers.match_claims,
        "read_manifest",
        "POST",
        "/api/match-claims",
        struct.pack("<II", 0, 0),
    ),
    (
        tilie_server.routers.claim_provenance,
        "read_manifest",
        "POST",
        "/api/match-claims/provenance",
        parameters({"claims": []}),
    ),
    (
        tilie_server.routers.claim_provenance,
        "read_manifest",
        "POST",
        "/api/match-claims/belief",
        parameters(BELIEF),
    ),
    (
        tilie_server.routers.claim_events,
        "read_manifest",
        "POST",
        "/api/match-claims/events",
        parameters({"claims": []}),
    ),
    (
        tilie_server.routers.packages,
        "read_header",
        "POST",
        "/api/packages",
        b"",
    ),
    (tilie_server.routers.files, "write", "PUT", "/api/files", b"{}"),
]
"""Each computing route: the module and the name of the function the route
computes through, replaced by one that holds the request, and a request
that reaches it. The holder ends with the route's own refusal, ``held``."""


@pytest.mark.parametrize(
    ("module", "name", "method", "path", "body"),
    HELD_ROUTES,
    ids=[f"{method} {path}" for _, _, method, path, _ in HELD_ROUTES],
)
def test_a_held_computation_leaves_the_other_routes_answering(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    module: Any,
    name: str,
    method: str,
    path: str,
    body: bytes,
) -> None:
    entered = threading.Event()
    release = threading.Event()

    files = module is tilie_server.routers.files

    def held(*_args: Any, **_kwargs: Any) -> Any:
        entered.set()
        release.wait(HELD_TIMEOUT)
        if files:
            raise tilie_server.routers.files.Refused((409, "held"))
        raise Refusal([], "held")

    monkeypatch.setattr(module, name, held)
    answers: dict[str, Any] = {}

    def run(key: str, call: Callable[[], Any]) -> threading.Thread:
        thread = threading.Thread(target=lambda: answers.__setitem__(key, call()))
        thread.start()
        return thread

    # Inside the context, every request of the client runs on one event loop.
    with client(tmp_path) as shared:
        computing = run(
            "held",
            lambda: shared.request(method, path, headers=AUTH, content=body),
        )
        try:
            assert entered.wait(HELD_TIMEOUT), "the request never reached the holder"
            checking = run("health", lambda: shared.get("/api/health", headers=AUTH))
            checking.join(HELD_TIMEOUT)
            assert not checking.is_alive(), "the health request waited for the held one"
            assert answers["health"].status_code == 200
            assert "held" not in answers
        finally:
            release.set()
            computing.join(HELD_TIMEOUT)
    assert (answers["held"].status_code, answers["held"].json()) == (
        (409, {"detail": {"path": ["path"], "message": "held"}})
        if files
        else (422, {"detail": {"path": [], "message": "held"}})
    )


ARROW_PROBE = """
import struct
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from timetoshare.validate import SCHEMA_VERSION, data_root

from tilie_server.app import create_app
from tilie_server.settings import ServerSettings

assert "pyarrow" not in sys.modules
app = create_app(ServerSettings("127.0.0.1", 8765, "token", Path(sys.argv[1])))
assert "pyarrow" in sys.modules

fixture = data_root() / "fixtures" / "tables" / SCHEMA_VERSION
manifest = (fixture / "tables.tts.yaml").read_bytes()
table = (fixture / "match_claims.parquet").read_bytes()
body = (
    struct.pack("<I", len(manifest)) + manifest + struct.pack("<I", len(table)) + table
)
for _ in range(30):
    # Outside a context, a client runs each request on threads that end with it.
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    response = client.post(
        "/api/match-claims", headers={"Authorization": "Bearer token"}, content=body
    )
    assert response.status_code == 200, response.text
print("answered")
"""
"""Run in a fresh interpreter: builds the application and asks a route that
allocates Arrow memory thirty times, each on threads of its own."""


def test_building_the_application_loads_pyarrow_on_the_building_thread(
    tmp_path: Path,
) -> None:
    ran = subprocess.run(
        [sys.executable, "-c", ARROW_PROBE, str(tmp_path)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert (ran.returncode, ran.stdout) == (0, "answered\n"), ran.stderr
