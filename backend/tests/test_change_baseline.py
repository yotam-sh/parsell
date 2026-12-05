"""The shared change-% baseline rule, ``quote_after_trade``, at every edge.

Rule: docs/domain/market-sessions.md ("Change % and its baseline"). All instants fall in the
ordinary winter week of Monday 26 January 2026 (no holiday on either exchange), with the real
session calendar: US regular 09:30 to 16:00 New York, TASE regular 09:59 to 17:25 Israel
(Friday to 13:45).
"""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from parsell.market_data.change_baseline import quote_after_trade
from parsell.market_data.quotes import ChangeWindow, Freshness, Quote, TradingSession
from parsell.market_data.session_calendar import SessionCalendar, load_session_calendar

NEW_YORK = ZoneInfo("America/New_York")
ISRAEL = ZoneInfo("Asia/Jerusalem")

WEDNESDAY_CLOSE = datetime(2026, 1, 28, 16, 0, tzinfo=NEW_YORK)
FRIDAY_CLOSE = datetime(2026, 1, 30, 16, 0, tzinfo=NEW_YORK)


@pytest.fixture
def calendar() -> SessionCalendar:
    return load_session_calendar()


def new_york(day: int, hour: int, minute: int, second: int = 0, microsecond: int = 0) -> datetime:
    """An instant in New York in the week of 26 January 2026."""
    return datetime(2026, 1, day, hour, minute, second, microsecond, tzinfo=NEW_YORK)


def israel(day: int, hour: int, minute: int) -> datetime:
    """An instant in Israel in the week of 26 January 2026."""
    return datetime(2026, 1, day, hour, minute, tzinfo=ISRAEL)


def us_quote(**overrides: object) -> Quote:
    """A US quote from Wednesday's regular session: up 1% from a close of 100."""
    fields: dict[str, object] = {
        "instrument_id": "XNAS:AAPL",
        "last_price": 101.0,
        "currency_code": "USD",
        "baseline_close": 100.0,
        "change_window": ChangeWindow.REGULAR_SESSION,
        "regular_session_change_percent": 1.0,
        "session": TradingSession.REGULAR,
        "freshness": Freshness.REAL_TIME,
        "delay_minutes": 0,
        "priced_at": new_york(28, 15, 59, 58),
        "source_provider": "test",
    }
    fields.update(overrides)
    return Quote.model_validate(fields)


def tel_aviv_quote(**overrides: object) -> Quote:
    """A Tel Aviv quote from Wednesday's session, delayed 15 minutes: up 2% from 50."""
    fields: dict[str, object] = {
        "instrument_id": "XTAE:TEVA",
        "last_price": 51.0,
        "currency_code": "ILS",
        "baseline_close": 50.0,
        "change_window": ChangeWindow.REGULAR_SESSION,
        "regular_session_change_percent": 2.0,
        "session": TradingSession.REGULAR,
        "freshness": Freshness.DELAYED,
        "delay_minutes": 15,
        "priced_at": israel(28, 12, 0),
        "source_provider": "test",
    }
    fields.update(overrides)
    return Quote.model_validate(fields)


def test_regular_session_trade_measures_the_day_move(calendar: SessionCalendar) -> None:
    latest = us_quote(priced_at=new_york(28, 10, 0))
    traded_at = new_york(28, 10, 5)
    quote = quote_after_trade(latest, 102.0, traded_at, now=traded_at, session_calendar=calendar)
    assert quote.session is TradingSession.REGULAR
    assert quote.change_window is ChangeWindow.REGULAR_SESSION
    assert (quote.last_price, quote.baseline_close) == (102.0, 100.0)
    assert quote.change_percent == quote.regular_session_change_percent == 2.0
    assert quote.priced_at == traded_at


def test_trade_exactly_at_the_close_belongs_to_the_regular_session(
    calendar: SessionCalendar,
) -> None:
    """The closing print is the close itself, not the first after-hours trade, even though
    16:00 is already post-market."""
    quote = quote_after_trade(
        us_quote(), 101.5, WEDNESDAY_CLOSE, now=WEDNESDAY_CLOSE, session_calendar=calendar
    )
    assert quote.session is TradingSession.POST_MARKET
    assert quote.change_window is ChangeWindow.REGULAR_SESSION
    assert (quote.last_price, quote.baseline_close) == (101.5, 100.0)
    assert quote.regular_session_change_percent == 1.5


def test_first_after_hours_trade_switches_to_the_move_since_the_close(
    calendar: SessionCalendar,
) -> None:
    at_the_close = quote_after_trade(
        us_quote(), 101.5, WEDNESDAY_CLOSE, now=WEDNESDAY_CLOSE, session_calendar=calendar
    )
    traded_at = new_york(28, 16, 0, 0, 1)  # one microsecond after the close
    quote = quote_after_trade(
        at_the_close, 103.03, traded_at, now=traded_at, session_calendar=calendar
    )
    assert quote.session is TradingSession.POST_MARKET
    assert quote.change_window is ChangeWindow.SINCE_REGULAR_CLOSE
    assert (quote.last_price, quote.baseline_close) == (103.03, 101.5)
    assert quote.change_percent == pytest.approx(1.5074, abs=0.0001)
    # The tooltip keeps how the regular session ended.
    assert quote.regular_session_change_percent == 1.5
    assert quote.priced_at == traded_at


def test_trade_known_before_its_own_timestamp_is_judged_at_its_timestamp(
    calendar: SessionCalendar,
) -> None:
    """A server clock 0.2 s behind the venue: a trade stamped 0.1 s after the close arrives
    at a "now" 0.1 s before it. Judged at that "now", it would count toward the regular
    session, and every later after-hours trade would measure from the day before's close."""
    at_the_close = us_quote(
        last_price=101.5, regular_session_change_percent=1.5, priced_at=WEDNESDAY_CLOSE
    )
    traded_at = new_york(28, 16, 0, 0, 100_000)
    skewed_now = new_york(28, 15, 59, 59, 900_000)
    first_after_close = quote_after_trade(
        at_the_close, 101.6, traded_at, now=skewed_now, session_calendar=calendar
    )
    assert first_after_close.session is TradingSession.POST_MARKET
    assert first_after_close.change_window is ChangeWindow.SINCE_REGULAR_CLOSE
    assert first_after_close.baseline_close == 101.5
    half_past = new_york(28, 16, 30)
    later = quote_after_trade(
        first_after_close, 103.03, half_past, now=half_past, session_calendar=calendar
    )
    assert later.baseline_close == 101.5
    assert later.change_percent == pytest.approx(1.5074, abs=0.0001)


def test_first_after_hours_trade_without_a_closing_print_uses_the_last_regular_price(
    calendar: SessionCalendar,
) -> None:
    """Relabelling at 16:00 keeps the 15:59:58 price, which is the close as far as Parsell
    knows."""
    no_trade_since_close = us_quote(session=TradingSession.POST_MARKET)
    traded_at = new_york(28, 17, 0)
    quote = quote_after_trade(
        no_trade_since_close, 99.99, traded_at, now=traded_at, session_calendar=calendar
    )
    assert quote.change_window is ChangeWindow.SINCE_REGULAR_CLOSE
    assert quote.baseline_close == 101.0
    assert quote.regular_session_change_percent == 1.0


def after_hours_quote(**overrides: object) -> Quote:
    """Wednesday post-market: traded at 103 after a close of 101.5 (the session was +1.5%)."""
    fields: dict[str, object] = {
        "last_price": 103.0,
        "baseline_close": 101.5,
        "change_window": ChangeWindow.SINCE_REGULAR_CLOSE,
        "regular_session_change_percent": 1.5,
        "session": TradingSession.POST_MARKET,
        "priced_at": new_york(28, 17, 0),
    }
    fields.update(overrides)
    return us_quote(**fields)


@pytest.mark.parametrize(
    ("traded_at", "expected_session"),
    [
        (new_york(28, 19, 59), TradingSession.POST_MARKET),
        (new_york(28, 20, 0), TradingSession.OVERNIGHT),
        (new_york(29, 3, 0), TradingSession.OVERNIGHT),
        (new_york(29, 4, 0), TradingSession.PRE_MARKET),
        (new_york(29, 9, 29, 59), TradingSession.PRE_MARKET),
    ],
)
def test_later_extended_hours_trades_keep_the_close_as_baseline(
    calendar: SessionCalendar, traded_at: datetime, expected_session: TradingSession
) -> None:
    quote = quote_after_trade(
        after_hours_quote(), 102.0, traded_at, now=traded_at, session_calendar=calendar
    )
    assert quote.session is expected_session
    assert quote.change_window is ChangeWindow.SINCE_REGULAR_CLOSE
    assert (quote.last_price, quote.baseline_close) == (102.0, 101.5)
    assert quote.regular_session_change_percent == 1.5


def test_next_regular_sessions_first_trade_measures_from_the_close(
    calendar: SessionCalendar,
) -> None:
    pre_market = after_hours_quote(session=TradingSession.PRE_MARKET, priced_at=new_york(29, 9, 0))
    traded_at = new_york(29, 9, 30, 0, 500_000)
    quote = quote_after_trade(
        pre_market, 104.0, traded_at, now=traded_at, session_calendar=calendar
    )
    assert quote.session is TradingSession.REGULAR
    assert quote.change_window is ChangeWindow.REGULAR_SESSION
    assert (quote.last_price, quote.baseline_close) == (104.0, 101.5)
    assert quote.regular_session_change_percent == quote.change_percent


def test_next_regular_sessions_first_trade_after_no_extended_trade(
    calendar: SessionCalendar,
) -> None:
    """A quote with no trade since Wednesday's close still holds that close as its price."""
    no_trade_since_close = us_quote(
        last_price=101.5, session=TradingSession.PRE_MARKET, priced_at=WEDNESDAY_CLOSE
    )
    traded_at = new_york(29, 9, 31)
    quote = quote_after_trade(
        no_trade_since_close, 99.47, traded_at, now=traded_at, session_calendar=calendar
    )
    assert quote.change_window is ChangeWindow.REGULAR_SESSION
    assert (quote.last_price, quote.baseline_close) == (99.47, 101.5)
    assert quote.change_percent == pytest.approx(-2.0, abs=0.0001)


def test_pre_market_trade_that_arrives_after_the_open_counts_toward_the_day(
    calendar: SessionCalendar,
) -> None:
    """The market is regular by the time the trade is known, so the quote cannot measure
    "since the close" (the model rejects that in the regular session)."""
    no_trade_since_close = us_quote(
        last_price=101.5, session=TradingSession.PRE_MARKET, priced_at=WEDNESDAY_CLOSE
    )
    quote = quote_after_trade(
        no_trade_since_close,
        102.0,
        new_york(29, 9, 29, 59, 900_000),
        now=new_york(29, 9, 30, 0, 200_000),
        session_calendar=calendar,
    )
    assert quote.session is TradingSession.REGULAR
    assert quote.change_window is ChangeWindow.REGULAR_SESSION
    assert quote.baseline_close == 101.5


def test_after_hours_trade_known_once_the_market_closes_shows_the_last_regular_session(
    calendar: SessionCalendar,
) -> None:
    """Friday 20:00 starts the weekend: a closed market shows the last regular session's
    move, so a post-market trade that arrives a moment later cannot switch the window."""
    friday_post_market = after_hours_quote(priced_at=new_york(30, 19, 0))
    quote = quote_after_trade(
        friday_post_market,
        103.5,
        new_york(30, 19, 59, 59, 900_000),
        now=new_york(30, 20, 0, 0, 100_000),
        session_calendar=calendar,
    )
    assert quote.session is TradingSession.CLOSED
    assert quote.change_window is ChangeWindow.REGULAR_SESSION
    assert quote.last_price == 101.5
    assert quote.baseline_close == pytest.approx(100.0)
    assert quote.change_percent == pytest.approx(1.5, abs=0.0001)
    assert quote.priced_at == FRIDAY_CLOSE


def test_trade_older_than_the_latest_price_is_ignored(calendar: SessionCalendar) -> None:
    latest = us_quote(priced_at=new_york(28, 10, 0))
    quote = quote_after_trade(
        latest, 90.0, new_york(28, 9, 59), now=new_york(28, 10, 1), session_calendar=calendar
    )
    assert quote is latest


def test_trade_at_the_same_instant_as_the_latest_price_is_applied(
    calendar: SessionCalendar,
) -> None:
    latest = us_quote(priced_at=new_york(28, 10, 0))
    quote = quote_after_trade(
        latest, 100.5, latest.priced_at, now=new_york(28, 10, 0, 1), session_calendar=calendar
    )
    assert quote.last_price == 100.5


def test_trade_from_before_todays_session_cannot_change_it(calendar: SessionCalendar) -> None:
    latest = us_quote(priced_at=new_york(28, 14, 0))
    quote = quote_after_trade(
        latest, 90.0, new_york(28, 15, 0), now=new_york(29, 10, 0), session_calendar=calendar
    )
    assert quote is latest


@pytest.mark.parametrize(
    ("traded_at", "now", "expected_session"),
    [
        (israel(28, 12, 0), israel(28, 12, 15), TradingSession.REGULAR),
        # The closing auction's print, at the close instant.
        (israel(28, 17, 25), israel(28, 17, 40), TradingSession.CLOSED),
        # A late trade from the session, known only after the close (15 minutes' delay).
        (israel(28, 17, 24), israel(28, 17, 39), TradingSession.CLOSED),
        # A Friday trade, whose session ends at 13:45.
        (israel(30, 13, 44), israel(30, 13, 59), TradingSession.CLOSED),
    ],
)
def test_tel_aviv_trades_always_measure_a_regular_session(
    calendar: SessionCalendar,
    traded_at: datetime,
    now: datetime,
    expected_session: TradingSession,
) -> None:
    """TASE has no extended hours, so its quotes never measure "since the close"."""
    latest = tel_aviv_quote(priced_at=traded_at - timedelta(minutes=5))
    quote = quote_after_trade(latest, 51.5, traded_at, now=now, session_calendar=calendar)
    assert quote.session is expected_session
    assert quote.change_window is ChangeWindow.REGULAR_SESSION
    assert (quote.last_price, quote.baseline_close) == (51.5, 50.0)
    assert quote.change_percent == quote.regular_session_change_percent == 3.0


def test_tel_aviv_print_after_the_closing_auction_does_not_change_the_close(
    calendar: SessionCalendar,
) -> None:
    """17:25 to 17:30 is TASE's end-of-trading phase, labelled closed (market-sessions.md);
    the closing price is already set."""
    closing_print = tel_aviv_quote(session=TradingSession.CLOSED, priced_at=israel(28, 17, 25))
    quote = quote_after_trade(
        closing_print,
        52.0,
        israel(28, 17, 27),
        now=israel(28, 17, 42),
        session_calendar=calendar,
    )
    assert quote.change_window is ChangeWindow.REGULAR_SESSION
    assert (quote.last_price, quote.baseline_close) == (51.0, 50.0)
    assert quote.priced_at == closing_print.priced_at


def test_tel_aviv_next_sessions_first_trade_measures_from_the_previous_close(
    calendar: SessionCalendar,
) -> None:
    closed = tel_aviv_quote(session=TradingSession.CLOSED, priced_at=israel(28, 17, 25))
    traded_at = israel(29, 10, 0)
    quote = quote_after_trade(
        closed, 50.49, traded_at, now=israel(29, 10, 15), session_calendar=calendar
    )
    assert quote.session is TradingSession.REGULAR
    assert quote.change_window is ChangeWindow.REGULAR_SESSION
    assert (quote.last_price, quote.baseline_close) == (50.49, 51.0)
