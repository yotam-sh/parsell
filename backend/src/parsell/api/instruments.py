"""Instrument search and profiles."""

from typing import Annotated

from fastapi import APIRouter, Query

from parsell.api.dependencies import MarketDataGatewayDependency
from parsell.market_data.instruments import InstrumentId, InstrumentMatch, InstrumentProfile

MAX_SEARCH_RESULTS = 25
MAX_INSTRUMENTS_PER_REQUEST = 200
"""Matches the largest board a member can have (ADR 0007)."""

router = APIRouter(prefix="/api/instruments", tags=["instruments"])


@router.get("/search")
async def search_instruments(
    market_data_gateway: MarketDataGatewayDependency,
    query: Annotated[str, Query(min_length=1, max_length=50, description="Ticker or name.")],
    limit: Annotated[int, Query(ge=1, le=MAX_SEARCH_RESULTS)] = 10,
) -> list[InstrumentMatch]:
    """Find instruments across exchanges by ticker or company name, best matches first."""
    return await market_data_gateway.search_instruments(query, limit)


@router.get("/profiles")
async def read_instrument_profiles(
    market_data_gateway: MarketDataGatewayDependency,
    ids: Annotated[
        list[InstrumentId],
        Query(
            min_length=1,
            max_length=MAX_INSTRUMENTS_PER_REQUEST,
            description="Repeat the parameter per instrument: ?ids=XNAS:AAPL&ids=XTAE:TEVA",
        ),
    ],
) -> list[InstrumentProfile]:
    """Profiles (sector, market cap, ...) for the requested instruments, in request order.

    Unknown identifiers are left out of the response rather than failing the request.
    """
    return await market_data_gateway.fetch_profiles(ids)
