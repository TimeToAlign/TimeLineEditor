"""What every answer of a computing route carries beside its own members.

A computing route answers with the Python warnings raised while it
computed, so that what timetoalign or timetoshare warn about reaches the
editor instead of the server's standard error. Each warning is
``{"category": <the warning class's name>, "message": <its text>}``, in the
order raised; the list is empty when nothing was raised and is always
given. A route answering JSON gives it as the member ``warnings`` of the
answer's object, the MatchClaim table route as the member ``warnings`` of
its answer's JSON header, and a route answering a file (a manifest, a
Parquet table, a zip) in the response header :data:`WARNINGS_HEADER`, the
same list as JSON, so the file stays exactly what it is. A refusal carries
no warnings.

The routes compute on the framework's thread pool, several at once, and
``warnings.catch_warnings`` would replace the filters and the display of
warnings for every thread while one request computes: two requests would
take or lose each other's warnings. So the warnings are recorded per
request instead. :func:`install`, called once when the application is
built, replaces ``warnings.showwarning`` by a :class:`Recorder`, which
appends a warning to the list of the request computing in the current
context (:func:`recording`) and hands every other warning to the display
it replaced. Each request computes in a context of its own (the framework
runs a route function in a copy of the request's context, and
:func:`recording` sets its list inside that copy), so a warning lands in
the list of the request whose computation raised it, whatever runs on the
other threads. A warning raised on a thread the computation starts itself
is outside that context and is displayed as before.

A warning reaches ``showwarning`` only where the filters let it through,
and under the fallback action ``"default"`` only the first time from each
place in the code, which would leave a second request with the same input
without the warning the first one got. :func:`install` therefore appends
the filter ``"always"`` behind every other filter: a warning no filter
names is shown every time it is raised, and every filter set before (the
interpreter's own, which ignore ``DeprecationWarning`` outside
``__main__``, or the ``-W`` options) still decides first.
"""

from __future__ import annotations

import json
import warnings
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, TextIO, TypedDict, TypeVar

from fastapi import Response
from fastapi.responses import JSONResponse

from tilie_server.manifests import Refusal

WARNINGS_HEADER = "Tilie-Warnings"
"""The response header carrying the warnings of an answer that is a file."""

T = TypeVar("T")


class RaisedWarning(TypedDict):
    """One warning raised while a request computed."""

    category: str
    message: str


RECORDED: ContextVar[list[RaisedWarning] | None] = ContextVar(
    "tilie_server_recorded_warnings", default=None
)
"""The list of the request computing in the current context, if any."""


class Recorder:
    """The display of warnings while the server runs: a warning raised in a
    request's computation goes to that request's list, any other to the
    display it replaced."""

    def __init__(self, shown: Callable[..., Any]) -> None:
        self.shown = shown

    def __call__(
        self,
        message: Warning | str,
        category: type[Warning],
        filename: str,
        lineno: int,
        file: TextIO | None = None,
        line: str | None = None,
    ) -> None:
        recorded = RECORDED.get()
        if recorded is None:
            self.shown(message, category, filename, lineno, file, line)
            return
        recorded.append({"category": category.__name__, "message": str(message)})


def install() -> None:
    """Record the warnings of every request from now on; once is enough.

    Replaces ``warnings.showwarning`` by a :class:`Recorder` of the display
    in place, unless one is in place already, and appends the filter
    ``"always"`` behind the filters set (``warnings.filterwarnings`` adds
    it only once).
    """
    if not isinstance(warnings.showwarning, Recorder):
        warnings.showwarning = Recorder(warnings.showwarning)
    warnings.filterwarnings("always", append=True)


@contextmanager
def recording() -> Iterator[list[RaisedWarning]]:
    """Record the warnings raised in the current context while the block runs.

    Yields:
        The list the warnings are appended to, in the order raised.
    """
    recorded: list[RaisedWarning] = []
    token = RECORDED.set(recorded)
    try:
        yield recorded
    finally:
        RECORDED.reset(token)


def answered(
    compute: Callable[[], T],
    respond: Callable[[T, list[RaisedWarning]], Response],
) -> Response:
    """Compute a route's answer, recording the warnings raised meanwhile.

    Args:
        compute: The route's computation; a :class:`Refusal` it raises is
            answered as the refusal, without warnings.
        respond: The answer of what ``compute`` returned and the warnings.
    """
    with recording() as raised:
        try:
            value = compute()
        except Refusal as refusal:
            return refusal.response()
    return respond(value, raised)


def json_answer(value: dict[str, Any], raised: list[RaisedWarning]) -> Response:
    """A JSON answer: the route's object with the member ``warnings``."""
    return JSONResponse({**value, "warnings": raised})


def file_answer(
    media_type: str,
) -> Callable[[bytes | str, list[RaisedWarning]], Response]:
    """The answer of a route answering a file of ``media_type``: the file as
    it is, the warnings in :data:`WARNINGS_HEADER`."""

    def respond(content: bytes | str, raised: list[RaisedWarning]) -> Response:
        # ASCII JSON, since a header value is Latin-1.
        header = json.dumps(raised, separators=(",", ":"))
        return Response(
            content, media_type=media_type, headers={WARNINGS_HEADER: header}
        )

    return respond


WARNINGS_SCHEMA: dict[str, Any] = {
    "type": "array",
    "description": "The Python warnings raised while the answer was computed, "
    "in the order raised; empty when none was.",
    "items": {
        "type": "object",
        "required": ["category", "message"],
        "properties": {
            "category": {"type": "string", "description": "The warning's class."},
            "message": {"type": "string"},
        },
        "additionalProperties": False,
    },
}
"""The JSON Schema of the warnings of an answer."""

JSON_ANSWER: dict[int | str, dict[str, Any]] = {
    200: {
        "content": {
            "application/json": {
                "schema": {
                    "type": "object",
                    "required": ["warnings"],
                    "properties": {"warnings": WARNINGS_SCHEMA},
                }
            }
        }
    }
}
"""The OpenAPI description of a JSON answer's ``warnings`` member."""


def file_answer_description(media_type: str) -> dict[int | str, dict[str, Any]]:
    """The OpenAPI description of a file answer and its warnings header."""
    return {
        200: {
            "content": {media_type: {}},
            "headers": {
                WARNINGS_HEADER: {
                    "description": "The warnings as JSON: "
                    + WARNINGS_SCHEMA["description"],
                    "required": True,
                    "schema": {"type": "string"},
                }
            },
        }
    }
