# 0003. Market data through provider adapters, free tier first

- Status: Accepted (architecture; amended 2026-12-03). The concrete source per exchange and session is decided by the M1 spike and recorded in a follow-up ADR.
- Date: 2026-12-03
- Deciders: owner, lead, market-data engineer

## Context

Requirements from the owner:

- Users can add **any stock from any exchange**, with a search experience comparable to a
  trading platform's symbol search.
- Prices must respect **all sessions**: pre-market, regular, post-market, and overnight
  (Blue Ocean ATS, "BOATS"). Tel Aviv (TASE) matters; **delayed TASE prices are acceptable**
  for now.
- Budget: **free for now**, paid later.
- A "high-quality, good source" for live values.

Facts from [kickoff research](../research/2026-12-market-data-landscape.md):

- No single affordable provider covers every exchange in real time. Platforms that appear to
  do so license dozens of exchanges individually.
- Self-serve plans from Twelve Data and Finnhub give TASE **end-of-day only**; real-time TASE
  needs the official TASE Data Hub (paid, price on request).
- Overnight (BOATS) data is sold by Tiingo ($9/month add-on on a paid plan), Databento and
  QUODD, all paid. Pyth Network publishes Blue Ocean overnight prices openly; its terms are
  not yet verified.
- Free tiers have tight rate limits (for example 8 requests per minute on Twelve Data Basic,
  60 per minute on Finnhub free) and personal-use licences.

So "free" and "high quality everywhere" cannot both be true today. The design has to make
the gaps visible and make upgrading cheap.

## Options considered

### Option A: Browser calls a vendor directly
Simplest. Leaks API keys, multiplies requests by the number of viewers (quota exhausted
within minutes), and binds the UI to one vendor's format. Rejected.

### Option B: Backend wraps a single vendor
Hides keys and shares requests, but no single free vendor covers US live prices, overnight,
TASE and global search together. Would need a rewrite to add a second source. Rejected.

### Option C: Backend with one adapter per provider, routed by exchange and session
Each provider sits behind a common interface. A router picks, per instrument and current
session, the best configured provider, with fallbacks. Quotes are normalized into one model
that always states the session and how fresh the price is.

## Decision

Option C.

### Components (backend, `parsell.market_data`)

| Component | Responsibility |
|---|---|
| `QuoteProvider` (protocol) | One adapter per vendor. Declares which exchanges and sessions it covers, its freshness for each, and its rate budget. Translates vendor symbols to and from Parsell's identifiers. |
| `ProviderRouter` | For an instrument and the current session, returns the ordered list of providers to try. Configured, not hard-coded. |
| `QuoteService` | Keeps the **watch set** (symbols currently on screen for at least one viewer) live within every provider's rate budget, caches the latest quote per symbol, and pushes changes to subscribers. Symbols nobody is viewing are not refreshed. |
| `InstrumentSearch` | Cross-exchange search through search-capable providers; results normalized and cached. |
| `CompanyProfileCache` | Name, sector, market cap (normalized to USD for sizing), refreshed daily rather than per quote. |
| `SessionCalendar` | Knows each exchange's sessions, holidays and time zones; decides which session is active. See [market sessions](../domain/market-sessions.md). |

### The normalized quote

```python
@dataclass(frozen=True)
class Quote:
    instrument_id: InstrumentId    # "MIC:TICKER", e.g. XNAS:AAPL, XTAE:TEVA
    last_price: Decimal            # in major currency units (TASE agorot converted to ILS)
    currency_code: str             # ISO 4217
    previous_close: Decimal        # baseline for change % (see market-sessions.md)
    session: TradingSession        # PRE_MARKET | REGULAR | POST_MARKET | OVERNIGHT | CLOSED
    freshness: Freshness           # REAL_TIME | DELAYED | END_OF_DAY
    delay_minutes: int             # 0 when REAL_TIME
    priced_at: datetime            # venue time of the price, UTC
    source_provider: str           # adapter name, for transparency and debugging
```

`MIC:TICKER` (ISO 10383 market codes) is used everywhere outside adapters because vendor
suffixes disagree (`TEVA.TA`, `TEVA.TASE`, `TEVA:XTAE`) and would otherwise leak into
stored boards, making a provider switch a data migration.

### Free-tier candidates for the M1 spike

The spike evaluates each against: coverage per exchange and session, real freshness
(measured, not advertised), rate limits against the expected watch-set size, market-cap
availability, terms of use, and stability.

| Candidate | Likely role | Known caveats |
|---|---|---|
| Finnhub (free) | US live quotes, WebSocket trades, global search, US profiles | Personal use; international prices end-of-day only |
| Twelve Data (Basic) | Global symbol search including TASE (`XTAE`) | 8 requests/min, 800/day; not licensed for commercial use; TASE end-of-day |
| Tiingo (free) | US live prices from IEX | IEX is a small share of volume, so thinly traded stocks lag; monthly symbol cap |
| TASE Data Hub (free products) | TASE delayed prices, official | The TASE site lists free and paid products; contents of the free ones unverified; API reportedly reachable only from Israel |
| Pyth Network (Hermes API) | US overnight (BOATS) prices | Coverage of individual stocks and data terms unverified |
| Yahoo Finance (unofficial endpoints) | Broad fallback: pre/post, TASE delayed, market caps | Unofficial, terms restrict use to personal use, breaks without notice. Acceptable only as a last-resort personal-use fallback behind an adapter, never as the foundation of a public launch |

## Consequences

- Upgrading to a paid or licensed source means writing one adapter and changing router
  configuration. Stored boards, the API and the UI do not change.
- The UI must render `session` and `freshness` on every tile; mixing a live and a delayed
  price on one board is allowed only when visibly labelled.
- On free tiers, the number of symbols the site can keep live at once is bounded by rate
  limits (on the order of 50 to 60 per provider per minute). When the watch set exceeds the
  budget, refreshes slow down and tiles show their age instead of pretending to be live.
- API keys exist only in server configuration (`.env`, never committed).
- We would know this decision was wrong if adapters end up leaking vendor-specific behavior
  into `QuoteService` or the UI; the reviewer checks for that.

## Amendment (2026-12-03): the quote model and gateway as implemented

Building the backend skeleton refined the sketch above without changing the decision:

- **Prices are `float`, not `Decimal`.** Parsell only displays prices and percentages and
  never does money arithmetic, so binary floating point is precise enough and keeps the
  JSON contract simple.
- **`previous_close` is named `baseline_close`**, because its value depends on the session
  (the name now states its role), and the server computes **`change_percent`** from it so the
  frontend never re-implements session rules. **`regular_session_change_percent`** was added
  for tooltips during extended hours.
- **`MarketDataGateway`** is the seam the web layer depends on. Live mode (router, adapters,
  `QuoteService`) and the bundled fixture mode both implement it.

The implemented contract is described in [docs/api/contract.md](../api/contract.md).
