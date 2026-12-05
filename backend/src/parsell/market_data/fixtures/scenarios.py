"""Moments of the trading week that fixture mode can simulate.

Each scenario is one fixed instant in an ordinary winter week (New York UTC-5, Israel UTC+2;
the week of Monday 26 January 2026, with no holiday on either exchange). The session every
instrument is in comes from the real session calendar at that instant, so fixture mode and
live mode share one source of truth and the calendar is exercised end to end. The table these
instants must reproduce is in docs/api/contract.md ("Fixture mode").

Sessions and price ages come from the instant: a price set in the current session is
stamped with the current time, so it never looks stale, while a closed market's price, or an
extended-hours price with no trade since the close, is as old as the most recent regular close
is at the scenario's instant (see the fixture gateway).
"""

from datetime import UTC, datetime
from enum import StrEnum

TEL_AVIV_MARKET_IDENTIFIER_CODE = "XTAE"


class FixtureScenario(StrEnum):
    """A simulated moment, named for what is happening in the markets."""

    ISRAEL_MORNING = "israel_morning"
    """10:00 Israel, 03:00 New York: Tel Aviv open, US in the overnight session."""

    US_PRE_MARKET = "us_pre_market"
    """14:00 Israel, 07:00 New York: Tel Aviv open, US in pre-market."""

    US_REGULAR = "us_regular"
    """18:00 Israel, 11:00 New York: US regular session, Tel Aviv closed for the day."""

    US_POST_MARKET = "us_post_market"
    """00:00 Israel, 17:00 New York: US after-hours, Tel Aviv closed."""

    WEEKEND = "weekend"
    """Saturday: every market closed."""


_INSTANT_BY_SCENARIO: dict[FixtureScenario, datetime] = {
    # Wednesday 28 January 2026.
    FixtureScenario.ISRAEL_MORNING: datetime(2026, 1, 28, 8, 0, tzinfo=UTC),
    FixtureScenario.US_PRE_MARKET: datetime(2026, 1, 28, 12, 0, tzinfo=UTC),
    FixtureScenario.US_REGULAR: datetime(2026, 1, 28, 16, 0, tzinfo=UTC),
    # 17:00 on Wednesday in New York is already Thursday 29 January in Israel.
    FixtureScenario.US_POST_MARKET: datetime(2026, 1, 28, 22, 0, tzinfo=UTC),
    # Saturday 31 January 2026, noon in Israel.
    FixtureScenario.WEEKEND: datetime(2026, 1, 31, 10, 0, tzinfo=UTC),
}


def instant_of_scenario(scenario: FixtureScenario) -> datetime:
    """Return the fixed UTC instant that ``scenario`` simulates."""
    return _INSTANT_BY_SCENARIO[scenario]
