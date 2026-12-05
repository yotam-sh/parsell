"""The change-% baseline rule, applied to one trade at a time.

docs/domain/market-sessions.md ("Change % and its baseline") defines what a tile's color
measures in each session. This module is the one implementation of that rule for prices that
move: the fixture gateway's simulated ticks use it today, and milestone M2's quote service is
meant to run every live trade through it, so the two cannot drift apart.

The function is pure: the caller passes the current instant and the session calendar, so it
can be tested at every boundary without a clock.
"""

from datetime import datetime, timedelta

from parsell.market_data.instruments import split_instrument_id
from parsell.market_data.quotes import (
    EXTENDED_HOURS_SESSIONS,
    ChangeWindow,
    Quote,
    TradingSession,
    percent_change,
)
from parsell.market_data.session_calendar import SessionCalendar

_SMALLEST_TIME_STEP = timedelta(microseconds=1)
"""``datetime`` resolution: one step before an instant is the latest instant before it."""


def quote_after_trade(
    latest_quote: Quote,
    trade_price: float,
    traded_at: datetime,
    *,
    now: datetime,
    session_calendar: SessionCalendar,
) -> Quote:
    """Return the instrument's quote once a trade at ``trade_price`` is known.

    The rule, with ``close`` the most recent regular close at ``now``:

    - **Regular session now:** the baseline is ``close`` (the previous close), the change
      window is ``regular_session`` and ``regular_session_change_percent`` is the live move.
      This also covers the first trade of a new regular session after extended-hours trades,
      and a pre-market trade that arrives just after the open.
    - **Extended hours now, trade after** ``close``: the window is ``since_regular_close``
      with ``close`` as baseline. The first such trade switches a quote that had no trade
      since the close; later trades keep the baseline. ``regular_session_change_percent``
      stays the move of the session that ended at ``close``.
    - **Trade at or before** ``close`` (the closing print itself, or a regular-session trade
      that arrives after the close, as every late trade of a delayed source does): it belongs
      to the regular session that ended at ``close``, so the window is ``regular_session``
      and the baseline is the close before that session.
    - **Closed market now, trade after** ``close`` (a post-market trade that arrives just
      after Friday 20:00 New York, a print in TASE's end-of-trading phase): a closed market
      shows its last regular session's move, so the result is that view and the trade is
      dropped. The quote service must keep such a trade itself if a later extended session
      is to show it (an open question for M2, docs/api/contract.md).

    A trade older than ``latest_quote.priced_at`` is ignored, so a quote never steps back to
    an older price; a trade at the same instant is applied. The quote's session is the
    market's session at ``now`` (market-sessions.md), not at ``traded_at``.

    The price at ``close`` is read from ``latest_quote``: its ``baseline_close`` when it was
    priced after the close, otherwise its ``last_price``. So the quote service must hold a
    quote of the regular session (ideally the official close) before applying later trades.

    Args:
        latest_quote: The instrument's latest quote, labelled with any session.
        trade_price: Price of the trade, in major currency units.
        traded_at: When the trade happened at the venue (timezone-aware).
        now: The instant the new quote describes; later than ``traded_at`` by the source's
            delay and any latency (timezone-aware). A ``now`` before ``traded_at`` (clock
            skew) is treated as ``traded_at``.
        session_calendar: Decides the session at ``now`` and the most recent regular close.

    Returns:
        A new, validated quote; ``latest_quote`` itself when the trade is older than it, or
        when a trade from before today's regular session arrives during that session.

    Raises:
        UnknownMarketError: if the calendar does not know the instrument's market.
        CalendarCoverageError: if ``now`` or ``traded_at`` lies outside the calendar's data.
        pydantic.ValidationError: if ``trade_price`` is not positive.
    """
    if traded_at < latest_quote.priced_at:
        return latest_quote
    # A trade cannot be known before it happened. A server clock slightly behind the venue
    # would otherwise judge a trade stamped just after the close as a regular-session trade,
    # and every later after-hours trade would then measure from the wrong close (review of
    # 2026-12-05).
    now = max(now, traded_at)
    market_identifier_code, _ = split_instrument_id(latest_quote.instrument_id)
    session_now = session_calendar.active_session_for(market_identifier_code, now)
    close = session_calendar.most_recent_regular_close(market_identifier_code, now)

    if traded_at <= close:
        if session_now is TradingSession.REGULAR:
            # The trade predates the close before today's session, so it cannot change
            # what today's session shows.
            return latest_quote
        close_before_trade = session_calendar.most_recent_regular_close(
            market_identifier_code, traded_at - _SMALLEST_TIME_STEP
        )
        return _regular_session_quote(
            latest_quote,
            last_price=trade_price,
            baseline_close=_price_at_close(latest_quote, close_before_trade),
            priced_at=traded_at,
            session=session_now,
        )

    if session_now is TradingSession.REGULAR:
        return _regular_session_quote(
            latest_quote,
            last_price=trade_price,
            baseline_close=_price_at_close(latest_quote, close),
            priced_at=traded_at,
            session=session_now,
        )
    if session_now in EXTENDED_HOURS_SESSIONS:
        return _validated_copy(
            latest_quote,
            last_price=trade_price,
            baseline_close=_price_at_close(latest_quote, close),
            change_window=ChangeWindow.SINCE_REGULAR_CLOSE,
            regular_session_change_percent=_move_of_session_ending_at(latest_quote, close),
            session=session_now,
            priced_at=traded_at,
        )
    return _last_regular_session_view(latest_quote, close, session_now)


def _price_at_close(latest_quote: Quote, close: datetime) -> float:
    """The price at ``close``, as far as ``latest_quote`` tells.

    A quote priced after the close measures from it (``since_regular_close``, or a regular
    session that started after it), so its baseline is that close. A quote priced at or
    before the close holds the last price before it, which is the close.
    """
    if latest_quote.priced_at > close:
        return latest_quote.baseline_close
    return latest_quote.last_price


def _move_of_session_ending_at(latest_quote: Quote, close: datetime) -> float:
    """The move of the regular session that ended at ``close``, as far as the quote tells."""
    if latest_quote.priced_at > close:
        return latest_quote.regular_session_change_percent
    return latest_quote.change_percent


def _last_regular_session_view(
    latest_quote: Quote, close: datetime, session: TradingSession
) -> Quote:
    """The quote as a closed market shows it: the move of the session that ended at
    ``close``, with that close as the last price."""
    if latest_quote.priced_at <= close:
        return _regular_session_quote(
            latest_quote,
            last_price=latest_quote.last_price,
            baseline_close=latest_quote.baseline_close,
            priced_at=latest_quote.priced_at,
            session=session,
        )
    # A quote with trades after the close still carries that session's move (for the
    # tooltip), which gives back the close before it. The close's price was set at the close.
    price_at_close = latest_quote.baseline_close
    return _regular_session_quote(
        latest_quote,
        last_price=price_at_close,
        # Rounded like every price: the move is rounded to 4 decimals, so the division only
        # approximates the close, and the noise would otherwise reach the JSON.
        baseline_close=round(
            price_at_close / (1 + latest_quote.regular_session_change_percent / 100), 4
        ),
        priced_at=close,
        session=session,
    )


def _regular_session_quote(
    latest_quote: Quote,
    *,
    last_price: float,
    baseline_close: float,
    priced_at: datetime,
    session: TradingSession,
) -> Quote:
    """A ``regular_session`` quote, whose tooltip move is the same move as its color."""
    return _validated_copy(
        latest_quote,
        last_price=last_price,
        baseline_close=baseline_close,
        change_window=ChangeWindow.REGULAR_SESSION,
        regular_session_change_percent=percent_change(baseline_close, last_price),
        session=session,
        priced_at=priced_at,
    )


def _validated_copy(quote: Quote, **updates: object) -> Quote:
    # ``model_copy(update=...)`` skips validation, and the window-and-session check is the
    # point of the model here, so the copy is validated like any new quote.
    return Quote.model_validate(quote.model_dump(exclude={"change_percent"}) | updates)
