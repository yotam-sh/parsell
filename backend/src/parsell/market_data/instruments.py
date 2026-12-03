"""Instrument identity and descriptive data.

Parsell identifies every instrument as ``MIC:TICKER``: the ISO 10383 market identifier
code of its exchange, a colon, and its ticker on that exchange. Examples: ``XNAS:AAPL``
(Nasdaq), ``XNYS:BRK.B`` (NYSE), ``XTAE:TEVA`` (Tel Aviv). Vendor-specific forms such as
``TEVA.TA`` exist only inside provider adapters (ADR 0003), so a provider switch never
touches stored boards.
"""

import re
from enum import StrEnum
from typing import Annotated

from pydantic import StringConstraints

from parsell.models import ParsellModel

INSTRUMENT_ID_PATTERN = r"^[A-Z0-9]{4}:[A-Z0-9][A-Z0-9.\-]{0,19}$"
"""Four-character market code, a colon, then a ticker of up to 20 characters."""

_INSTRUMENT_ID_REGEX = re.compile(INSTRUMENT_ID_PATTERN)

InstrumentId = Annotated[str, StringConstraints(pattern=INSTRUMENT_ID_PATTERN)]
"""A validated ``MIC:TICKER`` identifier."""


def is_valid_instrument_id(candidate: str) -> bool:
    """Tell whether ``candidate`` is a well-formed ``MIC:TICKER`` identifier."""
    return _INSTRUMENT_ID_REGEX.fullmatch(candidate) is not None


def split_instrument_id(instrument_id: str) -> tuple[str, str]:
    """Split ``MIC:TICKER`` into its market identifier code and ticker.

    Raises:
        ValueError: if ``instrument_id`` is not a well-formed identifier.
    """
    if not is_valid_instrument_id(instrument_id):
        raise ValueError(f"Not a MIC:TICKER instrument identifier: {instrument_id!r}")
    market_identifier_code, ticker = instrument_id.split(":", maxsplit=1)
    return market_identifier_code, ticker


class InstrumentType(StrEnum):
    """What kind of security an instrument is. Decides how its tile is sized (ADR 0008)."""

    STOCK = "stock"
    ETF = "etf"
    FUND = "fund"


class InstrumentMatch(ParsellModel):
    """One result of a symbol search: enough to show it in a list and add it to a board."""

    instrument_id: InstrumentId
    ticker: str
    market_identifier_code: str
    name: str
    exchange_name: str
    instrument_type: InstrumentType
    currency_code: str


class InstrumentProfile(InstrumentMatch):
    """Descriptive data needed to place an instrument on the treemap.

    Changes slowly, so it is cached and refreshed daily rather than with every quote.
    """

    sector: str | None
    """Sector in Parsell's single cross-exchange taxonomy; ``None`` for ETFs and funds."""

    market_cap_usd: float | None
    """Market capitalization converted to US dollars, used only for tile area.
    ``None`` when unknown (ETFs, data gaps): the tile then takes the board's median size."""

    def as_match(self) -> InstrumentMatch:
        """Return only the search-result fields of this profile."""
        return InstrumentMatch(
            instrument_id=self.instrument_id,
            ticker=self.ticker,
            market_identifier_code=self.market_identifier_code,
            name=self.name,
            exchange_name=self.exchange_name,
            instrument_type=self.instrument_type,
            currency_code=self.currency_code,
        )
