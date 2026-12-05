"""Shared test fixtures.

Every test app runs in fixture data mode and ignores the developer's .env file, so tests
never call real providers or depend on local keys.
"""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from parsell.app import create_app
from parsell.market_data.fixtures.scenarios import FixtureScenario
from tests.support import TestClientFactory, make_test_settings


@pytest.fixture
def open_client() -> Iterator[TestClientFactory]:
    """Factory for started test clients; every client is shut down after the test."""
    opened_clients: list[TestClient] = []

    def open_started_client(
        scenario: FixtureScenario = FixtureScenario.US_REGULAR,
        tick_interval_seconds: float = 0,
        markets_without_prices: frozenset[str] = frozenset(),
    ) -> TestClient:
        settings = make_test_settings(scenario, tick_interval_seconds, markets_without_prices)
        client = TestClient(create_app(settings))
        client.__enter__()  # runs startup, including the gateway's background work
        opened_clients.append(client)
        return client

    yield open_started_client
    for client in opened_clients:
        client.__exit__(None, None, None)


@pytest.fixture
def client(open_client: TestClientFactory) -> TestClient:
    """A started client in the US regular-session scenario with frozen prices."""
    return open_client()
