"""The example board every guest sees on the homepage (ADR 0007).

Defined on the server so its contents can change without a frontend release. About 20
well-known instruments mixing US and Tel Aviv stocks plus one ETF, so a first-time visitor
immediately sees what a cross-exchange board looks like.
"""

from parsell.boards.models import Board, BoardView
from parsell.market_data.gateway import MarketDataGateway
from parsell.market_data.instruments import InstrumentId

EXAMPLE_BOARD_TITLE = "Example board"

EXAMPLE_BOARD_INSTRUMENT_IDS: tuple[InstrumentId, ...] = (
    "XNAS:AAPL",
    "XNAS:MSFT",
    "XNAS:NVDA",
    "XNAS:GOOGL",
    "XNAS:AMZN",
    "XNAS:META",
    "XNAS:TSLA",
    "XNAS:AVGO",
    "XNYS:JPM",
    "XNYS:LLY",
    "XNYS:XOM",
    "ARCX:SPY",
    "XTAE:TEVA",
    "XTAE:LUMI",
    "XTAE:POLI",
    "XTAE:NICE",
    "XTAE:ESLT",
    "XTAE:ICL",
    "XTAE:DSCT",
    "XTAE:AZRG",
)


async def build_example_board(market_data_gateway: MarketDataGateway) -> Board:
    """Assemble the example board from current instrument profiles.

    Instruments the data source does not know are left out, so a provider gap shrinks the
    board instead of breaking the homepage.
    """
    profiles = await market_data_gateway.fetch_profiles(EXAMPLE_BOARD_INSTRUMENT_IDS)
    return Board(title=EXAMPLE_BOARD_TITLE, view=BoardView.BY_SECTOR, instruments=profiles)
