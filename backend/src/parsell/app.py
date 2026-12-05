"""Application factory.

Run in development with:
    uv run uvicorn parsell.app:create_app --factory --reload
"""

import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI

from parsell import __version__
from parsell.api import boards, health, instruments, live, quotes
from parsell.api.openapi import build_openapi_schema
from parsell.config import DataMode, Settings
from parsell.market_data.fixtures.gateway import FixtureMarketDataGateway
from parsell.market_data.gateway import MarketDataGateway

logger = logging.getLogger("parsell")

FIXTURE_MODE_WARNING = (
    "Serving FIXTURE data: illustrative sample prices, NOT real market data "
    "(PARSELL_DATA_MODE=fixtures)."
)


class ParsellApp(FastAPI):
    """FastAPI with an OpenAPI document that also describes the live WebSocket messages."""

    def openapi(self) -> dict[str, Any]:
        if not self.openapi_schema:
            self.openapi_schema = build_openapi_schema(self)
        return self.openapi_schema


def build_market_data_gateway(settings: Settings) -> MarketDataGateway:
    """Choose the market-data implementation for the configured data mode.

    Raises:
        RuntimeError: when no data mode is configured.
        NotImplementedError: for live mode, which arrives with milestone M2.
    """
    if settings.required_data_mode() is DataMode.FIXTURES:
        return FixtureMarketDataGateway(
            scenario=settings.fixture_scenario,
            tick_interval_seconds=settings.fixture_tick_interval_seconds,
            random_seed=settings.fixture_random_seed,
            markets_without_prices=settings.fixture_markets_without_prices,
        )
    raise NotImplementedError(
        "Live market data arrives with milestone M2. Set PARSELL_DATA_MODE=fixtures for now."
    )


def create_app(
    settings: Settings | None = None,
    market_data_gateway: MarketDataGateway | None = None,
) -> ParsellApp:
    """Build the app.

    Args:
        settings: Defaults to reading the environment. Tests pass their own.
        market_data_gateway: Defaults to the one the data mode selects. Tests pass a
            purpose-built gateway (for example, one that answers slowly).
    """
    resolved_settings = settings if settings is not None else Settings()
    data_mode = resolved_settings.required_data_mode()  # fail at startup, not on first use
    resolved_gateway = (
        market_data_gateway
        if market_data_gateway is not None
        else build_market_data_gateway(resolved_settings)
    )

    @asynccontextmanager
    async def run_background_work(_: FastAPI) -> AsyncGenerator[None]:
        if data_mode is DataMode.FIXTURES:
            logger.warning(FIXTURE_MODE_WARNING)
        await resolved_gateway.start()
        try:
            yield
        finally:
            await resolved_gateway.stop()

    app = ParsellApp(
        title="Parsell API",
        version=__version__,
        description="Market data, boards and live quotes for the Parsell treemap.",
        lifespan=run_background_work,
        openapi_url="/api/openapi.json",
        docs_url="/api/docs",
        redoc_url=None,
    )
    app.state.settings = resolved_settings
    app.state.market_data_gateway = resolved_gateway
    for router_module in (health, instruments, quotes, boards, live):
        app.include_router(router_module.router)
    return app
