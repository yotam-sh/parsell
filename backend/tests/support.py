"""Helpers shared by tests. Fixtures live in conftest.py; plain helpers and types live here,
because importing from conftest.py is unsupported by pytest."""

from collections.abc import Callable

from fastapi.testclient import TestClient

from parsell.config import DataMode, Settings
from parsell.market_data.fixtures.scenarios import FixtureScenario

TestClientFactory = Callable[..., TestClient]
"""Opens a started test client:
``open_client(scenario=..., tick_interval_seconds=..., markets_without_prices=...)``."""

SMALL_CALENDAR_TOML = """
schema_version = 1

[sources.example]
url = "https://example.com/hours"
checked_on = 2026-12-05
covers = "Test data, not a real market."

[markets.test_market]
name = "Test market"
time_zone = "America/New_York"
market_identifier_codes = ["XTST"]
covered_from = 2026-12-01
covered_through = 2026-12-31
holidays = [{ day = 2026-12-25, name = "Christmas Day", source = "example" }]
shortened_days = [
    { day = 2026-12-09, name = "Midweek early close", day_hours = "early_close", \
source = "example" },
]

[markets.test_market.day_hours.full_day]
sessions = [
    { session = "overnight", starts_on_previous_day = true, \
starts_at = 20:00:00, ends_at = 04:00:00 },
    { session = "pre_market", starts_at = 04:00:00, ends_at = 09:30:00 },
    { session = "regular", starts_at = 09:30:00, ends_at = 16:00:00 },
    { session = "post_market", starts_at = 16:00:00, ends_at = 20:00:00 },
]

[markets.test_market.day_hours.early_close]
sessions = [
    { session = "overnight", starts_on_previous_day = true, \
starts_at = 20:00:00, ends_at = 04:00:00 },
    { session = "pre_market", starts_at = 04:00:00, ends_at = 09:30:00 },
    { session = "regular", starts_at = 09:30:00, ends_at = 13:00:00 },
    { session = "post_market", starts_at = 13:00:00, ends_at = 17:00:00 },
]

[[markets.test_market.weekly_schedules]]
effective_from = 2026-12-01
day_hours_by_weekday = { monday = "full_day", tuesday = "full_day", wednesday = "full_day", \
thursday = "full_day", friday = "full_day" }
sources = ["example"]
"""
"""A valid one-month calendar for a made-up US-style market ``XTST``, with a midweek early
close (which the real data never has: every real early close precedes a non-trading day).
Tests of the data checks break it one edit at a time."""


def make_test_settings(
    scenario: FixtureScenario = FixtureScenario.US_REGULAR,
    tick_interval_seconds: float = 0,
    markets_without_prices: frozenset[str] = frozenset(),
) -> Settings:
    """Settings for tests: fixtures, frozen prices unless asked otherwise, every market
    priced unless asked otherwise, no .env file."""
    return Settings(
        _env_file=None,  # pyright: ignore[reportCallIssue]  # pydantic-settings init option
        data_mode=DataMode.FIXTURES,
        fixture_scenario=scenario,
        fixture_tick_interval_seconds=tick_interval_seconds,
        fixture_random_seed=7,
        fixture_markets_without_prices=markets_without_prices,
    )
