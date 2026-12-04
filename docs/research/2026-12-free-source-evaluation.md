# Free market-data sources, measured: December 2026

Research date: 2026-12-03 (Thursday), 14:00 to 15:00 and 21:40 to 22:00 UTC. Author:
market-data engineer.
Dated snapshot; not updated. It informs [ADR 0012](../decisions/0012-free-tier-source-matrix.md)
and follows the [kickoff landscape](2026-12-market-data-landscape.md).
Scripts and rerun instructions: [`spikes/2026-12-free-market-data/`](../../spikes/2026-12-free-market-data/README.md).

**How to read this document.** Every value is tagged:
**[measured]** means this spike observed it, with the sample size given;
**[documented]** means the vendor's own page says so (linked);
**[reported]** means a third party says so and the vendor page could not be read;
**not measured** means nobody here observed it, with the reason.

## Headline findings

1. **US regular session: three free sources are fresh** (all measured): Finnhub's stream
   (trade lag about 0.2 s), Tiingo's IEX prices (about 2 s for liquid names) and Finnhub
   `/quote` (about 20 s). Prices agree within a few basis points. Twelve Data Basic's
   `/quote` is not fresh: it serves the close of a 1-minute bar that had ended **at least
   66 s** before receipt.
2. **US extended hours: only Finnhub's free stream and Yahoo moved.** Finnhub `/quote` and
   Twelve Data Basic return the last regular close all through pre-market and post-market.
   Tiingo's IEX prices are minutes to hours old outside regular hours. **In post-market the
   free stream was nearly silent too** (5 trades across 7 symbols in 12 minutes, one quiet
   evening), so on free data most post-market moves are invisible.
3. **Finnhub's free stream is partial.** It carried thousands of trades for AAPL and NVDA but
   1 trade for SPY in 16 minutes of the open, and none for thinly traded stocks. It is not
   documented which venues it covers.
4. **Overnight: no free source remains.** Pyth Hermes now requires a key that comes only with
   paid plans, and Pyth moved extended-hours equity feeds to Pyth Pro in June 2026. **NYSE
   Arca starts exchange overnight trading on Sunday 6 December 2026** [documented, NYSE's
   extended-hours FAQ], and Nasdaq reportedly the same day [reported by press and law-firm
   summaries; no Nasdaq notice read], both on the consolidated tape in real time; whether
   free feeds carry it is measurable from Monday 7 December, 02:00 UTC.
5. **TASE: Yahoo is the only free price source**, delayed 15.0 minutes (4 samples), in agorot.
   **Twelve Data Basic has no TASE at all** (correcting the kickoff note of end-of-day),
   Finnhub free refuses `.TA` symbols, and TASE Data Hub's free products contain no prices.
6. **Search is solved for free**: Finnhub's US list and Twelve Data's TASE list both carry
   MICs. **Market cap and sector are solved for US stocks only**; TASE market caps have no
   compliant free source, TASE sectors come only from Yahoo, and ETF assets from nobody.
7. **USD/ILS: Bank of Israel's official rate**, public, no key, updated 13:20 UTC on the
   day measured.
8. **Vendor labels lie in places**: Finnhub labels Tel Aviv market caps in shekels as USD;
   Twelve Data reports TASE as `ILA` in search and `ILS` in its list; MICs arrive as segment
   codes (`XNGS`). Adapters must verify units per endpoint.

## Method

- **Clock.** Lag is computed from the local clock, which `w32tm` measured at +0.38 s against
  `time.windows.com` and `pool.ntp.org` (three samples each, 14:04 UTC). Lags below about one
  second are within clock error; negative stream lags of a few tenths of a second come from
  this offset.
- **REST freshness** (`measure_rest_freshness.py`). Every 30 s tick: Finnhub `/quote` for
  five US symbols (TASE probed once per run); every 60 s: Twelve Data `/quote` with a
  1-minute interval; every 3 minutes: one Tiingo `/iex` call for four tickers; Yahoo chart
  (1-minute bars with extended hours) at the first and last tick only. For each quote the
  script stores the quote's own timestamp and the wall-clock receipt time; **lag = receipt
  minus quote timestamp**. Lag mixes the source's delay with the time since the instrument
  last traded, so each run includes liquid names (AAPL, NVDA, SPY) and a thinly traded one
  (CKX on NYSE American, whose first trade of the day came 23 minutes after the open).
- **Which timestamp.** Finnhub `t`; Twelve Data the **end** of the 1-minute bar whose close
  it returns (`timestamp` plus one minute), because the close is the bar's last trade;
  Tiingo `timestamp` of `tngoLast` (the free plan returned `last` and `lastSaleTimestamp` as
  null); Yahoo the start of the newest 1-minute bar, which for the bar in progress is the
  time of its latest update. **Correction after review:** the first version of this document
  used Twelve Data's `last_quote_at` and reported a lag of about 6 s. That field is the
  start of the minute in which the request was made, not the time of the price: every
  regular-session sample was taken at second 06, carried `last_quote_at` = that minute's
  start, and served a bar that had started two minutes earlier. The figures below are
  recomputed from the bar start saved in the raw results.
- **Price agreement.** Each REST price is compared with the most recent Finnhub stream trade
  received at or before the same moment (at most 2 minutes earlier), in basis points.
- **Stream cadence** (`measure_finnhub_websocket.py`). One Finnhub WebSocket connection
  subscribed to AAPL, NVDA, TSLA, SPY, TEVA (liquid) and CKX, CIZN (thinly traded). Per
  symbol: messages, trades, gaps between messages, and trade-to-receipt lag.
- **Coverage probes** (`probe_search_profiles_fx.py`). One call per question: search, symbol
  lists, profiles, ETF data, fundamentals, FX.
- **Sessions observed.** US pre-market 14:06 to 14:29 UTC (09:06 to 09:29 New York), US
  regular 14:30 to 14:55 UTC, TASE continuous trading throughout (it ends 15:14 UTC), and
  US post-market 21:41 to 21:56 UTC (16:41 to 16:56 New York). The post-market run used
  60-second ticks to save quota, and the local clock then read +0.68 s against NTP.
- **Budgets.** Every call passes a per-provider token bucket with a run cap and is written to
  a ledger. Keys travel in headers, never in URLs, and every output line is redacted. As first
  sized, the freshness script's Finnhub and Twelve Data buckets allowed a burst plus a minute
  of refill above the per-minute limit (80 against 60, 15 against 8), so the buckets alone
  did not guarantee the limits; the polling schedules did (see "Quota used"). The buckets
  were resized after review so that burst plus one window of refill stays within each
  published limit.
- **Not done, by instruction:** no account registration, no terms accepted, no purchases.
  Yahoo was limited to a handful of requests.

## Results by need

### 1. US quotes by session

Windows observed (UTC, 2026-12-03): pre-market 14:06 to 14:29 (stream 14:07 to 14:24),
regular 14:30 to 14:55 (stream 14:30 to 14:46), post-market 21:41 to 21:56 (stream 21:41 to
21:53). Lag is median / worst over the samples shown. Regular-session figures exclude the
14:30:05 tick, taken before the opening prints reached any source. All values **[measured]**
unless marked.

| Source | Pre-market | Regular | Post-market | Overnight |
|---|---|---|---|---|
| **Finnhub WebSocket** (trades) | Live but sparse. Trade lag about 0 s (median −0.2 s, within clock offset). Median gap between updates: NVDA 3.4 s, TSLA 30 s, AAPL 40 s, SPY 3.9 min; **no trades** for TEVA, CKX, CIZN in 17 min. | Trade lag median 0.1 to 0.2 s, worst 9.4 s (opening burst). Median gap: NVDA 0.3 s, AAPL 0.4 s, TSLA 1.3 s. **SPY: 1 trade in 16 min**, TEVA 6, CKX and CIZN none. | **Nearly silent.** In 12 min: NVDA 4 trades (median gap 76 s), SPY 1, AAPL, TSLA, TEVA, CKX and CIZN none. The few trades arrived with about 0 s lag. | not measured |
| **Finnhub `/quote`** | **Previous close**: `t` stayed at 21:00 UTC of the previous day for all 46 samples of 5 symbols. | AAPL 20.0 s / 32.0 s, NVDA 17.2 / 32.2 s, SPY 17.4 / 32.3 s, TEVA 25.7 s (49 samples each). CKX moves only when it trades (first trade 14:53). | **Regular close**: `t` stayed at 21:00:00 for all 15 samples of 5 symbols (49 / 56 min old). | not measured |
| **Twelve Data Basic `/quote`** (1-minute) | **Previous day's last bar** (15:59 New York), 23 samples; `prepost=true` silently ignored. | **At least 66 s old**: AAPL 66.1 s / 17.5 h, SPY 66.4 s / 17.5 h (24 samples each), from the end of the bar served. At second 06 of every minute it served the bar that had ended 66 s earlier; the worst values are the 14:31:06 samples, which still carried the previous day's 15:59 bar a minute after the open. Only second 06 was sampled, so how the age varies within the minute is not measured. | **Regular close**: last bar 15:59 New York for all 8 samples (49 / 56 min old). | not offered on Basic [documented] |
| **Tiingo free `/iex`** (IEX trades only) | NVDA 61 s / 2.5 min, AAPL 5.1 / 44 min, SPY 31 / 41 min, CKX nothing since the previous close (8 samples). | AAPL 2.0 / 3.2 s, NVDA 1.5 / 2.8 s, SPY 1.8 / 3.0 s; CKX no IEX trade (8 samples). | No IEX trade after 16:09 New York for any of the 4 names: 38 to 48 min old (3 samples). | not offered on free [documented] |
| **Yahoo chart** (unofficial, 1-minute bars) | AAPL 18 s and 27 s (2 samples). | AAPL 9 s (1 sample after the open). | AAPL 87 s and 2.7 min (2 samples): the only source whose price moved. | not measured |
| **Pyth Hermes** | HTTP 401 | HTTP 401 | HTTP 401 | not measurable without a paid key |

**Price agreement** against the latest stream trade at the same moment (regular session,
pre-open tick excluded): Finnhub `/quote` median +3.5 bp (AAPL, 35 pairs), −4.8 bp (NVDA,
35), +3.5 bp (SPY, 4), +2.5 bp (TEVA, 12), worst 83 bp in the volatile first minutes;
Tiingo −1.7 bp (AAPL, 5) and −1.3 bp (NVDA, 5), worst 3.7 bp, plus one SPY pair at
+10.9 bp (the stream carried a single SPY trade, so SPY pairs are few); Twelve Data +2.6 bp
(AAPL, 17). Twelve Data's worst, 108 bp at 14:31:06, is not a price disagreement: it is the
previous day's 15:59 close, which it was still serving a minute after the open. Compared with
the stream at the end of the bar it reports, instead of at receipt, Twelve Data differs by a
median +0.4 bp (AAPL, 18 pairs, worst 7.8 bp), which confirms that its price is the close
of a bar about a minute old. In pre-market, Finnhub `/quote` and Twelve Data
differed from the stream by +27 bp (AAPL) to +322 bp (NVDA): the size of the overnight move
they were missing. The sources agree on prices; they differ in how fresh and how complete
they are.

**What the stream is made of.** In pre-market, 4 of 6 checks against Tiingo's IEX prints
for NVDA matched a stream trade to the millisecond and the cent, so the free stream includes
IEX's trades. It also carries AAPL trades IEX did not have, so it is not IEX-only. But SPY
(1 trade in 16 minutes of the open) and TEVA (6) are nearly absent, so it is far from the
full consolidated tape. Finnhub does not document the composition. Trade condition codes
seen: `1,24` and `1,8,24` (pre-market), `8,24,41` (SPY); their meaning is not decoded.

### 2. TASE quotes

| Source | Result | Unit | Tag |
|---|---|---|---|
| Yahoo chart `TEVA.TA` | Works. Latest 1-minute bar and `regularMarketTime` trail receipt time by about **15 minutes** (see table below). Previous close included. | `ILA` (agorot): 13010 means ILS 130.10 | measured |
| Finnhub `/quote` and `/stock/profile2` for `TEVA.TA`, `LUMI.TA` | HTTP 403 "You don't have access to this resource." | | measured |
| Twelve Data `/quote` for `TEVA` on `XTAE` | HTTP 404 "This symbol is available starting with the Pro or Venture plan." Corrects the kickoff note that Basic has TASE end-of-day: Basic has no TASE prices at all. | | measured (23 calls, all HTTP 404 in the ledger) |
| Tiingo | No TASE instruments: searching "leumi" returns only the US OTC line `BLMIF`. | | measured |
| Pyth | No TASE feeds. Its 1,329 equity feeds are US (1,063), Hong Kong (108), China (61), index (45), Japan (22), Korea (18), Taiwan (10), India (1), other (1). | | measured |
| TASE Data Hub | Free products contain no prices. Prices are paid: delayed online feed USD 500/month for distribution; end-of-day USD 100/month internal, USD 375 distribution. | | documented |

**Yahoo `TEVA.TA` freshness [measured]** (TASE continuous trading; Thursday):

| Received (UTC) | Price (agorot) | Priced at (UTC) | Lag |
|---|---|---|---|
| 14:06:14 | 13010 | 13:51:13 | 15.0 min |
| 14:28:44 | 12950 | 14:13:42 | 15.0 min |
| 14:30:06 | 12990 | 14:14:58 | 15.1 min |
| 14:54:36 | 13140 | 14:39:30 | 15.1 min |
| 21:41:54 (TASE closed) | 13290 | 15:29:00 (bar), `regularMarketTime` 15:29:28 | the day's close |

Median and worst lag: 15.0 and 15.1 minutes over 4 samples; one liquid stock only. A Yahoo
adapter would label this `DELAYED`, `delay_minutes = 15`; after the close the same endpoint
serves the closing price, and the session is `CLOSED`. (No Yahoo adapter is built: the owner
excluded Yahoo on 2026-12-04, decision 1 in [ADR 0012](../decisions/0012-free-tier-source-matrix.md).)

**Cross-check of the TASE price.** Yahoo's `TEVA.TA` at 14:39:30 UTC was 13140 agorot
(ILS 131.40). Divided by the Bank of Israel rate of 3.27 that is USD 40.18; Teva in New York
traded at USD 40.32 between 14:39:09 and 14:39:36 (Finnhub `/quote`). The 0.35% gap is
within the cross-market spread and the intraday move of the shekel (Twelve Data's live
rate, 3.2658, gives USD 40.24). This confirms both the unit (agorot, divide by 100) and that
the Yahoo timestamp is the real price time, 15 minutes before receipt. **[measured]**

**TASE Data Hub, what registering would take** (not done, per the brief): create an account
on the TASE developer portal (`datahubapi.tase.co.il`; existing TASE website accounts can log
in), confirm by email, create an "app", then submit a "Request Access" application per
product. The application goes to TASE's Data Sales Team, "which will contact you shortly";
paid products need commercial approval and an agreement through `marketdatateam@tase.co.il`.
The guide does not say whether free products are activated without a call. Free products
(internal use): Securities - Basic (traded securities, companies, index membership,
security types), Indices - Basic, TASE indices online, Mutual Funds - Basic, Derivatives
Data - Basic, Lending Pool online, OTC Transactions online, Public Offerings online, TASE
Trading and Vacation Schedules. Whether "Securities - Basic" includes a sector field is
**not confirmed**; TASE's investor-relations product lists `sector` and `marketCap` fields,
and its end-of-day product lists `marketCap` in thousands of ILS. A third party reports that
TASE geofences its website API to Israeli addresses; the Data Hub guide says nothing about
location, and the Data Services page addresses "Israeli and international customers".
Reachability from the production server ([ADR 0009](../decisions/0009-deployment-truenas-cloudflare.md))
is **not measured**; test it with an unauthenticated request before relying on Data Hub.

### 3. Symbol search and mapping to `MIC:TICKER`

| Source | Measured behaviour | Mapping to `MIC:TICKER` |
|---|---|---|
| Finnhub `/search` | "TEVA" returns 11 results across listings (`TEVA`, `TEVA.TA`, German lines), with `TEVA.TA` twice under two descriptions. "leumi" and "elbit" return only `.TA` lines. `exchange=TA` filters to Tel Aviv. | Suffix `.TA` means `XTAE`. US results carry **no exchange**, so they need the US symbol list. |
| Finnhub `/stock/symbol?exchange=US` | 31,159 rows with operating MIC (`OOTC` 17,616, `XNAS` 5,704, `XNYS` 2,937, `ARCX` 2,848, `BATS` 1,699, `XASE` 322, `TXSE` 32, `IEXG` 1), type and FIGI. One call. | Direct: `mic` + `symbol`. Cache daily. |
| Finnhub `/stock/symbol?exchange=TA` | HTTP 401 "You don't have access to this resource." | |
| Twelve Data `/symbol_search` | "TEVA" returns 30 rows, each with `mic_code` (`XTAE`, `XNYS`, `IEXG`, `XFRA` ...), currency and type. "leumi" returns `LUMI` on `XTAE`, the US OTC line and two bonds. 1 credit per call [documented; not measured, because the probe ran before the scripts recorded Twelve Data's credit headers]. | Direct: `mic_code` + `symbol`; segment MICs (`XNGS`) need mapping to `XNAS`. |
| Twelve Data `/stocks?mic_code=XTAE` | 1,613 TASE instruments in one call; some rows have a number as both symbol and name (for example "204"), so the list needs filtering. Reports currency `ILS` while search reports `ILA` for the same exchange. | Direct. Cache daily. |
| Tiingo `/tiingo/utilities/search` | US and Canada only. | Needs a separate exchange lookup. |
| Yahoo `/v1/finance/search` | "teva" returns `TEVA` (NYSE) and `TEVA.TA` (Tel Aviv) **with sector and industry**, plus noise from Sao Paulo. | Exchange codes (`NYQ`, `TLV`) map to MICs. |

All measured on 2026-12-03 with one call per row.

### 4. Market cap, sector and ETF size

| Source | US stocks | TASE stocks | ETFs | Tag |
|---|---|---|---|---|
| Finnhub `/stock/profile2` | AAPL: market cap 5,100,069 (millions of USD), `finnhubIndustry` "Technology", shares outstanding 14,594.18 million | `TEVA.TA`, `LUMI.TA`: HTTP 403. **Trap:** the US tickers `TEVA` and `ESLT` return the *Tel Aviv* profile (exchange "TEL AVIV STOCK EXCHANGE", currency "USD") whose market cap divided by shares outstanding gives ILS 127.87 for Teva, matching the ILS price, not the USD 40 New York price. The value is in shekels under a dollar label. | SPY: empty `{}`. `/etf/profile`: HTTP 403. | measured |
| Twelve Data `/profile` | AAPL: sector "Technology", industry "Consumer Electronics". Worked on Basic although the pricing page lists profile as not included on Basic; treat as unreliable. No market cap (that is `/statistics`, not on Basic). | Not tried: TASE symbols need Pro. | Not on Basic (documented). | measured (1 call) / documented |
| Tiingo fundamentals | AAPL: daily market cap (5.12 trillion USD on 2026-12-02) and sector "Technology". TEVA: HTTP 400 "Free and Power plans are limited to the DOW 30"; sector "Field not available for free/evaluation". | None | None | measured |
| Yahoo | Sector and industry in search results; market cap needs `/v7/finance/quote` or `quoteSummary`, which answered HTTP 401 without a cookie and crumb. The spike did not work around this. | Same: `TEVA.TA` sector "Healthcare", industry "Drug Manufacturers—Specialty & Generic". No market cap without the cookie workaround. | Not tried | measured |
| TASE Data Hub | | Market cap in the paid end-of-day product (thousands of ILS); sector in the paid investor-relations product; free "Securities - Basic" unconfirmed. | | documented |

**Sector taxonomies differ by source**: Finnhub's `finnhubIndustry` is its own list at
industry level ("Technology", "Pharmaceuticals", "Aerospace & Defense"); Yahoo and Twelve
Data use an 11-sector scheme with Morningstar-style names ("Healthcare", "Technology");
Tiingo free gives sector only for the Dow 30. GICS itself is licensed by MSCI and S&P and
none of these free sources provide it.

### 5. Daily USD/ILS rate

| Source | Result | Tag |
|---|---|---|
| Bank of Israel SDMX `EXR/1.0/RER_USD_ILS` | Official representative rate, CSV, no key: 2026-12-01 3.257, 2026-12-02 3.258, 2026-12-03 3.27. | measured |
| Bank of Israel `PublicApi/GetExchangeRates` | USD 3.27, `lastUpdate` 2026-12-03 13:20:06 UTC (15:20 Israel). | measured |
| Twelve Data `/exchange_rate` | 3.26581 with timestamp 14:10:00 UTC, received about a minute later. Costs 1 credit [documented; not measured]. | measured |
| Finnhub `/forex/rates` | HTTP 403. | measured |
| Tiingo `/tiingo/fx/top?tickers=usdils` | Empty list: no ILS pair. | measured |

A first reading of the Bank of Israel CSV appeared to stop at 2026-11-30. That was a bug in
the spike's helper, which cut non-JSON bodies to 500 characters; fixed, and the rates above
come from the full response.

## Terms of use and licensing

Read on 2026-12-03. Quotations are from the vendor's own page unless marked [reported].

| Source | What the free use allows | Showing data to other people | Storage and other clauses |
|---|---|---|---|
| Finnhub | "All plan listed on Finnhub website is strictly for personal use unless explicitly stated otherwise." A personal plan "can't be used by any business even internally without a written approval." [documented] | "You hereby agree to not redistribute or share access to data or derived results from the data" without written approval. A treemap is a derived result. [documented] | "All data must be deleted should your subscription to that data ends." No attribution clause. [documented] |
| Twelve Data Basic | "Basic is not licensed for commercial use"; feature list says "Internal non-display usage". Terms 2.3(l): no commercial use of Free Tier data. [documented] | Terms 2.2(e): external display "only if and as expressly authorized by a Redistribution Rights Add-On". [documented] | Terms 2.3(g): no caching "beyond permitted timeframes specified in the Documentation". [documented] |
| Tiingo free | "For Basic and Power accounts, data is for internal and personal use only." [documented] | A website or app needs a redistribution licence by email. Exception: software where each user supplies their own Tiingo token. [documented] | Terms of Use 1.6(a): on the free or trial plan you may not "retain Tiingo Data in any persistent or durable storage" [reported; the terms page refused automated reading]. Attribution "Data sourced by Tiingo" when redistribution is permitted [reported]. |
| Yahoo (unofficial endpoints) | Yahoo Terms 2(d)(9): users may not "access or collect data ... from our Services using any automated means" without "express, prior permission"; 2(e): no access "for any commercial purpose". [documented] | 2(h): no distribution or transmission without "explicit written permission". [documented] | No published API, no rate limit, no stability promise. The batch quote endpoint now refuses requests without a session cookie and crumb (HTTP 401, measured). |
| Pyth Network | Hermes requires an API key since 2026-08-26 ([Pyth Core upgrade](https://docs.pyth.network/pro/pyth-core-upgrade)). The Free and Plus ($20) plans are view-only with no API; API access starts with Premium, "From $119/month" ([plans](https://app.pyth.com/plans)). [documented] | Plans FAQ: "Showing data to your users or running it in a product needs a Business plan." Price not published. [documented] | Extended-hours and overnight US equity feeds left Pyth Core on 2026-06-15 for Pyth Pro ([blog](https://www.pyth.network/blog/extended-hours-us-equity-data-moves-to-pyth-pro)). [documented] |
| TASE Data Hub | Free products are listed as "Free Product for Internal Use". None of them contains prices. [documented, 2026 price list] | Distribution licences, per month: "Securities Prices - Online (15-minute delay)" USD 500; "Securities EoD - Current Data" USD 375 (USD 100 internal); "Market Data for Company Websites" USD 110. [documented] | Registration required (see TASE section). Rate limit 10 requests per 2 seconds. [documented] |
| Bank of Israel | Public SDMX API, no key. Site terms: content is "the exclusive property of the Bank of Israel"; BoI publications say material "may be quoted, provided that the source is attributed". No explicit open-data licence found. [documented] | Parsell uses the rate to size tiles and would show it only in a tooltip with attribution. | None found. |

**What this means for Parsell** (the decision is in ADR 0012):

- No free source found here licenses showing prices to anyone but the account holder. The
  private launch in [ADR 0002](../decisions/0002-product-scope.md) already accepts that risk
  for invited members and guests; this spike does not change it, but it sharpens it.
- **Yahoo is a different kind of risk.** Finnhub and Twelve Data permit API access and
  restrict audience; Yahoo prohibits automated access itself. Yahoo should be used only where
  no other free source exists (TASE prices, TASE sectors), at a minimal request rate, and
  the owner should accept that explicitly. **Superseded by the owner's decision of
  2026-12-04: Yahoo is not used**; TASE prices and sectors wait for a compliant source chosen
  by M2 (decision 1 in [ADR 0012](../decisions/0012-free-tier-source-matrix.md)).
- **Tiingo's storage clause** (if confirmed) rules out keeping Tiingo prices in SQLite on the
  free plan: an adapter may hold them in memory only.
- **Pyth is no longer a free source.** The kickoff research and ADR 0003 listed it as the
  free overnight candidate; that path closed in 2026.

## Quota used

From the scripts' ledger (every call they made), plus a few manual requests during setup.

| Provider | Calls by the scripts | Of which refused | Published free limit | Share of daily limit |
|---|---|---|---|---|
| Finnhub REST | 574 | 8 (HTTP 403 for `.TA` and premium endpoints), 1 (HTTP 401 for the TASE symbol list) | 60 a minute | no daily limit |
| Finnhub WebSocket | 3 connections, 7 symbols each | 0 | 1 connection, 50 symbols (documented by third parties) | n/a |
| Twelve Data | 118 credits | 23 (HTTP 404, TASE needs Pro) | 8 a minute, 800 a day | 15% |
| Tiingo | 26 | 1 (HTTP 400, fundamentals beyond the Dow 30) | 50 an hour, 1,000 a day, 500 symbols a month | 3%; 5 unique symbols |
| Yahoo (unofficial) | 14 | 1 (HTTP 401, batch quote needs a crumb) | none published | n/a |
| Pyth Hermes | 3 by the scripts, about 6 by hand | all (HTTP 401) except the 2 catalogue reads | key required | n/a |
| Bank of Israel | 1 by the scripts, 2 by hand | 0 | none published | n/a |

The vendors' own meters agree with the published limits **[measured from response
headers]**: Finnhub sends `x-ratelimit-limit: 60` (per minute) on every call; Twelve Data
sends `api-credits-used` and `api-credits-left` per one-minute window summing to 8, and
`api-credits-request: 1` for `/quote`. No call was refused for rate reasons (no HTTP 429).
The busiest sliding windows in the ledger **[measured]**: Finnhub 26 calls in 60 seconds
(limit 60), Twelve Data 7 credits in 60 seconds (limit 8), Tiingo 23 calls in an hour
(limit 50).

## Not measured, and how to measure it

| Gap | Why | How to measure |
|---|---|---|
| US post-market beyond one short pass | Measured once, 21:41 to 21:56 UTC, on a quiet evening; not later in the session or on an earnings evening, when post-market volume is far higher | Rerun both freshness scripts with `--run-label us_post_market` around 00:00 UTC, and on an evening with large-cap earnings |
| US overnight on BOATS (from 01:00 UTC) | The spike ended before 01:00 UTC; in any case no free source is left to measure: Pyth Hermes answers HTTP 401 without a paid key, and BOATS trades are not on the consolidated tape in real time | Only with a BOATS-licensed feed (paid). A free check that costs little: run `measure_finnhub_websocket.py --run-label us_overnight` for 15 minutes after 01:00 UTC on a weeknight before 7 December, to confirm the stream is silent |
| US overnight on exchanges | NYSE Arca starts Sunday 6 December 2026, 21:00 New York (Monday 02:00 UTC) per NYSE's FAQ; Nasdaq reportedly the same day (press reports) | From Monday 7 December 02:05 UTC: `measure_finnhub_websocket.py --run-label us_overnight_exchange`; check whether trades arrive for AAPL and NVDA and which condition codes they carry |
| Pyth freshness | API key needed; keys come with paid plans | Not planned while Pyth is paid |
| TASE opening, Friday session, thinly traded TASE stocks | Only TEVA, at the end of a Thursday session, was sampled, and only through Yahoo, which the owner has since excluded | With the M2 TASE source once chosen ([ADR 0012](../decisions/0012-free-tier-source-matrix.md), decision 1): Monday to Friday 08:00 to 08:30 UTC with TEVA plus a small cap; on a Friday before 11:45 UTC |
| TASE Data Hub data | Registration was out of scope | After the owner decides to register: one call per free product, recording fields and HTTP reachability from the production server |
| Composition of Finnhub's free stream | Finnhub does not document which venues the free stream carries | Compare a day's stream trade count and volume per symbol with the consolidated volume from a licensed source |
| Finnhub at its 50-symbol stream limit (documented by third parties) | Only 7 symbols were subscribed | Subscribe 50 symbols and then a 51st; record whether the 51st is refused or silently dropped |
| Meaning of Finnhub trade condition codes (`1`, `8`, `24`, `41`) | Finnhub's code table is linked from its docs as a separate document that could not be read here | Read the table linked from [Finnhub's WebSocket docs](https://finnhub.io/docs/api/websocket-trades); then check whether extended-hours trades are flagged |
| Rate-limit behaviour when exceeded (HTTP 429 handling, penalties) | The polling schedules stayed under every limit (busiest windows above); the buckets as first sized would not have guaranteed it | A deliberate test against a throwaway key, if ever needed |

## Sources

Vendor terms and pricing:
[Finnhub terms](https://finnhub.io/terms-of-service),
[Twelve Data terms](https://twelvedata.com/terms),
[Twelve Data pricing](https://twelvedata.com/pricing),
[Tiingo documentation 1.1.6](https://www.tiingo.com/documentation/general/overview),
[Tiingo terms of use](https://app.tiingo.com/tos/) (not machine-readable from here; clauses reported via search),
[Yahoo terms](https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html),
[Pyth Core upgrade](https://docs.pyth.network/pro/pyth-core-upgrade),
[Pyth plans](https://app.pyth.com/plans),
[Pyth: extended-hours US equity data moves to Pyth Pro](https://www.pyth.network/blog/extended-hours-us-equity-data-moves-to-pyth-pro),
[Bank of Israel terms](https://boi.org.il/en/terms-of-use).

TASE:
[Data Hub price list 2026 (PDF)](https://content.tase.co.il/media/4imn13pz/2001_api_pricelist_2026_eng.pdf),
[Data Hub API guide (PDF)](https://content.tase.co.il/media/l5xjhjmz/2000_api_guide_eng.pdf),
[TASE data services](https://www.tase.co.il/en/content/products_lobby/data_services),
[TASE trading hours and holidays](https://www.tase.co.il/en/content/knowledge_center/trading_vacation_schedule),
[End-of-day securities product (market cap field)](https://datahub.tase.co.il/en/products/securities-data-eod-current-data/).

US sessions:
[NYSE extended-hours FAQ v5.0, November 2026 (PDF)](https://www.nyse.com/publicdocs/nyse/NYSE_Extended_Hours_Trading_FAQ.pdf),
[Blue Ocean FAQ](https://blueocean-tech.io/faq/).

FX:
[Bank of Israel: extracting representative rates from the series database (PDF)](https://www.boi.org.il/media/tzxbuhhj/extracting-representative-exchange-rates-from-the-new-series-database.pdf).
