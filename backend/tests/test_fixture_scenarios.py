"""Fixture scenarios reproduce the table in docs/api/contract.md ("Fixture mode") exactly.

Sessions come from the real session calendar at each scenario's fixed instant, so this also
exercises the calendar end to end, through the HTTP API. So do the prices: instruments with
no trade since the close, and closed markets, are priced at their most recent regular close.
"""

from collections.abc import Callable, Iterable
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from parsell.market_data.fixtures.gateway import load_fixture_instruments
from parsell.market_data.fixtures.scenarios import FixtureScenario, instant_of_scenario
from parsell.market_data.instruments import split_instrument_id
from tests.support import TestClientFactory

NEW_YORK = ZoneInfo("America/New_York")
ISRAEL = ZoneInfo("Asia/Jerusalem")
NEW_YORK_WINTER_OFFSET = timedelta(hours=-5)
ISRAEL_WINTER_OFFSET = timedelta(hours=2)

CONTRACT_SCENARIO_TABLE: dict[FixtureScenario, tuple[str | None, str | None, str, str]] = {
    # scenario: (Israel time, New York time, US session, Tel Aviv session)
    FixtureScenario.ISRAEL_MORNING: ("10:00", "03:00", "overnight", "regular"),
    FixtureScenario.US_PRE_MARKET: ("14:00", "07:00", "pre_market", "regular"),
    FixtureScenario.US_REGULAR: ("18:00", "11:00", "regular", "closed"),
    FixtureScenario.US_POST_MARKET: ("00:00", "17:00", "post_market", "closed"),
    FixtureScenario.WEEKEND: (None, None, "closed", "closed"),  # "Saturday"
}


def test_the_table_lists_every_scenario() -> None:
    assert set(CONTRACT_SCENARIO_TABLE) == set(FixtureScenario)


@pytest.mark.parametrize("scenario", list(FixtureScenario))
def test_scenario_moment_is_the_contract_moment_in_winter_time(
    scenario: FixtureScenario,
) -> None:
    israel_time, new_york_time, _, _ = CONTRACT_SCENARIO_TABLE[scenario]
    in_israel = instant_of_scenario(scenario).astimezone(ISRAEL)
    in_new_york = instant_of_scenario(scenario).astimezone(NEW_YORK)
    assert in_israel.utcoffset() == ISRAEL_WINTER_OFFSET
    assert in_new_york.utcoffset() == NEW_YORK_WINTER_OFFSET
    if israel_time is None or new_york_time is None:
        assert in_israel.strftime("%A") == in_new_york.strftime("%A") == "Saturday"
    else:
        assert in_israel.strftime("%H:%M") == israel_time
        assert in_new_york.strftime("%H:%M") == new_york_time


@pytest.mark.parametrize("scenario", list(FixtureScenario))
def test_every_fixture_quote_has_the_contract_session(
    open_client: TestClientFactory, scenario: FixtureScenario
) -> None:
    _, _, us_session, tel_aviv_session = CONTRACT_SCENARIO_TABLE[scenario]
    instrument_ids = list(load_fixture_instruments())
    response = open_client(scenario=scenario).get("/api/quotes", params={"ids": instrument_ids})
    response.raise_for_status()
    sessions_by_id = {quote["instrument_id"]: quote["session"] for quote in response.json()}
    assert set(sessions_by_id) == set(instrument_ids)
    for instrument_id, session in sessions_by_id.items():
        market_identifier_code, _ = split_instrument_id(instrument_id)
        expected = tel_aviv_session if market_identifier_code == "XTAE" else us_session
        assert session == expected, instrument_id


NO_TRADE_SINCE_CLOSE_IDS = frozenset({"XNAS:AVGO", "XNYS:JPM", "XNYS:LLY", "XNYS:V", "XNYS:XOM"})
"""US instruments the fixtures treat as not traded after hours (``extended_change_percent``
is null): about a third of the US instruments, mostly the smaller ones."""

EXTENDED_HOURS_SCENARIOS = (
    FixtureScenario.ISRAEL_MORNING,
    FixtureScenario.US_PRE_MARKET,
    FixtureScenario.US_POST_MARKET,
)

US_CLOSE_AGE_BY_SCENARIO = {
    FixtureScenario.ISRAEL_MORNING: timedelta(hours=11),  # 03:00, close 16:00 the day before
    FixtureScenario.US_PRE_MARKET: timedelta(hours=15),  # 07:00
    FixtureScenario.US_POST_MARKET: timedelta(hours=1),  # 17:00
    FixtureScenario.WEEKEND: timedelta(hours=13),  # Saturday 05:00, close Friday 16:00
}
"""How long before the scenario instant the US regular session last closed, worked out by
hand from the contract's New York times rather than from the calendar."""

AGE_TOLERANCE = timedelta(seconds=30)
"""Slack for the time between building quotes and reading them in a test."""

ScenarioClient = Callable[[FixtureScenario], TestClient]


@pytest.fixture(params=[0, 60], ids=["frozen", "ticking"])
def scenario_client(
    request: pytest.FixtureRequest, open_client: TestClientFactory
) -> ScenarioClient:
    """Opens a client per scenario, with frozen prices (re-stamped on every read) or with the
    tick loop running (quotes keep the time they were built)."""
    tick_interval_seconds: float = request.param
    return lambda scenario: open_client(
        scenario=scenario, tick_interval_seconds=tick_interval_seconds
    )


def _read_quotes(client: TestClient, instrument_ids: Iterable[str]) -> dict[str, dict[str, Any]]:
    response = client.get("/api/quotes", params={"ids": sorted(instrument_ids)})
    response.raise_for_status()
    return {quote["instrument_id"]: quote for quote in response.json()}


def _assert_priced_ago(quote: dict[str, Any], expected_age: timedelta) -> None:
    age = datetime.now(UTC) - datetime.fromisoformat(quote["priced_at"])
    assert expected_age <= age <= expected_age + AGE_TOLERANCE, quote["instrument_id"]


def test_fixture_data_has_both_extended_hours_states() -> None:
    instruments = load_fixture_instruments()
    us_ids = {
        instrument_id for instrument_id in instruments if not instrument_id.startswith("XTAE")
    }
    without_trade = {
        instrument_id
        for instrument_id, instrument in instruments.items()
        if instrument.extended_change_percent is None
    }
    assert len(us_ids) == 15
    assert without_trade & us_ids == NO_TRADE_SINCE_CLOSE_IDS
    # TASE has no extended hours, so no Tel Aviv instrument has an after-hours move.
    assert without_trade - us_ids == set(instruments) - us_ids
    # The largest companies trade after hours, so both states sit side by side.
    largest_three = sorted(
        us_ids, key=lambda instrument_id: instruments[instrument_id].profile.market_cap_usd or 0
    )[-3:]
    assert not set(largest_three) & NO_TRADE_SINCE_CLOSE_IDS


@pytest.mark.parametrize("scenario", EXTENDED_HOURS_SCENARIOS)
def test_no_trade_since_the_close_shows_the_last_regular_session(
    scenario_client: ScenarioClient, scenario: FixtureScenario
) -> None:
    _, _, us_session, _ = CONTRACT_SCENARIO_TABLE[scenario]
    instruments = load_fixture_instruments()
    quotes_by_id = _read_quotes(scenario_client(scenario), NO_TRADE_SINCE_CLOSE_IDS)
    assert quotes_by_id.keys() == NO_TRADE_SINCE_CLOSE_IDS
    for instrument_id, quote in quotes_by_id.items():
        instrument = instruments[instrument_id]
        assert quote["session"] == us_session
        assert quote["change_window"] == "regular_session"
        # The price is the most recent regular close; the baseline is the close before it.
        assert quote["last_price"] == round(instrument.most_recent_close_price, 4)
        assert quote["baseline_close"] == instrument.previous_close
        assert quote["change_percent"] == pytest.approx(
            instrument.regular_change_percent, abs=0.001
        )
        assert quote["regular_session_change_percent"] == quote["change_percent"]
        _assert_priced_ago(quote, US_CLOSE_AGE_BY_SCENARIO[scenario])


@pytest.mark.parametrize("scenario", EXTENDED_HOURS_SCENARIOS)
def test_instruments_that_traded_after_hours_measure_since_the_close(
    scenario_client: ScenarioClient, scenario: FixtureScenario
) -> None:
    instruments = load_fixture_instruments()
    traded_ids = {
        instrument_id
        for instrument_id, instrument in instruments.items()
        if instrument.extended_change_percent is not None
    }
    for instrument_id, quote in _read_quotes(scenario_client(scenario), traded_ids).items():
        extended_change_percent = instruments[instrument_id].extended_change_percent
        assert extended_change_percent is not None
        assert quote["change_window"] == "since_regular_close"
        assert quote["baseline_close"] == round(
            instruments[instrument_id].most_recent_close_price, 4
        )
        assert quote["change_percent"] == pytest.approx(extended_change_percent, abs=0.001)
        _assert_priced_ago(quote, timedelta(0))


def test_no_trade_instruments_trade_normally_in_the_regular_session(
    scenario_client: ScenarioClient,
) -> None:
    client = scenario_client(FixtureScenario.US_REGULAR)
    for quote in _read_quotes(client, NO_TRADE_SINCE_CLOSE_IDS).values():
        assert quote["session"] == "regular"
        assert quote["change_window"] == "regular_session"
        _assert_priced_ago(quote, timedelta(0))


@pytest.mark.parametrize(
    ("scenario", "instrument_id", "expected_age"),
    [
        # 18:00 Israel, closed since 17:25.
        (FixtureScenario.US_REGULAR, "XTAE:TEVA", timedelta(minutes=35)),
        # 00:00 Israel on Thursday, closed since 17:25 on Wednesday.
        (FixtureScenario.US_POST_MARKET, "XTAE:TEVA", timedelta(hours=6, minutes=35)),
        # Saturday 12:00 Israel, closed since Friday 13:45.
        (FixtureScenario.WEEKEND, "XTAE:TEVA", timedelta(hours=22, minutes=15)),
        (FixtureScenario.WEEKEND, "XNAS:NVDA", US_CLOSE_AGE_BY_SCENARIO[FixtureScenario.WEEKEND]),
        (FixtureScenario.WEEKEND, "XNYS:JPM", US_CLOSE_AGE_BY_SCENARIO[FixtureScenario.WEEKEND]),
    ],
)
def test_closed_markets_are_priced_at_their_most_recent_close(
    scenario_client: ScenarioClient,
    scenario: FixtureScenario,
    instrument_id: str,
    expected_age: timedelta,
) -> None:
    [quote] = _read_quotes(scenario_client(scenario), [instrument_id]).values()
    assert quote["session"] == "closed"
    assert quote["change_window"] == "regular_session"
    _assert_priced_ago(quote, expected_age)
