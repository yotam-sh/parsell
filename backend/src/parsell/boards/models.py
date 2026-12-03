"""Board models.

Ownership, slugs and visibility arrive with accounts in milestone M5; this is the part of a
board the treemap needs today.
"""

from enum import StrEnum

from parsell.market_data.instruments import InstrumentProfile
from parsell.models import ParsellModel


class BoardView(StrEnum):
    """The two ways a board can be shown, chosen with one switch (ADR 0008)."""

    BY_SECTOR = "by_sector"
    """Grouped by sector, tile area proportional to market cap."""

    EQUAL = "equal"
    """Ungrouped grid of equal tiles, kept in board order."""


class Board(ParsellModel):
    """A titled, ordered set of instruments and the view to show them in."""

    title: str
    view: BoardView
    instruments: list[InstrumentProfile]
    """In board order: the order the owner added them. The Equal view keeps this order."""
