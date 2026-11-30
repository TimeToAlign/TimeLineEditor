"""The MatchClaims' events: what each node of given MatchClaims names.

The editor holds a package's MatchClaim table for its session only. To show
a MatchClaim it asks the server for its nodes
(``POST /api/match-claims/events``): each node as the MatchClaim table
states it (its timeline, event ID, event name, start, end and parse), the
MatchClaim's certainty and whether it states synchrony. The repository's
``decisions/0032-match-claim-events.md`` fixes the route.

The request is the parameters behind their length, as the provenance
routes take them (``{"claims": [<MatchClaim ID>, …]}``), then the body of
``POST /api/match-claims`` unchanged. The table is checked against the
manifest by TimeToShare's table checks, its rows the manifest reads
(``checked_rows``); timetoalign reads them.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from fastapi.responses import JSONResponse, Response

from tilie_server.manifests import PostedBody, Refusal, read_manifest
from tilie_server.routers.claim_provenance import claim_rows, split_parameters
from tilie_server.routers.match_claims import (
    PostedTableBounds,
    TableBounds,
    checked_rows,
    split_body,
    table_reader,
)
from tilie_server.settings import API_PREFIX

router = APIRouter()

EVENTS_PARAMETERS = ("claims",)
"""The parameters of the events route."""

ANSWERED_COLUMNS = ("id", "nodes", "certainty", "is_synchronous")
"""The members of an answered MatchClaim, in the order answered."""


def events_answer(body: bytes, bounds: TableBounds) -> dict[str, Any]:
    """The events of the MatchClaims a request names, its table read within
    ``bounds``.

    Returns:
        ``{"claims": [...]}`` in the order the request names them, each
        ``{"id", "nodes", "certainty", "is_synchronous"}``, the values as
        timetoalign reads the MatchClaim table (``None`` where a cell is
        null: an event without a name). ``nodes`` lists the MatchClaim's
        nodes in the table's order, each ``{"timeline_id", "event_id",
        "event_name", "start", "end", "parse_id"}``, ``start`` and ``end``
        the coordinate cells as the package form writes them (``{"unit",
        "number_type", "numerator", "denominator", "value"}``, the number in
        the members its number type names) or ``None``. A node naming no
        event answers the table's reserved string as its event ID,
        ``NOMATCH_SENTINEL`` or ``CHUNK_SENTINEL``.

    Raises:
        Refusal: As :func:`split_parameters` and the table route for the
            rest of the body; 422 if ``claims`` is no list, or names a
            MatchClaim the table lacks or passes over
            (at ``["claims", index]``).
    """
    read, tables, field_class, _ = table_reader(bounds)
    parameters, rest = split_parameters(body, EVENTS_PARAMETERS)
    manifest_data, files = split_body(rest)
    manifest, _ = read_manifest(manifest_data, "the manifest")
    read_rows = checked_rows(tables, field_class, read(files), manifest)
    claimed = read_rows.checked
    claims = parameters["claims"]
    if not isinstance(claims, list):
        raise Refusal(["claims"], "the parameter 'claims' is no list of MatchClaim IDs")
    rows = claim_rows(read_rows)
    found = [rows.row_of(claim, ["claims", at]) for at, claim in enumerate(claims)]
    import pyarrow as pa

    taken = pa.array(found, pa.int64())
    return {"claims": claimed.select(list(ANSWERED_COLUMNS)).take(taken).to_pylist()}


@router.post(f"{API_PREFIX}match-claims/events")
def match_claim_events(body: PostedBody, bounds: PostedTableBounds) -> Response:
    """Answer the events of the MatchClaims named, of the posted table.

    The body is the parameters' length in bytes (a little-endian 32-bit
    integer), the parameters ``{"claims": [<MatchClaim ID>, …]}`` as JSON,
    then the body ``POST /api/match-claims`` takes. The answer is
    JSON ``{"claims": [...]}`` (:func:`events_answer`). Refusals answer as
    that route's, the parameters' at their name.
    """
    try:
        answer = events_answer(body, bounds)
    except Refusal as refusal:
        return refusal.response()
    return JSONResponse(answer)
