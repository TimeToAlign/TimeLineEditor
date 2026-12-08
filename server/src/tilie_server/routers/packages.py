"""The package route: the editor's manifests and the tables they read, as one package.

The browser writes no Parquet, so the editor posts what it exports and the
server composes the package and answers it as a zip: ``package.yaml``, each
manifest at the package's root under the file name the editor gives it, and
at most one local table of each type. The repository's
``decisions/0041-exporting-packages.md`` fixes the request, the answer and
the rules below.

The request is a sequence of parts, each behind its length, as the
MatchClaim routes take them (:func:`~tilie_server.routers.match_claims.split_parts`):
part 0 a JSON header, every other part a file's bytes, which the header
names by its index::

    {"name": "Bach" | null,
     "manifests": [{"file": "bach.tts.yaml", "text": 1, "source": 0,
                    "path": "bach.tts.yaml" | null}],
     "sources": [{"files": {"package.yaml": 2, "tables/registry.parquet": 3},
                  "absent": ["bach/alignment.csv"]}]}

``text`` is the part holding the editor's current manifest text; ``source``
and ``path`` where the manifest came from, ``null`` for a manifest of no
source; each source lists the files the editor read from it, by their path
in the source, and, optionally, the paths it looked for there and did not
find (``absent``).

What the answer holds:

1. Each manifest at the package's root, from the editor's text; only its
   resources are rewritten, each relative URL to name the same file from
   the manifest's new place, and in a composed package (3.) its tables
   naming the new package's. A manifest whose resources need no rewriting
   is the editor's text, byte for byte.
2. Every manifest of one source package, and nothing else: every file the
   source holds in the package is copied byte for byte at its own path,
   and ``package.yaml`` is the source's, only the entries of manifests
   whose file name changed rewritten (byte for byte where none changed).
   The registry's non-event rows are rebuilt only where the manifests no
   longer give the ones it holds.
3. Anything else is composed: one local table of each type, the rows of
   the exported manifests' timelines, each read once from its source, the
   tables laid out as timetoalign's ``Package`` lays out a package
   (``tables/registry.parquet``, ``tables/parses.parquet``,
   ``tables/<Type>/``),
   the registry's non-event rows built from the manifests.

Both carry the package's other local files byte for byte: every file no
table that a manifest's resources name, and every source file a parse of
the package's Parse table names relative to the package root, each at its
path relative to its source package's root (where a manifest moved, its
URLs are rewritten to name the same file). A resource naming a file the
request does not carry is refused. A parse's source file the request
neither carries nor states absent is refused with the files ``needed``,
which the editor, which reads no Parquet, cannot know before the server
read the Parse table; it then sends the request again carrying them, or
stating them absent where its source does not hold them, since the format
lets a package leave its source files out. No file of the package lies at
a hidden path (a segment starting with ``.``), nor at the folder of
another.

The package is checked by TimeToShare's package check before it is
answered; a failing check is answered 422 with its problems, never with a
part of a package.
"""

from __future__ import annotations

import io
import json
import posixpath
import tempfile
import zipfile
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from hashlib import new as new_digest
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote, urlsplit

from fastapi import APIRouter
from fastapi.responses import Response

from tilie_server.answers import answered, file_answer, file_answer_description
from tilie_server.manifests import PostedBody, Refusal, lacking, read_manifest
from tilie_server.paths import (
    is_relative_path,
    is_segment,
    placed,
    without_folder,
    write_placed,
)
from tilie_server.routers.match_claims import (
    PostedTableBounds,
    TableBounds,
    bounded_tables,
    refused,
    split_parts,
)
from tilie_server.settings import API_PREFIX

router = APIRouter()

MEDIA_TYPE = "application/zip"
"""The media type of the answer."""

PACKAGE_FILE = "package.yaml"
"""The name of a package's listing."""

MANIFEST_SUFFIXES = (".tts.yaml", ".tts.yml", ".tts.json")
"""The endings of a manifest's file name."""

TABLES_FOLDER = "tables"
REGISTRY_URL = f"{TABLES_FOLDER}/registry.parquet"
PARSES_URL = f"{TABLES_FOLDER}/parses.parquet"
MATCH_CLAIM_URL = f"{TABLES_FOLDER}/MatchClaim/"
"""Where a composed package holds its tables, as timetoalign's ``Package``
writes them."""

PARQUET_MEDIA_TYPE = "application/vnd.apache.parquet"

ZIP_TIME = (1980, 1, 1, 0, 0, 0)
"""The time every entry of the zip states, so that one package gives one zip."""

HEADER_MEMBERS = ("name", "manifests", "sources")
MANIFEST_MEMBERS = ("file", "text", "source", "path")

Path_ = list[str | int]


@dataclass(frozen=True)
class Exported:
    """One manifest of the request.

    Attributes:
        file: Its file name in the package.
        text: The editor's text of it.
        manifest: The text read, every ID written ``#id``.
        source: The index of its source, or None.
        path: Its path in the source, or None.
    """

    file: str
    text: bytes
    manifest: dict[str, Any]
    source: int | None
    path: str | None


@dataclass
class Source:
    """One source of the request: the files the editor read from it.

    Attributes:
        files: Each file's bytes by its path in the source.
        absent: The paths the editor looked for in the source and did not find.
        folder: Where the files are written for the readers of tables.
    """

    files: dict[str, bytes]
    absent: set[str] = field(default_factory=set)
    folder: Path | None = None

    def listing(self, root: str) -> dict[str, Any] | None:
        """The ``package.yaml`` lying at ``root`` in the source, read, or None."""
        data = self.files.get(joined(root, PACKAGE_FILE))
        if data is None:
            return None
        from timetoshare import loads

        try:
            listing = loads(data.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return None
        return listing if isinstance(listing, dict) else None

    def root_of(self, path: str, manifest: Mapping[str, Any] | None = None) -> str:
        """The root of the package the manifest at ``path`` lies in: the nearest
        folder above it whose ``package.yaml`` lists it, else that of a
        manifest alone (:func:`lone_root`, ``manifest`` its value), as
        timetoalign finds it."""
        folder = posixpath.dirname(path)
        while True:
            if self.lists(folder, path):
                return folder
            if not folder:
                return lone_root(path, manifest)
            folder = posixpath.dirname(folder)

    def lists(self, root: str, path: str) -> bool:
        """Whether a ``package.yaml`` lying at ``root`` lists the manifest at
        ``path``; for the root :meth:`root_of` found, whether the manifest
        lies in a package rather than alone."""
        listing = self.listing(root)
        return listing is not None and path in listed_manifests(root, listing)

    def holds_table(self, target: str) -> bool:
        """Whether the source holds the table at ``target``: the file, or a
        file of the folder (``target`` ending in ``/``)."""
        if not target.endswith("/"):
            return target in self.files
        return any(path.startswith(target) for path in self.files)

    def disk(self, target: str) -> Path:
        """Where the table at ``target`` lies on disk (:func:`placed`)."""
        assert self.folder is not None
        return placed(self.folder, target.rstrip("/"))


def joined(folder: str, path: str) -> str:
    """``path`` below ``folder``, both relative to one root."""
    return posixpath.join(folder, path) if folder else path


def resolved(folder: str, url: str) -> str | None:
    """The path a relative ``url`` names from ``folder``, relative to the
    same root, ending in ``/`` where the URL names a folder; None for an
    absolute URL or a path leading outside that root. Its segments are
    resolved one by one, every character kept: ``posixpath.normpath`` ends a
    path at a NUL character, so ``a%00b.csv`` would name ``a``."""
    parts = urlsplit(url)
    if parts.scheme or parts.netloc:
        return None
    path = joined(folder, unquote(parts.path))
    if path.startswith("/"):
        return None
    kept: list[str] = []
    for segment in path.split("/"):
        if segment == "..":
            if not kept:
                return None
            kept.pop()
        elif segment not in ("", "."):
            kept.append(segment)
    path = "/".join(kept)
    if url.endswith("/") and path:
        path += "/"
    return path


def lone_root(path: str, manifest: Mapping[str, Any] | None) -> str:
    """The root of the manifest at ``path`` that no ``package.yaml`` lists:
    the nearest folder holding it and every file or folder its table
    resources name, so that a manifest in ``manifests/`` naming
    ``../tables/registry.parquet`` has the top folder as its root, and one
    with its tables beside it its own folder, as TimeToShare's
    ``package_root_of`` finds it: a file names the file, a folder the
    folder itself, a fragment no part of the path. A resource whose URL has
    a scheme, a host, a query or a path from ``/``, or leads above the
    source's top, moves the root nowhere; where it is read, it is refused."""
    from timetoshare.tables import is_table_resource

    folder = posixpath.dirname(path)
    common = folder.split("/") if folder else []
    resources = None if manifest is None else manifest.get("resources")
    for resource in resources if isinstance(resources, list) else ():
        if (
            not isinstance(resource, dict)
            or not isinstance(resource.get("url"), str)
            or not isinstance(resource.get("type"), str)
            or not is_table_resource(resource)
        ):
            continue
        url = resource["url"]
        target = None if urlsplit(url).query else resolved(folder, url)
        if target is None:
            continue
        held = [segment for segment in target.rstrip("/").split("/") if segment]
        kept = 0
        while kept < min(len(common), len(held)) and common[kept] == held[kept]:
            kept += 1
        common = common[:kept]
    return "/".join(common)


def inside(root: str, path: str) -> str | None:
    """``path`` relative to ``root``, or None where it does not lie below it."""
    if not root:
        return path
    if path.startswith(root + "/"):
        return path[len(root) + 1 :]
    return None


def entries(listing: Mapping[str, Any], member: str) -> list[Mapping[str, Any]]:
    """The entries of a ``package.yaml``'s list ``member`` that are objects;
    none where the member is no list."""
    listed = listing.get(member)
    if not isinstance(listed, list):
        return []
    return [entry for entry in listed if isinstance(entry, Mapping)]


def listed_manifests(root: str, listing: Mapping[str, Any]) -> list[str]:
    """The paths, relative to the source's root, of the manifests the
    ``package.yaml`` lying at ``root`` lists."""
    paths = []
    for entry in entries(listing, "manifests"):
        url = entry.get("url")
        if isinstance(url, str):
            path = resolved(root, url)
            if path is not None:
                paths.append(path)
    return paths


def relative_url(target: str, folder: str) -> str:
    """The relative URL naming ``target`` from ``folder``, both relative to
    one root, ending in ``/`` for a folder."""
    path = posixpath.relpath(target.rstrip("/") or ".", folder or ".")
    url = quote(path, safe="/")
    return url + "/" if target.endswith("/") else url


def moved(url: str, old: str, new: str) -> str:
    """``url``, stated in a manifest in the folder ``old``, as the manifest
    in the folder ``new`` states it to name the same file (both folders
    relative to one root); the URL itself where it is absolute, leads
    outside the root or needs no change."""
    if old == new:
        return url
    target = resolved(old, url)
    if target is None:
        return url
    parts = urlsplit(url)
    written = relative_url(target, new)
    if parts.query:
        written += f"?{parts.query}"
    if parts.fragment:
        written += f"#{parts.fragment}"
    return written


def is_hidden(path: str) -> bool:
    """Whether ``path`` is hidden: one of its segments starts with ``.``, as
    ``.git/config`` does. A package holds no hidden file, so that one
    unpacked into a clone of its source never writes into the clone's
    ``.git`` folder."""
    return any(segment.startswith(".") for segment in path.split("/"))


def is_manifest_name(file: Any) -> bool:
    """Whether ``file`` names a manifest at a package's root: one plain
    segment (:func:`~tilie_server.paths.is_segment`), ``<name>`` before one
    of :data:`MANIFEST_SUFFIXES`."""
    return is_segment(file) and any(
        file.endswith(suffix) and len(file) > len(suffix)
        for suffix in MANIFEST_SUFFIXES
    )


def media_type_of(file: str) -> str:
    """The media type of a manifest file of this name."""
    return "application/json" if file.endswith(".json") else "application/yaml"


# --------------------------------------------------------------- the request


def part_at(value: Any, parts: Sequence[bytes], path: Path_) -> bytes:
    """The part a header names by ``value``, its index in the body.

    Raises:
        Refusal: 422 at ``path``, if ``value`` is no integer, names the
            header or lies beyond the body's parts.
    """
    if type(value) is not int:
        raise Refusal(path, "a part is named by its index in the body, an integer")
    if not 1 <= value < len(parts):
        held = (
            "the body holds no part but the header"
            if len(parts) == 1
            else f"the body holds the parts 1 to {len(parts) - 1}"
        )
        raise Refusal(path, f"part {value} is out of range: {held}")
    return parts[value]


def checked_path(value: Any, path: Path_) -> str:
    """A file's path in a source: relative, ``/``-separated, without an empty,
    ``.`` or ``..`` segment, a backslash, a colon or a NUL character
    (:func:`~tilie_server.paths.is_relative_path`).

    Raises:
        Refusal: 422 at ``path`` otherwise.
    """
    if not is_relative_path(value):
        raise Refusal(path, f"{value!r} is no path relative to the source's root")
    return value


def checked_members(
    value: Any, members: tuple[str, ...], required: tuple[str, ...], path: Path_
) -> None:
    """Refuse a member ``value`` does not take, then one it lacks."""
    for name in sorted(value):
        if name not in members:
            raise Refusal([*path, name], f"'{name}' is no member of this object")
    for name in required:
        if name not in value:
            raise Refusal([*path, name], f"the member '{name}' is missing")


def read_header(parts: Sequence[bytes]) -> dict[str, Any]:
    """The header, part 0, as a JSON object.

    Raises:
        Refusal: 422, if the body holds no part, part 0 is no JSON object, or
            it lacks a member or holds another.
    """
    if not parts:
        raise Refusal([], "the body holds no header")
    try:
        header = json.loads(parts[0].decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as error:
        raise Refusal([], "the header is no JSON text") from error
    if not isinstance(header, dict):
        raise Refusal([], "the header is no JSON object")
    checked_members(header, HEADER_MEMBERS, ("manifests", "sources"), [])
    return header


def read_sources(value: Any, parts: Sequence[bytes]) -> list[Source]:
    """The header's sources, each file's bytes taken from its part.

    Raises:
        Refusal: 422 at the member at fault.
    """
    if not isinstance(value, list):
        raise Refusal(["sources"], "'sources' is a list of sources")
    sources = []
    for index, source in enumerate(value):
        where: Path_ = ["sources", index]
        if not isinstance(source, dict):
            raise Refusal(where, "a source is an object of its 'files'")
        checked_members(source, ("files", "absent"), ("files",), where)
        files = source["files"]
        if not isinstance(files, dict):
            raise Refusal([*where, "files"], "'files' maps paths to parts")
        read = {}
        for name, part in files.items():
            at: Path_ = [*where, "files", name]
            read[checked_path(name, at)] = part_at(part, parts, at)
        folders = {
            path.rsplit("/", depth)[0]: path
            for path in read
            for depth in range(1, path.count("/") + 1)
        }
        for name in read:
            if name in folders:
                raise Refusal(
                    [*where, "files", name],
                    f"'{name}' is a file and the folder of '{folders[name]}'",
                )
        absent = source.get("absent", [])
        if not isinstance(absent, list):
            raise Refusal([*where, "absent"], "'absent' is a list of paths")
        stated = set()
        for at, path in enumerate(absent):
            # A table folder the server needed is stated by its path and a "/".
            folder = isinstance(path, str) and path.endswith("/")
            name = path[:-1] if folder else path
            stated.add(checked_path(name, [*where, "absent", at]) + "/" * folder)
        sources.append(Source(read, stated))
    return sources


def read_manifests(
    value: Any, parts: Sequence[bytes], sources: Sequence[Source]
) -> list[Exported]:
    """The header's manifests, each text read.

    Raises:
        Refusal: 422 at the member at fault: a file name that is no
            manifest's at the package's root or is given twice, a part or a
            source out of range, a path given without a source or missing
            with one, a text no manifest file.
    """
    if not isinstance(value, list) or not value:
        raise Refusal(["manifests"], "'manifests' is a non-empty list of manifests")
    exported: list[Exported] = []
    named: dict[str, int] = {}
    for index, entry in enumerate(value):
        where: Path_ = ["manifests", index]
        if not isinstance(entry, dict):
            raise Refusal(where, "a manifest is an object of its 'file' and 'text'")
        checked_members(entry, MANIFEST_MEMBERS, ("file", "text"), where)
        file = entry["file"]
        if not is_manifest_name(file):
            raise Refusal(
                [*where, "file"],
                "a manifest lies at the package's root as <name>.tts.yaml, "
                f"<name>.tts.yml or <name>.tts.json, not {file!r}",
            )
        if file in named:
            raise Refusal(
                [*where, "file"],
                f"the file name '{file}' is given twice, first by manifest "
                f"{named[file]}",
            )
        named[file] = index
        text = part_at(entry["text"], parts, [*where, "text"])
        source = entry.get("source")
        path = entry.get("path")
        if source is None:
            if path is not None:
                raise Refusal([*where, "path"], "a manifest of no source has no path")
        else:
            if type(source) is not int or not 0 <= source < len(sources):
                listed = len(sources)
                held = (
                    "the header lists no source"
                    if listed == 0
                    else f"the header lists the sources 0 to {listed - 1}"
                )
                raise Refusal(
                    [*where, "source"], f"source {source!r} is out of range: {held}"
                )
            if path is None:
                raise Refusal([*where, "path"], "a manifest of a source has its path")
            path = checked_path(path, [*where, "path"])
        try:
            manifest, _ = read_manifest(text, f"the text of manifest {index}")
        except Refusal as refusal:
            refusal.path = [*where, "text", *refusal.path]
            raise
        exported.append(Exported(file, text, manifest, source, path))
    return exported


# ------------------------------------------------------------ the composition


@dataclass
class Composed:
    """The package being composed: its files by path, written in order, and
    for each folder they lie in the first file below it."""

    files: dict[str, bytes] = field(default_factory=dict)
    folders: dict[str, str] = field(default_factory=dict)

    def add(self, path: str, data: bytes, what: str) -> None:
        """Hold ``data`` at ``path``.

        Raises:
            Refusal: 422, if ``path`` is hidden (:func:`is_hidden`), a file
                lies at ``path`` already, ``path`` is the folder of a file
                held, or a file held lies at a folder above ``path``.
        """
        if is_hidden(path):
            raise Refusal(
                [], f"{what} would lie at '{path}', a hidden path no package holds"
            )
        if path in self.files:
            raise Refusal(
                [], f"{what} would lie at '{path}', where a file lies already"
            )
        if path in self.folders:
            raise Refusal(
                [],
                f"{what} would lie at '{path}', the folder of the file "
                f"'{self.folders[path]}'",
            )
        above = path.split("/")[:-1]
        folders = ["/".join(above[: depth + 1]) for depth in range(len(above))]
        for folder in folders:
            if folder in self.files:
                raise Refusal(
                    [],
                    f"{what} would lie at '{path}', below the file '{folder}'",
                )
        for folder in folders:
            self.folders.setdefault(folder, path)
        self.files[path] = data

    def carry(self, path: str, data: bytes, what: str) -> None:
        """Hold ``data`` at ``path``, where no other file lies: a file two
        sources carry at one path, byte for byte equal, lies there once.

        Raises:
            Refusal: 422, if another file lies at ``path`` already.
        """
        if self.files.get(path) != data:
            self.add(path, data, what)


def with_resources(entry: Exported, resources: list[dict[str, Any]] | None) -> bytes:
    """The manifest's file: the editor's text where its resources stay as
    they are, else the manifest with ``resources`` in the serialization the
    editor's text is in, every other member as the text states it."""
    if resources == entry.manifest.get("resources"):
        return entry.text
    from timetoshare import dumps, serialization_of

    manifest = dict(entry.manifest)
    if resources is None:
        manifest.pop("resources", None)
    else:
        manifest["resources"] = resources
    serialization = serialization_of(entry.text.decode("utf-8"))
    return dumps(manifest, serialization).encode("utf-8")


def whole_package(
    exported: Sequence[Exported], sources: Sequence[Source]
) -> tuple[str, dict[str, Any]] | None:
    """The root of the one source package every manifest of which, and
    nothing else, is exported, with its ``package.yaml`` read; None for any
    other export."""
    if len(sources) != 1 or any(entry.source != 0 for entry in exported):
        return None
    source = sources[0]
    roots = {source.root_of(entry.path or "", entry.manifest) for entry in exported}
    if len(roots) != 1:
        return None
    (root,) = roots
    listing = source.listing(root)
    if listing is None:
        return None
    listed = listed_manifests(root, listing)
    paths = [entry.path for entry in exported]
    if sorted(listed) != sorted(paths) or len(set(paths)) != len(paths):
        return None
    return root, listing


def copied_package(
    exported: Sequence[Exported],
    source: Source,
    root: str,
    listing: dict[str, Any],
    name: str | None,
) -> Composed:
    """Rule 2: the source package with its manifests as the editor has them,
    every posted file below its root copied, the local files its manifests
    name and its parses' source files among them.

    Raises:
        Refusal: As :func:`carried_resources` and :func:`whole_sources`.
    """
    import timetoshare.tables as tables

    for entry in exported:
        carried_resources(entry, [source], tables)
    whole_sources(tables, source, root, listing)
    composed = Composed()
    by_path = {entry.path: entry for entry in exported}
    texts: dict[str, bytes] = {}
    for entry in exported:
        assert entry.path is not None
        old = posixpath.dirname(entry.path)
        resources = entry.manifest.get("resources")
        if isinstance(resources, list):
            resources = [
                {**resource, "url": moved(resource["url"], old, root)}
                if isinstance(resource, dict) and isinstance(resource.get("url"), str)
                else resource
                for resource in resources
            ]
        texts[entry.path] = with_resources(entry, resources)
    rewritten_entries = []
    changed = name is not None and name != listing.get("name")
    listed = listing.get("manifests")
    for manifest in listed if isinstance(listed, list) else []:
        url = manifest.get("url") if isinstance(manifest, Mapping) else None
        path = resolved(root, url) if isinstance(url, str) else None
        entry = by_path.get(path)
        if entry is None:
            rewritten_entries.append(manifest)
            continue
        rewritten = dict(manifest)
        if path is None or inside(root, path) != entry.file:
            rewritten["url"] = quote(entry.file, safe="")
            rewritten["media_type"] = media_type_of(entry.file)
        text = texts[entry.path or ""]
        if "size" in rewritten:
            rewritten["size"] = len(text)
        integrity = rewritten.get("integrity")
        if isinstance(integrity, Mapping) and "algorithm" in integrity:
            algorithm = str(integrity["algorithm"])
            try:
                digest = new_digest(algorithm.replace("-", "").lower(), text)
                hexdigest = digest.hexdigest()
            except (TypeError, ValueError) as error:
                raise Refusal(
                    [],
                    f"package.yaml states the integrity of '{url}' by the "
                    f"algorithm '{algorithm}', which the server cannot compute",
                ) from error
            rewritten["integrity"] = {**integrity, "digest": hexdigest}
        changed = changed or rewritten != manifest
        rewritten_entries.append(rewritten)
    listing_bytes = source.files[joined(root, PACKAGE_FILE)]
    if changed:
        from timetoshare import dumps

        written = {**listing, "manifests": rewritten_entries}
        if name is not None:
            written["name"] = name
        listing_bytes = dumps(written).encode("utf-8")
    composed.add(PACKAGE_FILE, listing_bytes, "package.yaml")
    for entry in exported:
        composed.add(
            entry.file, texts[entry.path or ""], f"the manifest '{entry.file}'"
        )
    for path in sorted(source.files):
        relative = inside(root, path)
        if relative is None or relative == PACKAGE_FILE or path in by_path:
            continue
        composed.add(relative, source.files[path], f"the file '{path}' of source 0")
    return composed


@dataclass
class Reads:
    """What a composed package reads from its sources: by source and table
    path, the timelines whose rows it keeps; for each source, its roots,
    and the tables a manifest a ``package.yaml`` lists names."""

    registries: dict[tuple[int, str], set[str]] = field(default_factory=dict)
    claims: dict[tuple[int, str], set[str]] = field(default_factory=dict)
    roots: dict[tuple[int, str], str] = field(default_factory=dict)
    listed: set[tuple[int, str]] = field(default_factory=set)
    external: list[dict[str, Any]] = field(default_factory=list)

    def add(self, kind: str, key: tuple[int, str], timelines: Iterable[str]) -> None:
        """Keep the rows of ``timelines`` of the table at ``key``."""
        held = self.registries if kind == "Registry" else self.claims
        held.setdefault(key, set()).update(timelines)


def bare(value: Any) -> str:
    """An ID as the tables hold it: without the ``#`` of the file form."""
    return value[1:] if isinstance(value, str) and value.startswith("#") else str(value)


def carried_resources(
    entry: Exported, sources: Sequence[Source], tables: Any
) -> list[tuple[str, str]]:
    """The local files other than tables that the manifest's resources name,
    each by its path in the manifest's source and its path in the package,
    relative to the root of the source package the manifest lies in. A
    resource whose URL is absolute names a file outside every package and
    is carried by none.

    Raises:
        Refusal: 422, if a resource names a local file and the manifest has
            no source, the file lies outside its package, or the source
            does not hold it.
    """
    resources = entry.manifest.get("resources")
    if not isinstance(resources, list):
        return []
    source = None if entry.source is None else sources[entry.source]
    old = posixpath.dirname(entry.path or "")
    root = "" if source is None else source.root_of(entry.path or "", entry.manifest)
    carried = []
    for resource in resources:
        if (
            not isinstance(resource, dict)
            or not isinstance(resource.get("url"), str)
            or tables.is_table_resource(resource)
        ):
            continue
        url = resource["url"]
        parts = urlsplit(url)
        if parts.scheme or parts.netloc:
            continue
        named = f"the resource '{resource.get('id')}' of '{entry.file}' names '{url}'"
        if source is None:
            raise Refusal([], f"{named}, but the manifest has no source")
        target = resolved(old, url)
        path = None if target is None else inside(root, target)
        if target is None or path is None:
            raise Refusal([], f"{named}, which leads outside its package")
        if target not in source.files:
            raise Refusal(
                [], f"{named}, but source {entry.source} holds not the file '{target}'"
            )
        carried.append((target, path))
    return carried


def composed_resources(
    entry: Exported, sources: Sequence[Source], reads: Reads, tables: Any
) -> list[dict[str, Any]] | None:
    """The manifest's resources in the composed package, the tables it
    reads noted in ``reads``.

    Raises:
        Refusal: 422, if a table resource names a table of a type other than
            the registry and the MatchClaim table, names a path no source
            holds, or leads outside its package.
    """
    resources = entry.manifest.get("resources")
    if not isinstance(resources, list):
        return resources
    source = None if entry.source is None else sources[entry.source]
    old = posixpath.dirname(entry.path or "")
    root = "" if source is None else source.root_of(entry.path or "", entry.manifest)
    written = []
    for resource in resources:
        if not isinstance(resource, dict) or not isinstance(resource.get("url"), str):
            written.append(resource)
            continue
        url = resource["url"]
        named = f"the resource '{resource.get('id')}' of '{entry.file}' names '{url}'"
        if not tables.is_table_resource(resource):
            written.append({**resource, "url": moved(url, old, root)})
            continue
        if urlsplit(url).scheme:
            if source is not None:
                listing = source.listing(root) or {}
                for table in entries(listing, "tables"):
                    if (
                        table.get("url") == url
                        and table.get("type") == resource.get("type")
                        and table not in reads.external
                    ):
                        reads.external.append(table)
            written.append(resource)
            continue
        kind = resource.get("type")
        if kind not in ("Registry", "MatchClaim"):
            raise Refusal(
                [],
                f"{named}, a table of the type {kind}: a package composed of "
                "parts of packages carries the registry and the MatchClaim "
                "tables only",
            )
        if source is None:
            raise Refusal([], f"{named}, but the manifest has no source")
        assert entry.source is not None
        target = resolved(old, url)
        if target is None or inside(root, target) is None:
            raise Refusal([], f"{named}, which leads outside its package")
        if not source.holds_table(target):
            what = "any file of the folder" if target.endswith("/") else "the file"
            raise Refusal(
                [],
                f"{named}, but source {entry.source} holds not {what} '{target}'",
            )
        timelines = [bare(timeline) for timeline in resource.get("timelines") or ()]
        reads.add(kind, (entry.source, target), timelines)
        reads.roots[(entry.source, target)] = root
        if source.lists(root, entry.path or ""):
            reads.listed.add((entry.source, target))
        new = {
            key: value
            for key, value in resource.items()
            if key not in ("size", "integrity")
        }
        new["url"] = REGISTRY_URL if kind == "Registry" else MATCH_CLAIM_URL
        written.append(new)
    return written


def joined_tables(pyarrow: Any, tables: Sequence[Any], kind: str) -> Any:
    """The tables as one, their schemas unified by column name.

    Raises:
        Refusal: 422, if one column has two types.
    """
    try:
        return pyarrow.concat_tables(tables, promote_options="default")
    except (pyarrow.ArrowInvalid, pyarrow.ArrowTypeError) as error:
        raise Refusal(
            [],
            f"the tables of the type {kind} of the sources cannot be joined: {error}",
        ) from error


def part_name(kind: str, table: Any) -> str:
    """The name of a table's file in its type's folder: ``part_`` and 13
    base-36 characters minted from the table's content, as timetoalign's
    ``Package`` names one; the same content gives the same name in every
    request."""
    from timetoalign.core.ids import IdMinter, seed_from, table_seed_part

    seed = seed_from("part", kind, table_seed_part(table))
    return f"{IdMinter(seed).mint('part')}.parquet"


def table_bytes(parquet: Any, tables: Any, table: Any, kind: str) -> bytes:
    """A table's Parquet file, stating its type and the format's version."""
    import pyarrow
    from timetoshare import SCHEMA_VERSION

    metadata = {
        **(table.schema.metadata or {}),
        tables.TYPE_METADATA_KEY.encode(): kind.encode(),
        tables.VERSION_METADATA_KEY.encode(): SCHEMA_VERSION.encode(),
    }
    sink = pyarrow.BufferOutputStream()
    parquet.write_table(table.replace_schema_metadata(metadata), sink)
    return sink.getvalue().to_pybytes()


def strings(table: Any, column: str) -> list[str]:
    """The distinct strings of a column, nulls left out, in their order."""
    if column not in table.column_names:
        return []
    seen: dict[str, None] = {}
    for value in table.column(column).to_pylist():
        if isinstance(value, str):
            seen.setdefault(value)
    return list(seen)


def read(tables: Any, source: Source, index: int, target: str, **options: Any) -> Any:
    """``read_table`` of the table at ``target`` in source ``index``.

    Raises:
        Refusal: 422 with the reader's problem, or, for a file the reader
            cannot read (no Parquet file, a corrupt one), naming the table
            in its source and the reader's reason, never the server's
            temporary folder.
    """
    import pyarrow

    try:
        return tables.read_table(source.disk(target), **options)
    except tables.TableError as error:
        raise refused([error.problem]) from error
    except (pyarrow.ArrowException, OSError, ValueError) as error:
        assert source.folder is not None
        reason = without_folder(str(error), source.folder)
        raise Refusal(
            [], f"the table '{target}' of source {index} cannot be read: {reason}"
        ) from error


def event_rows(
    pyarrow: Any,
    compute: Any,
    tables: Any,
    source: Source,
    index: int,
    target: str,
    kept: set[str],
) -> Any:
    """The event rows of the registry at ``target`` on the timelines ``kept``."""
    rows = read(tables, source, index, target, timelines=sorted(kept), type="Registry")
    non_events = pyarrow.array(list(tables.NON_EVENT_KINDS))
    events = compute.invert(compute.is_in(rows.column("kind"), value_set=non_events))
    return rows.filter(compute.fill_null(events, True))


def composed_package(
    exported: Sequence[Exported], sources: Sequence[Source], name: str | None
) -> Composed:
    """Rule 3: one local table of each type, of the rows the manifests read,
    and the local files the manifests and those rows' parses name.

    Raises:
        Refusal: As :func:`composed_resources`, :func:`carried_resources`,
            :func:`joined_tables` and :func:`refuse_missing`, and 422 where
            an event's content or parse lies in a table its source does not
            hold, or two files would lie at one path.
    """
    import pyarrow
    import pyarrow.compute as compute
    import pyarrow.parquet as parquet
    import timetoshare.tables as tables
    from timetoshare import SCHEMA_VERSION, dumps

    reads = Reads()
    texts = {
        entry.file: with_resources(
            entry, composed_resources(entry, sources, reads, tables)
        )
        for entry in exported
    }
    rest = Composed()
    for entry in exported:
        for target, path in carried_resources(entry, sources, tables):
            assert entry.source is not None
            data = sources[entry.source].files[target]
            rest.carry(path, data, f"the file '{target}' of source {entry.source}")
    missing: list[dict[str, Any]] = []
    lacking: list[dict[str, Any]] = []
    registry_parts = []
    contents: dict[str, list[Any]] = {}
    parses = []
    for (index, target), kept in reads.registries.items():
        source = sources[index]
        root = reads.roots[(index, target)]
        # Only for a manifest no package.yaml lists may the request lack a
        # table its registry locates: a package.yaml lists every table.
        asks = None if (index, target) in reads.listed else lacking
        rows = event_rows(pyarrow, compute, tables, source, index, target, kept)
        locations = rows.column("location").to_pylist()
        kinds = rows.column("kind").to_pylist()
        ids = rows.column("id").to_pylist()
        wanted: dict[tuple[str, str], list[str]] = {}
        written_locations = []
        for kind, location, event in zip(kinds, locations, ids, strict=True):
            if location is None or urlsplit(location).scheme:
                written_locations.append(location)
                continue
            if not is_segment(kind):
                raise Refusal(
                    [],
                    f"the event '{event}' of source {index} is of the kind "
                    f"{kind!r}, which names no folder of the package's tables",
                )
            place = resolved(root, location)
            if place is None or (
                not source.holds_table(place)
                and (asks is None or not need(source, index, place, asks))
            ):
                raise Refusal(
                    [],
                    f"the event '{event}' of source {index} names its content at "
                    f"'{location}', a table the source does not hold",
                )
            wanted.setdefault((kind, place), []).append(event)
            written_locations.append(f"{TABLES_FOLDER}/{quote(kind)}/")
        for (kind, place), events in wanted.items():
            if not source.holds_table(place):
                continue
            contents.setdefault(kind, []).append(
                read(tables, source, index, place, ids=events, type=kind)
            )
        rows = rows.set_column(
            rows.column_names.index("location"),
            "location",
            pyarrow.array(written_locations, pyarrow.string()),
        )
        registry_parts.append(rows)
        named = strings(rows, "parse_id")
        found = parse_rows(tables, index, source, target, root, named, asks)
        if found is not None:
            parses.append(found)
            for place, path in carried_sources(
                strings(found, "source"), source, index, root, missing
            ):
                data = source.files[place]
                rest.carry(path, data, f"the file '{place}' of source {index}")
    refuse_missing(missing, lacking)
    composed = Composed()
    package_tables: list[dict[str, Any]] = [
        {"media_type": PARQUET_MEDIA_TYPE, "type": "Registry", "url": REGISTRY_URL}
    ]
    files: dict[str, bytes] = {}
    if parses:
        table = joined_tables(pyarrow, parses, "Parse")
        files[PARSES_URL] = table_bytes(parquet, tables, table, "Parse")
        package_tables.append(
            {"media_type": PARQUET_MEDIA_TYPE, "type": "Parse", "url": PARSES_URL}
        )
    if reads.claims:
        claims = [
            read(
                tables,
                sources[index],
                index,
                target,
                timelines=sorted(kept),
                type="MatchClaim",
            )
            for (index, target), kept in reads.claims.items()
        ]
        table = joined_tables(pyarrow, claims, "MatchClaim")
        files[MATCH_CLAIM_URL + part_name("MatchClaim", table)] = table_bytes(
            parquet, tables, table, "MatchClaim"
        )
        package_tables.append(
            {
                "media_type": PARQUET_MEDIA_TYPE,
                "type": "MatchClaim",
                "url": MATCH_CLAIM_URL,
            }
        )
    for kind in sorted(contents):
        table = joined_tables(pyarrow, contents[kind], kind)
        files[f"{TABLES_FOLDER}/{kind}/{part_name(kind, table)}"] = table_bytes(
            parquet, tables, table, kind
        )
        package_tables.append(
            {
                "media_type": PARQUET_MEDIA_TYPE,
                "type": kind,
                "url": f"{TABLES_FOLDER}/{quote(kind)}/",
            }
        )
    package_tables.extend(reads.external)
    registry = (
        joined_tables(pyarrow, registry_parts, "Registry")
        if registry_parts
        else tables.REGISTRY_SCHEMA.empty_table()
    )
    listing: dict[str, Any] = {
        "timetoshare": SCHEMA_VERSION,
        "manifests": [
            {"media_type": media_type_of(entry.file), "url": quote(entry.file, safe="")}
            for entry in exported
        ],
        "tables": package_tables,
    }
    if name is not None:
        listing["name"] = name
    composed.add(PACKAGE_FILE, dumps(listing).encode("utf-8"), "package.yaml")
    for entry in exported:
        composed.add(entry.file, texts[entry.file], f"the manifest '{entry.file}'")
    rest.add(REGISTRY_URL, registry_file(tables, registry), "the registry")
    for path, data in files.items():
        rest.add(path, data, f"the table '{path}'")
    for path in sorted(rest.files):
        composed.add(path, rest.files[path], f"the file '{path}'")
    return composed


def registry_file(tables: Any, rows: Any) -> bytes:
    """The registry file of ``rows``, written by TimeToShare's writer, in the
    order of the format.

    Raises:
        Refusal: 422, if the writer refuses the rows.
    """
    import pyarrow

    with tempfile.TemporaryDirectory(prefix="tilie-registry-") as folder:
        path = placed(Path(folder), REGISTRY_URL)
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            tables.write_registry(rows, path)
        except (pyarrow.ArrowException, OSError, ValueError) as error:
            reason = without_folder(str(error), Path(folder))
            raise Refusal([], f"the registry cannot be written: {reason}") from error
        return path.read_bytes()


def parse_places(
    tables: Any,
    source: Source,
    index: int,
    registry: str | None,
    root: str,
    ids: list[str] | None,
    lacking: list[dict[str, Any]] | None = None,
) -> list[str]:
    """Where the source package at ``root`` holds its parses: the tables the
    Parse rows of its registry at ``registry`` locate (the rows of ``ids``,
    every one for None), then the Parse table its ``package.yaml`` lists,
    each one the source holds, once. Given ``lacking``, a table the
    registry locates and the request does not carry is added to it
    (:func:`need`) and listed too."""
    places = []
    if registry is not None and source.holds_table(registry):
        located = read(tables, source, index, registry, ids=ids, type="Registry")
        for kind, location in zip(
            located.column("kind").to_pylist(),
            located.column("location").to_pylist(),
            strict=True,
        ):
            if kind == "Parse" and isinstance(location, str):
                place = resolved(root, location)
                if (
                    place is not None
                    and place not in places
                    and (
                        source.holds_table(place)
                        or (lacking is not None and need(source, index, place, lacking))
                    )
                ):
                    places.append(place)
    for table in entries(source.listing(root) or {}, "tables"):
        if table.get("type") == "Parse":
            url = table.get("url")
            place = resolved(root, url) if isinstance(url, str) else None
            if place is not None and place not in places and source.holds_table(place):
                places.append(place)
    return places


def parse_rows(
    tables: Any,
    index: int,
    source: Source,
    registry: str,
    root: str,
    named: list[str],
    lacking: list[dict[str, Any]] | None,
) -> Any:
    """The rows of the parses ``named``, read where the source registry's
    non-event rows locate them, and in the Parse table its ``package.yaml``
    lists (:func:`parse_places`); None where none is named, or, given
    ``lacking``, a table the registry locates is added to the tables
    ``lacking``, the request lacking it.

    Raises:
        Refusal: 422, if a parse is found in none of them.
    """
    import pyarrow

    if not named:
        return None
    places = parse_places(tables, source, index, registry, root, named, lacking)
    if not all(source.holds_table(place) for place in places):
        return None
    found = []
    held: set[str] = set()
    for place in places:
        rows = read(tables, source, index, place, ids=named, type="Parse")
        keep = [row not in held for row in rows.column("id").to_pylist()]
        rows = rows.filter(pyarrow.array(keep))
        held.update(rows.column("id").to_pylist())
        found.append(rows)
    missing = [parse for parse in named if parse not in held]
    if missing:
        raise Refusal(
            [],
            f"the events of source {index} name the parse '{missing[0]}', which "
            "no Parse table of the source holds",
        )
    return pyarrow.concat_tables(found, promote_options="default")


def carried_sources(
    named: Iterable[str],
    source: Source,
    index: int,
    root: str,
    missing: list[dict[str, Any]],
) -> list[tuple[str, str]]:
    """The parses' source files the package carries, of the ``source``
    values ``named``: each relative one lying in the source package at
    ``root`` that the request posts, by its path in the source and in the
    package. One the request neither posts nor states absent is added to
    ``missing``, once, unless it is hidden (:func:`is_hidden`), which no
    request carries. An absolute one, one leading outside the package, one
    naming no file by a path a request can state (empty, ``.``, or decoding
    to a colon, a NUL character or a backslash: :func:`is_relative_path`),
    and one stated absent are carried by no package, and the parse keeps
    naming it as stated: the format lets a package leave its source files
    out."""
    carried = []
    for value in named:
        parts = urlsplit(value)
        if parts.scheme or parts.netloc:
            continue
        target = resolved(root, value)
        path = None if target is None else inside(root, target)
        if target is None or path is None or not is_relative_path(target):
            continue
        if target in source.files:
            carried.append((target, path))
        else:
            need(source, index, target, missing)
    return carried


def need(source: Source, index: int, path: str, missing: list[dict[str, Any]]) -> bool:
    """Add the file or table folder (ending in ``/``) at ``path``, which
    source ``index`` does not carry, to the files ``missing``, once, unless
    the request states it absent or it is hidden (:func:`is_hidden`), which
    no request carries; whether it is missing. The editor reads no Parquet,
    so it cannot know the files a table names, nor the tables a registry
    locates, before the server read them."""
    if path in source.absent or is_hidden(path):
        return False
    needed = {"source": index, "path": path}
    if needed not in missing:
        missing.append(needed)
    return True


def refuse_missing(
    missing: list[dict[str, Any]], tables: Sequence[dict[str, Any]] = ()
) -> None:
    """Refuse a request lacking the parses' source files ``missing`` or the
    ``tables`` its registries locate.

    Raises:
        Refusal: 422 at ``["sources"]``, with the files ``needed``, the
            tables first, if any is missing.
    """
    if not missing and not tables:
        return

    def listed(files: Iterable[dict[str, Any]]) -> str:
        return ", ".join(
            f"'{file['path']}' of source {file['source']}" for file in files
        )

    lacks = "the request does not carry"
    sentences = []
    if tables:
        sentences.append(f"the registries locate tables {lacks}: {listed(tables)}")
    if missing:
        sentences.append(f"the parses name source files {lacks}: {listed(missing)}")
    raise Refusal(["sources"], "; ".join(sentences), needed=[*tables, *missing])


def whole_sources(
    tables: Any, source: Source, root: str, listing: Mapping[str, Any]
) -> None:
    """Refuse a whole source package lacking the source files its parses name
    (:func:`carried_sources`); the files it carries lie below ``root`` among
    the posted files, which the package copies.

    Raises:
        Refusal: As :func:`refuse_missing`, and as :func:`read` for a table
            that cannot be read.
    """
    registry = next(
        (
            resolved(root, table["url"])
            for table in entries(listing, "tables")
            if table.get("type") == "Registry" and isinstance(table.get("url"), str)
        ),
        None,
    )
    named = [
        value
        for place in parse_places(tables, source, 0, registry, root, None)
        for value in strings(read(tables, source, 0, place, type="Parse"), "source")
    ]
    missing: list[dict[str, Any]] = []
    carried_sources(named, source, 0, root, missing)
    refuse_missing(missing)


# ---------------------------------------------------------------- the answer


def checked(composed: Composed, folder: Path) -> Composed:
    """The package written into ``folder``, its registry's non-event rows
    rebuilt where the manifests no longer give them, and checked whole.

    TimeToShare's ``write_non_event_rows`` rebuilds them in the registry's
    file, or in the parts of a registry that is a folder; each file of the
    registry is then taken back into the package, the parts it did not
    write byte for byte as they were.

    Raises:
        Refusal: 422 with every problem of TimeToShare's package check; as
            :func:`~tilie_server.paths.write_placed` for a file that cannot
            be written.
    """
    import pyarrow
    import timetoshare.tables as tables

    for path, data in composed.files.items():
        write_placed(folder, path, data)
    try:
        if tables.stale_non_event_rows(folder):
            registry = tables.write_non_event_rows(folder)
            for file in tables.table_files(registry):
                composed.files[file.relative_to(folder).as_posix()] = file.read_bytes()
        problems = tables.package_problems(folder / PACKAGE_FILE)
    except (pyarrow.ArrowException, OSError, ValueError) as error:
        reason = without_folder(str(error), folder)
        raise Refusal([], f"the package cannot be checked: {reason}") from error
    if problems:
        listed = [
            {
                "code": str(problem.code),
                "file": problem.file,
                "row": problem.row,
                "column": [str(part) for part in problem.path],
                "message": problem.message,
            }
            for problem in problems
        ]
        first = problems[0]
        raise Refusal([], f"{first.file}: {first.message}", problems=listed)
    return composed


def zipped(composed: Composed, folder: Path) -> bytes:
    """The package as a zip, its files stored in the order composed, every
    entry dated :data:`ZIP_TIME`, each entry's name one that lies in
    ``folder``, where the package was checked (:func:`placed`), so that no
    entry unpacks outside the folder it is unpacked into.

    Raises:
        Refusal: As :func:`~tilie_server.paths.placed`.
    """
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_STORED) as archive:
        for path, data in composed.files.items():
            placed(folder, path)
            info = zipfile.ZipInfo(path, date_time=ZIP_TIME)
            info.external_attr = 0o644 << 16
            archive.writestr(info, data)
    return out.getvalue()


def bounded(sources: Sequence[Source], bounds: TableBounds) -> None:
    """Refuse the posted Parquet files beyond the server's bounds, counted
    over all of them together, as a posted table is bounded.

    Every posted file the Parquet reader opens is counted, whatever its name,
    since a manifest may name a table file anything and every table is read
    from the posted files.

    Raises:
        Refusal: 413 as :func:`bounded_tables`; 422 for a file named
            ``.parquet`` that is no Parquet file.
    """
    if bounds.rows is None and bounds.size is None:
        return
    import pyarrow
    import pyarrow.parquet as parquet

    opened = []
    for index, source in enumerate(sources):
        for path, data in source.files.items():
            try:
                opened.append(parquet.ParquetFile(pyarrow.BufferReader(data)))
            except (pyarrow.ArrowException, OSError, ValueError) as error:
                if not path.endswith(".parquet"):
                    continue
                raise Refusal(
                    [], f"the file '{path}' of source {index} is no Parquet file"
                ) from error
    bounded_tables(parquet, pyarrow, opened, bounds)


def tools() -> None:
    """Import what composing a package needs.

    Raises:
        Refusal: 501, if pyarrow, timetoshare's tables or timetoalign's ID
            minter cannot be imported, naming the package (:func:`lacking`)
            and not the import's text, which may hold a path of the
            server's disk.
    """
    try:
        import pyarrow  # noqa: F401
    except ImportError as error:
        raise lacking("pyarrow", "compose packages") from error
    try:
        import timetoshare.tables  # noqa: F401
    except ImportError as error:
        raise lacking("timetoshare", "compose packages") from error
    try:
        from timetoalign.core.ids import IdMinter  # noqa: F401
    except ImportError as error:
        raise lacking("timetoalign", "compose packages") from error


def package_answer(body: bytes, bounds: TableBounds) -> bytes:
    """The zip answering a request's body, its tables read within ``bounds``.

    Raises:
        Refusal: As the readers of the request, the composition and the check.
    """
    tools()
    parts = split_parts(body, 0, lambda index: f"part {index}")
    header = read_header(parts)
    name = header.get("name")
    if name is not None and not isinstance(name, str):
        raise Refusal(["name"], "the package's name is a string or null")
    sources = read_sources(header["sources"], parts)
    exported = read_manifests(header["manifests"], parts, sources)
    bounded(sources, bounds)
    with tempfile.TemporaryDirectory(prefix="tilie-package-") as work:
        for index, source in enumerate(sources):
            source.folder = Path(work) / "sources" / str(index)
            for path, data in source.files.items():
                write_placed(source.folder, path, data)
        whole = whole_package(exported, sources)
        if whole is not None:
            composed = copied_package(exported, sources[0], *whole, name)
        else:
            composed = composed_package(exported, sources, name)
        out = Path(work) / "package"
        out.mkdir()
        return zipped(checked(composed, out), out)


@router.post(f"{API_PREFIX}packages", responses=file_answer_description(MEDIA_TYPE))
def packages(body: PostedBody, bounds: PostedTableBounds) -> Response:
    """Answer the package of the posted manifests and the tables they read, a zip.

    The body is a JSON header, then the files it names, each part behind its
    length in bytes (a little-endian 32-bit integer). A request that cannot
    be read, or a package that cannot be composed or fails TimeToShare's
    package check, is answered 422 with ``{"detail": {"path", "message"}}``,
    a failing check with ``problems`` besides (each ``{code, file, row,
    column, message}``, the check's own); posted tables beyond the server's
    bounds 413 in the same form; a server that cannot compose packages 501.
    """
    return answered(lambda: package_answer(body, bounds), file_answer(MEDIA_TYPE))
