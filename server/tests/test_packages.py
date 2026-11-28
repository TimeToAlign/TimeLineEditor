"""``POST /api/packages`` (README, "Packages")."""

from __future__ import annotations

import hashlib
import io
import json
import re
import struct
import zipfile
from dataclasses import replace
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq
import pytest
from fastapi.testclient import TestClient
from timetoshare.tables import package_fixture_path, read_table

from tilie_server.app import create_app
from tilie_server.settings import ServerSettings

TOKEN = "test-token"
AUTH = {"Authorization": f"Bearer {TOKEN}"}
SHARED = package_fixture_path("shared")
TABLE_FILES = (
    "registry.parquet",
    "tables/MatchClaim/part_a.parquet",
    "tables/Note/part_a.parquet",
    "tables/Note/part_b.parquet",
    "tables/parses.parquet",
)
SOURCE_FILES = ("package.yaml", *TABLE_FILES)
"""The files the editor reads from the fixture: its listing and every file of
its table entries."""

PART_NAME = re.compile(r"part_[0-9a-z]{13}\.parquet")

Manifest = tuple[str, bytes, int | None, str | None]
"""A manifest of a request: its file name, its text, its source and its path."""


def fixture(path: str) -> bytes:
    return (SHARED / path).read_bytes()


def shared_files() -> dict[str, bytes]:
    return {path: fixture(path) for path in SOURCE_FILES}


def body(
    manifests: list[Manifest],
    sources: list[dict[str, bytes]],
    name: str | None = None,
) -> bytes:
    """The request as the editor builds it: the header, then each manifest's
    text, then each source's files, every part behind its length."""
    parts: list[bytes] = []

    def part(data: bytes) -> int:
        parts.append(data)
        return len(parts)

    header = {
        "name": name,
        "manifests": [
            {"file": file, "text": part(text), "source": source, "path": path}
            for file, text, source, path in manifests
        ],
        "sources": [
            {"files": {path: part(data) for path, data in files.items()}}
            for files in sources
        ],
    }
    return raw_body(header, parts)


def raw_body(header: Any, parts: list[bytes]) -> bytes:
    text = json.dumps(header).encode()
    return b"".join(struct.pack("<I", len(part)) + part for part in [text, *parts])


def both(**edited: bytes) -> list[Manifest]:
    """The fixture's two manifests from source 0, each its file's text unless
    edited."""
    return [
        (file, edited.get(file.split(".")[0], fixture(file)), 0, file)
        for file in ("bach.tts.yaml", "handel.tts.yaml")
    ]


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    settings = ServerSettings("127.0.0.1", 8765, TOKEN, tmp_path / "editor", tmp_path)
    return TestClient(create_app(settings), base_url="http://127.0.0.1:8765")


def exported(client: TestClient, content: bytes) -> zipfile.ZipFile:
    response = client.post("/api/packages", headers=AUTH, content=content)
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/zip"
    return zipfile.ZipFile(io.BytesIO(response.content))


def digests(archive: zipfile.ZipFile) -> dict[str, str]:
    return {
        name: hashlib.sha256(archive.read(name)).hexdigest()
        for name in archive.namelist()
    }


def source_digest(path: str) -> str:
    return hashlib.sha256(fixture(path)).hexdigest()


def unpacked(archive: zipfile.ZipFile, folder: Path) -> Path:
    archive.extractall(folder)
    return folder


def rows(path: Path) -> list[dict[str, Any]]:
    return read_table(path).to_pylist()


def keyed(table_rows: list[dict[str, Any]]) -> dict[tuple[str, str | None], Any]:
    """Rows by ID and location (two manifests hold one element ID)."""
    found = {}
    for row in table_rows:
        key = (row["id"], row.get("location"))
        assert key not in found, key
        found[key] = row
    return found


def refused(response: Any, path: list[Any], message: str) -> None:
    assert (response.status_code, response.json()) == (
        422,
        {"detail": {"path": path, "message": message}},
    )


# ------------------------------------------------------ one whole source package


def test_an_unchanged_package_comes_out_byte_for_byte(client: TestClient) -> None:
    content = body(both(), [shared_files()])
    archive = exported(client, content)
    names = [
        "package.yaml",
        "bach.tts.yaml",
        "handel.tts.yaml",
        *TABLE_FILES,
    ]
    assert archive.namelist() == names
    assert digests(archive) == {name: source_digest(name) for name in names}
    for info in archive.infolist():
        assert info.compress_type == zipfile.ZIP_STORED
        assert info.date_time == (1980, 1, 1, 0, 0, 0)
    again = client.post("/api/packages", headers=AUTH, content=content)
    first = client.post("/api/packages", headers=AUTH, content=content)
    assert again.content == first.content


def test_an_edited_manifest_is_the_one_file_that_differs(client: TestClient) -> None:
    text = fixture("bach.tts.yaml").replace(b"name: Bach\n", b"name: Bach edited\n")
    archive = exported(client, body(both(bach=text), [shared_files()]))
    assert archive.read("bach.tts.yaml") == text
    assert {
        name: digest
        for name, digest in digests(archive).items()
        if name != "bach.tts.yaml"
    } == {
        name: source_digest(name)
        for name in ["package.yaml", "handel.tts.yaml", *TABLE_FILES]
    }


def test_a_renamed_element_rebuilds_the_registrys_non_event_rows(
    client: TestClient, tmp_path: Path
) -> None:
    text = fixture("bach.tts.yaml").replace(b'"#resource_2"', b'"#resource_9"')
    archive = exported(client, body(both(bach=text), [shared_files()]))
    assert archive.read("bach.tts.yaml") == text
    unchanged = ["package.yaml", "handel.tts.yaml", *TABLE_FILES[1:]]
    assert {name: digests(archive)[name] for name in unchanged} == {
        name: source_digest(name) for name in unchanged
    }
    assert digests(archive)["registry.parquet"] != source_digest("registry.parquet")
    expected = keyed(rows(SHARED / "registry.parquet"))
    row = expected.pop(("resource_2", "bach.tts.yaml"))
    expected[("resource_9", "bach.tts.yaml")] = {**row, "id": "resource_9"}
    folder = unpacked(archive, tmp_path / "out")
    assert keyed(rows(folder / "registry.parquet")) == expected


def test_a_manifest_exported_under_another_name_moves_its_entry(
    client: TestClient, tmp_path: Path
) -> None:
    manifests = both()
    manifests[0] = ("bach_moved.tts.yaml", fixture("bach.tts.yaml"), 0, "bach.tts.yaml")
    archive = exported(client, body(manifests, [shared_files()]))
    assert archive.read("package.yaml") == fixture("package.yaml").replace(
        b"url: bach.tts.yaml\n", b"url: bach_moved.tts.yaml\n"
    )
    assert archive.read("bach_moved.tts.yaml") == fixture("bach.tts.yaml")
    assert "bach.tts.yaml" not in archive.namelist()
    tables = TABLE_FILES[1:]
    assert {name: digests(archive)[name] for name in tables} == {
        name: source_digest(name) for name in tables
    }
    expected = {
        (key[0], "bach_moved.tts.yaml" if key[1] == "bach.tts.yaml" else key[1]): {
            **row,
            "location": "bach_moved.tts.yaml"
            if row["location"] == "bach.tts.yaml"
            else row["location"],
        }
        for key, row in keyed(rows(SHARED / "registry.parquet")).items()
    }
    folder = unpacked(archive, tmp_path / "out")
    assert keyed(rows(folder / "registry.parquet")) == expected


def test_a_manifest_from_a_subfolder_names_the_tables_from_the_root(
    client: TestClient,
) -> None:
    files = shared_files()
    files["package.yaml"] = fixture("package.yaml").replace(
        b"url: bach.tts.yaml\n", b"url: pieces/bach.tts.yaml\n"
    )
    text = (
        fixture("bach.tts.yaml")
        .replace(b"url: tables/MatchClaim/", b"url: ../tables/MatchClaim/")
        .replace(b"url: registry.parquet", b"url: ../registry.parquet")
    )
    manifests = both()
    manifests[0] = ("bach.tts.yaml", text, 0, "pieces/bach.tts.yaml")
    archive = exported(client, body(manifests, [files]))
    assert archive.read("bach.tts.yaml") == fixture("bach.tts.yaml")
    assert archive.read("package.yaml") == fixture("package.yaml")


# ---------------------------------------------------------- composed packages


def test_one_manifest_of_a_package_is_composed_from_its_rows(
    client: TestClient, tmp_path: Path
) -> None:
    text = fixture("bach.tts.yaml")
    archive = exported(
        client, body([("bach.tts.yaml", text, 0, "bach.tts.yaml")], [shared_files()])
    )
    names = archive.namelist()
    assert names[:3] == ["package.yaml", "bach.tts.yaml", "registry.parquet"]
    assert names[3] == "tables/MatchClaim/" + names[3].removeprefix(
        "tables/MatchClaim/"
    )
    assert PART_NAME.fullmatch(names[3].removeprefix("tables/MatchClaim/"))
    assert names[4].startswith("tables/Note/")
    assert PART_NAME.fullmatch(names[4].removeprefix("tables/Note/"))
    assert names[5:] == ["tables/parses.parquet"]
    assert archive.read("bach.tts.yaml") == text
    assert archive.read("package.yaml").decode() == (
        "manifests:\n"
        "  -\n"
        "    media_type: application/yaml\n"
        "    url: bach.tts.yaml\n"
        "tables:\n"
        "  -\n"
        "    media_type: application/vnd.apache.parquet\n"
        "    type: Registry\n"
        "    url: registry.parquet\n"
        "  -\n"
        "    media_type: application/vnd.apache.parquet\n"
        "    type: Parse\n"
        "    url: tables/parses.parquet\n"
        "  -\n"
        "    media_type: application/vnd.apache.parquet\n"
        "    type: MatchClaim\n"
        "    url: tables/MatchClaim/\n"
        "  -\n"
        "    media_type: application/vnd.apache.parquet\n"
        "    type: Note\n"
        "    url: tables/Note/\n"
        'timetoshare: "0.2.0"\n'
    )
    folder = unpacked(archive, tmp_path / "out")
    source = keyed(rows(SHARED / "registry.parquet"))
    kept = [
        ("clt_1", "bach.tts.yaml"),
        ("dpt_1", "bach.tts.yaml"),
        ("resource_1", "bach.tts.yaml"),
        ("resource_2", "bach.tts.yaml"),
        ("claim_1", "tables/MatchClaim/"),
        ("claim_2", "tables/MatchClaim/"),
        ("claim_5", "tables/MatchClaim/"),
        ("parse_1", "tables/parses.parquet"),
        ("parse_3", "tables/parses.parquet"),
        *[(f"note_{n}", "tables/Note/") for n in (1, 2, 3, 4)],
        *[(f"projection_{n}", None) for n in (1, 2, 7, 9)],
    ]
    assert keyed(rows(folder / "registry.parquet")) == {
        key: source[key] for key in kept
    }
    by_id = {row["id"]: row for row in rows(SHARED / "tables/MatchClaim/")}
    assert {row["id"]: row for row in rows(folder / "tables/MatchClaim/")} == {
        claim: by_id[claim] for claim in ("claim_1", "claim_2", "claim_5")
    }
    notes = {row["id"]: row for row in rows(SHARED / "tables/Note/")}
    assert {row["id"]: row for row in rows(folder / "tables/Note/")} == {
        f"note_{n}": notes[f"note_{n}"] for n in (1, 2, 3, 4)
    }
    parses = {row["id"]: row for row in rows(SHARED / "tables/parses.parquet")}
    written = {row["id"]: row for row in rows(folder / "tables/parses.parquet")}
    assert written == {"parse_1": parses["parse_1"], "parse_3": parses["parse_3"]}
    assert written["parse_1"]["source"] == "bach/alignment.csv"


def test_two_sources_are_merged_into_one_table_of_each_type(
    client: TestClient, tmp_path: Path
) -> None:
    manifests: list[Manifest] = [
        ("bach.tts.yaml", fixture("bach.tts.yaml"), 0, "bach.tts.yaml"),
        ("handel.tts.yaml", fixture("handel.tts.yaml"), 1, "handel.tts.yaml"),
    ]
    archive = exported(
        client, body(manifests, [shared_files(), shared_files()], name="Two sources")
    )
    folder = unpacked(archive, tmp_path / "out")
    registry = rows(folder / "registry.parquet")
    assert len(registry) == 33
    assert keyed(registry) == keyed(rows(SHARED / "registry.parquet"))
    for table, count in (
        ("tables/parses.parquet", 3),
        ("tables/MatchClaim/", 5),
        ("tables/Note/", 7),
    ):
        written = rows(folder / table)
        assert len(written) == count, table
        source = {row["id"]: row for row in rows(SHARED / table)}
        assert {row["id"]: row for row in written} == source, table
    assert b'name: "Two sources"' in archive.read("package.yaml")


def test_a_package_failing_the_check_is_refused_with_its_problems(
    client: TestClient,
) -> None:
    manifests: list[Manifest] = [
        ("bach.tts.yaml", fixture("bach.tts.yaml"), 0, "bach.tts.yaml"),
        ("bach_again.tts.yaml", fixture("bach.tts.yaml"), 1, "bach.tts.yaml"),
    ]
    response = client.post(
        "/api/packages",
        headers=AUTH,
        content=body(manifests, [shared_files(), shared_files()]),
    )
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert set(detail) == {"path", "message", "problems"}
    assert detail["path"] == []
    first = detail["problems"][0]
    assert set(first) == {"code", "file", "row", "column", "message"}
    assert (first["code"], first["file"]) == ("duplicate_id", "registry.parquet")
    assert detail["message"] == f"registry.parquet: {first['message']}"


# ------------------------------------------------------------------- refusals


def test_a_file_name_given_twice_is_refused(client: TestClient) -> None:
    manifests = both()
    manifests[1] = ("bach.tts.yaml", fixture("handel.tts.yaml"), 0, "handel.tts.yaml")
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, [shared_files()])
    )
    refused(
        response,
        ["manifests", 1, "file"],
        "the file name 'bach.tts.yaml' is given twice, first by manifest 0",
    )


@pytest.mark.parametrize("file", ["pieces/bach.tts.yaml", "bach.yaml"])
def test_a_file_name_no_manifests_at_the_root_is_refused(
    client: TestClient, file: str
) -> None:
    manifests: list[Manifest] = [(file, fixture("bach.tts.yaml"), 0, "bach.tts.yaml")]
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, [shared_files()])
    )
    refused(
        response,
        ["manifests", 0, "file"],
        "a manifest lies at the package's root as <name>.tts.yaml, "
        f"<name>.tts.yml or <name>.tts.json, not {file!r}",
    )


def four_parts() -> list[bytes]:
    return [fixture("bach.tts.yaml"), *(fixture(name) for name in SOURCE_FILES[:3])]


@pytest.mark.parametrize("index", [9, 0])
def test_a_text_out_of_range_is_refused(client: TestClient, index: int) -> None:
    header = {
        "name": None,
        "manifests": [
            {
                "file": "bach.tts.yaml",
                "text": index,
                "source": 0,
                "path": "bach.tts.yaml",
            }
        ],
        "sources": [{"files": {"package.yaml": 2}}],
    }
    response = client.post(
        "/api/packages", headers=AUTH, content=raw_body(header, four_parts())
    )
    refused(
        response,
        ["manifests", 0, "text"],
        f"part {index} is out of range: the body holds the parts 1 to 4",
    )


def test_a_source_file_out_of_range_is_refused(client: TestClient) -> None:
    header = {
        "name": None,
        "manifests": [
            {"file": "bach.tts.yaml", "text": 1, "source": 0, "path": "bach.tts.yaml"}
        ],
        "sources": [{"files": {"package.yaml": 2, "registry.parquet": 9}}],
    }
    response = client.post(
        "/api/packages", headers=AUTH, content=raw_body(header, four_parts())
    )
    refused(
        response,
        ["sources", 0, "files", "registry.parquet"],
        "part 9 is out of range: the body holds the parts 1 to 4",
    )


def test_a_source_out_of_range_is_refused(client: TestClient) -> None:
    manifests: list[Manifest] = [
        ("bach.tts.yaml", fixture("bach.tts.yaml"), 1, "bach.tts.yaml")
    ]
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, [shared_files()])
    )
    refused(
        response,
        ["manifests", 0, "source"],
        "source 1 is out of range: the header lists the sources 0 to 0",
    )


def test_a_table_file_not_posted_is_refused(client: TestClient) -> None:
    files = shared_files()
    del files["registry.parquet"]
    manifests: list[Manifest] = [
        ("bach.tts.yaml", fixture("bach.tts.yaml"), 0, "bach.tts.yaml")
    ]
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, [files])
    )
    refused(
        response,
        [],
        "the resource '#resource_2' of 'bach.tts.yaml' names 'registry.parquet', "
        "but source 0 holds not the file 'registry.parquet'",
    )


@pytest.mark.parametrize(
    ("content", "message"),
    [
        (b"", "the body holds no header"),
        (struct.pack("<I", 3) + b"{x}", "the header is no JSON text"),
    ],
)
def test_a_body_without_a_header_is_refused(
    client: TestClient, content: bytes, message: str
) -> None:
    response = client.post("/api/packages", headers=AUTH, content=content)
    refused(response, [], message)


# ---------------------------------------------------------------- public mode


def public_client(tmp_path: Path, rows: int) -> TestClient:
    settings = ServerSettings(
        "0.0.0.0",
        8000,
        None,
        tmp_path / "editor",
        tmp_path,
        public_hosts=("tilie.example.org",),
        files=False,
    )
    settings = replace(settings, body_limit=None, table_rows=rows, table_bytes=None)
    return TestClient(create_app(settings), base_url="http://tilie.example.org")


def test_a_public_server_answers_within_its_bounds_as_a_local_one(
    client: TestClient, tmp_path: Path
) -> None:
    content = body(both(), [shared_files()])
    public = public_client(tmp_path, 48).post("/api/packages", content=content)
    local = client.post("/api/packages", headers=AUTH, content=content)
    assert local.status_code == 200
    assert (public.status_code, public.content) == (200, local.content)


def test_a_public_server_refuses_tables_over_its_bound_undecoded(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def decoding(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("a table was decoded")

    monkeypatch.setattr(pq.ParquetFile, "iter_batches", decoding)
    monkeypatch.setattr(pq, "read_table", decoding)
    response = public_client(tmp_path, 47).post(
        "/api/packages", content=body(both(), [shared_files()])
    )
    assert (response.status_code, response.json()) == (
        413,
        {"detail": {"path": [], "message": "table of more than 47 rows"}},
    )
