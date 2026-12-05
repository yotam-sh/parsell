"""Which trading session each market is in at any instant: ADR 0003's ``SessionCalendar``.

The session rules are those of docs/domain/market-sessions.md; the hours, holidays and
shortened days come from ``session_calendar.toml`` (ADR 0013). A quote's ``session`` is the
session its market is in when the quote is served, so providers label quotes with
``active_session_for`` and the quote service uses ``next_session_change_after`` to re-label
quotes at a boundary (16:00 New York, say) without polling.

How the model works: every trading day of a market has an ordered list of session spans in
the market's wall-clock time. The US overnight span starts on the evening before the day it
belongs to, so a day that does not trade (a Saturday, a holiday) has no overnight session the
evening before. Any instant outside every span is ``CLOSED``. All results are in UTC.

The calendar never guesses: an instant whose answer depends on a day outside the data's
coverage raises ``CalendarCoverageError`` (ADR 0013 explains why, and how the data is renewed
before that can happen).
"""

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from functools import cache
from zoneinfo import ZoneInfo

from parsell.market_data.quotes import TradingSession
from parsell.market_data.session_calendar_data import (
    ONE_DAY,
    DayHours,
    MarketCalendarData,
    SessionCalendarData,
    Weekday,
    load_bundled_session_calendar_data,
)

CALENDAR_UPDATE_LEAD_TIME = timedelta(days=60)
"""How long before a market's data runs out the yearly update is due. A weekly scheduled CI
run of ``parsell check-calendar-coverage`` fails once less than this remains, well before the
calendar starts refusing (ADR 0013)."""


class SessionCalendarError(Exception):
    """Base class for questions the session calendar cannot answer."""


class UnknownMarketError(SessionCalendarError, LookupError):
    """No market in the calendar lists this MIC. Never treated as US by default, because a
    wrong session label is worse than a loud error."""


class CalendarCoverageError(SessionCalendarError, LookupError):
    """The answer depends on a day outside the calendar data's verified dates."""


@dataclass(frozen=True)
class SessionChange:
    """The next moment a market's session changes, and the session it changes to."""

    changes_at: datetime
    """UTC instant from which ``session`` applies."""

    session: TradingSession


@dataclass(frozen=True)
class _SessionInterval:
    session: TradingSession
    starts_at: datetime
    """UTC, inclusive."""

    ends_at: datetime
    """UTC, exclusive."""

    def contains(self, instant: datetime) -> bool:
        return self.starts_at <= instant < self.ends_at


class _MarketCalendar:
    """One market's data, resolved into UTC session intervals per trading day."""

    def __init__(self, data: MarketCalendarData) -> None:
        self.name = data.name
        self.covered_from = data.covered_from
        self.covered_through = data.covered_through
        self._data = data
        self._time_zone = ZoneInfo(data.time_zone)
        self._holiday_days = frozenset(holiday.day for holiday in data.holidays)
        self._shortened_day_hours: dict[date, DayHours] = {
            shortened.day: data.day_hours[shortened.day_hours] for shortened in data.shortened_days
        }
        previous_evening_starts = [
            span.starts_at
            for day_hours in data.day_hours.values()
            for span in day_hours.sessions
            if span.starts_on_previous_day
        ]
        self._earliest_previous_evening_start: time | None = min(
            previous_evening_starts, default=None
        )
        self._intervals_by_trading_day: dict[date, tuple[_SessionInterval, ...]] = {}

    def session_at(self, instant: datetime) -> TradingSession:
        for trading_day in self._trading_days_that_may_contain(instant):
            for interval in self.intervals_of(trading_day):
                if interval.contains(instant):
                    return interval.session
        return TradingSession.CLOSED

    def local_date_of(self, instant: datetime) -> date:
        return instant.astimezone(self._time_zone).date()

    def intervals_of(self, trading_day: date) -> tuple[_SessionInterval, ...]:
        """The sessions of ``trading_day`` in time order; empty when it does not trade."""
        if not self.covered_from <= trading_day <= self.covered_through:
            raise CalendarCoverageError(
                f"{self.name}: calendar data covers {self.covered_from} to "
                f"{self.covered_through}, and the answer depends on {trading_day}. Add the "
                "next published year to session_calendar.toml (procedure: ADR 0013)."
            )
        cached = self._intervals_by_trading_day.get(trading_day)
        if cached is None:
            cached = self._build_intervals(trading_day)
            self._intervals_by_trading_day[trading_day] = cached
        return cached

    def _build_intervals(self, trading_day: date) -> tuple[_SessionInterval, ...]:
        day_hours = self._day_hours_on(trading_day)
        if day_hours is None:
            return ()
        return tuple(
            _SessionInterval(
                session=span.session,
                starts_at=self._utc_instant(
                    trading_day - ONE_DAY if span.starts_on_previous_day else trading_day,
                    span.starts_at,
                ),
                ends_at=self._utc_instant(trading_day, span.ends_at),
            )
            for span in day_hours.sessions
        )

    def _day_hours_on(self, trading_day: date) -> DayHours | None:
        if trading_day in self._holiday_days:
            return None
        if trading_day in self._shortened_day_hours:
            return self._shortened_day_hours[trading_day]
        schedule = self._data.schedule_in_effect_on(trading_day)
        day_hours_name = schedule.day_hours_by_weekday.get(Weekday.of(trading_day))
        return None if day_hours_name is None else self._data.day_hours[day_hours_name]

    def _trading_days_that_may_contain(self, instant: datetime) -> list[date]:
        """The local date, plus the next day once its overnight session could have started.

        The next day is only consulted from the earliest previous-evening start on, so an
        instant earlier on the last covered day does not need the following year's data.
        """
        local_date = self.local_date_of(instant)
        trading_days = [local_date]
        if self._earliest_previous_evening_start is not None and instant >= self._utc_instant(
            local_date, self._earliest_previous_evening_start
        ):
            trading_days.append(local_date + ONE_DAY)
        return trading_days

    def _utc_instant(self, local_date: date, wall_clock_time: time) -> datetime:
        local_instant = datetime.combine(local_date, wall_clock_time, tzinfo=self._time_zone)
        # A wall-clock time inside a daylight-saving transition is skipped or occurs twice;
        # either way its two readings (fold 0 and 1) have different offsets. No boundary in
        # today's data falls there (transitions happen around 02:00), but new hours or a new
        # market could, and silently picking one reading would shift a session by an hour.
        if local_instant.utcoffset() != local_instant.replace(fold=1).utcoffset():
            raise SessionCalendarError(
                f"{self.name}: a session boundary at {local_date} {wall_clock_time} falls in "
                "a daylight-saving transition, so it names no single instant. Move the "
                "boundary in session_calendar.toml."
            )
        return local_instant.astimezone(UTC)


class SessionCalendar:
    """Answers which session a market is in, from validated calendar data.

    Markets are looked up by ISO 10383 MIC (the part of ``MIC:TICKER`` before the colon).
    Every method accepts only timezone-aware datetimes and returns instants in UTC.
    """

    def __init__(self, calendar_data: SessionCalendarData) -> None:
        self._markets_by_code: dict[str, _MarketCalendar] = {}
        self._markets: list[_MarketCalendar] = []
        for market_data in calendar_data.markets.values():
            market = _MarketCalendar(market_data)
            self._markets.append(market)
            for code in market_data.market_identifier_codes:
                self._markets_by_code[code] = market

    @property
    def market_identifier_codes(self) -> frozenset[str]:
        """Every MIC the calendar knows."""
        return frozenset(self._markets_by_code)

    def active_session_for(self, market_identifier_code: str, at: datetime) -> TradingSession:
        """Return the session the market of ``market_identifier_code`` is in at ``at``.

        Args:
            market_identifier_code: ISO 10383 MIC, for example ``XNAS`` or ``XTAE``.
            at: Any timezone-aware instant.

        Raises:
            ValueError: if ``at`` is naive.
            UnknownMarketError: if no market lists ``market_identifier_code``.
            CalendarCoverageError: if the answer depends on a day outside the data.
        """
        market = self._market_for(market_identifier_code)
        return market.session_at(_as_utc(at))

    def most_recent_regular_close(self, market_identifier_code: str, at: datetime) -> datetime:
        """Return when the latest regular session that ended at or before ``at`` ended (UTC).

        This is the "most recent regular close" of the change-% baseline rule
        (docs/domain/market-sessions.md): an extended-hours price counts only if it is
        later than this instant. During a regular session it is the previous day's close.

        Raises:
            ValueError: if ``at`` is naive.
            UnknownMarketError: if no market lists ``market_identifier_code``.
            CalendarCoverageError: if no regular close is found within the data's dates, or
                ``at`` is past them.
        """
        market = self._market_for(market_identifier_code)
        instant = _as_utc(at)
        trading_day = market.local_date_of(instant)
        while True:  # ends by returning, or by intervals_of raising before covered_from
            for interval in reversed(market.intervals_of(trading_day)):
                if interval.session is TradingSession.REGULAR and interval.ends_at <= instant:
                    return interval.ends_at
            trading_day -= ONE_DAY

    def next_session_change_after(self, market_identifier_code: str, at: datetime) -> SessionChange:
        """Return the first instant after ``at`` at which the market's session changes.

        The quote service schedules its re-labelling of quotes for this instant (a quote's
        session can change without a new trade, for example at 16:00 New York).

        Raises:
            ValueError: if ``at`` is naive.
            UnknownMarketError: if no market lists ``market_identifier_code``.
            CalendarCoverageError: if the next change lies past the data's dates.
        """
        market = self._market_for(market_identifier_code)
        instant = _as_utc(at)
        current_session = market.session_at(instant)
        for boundary in _boundaries_from(market, market.local_date_of(instant)):
            if boundary <= instant:
                continue
            session_from_boundary = market.session_at(boundary)
            if session_from_boundary is not current_session:
                return SessionChange(changes_at=boundary, session=session_from_boundary)
        raise AssertionError("unreachable: _boundaries_from ends by raising")  # pragma: no cover

    def covered_through(self, market_identifier_code: str) -> date:
        """Return the last day the data covers for this MIC's market.

        Raises:
            UnknownMarketError: if no market lists ``market_identifier_code``.
        """
        return self._market_for(market_identifier_code).covered_through

    def markets_needing_calendar_update(self, today: date) -> dict[str, date]:
        """Return the markets whose data ends less than ``CALENDAR_UPDATE_LEAD_TIME`` after
        ``today``, by name, with the last day each one covers.

        Used by ``parsell check-calendar-coverage`` (run weekly by CI), and meant for live
        mode's startup and daily checks (ADR 0013). Empty when every market is covered long
        enough.
        """
        return {
            market.name: market.covered_through
            for market in self._markets
            if market.covered_through < today + CALENDAR_UPDATE_LEAD_TIME
        }

    def _market_for(self, market_identifier_code: str) -> _MarketCalendar:
        market = self._markets_by_code.get(market_identifier_code)
        if market is None:
            raise UnknownMarketError(
                f"No session calendar for market {market_identifier_code!r}. Known MICs: "
                f"{', '.join(sorted(self._markets_by_code))}. Add it to a market in "
                "session_calendar.toml only after checking that market's hours apply to it."
            )
        return market


@cache
def load_session_calendar() -> SessionCalendar:
    """Return the calendar built from the bundled data (loaded and validated once).

    Raises:
        pydantic.ValidationError: if the bundled data is invalid.
    """
    return SessionCalendar(load_bundled_session_calendar_data())


def _boundaries_from(market: _MarketCalendar, first_trading_day: date) -> Iterator[datetime]:
    """Every session start and end from ``first_trading_day`` on, in time order.

    Data validation guarantees each trading day's spans end before the next day's
    previous-evening span starts, so walking day by day yields instants in order. The walk
    ends when ``intervals_of`` raises ``CalendarCoverageError`` past the data.
    """
    trading_day = first_trading_day
    while True:
        boundaries: set[datetime] = set()
        for interval in market.intervals_of(trading_day):
            boundaries.update((interval.starts_at, interval.ends_at))
        yield from sorted(boundaries)
        trading_day += ONE_DAY


def _as_utc(at: datetime) -> datetime:
    # Comparing aware datetimes that share a tzinfo ignores DST folds, so everything is
    # compared in UTC.
    if at.tzinfo is None or at.utcoffset() is None:
        raise ValueError(f"A timezone-aware datetime is required, got naive {at!r}.")
    return at.astimezone(UTC)
