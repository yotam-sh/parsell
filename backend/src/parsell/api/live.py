"""Live quote stream over a WebSocket at ``/api/live``.

Protocol (full description in docs/api/contract.md):

- The client sends ``watch`` messages listing **every** instrument the page currently shows.
  Each message replaces the previous list, so the client never tracks additions and removals.
- The server answers each ``watch`` with a ``snapshot`` of the latest quotes (and the
  identifiers it knows but cannot price, and those it does not know), then streams
  ``updates`` batches as prices change.
- An unusable message (malformed JSON, wrong shape, a binary frame) gets an ``error`` reply;
  the connection stays open.

Ordering guarantees, which hold however long the data source takes to answer:

- After a ``watch``, its ``snapshot`` is the next message the page receives.
- After that, ``updates`` only carry instruments in the current watch set, and are never
  older than what the page already has for that instrument.

One connection per page. The server shares price data across all connections, so many
viewers of the same instrument cost no more provider requests than one (ADR 0003).
"""

from collections.abc import Awaitable, Callable, Sequence
from datetime import datetime
from functools import partial
from typing import Annotated, Literal

import anyio
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import Field, ValidationError

from parsell.api.dependencies import MarketDataGatewayDependency
from parsell.market_data.gateway import MarketDataGateway, QuoteSubscription
from parsell.market_data.instruments import InstrumentId
from parsell.market_data.quotes import Quote
from parsell.models import ParsellModel

MAX_WATCHED_INSTRUMENTS_PER_CONNECTION = 250
"""Above the largest board (200 instruments, ADR 0007), with headroom for transitions."""

router = APIRouter()


class WatchInstrumentsMessage(ParsellModel):
    """Client to server: the complete set of instruments this page shows right now."""

    type: Literal["watch"]
    instrument_ids: list[InstrumentId] = Field(max_length=MAX_WATCHED_INSTRUMENTS_PER_CONNECTION)
    """At most 250 entries, duplicates included. An empty list watches nothing."""


class QuoteSnapshotMessage(ParsellModel):
    """Server to client: the state of a newly watched set, sent once per ``watch``.

    Every watched identifier appears in exactly one of ``quotes``,
    ``unpriced_instrument_ids`` and ``unknown_instrument_ids``, each in request order with
    duplicates collapsed.
    """

    type: Literal["snapshot"] = "snapshot"
    quotes: list[Quote]
    """Latest quotes of the watched instruments that have a price."""

    unpriced_instrument_ids: list[str]
    """Known instruments with no price right now, for example a market without a price
    source yet. Keep their tiles and show that no price is available; never treat them as
    unknown. A later ``updates`` message may bring a quote for one, applied as usual."""

    unknown_instrument_ids: list[str]
    """Requested identifiers the data source does not know (for example, delisted or
    mistyped). The page may remove them from its board."""


class QuoteUpdatesMessage(ParsellModel):
    """Server to client: quotes that changed since the previous message."""

    type: Literal["updates"] = "updates"
    quotes: list[Quote]


class LiveErrorMessage(ParsellModel):
    """Server to client: the last client message could not be used."""

    type: Literal["error"] = "error"
    message: str


ServerMessage = QuoteSnapshotMessage | QuoteUpdatesMessage | LiveErrorMessage

LiveServerMessage = Annotated[ServerMessage, Field(discriminator="type")]
"""Every message the server sends, discriminated by ``type``."""

INVALID_WATCH_MESSAGE_EXPLANATION = (
    'Expected {"type": "watch", "instrument_ids": [...]} with at most '
    f"{MAX_WATCHED_INSTRUMENTS_PER_CONNECTION} identifiers in MIC:TICKER form."
)
BINARY_FRAME_EXPLANATION = "Binary frames are not supported; send JSON as a text frame."


class _LiveConnection:
    """One page's socket.

    Two tasks write to it (watch answers and forwarded updates), so every send goes through
    one lock. ``send_when_ready`` holds the lock while a message is *built*, not only while it
    is sent, so a snapshot can keep updates from overtaking it. The connection also remembers
    the newest price time it has sent per watched instrument, so no update can step a page
    back to an older price, whatever order the two tasks run in.
    """

    def __init__(self, websocket: WebSocket) -> None:
        self._websocket = websocket
        self._send_lock = anyio.Lock()
        self._newest_sent_priced_at_by_id: dict[InstrumentId, datetime] = {}

    async def send(self, message: ServerMessage) -> None:
        async with self._send_lock:
            await self._send_now(message)

    async def send_when_ready(
        self, build_message: Callable[[], Awaitable[ServerMessage | None]]
    ) -> None:
        """Build and send one message while holding back every other message.

        ``build_message`` may return ``None`` to send nothing.
        """
        async with self._send_lock:
            message = await build_message()
            if message is not None:
                await self._send_now(message)

    def is_not_older_than_sent(self, quote: Quote) -> bool:
        """Whether ``quote`` is at least as recent as what this page has for its instrument.

        Equal times must pass: a quote can change without a new trade (at 16:00 a stock moves
        from the regular session to post-market with the same last trade time), and that
        session change must reach the page. Re-sending an unchanged quote is harmless.
        """
        newest_sent_priced_at = self._newest_sent_priced_at_by_id.get(quote.instrument_id)
        return newest_sent_priced_at is None or quote.priced_at >= newest_sent_priced_at

    async def _send_now(self, message: ServerMessage) -> None:
        """Send while the caller holds the send lock, recording which prices went out."""
        await self._websocket.send_text(message.model_dump_json())
        if isinstance(message, QuoteSnapshotMessage):
            # A snapshot defines the new watch set: forget instruments outside it, so the
            # record stays as small as the page's board however long the connection lives.
            self._newest_sent_priced_at_by_id = {
                quote.instrument_id: quote.priced_at for quote in message.quotes
            }
        elif isinstance(message, QuoteUpdatesMessage):
            for quote in message.quotes:
                self._newest_sent_priced_at_by_id[quote.instrument_id] = quote.priced_at

    async def receive_client_text(self) -> str | None:
        """Wait for the next client frame: its text, or ``None`` for a binary frame.

        Raises:
            WebSocketDisconnect: when the page goes away.
        """
        frame = await self._websocket.receive()
        if frame["type"] == "websocket.disconnect":
            raise WebSocketDisconnect(code=frame.get("code", 1000), reason=frame.get("reason"))
        frame_text = frame.get("text")
        return frame_text if isinstance(frame_text, str) else None


@router.websocket("/api/live")
async def stream_live_quotes(
    websocket: WebSocket, market_data_gateway: MarketDataGatewayDependency
) -> None:
    """Stream quotes for whatever the page says it is showing, until it disconnects."""
    await websocket.accept()
    connection = _LiveConnection(websocket)
    subscription = market_data_gateway.open_subscription()
    try:
        # anyio, the concurrency library Starlette is built on, rather than asyncio.TaskGroup:
        # anyio's task group behaves correctly inside anyio cancel scopes (Starlette's test
        # client runs every app in one), where asyncio.TaskGroup let the cancellation escape.
        async with anyio.create_task_group() as task_group:
            task_group.start_soon(_forward_quote_updates, connection, subscription)
            task_group.start_soon(
                _answer_watch_requests, connection, subscription, market_data_gateway
            )
    except* WebSocketDisconnect:
        # The page closed or navigated away. The task group has already cancelled the
        # other task; only the subscription needs releasing, which ``finally`` does.
        pass
    finally:
        subscription.close()


async def _answer_watch_requests(
    connection: _LiveConnection,
    subscription: QuoteSubscription,
    market_data_gateway: MarketDataGateway,
) -> None:
    while True:
        client_text = await connection.receive_client_text()
        if client_text is None:
            await connection.send(LiveErrorMessage(message=BINARY_FRAME_EXPLANATION))
            continue
        try:
            watch_request = WatchInstrumentsMessage.model_validate_json(client_text)
        except ValidationError:
            await connection.send(LiveErrorMessage(message=INVALID_WATCH_MESSAGE_EXPLANATION))
            continue
        requested_instrument_ids = list(dict.fromkeys(watch_request.instrument_ids))
        await connection.send_when_ready(
            partial(
                _watch_and_build_snapshot,
                requested_instrument_ids,
                subscription,
                market_data_gateway,
            )
        )


async def _watch_and_build_snapshot(
    requested_instrument_ids: Sequence[InstrumentId],
    subscription: QuoteSubscription,
    market_data_gateway: MarketDataGateway,
) -> QuoteSnapshotMessage:
    """Switch the subscription to the new set, then read the snapshot.

    Runs while the send lock is held. Watching before reading means any price change during
    the read is buffered by the subscription and sent after the snapshot, so the page never
    sees an update overtaken by an older snapshot.
    """
    subscription.replace_instruments(requested_instrument_ids)
    quote_lookup = await market_data_gateway.fetch_latest_quotes(requested_instrument_ids)
    return QuoteSnapshotMessage(
        quotes=list(quote_lookup.quotes),
        unpriced_instrument_ids=list(quote_lookup.unpriced_instrument_ids),
        unknown_instrument_ids=list(quote_lookup.unknown_instrument_ids),
    )


async def _forward_quote_updates(
    connection: _LiveConnection, subscription: QuoteSubscription
) -> None:
    while True:
        changed_quotes = await subscription.next_updates()
        if changed_quotes:
            await connection.send_when_ready(
                partial(_build_updates_worth_sending, changed_quotes, subscription, connection)
            )


async def _build_updates_worth_sending(
    changed_quotes: Sequence[Quote],
    subscription: QuoteSubscription,
    connection: _LiveConnection,
) -> QuoteUpdatesMessage | None:
    """Keep only quotes the page still watches and that are not older than what it has.

    Runs while the send lock is held. The batch may have waited behind a snapshot: the new
    watch set may exclude some of its instruments, and the snapshot may already carry newer
    prices for others.
    """
    quotes_worth_sending = [
        quote
        for quote in changed_quotes
        if quote.instrument_id in subscription.instrument_ids
        and connection.is_not_older_than_sent(quote)
    ]
    return QuoteUpdatesMessage(quotes=quotes_worth_sending) if quotes_worth_sending else None
