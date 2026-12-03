"""The seam between the web layer and wherever market data comes from.

The API depends only on ``MarketDataGateway``. Today it is implemented by the fixture
gateway (bundled sample data); milestone M2 adds the live implementation built from
provider adapters, the provider router and the quote service (ADR 0003). Neither the API
nor the frontend changes when that happens.
"""

from collections.abc import Collection, Sequence
from typing import Protocol

from parsell.market_data.instruments import InstrumentId, InstrumentMatch, InstrumentProfile
from parsell.market_data.quotes import Quote


class QuoteSubscription(Protocol):
    """Live price updates for the set of instruments one page is showing."""

    @property
    def instrument_ids(self) -> frozenset[InstrumentId]:
        """The instruments this subscription currently watches."""
        ...

    def replace_instruments(self, instrument_ids: Collection[InstrumentId]) -> None:
        """Watch exactly ``instrument_ids`` from now on, replacing the previous set."""
        ...

    async def next_updates(self) -> list[Quote]:
        """Wait for price changes and return the latest quote of each changed instrument.

        May return an empty list after the watched set changes; callers simply wait again.
        """
        ...

    def close(self) -> None:
        """Stop receiving updates. Safe to call more than once."""
        ...


class MarketDataGateway(Protocol):
    """Everything the API needs from market data."""

    async def start(self) -> None:
        """Begin background work (polling, streaming). Called once at app startup."""
        ...

    async def stop(self) -> None:
        """Stop background work. Called once at app shutdown."""
        ...

    async def search_instruments(self, query: str, limit: int) -> list[InstrumentMatch]:
        """Find instruments across exchanges by ticker or name, best matches first."""
        ...

    async def fetch_profiles(
        self, instrument_ids: Sequence[InstrumentId]
    ) -> list[InstrumentProfile]:
        """Return profiles for the known instruments among ``instrument_ids``, in request
        order. Unknown identifiers are left out rather than raising."""
        ...

    async def fetch_latest_quotes(self, instrument_ids: Sequence[InstrumentId]) -> list[Quote]:
        """Return the latest quote for the known instruments among ``instrument_ids``, in
        request order. Unknown identifiers are left out rather than raising."""
        ...

    def open_subscription(self) -> QuoteSubscription:
        """Open a live subscription that starts out watching nothing."""
        ...
