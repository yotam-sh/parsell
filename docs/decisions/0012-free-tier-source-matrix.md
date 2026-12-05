# 0012. Free-tier source matrix: Finnhub for US, Bank of Israel for FX, a compliant Tel Aviv source by M2

- Status: Accepted (owner decisions of 2026-12-04 recorded below; the Tel Aviv price source
  is chosen by M2; amended 2026-12-05)
- Date: 2026-12-03 (spike), 2026-12-04 (owner decisions)
- Deciders: owner, lead, market-data engineer

## Context

[ADR 0003](0003-market-data-provider-adapters.md) put every data source behind an adapter and
left the concrete source per need, exchange and session to the M1 spike.
[ADR 0008](0008-treemap-sizing-and-color.md) needs market cap, one sector taxonomy across
exchanges and a daily USD rate. [ADR 0002](0002-product-scope.md) launches privately on free
sources and accepts the licensing risk of showing their prices to invited members and guests.

The spike evaluated the six candidates named in ADR 0003, plus the Bank of Israel for
exchange rates, on Thursday 2026-12-03 (US pre-market, the first 25 minutes of the US regular
session, and TASE continuous trading from 16:06 to 16:55 Israel time). Full results, method and
sources: [free-source evaluation](../research/2026-12-free-source-evaluation.md). The facts
that decide this record:

1. **Only Finnhub's free WebSocket gave live US prices in pre-market.** Its trades arrived
   within a second of their own timestamps. Finnhub's REST `/quote` and Twelve Data Basic
   both kept returning the previous day's 16:00 close throughout pre-market (Twelve Data
   even with `prepost=true`). Tiingo's free IEX prices were 1 to 31 minutes old (median by
   symbol) for liquid names. In the regular session all three were fresh: stream trade lag
   about 0.2 s, Tiingo about 2 s, Finnhub `/quote` about 20 s (worst 32 s), agreeing within
   a few basis points. In post-market (one 15-minute pass on a quiet evening) only Yahoo's
   price moved: Finnhub `/quote`, Twelve Data and Tiingo held the 16:00 close, and the free
   stream delivered 5 trades across 7 symbols in 12 minutes.
2. **The free stream is partial.** In 17 minutes of pre-market it delivered 228 NVDA trades
   but 24 AAPL, 3 SPY and none for TEVA or two thinly traded stocks. It includes IEX's trades
   (timestamps and prices matched Tiingo's IEX feed to the millisecond) plus some other
   venues; Finnhub does not document which.
3. **Nothing free covers the overnight session.** Pyth, the kickoff's candidate, now requires
   an API key that comes only with paid plans (from USD 119 a month; display to users needs a
   Business plan), and it moved extended-hours equity feeds to Pyth Pro in June 2026. BOATS
   trades reach the consolidated tape only the next morning. From Sunday 6 December 2026,
   NYSE Arca runs its own overnight session on the consolidated tape in real time (NYSE's
   extended-hours FAQ), and Nasdaq is reported by press and law-firm summaries to start the
   same day (no Nasdaq notice was read); whether Finnhub's free stream carries these trades
   is not yet known.
4. **TASE prices: Yahoo is the only free source**, 15 minutes delayed, in agorot. Finnhub
   (HTTP 403), Twelve Data Basic (HTTP 404, "Pro or Venture plan"), Tiingo and Pyth have no
   free TASE prices, and TASE Data Hub's free products contain none.
5. **Search is solved for free.** Finnhub's US list (31,159 symbols with operating MIC) and
   Twelve Data's TASE list (1,613 instruments with MIC) are one call each.
6. **Market cap and sector are solved for US stocks only.** Finnhub profiles give US market
   cap and industry; for dual-listed Israeli companies they return a shekel value labelled
   as dollars. No compliant free source gives TASE market caps; only Yahoo gives TASE
   sectors; nobody free gives ETF assets.
7. **USD/ILS: the Bank of Israel publishes the official daily rate** on a public API with no
   key (3.27 on 2026-12-03, updated 13:20 UTC).
8. **Every free source is licensed for personal or internal use only**, and Yahoo's terms
   additionally prohibit automated access.

## Options considered

### Option A: Finnhub first for US, Tiingo as overflow, Yahoo only for TASE, Bank of Israel for FX
Finnhub's stream and REST quotes are the only free US prices that were both fresh and
permitted for API use at a useful rate; Tiingo's batch endpoint stretches the budget past
Finnhub's 50 stream symbols (a limit documented by third parties); Yahoo fills the TASE gap
nobody else fills. Cons: the stream's
venue coverage is partial (see Context), overnight stays empty, and Yahoo's terms prohibit
automated access.

### Option B: Twelve Data first
Best search (every result carries its MIC). But Basic allows 8 credits per minute, returned
the previous close during pre-market even with `prepost=true` (measured), serves in the
regular session the close of a 1-minute bar at least 66 s old (measured), and refuses TASE
symbols ("Pro or Venture plan", measured). A live map cannot run on it. Kept for search and
reference lists only.

### Option C: Tiingo first
One request returns many tickers, but the free plan serves only IEX's own trades (IEX is a
small share of US volume, per the kickoff research): in pre-market Apple's price was a
median 5.1 minutes old and 44 minutes at worst (8 samples, measured). 50 requests per hour,
no TASE, no fundamentals beyond the Dow 30, and a reported clause against storing data on
the free plan. Good as overflow, not as the base.

### Option D: Yahoo for everything
Broadest coverage (extended hours, TASE, sectors), but the terms prohibit automated access,
the endpoints are unofficial, and Yahoo already gates its batch quote endpoint behind a
cookie and crumb (HTTP 401, measured). ADR 0003 already limited Yahoo to a last-resort
fallback; nothing measured here argues otherwise.

### Option E: Pay now for the gaps
Overnight US through a BOATS-licensed vendor (Tiingo Power plus BOATS add-on, about USD 39 a
month per the [kickoff research](../research/2026-12-market-data-landscape.md), not
re-verified here) and TASE prices through TASE Data Hub (USD 100 a month internal or USD 375
for distribution, end-of-day; USD 500 a month for 15-minute-delayed online prices,
distribution). Budget is the owner's decision; "free for now" stands until the owner says
otherwise.

## Decision

Option A **without Yahoo** (owner decision 1 below), with the matrix below. "Freshness" is the label the adapter sets on the quote
(`REAL_TIME`, `DELAYED`, `END_OF_DAY`, per [market sessions](../domain/market-sessions.md));
"measured" or "not measured" says whether this spike observed it.

| Need | Exchange | Session | Chosen source | Fallback | Freshness label | Evidence |
|---|---|---|---|---|---|---|
| Quotes | US | Pre-market | Finnhub WebSocket trades | Tiingo `/iex` batch | `REAL_TIME` (stream); Tiingo `REAL_TIME` with old `priced_at` | Measured: stream lag about 0 s but sparse; Tiingo 1 to 31 min old |
| Quotes | US | Regular | Finnhub WebSocket trades (first 50 watched symbols; limit documented by third parties) | Finnhub `/quote` round robin, then Tiingo `/iex`, then Twelve Data `/quote` | `REAL_TIME`; Twelve Data `DELAYED`, `delay_minutes = 2` | Measured: stream 0.2 s, Tiingo 2 s, `/quote` 20 s; Twelve Data serves a 1-minute bar close at least 66 s old |
| Quotes | US | Post-market | Finnhub WebSocket trades; otherwise the 16:00 close, shown stale | None free and permitted (Yahoo excluded, owner decisions 1 and 4) | `REAL_TIME` | Measured, one quiet evening: stream 5 trades in 12 min; `/quote`, Twelve Data and Tiingo held the close; Yahoo 87 s old |
| Quotes | US | Overnight | **None free.** Last extended-hours price, shown stale | Finnhub stream if it carries exchange overnight trades from 7 December (to be measured); paid BOATS feed (owner) | n/a (stale by `priced_at`) | Pyth: HTTP 401 without paid key (measured); BOATS not on the tape in real time (documented) |
| Quotes | US | Closed | Finnhub `/quote` (`c`, `pc`) once per session change | Twelve Data `/quote` | `END_OF_DAY` | Measured: `/quote` holds the 16:00 close |
| Quotes | TASE | Regular | **None yet**: a compliant source is chosen by M2 (owner decision 1). Until then, live mode shows TASE tiles in a clear "no price source yet" state | TASE Data Hub (paid, inquiry pending); one low-cost paid feed under evaluation | `DELAYED` expected | Yahoo measured at 15.0 to 15.1 min (4 samples) but excluded: its terms prohibit automated access |
| Quotes | TASE | Closed | Same as the regular session | Same | `END_OF_DAY` expected | As above |
| Search | US | n/a | Local index of Finnhub `/stock/symbol?exchange=US`, refreshed daily | Twelve Data `/symbol_search`, then Finnhub `/search` | n/a | Measured: 31,159 rows with MIC |
| Search | TASE | n/a | Local index of Twelve Data `/stocks?mic_code=XTAE`, refreshed daily | Twelve Data `/symbol_search`, then Finnhub `/search` (`.TA`) | n/a | Measured: 1,613 rows with MIC |
| Market cap | US | n/a | Finnhub `/stock/profile2`, daily, listing-checked | Tiingo fundamentals (Dow 30 only) | daily | Measured |
| Market cap | TASE | n/a | **Median-size estimate** (ADR 0008), owner decision 3 | None until a paid source | estimated | Measured: Finnhub 403, Twelve Data needs Pro, Yahoo needs cookie workaround |
| Sector | US | n/a | Finnhub `finnhubIndustry`, mapped to Parsell's 11 sectors | Twelve Data `/profile` (worked on Basic, undocumented) | daily | Measured |
| Sector | TASE | n/a | **None yet**: "Other" until the compliant TASE source provides sectors | n/a | n/a | Yahoo works (1 sample) but is excluded with decision 1 |
| ETF size (AUM) | all | n/a | **None free**: median size, ETF group (ADR 0008) | n/a | estimated | Measured: Finnhub `/etf/profile` 403, `profile2` empty for SPY |
| USD/ILS | n/a | daily | Bank of Israel representative rate (SDMX, no key) | Twelve Data `/exchange_rate` | daily | Measured: 3.27, updated 13:20 UTC |

**Twelve Data is labelled `DELAYED`, never `REAL_TIME`.** Basic's `/quote` returns the close
of a completed 1-minute bar. Sampled at second 06 of every minute, the bar served had always
ended 66 s earlier, so a new bar appears more than 6 s after its own end, and until it does
the served price ages towards two minutes; the adapter sets `delay_minutes = 2`. How the age
varies within the minute was not measured (only second 06 was sampled).

### US quotes: how the budget is spent

- **Stream slots first.** Finnhub's free plan allows one WebSocket connection and 50
  symbols per key (documented by third parties; the limit itself was not tested). The first
  50 symbols of the watch set, ranked by number of viewers, get stream slots. The adapter
  keeps the latest trade per symbol and takes the baseline close from `/quote` (`pc`).
- **Overflow in the regular session:** Finnhub `/quote` in a round robin of up to 40 calls
  a minute; search and profiles take the other 10 of Finnhub's sustained 50 (token buckets
  below). With N overflow symbols, each refreshes about every N/40 minutes; tiles show their
  age rather than pretend.
- **Overflow in pre-market:** Finnhub `/quote` does not move outside regular hours
  (measured in pre-market and post-market), so overflow symbols use one Tiingo `/iex` request
  for all of them every 90 seconds (40 an hour; with the bucket's burst of 5, at most 45 in
  any hour against the limit of 50), within Tiingo's 500 unique symbols a month. IEX-only
  prices are often minutes old; `priced_at` makes that visible. In post-market Tiingo showed
  no IEX trade after 16:09 New York, so it adds nothing there.
- **Token buckets** per [ADR 0003](0003-market-data-provider-adapters.md): one bucket per
  published limit, and a call takes tokens from every bucket of its provider. **Sizing
  rule:** a bucket that starts full can spend its whole burst and then a full window of
  refill inside one window, so **burst + refill rate × window must stay within the published
  limit**; Parsell keeps about 10% below it, because network jitter can shift calls between
  the vendor's windows. The rule holds only if one set of buckets guards each key: the
  buckets live in the single `QuoteService` process, and a second backend worker or instance
  on the same keys would need shared buckets or halved sizes. Configured as:
  - Finnhub REST (60 a minute): refill 50 a minute, burst 5, so at most 55 in any minute.
    Of the 50, the `/quote` round robin takes up to 40 and search and profiles 10.
  - Twelve Data (8 credits a minute, 800 a day): refill 5 a minute with burst 2 (at most 7
    in any minute); refill 680 a day with burst 40 (at most 720 in any 24 hours).
  - Tiingo (50 an hour, 1,000 a day): refill 40 an hour with burst 5 (at most 45 in any
    hour); refill 850 a day with burst 50 (at most 900 in any 24 hours). Its 500 unique
    symbols a month is a count, not a rate: the adapter tracks the distinct symbols requested
    this month and stops adding new ones at 450. Tiingo prices are held in memory only,
    because the free plan's terms reportedly forbid persistent storage.
- **The stream is real-time but partial.** Its trades arrive within a second of their
  timestamps, yet in pre-market it carried a fraction of the market's trades (24 Apple trades
  in 17 minutes; none for TEVA, CKX or CIZN). So `REAL_TIME` describes its delay, not its
  completeness, and the staleness rule in [market sessions](../domain/market-sessions.md)
  does the honest work: a tile whose last trade is old says so. In post-market it was almost
  silent (5 trades across 7 symbols in 12 minutes on a quiet evening), so most US tiles
  will show the 16:00 close, marked stale, until a licensed extended-hours feed exists.

### Overnight

No free source covers the overnight session today. Until one does, a US tile in the
overnight session keeps its last extended-hours price, carries `session = OVERNIGHT`, and is
shown as stale by its `priced_at` (dimmed with the moon icon, per ADR 0008, plus the stale
marker). Two follow-ups can change this without a new architecture:

1. **Measure Finnhub's stream from Monday 7 December 2026, 02:00 UTC**, when NYSE Arca starts
   its exchange overnight session (NYSE's FAQ), and Nasdaq reportedly its own (press
   reports), both on the consolidated tape in real time. If
   the stream carries those trades, it becomes the overnight source (`REAL_TIME`, exchange
   venues only, without BOATS).
2. **Owner's decision:** pay for BOATS through Tiingo (Option E).

### TASE

- **Prices: a compliant source, chosen by M2.** Yahoo is the only free TASE price source
  found (`DELAYED`, 15 minutes, agorot; measured), but its terms prohibit automated access,
  and the owner chose not to build on it (decision 1). The lead drafts a pricing inquiry to
  TASE Data Hub for the owner to send, and one low-cost paid feed with delayed TASE prices is
  evaluated. Whatever is chosen plugs in as one adapter (ADR 0003); agorot are converted at
  that adapter's boundary.
- **Calendar:** TASE's own published hours and holidays, kept in configuration
  ([market sessions](../domain/market-sessions.md)). The free Data Hub "Trading and Vacation
  Schedules" product would automate this after registration.

### Search

`InstrumentSearch` searches **locally cached reference lists**, refreshed daily: Finnhub's US
list (one call, 31,159 rows with operating MIC and FIGI) and Twelve Data's TASE list (one
call, 1,613 rows, filtered for junk rows). Local search means no vendor call per keystroke
and no rate-limit exposure while typing. Misses fall back to Twelve Data `/symbol_search`
(every result carries its MIC), then Finnhub `/search` (`.TA` suffix means `XTAE`).

### Company profiles, market cap and sector

- **US market cap and industry: Finnhub `/stock/profile2`**, refreshed daily for watched
  symbols. The adapter **rejects a profile whose exchange is not the requested listing**:
  for dual-listed Israeli companies Finnhub returns the Tel Aviv profile with a market cap
  in shekels labelled as dollars (measured for TEVA and ESLT).
- **TASE market cap: no compliant free source.** TASE tiles use the median-size estimate
  from ADR 0008, with the "size estimated" tooltip, until the owner chooses a source.
- **One sector taxonomy:** Parsell defines its own 11 sectors (the common 11-sector naming,
  without claiming GICS, which is licensed). A mapping table translates Finnhub's
  `finnhubIndustry` onto them (and the chosen TASE source's sectors, from M2); unmapped values
  go to "Other".
- **TASE sectors:** none yet. TASE stocks land in "Other" until the compliant TASE source
  provides sectors (Yahoo is excluded with decision 1).
- **ETF size:** no free AUM source. ETFs form their own group and take the median size
  (ADR 0008).

### USD/ILS

Bank of Israel representative rate from its public SDMX API, fetched once per Israeli
business day after 13:30 UTC (it was updated at 13:20 UTC on the day measured); the last
known rate carries over weekends and holidays. Fallback: Twelve Data `/exchange_rate`
(1 credit, documented, not measured). Shown only in tooltips, with attribution.

### Owner decisions (2026-12-04)

1. **TASE prices and sectors: find a compliant source; no Yahoo.** The lead drafts a TASE
   Data Hub pricing inquiry for the owner to send and evaluates one low-cost paid feed; the
   choice is made by M2. Yahoo is reconsidered only if nothing compliant and affordable
   exists, and only by a new owner decision.
2. **Overnight: wait for the measurement.** Measure whether Finnhub's free stream carries
   the exchanges' overnight trades from Monday 7 December 2026, 02:00 UTC; decide on a paid
   BOATS feed at M2 (together with decision 4).
3. **TASE market cap: median-size estimate only**, until a paid source exists. TASE tiles
   are equal-sized among themselves in By sector view, with the "size estimated" tooltip.
4. **US extended hours: free now, decide at M2.** Post-market and most pre-market moves
   stay largely invisible on free data until then. At M2 the owner decides on Tiingo Power
   plus the BOATS add-on (about USD 39 a month, personal use). Yahoo is not used as a
   fallback.

## Consequences

- **Easier:** one primary US vendor; search that never waits on a vendor; every gap is
  visible on the tile (session, freshness, age) instead of hidden.
- **Harder:** four free adapters (Finnhub stream and REST, Tiingo, Twelve Data reference
  lists, Bank of Israel), plus the TASE adapter chosen by M2, and a sector mapping table to
  maintain. Vendor labels cannot be
  trusted (agorot versus shekels, shekels labelled as dollars, segment MICs), so each
  adapter's tests pin the unit it verified.
- **Must do next:** measure post-market again on an earnings evening (one quiet 15-minute
  pass is all this spike has) and the first exchange overnight session (Monday 7 December
  2026 from 02:00 UTC) with the spike scripts;
  decode Finnhub's trade condition codes before using them to tell sessions apart; once the
  M2 TASE source is chosen, measure it at the TASE open and on a Friday (the spike measured
  TASE only through Yahoo, which decision 1 excludes).
- **Corrections to earlier records:** the candidate table in ADR 0003 listed Pyth as the free
  overnight source and Twelve Data Basic as covering TASE end-of-day; both are no longer true
  (Pyth requires a paid key since August 2026; Twelve Data Basic refuses TASE symbols).
  ADR 0003 deferred concrete sources to this record, so it is not superseded; the roadmap's
  M1 exit criterion "a free sector source covering TASE identified" is **not met** by any
  compliant free source; TASE sectors wait for the M2 TASE source.
- **A product rule that free data cannot serve yet:** [market sessions](../domain/market-sessions.md)
  and [ADR 0008](0008-treemap-sizing-and-color.md) color post-market tiles by the after-hours
  reaction so that earnings moves stand out. On free data that move is mostly missing
  (measured), so those tiles will mostly show a stale close; under the owner's rule of
  2026-12-04 ([ADR 0008 amendment](0008-treemap-sizing-and-color.md#amendment-2026-12-04-color-before-the-first-extended-hours-trade)),
  a tile with no trade since the close shows the last regular session's move rather than a
  neutral 0.00%. The rule stays right; the owner decides at M2 whether to pay for the data
  that serves it (decision 4).
- **Risks accepted:** Finnhub's free stream is a partial view of the market; every free
  source is licensed for personal use only, as ADR 0002 already accepts. Until M2, TASE
  has no live prices in live mode.
- **We would know this is wrong if:** an earnings-evening measurement still shows Finnhub's
  stream silent in post-market (then the stream should not be described to users as covering
  extended hours at all), the 7 December measurement shows no exchange overnight trades,
  or tiles routinely show stale prices during the regular session for watched liquid stocks.

## Amendment (2026-12-05): MIC wording

Facts 5 and the Search section above describe Finnhub's US list as carrying an "operating
MIC" per symbol. Checked against the ISO 10383 list on 2026-12-05 while building the session
calendar ([ADR 0013](0013-session-calendar-data.md)), that is only partly true: `XNYS`, `XNAS`,
`IEXG` and `TXSE` are operating MICs, but `ARCX` and `XASE` are segments of `XNYS`, and `BATS`
is a segment of `XCBO`. Parsell keeps each of them as the MIC in `MIC:TICKER`, because each is
a separate listing exchange; only market-tier MICs such as Nasdaq's `XNGS` map to their
exchange (`XNAS`). The rule is stated in
[market sessions](../domain/market-sessions.md#identifiers-and-currencies) and is settled in
full with the M2 search adapter. The source choice above is unchanged.
