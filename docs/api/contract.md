# API contract

Last updated: 2026-12-05. Owner: lead. Source of truth for types: the OpenAPI document at
`/api/openapi.json` (export with `uv run parsell export-openapi`), which also contains the
live WebSocket message schemas and every field's description. This page explains the
behavior those types cannot express.

All endpoints are under `/api`. Identifiers are always `MIC:TICKER` (`XNAS:AAPL`,
`XTAE:TEVA`); see [market sessions](../domain/market-sessions.md#identifiers-and-currencies).

## Data mode

`PARSELL_DATA_MODE` must be set to `fixtures` (illustrative sample data) or `live` (real
providers, milestone M2). There is no default: the app refuses to start without it, so
sample prices can never be served by accident. In fixture mode the server logs a warning at
startup, and `/api/health` reports `data_mode: "fixtures"`; **the frontend must then show a
visible "sample data" notice**.

## HTTP endpoints

| Method and path | Returns | Notes |
|---|---|---|
| `GET /api/health` | `HealthStatus` | `status`, `version`, `data_mode` |
| `GET /api/instruments/search?query=&limit=` | `InstrumentMatch[]` | Ticker or name, across exchanges; exact ticker first, then ticker prefix, then name. `query` 1 to 50 characters, `limit` 1 to 25 (default 10). |
| `GET /api/instruments/profiles?ids=&ids=` | `InstrumentProfile[]` | Repeat `ids` per instrument: at least 1, at most 200. Request order kept, duplicates collapsed, **unknown identifiers left out** (not an error). |
| `GET /api/quotes?ids=&ids=` | `Quote[]` | Same limits as profiles; request order kept, duplicates collapsed. **Instruments without a price right now and unknown identifiers are both left out**; only the live `snapshot` tells them apart. A one-off snapshot; pages use the WebSocket for live prices. |
| `GET /api/boards/example` | `Board` | The guests' example board ([ADR 0007](../decisions/0007-routes-guest-board-and-visibility.md)). |

Malformed parameters (for example `TEVA.TA` instead of `XTAE:TEVA`) return `422`.

## The quote

A `Quote` always says **when** its price was set and **how fresh** it is by design:

| Field | Meaning |
|---|---|
| `last_price`, `currency_code` | Latest price in major units (shekels, never agorot) |
| `baseline_close` | The close `change_percent` is measured from; `change_window` says which ([rules](../domain/market-sessions.md#change--and-its-baseline)) |
| `change_percent` | Colors the tile. Computed by the server; the frontend never re-derives it |
| `change_window` | What `change_percent` measures. `regular_session`: a regular session's move, the current one when `session` is `regular`, otherwise the most recent one (closed market, or extended hours with **no trade since the close**); `baseline_close` is the close before that session. `since_regular_close`: the move since the most recent regular close, from extended-hours trades; only when `session` is `pre_market`, `post_market` or `overnight` (the server rejects it otherwise). Word the change from this field, never from `session` alone. `regular_session` during extended hours is not staleness: the price is the close by design |
| `regular_session_change_percent` | How the current or last regular session moved; for tooltips during extended hours. The same move as `change_percent` when `change_window` is `regular_session` |
| `session` | `pre_market`, `regular`, `post_market`, `overnight`, `closed`; drives dimming and the session icon ([ADR 0008](../decisions/0008-treemap-sizing-and-color.md)) |
| `freshness`, `delay_minutes` | `real_time` (delay 0), `delayed` (delay > 0), or `end_of_day`. The server rejects contradictory combinations |
| `priced_at` | When the venue set the price, timezone-aware. The frontend derives **staleness** from it |
| `source_provider` | Which adapter produced it (`fixtures` for sample data) |

## Live quotes: `WebSocket /api/live`

One connection per page. Messages are JSON **text** frames with a `type` discriminator.

**Client to server**

```json
{"type": "watch", "instrument_ids": ["XNAS:AAPL", "XTAE:TEVA"]}
```

Send the **complete** list of instruments the page shows, every time it changes: at most
250 entries, duplicates included in the count. Each `watch` replaces the previous one, so the
client never tracks additions and removals. Send `[]` to watch nothing.

**Server to client**

| `type` | When | Body |
|---|---|---|
| `snapshot` | Once per `watch` | `quotes` for instruments with a price, `unpriced_instrument_ids` for known instruments without one, `unknown_instrument_ids` for the rest. Every watched identifier is in exactly one of the three, each in request order with duplicates collapsed; both lists are always present, possibly empty |
| `updates` | Whenever prices change | `quotes` that changed since the previous message, latest per instrument |
| `error` | After an unusable client message (malformed JSON, wrong shape, over the limit, a binary frame) | `message`; the connection stays open |

**What to do with each list in a snapshot:**

- `quotes`: show the tiles as usual.
- `unpriced_instrument_ids`: the instrument exists (search and profiles find it), but no price
  is available right now, for example because its market has no price source yet (Tel Aviv
  in live mode until a compliant source exists, [ADR 0012](../decisions/0012-free-tier-source-matrix.md)).
  **Keep the tile** and show that there is no price; never treat it as unknown. If the page
  still holds a quote for it from an earlier message, **drop that quote**: the snapshot is the
  server's current word, and an old price must not stand in for "no price". A later
  `updates` message may bring a quote for it, applied like any other.
- `unknown_instrument_ids`: the data source does not know the identifier (delisted or
  mistyped). The page may remove it from its board.

**Ordering guarantees**, independent of how long the data source takes to answer:

1. Once the server processes a `watch`, the next message it sends is that watch's `snapshot`.
   Messages already in flight when the client sent the `watch` may still arrive first; they
   only concern the previous watch set.
2. After the snapshot, `updates` only carry instruments in the current watch set.
3. For each instrument, an update is never older (by `priced_at`) than what was already sent
   on this connection, so applying messages in arrival order never steps a tile back to an
   older price. Equal times are allowed: a quote can change without a new trade (for
   example its `session` at 16:00 New York), and such changes are always delivered.

Clients apply `snapshot` and `updates` the same way: replace the stored quote per instrument.
Reconnection is the client's job: on close, reconnect with backoff and resend the current
`watch`. Reset the backoff only after a connection delivers its first `snapshot`, not when the
socket opens: a server that accepts and then closes (for example with 1011) must not be
reconnected to every half second, since each `watch` fetches quotes from the providers.

## Fixture mode

With `PARSELL_DATA_MODE=fixtures`, all data comes from bundled **illustrative** values, never
real prices. 25 instruments: 15 US (including the ETFs `ARCX:SPY` and `XNAS:QQQ` with no
market cap, and `XNYS:BRK.B`) and 10 Tel Aviv (labelled delayed 15 minutes, prices in shekels).

`PARSELL_FIXTURE_SCENARIO` picks a moment of the trading week, so every tile state can be
shown on demand:

| Scenario | Moment (winter time) | US session | Tel Aviv session |
|---|---|---|---|
| `israel_morning` | 10:00 Israel, 03:00 New York | overnight | regular |
| `us_pre_market` | 14:00 Israel, 07:00 New York | pre-market | regular |
| `us_regular` (default) | 18:00 Israel, 11:00 New York | regular | closed |
| `us_post_market` | 00:00 Israel, 17:00 New York | post-market | closed |
| `weekend` | Saturday | closed | closed |

**Extended hours, with and without a trade since the close.** In the three extended-hours
scenarios, 5 of the 15 US instruments (`XNAS:AVGO`, `XNYS:JPM`, `XNYS:LLY`, `XNYS:V`,
`XNYS:XOM`) have **not traded since the most recent regular close**, as thinly traded stocks
often have not: `change_window` is `regular_session`, `last_price` is that close,
`baseline_close` the close before it, and `priced_at` is as old as that close (1 hour in
`us_post_market`, 11 hours in `israel_morning`, 15 hours in `us_pre_market`). The other 10
have traded after hours (`since_regular_close`, priced just now); `XNYS:BRK.B` traded at
exactly its close, so it shows 0.00% beside tiles that show their last session's move.
Closed markets are priced at their most recent regular close too (Tel Aviv in `us_regular`:
35 minutes ago; the US at the weekend: 13 hours).

`PARSELL_FIXTURE_TICK_INTERVAL_SECONDS` sets how often watched, tradable instruments move
(default 1.5). Closed markets never tick, and neither do instruments without a trade since
the close during extended hours, so that state stays on screen (their first trade, which
switches them to `since_regular_close`, is covered by unit tests). Every tick goes through
the same baseline rule live mode will use. `0` freezes prices for repeatable screenshots;
frozen quotes are re-stamped on every read and keep their age (just now for a trading
instrument, the close's age for the others), so tiles never age into looking stale.

`PARSELL_FIXTURE_MARKETS_WITHOUT_PRICES` lists MICs, comma-separated (default empty), whose
instruments stay known but get **no price**: search and profiles find them, the live
`snapshot` lists them under `unpriced_instrument_ids`, `GET /api/quotes` leaves them out, and
they never tick. `XTAE` previews live mode's Tel Aviv state. A MIC the session calendar does
not know stops the app at startup.

## Open questions for M2

Known gaps in this contract that live data will meet; each needs a decision before live mode
ships.

- **Entering a closed market after extended-hours trades.** At Friday 20:00 New York (and the
  evening before a holiday, or 17:00 after an early close) a tile showing
  `since_regular_close` must return to the last regular session's move
  ([rules](../domain/market-sessions.md#change--and-its-baseline)). That quote's price is the
  regular close, so its `priced_at` is older than the after-hours trade the page already has,
  and ordering guarantee 3 above would drop it. Options: stamp such quotes differently,
  order updates by a server sequence instead of `priced_at`, or keep the after-hours price
  while closed. Relatedly, the next extended session (Sunday 20:00) should show Friday's
  after-hours trade again, which the quote service must remember outside the `Quote`.
- **How each adapter knows "no trade since the close".** `quote_after_trade` decides it by
  comparing a trade's timestamp with the most recent regular close, so an adapter must deliver
  real trade times and the official close. Vendors differ: a quote endpoint's "last price"
  may skip extended-hours trades that are not last-sale eligible (sale condition `T`), or may
  simply be the close, and the closing cross is usually stamped a little after 16:00:00.000,
  so its timestamp alone does not mark it as the close. Each adapter must state which of
  these holds for its source and seed every quote with the official close before applying
  later trades.
- **A priced instrument losing its price source mid-stream.** `unpriced_instrument_ids` exists
  only in a `snapshot`; `updates` cannot yet say that an instrument a page already shows
  priced has lost its source (a provider outage, a revoked key). Until that is decided, its
  tile keeps the last quote and ages into stale, which at least is honest.
- **The session of a market whose instruments are all unpriced.** A session reaches the page
  only inside a `Quote`, so when every shown instrument of a market is unpriced (Tel Aviv in
  live mode until it has a source), the page cannot name that market's session, although the
  server's calendar knows it; the frontend then drops that market's session chip. Options:
  carry each watched market's session in the `snapshot` (and its changes in `updates`), or a
  small sessions endpoint.
