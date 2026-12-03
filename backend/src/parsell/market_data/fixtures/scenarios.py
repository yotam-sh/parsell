"""Moments of the trading week that fixture mode can simulate.

Each scenario fixes which session US and Tel Aviv instruments are in, at a realistic time of
day, so the frontend and the cook visual loop can show every tile state on demand. Times are
winter times (New York UTC-5, Israel UTC+2).
"""

from enum import StrEnum

from parsell.market_data.quotes import TradingSession

US_MARKET_IDENTIFIER_CODES = frozenset({"XNAS", "XNYS", "ARCX"})
"""Nasdaq, NYSE and NYSE Arca: exchanges that share the US session calendar."""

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


_US_AND_TEL_AVIV_SESSIONS_BY_SCENARIO: dict[
    FixtureScenario, tuple[TradingSession, TradingSession]
] = {
    FixtureScenario.ISRAEL_MORNING: (TradingSession.OVERNIGHT, TradingSession.REGULAR),
    FixtureScenario.US_PRE_MARKET: (TradingSession.PRE_MARKET, TradingSession.REGULAR),
    FixtureScenario.US_REGULAR: (TradingSession.REGULAR, TradingSession.CLOSED),
    FixtureScenario.US_POST_MARKET: (TradingSession.POST_MARKET, TradingSession.CLOSED),
    FixtureScenario.WEEKEND: (TradingSession.CLOSED, TradingSession.CLOSED),
}


def session_in_scenario(scenario: FixtureScenario, market_identifier_code: str) -> TradingSession:
    """Return the session an instrument on ``market_identifier_code`` is in during ``scenario``.

    Raises:
        ValueError: for an exchange the fixtures do not cover.
    """
    us_session, tel_aviv_session = _US_AND_TEL_AVIV_SESSIONS_BY_SCENARIO[scenario]
    if market_identifier_code in US_MARKET_IDENTIFIER_CODES:
        return us_session
    if market_identifier_code == TEL_AVIV_MARKET_IDENTIFIER_CODE:
        return tel_aviv_session
    raise ValueError(f"Fixtures do not cover market {market_identifier_code!r}")
