"""``POST /api/packages`` (README, "Packages")."""

from __future__ import annotations

import hashlib
import io
import json
import re
import struct
import sys
import zipfile
from dataclasses import replace
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import pytest
from fastapi.testclient import TestClient
from timetoshare.tables import (
    NON_EVENT_KINDS,
    package_fixture_path,
    read_table,
    write_registry,
)

from tilie_server.app import create_app
from tilie_server.manifests import Refusal, installed_version
from tilie_server.paths import placed
from tilie_server.settings import ServerSettings

TOKEN = "test-token"
AUTH = {"Authorization": f"Bearer {TOKEN}"}
SHARED = package_fixture_path("shared")
TABLE_FILES = (
    "registry.parquet",
    "tables/MatchClaim/part_a.parquet",
    "tables/MidiNote/part_a.parquet",
    "tables/ScoreNote/part_a.parquet",
    "tables/ScoreNote/part_b.parquet",
    "tables/parses.parquet",
)
PARSE_SOURCE = "bach/alignment.csv"
"""The source file the fixture's ``parse_1`` names, no table."""
SOURCE_FILES = ("package.yaml", *TABLE_FILES, PARSE_SOURCE)
"""The files the editor reads from the fixture: its listing, every file of
its table entries, and the source file of its parse, once the server named
it."""
COPIED = (PARSE_SOURCE, *TABLE_FILES)
"""The fixture's files a whole package copies after its manifests, by path."""
TAKE = b"fLaC take"
"""The bytes of the recording ``take.flac``."""

links = pytest.mark.skipif(
    sys.platform == "win32", reason="symbolic links need a privilege on Windows"
)

PART_NAME = re.compile(r"part_[0-9a-z]{13}\.parquet")

REGISTRY = "tables/registry.parquet"
"""Where a composed package holds its registry, beside its other tables."""


def composed_text(text: bytes) -> bytes:
    """``text``, a canonical manifest naming the fixture's registry at the
    root, as a composed package writes it: its Registry resource naming the
    composed registry."""
    return text.replace(b"url: registry.parquet\n", f"url: {REGISTRY}\n".encode())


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
    absent: dict[int, list[str]] | None = None,
) -> bytes:
    """The request as the editor builds it: the header, then each manifest's
    text, then each source's files, every part behind its length; a source
    of ``absent`` states those paths absent."""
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
            {
                "files": {path: part(data) for path, data in files.items()},
                **({"absent": absent[index]} if absent and index in absent else {}),
            }
            for index, files in enumerate(sources)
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
    names = ["package.yaml", "bach.tts.yaml", "handel.tts.yaml", *COPIED]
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
        for name in ["package.yaml", "handel.tts.yaml", *COPIED]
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


@pytest.mark.parametrize(
    ("folder", "url"),
    [
        ("pieces", "pieces/bach.tts.yaml"),
        ("stücke mit raum", '"st%C3%BCcke%20mit%20raum/bach.tts.yaml"'),
    ],
)
def test_a_manifest_from_a_subfolder_names_the_tables_from_the_root(
    client: TestClient, folder: str, url: str
) -> None:
    files = shared_files()
    files["package.yaml"] = fixture("package.yaml").replace(
        b"url: bach.tts.yaml\n", f"url: {url}\n".encode()
    )
    text = (
        fixture("bach.tts.yaml")
        .replace(b"url: tables/MatchClaim/", b"url: ../tables/MatchClaim/")
        .replace(b"url: registry.parquet", b"url: ../registry.parquet")
    )
    manifests = both()
    manifests[0] = ("bach.tts.yaml", text, 0, f"{folder}/bach.tts.yaml")
    archive = exported(client, body(manifests, [files]))
    assert archive.read("bach.tts.yaml") == fixture("bach.tts.yaml")
    assert archive.read("package.yaml") == fixture("package.yaml")


# ------------------------------------------------------- a registry in parts

PARTS = ("registry/part_a.parquet", "registry/part_b.parquet")
"""The two parts of the fixture's registry as a folder: its non-event rows,
then its event rows."""


def in_parts(text: bytes) -> bytes:
    """A manifest's or ``package.yaml``'s text naming the registry ``registry/``."""
    return text.replace(b"url: registry.parquet\n", b"url: registry/\n")


def parted_files(folder: Path) -> dict[str, bytes]:
    """The fixture's files with its registry written as a folder of two parts
    by TimeToShare's writer, the parts written into ``folder`` first."""
    registry = read_table(SHARED / "registry.parquet")
    non_event = pc.is_in(registry.column("kind"), value_set=pa.array(NON_EVENT_KINDS))
    for part, rows_of in zip(PARTS, (non_event, pc.invert(non_event)), strict=True):
        write_registry(registry.filter(rows_of), folder / part)
    files = {
        path: data
        for path, data in shared_files().items()
        if path != "registry.parquet"
    }
    files["package.yaml"] = in_parts(files["package.yaml"])
    for part in PARTS:
        files[part] = (folder / part).read_bytes()
    return files


def test_the_parts_fixture_holds_the_registrys_rows(tmp_path: Path) -> None:
    files = parted_files(tmp_path)
    assert [len(read_table(tmp_path / part)) for part in PARTS] == [17, 16]
    assert keyed(rows(tmp_path / "registry/")) == keyed(
        rows(SHARED / "registry.parquet")
    )
    assert files["package.yaml"] != fixture("package.yaml")


def test_a_renamed_element_rebuilds_the_non_event_rows_in_their_part(
    client: TestClient, tmp_path: Path
) -> None:
    files = parted_files(tmp_path / "parts")
    bach = in_parts(fixture("bach.tts.yaml")).replace(
        b'"#resource_2"', b'"#resource_9"'
    )
    manifests = both(bach=bach, handel=in_parts(fixture("handel.tts.yaml")))
    archive = exported(client, body(manifests, [files]))
    assert archive.read("bach.tts.yaml") == bach
    posted = {path: hashlib.sha256(data).hexdigest() for path, data in files.items()}
    changed = digests(archive)
    assert changed.pop("registry/part_a.parquet") != posted.pop(PARTS[0])
    assert changed.pop("bach.tts.yaml") != source_digest("bach.tts.yaml")
    posted["handel.tts.yaml"] = hashlib.sha256(manifests[1][1]).hexdigest()
    assert changed == posted
    expected = keyed(rows(SHARED / "registry.parquet"))
    row = expected.pop(("resource_2", "bach.tts.yaml"))
    expected[("resource_9", "bach.tts.yaml")] = {**row, "id": "resource_9"}
    folder = unpacked(archive, tmp_path / "out")
    assert keyed(rows(folder / "registry/")) == expected


def test_a_manifest_reading_a_registry_in_parts_is_composed_as_from_one_file(
    client: TestClient, tmp_path: Path
) -> None:
    parted = body(
        [("bach.tts.yaml", in_parts(fixture("bach.tts.yaml")), 0, "bach.tts.yaml")],
        [parted_files(tmp_path)],
    )
    whole = body(
        [("bach.tts.yaml", fixture("bach.tts.yaml"), 0, "bach.tts.yaml")],
        [shared_files()],
    )
    first = client.post("/api/packages", headers=AUTH, content=parted)
    assert first.status_code == 200, first.text
    second = client.post("/api/packages", headers=AUTH, content=whole)
    assert first.content == second.content


# ---------------------------------------------------------- composed packages


def test_one_manifest_of_a_package_is_composed_from_its_rows(
    client: TestClient, tmp_path: Path
) -> None:
    text = fixture("bach.tts.yaml")
    archive = exported(
        client, body([("bach.tts.yaml", text, 0, "bach.tts.yaml")], [shared_files()])
    )
    names = archive.namelist()
    assert names[:3] == ["package.yaml", "bach.tts.yaml", PARSE_SOURCE]
    assert names[3].startswith("tables/MatchClaim/")
    assert PART_NAME.fullmatch(names[3].removeprefix("tables/MatchClaim/"))
    assert names[4].startswith("tables/ScoreNote/")
    assert PART_NAME.fullmatch(names[4].removeprefix("tables/ScoreNote/"))
    assert names[5:] == ["tables/parses.parquet", REGISTRY]
    assert archive.read(PARSE_SOURCE) == fixture(PARSE_SOURCE)
    assert archive.read("bach.tts.yaml") == composed_text(text)
    assert archive.read("package.yaml").decode() == (
        "manifests:\n"
        "  -\n"
        "    media_type: application/yaml\n"
        "    url: bach.tts.yaml\n"
        "tables:\n"
        "  -\n"
        "    media_type: application/vnd.apache.parquet\n"
        "    type: Registry\n"
        "    url: tables/registry.parquet\n"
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
        "    type: ScoreNote\n"
        "    url: tables/ScoreNote/\n"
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
        *[(f"note_{n}", "tables/ScoreNote/") for n in (1, 2, 3, 4)],
        *[(f"projection_{n}", None) for n in (1, 2, 7, 9)],
    ]
    assert keyed(rows(folder / REGISTRY)) == {key: source[key] for key in kept}
    by_id = {row["id"]: row for row in rows(SHARED / "tables/MatchClaim/")}
    assert {row["id"]: row for row in rows(folder / "tables/MatchClaim/")} == {
        claim: by_id[claim] for claim in ("claim_1", "claim_2", "claim_5")
    }
    notes = {row["id"]: row for row in rows(SHARED / "tables/ScoreNote/")}
    assert {row["id"]: row for row in rows(folder / "tables/ScoreNote/")} == {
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
    registry = rows(folder / REGISTRY)
    assert len(registry) == 33
    assert keyed(registry) == keyed(rows(SHARED / "registry.parquet"))
    for table, count in (
        ("tables/parses.parquet", 3),
        ("tables/MatchClaim/", 5),
        ("tables/ScoreNote/", 4),
        ("tables/MidiNote/", 3),
    ):
        written = rows(folder / table)
        assert len(written) == count, table
        source = {row["id"]: row for row in rows(SHARED / table)}
        assert {row["id"]: row for row in written} == source, table
    assert b'name: "Two sources"' in archive.read("package.yaml")
    assert archive.namelist().count(PARSE_SOURCE) == 1
    assert archive.read(PARSE_SOURCE) == fixture(PARSE_SOURCE)


def test_a_source_without_package_yaml_is_composed_with_every_table_in_tables(
    client: TestClient, tmp_path: Path
) -> None:
    files = {path: fixture(path) for path in SOURCE_FILES if path != "package.yaml"}
    files[REGISTRY] = files.pop("registry.parquet")
    from timetoshare import loads

    # The manifests as a folder holding every table in tables/ names them.
    texts = {
        file: composed_text(fixture(file))
        for file in ("bach.tts.yaml", "handel.tts.yaml")
    }
    manifests: list[Manifest] = [(file, text, 0, file) for file, text in texts.items()]
    archive = exported(client, body(manifests, [files]))
    names = archive.namelist()
    assert names[:4] == [
        "package.yaml",
        "bach.tts.yaml",
        "handel.tts.yaml",
        PARSE_SOURCE,
    ]
    for at, kind in zip(
        (4, 5, 6), ("MatchClaim", "MidiNote", "ScoreNote"), strict=True
    ):
        assert PART_NAME.fullmatch(names[at].removeprefix(f"tables/{kind}/"))
    assert names[7:] == ["tables/parses.parquet", REGISTRY]
    for file, text in texts.items():
        assert archive.read(file) == text
    listing = loads(archive.read("package.yaml").decode())
    assert [entry["url"] for entry in listing["manifests"]] == list(texts)
    assert [(entry["type"], entry["url"]) for entry in listing["tables"]] == [
        ("Registry", REGISTRY),
        ("Parse", "tables/parses.parquet"),
        ("MatchClaim", "tables/MatchClaim/"),
        ("MidiNote", "tables/MidiNote/"),
        ("ScoreNote", "tables/ScoreNote/"),
    ]
    folder = unpacked(archive, tmp_path / "out")
    registry = rows(folder / REGISTRY)
    assert len(registry) == 33
    assert keyed(registry) == keyed(rows(SHARED / "registry.parquet"))
    for table, count in (
        ("tables/parses.parquet", 3),
        ("tables/MatchClaim/", 5),
        ("tables/ScoreNote/", 4),
        ("tables/MidiNote/", 3),
    ):
        written = rows(folder / table)
        assert len(written) == count, table
        source = {row["id"]: row for row in rows(SHARED / table)}
        assert {row["id"]: row for row in written} == source, table


def nested_folder(tmp_path: Path) -> tuple[list[Manifest], dict[str, bytes]]:
    """A folder with no ``package.yaml``: ``bach.tts.yaml`` at the top,
    ``handel.tts.yaml`` in ``manifests/``, every table in ``tables/``, each
    manifest naming the registry and the MatchClaim table from its place;
    its manifests and every file of it, by path."""
    rows = read_table(SHARED / "registry.parquet")
    moved = pc.if_else(
        pc.equal(rows.column("location"), "handel.tts.yaml"),
        "manifests/handel.tts.yaml",
        rows.column("location"),
    )
    rows = rows.set_column(rows.column_names.index("location"), "location", moved)
    write_registry(rows, tmp_path / "registry.parquet")
    files = {path: fixture(path) for path in SOURCE_FILES if path != "package.yaml"}
    del files["registry.parquet"]
    files[REGISTRY] = (tmp_path / "registry.parquet").read_bytes()
    handel = (
        fixture("handel.tts.yaml")
        .replace(b"url: registry.parquet\n", b"url: ../tables/registry.parquet\n")
        .replace(b"url: tables/MatchClaim/\n", b"url: ../tables/MatchClaim/\n")
    )
    manifests: list[Manifest] = [
        ("bach.tts.yaml", composed_text(fixture("bach.tts.yaml")), 0, "bach.tts.yaml"),
        ("handel.tts.yaml", handel, 0, "manifests/handel.tts.yaml"),
    ]
    return manifests, files


def test_a_folder_without_package_yaml_sends_the_tables_its_registry_locates(
    client: TestClient, tmp_path: Path
) -> None:
    from timetoshare import loads

    manifests, files = nested_folder(tmp_path)
    named = (REGISTRY, "tables/MatchClaim/part_a.parquet")
    first = {path: files[path] for path in named}
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, [first])
    )
    tables = ["tables/ScoreNote/", "tables/MidiNote/", "tables/parses.parquet"]
    assert (response.status_code, response.json()) == (
        422,
        {
            "detail": {
                "path": ["sources"],
                "message": "the registries locate tables the request does not "
                "carry: " + ", ".join(f"'{table}' of source 0" for table in tables),
                "needed": [{"source": 0, "path": table} for table in tables],
            }
        },
    )
    second = {path: data for path, data in files.items() if path != PARSE_SOURCE}
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, [second])
    )
    assert (response.status_code, response.json()) == (
        422,
        {
            "detail": {
                "path": ["sources"],
                "message": "the parses name source files the request does not "
                "carry: 'bach/alignment.csv' of source 0",
                "needed": [{"source": 0, "path": PARSE_SOURCE}],
            }
        },
    )
    archive = exported(client, body(manifests, [files]))
    names = archive.namelist()
    assert names[:4] == [
        "package.yaml",
        "bach.tts.yaml",
        "handel.tts.yaml",
        PARSE_SOURCE,
    ]
    for at, kind in zip(
        (4, 5, 6), ("MatchClaim", "MidiNote", "ScoreNote"), strict=True
    ):
        assert PART_NAME.fullmatch(names[at].removeprefix(f"tables/{kind}/"))
    assert names[7:] == ["tables/parses.parquet", REGISTRY]
    assert archive.read("bach.tts.yaml") == manifests[0][1]
    assert archive.read("handel.tts.yaml") == composed_text(fixture("handel.tts.yaml"))
    listing = loads(archive.read("package.yaml").decode())
    assert [entry["url"] for entry in listing["manifests"]] == [
        "bach.tts.yaml",
        "handel.tts.yaml",
    ]
    assert [(entry["type"], entry["url"]) for entry in listing["tables"]] == [
        ("Registry", REGISTRY),
        ("Parse", "tables/parses.parquet"),
        ("MatchClaim", "tables/MatchClaim/"),
        ("MidiNote", "tables/MidiNote/"),
        ("ScoreNote", "tables/ScoreNote/"),
    ]
    folder = unpacked(archive, tmp_path / "out")
    registry = rows(folder / REGISTRY)
    assert len(registry) == 33
    assert keyed(registry) == keyed(rows(SHARED / "registry.parquet"))
    for table, count in (
        ("tables/parses.parquet", 3),
        ("tables/MatchClaim/", 5),
        ("tables/ScoreNote/", 4),
        ("tables/MidiNote/", 3),
    ):
        written = rows(folder / table)
        assert len(written) == count, table
        source = {row["id"]: row for row in rows(SHARED / table)}
        assert {row["id"]: row for row in written} == source, table


def test_a_table_the_registry_locates_stated_absent_is_refused(
    client: TestClient, tmp_path: Path
) -> None:
    manifests, files = nested_folder(tmp_path)
    second = {
        path: data
        for path, data in files.items()
        if not path.startswith("tables/MidiNote/")
    }
    response = client.post(
        "/api/packages",
        headers=AUTH,
        content=body(manifests, [second], absent={0: ["tables/MidiNote/"]}),
    )
    refused(
        response,
        [],
        "the event 'note_5' of source 0 names its content at 'tables/MidiNote/', "
        "a table the source does not hold",
    )


@pytest.mark.parametrize(
    ("table", "message"),
    [
        (
            "tables/ScoreNote/",
            "the event 'note_1' of source 0 names its content at "
            "'tables/ScoreNote/', a table the source does not hold",
        ),
        (
            "tables/parses.parquet",
            "the events of source 0 name the parse 'parse_3', which no Parse "
            "table of the source holds",
        ),
    ],
    ids=["content", "parses"],
)
def test_a_listed_manifest_is_not_asked_for_a_table_package_yaml_lists_not(
    client: TestClient, table: str, message: str
) -> None:
    files = {
        path: data
        for path, data in shared_files().items()
        if not path.startswith(table)
    }
    entry = (
        "  -\n"
        "    media_type: application/vnd.apache.parquet\n"
        f"    type: {'ScoreNote' if table.endswith('/') else 'Parse'}\n"
        f"    url: {table}\n"
    ).encode()
    assert files["package.yaml"].count(entry) == 1
    files["package.yaml"] = files["package.yaml"].replace(entry, b"")
    response = client.post(
        "/api/packages", headers=AUTH, content=body(alone(), [files])
    )
    refused(response, [], message)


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
    assert (first["code"], first["file"]) == ("duplicate_id", REGISTRY)
    assert detail["message"] == f"{REGISTRY}: {first['message']}"


@pytest.mark.parametrize(
    ("url", "root"),
    [
        ("/data/t.parquet", "top/sub"),
        ("https://example.org/t.parquet", "top/sub"),
        ("../t.parquet?v=2", "top/sub"),
        ("../../../t.parquet", "top/sub"),
        ("./", "top/sub"),
        ("../", "top"),
        ("../t.parquet#part", "top"),
        ("../../t.parquet", ""),
    ],
    ids=[
        "absolute",
        "uri",
        "query",
        "above",
        "own_folder",
        "folder_above",
        "fragment",
        "top",
    ],
)
def test_the_urls_a_manifest_alone_is_rooted_by(url: str, root: str) -> None:
    from tilie_server.routers.packages import lone_root

    manifest = {"resources": [{"id": "#resource_1", "type": "Parse", "url": url}]}
    assert lone_root("top/sub/m.tts.yaml", manifest) == root


# ------------------------------------------------------------- carried files

RECORDING = (
    b"  -\n"
    b'    id: "#resource_3"\n'
    b"    media_type: audio/flac\n"
    b'    timelines: ["#dpt_1"]\n'
    b"    type: Audio\n"
    b"    url: take.flac\n"
)
"""The resource of the recording ``take.flac``, in canonical YAML."""


def with_recording(
    text: bytes, url: str = "take.flac", timeline: str = "dpt_1"
) -> bytes:
    """``text`` with the recording after its last resource, its URL ``url``
    (quoted where it starts with ``%``, which starts no plain YAML scalar),
    of the timeline ``timeline``."""
    written = json.dumps(url) if url.startswith("%") else url
    resource = RECORDING.replace(b"take.flac", written.encode()).replace(
        b"dpt_1", timeline.encode()
    )
    return text.replace(b"\ntimelines:\n", b"\n" + resource + b"timelines:\n", 1)


def without_source() -> dict[str, bytes]:
    files = shared_files()
    del files[PARSE_SOURCE]
    return files


NEEDED = {
    "detail": {
        "path": ["sources"],
        "message": "the parses name source files the request does not carry: "
        "'bach/alignment.csv' of source 0",
        "needed": [{"source": 0, "path": PARSE_SOURCE}],
    }
}


def alone() -> list[Manifest]:
    return [("bach.tts.yaml", fixture("bach.tts.yaml"), 0, "bach.tts.yaml")]


@pytest.mark.parametrize("manifests", [both, alone])
def test_a_parses_source_file_not_posted_is_needed(
    client: TestClient, manifests: Any
) -> None:
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests(), [without_source()])
    )
    assert (response.status_code, response.json()) == (422, NEEDED)


def test_a_parses_source_file_stated_absent_is_left_out_of_a_whole_package(
    client: TestClient,
) -> None:
    content = body(both(), [without_source()], absent={0: [PARSE_SOURCE]})
    archive = exported(client, content)
    names = ["package.yaml", "bach.tts.yaml", "handel.tts.yaml", *TABLE_FILES]
    assert archive.namelist() == names
    assert digests(archive) == {name: source_digest(name) for name in names}


def test_a_parses_source_file_stated_absent_is_left_out_of_a_composed_package(
    client: TestClient, tmp_path: Path
) -> None:
    content = body(alone(), [without_source()], absent={0: [PARSE_SOURCE]})
    archive = exported(client, content)
    names = archive.namelist()
    assert PARSE_SOURCE not in names
    assert names[:2] == ["package.yaml", "bach.tts.yaml"]
    assert names[-1] == REGISTRY
    folder = unpacked(archive, tmp_path / "out")
    written = {row["id"]: row for row in rows(folder / "tables/parses.parquet")}
    assert written["parse_1"]["source"] == PARSE_SOURCE


def test_a_recording_a_manifest_names_is_carried_byte_for_byte(
    client: TestClient,
) -> None:
    text = with_recording(fixture("bach.tts.yaml"))
    archive = exported(
        client, body(both(bach=text), [{**shared_files(), "take.flac": TAKE}])
    )
    assert archive.namelist() == [
        "package.yaml",
        "bach.tts.yaml",
        "handel.tts.yaml",
        *COPIED,
        "take.flac",
    ]
    assert archive.read("bach.tts.yaml") == text
    assert archive.read("take.flac") == TAKE


def test_a_remote_recording_is_carried_by_no_package(client: TestClient) -> None:
    text = with_recording(fixture("bach.tts.yaml"), "https://example.org/take.flac")
    archive = exported(client, body(both(bach=text), [shared_files()]))
    assert archive.namelist() == [
        "package.yaml",
        "bach.tts.yaml",
        "handel.tts.yaml",
        *COPIED,
    ]
    assert archive.read("bach.tts.yaml") == text


@pytest.mark.parametrize(
    ("url", "message"),
    [
        ("take.flac", "but source 0 holds not the file 'take.flac'"),
        ("../take.flac", "which leads outside its package"),
        ("%2e%2e/take.flac", "which leads outside its package"),
        ("bach%2F..%2F..%2Ftake.flac", "which leads outside its package"),
    ],
)
def test_a_recording_the_request_does_not_carry_is_refused(
    client: TestClient, url: str, message: str
) -> None:
    text = with_recording(fixture("bach.tts.yaml"), url)
    response = client.post(
        "/api/packages", headers=AUTH, content=body(both(bach=text), [shared_files()])
    )
    refused(
        response,
        [],
        f"the resource '#resource_3' of 'bach.tts.yaml' names '{url}', {message}",
    )


def test_a_url_holding_an_encoded_nul_names_no_shorter_file(client: TestClient) -> None:
    text = with_recording(fixture("bach.tts.yaml"), "%74ake.flac%00.txt")
    files = {**shared_files(), "take.flac": TAKE}
    response = client.post(
        "/api/packages", headers=AUTH, content=body(both(bach=text), [files])
    )
    refused(
        response,
        [],
        "the resource '#resource_3' of 'bach.tts.yaml' names '%74ake.flac%00.txt', "
        "but source 0 holds not the file 'take.flac\x00.txt'",
    )


HIDDEN = "the file '{0}' of source 0 would lie at '{0}', a hidden path no package holds"
"""The refusal of a file carried at the hidden path ``{0}``."""


@pytest.mark.parametrize("manifests", [both, alone])
def test_a_recording_at_a_hidden_path_is_refused(
    client: TestClient, manifests: Any
) -> None:
    hook = ".git/hooks/pre-commit"
    listed = manifests()
    listed[0] = (
        *listed[0][:1],
        with_recording(fixture("bach.tts.yaml"), hook),
        0,
        listed[0][3],
    )
    files = {**shared_files(), hook: b"#!/bin/sh"}
    response = client.post("/api/packages", headers=AUTH, content=body(listed, [files]))
    refused(response, [], HIDDEN.format(hook))


def with_parse_source(value: str) -> dict[str, bytes]:
    """The fixture's files with ``parse_1``'s ``source`` ``value`` and
    ``bach/alignment.csv`` not posted."""
    parses = pq.read_table(SHARED / "tables" / "parses.parquet")
    sources = parses.column("source").to_pylist()
    ids = parses.column("id").to_pylist()
    parses = column_set(
        parses,
        "source",
        [
            value if id == "parse_1" else old
            for id, old in zip(ids, sources, strict=True)
        ],
    )
    files = without_source()
    files["tables/parses.parquet"] = parquet_bytes(parses)
    return files


KEPT_SOURCES = [
    "https://example.org/alignment.csv",
    "../alignment.csv",
    "c%3Ax.csv",
    "a%00b.csv",
    "a\\b.csv",
    ".",
    "",
    ".cache/alignment.csv",
]
"""Parse sources no request can carry: absolute, outside the package,
decoding to a colon, a NUL character or a backslash, naming no file, and
hidden."""


@pytest.mark.parametrize("value", KEPT_SOURCES)
def test_a_parse_source_no_request_can_carry_is_kept_in_a_whole_package(
    client: TestClient, value: str
) -> None:
    files = with_parse_source(value)
    archive = exported(client, body(both(), [files]))
    names = ["package.yaml", "bach.tts.yaml", "handel.tts.yaml", *TABLE_FILES]
    assert archive.namelist() == names
    posted = {**files, **{file: fixture(file) for file in names[1:3]}}
    assert digests(archive) == {
        name: hashlib.sha256(posted[name]).hexdigest() for name in names
    }


@pytest.mark.parametrize("value", KEPT_SOURCES)
def test_a_parse_source_no_request_can_carry_is_kept_in_a_composed_package(
    client: TestClient, tmp_path: Path, value: str
) -> None:
    archive = exported(client, body(alone(), [with_parse_source(value)]))
    assert PARSE_SOURCE not in archive.namelist()
    folder = unpacked(archive, tmp_path / "out")
    written = {row["id"]: row for row in rows(folder / "tables/parses.parquet")}
    assert written["parse_1"]["source"] == value


@pytest.mark.parametrize("manifests", [both, alone])
def test_a_parse_source_at_a_hidden_path_posted_is_refused(
    client: TestClient, manifests: Any
) -> None:
    hidden = ".cache/alignment.csv"
    files = {**with_parse_source(hidden), hidden: fixture(PARSE_SOURCE)}
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests(), [files])
    )
    refused(response, [], HIDDEN.format(hidden))


def in_pieces(file: str) -> dict[str, bytes]:
    """The fixture's files with ``file`` listed in ``pieces/`` and the
    recording at ``pieces/take.flac``."""
    files = shared_files()
    files["package.yaml"] = fixture("package.yaml").replace(
        b"url: bach.tts.yaml\n", f"url: pieces/{file}\n".encode()
    )
    files["pieces/take.flac"] = TAKE
    return files


def from_pieces(text: bytes) -> bytes:
    """``text``'s table resources as a manifest in ``pieces/`` names them."""
    return text.replace(
        b"url: tables/MatchClaim/", b"url: ../tables/MatchClaim/"
    ).replace(b"url: registry.parquet", b"url: ../registry.parquet")


@pytest.mark.parametrize("whole", [True, False])
def test_a_recording_of_a_moved_manifest_keeps_its_path_and_is_named_anew(
    client: TestClient, whole: bool
) -> None:
    text = from_pieces(with_recording(fixture("bach.tts.yaml")))
    manifests = both() if whole else alone()
    manifests[0] = ("bach.tts.yaml", text, 0, "pieces/bach.tts.yaml")
    archive = exported(client, body(manifests, [in_pieces("bach.tts.yaml")]))
    expected = with_recording(fixture("bach.tts.yaml"), "pieces/take.flac")
    assert archive.read("bach.tts.yaml") == (
        expected if whole else composed_text(expected)
    )
    assert archive.read("pieces/take.flac") == TAKE


def test_a_rewritten_manifest_stays_in_the_serialization_of_its_text(
    client: TestClient,
) -> None:
    from timetoshare import dumps, loads, serialization_of

    value = loads(from_pieces(with_recording(fixture("bach.tts.yaml"))).decode())
    text = dumps(value, "jcs").encode()
    manifests: list[Manifest] = [("bach.tts.json", text, 0, "pieces/bach.tts.json")]
    archive = exported(client, body(manifests, [in_pieces("bach.tts.json")]))
    written = archive.read("bach.tts.json").decode()
    assert serialization_of(written) == "jcs"
    assert loads(written) == loads(
        composed_text(
            with_recording(fixture("bach.tts.yaml"), "pieces/take.flac")
        ).decode()
    )


def two_with_recordings(other: bytes) -> bytes:
    manifests: list[Manifest] = [
        ("bach.tts.yaml", with_recording(fixture("bach.tts.yaml")), 0, "bach.tts.yaml"),
        (
            "handel.tts.yaml",
            with_recording(fixture("handel.tts.yaml"), timeline="dpt_2"),
            1,
            "handel.tts.yaml",
        ),
    ]
    sources = [
        {**shared_files(), "take.flac": TAKE},
        {**shared_files(), "take.flac": other},
    ]
    return body(manifests, sources)


def test_a_file_two_sources_carry_alike_lies_in_the_package_once(
    client: TestClient,
) -> None:
    archive = exported(client, two_with_recordings(TAKE))
    assert archive.namelist().count("take.flac") == 1
    assert archive.read("take.flac") == TAKE


def test_two_files_at_one_path_are_refused(client: TestClient) -> None:
    response = client.post(
        "/api/packages", headers=AUTH, content=two_with_recordings(b"fLaC other")
    )
    refused(
        response,
        [],
        "the file 'take.flac' of source 1 would lie at 'take.flac', "
        "where a file lies already",
    )


@pytest.mark.parametrize(
    ("first", "second", "message"),
    [
        (
            "a",
            "a/b",
            "the file 'a/b' of source 1 would lie at 'a/b', below the file 'a'",
        ),
        (
            "a/b",
            "a",
            "the file 'a' of source 1 would lie at 'a', the folder of the file 'a/b'",
        ),
    ],
)
def test_a_file_at_the_folder_of_another_is_refused_naming_both(
    client: TestClient, first: str, second: str, message: str
) -> None:
    manifests: list[Manifest] = [
        (
            "bach.tts.yaml",
            with_recording(fixture("bach.tts.yaml"), first),
            0,
            "bach.tts.yaml",
        ),
        (
            "handel.tts.yaml",
            with_recording(fixture("handel.tts.yaml"), second, "dpt_2"),
            1,
            "handel.tts.yaml",
        ),
    ]
    sources = [{**shared_files(), first: TAKE}, {**shared_files(), second: TAKE}]
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, sources)
    )
    refused(response, [], message)


def test_a_recording_of_a_manifest_of_no_source_is_refused(client: TestClient) -> None:
    text = (
        b"name: Solo\nresources:\n"
        + RECORDING
        + b'timelines:\n  -\n    id: "#dpt_1"\n    length: 352800\n'
        + b'    unit: samples\ntimetoshare: "0.2.0"\n'
    )
    response = client.post(
        "/api/packages",
        headers=AUTH,
        content=body([("solo.tts.yaml", text, None, None)], []),
    )
    refused(
        response,
        [],
        "the resource '#resource_3' of 'solo.tts.yaml' names 'take.flac', "
        "but the manifest has no source",
    )


@pytest.mark.parametrize(
    ("absent", "path", "message"),
    [
        (PARSE_SOURCE, ["sources", 0, "absent"], "'absent' is a list of paths"),
        (
            ["D:x"],
            ["sources", 0, "absent", 0],
            "'D:x' is no path relative to the source's root",
        ),
    ],
)
def test_an_absent_member_that_is_no_list_of_paths_is_refused(
    client: TestClient, absent: Any, path: list[Any], message: str
) -> None:
    header = {
        "name": None,
        "manifests": [
            {"file": "bach.tts.yaml", "text": 1, "source": 0, "path": "bach.tts.yaml"}
        ],
        "sources": [{"files": {"package.yaml": 2}, "absent": absent}],
    }
    response = client.post(
        "/api/packages", headers=AUTH, content=raw_body(header, four_parts())
    )
    refused(response, path, message)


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


@pytest.mark.parametrize("path", ["D:x", "C:\\x", "\\\\host\\x", "a\\b"])
def test_a_windows_path_of_a_source_is_refused(client: TestClient, path: str) -> None:
    files = {**shared_files(), path: b"x"}
    response = client.post("/api/packages", headers=AUTH, content=body(both(), [files]))
    refused(
        response,
        ["sources", 0, "files", path],
        f"{path!r} is no path relative to the source's root",
    )


def test_a_windows_path_of_a_manifest_is_refused(client: TestClient) -> None:
    manifests: list[Manifest] = [
        ("bach.tts.yaml", fixture("bach.tts.yaml"), 0, "D:bach.tts.yaml")
    ]
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, [shared_files()])
    )
    refused(
        response,
        ["manifests", 0, "path"],
        "'D:bach.tts.yaml' is no path relative to the source's root",
    )


def test_a_file_name_with_a_drive_is_refused(client: TestClient) -> None:
    manifests: list[Manifest] = [
        ("D:evil.tts.yaml", fixture("bach.tts.yaml"), 0, "bach.tts.yaml")
    ]
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, [shared_files()])
    )
    refused(
        response,
        ["manifests", 0, "file"],
        "a manifest lies at the package's root as <name>.tts.yaml, "
        "<name>.tts.yml or <name>.tts.json, not 'D:evil.tts.yaml'",
    )


def test_a_file_that_is_also_a_folder_is_refused(client: TestClient) -> None:
    files = {**shared_files(), "tables/MatchClaim": b"x"}
    response = client.post("/api/packages", headers=AUTH, content=body(both(), [files]))
    refused(
        response,
        ["sources", 0, "files", "tables/MatchClaim"],
        "'tables/MatchClaim' is a file and the folder of "
        "'tables/MatchClaim/part_a.parquet'",
    )


# ----------------------------------------------------- where the server writes


@pytest.mark.parametrize("path", ["../x", "a/../../x", "/x", "D:x", "a\\b", ""])
def test_no_path_of_a_request_is_placed_outside_its_folder(
    tmp_path: Path, path: str
) -> None:
    with pytest.raises(Refusal) as refusal:
        placed(tmp_path, path)
    assert (refusal.value.status_code, refusal.value.path, refusal.value.message) == (
        422,
        [],
        f"{path!r} names no place in the folder of the request",
    )


@links
def test_a_path_through_a_link_leading_out_is_not_placed(tmp_path: Path) -> None:
    (tmp_path / "outside").mkdir()
    (tmp_path / "folder").mkdir()
    (tmp_path / "folder" / "l").symlink_to(tmp_path / "outside")
    with pytest.raises(Refusal) as refusal:
        placed(tmp_path / "folder", "l/x")
    assert refusal.value.message == "'l/x' names no place in the folder of the request"
    assert placed(tmp_path / "folder", "a/b") == tmp_path / "folder" / "a" / "b"


def parquet_bytes(table: pa.Table) -> bytes:
    sink = pa.BufferOutputStream()
    pq.write_table(table, sink)
    return sink.getvalue().to_pybytes()


def column_set(table: pa.Table, name: str, values: list[Any]) -> pa.Table:
    index = table.column_names.index(name)
    field = table.schema.field(index)
    return table.set_column(index, field, pa.array(values, field.type))


def with_kind(kind: str) -> dict[str, bytes]:
    """The fixture's files as a request posts them that tries to write
    outside: the registry's rows of the kind ``ScoreNote`` of ``kind`` and
    located at ``tables/Evil/``, and there the fixture's ScoreNotes in one
    file without type metadata, which the reader takes as a table of any
    type."""
    registry = pq.read_table(SHARED / "registry.parquet")
    notes = [value == "ScoreNote" for value in registry.column("kind").to_pylist()]
    registry = column_set(
        registry,
        "kind",
        [
            kind if note else value
            for note, value in zip(
                notes, registry.column("kind").to_pylist(), strict=True
            )
        ],
    )
    registry = column_set(
        registry,
        "location",
        [
            "tables/Evil/" if note else value
            for note, value in zip(
                notes, registry.column("location").to_pylist(), strict=True
            )
        ],
    )
    content = pa.concat_tables(
        pq.read_table(SHARED / "tables" / "ScoreNote" / name)
        for name in ("part_a.parquet", "part_b.parquet")
    )
    files = shared_files()
    files["registry.parquet"] = parquet_bytes(registry)
    files["tables/Evil/a.parquet"] = parquet_bytes(content.replace_schema_metadata())
    return files


def fresh_temporary(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A fresh folder as the system's temporary folder."""
    import tempfile

    temporary = tmp_path / "temporary"
    temporary.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(temporary))
    return temporary


@pytest.mark.parametrize(
    "kind",
    ["<outside>", "../x", "a/b", "a\\b", "..", ".", "", "D:x", ".hidden"],
)
def test_a_kind_naming_no_plain_folder_is_refused_and_nothing_written(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, kind: str
) -> None:
    temporary = fresh_temporary(tmp_path, monkeypatch)
    outside = tmp_path / "pwn"
    if kind == "<outside>":
        kind = "../" * 20 + str(outside).lstrip("/")
    files = with_kind(kind)
    manifests: list[Manifest] = [
        ("bach.tts.yaml", fixture("bach.tts.yaml"), 0, "bach.tts.yaml")
    ]
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, [files])
    )
    refused(
        response,
        [],
        f"the event 'note_1' of source 0 is of the kind {kind!r}, which names "
        "no folder of the package's tables",
    )
    assert not outside.exists()
    assert list(temporary.iterdir()) == []


# ------------------------------------------------------------ readers' errors


def pyarrows_reason(data: bytes) -> str:
    """pyarrow's own message for ``data`` read as a Parquet file."""
    try:
        pq.ParquetFile(pa.BufferReader(data))
    except pa.ArrowException as error:
        return str(error)
    raise AssertionError("the bytes are a Parquet file")


@pytest.mark.parametrize(
    ("path", "table"),
    [
        ("tables/ScoreNote/part_a.parquet", "tables/ScoreNote/"),
        ("registry.parquet", "registry.parquet"),
    ],
)
def test_a_corrupt_table_is_refused_without_the_servers_folder(
    client: TestClient, path: str, table: str
) -> None:
    files = {**shared_files(), path: b"garbage"}
    manifests: list[Manifest] = [
        ("bach.tts.yaml", fixture("bach.tts.yaml"), 0, "bach.tts.yaml")
    ]
    response = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, [files])
    )
    refused(
        response,
        [],
        f"the table '{table}' of source 0 cannot be read: "
        f"{pyarrows_reason(b'garbage')}",
    )


def test_an_unknown_digest_algorithm_is_refused(client: TestClient) -> None:
    files = shared_files()
    files["package.yaml"] = fixture("package.yaml").replace(
        b"    url: bach.tts.yaml\n",
        b"    url: bach.tts.yaml\n    integrity:\n      algorithm: md6\n"
        b'      digest: "00"\n',
    )
    response = client.post("/api/packages", headers=AUTH, content=body(both(), [files]))
    refused(
        response,
        [],
        "package.yaml states the integrity of 'bach.tts.yaml' by the algorithm "
        "'md6', which the server cannot compute",
    )


def test_the_registry_writers_error_names_no_server_folder(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    import timetoshare.tables

    def failing(rows: Any, path: Path) -> None:
        raise OSError(f"[Errno 28] No space left on device: '{path}'")

    monkeypatch.setattr(timetoshare.tables, "write_registry", failing)
    response = client.post(
        "/api/packages", headers=AUTH, content=body(alone(), [shared_files()])
    )
    refused(
        response,
        [],
        "the registry cannot be written: [Errno 28] No space left on device: "
        f"'{REGISTRY}'",
    )


# ------------------------------------------------------------ encoded paths


def test_a_percent_encoded_table_url_names_the_file_it_decodes_to(
    client: TestClient,
) -> None:
    encoded = b'"%C3%84%20dir/registry.parquet"'
    files = shared_files()
    files["Ä dir/registry.parquet"] = files.pop("registry.parquet")
    files["package.yaml"] = fixture("package.yaml").replace(
        b"url: registry.parquet", b"url: " + encoded
    )
    text = fixture("bach.tts.yaml").replace(
        b"url: registry.parquet", b"url: " + encoded
    )
    manifests: list[Manifest] = [("bach.tts.yaml", text, 0, "bach.tts.yaml")]
    plain: list[Manifest] = [
        ("bach.tts.yaml", fixture("bach.tts.yaml"), 0, "bach.tts.yaml")
    ]
    answer = client.post(
        "/api/packages", headers=AUTH, content=body(manifests, [files])
    )
    expected = client.post(
        "/api/packages", headers=AUTH, content=body(plain, [shared_files()])
    )
    assert (answer.status_code, expected.status_code) == (200, 200), answer.text
    assert answer.content == expected.content


# ---------------------------------------------------------------- public mode


def public_client(
    tmp_path: Path, rows: int | None, body_limit: int | None = None
) -> TestClient:
    settings = ServerSettings(
        "0.0.0.0",
        8000,
        None,
        tmp_path / "editor",
        tmp_path,
        public_hosts=("tilie.example.org",),
        files=False,
    )
    settings = replace(
        settings, body_limit=body_limit, table_rows=rows, table_bytes=None
    )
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


@pytest.mark.parametrize(("rows", "status"), [(48, 200), (47, 413)])
def test_a_public_server_bounds_a_table_file_of_any_name(
    client: TestClient, tmp_path: Path, rows: int, status: int
) -> None:
    files = shared_files()
    files["registry.bin"] = files.pop("registry.parquet")
    files["package.yaml"] = fixture("package.yaml").replace(
        b"url: registry.parquet", b"url: registry.bin"
    )
    text = fixture("bach.tts.yaml").replace(
        b"url: registry.parquet", b"url: registry.bin"
    )
    content = body([("bach.tts.yaml", text, 0, "bach.tts.yaml")], [files])
    public = public_client(tmp_path, rows).post("/api/packages", content=content)
    if status == 413:
        assert (public.status_code, public.json()) == (
            413,
            {"detail": {"path": [], "message": "table of more than 47 rows"}},
        )
        return
    local = client.post("/api/packages", headers=AUTH, content=content)
    assert local.status_code == 200, local.text
    assert (public.status_code, public.content) == (200, local.content)


@pytest.mark.parametrize("over", [0, 1])
def test_a_public_servers_body_bound_covers_the_carried_files(
    client: TestClient, tmp_path: Path, over: int
) -> None:
    from tilie_server.security import body_limit_message

    text = with_recording(fixture("bach.tts.yaml"))
    content = body(both(bach=text), [{**shared_files(), "take.flac": TAKE}])
    limit = len(content) - over
    public = public_client(tmp_path, None, limit).post("/api/packages", content=content)
    if over:
        assert (public.status_code, public.json()) == (
            413,
            {"detail": body_limit_message(limit)},
        )
        return
    local = client.post("/api/packages", headers=AUTH, content=content)
    assert local.status_code == 200, local.text
    assert (public.status_code, public.content) == (200, local.content)


def test_a_missing_package_is_named_without_the_import_text(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    # None in sys.modules makes the import raise ImportError.
    monkeypatch.setitem(sys.modules, "timetoshare.tables", None)
    response = client.post(
        "/api/packages", headers=AUTH, content=body(both(), [shared_files()])
    )
    version = installed_version("timetoshare")
    assert (response.status_code, response.json()) == (
        501,
        {
            "detail": {
                "path": [],
                "message": f"the installed timetoshare {version} "
                "cannot compose packages",
            }
        },
    )
