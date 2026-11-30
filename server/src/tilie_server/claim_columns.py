"""The columns of a checked MatchClaim table, in the editor's encoding.

The repository's ``decisions/0029-match-claim-columns.md`` fixes the arrays
and the encoding of a value; ``decisions/0030-match-claims-answer.md`` names
the arrays of the answer. Every array is little-endian. The module needs
numpy, pyarrow and timetoshare, which timetoalign brings in; the route
imports it only when a request needs it.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
from timetoalign.alignment import AlignmentBundle
from timetoalign.alignment.filters import belief_context
from timetoalign.core.provenance import actor_iri
from timetoshare import BELIEFS, number_type_of, with_file_ids
from timetoshare.validation.diagnostics import axes_by_id

from tilie_server.manifests import Refusal

SAFE = 2**53
"""Below this magnitude an int64 is a double exactly, so the IEEE quotient of
two of them is the correctly rounded quotient."""

Arrays = list[tuple[str, bytes, int]]
"""Named arrays in the answer's order: name, bytes, number of entries."""


Sides = tuple[pa.StructArray, pa.StructArray]
"""Per row of the two-sided claims the node of side A and of side B."""


def two_sided(table: pa.Table) -> tuple[np.ndarray, list[dict[str, str]], Sides]:
    """Which MatchClaims the two-sided columns hold, and their two sides.

    The columns hold a MatchClaim of exactly two nodes on two distinct
    timelines, each of whose anchors (start, end) both nodes state or
    neither does: side A is the node whose timeline ID sorts first, side B
    the other. Every other MatchClaim is not shown, with the reason.

    Args:
        table: A checked MatchClaim table, every row holding two nodes or
            more.

    Returns:
        Per row whether the columns hold it; the MatchClaims not shown, in
        the table's order, each ``{"id", "reason"}``; and of the rows shown,
        in their order, the node of side A and of side B.
    """
    nodes = table.column("nodes").combine_chunks()
    counts = pc.list_value_length(nodes).to_numpy(zero_copy_only=False)
    first, second = (pc.list_element(nodes, at) for at in (0, 1))
    timeline = [pc.struct_field(node, "timeline_id") for node in (first, second)]
    distinct = pc.not_equal(*timeline).to_numpy(zero_copy_only=False)
    stated = {
        anchor: [
            pc.is_valid(pc.struct_field(node, anchor)).to_numpy(zero_copy_only=False)
            for node in (first, second)
        ]
        for anchor in ("start", "end")
    }
    one_only = {anchor: a != b for anchor, (a, b) in stated.items()}
    two = counts == 2
    shown = two & distinct & ~one_only["start"] & ~one_only["end"]
    ids = table.column("id").to_pylist()
    not_shown = []
    for row in np.flatnonzero(~shown):
        if not two[row]:
            reason = f"{counts[row]} nodes"
        elif not distinct[row]:
            reason = "two nodes on one timeline"
        else:
            anchor = "start" if one_only["start"][row] else "end"
            reason = f"a{'n' if anchor == 'end' else ''} {anchor} on one node only"
        not_shown.append({"id": ids[row], "reason": reason})
    swap = pc.less(timeline[1], timeline[0]).to_numpy(zero_copy_only=False)
    begin = nodes.offsets.to_numpy()[:-1][shown]
    offset_a = begin + swap[shown]
    offset_b = begin + 1 - swap[shown]
    values = nodes.values
    sides = (values.take(pa.array(offset_a)), values.take(pa.array(offset_b)))
    return shown, not_shown, sides


def axis_timelines(
    sides: Sides, manifest: Mapping[str, Any]
) -> tuple[list[dict[str, str]], np.ndarray, np.ndarray]:
    """The timelines the two-sided claims name, sorted by ID, and each
    side's numbers.

    A side names a timeline of the manifest, at any depth, or one of its
    virtual timelines, as TimeToShare's checks read a node; a virtual
    timeline's axis is its own entry's.

    Args:
        sides: Per row the node of side A and of side B (:func:`two_sided`).
        manifest: The manifest, IDs bare.

    Returns:
        ``[{"id", "number_type"}]``, the number type of the manifest's
        timeline or virtual timeline (the checks hold every cell to it), and
        per row the index of side A's and of side B's timeline in that list.
    """
    named = [pc.struct_field(side, "timeline_id") for side in sides]
    ids = sorted({value for side in named for value in side.to_pylist()})
    known = axes_by_id(manifest)
    timelines = [{"id": i, "number_type": number_type_of(known[i])} for i in ids]
    value_set = pa.array(ids, pa.string())
    a, b = (
        pc.index_in(side, value_set=value_set)
        .to_numpy(zero_copy_only=False)
        .astype("<u4")
        for side in named
    )
    return timelines, a, b


def value_column(
    cell: pa.StructArray, present: np.ndarray, number_types: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """One value column: per row the position, numerator and denominator.

    An ``int`` value is its integer over 1, a ``fraction`` value its lowest
    terms, each with the double nearest it (ties to even, as Python's
    ``float``); a ``float`` value is its double, ``-0.0`` written ``0.0``,
    over ``0/0``. A row without the anchor holds zeros, which are not read.

    Args:
        cell: A side's coordinate cells of one anchor (null where absent).
        present: Per row whether the row holds the anchor.
        number_types: Per row the number type of the side's timeline.
    """
    value = cell.field("value").fill_null(0.0).to_numpy(zero_copy_only=False)
    numerator = cell.field("numerator").fill_null(0).to_numpy(zero_copy_only=False)
    denominator = cell.field("denominator").fill_null(1).to_numpy(zero_copy_only=False)
    floats = present & (number_types == "float")
    exact = present & ~floats
    divisor = np.where(exact, np.gcd(numerator, denominator), 1)
    numerator = np.where(exact, numerator // divisor, 0).astype("<i8")
    denominator = np.where(exact, denominator // divisor, 0).astype("<i8")
    safe = exact & (np.abs(numerator) < SAFE) & (denominator < SAFE)
    position = np.zeros(len(present), "<f8")
    position[floats] = value[floats] + 0.0
    position[safe] = numerator[safe].astype("<f8") / denominator[safe].astype("<f8")
    for row in np.flatnonzero(exact & ~safe):
        # Python divides two integers correctly rounded, however large.
        position[row] = int(numerator[row]) / int(denominator[row])
    return position, numerator, denominator


def manifest_bundle(manifest: Mapping[str, Any]) -> AlignmentBundle:
    """The manifest as timetoalign reads it, without MatchClaims.

    Args:
        manifest: The manifest as its file writes it (IDs ``#id``).

    Raises:
        Refusal: 422 with timetoalign's message if it refuses the manifest,
            at the path the refusal names (a rule of TimeToShare's validators
            names the place in the manifest it breaks), else at ``[]``.
    """
    try:
        return AlignmentBundle.from_dict(dict(manifest))
    except ValueError as error:
        raise Refusal(list(getattr(error, "path", ())), str(error)) from error


def actor_context(manifest: Mapping[str, Any]) -> dict[str, Any] | None:
    """The JSON-LD context under which timetoalign compares the actors of
    the manifest's MatchClaims (its ``belief_context``).

    Args:
        manifest: The manifest, IDs bare.

    Raises:
        Refusal: As :func:`manifest_bundle`.
    """
    return belief_context(manifest_bundle(with_file_ids(dict(manifest))))


def row_beliefs(
    table: pa.Table, context: Mapping[str, Any] | None
) -> tuple[list[str], Arrays]:
    """Every row's beliefs, from its ``provenance`` cell.

    Args:
        table: A checked MatchClaim table.
        context: The context under which actors are compared
            (:func:`actor_context`).

    Returns:
        The actors, each the IRI timetoalign compares it as (two spellings
        of one IRI are one actor), sorted by code point, and three arrays:
        per row the offset of its first belief (``rows + 1`` entries, the
        last the number of beliefs), per belief its actor's index among the
        actors and its word's index in ``BELIEFS``, both in the row's order.
    """
    rows = table.num_rows
    provenance = table.column("provenance").combine_chunks()
    lists = provenance.flatten()[provenance.type.get_field_index("beliefs")]
    counts = pc.list_value_length(lists).fill_null(0).to_numpy()
    flat = pc.list_flatten(lists)
    actors_of = flat.field("actor").to_pylist()
    words_of = flat.field("belief").to_pylist()
    written = sorted(set(actors_of))
    iris = [actor_iri(actor, context) for actor in written]
    actors = sorted(set(iris))
    number = {iri: at for at, iri in enumerate(actors)}
    actor_of_written = np.array([number[iri] for iri in iris], "<u4")
    offsets = np.zeros(rows + 1, "<u4")
    np.cumsum(counts, out=offsets[1:])
    written_index, word = (
        pc.index_in(
            pa.array(values, pa.string()), value_set=pa.array(words, pa.string())
        )
        .to_numpy(zero_copy_only=False)
        .astype(kind)
        for values, words, kind in (
            (actors_of, written, "<u4"),
            (words_of, list(BELIEFS), "u1"),
        )
    )
    actor = actor_of_written[written_index]
    arrays = [
        ("belief_offsets", offsets.tobytes(), rows + 1),
        ("belief_actors", actor.tobytes(), len(actor)),
        ("belief_words", word.tobytes(), len(word)),
    ]
    return actors, arrays


def columns_of(
    table: pa.Table, manifest: Mapping[str, Any]
) -> tuple[dict[str, Any], Arrays]:
    """The header's members and the arrays of a checked MatchClaim table.

    The arrays hold the MatchClaims of two sides (:func:`two_sided`); a
    side's anchor is present where the MatchClaim is synchronous and both
    nodes state it.

    Args:
        table: A MatchClaim table the checks accept against ``manifest``.
        manifest: The manifest, IDs bare.

    Returns:
        ``rows``, ``timelines``, ``actors`` (:func:`row_beliefs`),
        ``beliefs`` (the belief words, a belief's index naming its word) and
        ``not_shown`` (the MatchClaims the arrays do not hold, each
        ``{"id", "reason"}``), and the arrays in the answer's order.

    Raises:
        Refusal: As :func:`actor_context`.
    """
    shown, not_shown, sides = two_sided(table)
    table = table.filter(pa.array(shown))
    timelines, a_numbers, b_numbers = axis_timelines(sides, manifest)
    number_types = np.array([t["number_type"] for t in timelines], "U8")
    rows = table.num_rows
    ids = "\n".join(table.column("id").to_pylist()).encode("utf-8")
    arrays: Arrays = [
        ("claim_ids", ids, len(ids)),
        ("a.timeline", a_numbers.tobytes(), rows),
        ("b.timeline", b_numbers.tobytes(), rows),
    ]
    synchronous = (
        table.column("is_synchronous").combine_chunks().fill_null(False)
    ).to_numpy(zero_copy_only=False)
    present = {}
    for anchor in ("start", "end"):
        cells = {
            side: pc.struct_field(node, anchor)
            for side, node in zip("ab", sides, strict=True)
        }
        present[anchor] = synchronous & cells["a"].is_valid().to_numpy(
            zero_copy_only=False
        )
        for side, numbers in (("a", a_numbers), ("b", b_numbers)):
            column = value_column(cells[side], present[anchor], number_types[numbers])
            for part, values in zip(
                ("position", "numerator", "denominator"), column, strict=True
            ):
                arrays.append((f"{side}.{anchor}.{part}", values.tobytes(), rows))
    for anchor in ("start", "end"):
        arrays.append(
            (f"{anchor}_present", present[anchor].astype("u1").tobytes(), rows)
        )
    actors, beliefs = row_beliefs(table, actor_context(manifest))
    header = {
        "rows": rows,
        "timelines": timelines,
        "actors": actors,
        "beliefs": list(BELIEFS),
        "not_shown": not_shown,
    }
    return header, arrays + beliefs
