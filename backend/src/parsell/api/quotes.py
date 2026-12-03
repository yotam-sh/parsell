"""Quote snapshots over HTTP. Live updates use the WebSocket in ``parsell.api.live``."""

from typing import Annotated

from fastapi import APIRouter, Query

from parsell.api.dependencies import MarketDataGatewayDependency
from parsell.api.instruments import MAX_INSTRUMENTS_PER_REQUEST
from parsell.market_data.instruments import InstrumentId
from parsell.market_data.quotes import Quote

router = APIRouter(prefix="/api", tags=["quotes"])


@router.get("/quotes")
async def read_latest_quotes(
    market_data_gateway: MarketDataGatewayDependency,
    ids: Annotated[
        list[InstrumentId],
        Query(
            min_length=1,
            max_length=MAX_INSTRUMENTS_PER_REQUEST,
            description="Repeat the parameter per instrument: ?ids=XNAS:AAPL&ids=XTAE:TEVA",
        ),
    ],
) -> list[Quote]:
    """Latest quote per requested instrument, in request order; unknown ones are left out."""
    return await market_data_gateway.fetch_latest_quotes(ids)
