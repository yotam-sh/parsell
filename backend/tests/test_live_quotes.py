"""The live WebSocket protocol: watch, snapshot, updates, errors."""

import asyncio
from collections.abc import Sequence
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from starlette.testclient import WebSocketTestSession

from parsell.api.live import BINARY_FRAME_EXPLANATION, MAX_WATCHED_INSTRUMENTS_PER_CONNECTION
from parsell.app import create_app
from parsell.market_data.fixtures.gateway import FixtureMarketDataGateway, load_fixture_instruments
from parsell.market_data.fixtures.scenarios import FixtureScenario
from parsell.market_data.gateway import QuoteLookup
from parsell.market_data.quotes import Quote, TradingSession
from tests.support import TestClientFactory, make_test_settings


def test_watch_returns_snapshot_and_names_unknown_instruments(client: TestClient) -> None:
    with client.websocket_connect("/api/live") as live_socket:
        live_socket.send_json(
            {"type": "watch", "instrument_ids": ["XNAS:AAPL", "XTAE:TEVA", "XNAS:ZZZZ"]}
        )
        snapshot = live_socket.receive_json()
    assert snapshot["type"] == "snapshot"
    assert [quote["instrument_id"] for quote in snapshot["quotes"]] == ["XNAS:AAPL", "XTAE:TEVA"]
    assert snapshot["unpriced_instrument_ids"] == []
    assert snapshot["unknown_instrument_ids"] == ["XNAS:ZZZZ"]


def test_snapshot_separates_priced_unpriced_and_unknown_instruments(
    open_client: TestClientFactory,
) -> None:
    """With Tel Aviv set to have no prices (M2's state until a compliant source exists), a
    known Tel Aviv stock is unpriced, while an unknown ticker on that market stays unknown."""
    client = open_client(markets_without_prices=frozenset({"XTAE"}))
    watched_ids = [
        "XTAE:TEVA",
        "XNAS:AAPL",
        "XNAS:ZZZZ",
        "XTAE:TEVA",
        "XTAE:ZZZZ",
        "XNAS:AAPL",
        "XTAE:LUMI",
        "XNAS:ZZZZ",
    ]
    with client.websocket_connect("/api/live") as live_socket:
        live_socket.send_json({"type": "watch", "instrument_ids": watched_ids})
        snapshot = live_socket.receive_json()
    assert [quote["instrument_id"] for quote in snapshot["quotes"]] == ["XNAS:AAPL"]
    assert snapshot["unpriced_instrument_ids"] == ["XTAE:TEVA", "XTAE:LUMI"]
    assert snapshot["unknown_instrument_ids"] == ["XNAS:ZZZZ", "XTAE:ZZZZ"]


@pytest.mark.parametrize("scenario", [FixtureScenario.ISRAEL_MORNING, FixtureScenario.US_REGULAR])
def test_unpriced_instruments_never_tick(scenario: FixtureScenario) -> None:
    """Even while their market is open (Tel Aviv trades in the Israel morning)."""
    gateway = FixtureMarketDataGateway(
        scenario=scenario,
        tick_interval_seconds=0,
        random_seed=7,
        markets_without_prices=frozenset({"XTAE"}),
    )
    subscription = gateway.open_subscription()
    subscription.replace_instruments(["XTAE:TEVA", "XTAE:LUMI", "XNAS:AAPL"])
    moved_ids = {
        quote.instrument_id for _ in range(30) for quote in gateway.publish_simulated_tick()
    }
    subscription.close()
    assert moved_ids == {"XNAS:AAPL"}


def test_each_watch_replaces_the_previous_set(client: TestClient) -> None:
    with client.websocket_connect("/api/live") as live_socket:
        live_socket.send_json({"type": "watch", "instrument_ids": ["XNAS:AAPL"]})
        live_socket.receive_json()
        live_socket.send_json({"type": "watch", "instrument_ids": ["XNAS:MSFT", "XNAS:MSFT"]})
        second_snapshot = live_socket.receive_json()
    assert [quote["instrument_id"] for quote in second_snapshot["quotes"]] == ["XNAS:MSFT"]


@pytest.mark.parametrize(
    "malformed_message",
    [
        "not json",
        '{"type": "subscribe", "instrument_ids": ["XNAS:AAPL"]}',
        '{"type": "watch", "instrument_ids": ["TEVA.TA"]}',
    ],
)
def test_malformed_message_gets_an_error_and_the_connection_survives(
    client: TestClient, malformed_message: str
) -> None:
    with client.websocket_connect("/api/live") as live_socket:
        live_socket.send_text(malformed_message)
        error_reply = live_socket.receive_json()
        live_socket.send_json({"type": "watch", "instrument_ids": ["XNAS:AAPL"]})
        follow_up = live_socket.receive_json()
    assert error_reply["type"] == "error"
    assert "MIC:TICKER" in error_reply["message"]
    assert follow_up["type"] == "snapshot"


def test_simulated_ticks_reach_watching_pages(open_client: TestClientFactory) -> None:
    client = open_client(scenario=FixtureScenario.US_REGULAR, tick_interval_seconds=0.02)
    with client.websocket_connect("/api/live") as live_socket:
        live_socket.send_json({"type": "watch", "instrument_ids": ["XNAS:AAPL", "XNAS:MSFT"]})
        snapshot = live_socket.receive_json()
        update = live_socket.receive_json()
    assert snapshot["type"] == "snapshot"
    assert update["type"] == "updates"
    assert {quote["instrument_id"] for quote in update["quotes"]} <= {"XNAS:AAPL", "XNAS:MSFT"}


def test_closed_markets_do_not_tick() -> None:
    gateway = FixtureMarketDataGateway(
        scenario=FixtureScenario.WEEKEND, tick_interval_seconds=0, random_seed=7
    )
    subscription = gateway.open_subscription()
    subscription.replace_instruments(["XNAS:AAPL", "XTAE:TEVA"])
    assert gateway.publish_simulated_tick() == []
    subscription.close()


US_FIXTURE_IDS = sorted(
    instrument_id for instrument_id in load_fixture_instruments() if instrument_id[:4] != "XTAE"
)
NO_TRADE_SINCE_CLOSE_IDS = {
    instrument_id
    for instrument_id, instrument in load_fixture_instruments().items()
    if instrument.extended_change_percent is None and instrument_id in US_FIXTURE_IDS
}


def _instruments_moved_by_ticks(scenario: FixtureScenario, tick_count: int) -> set[str]:
    gateway = FixtureMarketDataGateway(scenario=scenario, tick_interval_seconds=0, random_seed=7)
    subscription = gateway.open_subscription()
    subscription.replace_instruments(US_FIXTURE_IDS)
    moved_ids: set[str] = set()
    for _ in range(tick_count):
        moved_ids.update(quote.instrument_id for quote in gateway.publish_simulated_tick())
    subscription.close()
    return moved_ids


@pytest.mark.parametrize(
    "scenario",
    [FixtureScenario.US_POST_MARKET, FixtureScenario.ISRAEL_MORNING, FixtureScenario.US_PRE_MARKET],
)
def test_instruments_without_an_after_hours_trade_do_not_tick_in_extended_hours(
    scenario: FixtureScenario,
) -> None:
    """They stand for stocks nobody trades after hours; one tick would switch them to the
    move since the close, and the state the page must show would vanish."""
    assert NO_TRADE_SINCE_CLOSE_IDS  # the fixture data has some
    moved_ids = _instruments_moved_by_ticks(scenario, tick_count=60)
    assert moved_ids == set(US_FIXTURE_IDS) - NO_TRADE_SINCE_CLOSE_IDS


def test_every_open_instrument_ticks_in_the_regular_session() -> None:
    assert _instruments_moved_by_ticks(FixtureScenario.US_REGULAR, tick_count=60) == set(
        US_FIXTURE_IDS
    )


def test_ticks_only_reach_subscriptions_watching_the_instrument() -> None:
    gateway = FixtureMarketDataGateway(
        scenario=FixtureScenario.US_REGULAR, tick_interval_seconds=0, random_seed=7
    )
    watching_apple = gateway.open_subscription()
    watching_apple.replace_instruments(["XNAS:AAPL"])
    watching_teva = gateway.open_subscription()
    watching_teva.replace_instruments(["XTAE:TEVA"])  # Tel Aviv is closed in this scenario

    changed_quotes = gateway.publish_simulated_tick()

    assert [quote.instrument_id for quote in changed_quotes] == ["XNAS:AAPL"]
    assert watching_apple._pending_quotes_by_id.keys() == {"XNAS:AAPL"}
    assert not watching_teva._pending_quotes_by_id


def test_disconnecting_releases_the_subscription(client: TestClient) -> None:
    """A closed page must stop costing the server anything (verified on a real uvicorn
    server too, for both graceful closes and dropped connections)."""
    market_data_gateway = client.app.state.market_data_gateway  # type: ignore[attr-defined]
    with client.websocket_connect("/api/live") as live_socket:
        live_socket.send_json({"type": "watch", "instrument_ids": ["XNAS:AAPL"]})
        live_socket.receive_json()
        assert len(market_data_gateway._subscriptions) == 1
    assert len(market_data_gateway._subscriptions) == 0


class _SlowSnapshotGateway(FixtureMarketDataGateway):
    """Reads its prices, then takes a while to answer, as a real provider-backed gateway can.

    Ticks keep arriving during the pause, which is exactly when an update could overtake the
    snapshot or a stale snapshot could overwrite a newer price.
    """

    async def fetch_latest_quotes(self, instrument_ids: Sequence[str]) -> QuoteLookup:
        quote_lookup = await super().fetch_latest_quotes(instrument_ids)
        await asyncio.sleep(0.05)
        return quote_lookup


def _receive_messages(live_socket: WebSocketTestSession, count: int) -> list[dict[str, Any]]:
    return [live_socket.receive_json() for _ in range(count)]


def test_snapshot_comes_first_and_prices_never_go_back_in_time() -> None:
    gateway = _SlowSnapshotGateway(
        scenario=FixtureScenario.US_REGULAR, tick_interval_seconds=0.005, random_seed=7
    )
    app = create_app(make_test_settings(), market_data_gateway=gateway)
    first_watch = ["XNAS:AAPL", "XNAS:MSFT", "XNAS:NVDA"]
    second_watch = ["XNAS:AAPL", "XNAS:GOOGL"]
    with TestClient(app) as client, client.websocket_connect("/api/live") as live_socket:
        live_socket.send_json({"type": "watch", "instrument_ids": first_watch})
        first_messages = _receive_messages(live_socket, 25)
        live_socket.send_json({"type": "watch", "instrument_ids": second_watch})
        second_messages = _receive_messages(live_socket, 40)

    assert first_messages[0]["type"] == "snapshot"
    # Updates already in flight when the second watch was sent may belong to the first set;
    # everything from the second snapshot on must belong to the second set.
    second_snapshot_index = next(
        index for index, message in enumerate(second_messages) if message["type"] == "snapshot"
    )
    for message in second_messages[:second_snapshot_index]:
        assert {quote["instrument_id"] for quote in message["quotes"]} <= set(first_watch)
    for message in second_messages[second_snapshot_index + 1 :]:
        assert {quote["instrument_id"] for quote in message["quotes"]} <= set(second_watch)

    newest_priced_at_by_id: dict[str, str] = {}
    for message in first_messages + second_messages:
        for quote in message["quotes"]:
            previous_priced_at = newest_priced_at_by_id.get(quote["instrument_id"])
            if message["type"] == "updates" and previous_priced_at is not None:
                assert quote["priced_at"] >= previous_priced_at, "update older than what was sent"
            newest_priced_at_by_id[quote["instrument_id"]] = quote["priced_at"]


def test_binary_frame_gets_an_error_and_the_connection_survives(client: TestClient) -> None:
    with client.websocket_connect("/api/live") as live_socket:
        live_socket.send_bytes(b'{"type": "watch", "instrument_ids": ["XNAS:AAPL"]}')
        error_reply = live_socket.receive_json()
        live_socket.send_json({"type": "watch", "instrument_ids": ["XNAS:AAPL"]})
        follow_up = live_socket.receive_json()
    assert error_reply == {"type": "error", "message": BINARY_FRAME_EXPLANATION}
    assert follow_up["type"] == "snapshot"


def test_watching_more_than_the_limit_is_refused(client: TestClient) -> None:
    too_many_ids = [
        f"XNAS:T{number}" for number in range(MAX_WATCHED_INSTRUMENTS_PER_CONNECTION + 1)
    ]
    with client.websocket_connect("/api/live") as live_socket:
        live_socket.send_json({"type": "watch", "instrument_ids": too_many_ids})
        reply = live_socket.receive_json()
    assert reply["type"] == "error"


def test_subscription_keeps_only_the_latest_quote_per_instrument() -> None:
    gateway = FixtureMarketDataGateway(
        scenario=FixtureScenario.US_REGULAR, tick_interval_seconds=0, random_seed=7
    )
    subscription = gateway.open_subscription()
    subscription.replace_instruments(["XNAS:AAPL"])
    [apple_quote] = asyncio.run(gateway.fetch_latest_quotes(["XNAS:AAPL"])).quotes
    older_quote = apple_quote.model_copy(update={"last_price": 100.0})
    newer_quote = apple_quote.model_copy(update={"last_price": 101.0})
    subscription.offer(older_quote)
    subscription.offer(newer_quote)

    assert asyncio.run(subscription.next_updates()) == [newer_quote]


def _publish_quotes(gateway: FixtureMarketDataGateway, quotes: list[Quote]) -> None:
    for quote in quotes:
        gateway.publish_quote(quote)


def test_session_change_without_a_new_trade_reaches_the_page(client: TestClient) -> None:
    """At 16:00 a thinly traded stock enters post-market with no new trade: same priced_at,
    new session and baseline. The page must still receive it, or the tile stays undimmed."""
    market_data_gateway = client.app.state.market_data_gateway  # type: ignore[attr-defined]
    with client.websocket_connect("/api/live") as live_socket:
        live_socket.send_json({"type": "watch", "instrument_ids": ["XNAS:AAPL", "XNAS:MSFT"]})
        snapshot = live_socket.receive_json()
        apple_quote, microsoft_quote = (Quote.model_validate(quote) for quote in snapshot["quotes"])
        apple_enters_post_market = apple_quote.model_copy(
            update={"session": TradingSession.POST_MARKET, "baseline_close": apple_quote.last_price}
        )
        microsoft_trades = microsoft_quote.model_copy(
            update={
                "last_price": microsoft_quote.last_price + 1,
                "priced_at": microsoft_quote.priced_at + timedelta(seconds=1),
            }
        )
        client.portal.call(  # type: ignore[union-attr]
            _publish_quotes, market_data_gateway, [apple_enters_post_market, microsoft_trades]
        )
        update = live_socket.receive_json()
    sessions_by_id = {quote["instrument_id"]: quote["session"] for quote in update["quotes"]}
    assert sessions_by_id == {"XNAS:AAPL": "post_market", "XNAS:MSFT": "regular"}
