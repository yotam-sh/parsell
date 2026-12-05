"""The session calendar against the rules in docs/domain/market-sessions.md.

Each boundary is tested on both sides (the minute before and the minute it starts). Dates are
real: an ordinary week in December 2026, the 2026 Christmas and Thanksgiving early closes,
Martin Luther King Jr. Day 2027, both 2026 daylight-saving changes in each country, TASE
holidays and interim days, and TASE's switch to Monday-to-Friday trading in January 2026.
"""

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

import pytest

from parsell.market_data.quotes import TradingSession
from parsell.market_data.session_calendar import (
    CalendarCoverageError,
    SessionCalendar,
    SessionCalendarError,
    SessionChange,
    UnknownMarketError,
    load_session_calendar,
)
from parsell.market_data.session_calendar_data import ONE_DAY, parse_session_calendar_data
from tests.support import SMALL_CALENDAR_TOML

NEW_YORK = ZoneInfo("America/New_York")
ISRAEL = ZoneInfo("Asia/Jerusalem")

OVERNIGHT = TradingSession.OVERNIGHT
PRE_MARKET = TradingSession.PRE_MARKET
REGULAR = TradingSession.REGULAR
POST_MARKET = TradingSession.POST_MARKET
CLOSED = TradingSession.CLOSED


def new_york(year: int, month: int, day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=NEW_YORK)


def israel(year: int, month: int, day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=ISRAEL)


def utc(year: int, month: int, day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=UTC)


@pytest.fixture(scope="module")
def calendar() -> SessionCalendar:
    return load_session_calendar()


def us_session_at(calendar: SessionCalendar, moment: datetime) -> TradingSession:
    return calendar.active_session_for("XNYS", moment)


def tel_aviv_session_at(calendar: SessionCalendar, moment: datetime) -> TradingSession:
    return calendar.active_session_for("XTAE", moment)


# --- United States: an ordinary week -------------------------------------------------------


@pytest.mark.parametrize(
    ("moment", "expected_session"),
    [
        # Tuesday 8 December 2026. The overnight session began on Monday at 20:00.
        (new_york(2026, 12, 8, 3, 59), OVERNIGHT),
        (new_york(2026, 12, 8, 4, 0), PRE_MARKET),
        (new_york(2026, 12, 8, 9, 29), PRE_MARKET),
        (new_york(2026, 12, 8, 9, 30), REGULAR),
        (new_york(2026, 12, 8, 15, 59), REGULAR),
        (new_york(2026, 12, 8, 16, 0), POST_MARKET),
        (new_york(2026, 12, 8, 19, 59), POST_MARKET),
        (new_york(2026, 12, 8, 20, 0), OVERNIGHT),
        # The exchanges pause from 20:00 to 21:00; the ATSs trade through it.
        (new_york(2026, 12, 8, 20, 30), OVERNIGHT),
        (new_york(2026, 12, 8, 23, 59), OVERNIGHT),
        (new_york(2026, 12, 9, 0, 0), OVERNIGHT),
    ],
)
def test_us_weekday_sessions_change_at_each_boundary(
    calendar: SessionCalendar, moment: datetime, expected_session: TradingSession
) -> None:
    assert us_session_at(calendar, moment) is expected_session


@pytest.mark.parametrize(
    ("moment", "expected_session"),
    [
        # Friday 11 December 2026: no overnight session, because Saturday does not trade.
        (new_york(2026, 12, 11, 19, 59), POST_MARKET),
        (new_york(2026, 12, 11, 20, 0), CLOSED),
        (new_york(2026, 12, 12, 3, 0), CLOSED),
        (new_york(2026, 12, 12, 12, 0), CLOSED),
        # Sunday 13 December: Monday's overnight session starts at 20:00.
        (new_york(2026, 12, 13, 19, 59), CLOSED),
        (new_york(2026, 12, 13, 20, 0), OVERNIGHT),
        (new_york(2026, 12, 14, 3, 59), OVERNIGHT),
        (new_york(2026, 12, 14, 4, 0), PRE_MARKET),
    ],
)
def test_us_weekend_has_no_friday_overnight_and_a_sunday_overnight(
    calendar: SessionCalendar, moment: datetime, expected_session: TradingSession
) -> None:
    assert us_session_at(calendar, moment) is expected_session


@pytest.mark.parametrize(
    "market_identifier_code", ["XNYS", "XNAS", "ARCX", "XASE", "BATS", "IEXG", "TXSE"]
)
def test_every_us_exchange_follows_one_schedule(
    calendar: SessionCalendar, market_identifier_code: str
) -> None:
    sessions = [
        calendar.active_session_for(market_identifier_code, new_york(2026, 12, 8, hour, 0))
        for hour in (3, 7, 11, 17)
    ]
    assert sessions == [OVERNIGHT, PRE_MARKET, REGULAR, POST_MARKET]


# --- United States: holidays and early closes ----------------------------------------------


@pytest.mark.parametrize(
    ("moment", "expected_session"),
    [
        # Wednesday 23 December 2026: Christmas Eve trades, so its overnight session runs.
        (new_york(2026, 12, 23, 20, 0), OVERNIGHT),
        # Thursday 24 December: early close at 13:00, late session until 17:00.
        (new_york(2026, 12, 24, 3, 59), OVERNIGHT),
        (new_york(2026, 12, 24, 4, 0), PRE_MARKET),
        (new_york(2026, 12, 24, 9, 30), REGULAR),
        (new_york(2026, 12, 24, 12, 59), REGULAR),
        (new_york(2026, 12, 24, 13, 0), POST_MARKET),
        (new_york(2026, 12, 24, 16, 59), POST_MARKET),
        (new_york(2026, 12, 24, 17, 0), CLOSED),
        # No overnight on Christmas Eve night: Christmas Day does not trade.
        (new_york(2026, 12, 24, 20, 0), CLOSED),
        # Friday 25 December: closed all day, no pre-market or post-market.
        (new_york(2026, 12, 25, 5, 0), CLOSED),
        (new_york(2026, 12, 25, 11, 0), CLOSED),
        (new_york(2026, 12, 25, 17, 0), CLOSED),
        (new_york(2026, 12, 25, 21, 0), CLOSED),
        # Overnight resumes on Sunday 27 December at 20:00.
        (new_york(2026, 12, 27, 19, 59), CLOSED),
        (new_york(2026, 12, 27, 20, 0), OVERNIGHT),
    ],
)
def test_us_christmas_2026_early_close_and_holiday(
    calendar: SessionCalendar, moment: datetime, expected_session: TradingSession
) -> None:
    assert us_session_at(calendar, moment) is expected_session


@pytest.mark.parametrize(
    ("moment", "expected_session"),
    [
        # Friday 15 January 2027 ends as usual: Saturday does not trade.
        (new_york(2027, 1, 15, 19, 59), POST_MARKET),
        (new_york(2027, 1, 15, 20, 0), CLOSED),
        # No overnight on Sunday 17 January: Monday is Martin Luther King Jr. Day.
        (new_york(2027, 1, 17, 20, 0), CLOSED),
        (new_york(2027, 1, 18, 3, 0), CLOSED),
        (new_york(2027, 1, 18, 4, 0), CLOSED),
        (new_york(2027, 1, 18, 9, 30), CLOSED),
        (new_york(2027, 1, 18, 16, 0), CLOSED),
        # Overnight runs on the evening of the holiday, because Tuesday trades.
        (new_york(2027, 1, 18, 19, 59), CLOSED),
        (new_york(2027, 1, 18, 20, 0), OVERNIGHT),
        (new_york(2027, 1, 19, 4, 0), PRE_MARKET),
    ],
)
def test_us_martin_luther_king_day_2027(
    calendar: SessionCalendar, moment: datetime, expected_session: TradingSession
) -> None:
    assert us_session_at(calendar, moment) is expected_session


@pytest.mark.parametrize(
    ("moment", "expected_session"),
    [
        # Wednesday 25 November 2026: Thanksgiving follows, so no overnight session.
        (new_york(2026, 11, 25, 19, 59), POST_MARKET),
        (new_york(2026, 11, 25, 20, 0), CLOSED),
        (new_york(2026, 11, 26, 12, 0), CLOSED),
        # Thanksgiving evening: the next day trades (early close), so its overnight runs.
        (new_york(2026, 11, 26, 20, 0), OVERNIGHT),
        (new_york(2026, 11, 27, 12, 59), REGULAR),
        (new_york(2026, 11, 27, 13, 0), POST_MARKET),
        (new_york(2026, 11, 27, 17, 0), CLOSED),
        (new_york(2026, 11, 27, 20, 0), CLOSED),
    ],
)
def test_us_thanksgiving_2026_and_the_early_close_after_it(
    calendar: SessionCalendar, moment: datetime, expected_session: TradingSession
) -> None:
    assert us_session_at(calendar, moment) is expected_session


def test_early_close_followed_by_a_trading_day_is_closed_until_the_overnight_starts() -> None:
    """Every real early close precedes a non-trading day, so a made-up midweek one tests the
    rule: closed from 17:00 until the next day's overnight session starts at 20:00."""
    calendar = SessionCalendar(parse_session_calendar_data(SMALL_CALENDAR_TOML))
    sessions = {
        hour_and_minute: calendar.active_session_for(
            "XTST", new_york(2026, 12, 9, *hour_and_minute)
        )
        for hour_and_minute in [(12, 59), (13, 0), (16, 59), (17, 0), (19, 59), (20, 0)]
    }
    assert sessions == {
        (12, 59): REGULAR,
        (13, 0): POST_MARKET,
        (16, 59): POST_MARKET,
        (17, 0): CLOSED,
        (19, 59): CLOSED,
        (20, 0): OVERNIGHT,
    }
    assert calendar.next_session_change_after("XTST", new_york(2026, 12, 9, 17, 0)) == (
        SessionChange(changes_at=new_york(2026, 12, 9, 20, 0), session=OVERNIGHT)
    )


# --- Tel Aviv --------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("moment", "expected_session"),
    [
        # Tuesday 8 December 2026.
        (israel(2026, 12, 8, 9, 58), CLOSED),
        (israel(2026, 12, 8, 9, 59), REGULAR),
        (israel(2026, 12, 8, 17, 24), REGULAR),
        (israel(2026, 12, 8, 17, 25), CLOSED),
        # Friday 11 December 2026: shorter day.
        (israel(2026, 12, 11, 9, 58), CLOSED),
        (israel(2026, 12, 11, 9, 59), REGULAR),
        (israel(2026, 12, 11, 13, 44), REGULAR),
        (israel(2026, 12, 11, 13, 45), CLOSED),
        # Weekend.
        (israel(2026, 12, 12, 12, 0), CLOSED),
        (israel(2026, 12, 13, 12, 0), CLOSED),
    ],
)
def test_tel_aviv_trading_hours_monday_to_friday(
    calendar: SessionCalendar, moment: datetime, expected_session: TradingSession
) -> None:
    assert tel_aviv_session_at(calendar, moment) is expected_session


@pytest.mark.parametrize(
    ("moment", "expected_session"),
    [
        (israel(2026, 9, 21, 12, 0), CLOSED),  # Yom Kippur, a Monday
        (israel(2026, 9, 18, 11, 0), CLOSED),  # Friday before Yom Kippur Eve on a Sunday
        (israel(2026, 10, 27, 12, 0), CLOSED),  # Knesset Election Day
        (israel(2026, 4, 1, 12, 0), CLOSED),  # Passover Eve: TASE closes, it does not shorten
        # Interim day of Passover: closes at 14:25.
        (israel(2026, 4, 6, 14, 24), REGULAR),
        (israel(2026, 4, 6, 14, 25), CLOSED),
        # An interim day that falls on a Friday keeps Friday hours.
        (israel(2026, 4, 3, 13, 44), REGULAR),
        (israel(2026, 4, 3, 13, 45), CLOSED),
    ],
)
def test_tel_aviv_holidays_and_interim_days(
    calendar: SessionCalendar, moment: datetime, expected_session: TradingSession
) -> None:
    assert tel_aviv_session_at(calendar, moment) is expected_session


@pytest.mark.parametrize(
    ("moment", "expected_session"),
    [
        # Before the switch: Sunday to Thursday, with a shorter Sunday.
        (israel(2025, 12, 21, 12, 0), REGULAR),
        (israel(2025, 12, 28, 15, 49), REGULAR),  # the last Sunday session
        (israel(2025, 12, 28, 15, 50), CLOSED),
        (israel(2026, 1, 1, 17, 24), REGULAR),  # Thursday
        (israel(2026, 1, 2, 12, 0), CLOSED),  # Friday, still under the old week
        # From Sunday 4 January 2026: Monday to Friday.
        (israel(2026, 1, 4, 12, 0), CLOSED),
        (israel(2026, 1, 5, 9, 58), CLOSED),
        (israel(2026, 1, 5, 9, 59), REGULAR),
        (israel(2026, 1, 9, 13, 44), REGULAR),  # the first Friday session
        (israel(2026, 1, 11, 12, 0), CLOSED),  # Sunday
    ],
)
def test_tel_aviv_switch_to_monday_to_friday_in_january_2026(
    calendar: SessionCalendar, moment: datetime, expected_session: TradingSession
) -> None:
    assert tel_aviv_session_at(calendar, moment) is expected_session


# --- Daylight saving time ---------------------------------------------------------------------


@pytest.mark.parametrize(
    ("moment", "expected_us_session", "expected_tel_aviv_session"),
    [
        # Winter, both on standard time: the US opens at 14:30 UTC, after TASE has closed.
        (utc(2026, 3, 6, 14, 29), PRE_MARKET, CLOSED),
        (utc(2026, 3, 6, 14, 30), REGULAR, CLOSED),
        # New York moves to UTC-4 on Sunday 8 March; its overnight starts at 00:00 UTC.
        (utc(2026, 3, 8, 23, 59), CLOSED, CLOSED),
        (utc(2026, 3, 9, 0, 0), OVERNIGHT, CLOSED),
        # Israel is still on UTC+2 until Friday 27 March: for three weeks the US opens
        # (13:30 UTC) at 15:30 in Israel, while TASE is still trading.
        (utc(2026, 3, 9, 13, 29), PRE_MARKET, REGULAR),
        (utc(2026, 3, 9, 13, 30), REGULAR, REGULAR),
        # TASE opens at 09:59 UTC+2 (03:59 in New York, still overnight there)...
        (utc(2026, 3, 26, 7, 58), OVERNIGHT, CLOSED),
        (utc(2026, 3, 26, 7, 59), OVERNIGHT, REGULAR),
        # ...and closes at 17:25 UTC+2.
        (utc(2026, 3, 26, 15, 24), REGULAR, REGULAR),
        (utc(2026, 3, 26, 15, 25), REGULAR, CLOSED),
        # Israel moves to UTC+3 at 02:00 on Friday 27 March, a trading day.
        (utc(2026, 3, 27, 6, 58), OVERNIGHT, CLOSED),
        (utc(2026, 3, 27, 6, 59), OVERNIGHT, REGULAR),
        (utc(2026, 3, 27, 10, 44), PRE_MARKET, REGULAR),
        (utc(2026, 3, 27, 10, 45), PRE_MARKET, CLOSED),
        # Israel returns to UTC+2 on Sunday 25 October, New York to UTC-5 on Sunday 1 November.
        (utc(2026, 10, 23, 6, 59), OVERNIGHT, REGULAR),  # Friday, UTC+3: opens 06:59 UTC
        (utc(2026, 10, 26, 6, 59), OVERNIGHT, CLOSED),  # Monday, UTC+2: opens 07:59 UTC
        (utc(2026, 10, 26, 7, 59), OVERNIGHT, REGULAR),
        (utc(2026, 10, 30, 13, 30), REGULAR, CLOSED),  # Friday, New York UTC-4
        (utc(2026, 11, 2, 0, 59), CLOSED, CLOSED),  # Sunday 1 November 19:59, UTC-5
        (utc(2026, 11, 2, 1, 0), OVERNIGHT, CLOSED),
        (utc(2026, 11, 2, 14, 29), PRE_MARKET, REGULAR),
        (utc(2026, 11, 2, 14, 30), REGULAR, REGULAR),
    ],
)
def test_daylight_saving_changes_in_both_countries(
    calendar: SessionCalendar,
    moment: datetime,
    expected_us_session: TradingSession,
    expected_tel_aviv_session: TradingSession,
) -> None:
    assert us_session_at(calendar, moment) is expected_us_session
    assert tel_aviv_session_at(calendar, moment) is expected_tel_aviv_session


# --- Most recent regular close ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("market_identifier_code", "moment", "expected_close"),
    [
        # During the regular session, the previous day's close.
        ("XNAS", new_york(2026, 12, 8, 11, 0), new_york(2026, 12, 7, 16, 0)),
        ("XNAS", new_york(2026, 12, 8, 15, 59), new_york(2026, 12, 7, 16, 0)),
        # At or before: at 16:00 exactly, today's close has happened.
        ("XNAS", new_york(2026, 12, 8, 16, 0), new_york(2026, 12, 8, 16, 0)),
        ("XNAS", new_york(2026, 12, 8, 23, 0), new_york(2026, 12, 8, 16, 0)),
        # Weekend and Monday's overnight: Friday's close.
        ("XNAS", new_york(2026, 12, 12, 12, 0), new_york(2026, 12, 11, 16, 0)),
        ("XNAS", new_york(2026, 12, 14, 3, 0), new_york(2026, 12, 11, 16, 0)),
        # After Christmas: the early close of Thursday 24 December.
        ("XNAS", new_york(2026, 12, 28, 7, 0), new_york(2026, 12, 24, 13, 0)),
        # After Martin Luther King Jr. Day: Friday's close.
        ("XNYS", new_york(2027, 1, 19, 8, 0), new_york(2027, 1, 15, 16, 0)),
        # Tel Aviv: Monday morning gives Friday's 13:45 close.
        ("XTAE", israel(2026, 12, 14, 9, 0), israel(2026, 12, 11, 13, 45)),
        # Around Yom Kippur (Friday 18 and Monday 21 September closed): Thursday's close.
        ("XTAE", israel(2026, 9, 22, 9, 0), israel(2026, 9, 17, 17, 25)),
    ],
)
def test_most_recent_regular_close(
    calendar: SessionCalendar,
    market_identifier_code: str,
    moment: datetime,
    expected_close: datetime,
) -> None:
    close = calendar.most_recent_regular_close(market_identifier_code, moment)
    assert close == expected_close
    assert close.tzinfo is UTC


def test_most_recent_regular_close_before_the_data_starts_raises(
    calendar: SessionCalendar,
) -> None:
    # 1 January 2026 is a holiday, and 31 December 2025 is before the US data starts.
    with pytest.raises(CalendarCoverageError, match="2025-12-31"):
        calendar.most_recent_regular_close("XNYS", new_york(2026, 1, 2, 8, 0))


# --- Next session change ---------------------------------------------------------------------


@pytest.mark.parametrize(
    ("market_identifier_code", "moment", "expected_change"),
    [
        ("XNYS", new_york(2026, 12, 8, 11, 0), (new_york(2026, 12, 8, 16, 0), POST_MARKET)),
        # Strictly after: at a boundary, the next one is returned.
        ("XNYS", new_york(2026, 12, 8, 16, 0), (new_york(2026, 12, 8, 20, 0), OVERNIGHT)),
        ("XNYS", new_york(2026, 12, 8, 21, 0), (new_york(2026, 12, 9, 4, 0), PRE_MARKET)),
        # Friday evening: the market closes, then reopens with Monday's overnight on Sunday.
        ("XNYS", new_york(2026, 12, 11, 19, 0), (new_york(2026, 12, 11, 20, 0), CLOSED)),
        ("XNYS", new_york(2026, 12, 11, 21, 0), (new_york(2026, 12, 13, 20, 0), OVERNIGHT)),
        # Christmas: close at 17:00 on Christmas Eve, reopen Sunday 27 December at 20:00.
        ("XNYS", new_york(2026, 12, 24, 14, 0), (new_york(2026, 12, 24, 17, 0), CLOSED)),
        ("XNYS", new_york(2026, 12, 24, 18, 0), (new_york(2026, 12, 27, 20, 0), OVERNIGHT)),
        # Martin Luther King Jr. weekend: no Sunday overnight; it starts on Monday evening.
        ("XNYS", new_york(2027, 1, 16, 12, 0), (new_york(2027, 1, 18, 20, 0), OVERNIGHT)),
        # Tel Aviv.
        ("XTAE", israel(2026, 12, 10, 18, 0), (israel(2026, 12, 11, 9, 59), REGULAR)),
        ("XTAE", israel(2026, 12, 11, 13, 0), (israel(2026, 12, 11, 13, 45), CLOSED)),
        ("XTAE", israel(2026, 12, 11, 14, 0), (israel(2026, 12, 14, 9, 59), REGULAR)),
        # Around Yom Kippur: Thursday evening to Tuesday morning.
        ("XTAE", israel(2026, 9, 17, 18, 0), (israel(2026, 9, 22, 9, 59), REGULAR)),
        # Across the switch: the last Sunday session was 28 December 2025, the first Monday
        # to Friday week starts on 5 January 2026 (1 January is a Thursday, after hours).
        ("XTAE", israel(2025, 12, 25, 18, 0), (israel(2025, 12, 28, 9, 59), REGULAR)),
        ("XTAE", israel(2026, 1, 1, 18, 0), (israel(2026, 1, 5, 9, 59), REGULAR)),
        # A Passover interim day closes at 14:25.
        ("XTAE", israel(2026, 4, 6, 12, 0), (israel(2026, 4, 6, 14, 25), CLOSED)),
        # The first covered day (Saturday 1 November 2025) needs no earlier data.
        ("XTAE", israel(2025, 11, 1, 12, 0), (israel(2025, 11, 2, 9, 59), REGULAR)),
    ],
)
def test_next_session_change_after(
    calendar: SessionCalendar,
    market_identifier_code: str,
    moment: datetime,
    expected_change: tuple[datetime, TradingSession],
) -> None:
    change = calendar.next_session_change_after(market_identifier_code, moment)
    expected_instant, expected_session = expected_change
    assert change == SessionChange(changes_at=expected_instant, session=expected_session)
    assert change.changes_at.tzinfo is UTC


# --- Coverage and errors ---------------------------------------------------------------------


def test_every_answer_depending_on_a_day_outside_the_data_raises(
    calendar: SessionCalendar,
) -> None:
    # The US data ends on Sunday 31 December 2028. That morning needs no later data...
    assert us_session_at(calendar, new_york(2028, 12, 31, 10, 0)) is CLOSED
    # ...but from 20:00 an overnight session for Monday 1 January 2029 could start.
    with pytest.raises(CalendarCoverageError, match="2029-01-01"):
        us_session_at(calendar, new_york(2028, 12, 31, 20, 0))
    with pytest.raises(CalendarCoverageError):
        calendar.next_session_change_after("XNYS", new_york(2028, 12, 29, 21, 0))
    with pytest.raises(CalendarCoverageError):
        calendar.most_recent_regular_close("XNYS", new_york(2029, 1, 3, 12, 0))
    with pytest.raises(CalendarCoverageError):
        tel_aviv_session_at(calendar, israel(2028, 1, 3, 12, 0))
    with pytest.raises(CalendarCoverageError):
        tel_aviv_session_at(calendar, israel(2025, 10, 31, 12, 0))


def test_every_session_boundary_in_the_data_names_a_single_instant(
    calendar: SessionCalendar,
) -> None:
    # Asking at local noon resolves that day's boundaries; a boundary inside a
    # daylight-saving transition would raise SessionCalendarError.
    for market_identifier_code, time_zone, first_day in [
        ("XNYS", NEW_YORK, date(2026, 1, 1)),
        ("XTAE", ISRAEL, date(2025, 11, 1)),
    ]:
        day = first_day
        while day <= calendar.covered_through(market_identifier_code):
            noon = datetime(day.year, day.month, day.day, 12, tzinfo=time_zone)
            calendar.active_session_for(market_identifier_code, noon)
            day += ONE_DAY


_MARKET_WITH_A_SUNDAY_NIGHT_SESSION_TOML = """
schema_version = 1

[sources.example]
url = "https://example.com/hours"
checked_on = 2026-12-05
covers = "Test data, not a real market."

[markets.night_market]
name = "Night market"
time_zone = "America/New_York"
market_identifier_codes = ["XTST"]
covered_from = 2026-03-01
covered_through = 2026-12-31

[markets.night_market.day_hours.sunday_night]
sessions = [{ session = "regular", starts_at = STARTS_AT, ends_at = 05:00:00 }]

[[markets.night_market.weekly_schedules]]
effective_from = 2026-03-01
day_hours_by_weekday = { sunday = "sunday_night" }
sources = ["example"]
"""


@pytest.mark.parametrize(
    ("starts_at", "transition_day"),
    [
        pytest.param("02:30:00", date(2026, 3, 8), id="skipped when clocks go forward"),
        pytest.param("01:30:00", date(2026, 11, 1), id="repeated when clocks go back"),
    ],
)
def test_a_boundary_inside_a_daylight_saving_transition_is_refused(
    starts_at: str, transition_day: date
) -> None:
    calendar = SessionCalendar(
        parse_session_calendar_data(
            _MARKET_WITH_A_SUNDAY_NIGHT_SESSION_TOML.replace("STARTS_AT", starts_at)
        )
    )
    # An ordinary Sunday resolves; the transition Sunday names no single instant.
    calendar.active_session_for("XTST", new_york(2026, 6, 7, 12, 0))
    with pytest.raises(SessionCalendarError, match="daylight-saving transition"):
        calendar.active_session_for(
            "XTST",
            new_york(transition_day.year, transition_day.month, transition_day.day, 12, 0),
        )


def test_coverage_is_reported_per_market(calendar: SessionCalendar) -> None:
    assert calendar.covered_through("XNAS") == date(2028, 12, 31)
    assert calendar.covered_through("XTAE") == date(2027, 12, 31)
    # Tel Aviv's 2028 data is held back (ADR 0013), so it falls due first, in November 2027.
    assert calendar.markets_needing_calendar_update(date(2027, 11, 2)) == {
        "Tel Aviv Stock Exchange": date(2027, 12, 31)
    }


@pytest.mark.parametrize("market_identifier_code", ["XLON", "OOTC", "xnys", "XNGS"])
def test_unknown_market_is_an_error_not_a_us_default(
    calendar: SessionCalendar, market_identifier_code: str
) -> None:
    with pytest.raises(UnknownMarketError, match=market_identifier_code):
        calendar.active_session_for(market_identifier_code, utc(2026, 12, 8, 16, 0))


def test_naive_datetimes_are_rejected(calendar: SessionCalendar) -> None:
    naive_moment = datetime(2026, 12, 8, 11, 0)  # deliberately without a time zone
    with pytest.raises(ValueError, match="timezone-aware"):
        calendar.active_session_for("XNYS", naive_moment)
    with pytest.raises(ValueError, match="timezone-aware"):
        calendar.most_recent_regular_close("XNYS", naive_moment)
    with pytest.raises(ValueError, match="timezone-aware"):
        calendar.next_session_change_after("XNYS", naive_moment)


def test_an_instant_gets_the_same_answer_in_any_time_zone(calendar: SessionCalendar) -> None:
    moment = new_york(2026, 12, 8, 9, 30)
    assert us_session_at(calendar, moment) is REGULAR
    assert us_session_at(calendar, moment.astimezone(ISRAEL)) is REGULAR
    assert us_session_at(calendar, moment.astimezone(UTC)) is REGULAR
