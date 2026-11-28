"""The paths a request names, and where the server writes the files of one.

A route that reads posted files with a reader of files on disk writes them
into a temporary folder it made for the request. Every path such a route
writes to, or names in an answer, goes through :func:`placed`, which
refuses one that would lie outside that folder once resolved; the checks
of a path's form (:func:`is_relative_path`, :func:`is_segment`) are the
same for every posted path, so that one path names one place on every
system the server runs on.
"""

from __future__ import annotations

import os
from pathlib import Path

from tilie_server.manifests import Refusal

REFUSED_CHARACTERS = ("\\", ":", "\x00")
"""Characters no posted path holds: Windows reads a backslash as a separator
and a colon as a drive (``D:x``, ``C:\\x``, ``\\\\host\\x``), and no system
takes a NUL character in a path."""


def is_relative_path(value: object) -> bool:
    """Whether ``value`` is a path relative to a folder as a request names one.

    A non-empty string of ``/``-separated segments, none of them empty,
    ``.`` or ``..``, holding none of :data:`REFUSED_CHARACTERS`.
    """
    return (
        isinstance(value, str)
        and bool(value)
        and not any(character in value for character in REFUSED_CHARACTERS)
        and all(segment not in ("", ".", "..") for segment in value.split("/"))
    )


def is_segment(value: object) -> bool:
    """Whether ``value`` is one plain segment of a path: a relative path
    (:func:`is_relative_path`) without a ``/``, not hidden (no leading
    ``.``)."""
    return (
        is_relative_path(value)
        and isinstance(value, str)
        and "/" not in value
        and not value.startswith(".")
    )


def placed(folder: Path, path: str) -> Path:
    """Where ``path`` lies in ``folder``, a folder the server made for a request.

    This is the one function through which every path a route writes to,
    reads a posted file from, or names as an entry of its answer passes.

    Args:
        folder: The folder, made by the server.
        path: A path relative to it, ``/``-separated.

    Raises:
        Refusal: 422 at ``[]``, if ``path`` is no relative path
            (:func:`is_relative_path`) or, resolved with every link
            followed, lies outside ``folder``.
    """
    if is_relative_path(path):
        target = folder / path
        if target.resolve().is_relative_to(folder.resolve()):
            return target
    raise Refusal([], f"{path!r} names no place in the folder of the request")


def without_folder(text: str, folder: Path) -> str:
    """``text``, a reader's message, without ``folder``, so that an answer
    never names where the server keeps the files of a request."""
    return text.replace(f"{folder}{os.sep}", "").replace(str(folder), "")


def write_placed(folder: Path, path: str, data: bytes) -> Path:
    """Write ``data`` at ``path`` in ``folder`` (:func:`placed`), making the
    folders above it.

    Raises:
        Refusal: As :func:`placed`; 422 at ``[]`` if the file cannot be
            written, naming ``path`` and the system's reason, never the
            folder.
    """
    target = placed(folder, path)
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    except OSError as error:
        reason = error.strerror or type(error).__name__
        raise Refusal([], f"{path!r} cannot be written: {reason}") from error
    return target
