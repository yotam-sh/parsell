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


class ChangeWindow(StrEnum):
    """What span of trading ``change_percent`` measures, so the UI can word the move.

    - ``regular_session``: a regular session's move. During that session it is the current
      one (from the close before it to the latest price); otherwise it is the most recent
      one, either because the market is closed or because the instrument has not traded
      since that session's close during pre-market, post-market or overnight hours. In
      extended hours this value therefore means "no trade since the close", which is
      normal for thinly traded stocks and is not a sign of stale data. ``baseline_close``
      is the close before that session.
    - ``since_regular_close``: the move since the most recent regular close, from trades
      after it. Only during pre-market, post-market or overnight sessions;
      ``baseline_close`` is that close.

    The rule is in docs/domain/market-sessions.md ("Change % and its baseline").
    """

    REGULAR_SESSION = "regular_session"
    SINCE_REGULAR_CLOSE = "since_regular_close"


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
    """The close that ``change_percent`` is measured from; ``change_window`` says which
    one (rules in docs/domain/market-sessions.md)."""

    change_window: ChangeWindow
    """What ``change_percent`` measures: a regular session's move, or the move since the
    most recent regular close (extended hours only). Word the change from this field;
    ``regular_session`` during extended hours means the instrument has not traded since
    the close, which is not staleness."""

    regular_session_change_percent: float
    """Move of the current or most recent regular session, shown in tooltips next to an
    extended-hours move. Equals ``change_percent`` when ``change_window`` is
    ``regular_session``."""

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

    @model_validator(mode="after")
    def _change_window_matches_session(self) -> Self:
        """Reject a move since the close outside extended hours.

        In the regular session the tile shows the day's move, and in a closed market the
        last regular session's move (market-sessions.md), so ``since_regular_close`` there
        would mislabel what the color means.
        """
        if (
            self.change_window is ChangeWindow.SINCE_REGULAR_CLOSE
            and self.session not in EXTENDED_HOURS_SESSIONS
        ):
            raise ValueError(
                "A quote can measure its change since the regular close only during "
                f"pre-market, post-market or overnight hours, not in session {self.session}."
            )
        return self
