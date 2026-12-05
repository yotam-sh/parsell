"""The calendar data file: the bundled data is valid and current, and broken data is refused.

Decision and yearly update procedure: docs/decisions/0013-session-calendar-data.md.
"""

from datetime import date

import pytest
from pydantic import ValidationError

from parsell.market_data.fixtures.gateway import load_fixture_instruments
from parsell.market_data.instruments import split_instrument_id
from parsell.market_data.session_calendar import (
    CALENDAR_UPDATE_LEAD_TIME,
    SessionCalendar,
    load_session_calendar,
)
from parsell.market_data.session_calendar_data import (
    load_bundled_session_calendar_data,
    parse_session_calendar_data,
)
from tests.support import SMALL_CALENDAR_TOML


def test_bundled_calendar_data_is_valid() -> None:
    calendar_data = load_bundled_session_calendar_data()
    assert set(calendar_data.markets) == {"us_equities", "tel_aviv"}


def test_calendar_data_covers_the_next_60_days() -> None:
    """Fails 60 days before any market's data runs out, so CI forces the yearly update.

    Deliberately uses the real date: this test exists to start failing on its own.
    """
    running_out = load_session_calendar().markets_needing_calendar_update(date.today())
    assert not running_out, (
        f"Session calendar data runs out soon (last covered day per market): {running_out}. "
        "Add the next published year of holidays and shortened days to backend/src/parsell/"
        "market_data/session_calendar.toml and move covered_through (procedure: ADR 0013)."
    )


def test_the_update_falls_due_60_days_before_the_data_ends() -> None:
    assert CALENDAR_UPDATE_LEAD_TIME.days == 60
    calendar = SessionCalendar(parse_session_calendar_data(SMALL_CALENDAR_TOML))
    # The small calendar covers through 31 December 2026. On 1 November exactly 60 days are
    # left; from 2 November fewer are, and the update is due.
    assert calendar.markets_needing_calendar_update(date(2026, 11, 1)) == {}
    assert calendar.markets_needing_calendar_update(date(2026, 11, 2)) == {
        "Test market": date(2026, 12, 31)
    }


def test_every_fixture_instrument_has_a_calendar_market() -> None:
    known_codes = load_session_calendar().market_identifier_codes
    fixture_codes = {
        split_instrument_id(instrument_id)[0] for instrument_id in load_fixture_instruments()
    }
    assert fixture_codes <= known_codes


def test_small_calendar_used_by_the_tests_is_valid() -> None:
    SessionCalendar(parse_session_calendar_data(SMALL_CALENDAR_TOML))


@pytest.mark.parametrize(
    ("broken_text", "replacement", "expected_message"),
    [
        pytest.param(
            'source = "example" }]',
            'source = "nowhere" }]',
            "Unknown sources",
            id="unknown source",
        ),
        pytest.param(
            '[markets.test_market]\nname = "Test market"',
            '[sources.unused]\nurl = "https://example.com/other"\nchecked_on = 2026-12-05\n'
            'covers = "Nothing."\n\n[markets.test_market]\nname = "Test market"',
            "no entry refers to",
            id="unused source",
        ),
        pytest.param(
            "day = 2026-12-25, name",
            "day = 2026-12-26, name",
            "saturday",
            id="holiday on a day that never trades",
        ),
        pytest.param(
            "day = 2026-12-25, name",
            "day = 2027-01-04, name",
            "outside the covered dates",
            id="holiday outside the coverage",
        ),
        pytest.param(
            "day = 2026-12-09, name",
            "day = 2026-12-25, name",
            "more than once",
            id="date listed twice",
        ),
        pytest.param(
            'day_hours = "early_close"',
            'day_hours = "half_day"',
            "Unknown day_hours",
            id="unknown day hours",
        ),
        pytest.param(
            '{ session = "regular", starts_at = 09:30:00, ends_at = 16:00:00 }',
            '{ session = "regular", starts_at = 09:00:00, ends_at = 16:00:00 }',
            "without overlap",
            id="overlapping sessions",
        ),
        pytest.param(
            '{ session = "regular", starts_at = 09:30:00, ends_at = 16:00:00 }',
            '{ session = "closed", starts_at = 09:30:00, ends_at = 16:00:00 }',
            "absence of a session",
            id="closed listed as a session",
        ),
        pytest.param(
            '{ session = "regular", starts_at = 09:30:00, ends_at = 16:00:00 }',
            '{ session = "regular", starts_at = 16:00:00, ends_at = 09:30:00 }',
            "must end after it starts",
            id="session ending before it starts",
        ),
        pytest.param(
            "starts_on_previous_day = true, starts_at = 20:00:00, ends_at = 04:00:00 },\n"
            '    { session = "pre_market", starts_at = 04:00:00, ends_at = 09:30:00 },\n'
            '    { session = "regular", starts_at = 09:30:00, ends_at = 16:00:00 },',
            "starts_on_previous_day = true, starts_at = 19:00:00, ends_at = 04:00:00 },\n"
            '    { session = "pre_market", starts_at = 04:00:00, ends_at = 09:30:00 },\n'
            '    { session = "regular", starts_at = 09:30:00, ends_at = 16:00:00 },',
            "overlaps the end of a trading day",
            id="overnight starting before the previous day ends",
        ),
        pytest.param(
            'time_zone = "America/New_York"',
            'time_zone = "America/Gotham"',
            "Unknown IANA time zone",
            id="unknown time zone",
        ),
        pytest.param(
            'market_identifier_codes = ["XTST"]',
            'market_identifier_codes = ["XTS"]',
            "four-character",
            id="malformed MIC",
        ),
        pytest.param(
            "effective_from = 2026-12-01",
            "effective_from = 2026-12-02",
            "must start by covered_from",
            id="schedule starting after the coverage",
        ),
        pytest.param(
            "covered_through = 2026-12-31",
            "covered_through = 2026-11-30",
            "covered_from is after covered_through",
            id="coverage ending before it starts",
        ),
        pytest.param(
            "covered_through = 2026-12-31",
            "covered_through = 2027-01-15",
            "must be a 31 December",
            id="coverage ending partway through a year",
        ),
        pytest.param(
            # The likeliest slip in the yearly update: the end date moved, no dates added.
            "covered_through = 2026-12-31",
            "covered_through = 2027-12-31",
            "2027 is covered but lists no holidays",
            id="coverage moved forward without that year's holidays",
        ),
        pytest.param(
            'covers = "Test data, not a real market."',
            'covers = "Test data, not a real market."\nlicence = "unknown"',
            "Extra inputs are not permitted",
            id="unknown key (a typo)",
        ),
    ],
)
def test_broken_calendar_data_is_refused(
    broken_text: str, replacement: str, expected_message: str
) -> None:
    assert broken_text in SMALL_CALENDAR_TOML, "the test edits text that must exist"
    with pytest.raises(ValidationError, match=expected_message):
        parse_session_calendar_data(SMALL_CALENDAR_TOML.replace(broken_text, replacement, 1))


def test_a_mic_cannot_belong_to_two_markets() -> None:
    # Copy the test market under another key and name, keeping its MIC.
    second_market = (
        SMALL_CALENDAR_TOML.split("[markets.test_market]", maxsplit=1)[1]
        .replace("markets.test_market.", "markets.second_market.")
        .replace('name = "Test market"', 'name = "Second market"')
    )
    text = f"{SMALL_CALENDAR_TOML}\n[markets.second_market]{second_market}"
    with pytest.raises(ValidationError, match="XTST is in both"):
        parse_session_calendar_data(text)
