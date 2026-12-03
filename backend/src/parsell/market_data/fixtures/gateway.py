"""Fixture implementation of ``MarketDataGateway``: sample data with simulated live ticks.

Quotes are derived from ``instruments.json`` according to the session each instrument is in
during the configured scenario, following the change-% baseline rules in
docs/domain/market-sessions.md. While a page watches instruments, a background loop nudges
the prices of a few tradable ones at a fixed interval, so live updates can be developed and
tested without any provider.
"""

import asyncio
import random
from collections.abc import Callable, Collection, Iterable, Sequence
from contextlib import suppress
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from importlib import resources

from pydantic import Field

from parsell.market_data.fixtures.scenarios import (
    TEL_AVIV_MARKET_IDENTIFIER_CODE,
    FixtureScenario,
    session_in_scenario,
)
from parsell.market_data.instruments import (
    InstrumentId,
    InstrumentMatch,
    InstrumentProfile,
    InstrumentType,
    split_instrument_id,
)
from parsell.market_data.quotes import (
    EXTENDED_HOURS_SESSIONS,
    Freshness,
    Quote,
    TradingSession,
    percent_change,
)
from parsell.models import ParsellModel

FIXTURE_PROVIDER_NAME = "fixtures"

TEL_AVIV_FIXTURE_DELAY_MINUTES = 15
"""Tel Aviv fixture quotes are labelled as delayed, as the free sources are expected to be,
so the UI's delayed-data treatment is exercised."""

CLOSED_MARKET_PRICE_AGE = timedelta(hours=3)
"""How old a closed market's last price appears. Illustrative: only being in the past matters."""

REGULAR_SESSION_TICK_VOLATILITY = 0.0008
EXTENDED_HOURS_TICK_VOLATILITY = 0.0004
"""Standard deviation of one simulated tick, as a fraction of price. Extended hours move less."""

SHARE_OF_INSTRUMENTS_MOVING_PER_TICK = 0.3
"""Not every watched instrument trades on every tick, as in a real market."""


class _FixtureInstrumentRecord(ParsellModel):
    """One instrument as stored in ``instruments.json``."""

    instrument_id: InstrumentId
    name: str
    exchange_name: str
    instrument_type: InstrumentType
    currency_code: str
    sector: str | None
    market_cap_usd: float | None
    previous_close: float = Field(gt=0)
    """Close of the regular session before the most recent one."""
    regular_change_percent: float
    """Move of the most recent regular session."""
    extended_change_percent: float
    """Move after the most recent regular close, used in extended-hours scenarios."""


class _FixtureFile(ParsellModel):
    notice: str
    instruments: list[_FixtureInstrumentRecord]


@dataclass(frozen=True)
class _FixtureInstrument:
    profile: InstrumentProfile
    previous_close: float
    regular_change_percent: float
    extended_change_percent: float

    @property
    def most_recent_regular_close(self) -> float:
        return self.previous_close * (1 + self.regular_change_percent / 100)


def load_fixture_instruments() -> dict[InstrumentId, _FixtureInstrument]:
    """Read and validate the bundled sample instruments, keyed by identifier."""
    fixture_text = (
        resources.files("parsell.market_data.fixtures")
        .joinpath("instruments.json")
        .read_text(encoding="utf-8")
    )
    fixture_file = _FixtureFile.model_validate_json(fixture_text)
    instruments_by_id: dict[InstrumentId, _FixtureInstrument] = {}
    for record in fixture_file.instruments:
        market_identifier_code, ticker = split_instrument_id(record.instrument_id)
        profile = InstrumentProfile(
            instrument_id=record.instrument_id,
            ticker=ticker,
            market_identifier_code=market_identifier_code,
            name=record.name,
            exchange_name=record.exchange_name,
            instrument_type=record.instrument_type,
            currency_code=record.currency_code,
            sector=record.sector,
            market_cap_usd=record.market_cap_usd,
        )
        instruments_by_id[record.instrument_id] = _FixtureInstrument(
            profile=profile,
            previous_close=record.previous_close,
            regular_change_percent=record.regular_change_percent,
            extended_change_percent=record.extended_change_percent,
        )
    return instruments_by_id


class FixtureQuoteSubscription:
    """Coalescing update buffer for one page's watched instruments.

    Only the latest quote per instrument is kept between reads, so a slow reader receives
    fresh prices instead of a growing backlog.
    """

    def __init__(self, on_close: Callable[[FixtureQuoteSubscription], None]) -> None:
        self._watched_instrument_ids: frozenset[InstrumentId] = frozenset()
        self._pending_quotes_by_id: dict[InstrumentId, Quote] = {}
        self._updates_available = asyncio.Event()
        self._on_close = on_close
        self._is_closed = False

    @property
    def instrument_ids(self) -> frozenset[InstrumentId]:
        return self._watched_instrument_ids

    def replace_instruments(self, instrument_ids: Collection[InstrumentId]) -> None:
        self._watched_instrument_ids = frozenset(instrument_ids)
        for unwatched_id in self._pending_quotes_by_id.keys() - self._watched_instrument_ids:
            del self._pending_quotes_by_id[unwatched_id]

    def offer(self, quote: Quote) -> None:
        """Buffer ``quote`` if this subscription watches its instrument."""
        if quote.instrument_id in self._watched_instrument_ids:
            self._pending_quotes_by_id[quote.instrument_id] = quote
            self._updates_available.set()

    async def next_updates(self) -> list[Quote]:
        await self._updates_available.wait()
        self._updates_available.clear()
        updated_quotes = list(self._pending_quotes_by_id.values())
        self._pending_quotes_by_id.clear()
        return updated_quotes

    def close(self) -> None:
        if not self._is_closed:
            self._is_closed = True
            self._on_close(self)


class FixtureMarketDataGateway:
    """Serves bundled sample data through the same interface live providers will use."""

    def __init__(
        self,
        scenario: FixtureScenario,
        tick_interval_seconds: float,
        random_seed: int,
    ) -> None:
        """Prepare quotes for ``scenario``.

        Args:
            scenario: The simulated moment of the trading week.
            tick_interval_seconds: Seconds between simulated price moves; 0 freezes prices,
                which keeps screenshots and tests deterministic.
            random_seed: Seed for simulated price moves, so runs are repeatable.
        """
        self._scenario = scenario
        self._tick_interval_seconds = tick_interval_seconds
        self._random = random.Random(random_seed)
        self._instruments_by_id = load_fixture_instruments()
        reference_time = datetime.now(UTC)
        self._latest_quotes_by_id: dict[InstrumentId, Quote] = {
            instrument_id: self._build_initial_quote(instrument, reference_time)
            for instrument_id, instrument in self._instruments_by_id.items()
        }
        self._subscriptions: set[FixtureQuoteSubscription] = set()
        self._tick_task: asyncio.Task[None] | None = None

    async def start(self) -> None:
        if self._tick_interval_seconds > 0:
            self._tick_task = asyncio.create_task(self._run_tick_loop(), name="fixture-quote-ticks")

    async def stop(self) -> None:
        if self._tick_task is not None:
            self._tick_task.cancel()
            with suppress(asyncio.CancelledError):
                await self._tick_task
            self._tick_task = None

    async def search_instruments(self, query: str, limit: int) -> list[InstrumentMatch]:
        """Rank exact ticker matches first, then ticker prefixes, then name matches."""
        normalized_query = query.strip().casefold()
        if not normalized_query:
            return []
        ranked_matches: list[tuple[int, str, InstrumentMatch]] = []
        for instrument in self._instruments_by_id.values():
            profile = instrument.profile
            ticker = profile.ticker.casefold()
            if ticker == normalized_query:
                match_rank = 0
            elif ticker.startswith(normalized_query):
                match_rank = 1
            elif normalized_query in profile.name.casefold():
                match_rank = 2
            else:
                continue
            ranked_matches.append((match_rank, profile.ticker, profile.as_match()))
        ranked_matches.sort(key=lambda ranked: (ranked[0], ranked[1]))
        return [match for _, _, match in ranked_matches[:limit]]

    async def fetch_profiles(
        self, instrument_ids: Sequence[InstrumentId]
    ) -> list[InstrumentProfile]:
        return [
            self._instruments_by_id[instrument_id].profile
            for instrument_id in _unique_in_order(instrument_ids)
            if instrument_id in self._instruments_by_id
        ]

    async def fetch_latest_quotes(self, instrument_ids: Sequence[InstrumentId]) -> list[Quote]:
        latest_quotes = [
            self._latest_quotes_by_id[instrument_id]
            for instrument_id in _unique_in_order(instrument_ids)
            if instrument_id in self._latest_quotes_by_id
        ]
        if self._tick_interval_seconds == 0:
            # Frozen prices (screenshots) must still look freshly priced; otherwise every
            # tile would turn stale as the process ages (staleness rule, market-sessions.md).
            reference_time = datetime.now(UTC)
            latest_quotes = [
                quote.model_copy(update={"priced_at": _priced_at_for(quote, reference_time)})
                for quote in latest_quotes
            ]
        return latest_quotes

    def open_subscription(self) -> FixtureQuoteSubscription:
        subscription = FixtureQuoteSubscription(on_close=self._subscriptions.discard)
        self._subscriptions.add(subscription)
        return subscription

    def publish_simulated_tick(self) -> list[Quote]:
        """Move the prices of some watched, tradable instruments and notify subscribers.

        Called by the background loop; public so tests can drive ticks deterministically.
        Returns the quotes that changed.
        """
        watched_instrument_ids: set[InstrumentId] = set()
        for subscription in self._subscriptions:
            watched_instrument_ids.update(subscription.instrument_ids)
        tradable_instrument_ids = sorted(
            instrument_id
            for instrument_id in watched_instrument_ids
            if instrument_id in self._latest_quotes_by_id
            and self._latest_quotes_by_id[instrument_id].session is not TradingSession.CLOSED
        )
        if not tradable_instrument_ids:
            return []
        moving_count = max(
            1, round(len(tradable_instrument_ids) * SHARE_OF_INSTRUMENTS_MOVING_PER_TICK)
        )
        changed_quotes: list[Quote] = []
        for instrument_id in self._random.sample(tradable_instrument_ids, moving_count):
            moved_quote = self._move_price(self._latest_quotes_by_id[instrument_id])
            self.publish_quote(moved_quote)
            changed_quotes.append(moved_quote)
        return changed_quotes

    def publish_quote(self, quote: Quote) -> None:
        """Make ``quote`` the latest for its instrument and offer it to every subscription.

        Used by the tick loop; public so tests can publish specific changes, such as a
        session change without a new trade.
        """
        self._latest_quotes_by_id[quote.instrument_id] = quote
        for subscription in tuple(self._subscriptions):
            subscription.offer(quote)

    async def _run_tick_loop(self) -> None:
        while True:
            await asyncio.sleep(self._tick_interval_seconds)
            self.publish_simulated_tick()

    def _build_initial_quote(
        self, instrument: _FixtureInstrument, reference_time: datetime
    ) -> Quote:
        profile = instrument.profile
        session = session_in_scenario(self._scenario, profile.market_identifier_code)
        if session in EXTENDED_HOURS_SESSIONS:
            # Extended hours: measured from the most recent regular close (market-sessions.md).
            baseline_close = instrument.most_recent_regular_close
            last_price = baseline_close * (1 + instrument.extended_change_percent / 100)
        else:
            # Regular session, or closed: the most recent regular session's move.
            baseline_close = instrument.previous_close
            last_price = instrument.most_recent_regular_close
        freshness, delay_minutes = _freshness_for(profile.market_identifier_code)
        priced_at = _priced_at_from(session, delay_minutes, reference_time)
        return Quote(
            instrument_id=profile.instrument_id,
            last_price=round(last_price, 4),
            currency_code=profile.currency_code,
            baseline_close=round(baseline_close, 4),
            regular_session_change_percent=instrument.regular_change_percent,
            session=session,
            freshness=freshness,
            delay_minutes=delay_minutes,
            priced_at=priced_at,
            source_provider=FIXTURE_PROVIDER_NAME,
        )

    def _move_price(self, quote: Quote) -> Quote:
        volatility = (
            REGULAR_SESSION_TICK_VOLATILITY
            if quote.session is TradingSession.REGULAR
            else EXTENDED_HOURS_TICK_VOLATILITY
        )
        moved_price = round(quote.last_price * (1 + self._random.gauss(0, volatility)), 4)
        update: dict[str, object] = {
            "last_price": moved_price,
            "priced_at": datetime.now(UTC) - timedelta(minutes=quote.delay_minutes),
        }
        if quote.session is TradingSession.REGULAR:
            # During the regular session the regular move is the live move.
            update["regular_session_change_percent"] = percent_change(
                quote.baseline_close, moved_price
            )
        return quote.model_copy(update=update)


def _priced_at_from(
    session: TradingSession, delay_minutes: int, reference_time: datetime
) -> datetime:
    """A plausible venue time: the close for closed markets, otherwise just now (minus the
    source's designed delay)."""
    if session is TradingSession.CLOSED:
        return reference_time - CLOSED_MARKET_PRICE_AGE
    return reference_time - timedelta(minutes=delay_minutes)


def _priced_at_for(quote: Quote, reference_time: datetime) -> datetime:
    return _priced_at_from(quote.session, quote.delay_minutes, reference_time)


def _freshness_for(market_identifier_code: str) -> tuple[Freshness, int]:
    if market_identifier_code == TEL_AVIV_MARKET_IDENTIFIER_CODE:
        return Freshness.DELAYED, TEL_AVIV_FIXTURE_DELAY_MINUTES
    return Freshness.REAL_TIME, 0


def _unique_in_order(instrument_ids: Iterable[InstrumentId]) -> list[InstrumentId]:
    return list(dict.fromkeys(instrument_ids))
