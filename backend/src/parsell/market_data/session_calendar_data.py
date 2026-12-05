"""The session calendar's data file: its schema, its checks, and how it is loaded.

Trading hours, holidays and shortened days live in ``session_calendar.toml`` next to this
module, each entry naming the source it was checked against (ADR 0013). They are data, not
constants spread through code, so the yearly update is an edit to one file. Everything is
validated when the file is loaded: a typo (an unknown source, a holiday on a Saturday, two
sessions overlapping) stops the app at startup instead of mislabelling a session for days.
"""

import tomllib
from datetime import date, time, timedelta
from enum import StrEnum
from importlib import resources
from typing import Literal, Self
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator, model_validator

from parsell.market_data.quotes import TradingSession

BUNDLED_CALENDAR_FILE_NAME = "session_calendar.toml"
"""The calendar data shipped with the package, next to this module."""

ONE_DAY = timedelta(days=1)


class Weekday(StrEnum):
    """Day of the week, as written in the data file."""

    MONDAY = "monday"
    TUESDAY = "tuesday"
    WEDNESDAY = "wednesday"
    THURSDAY = "thursday"
    FRIDAY = "friday"
    SATURDAY = "saturday"
    SUNDAY = "sunday"

    @classmethod
    def of(cls, day: date) -> Weekday:
        """Return the weekday of ``day``."""
        return _WEEKDAYS_IN_ISO_ORDER[day.weekday()]


_WEEKDAYS_IN_ISO_ORDER = tuple(Weekday)
"""Monday first, matching ``date.weekday()``."""


class _CalendarDataModel(BaseModel):
    """Base for the data file's models: immutable, and unknown keys are typos, not extras."""

    model_config = ConfigDict(frozen=True, extra="forbid")


class CalendarSource(_CalendarDataModel):
    """Where a set of entries was checked, and when."""

    url: HttpUrl
    checked_on: date
    covers: str = Field(min_length=1)
    """What this source was used for, so a reviewer knows what to compare."""


class SessionSpan(_CalendarDataModel):
    """One session of a trading day, in the market's local wall-clock time."""

    session: TradingSession
    starts_at: time
    ends_at: time
    """Exclusive: at exactly ``ends_at`` the next session (or ``CLOSED``) applies."""

    starts_on_previous_day: bool = False
    """True for the US overnight session: it starts at 20:00 on the evening before the
    trading day it belongs to (docs/domain/market-sessions.md)."""

    @property
    def start_since_trading_day_midnight(self) -> timedelta:
        """Start, as time since midnight at the beginning of the trading day (negative when
        the span starts on the previous evening)."""
        offset = _time_since_midnight(self.starts_at)
        return offset - ONE_DAY if self.starts_on_previous_day else offset

    @property
    def end_since_trading_day_midnight(self) -> timedelta:
        """End, as time since midnight at the beginning of the trading day."""
        return _time_since_midnight(self.ends_at)

    @model_validator(mode="after")
    def _is_a_real_trading_period(self) -> Self:
        if self.session is TradingSession.CLOSED:
            raise ValueError("CLOSED is the absence of a session; do not list it as a span.")
        if self.starts_at.tzinfo is not None or self.ends_at.tzinfo is not None:
            raise ValueError("Span times are wall-clock times in the market's time zone.")
        duration = self.end_since_trading_day_midnight - self.start_since_trading_day_midnight
        if not timedelta(0) < duration < ONE_DAY:
            raise ValueError(
                f"{self.session} span must end after it starts and last less than a day "
                f"({self.starts_at} to {self.ends_at})."
            )
        return self


class DayHours(_CalendarDataModel):
    """The sessions of one kind of trading day (a full day, an early close, ...), in order."""

    sessions: tuple[SessionSpan, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def _spans_are_in_order_without_overlap(self) -> Self:
        for earlier, later in zip(self.sessions, self.sessions[1:], strict=False):
            if earlier.end_since_trading_day_midnight > later.start_since_trading_day_midnight:
                raise ValueError(
                    f"{later.session} starts before {earlier.session} ends; list spans in "
                    "time order without overlap."
                )
        return self


class WeeklySchedule(_CalendarDataModel):
    """Which day hours apply on each weekday, from ``effective_from`` until the next schedule.

    Weekdays left out have no trading. Tel Aviv's switch from Sunday-to-Thursday to
    Monday-to-Friday trading in January 2026 is two schedules, not special code.
    """

    effective_from: date
    day_hours_by_weekday: dict[Weekday, str]
    sources: tuple[str, ...] = Field(min_length=1)
    """Hours often combine several documents (an exchange's sessions, an ATS's hours)."""


class Holiday(_CalendarDataModel):
    """A day without trading on a weekday that normally trades."""

    day: date
    name: str = Field(min_length=1)
    source: str


class ShortenedDay(_CalendarDataModel):
    """A trading day with other hours than its weekday's (an early close, interim holidays)."""

    day: date
    name: str = Field(min_length=1)
    day_hours: str
    source: str


class MarketCalendarData(_CalendarDataModel):
    """Everything the calendar knows about one market."""

    name: str = Field(min_length=1)
    time_zone: str
    market_identifier_codes: tuple[str, ...] = Field(min_length=1)
    """Every ISO 10383 MIC whose instruments follow this market's sessions."""

    covered_from: date
    covered_through: date
    """Last day of verified data, always a 31 December: data is verified a calendar year at a
    time. Asking about a later day raises instead of guessing."""

    holidays: tuple[Holiday, ...] = ()
    shortened_days: tuple[ShortenedDay, ...] = ()
    day_hours: dict[str, DayHours]
    weekly_schedules: tuple[WeeklySchedule, ...] = Field(min_length=1)

    @field_validator("time_zone")
    @classmethod
    def _time_zone_exists(cls, time_zone: str) -> str:
        try:
            ZoneInfo(time_zone)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError(f"Unknown IANA time zone {time_zone!r}.") from error
        return time_zone

    @field_validator("market_identifier_codes")
    @classmethod
    def _codes_are_mics(cls, codes: tuple[str, ...]) -> tuple[str, ...]:
        for code in codes:
            if len(code) != 4 or not code.isascii() or not code.isalnum() or not code.isupper():
                raise ValueError(f"{code!r} is not a four-character ISO 10383 MIC.")
        if len(set(codes)) != len(codes):
            raise ValueError("A MIC is listed twice.")
        return codes

    @model_validator(mode="after")
    def _is_consistent(self) -> Self:
        if self.covered_from > self.covered_through:
            raise ValueError("covered_from is after covered_through.")
        self._check_weekly_schedules()
        self._check_special_days()
        self._check_every_covered_year_was_entered()
        self._check_days_do_not_overlap_their_neighbours()
        return self

    def schedule_in_effect_on(self, day: date) -> WeeklySchedule:
        """Return the weekly schedule that applies on ``day`` (the latest one started)."""
        in_effect = self.weekly_schedules[0]
        for schedule in self.weekly_schedules:
            if schedule.effective_from <= day:
                in_effect = schedule
        return in_effect

    def _check_weekly_schedules(self) -> None:
        effective_dates = [schedule.effective_from for schedule in self.weekly_schedules]
        if effective_dates != sorted(set(effective_dates)):
            raise ValueError("weekly_schedules must be in date order, one per effective date.")
        if effective_dates[0] > self.covered_from:
            raise ValueError("The first weekly schedule must start by covered_from.")
        for schedule in self.weekly_schedules:
            for day_hours_name in schedule.day_hours_by_weekday.values():
                self._require_day_hours(day_hours_name)

    def _check_special_days(self) -> None:
        seen_days: set[date] = set()
        special_days: list[Holiday | ShortenedDay] = [*self.holidays, *self.shortened_days]
        for special_day in special_days:
            day = special_day.day
            if day in seen_days:
                raise ValueError(f"{day} is listed more than once.")
            seen_days.add(day)
            if not self.covered_from <= day <= self.covered_through:
                raise ValueError(f"{day} ({special_day.name}) is outside the covered dates.")
            # A holiday on a day that never trades is almost always a typo in the date.
            weekday = Weekday.of(day)
            if weekday not in self.schedule_in_effect_on(day).day_hours_by_weekday:
                raise ValueError(
                    f"{day} ({special_day.name}) is a {weekday}, which does not trade anyway; "
                    "check the date."
                )
            if isinstance(special_day, ShortenedDay):
                self._require_day_hours(special_day.day_hours)

    def _check_every_covered_year_was_entered(self) -> None:
        """Refuse coverage moved forward without that year's holidays.

        The yearly update both adds the new year's dates and moves ``covered_through``; doing
        only the second would label every holiday of that year a normal trading day, which
        is the guess the calendar exists to refuse (ADR 0013). Every market closes on
        several weekdays a year, so a full covered year without a single holiday was not
        entered. A partial first year (Tel Aviv's November and December 2025) is exempt.
        """
        if (self.covered_through.month, self.covered_through.day) != (12, 31):
            raise ValueError(
                f"covered_through is {self.covered_through}; it must be a 31 December, "
                "because calendar data is verified one whole year at a time."
            )
        first_full_year = (
            self.covered_from.year
            if (self.covered_from.month, self.covered_from.day) == (1, 1)
            else self.covered_from.year + 1
        )
        years_with_holidays = {holiday.day.year for holiday in self.holidays}
        for year in range(first_full_year, self.covered_through.year + 1):
            if year not in years_with_holidays:
                raise ValueError(
                    f"{year} is covered but lists no holidays. Add the year's published "
                    "holidays and shortened days before moving covered_through (ADR 0013)."
                )

    def _check_days_do_not_overlap_their_neighbours(self) -> None:
        """A span that starts on the previous evening must start after every day's last end,
        so each instant belongs to at most one trading day."""
        previous_evening_starts = [
            span.start_since_trading_day_midnight + ONE_DAY
            for day_hours in self.day_hours.values()
            for span in day_hours.sessions
            if span.starts_on_previous_day
        ]
        if not previous_evening_starts:
            return
        latest_end = max(
            day_hours.sessions[-1].end_since_trading_day_midnight
            for day_hours in self.day_hours.values()
        )
        if latest_end > min(previous_evening_starts):
            raise ValueError(
                "A session starting on the previous evening overlaps the end of a trading day."
            )

    def _require_day_hours(self, day_hours_name: str) -> None:
        if day_hours_name not in self.day_hours:
            raise ValueError(f"Unknown day_hours {day_hours_name!r}.")


class SessionCalendarData(_CalendarDataModel):
    """The whole data file."""

    schema_version: Literal[1]
    sources: dict[str, CalendarSource]
    markets: dict[str, MarketCalendarData] = Field(min_length=1)

    @model_validator(mode="after")
    def _references_resolve_and_codes_are_unique(self) -> Self:
        market_names = [market.name for market in self.markets.values()]
        if len(set(market_names)) != len(market_names):
            raise ValueError("Two markets share a name; names identify markets in messages.")
        market_by_code: dict[str, str] = {}
        referenced_sources: set[str] = set()
        for market_key, market in self.markets.items():
            for code in market.market_identifier_codes:
                if code in market_by_code:
                    raise ValueError(
                        f"{code} is in both {market_by_code[code]!r} and {market_key!r}."
                    )
                market_by_code[code] = market_key
            for schedule in market.weekly_schedules:
                referenced_sources.update(schedule.sources)
            special_days: list[Holiday | ShortenedDay] = [*market.holidays, *market.shortened_days]
            referenced_sources.update(special_day.source for special_day in special_days)
        if unknown_sources := referenced_sources - self.sources.keys():
            raise ValueError(f"Unknown sources: {sorted(unknown_sources)}.")
        # A source nothing refers to is usually a leftover from an edit; keep the list honest.
        if unused_sources := self.sources.keys() - referenced_sources:
            raise ValueError(f"Sources no entry refers to: {sorted(unused_sources)}.")
        return self


def parse_session_calendar_data(toml_text: str) -> SessionCalendarData:
    """Parse and validate calendar data written in TOML.

    Raises:
        tomllib.TOMLDecodeError: if the text is not valid TOML.
        pydantic.ValidationError: if the data breaks the schema or its consistency checks.
    """
    return SessionCalendarData.model_validate(tomllib.loads(toml_text))


def load_bundled_session_calendar_data() -> SessionCalendarData:
    """Read and validate ``session_calendar.toml`` shipped with this package."""
    toml_text = (
        resources.files("parsell.market_data")
        .joinpath(BUNDLED_CALENDAR_FILE_NAME)
        .read_text(encoding="utf-8")
    )
    return parse_session_calendar_data(toml_text)


def _time_since_midnight(wall_clock_time: time) -> timedelta:
    return timedelta(
        hours=wall_clock_time.hour,
        minutes=wall_clock_time.minute,
        seconds=wall_clock_time.second,
        microseconds=wall_clock_time.microsecond,
    )
