"""Compose the server's routes, static editor, and security middleware."""

from __future__ import annotations

import asyncio
import importlib
from collections.abc import Callable

from fastapi import FastAPI, HTTPException

from tilie_server import __version__, answers
from tilie_server.answers import LOGGER
from tilie_server.manifests import Refusal, manifest_reader
from tilie_server.musicbrainz import MusicBrainz
from tilie_server.routers.claim_events import router as claim_events_router
from tilie_server.routers.claim_provenance import provenance_model
from tilie_server.routers.claim_provenance import router as claim_provenance_router
from tilie_server.routers.files import router as files_router
from tilie_server.routers.flows import flow_engine
from tilie_server.routers.flows import router as flows_router
from tilie_server.routers.health import router as health_router
from tilie_server.routers.lookup import router as lookup_router
from tilie_server.routers.match_claims import TableBounds, table_reader
from tilie_server.routers.match_claims import router as match_claims_router
from tilie_server.routers.measure_maps import measure_map_class
from tilie_server.routers.measure_maps import router as measure_maps_router
from tilie_server.routers.packages import router as packages_router
from tilie_server.routers.packages import tools as packages_tools
from tilie_server.security import BodyLimit, NoReferrer, OriginGuard
from tilie_server.settings import (
    API_PREFIX,
    DEFAULT_STATIC_DIR,
    PACKAGE_NAME,
    ServerSettings,
)
from tilie_server.static import mount_static

API_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
"""The methods for which a public server answers an unserved ``/api/`` path 404."""

__all__ = [
    "API_PREFIX",
    "DEFAULT_STATIC_DIR",
    "PACKAGE_NAME",
    "ServerSettings",
    "create_app",
]


def load_arrow() -> None:
    """Import pyarrow, where it is installed, on the thread that calls this.

    The routes that compute with timetoalign import it, and pyarrow with
    it, when a request needs them: on a worker thread, which ends once it
    is idle. A process in which pyarrow was first imported on a thread that
    has since ended is ended by a segmentation fault when another thread
    allocates Arrow memory (seen with pyarrow 25.0.0 and its mimalloc
    pool). So the thread that builds the application, which lives as long
    as the server, imports pyarrow first. A server without pyarrow still
    starts; its routes say what they cannot do.
    """
    try:
        import pyarrow  # noqa: F401
    except ImportError:
        pass


LIBRARIES: tuple[Callable[[], object], ...] = (
    manifest_reader,
    measure_map_class,
    flow_engine,
    lambda: table_reader(TableBounds()),
    provenance_model,
    packages_tools,
)
"""What imports each library module a computing route imports through a
guard, raising the route's 501 refusal where the module cannot be
imported."""

MODULES = (
    "timetoalign.core",
    "timetoalign.core.ids",
    "timetoalign.timelines",
    "timetoshare.statements",
    "timetoshare.validation.diagnostics",
)
"""The other library modules the routes import when a request needs them."""


def load_libraries() -> None:
    """Import, where they are installed, the modules the routes compute with.

    A route imports timetoalign's and timetoshare's modules when a request
    needs them, so that a server lacking one still starts and answers 501
    there. A warning such a module raises while it is imported would then
    be recorded into the answer of the first request that imported it, and
    of no other. Importing them all once here, before any request, sends
    those warnings to the server's standard error instead; a route then
    finds each module imported. A module that cannot be imported is left
    for its route to refuse, through the same guard, at each request. A
    module that fails otherwise on import (a broken installation) does not
    stop the server either: its failure is logged with its traceback, and
    the module is left to its route's guard too.
    """
    for load in LIBRARIES:
        try:
            load()
        except Refusal:
            pass
        except Exception:
            LOGGER.exception("loading a library for %s failed", load.__qualname__)
    for module in MODULES:
        try:
            importlib.import_module(module)
        except ImportError:
            pass
        except Exception:
            LOGGER.exception("importing %s failed", module)


def create_app(
    settings: ServerSettings, *, musicbrainz: MusicBrainz | None = None
) -> FastAPI:
    """Build the application for one run, local or public.

    A local run answers to its loopback origin with the run's bearer token
    and serves the file routes. A public run answers as its public hosts,
    checks no token, serves no file routes, bounds every request body and
    every posted table, and runs a limited number of computations at once;
    every ``/api/`` path no route serves then answers 404 for each method of
    :data:`API_METHODS` (any other method 405), so no request to the API
    reaches the editor's files, and an unexpected failure is answered by its
    class alone.

    Building it installs the recording of warnings for every request
    (:func:`tilie_server.answers.install`), for the whole process, and
    imports the libraries the routes compute with (:func:`load_libraries`).

    Args:
        settings: The run's hosts, token, editor files, root folder, file
            access, body limit, table bounds and limit of computations.
        musicbrainz: The one client of MusicBrainz for the run's lookups; a
            new :class:`MusicBrainz` when not given.
    """
    load_arrow()
    answers.install()
    load_libraries()
    static_dir = (
        DEFAULT_STATIC_DIR if settings.static_dir is None else settings.static_dir
    )
    app = FastAPI(
        title=PACKAGE_NAME,
        version=__version__,
        openapi_url=None,
        docs_url=None,
        redoc_url=None,
    )
    app.include_router(health_router, responses=answers.FAILURE)
    app.include_router(measure_maps_router, responses=answers.FAILURE)
    app.include_router(flows_router, responses=answers.FAILURE)
    app.include_router(match_claims_router, responses=answers.FAILURE)
    app.include_router(claim_provenance_router, responses=answers.FAILURE)
    app.include_router(claim_events_router, responses=answers.FAILURE)
    app.include_router(lookup_router, responses=answers.FAILURE)
    app.include_router(packages_router, responses=answers.FAILURE)
    if settings.files:
        app.include_router(files_router, responses=answers.FAILURE)
    else:
        # Without it a PUT to a file route would reach the editor's mount at
        # "/", which answers 405 to every method but GET and HEAD.
        @app.api_route(f"{API_PREFIX}{{path:path}}", methods=API_METHODS)
        async def not_served(path: str) -> None:
            """Answer 404 to an API path while the server serves no files."""
            raise HTTPException(status_code=404)

    app.state.musicbrainz = MusicBrainz() if musicbrainz is None else musicbrainz
    app.state.files = settings.files
    app.state.table_bounds = TableBounds(settings.table_rows, settings.table_bytes)
    app.state.computations = (
        None
        if settings.computations is None
        else asyncio.Semaphore(settings.computations)
    )
    # Resolved once, so a root given through a symbolic link holds its files.
    app.state.root = settings.root.resolve()
    mount_static(app, static_dir)
    # Added first, so it is the innermost layer: the other layers see its 500.
    app.add_middleware(answers.Failures, public=bool(settings.public_hosts))
    if settings.body_limit is not None:
        # Added before the guard, so it runs inside it: a foreign request is
        # refused for its origin before its body is looked at.
        app.add_middleware(BodyLimit, limit=settings.body_limit)
    app.add_middleware(
        OriginGuard,
        token=settings.token,
        hosts=settings.allowed_hosts(),
        origins=settings.allowed_origins(),
    )
    # Added last, so it is the outermost layer and covers the guard's rejections.
    app.add_middleware(NoReferrer)
    return app
