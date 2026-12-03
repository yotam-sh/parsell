"""FastAPI dependencies shared by HTTP and WebSocket routes.

``HTTPConnection`` is the common base of ``Request`` and ``WebSocket``, so the same
dependencies serve both kinds of route.
"""

from typing import Annotated, cast

from fastapi import Depends
from starlette.requests import HTTPConnection

from parsell.config import Settings
from parsell.market_data.gateway import MarketDataGateway


def get_market_data_gateway(connection: HTTPConnection) -> MarketDataGateway:
    """The gateway created at startup (see ``parsell.app``)."""
    return cast(MarketDataGateway, connection.app.state.market_data_gateway)


def get_settings(connection: HTTPConnection) -> Settings:
    """The settings the app was created with."""
    return cast(Settings, connection.app.state.settings)


MarketDataGatewayDependency = Annotated[MarketDataGateway, Depends(get_market_data_gateway)]
SettingsDependency = Annotated[Settings, Depends(get_settings)]
