# Market-data landscape, December 2026

Research date: 2026-12-03. Method: web search and vendors' own pricing and documentation pages.
Vendor marketing claims are marked as such; prices and terms change, so re-verify before
buying anything. This document informs [ADR 0002](../decisions/0002-product-scope.md) and
[ADR 0003](../decisions/0003-market-data-provider-adapters.md).

## Headline findings

1. **No single affordable provider covers every exchange in real time.** Platforms that appear
   to do so license exchanges one by one.
2. **Licensing is the binding constraint.** Every self-serve plan reviewed is licensed for
   personal or internal use. Showing prices to other people on a website is redistribution
   and requires business plans and exchange display fees. This applies to view-only products.
3. **Real-time TASE data is not available self-serve.** Twelve Data and Finnhub give TASE
   end-of-day prices. The official route is TASE Data Hub, priced on request.
4. **Overnight US data (BOATS) became widely available in 2026**, from roughly $9 per month
   for personal use.

## Providers

### Twelve Data
- Individual plans: Basic $0 (8 requests/min, 800/day), Grow $29 to $79, Pro $99 to $229,
  Ultra $329 to $999 per month.
- Real-time US on all plans; pre/post-market only on Pro and above; real-time EU on Pro.
- TASE (`XTAE`) listed with delay "EOD".
- Individual plans are for personal or internal use; Basic is not licensed for commercial
  use; showing data to website users requires a business plan.
- Sources: [pricing](https://twelvedata.com/pricing), [TASE exchange page](https://twelvedata.com/exchanges/xtae).

### Finnhub
- Self-serve plans $49.99 to $199.99 per month, all "personal use"; a free tier exists.
- WebSocket streams real-time US stocks, LSE, forex and crypto. Other international markets
  are end-of-day on self-serve plans; real-time international requires Enterprise.
- Sources: [pricing](https://finnhub.io/pricing-stock-api-market-data), [WebSocket docs](https://finnhub.io/docs/api/websocket-trades).

### Tiingo
- BOATS overnight add-on: $9 per month at cost ($8 licence plus $1 compliance), requires the
  Power ($30) or Commercial ($50) plan. Real-time ticks and top of book over WebSocket,
  snapshots and overnight bars over REST, 12,000+ US equities (vendor's figure).
- Both individual and commercial plans are "internal use only"; redistribution is
  $500 per month plus licence fees.
- Also offers IEX real-time and consolidated real-time US feeds.
- Sources: [BOATS product](https://www.tiingo.com/products/boats-blue-ocean-ats-real-time-overnight-stock-prices), [launch post](https://www.tiingo.com/blog/blue-ocean-ats-overnight-stock-data/), [docs](https://www.tiingo.com/documentation/boats).

### Databento
- Blue Ocean ATS real-time and historical data since April 2026, dataset `OCEA.MEMOIR`,
  full depth. Usage-based, institutional-grade pricing.
- Source: [announcement](https://databento.com/blog/blue-ocean-ats-now-available).

### QUODD
- Overnight API covering NMS securities on BOATS, 20:00 to 04:00 New York time.
- Source: [announcement](https://www.quodd.com/insights/overnight-api-now-live-24-5-market-data-access).

### Pyth Network
- Blue Ocean signed an exclusive partnership (through end of 2026) making Pyth the only
  distributor publishing its overnight US equity data on-chain. Pyth data is readable through
  public APIs. **Coverage and data terms are unverified**; a candidate for the M1 spike.
- Source: [announcement](https://blueocean-tech.io/2025/09/25/pyth-blue-ocean-ats-joins-pyth-network-institutional-overnight-hours-us-equity-data/).

### EODHD
- "Live" API delayed 15 to 20 minutes for "almost all exchanges"; WebSocket real-time appears
  to cover US stocks, forex and crypto only. TASE coverage unconfirmed. Free tier is too
  small for a live map (about 20 calls per day).
- Source: [live delayed API](https://eodhd.com/financial-apis/live-ohlcv-stocks-api).

### TASE (official)
- **TASE Data Hub**: API for online, end-of-day and historical data. Licensing is split into
  internal use and redistribution. The TASE site lists both free and paid products. Prices on
  request. Burst limit 10 requests per 2 seconds.
- One third-party source reports the public API is reachable only from Israel.
- Real-time feeds to members and vendors use TASE's proprietary protocol (institutional).
- Sources: [TASE data services](https://www.tase.co.il/en/content/products_lobby/data_services),
  [TASE store](https://store.tase.co.il/en/categories/4).

### Others noted, not evaluated
- ICE consolidated feed: TASE with Level 2 depth (institutional). [ICE catalog](https://developer.ice.com/fixed-income-data-services/catalog/tel-aviv-stock-exchange-tase)
- iTick and Kun Data (StockerAPI): third-party TASE APIs; quality and licensing unknown.

## Exchange facts

- **TASE moved to Monday to Friday trading on 5 January 2026.**
  Sources: [TASE announcement](https://www.tase.co.il/en/content/about/tradingdays_change),
  [MSCI notice](https://app2.msci.com/webapp/index_ann/DocGet?pub_key=5P%2FP7%2F0GDSk%3D&lang=en&format=html).
- **BOATS overnight session**: 20:00 to 04:00 New York time; vendors disagree on whether the
  week runs Sunday to Thursday or Sunday to Friday nights. To be verified against the venue's
  own calendar in M1.

## Open questions for the M1 spike

- What do TASE Data Hub's free products actually contain, and can they be called from the server's location?
- Does Pyth's equity coverage include individual US stocks overnight, and do its terms allow display?
- How fresh are free-tier US prices in practice (measured against a reference)?
- Which free source provides market caps for TASE stocks?
