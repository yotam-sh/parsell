"""The normalized quote: a price plus when it was set and how fresh it is.

Every quote states its trading session and freshness, because the UI must never present
delayed or end-of-day data as live (CLAUDE.md, docs/domain/market-sessions.md).

Prices are ``float``: Parsell only displays prices and percentages and never does money
arithmetic (no trading, no accounting), so binary floating point is precise enough and keeps
the JSON contract simple for the frontend.
"""

from enum import StrEnum
from typing import Self

from pydantic import AwareDatetime, Field, computed_field, model_validator

from parsell.market_data.instruments import InstrumentId
from parsell.models import ParsellModel


class TradingSession(StrEnum):
    """The session the instrument's market is in now, when the quote is served.

    Not the session the latest price came from: at 03:00 New York a US quote says
    ``OVERNIGHT`` even if its price was set at 16:00, and ``priced_at`` shows how old that
    price is (decided 2026-12-04, docs/domain/market-sessions.md). So a quote can change
    only its session when a boundary passes without a trade. The session calendar
    (``parsell.market_data.session_calendar``) decides which session applies.
    """

    PRE_MARKET = "pre_market"
    REGULAR = "regular"
    POST_MARKET = "post_market"
    OVERNIGHT = "overnight"
    CLOSED = "closed"


EXTENDED_HOURS_SESSIONS = frozenset(
    {TradingSession.PRE_MARKET, TradingSession.POST_MARKET, TradingSession.OVERNIGHT}
)
"""Sessions outside regular hours in which the instrument still trades (tiles are dimmed
and show a session icon, ADR 0008)."""


class Freshness(StrEnum):
    """How old a price is by design of its source (not whether it is stale right now)."""

    REAL_TIME = "real_time"
    DELAYED = "delayed"
    END_OF_DAY = "end_of_day"


def percent_change(from_price: float, to_price: float) -> float:
    """Percentage change from ``from_price`` to ``to_price``, rounded to 4 decimals."""
    return round((to_price - from_price) / from_price * 100, 4)


class Quote(ParsellModel):
    """The latest known price of one instrument, with its session and freshness."""

    instrument_id: InstrumentId
    last_price: float = Field(gt=0)
    """Latest price in major currency units (Tel Aviv agorot are converted to shekels)."""

    currency_code: str = Field(pattern=r"^[A-Z]{3}$")
    """ISO 4217 currency of ``last_price`` and ``baseline_close``."""

    baseline_close: float = Field(gt=0)
    """The close that ``change_percent`` is measured from; chosen per session as defined
    in docs/domain/market-sessions.md."""

    regular_session_change_percent: float
    """Move of the current or most recent regular session, shown in tooltips next to an
    extended-hours move."""

    session: TradingSession
    freshness: Freshness
    delay_minutes: int = Field(ge=0)
    """Designed delay of the source: 0 when real-time, the source's delay when delayed."""

    priced_at: AwareDatetime
    """When the price was set at the venue (timezone-aware)."""

    source_provider: str
    """Name of the provider adapter that produced the quote, for transparency."""

    @computed_field
    @property
    def change_percent(self) -> float:
        """Move from ``baseline_close`` to ``last_price``: the value that colors the tile."""
        return percent_change(self.baseline_close, self.last_price)

    @model_validator(mode="after")
    def _delay_matches_freshness(self) -> Self:
        """Reject quotes whose delay contradicts their freshness label."""
        if self.freshness is Freshness.REAL_TIME and self.delay_minutes != 0:
            raise ValueError("A real-time quote cannot have a delay.")
        if self.freshness is Freshness.DELAYED and self.delay_minutes == 0:
            raise ValueError("A delayed quote must state its delay in minutes.")
        return self
