"""Board endpoints. Member boards arrive with accounts in milestone M5."""

from fastapi import APIRouter

from parsell.api.dependencies import MarketDataGatewayDependency
from parsell.boards.example_board import build_example_board
from parsell.boards.models import Board

router = APIRouter(prefix="/api/boards", tags=["boards"])


@router.get("/example")
async def read_example_board(market_data_gateway: MarketDataGatewayDependency) -> Board:
    """The board guests see on the homepage before customizing it."""
    return await build_example_board(market_data_gateway)
