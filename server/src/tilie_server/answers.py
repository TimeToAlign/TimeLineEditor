"""What every answer of a computing route carries beside its own members.

A computing route answers with the Python warnings raised while it
computed, so that what timetoalign or timetoshare warn about reaches the
editor instead of the server's standard error. Each warning is
``{"category": <the warning class's name>, "message": <its text>}``; a pair
raised again is given once, in the order first raised. The list holds at
most :data:`MOST_WARNINGS` entries, each message at most
:data:`MOST_MESSAGE_LENGTH` characters, and its compact ASCII JSON at most
:data:`MOST_WARNINGS_BYTES` bytes (:meth:`Recording.answer`); the warnings
left out are handed to the display the server replaced. The list is empty
when nothing was raised and is always given. A route answering
JSON gives it as the member ``warnings`` of the answer's object, the
MatchClaim table route as the member ``warnings`` of its answer's JSON
header, and a route answering a file (a manifest, a Parquet table, a zip)
in the response header :data:`WARNINGS_HEADER`, the same list as JSON, so
the file stays exactly what it is. A refusal carries no warnings; those
raised before it, or before an unexpected failure, are handed to the
display the server replaced, as any warning outside a request, and so are
those recorded when encoding the answer fails.

An exception no route expects is answered by :class:`Failures` as 500 with
the body of a refusal, ``{"detail": {"path": [], "message"}}``, the message
naming the exception's class, and its text on a local server, so the editor
shows what failed instead of a bare status. A public server names the
class alone, since the text may hold a path of the server's disk; the
traceback and the full text go to the server's log.

The routes compute on the framework's thread pool, several at once, and
``warnings.catch_warnings`` would replace the filters and the display of
warnings for every thread while one request computes: two requests would
take or lose each other's warnings. So the warnings are recorded per
request instead. :func:`install`, called once when the application is
built, replaces ``warnings.showwarning`` by a :class:`Recorder`, which
hands a warning to the :class:`Recording` of the request computing in the
current context and every other warning to the display it replaced. Each
request computes in a context of its own (the framework runs a route
function in a copy of the request's context, and a :class:`Recording` is
entered inside that copy), so a warning lands in the record of the request
whose computation raised it, whatever runs on the other threads. A warning
raised on a thread the computation starts itself is outside that context
and is displayed as before.

The record has three limits, all in the interpreter's warnings machinery,
which is one per process:

- While any code, on any thread, runs inside ``warnings.catch_warnings``
  (a library guarding a call of its own, say), the filters and the display
  in place are that block's for the whole process. A warning raised then by
  another request's computation reaches the block's display, not the
  :class:`Recorder`, and is missing from that request's answer; with
  ``record=True`` it lands in the block's list. The block puts back the
  display it found when it ends; two blocks on two threads ending in the
  order they began would put back the first block's display for good, so
  :func:`answered` puts the :class:`Recorder` back before each request
  computes.
- A warning reaches ``showwarning`` only where the filters let it through,
  and under the fallback action ``"default"`` only the first time from each
  place in the code, which would leave a second request with the same
  input without the warning the first one got. :func:`install` therefore
  appends the filter ``"always"`` behind every other filter, for the whole
  process: a warning no filter names is shown every time it is raised,
  inside a request or outside one, where it repeats on the standard error.
  Every filter set before (the interpreter's own, which ignore
  ``DeprecationWarning`` outside ``__main__``, or the ``-W`` options) still
  decides first.
- A route's ``respond`` (:func:`answered`) runs once the record is closed,
  since what it encodes holds the list. It encodes plain data and the
  route's computed bytes and calls neither library, so no warning of
  theirs is raised there; one that were would be displayed as any warning
  outside a request.
"""

from __future__ import annotations

import json
import logging
import warnings
from collections.abc import Callable, Iterable
from contextvars import ContextVar, Token
from typing import Any, NamedTuple, TextIO, TypedDict, TypeVar

from fastapi import Response
from fastapi.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from tilie_server.manifests import Refusal

WARNINGS_HEADER = "Tilie-Warnings"
"""The response header carrying the warnings of an answer that is a file."""

T = TypeVar("T")


class RaisedWarning(TypedDict):
    """One warning raised while a request computed."""

    category: str
    message: str


MOST_WARNINGS = 20
"""The most warnings an answer gives; beyond them the last entry counts the
others (:meth:`Recording.answer`)."""

MOST_MESSAGE_LENGTH = 500
"""The most characters of a warning's message an answer gives; a longer one
is cut and ends in ``…``."""

MOST_WARNINGS_BYTES = 4000
"""The most bytes of the warnings' compact ASCII JSON, the value of
:data:`WARNINGS_HEADER`: proxies and browsers refuse long headers."""


def encoded(raised: list[RaisedWarning]) -> str:
    """The warnings as compact JSON, ASCII, since a header value is Latin-1."""
    return json.dumps(raised, separators=(",", ":"))


def shown(message: str) -> str:
    """``message``, cut to :data:`MOST_MESSAGE_LENGTH` characters."""
    if len(message) <= MOST_MESSAGE_LENGTH:
        return message
    return message[: MOST_MESSAGE_LENGTH - 1] + "…"


def display(raised: Iterable[warnings.WarningMessage]) -> None:
    """Hand each of ``raised`` to the display in place.

    Called outside a :class:`Recording`, where the :class:`Recorder` hands
    them to the display it replaced: they reach the server's standard error
    as any other warning.
    """
    for warning in raised:
        warnings.showwarning(
            warning.message,
            warning.category,
            warning.filename,
            warning.lineno,
            warning.file,
            warning.line,
        )


class Answer(NamedTuple):
    """The warnings an answer gives, and the warnings it leaves out."""

    given: list[RaisedWarning]
    left_out: list[warnings.WarningMessage]


class Recording:
    """The warnings raised in the current context while the block runs.

    Each distinct ``(category, message)`` pair is kept once, as first
    raised: a library warning once per measure would otherwise fill an
    answer, and a response header, with hundreds of equal entries.
    """

    def __init__(self) -> None:
        self.raised: dict[tuple[str, str], warnings.WarningMessage] = {}
        self.token: Token[Recording | None] | None = None

    def __enter__(self) -> Recording:
        self.token = RECORDED.set(self)
        return self

    def __exit__(self, *_: object) -> None:
        if self.token is not None:
            RECORDED.reset(self.token)
            self.token = None

    def add(self, warning: warnings.WarningMessage) -> None:
        """Keep ``warning`` unless a warning of its category and text was."""
        key = (warning.category.__name__, str(warning.message))
        self.raised.setdefault(key, warning)

    def answer(self) -> Answer:
        """The warnings as an answer gives them, in the order first raised,
        and those it leaves out.

        Each message is cut to :data:`MOST_MESSAGE_LENGTH` characters. When
        more than :data:`MOST_WARNINGS` distinct warnings were raised, or
        their JSON (:func:`encoded`) would exceed
        :data:`MOST_WARNINGS_BYTES`, the answer keeps the first ones that
        fit and ends in a ``UserWarning`` saying how many were left out.
        """
        given: list[RaisedWarning] = [
            {"category": category, "message": shown(message)}
            for category, message in self.raised
        ]
        everything = list(self.raised.values())
        if len(given) <= MOST_WARNINGS and len(encoded(given)) <= MOST_WARNINGS_BYTES:
            return Answer(given, [])
        kept = min(len(given) - 1, MOST_WARNINGS - 1)
        while True:
            more: RaisedWarning = {
                "category": "UserWarning",
                "message": f"… and {len(given) - kept} more warnings",
            }
            bounded = [*given[:kept], more]
            if kept == 0 or len(encoded(bounded)) <= MOST_WARNINGS_BYTES:
                return Answer(bounded, everything[kept:])
            kept -= 1

    def display(self) -> None:
        """Hand the warnings, each kept one once, to the display in place
        (:func:`display`): the warnings of a request answered without them
        reach the server's standard error as any other."""
        display(self.raised.values())


RECORDED: ContextVar[Recording | None] = ContextVar(
    "tilie_server_recorded_warnings", default=None
)
"""The record of the request computing in the current context, if any."""


class Recorder:
    """The display of warnings while the server runs: a warning raised in a
    request's computation goes to that request's record, any other to the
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
        recorded.add(
            warnings.WarningMessage(message, category, filename, lineno, file, line)
        )


INSTALLED: list[Recorder] = []
"""The :class:`Recorder` :func:`install` put in place, once it did."""


def install() -> None:
    """Record the warnings of every request from now on; once is enough.

    Replaces ``warnings.showwarning`` by a :class:`Recorder` of the display
    in place, unless one is in place already, and appends the filter
    ``"always"`` behind the filters set (``warnings.filterwarnings`` adds
    it only once).
    """
    if not isinstance(warnings.showwarning, Recorder):
        warnings.showwarning = Recorder(warnings.showwarning)
    INSTALLED[:] = [warnings.showwarning]
    warnings.filterwarnings("always", append=True)


def reinstall() -> None:
    """Put the installed :class:`Recorder` back where something replaced it
    (a ``warnings.catch_warnings`` block ending out of order); nothing
    before :func:`install`."""
    if INSTALLED and warnings.showwarning is not INSTALLED[0]:
        warnings.showwarning = INSTALLED[0]


def answered(
    compute: Callable[[], T],
    respond: Callable[[T, list[RaisedWarning]], Response],
) -> Response:
    """Compute a route's answer, recording the warnings raised meanwhile.

    Args:
        compute: The route's computation; a :class:`Refusal` it raises is
            answered as the refusal, without warnings. The warnings raised
            before a refusal or any other exception are displayed
            (:meth:`Recording.display`); the other exception goes on.
        respond: The answer of what ``compute`` returned and the warnings
            (:meth:`Recording.answer`); those the answer leaves out are
            displayed before it is called, and those it gives are when it
            raises, which goes on.
    """
    reinstall()
    recorded = Recording()
    try:
        with recorded:
            value = compute()
    except Refusal as refusal:
        recorded.display()
        return refusal.response()
    except Exception:
        recorded.display()
        raise
    given, left_out = recorded.answer()
    display(left_out)
    try:
        return respond(value, given)
    except Exception:
        everything = list(recorded.raised.values())
        display(everything[: len(everything) - len(left_out)])
        raise


def json_answer(value: dict[str, Any], raised: list[RaisedWarning]) -> Response:
    """A JSON answer: the route's object with the member ``warnings``."""
    return JSONResponse({**value, "warnings": raised})


def file_answer(
    media_type: str,
) -> Callable[[bytes | str, list[RaisedWarning]], Response]:
    """The answer of a route answering a file of ``media_type``: the file as
    it is, the warnings in :data:`WARNINGS_HEADER`."""

    def respond(content: bytes | str, raised: list[RaisedWarning]) -> Response:
        return Response(
            content, media_type=media_type, headers={WARNINGS_HEADER: encoded(raised)}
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


LOGGER = logging.getLogger("tilie_server")
"""The server's own log; an unexpected failure's traceback is written to it."""

FAILURE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["detail"],
    "properties": {
        "detail": {
            "type": "object",
            "required": ["path", "message"],
            "properties": {
                "path": {"type": "array", "maxItems": 0},
                "message": {
                    "type": "string",
                    "description": "``the server failed: <class>: <text>``; "
                    "a public server leaves ``: <text>`` out.",
                },
            },
        }
    },
}
"""The JSON Schema of the answer to an unexpected failure."""

FAILURE: dict[int | str, dict[str, Any]] = {
    500: {
        "description": "An unexpected failure, named by its class and text.",
        "content": {"application/json": {"schema": FAILURE_SCHEMA}},
    }
}
"""The OpenAPI description of the answer to an unexpected failure."""


def failure_message(error: BaseException, *, text: bool = True) -> str:
    """The message answering an unexpected failure.

    Args:
        error: The exception.
        text: Whether the message gives the exception's text after its
            class; a public server gives the class alone.
    """
    named = type(error).__name__
    said = str(error) if text else ""
    if said:
        named = f"{named}: {said}"
    return f"the server failed: {named}"


class Failures:
    """Answer an exception no route expects as a 500 the editor can read.

    Runs inside the server's other layers, so the answer still passes the
    referrer policy. An exception raised after the answer began is left to
    the server, which can only end the connection then. The log names the
    full failure; the answer of a public server names its class alone, as
    the text may hold a path of the server's disk.
    """

    def __init__(self, app: ASGIApp, *, public: bool = False) -> None:
        self.app = app
        self.public = public

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def sending(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, sending)
        except Exception as error:
            if started:
                raise
            LOGGER.exception(
                "%s %s failed: %s",
                scope["method"],
                scope["path"],
                failure_message(error),
            )
            message = failure_message(error, text=not self.public)
            detail = {"path": [], "message": message}
            answer = JSONResponse({"detail": detail}, status_code=500)
            await answer(scope, receive, send)
