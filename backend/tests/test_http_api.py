"""HTTP endpoints: health, search, profiles, quotes and the example board."""

import pytest
from fastapi.testclient import TestClient

from parsell.boards.example_board import EXAMPLE_BOARD_INSTRUMENT_IDS
from tests.support import TestClientFactory


def test_health_reports_fixture_data_mode(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["data_mode"] == "fixtures"


def test_search_ranks_exact_ticker_before_name_matches(client: TestClient) -> None:
    response = client.get("/api/instruments/search", params={"query": "v"})
    assert response.status_code == 200
    tickers = [match["ticker"] for match in response.json()]
    assert tickers[0] == "V"  # exact ticker match first


def test_search_finds_tel_aviv_instruments_by_name(client: TestClient) -> None:
    response = client.get("/api/instruments/search", params={"query": "leumi"})
    assert [match["instrument_id"] for match in response.json()] == ["XTAE:LUMI"]


def test_search_rejects_empty_query(client: TestClient) -> None:
    assert client.get("/api/instruments/search", params={"query": ""}).status_code == 422


def test_profiles_keep_request_order_and_skip_unknown_ids(client: TestClient) -> None:
    response = client.get(
        "/api/instruments/profiles",
        params={"ids": ["XTAE:TEVA", "XNAS:ZZZZ", "XNAS:AAPL", "XTAE:TEVA"]},
    )
    assert response.status_code == 200
    assert [profile["instrument_id"] for profile in response.json()] == [
        "XTAE:TEVA",
        "XNAS:AAPL",
    ]


def test_etf_profile_has_no_market_cap_or_sector(client: TestClient) -> None:
    response = client.get("/api/instruments/profiles", params={"ids": ["ARCX:SPY"]})
    [spy_profile] = response.json()
    assert spy_profile["instrument_type"] == "etf"
    assert spy_profile["market_cap_usd"] is None
    assert spy_profile["sector"] is None


def test_profiles_reject_malformed_identifiers(client: TestClient) -> None:
    response = client.get("/api/instruments/profiles", params={"ids": ["TEVA.TA"]})
    assert response.status_code == 422


@pytest.mark.parametrize("path", ["/api/quotes", "/api/instruments/profiles"])
def test_batch_endpoints_reject_more_than_the_largest_board(client: TestClient, path: str) -> None:
    too_many_ids = [f"XNAS:T{number}" for number in range(201)]
    assert client.get(path, params={"ids": too_many_ids}).status_code == 422


@pytest.mark.parametrize("path", ["/api/quotes", "/api/instruments/profiles"])
def test_batch_endpoints_require_at_least_one_id(client: TestClient, path: str) -> None:
    assert client.get(path).status_code == 422


def test_example_board_mixes_exchanges_in_defined_order(client: TestClient) -> None:
    response = client.get("/api/boards/example")
    assert response.status_code == 200
    board = response.json()
    assert board["view"] == "by_sector"
    instrument_ids = [profile["instrument_id"] for profile in board["instruments"]]
    assert instrument_ids == list(EXAMPLE_BOARD_INSTRUMENT_IDS)
    assert {instrument_id.split(":")[0] for instrument_id in instrument_ids} >= {"XNAS", "XTAE"}


def test_quotes_leave_out_unpriced_and_unknown_instruments(open_client: TestClientFactory) -> None:
    client = open_client(markets_without_prices=frozenset({"XTAE"}))
    response = client.get("/api/quotes", params={"ids": ["XTAE:TEVA", "XNAS:AAPL", "XNAS:ZZZZ"]})
    assert response.status_code == 200
    assert [quote["instrument_id"] for quote in response.json()] == ["XNAS:AAPL"]


def test_instruments_of_a_market_without_prices_stay_known(open_client: TestClientFactory) -> None:
    client = open_client(markets_without_prices=frozenset({"XTAE"}))
    search_response = client.get("/api/instruments/search", params={"query": "leumi"})
    assert [match["instrument_id"] for match in search_response.json()] == ["XTAE:LUMI"]
    profiles_response = client.get("/api/instruments/profiles", params={"ids": ["XTAE:TEVA"]})
    assert [profile["instrument_id"] for profile in profiles_response.json()] == ["XTAE:TEVA"]
