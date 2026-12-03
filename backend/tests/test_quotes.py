"""The quote model's honesty rules and the change-% baseline per session.

Baseline rules: docs/domain/market-sessions.md.
"""

import asyncio
import time
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from parsell.market_data.fixtures.gateway import FixtureMarketDataGateway
from parsell.market_data.fixtures.scenarios import FixtureScenario
from parsell.market_data.quotes import Freshness, Quote, TradingSession
from tests.support import TestClientFactory


def make_quote(**overrides: object) -> Quote:
    fields: dict[str, object] = {
        "instrument_id": "XNAS:AAPL",
        "last_price": 101.0,
        "currency_code": "USD",
        "baseline_close": 100.0,
        "regular_session_change_percent": 1.0,
        "session": TradingSession.REGULAR,
        "freshness": Freshness.REAL_TIME,
        "delay_minutes": 0,
        "priced_at": datetime(2026, 12, 3, 16, 0, tzinfo=UTC),
        "source_provider": "test",
    }
    fields.update(overrides)
    return Quote.model_validate(fields)


def test_change_percent_is_measured_from_the_baseline_close() -> None:
    assert make_quote(last_price=97.5, baseline_close=100.0).change_percent == -2.5


def test_real_time_quote_cannot_carry_a_delay() -> None:
    with pytest.raises(ValidationError, match="real-time"):
        make_quote(freshness=Freshness.REAL_TIME, delay_minutes=15)


def test_delayed_quote_must_state_its_delay() -> None:
    with pytest.raises(ValidationError, match="delayed"):
        make_quote(freshness=Freshness.DELAYED, delay_minutes=0)


def test_quote_requires_a_timezone_aware_timestamp() -> None:
    with pytest.raises(ValidationError):
        make_quote(priced_at=datetime(2026, 12, 3, 16, 0))  # deliberately naive


def _quote_for(client: TestClient, instrument_id: str) -> dict[str, object]:
    response = client.get("/api/quotes", params={"ids": [instrument_id]})
    response.raise_for_status()
    return response.json()[0]


def test_regular_session_colors_by_the_day_move(client: TestClient) -> None:
    quote = _quote_for(client, "XNAS:NVDA")
    assert quote["session"] == "regular"
    assert quote["change_percent"] == pytest.approx(-3.16, abs=0.001)
    assert quote["regular_session_change_percent"] == pytest.approx(-3.16, abs=0.001)


@pytest.mark.parametrize(
    ("scenario", "expected_session"),
    [
        (FixtureScenario.US_POST_MARKET, "post_market"),
        (FixtureScenario.ISRAEL_MORNING, "overnight"),
        (FixtureScenario.US_PRE_MARKET, "pre_market"),
    ],
)
def test_extended_hours_color_by_the_move_since_the_last_regular_close(
    open_client: TestClientFactory, scenario: FixtureScenario, expected_session: str
) -> None:
    quote = _quote_for(open_client(scenario=scenario), "XNAS:NVDA")
    assert quote["session"] == expected_session
    assert quote["change_percent"] == pytest.approx(0.85, abs=0.001)
    # The tooltip still shows how the regular session ended.
    assert quote["regular_session_change_percent"] == pytest.approx(-3.16, abs=0.001)


def test_closed_market_shows_the_last_regular_session_move(
    open_client: TestClientFactory,
) -> None:
    quote = _quote_for(open_client(scenario=FixtureScenario.WEEKEND), "XNAS:NVDA")
    assert quote["session"] == "closed"
    assert quote["change_percent"] == pytest.approx(-3.16, abs=0.001)


def test_tel_aviv_is_closed_during_us_regular_hours_and_labelled_delayed(
    client: TestClient,
) -> None:
    quote = _quote_for(client, "XTAE:TEVA")
    assert quote["session"] == "closed"
    assert quote["currency_code"] == "ILS"
    assert quote["freshness"] == "delayed"
    assert quote["delay_minutes"] == 15


def test_frozen_prices_stay_freshly_priced() -> None:
    """With ticks off (screenshots), regular-session tiles must not age into looking stale."""
    gateway = FixtureMarketDataGateway(
        scenario=FixtureScenario.US_REGULAR, tick_interval_seconds=0, random_seed=7
    )
    [first_read] = asyncio.run(gateway.fetch_latest_quotes(["XNAS:AAPL"]))
    time.sleep(0.02)
    [second_read] = asyncio.run(gateway.fetch_latest_quotes(["XNAS:AAPL"]))
    assert second_read.priced_at > first_read.priced_at
    assert second_read.last_price == first_read.last_price
