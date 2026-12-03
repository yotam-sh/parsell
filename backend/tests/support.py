"""Helpers shared by tests. Fixtures live in conftest.py; plain helpers and types live here,
because importing from conftest.py is unsupported by pytest."""

from collections.abc import Callable

from fastapi.testclient import TestClient

from parsell.config import DataMode, Settings
from parsell.market_data.fixtures.scenarios import FixtureScenario

TestClientFactory = Callable[..., TestClient]
"""Opens a started test client: ``open_client(scenario=..., tick_interval_seconds=...)``."""


def make_test_settings(
    scenario: FixtureScenario = FixtureScenario.US_REGULAR,
    tick_interval_seconds: float = 0,
) -> Settings:
    """Settings for tests: fixtures, frozen prices unless asked otherwise, no .env file."""
    return Settings(
        _env_file=None,  # pyright: ignore[reportCallIssue]  # pydantic-settings init option
        data_mode=DataMode.FIXTURES,
        fixture_scenario=scenario,
        fixture_tick_interval_seconds=tick_interval_seconds,
        fixture_random_seed=7,
    )
