"""Fixture scenarios reproduce the table in docs/api/contract.md ("Fixture mode") exactly.

Sessions come from the real session calendar at each scenario's fixed instant, so this also
exercises the calendar end to end, through the HTTP API.
"""

from datetime import timedelta
from zoneinfo import ZoneInfo

import pytest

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
