# Free market-data source spike, December 2026

Time-boxed measurement scripts for milestone M1. Findings:
[docs/research/2026-12-free-source-evaluation.md](../../docs/research/2026-12-free-source-evaluation.md).
Decision: [ADR 0012](../../docs/decisions/0012-free-tier-source-matrix.md).

These scripts are spike code: they exist to make the measurements reproducible, not to be
imported by the backend. The production adapters will be written fresh in
`backend/src/parsell/market_data/` with tests against recorded responses.

Quality bar met here: `ruff check` (rules E, F, W, I, UP, B, SIM, RUF, line length 120) and
`ruff format` clean; pyright **standard** mode clean. Pyright **strict** reports only
`reportUnknown*` findings, all from narrowing untyped vendor JSON with `isinstance`; the
production adapters parse vendor JSON into typed models instead, so this is not carried over.

## Files

| File | What it does |
|---|---|
| `spike_common.py` | Key loading, redaction, per-provider token buckets, quota ledger |
| `measure_rest_freshness.py` | Polls Finnhub `/quote`, Twelve Data `/quote`, Tiingo `/iex` and Pyth Hermes (and Yahoo's chart endpoint only with `--include-yahoo`); records each quote's own timestamp against receipt time |
| `measure_finnhub_websocket.py` | Subscribes to Finnhub's free trade stream; records message cadence and trade-to-receipt lag per symbol |
| `probe_search_profiles_fx.py` | Fixed set of calls for symbol search, company profiles (market cap, sector), ETF data and USD/ILS (Yahoo only when named in `--providers`) |
| `summarize_results.py` | Turns `results/*.jsonl` into the Markdown tables used in the research document |

## Keys and safety

- Keys are read from `PARSELL_FINNHUB_API_KEY`, `PARSELL_TWELVE_DATA_API_KEY` and
  `PARSELL_TIINGO_API_KEY`, either in the environment or in the env file named by
  `PARSELL_ENV_FILE` (default: the main checkout's `.env`). No key is in this directory.
- REST keys travel in headers (`X-Finnhub-Token`, `Authorization: apikey`,
  `Authorization: Token`), never in URLs. Finnhub's WebSocket needs the token in its URL, so
  that script never prints or stores the URL.
- Requests that carry a key never follow redirects: httpx drops `Authorization` on a
  cross-origin redirect but would forward `X-Finnhub-Token`. Only keyless requests (Bank of
  Israel, Yahoo) follow redirects.
- Everything printed or written passes through `redact_secrets`, including the message of any
  unexpected exception a script reports.
- Raw output goes to `results/`, which is gitignored: it holds vendor prices, and the
  research document keeps the summaries.

## Running

Python 3.14 through `uv`, so nothing is installed globally. Run from this directory:

```sh
# One session's freshness sample (pick the label for the session you are in)
uv run --no-project --python 3.14 --with httpx python measure_rest_freshness.py \
    --run-label us_regular --duration-minutes 25 --tick-seconds 30

# Stream cadence (Finnhub free allows one connection and 50 symbols per key)
uv run --no-project --python 3.14 --with httpx --with websockets python measure_finnhub_websocket.py \
    --run-label us_regular --duration-minutes 15

# Coverage probes (search, profiles, FX). --providers limits the run to a subset; unknown
# names are refused, and only the selected providers' keys are needed
uv run --no-project --python 3.14 --with httpx python probe_search_profiles_fx.py     --providers finnhub,finnhub_reference,twelve_data,tiingo,bank_of_israel

# Summary tables
uv run --no-project --python 3.14 python summarize_results.py
```

**Yahoo is off by default.** The owner decided on 2026-12-04 not to use Yahoo, whose terms
prohibit automated access (decision 1 in [ADR 0012](../../docs/decisions/0012-free-tier-source-matrix.md)).
`--include-yahoo` (freshness) and `--providers ...,yahoo` (probes) exist only to reproduce
the measurement of 2026-12-03; they send a browser User-Agent, on Yahoo requests only.

Before a run, check the local clock against NTP (on Windows:
`w32tm /stripchart /computer:time.windows.com /samples:3 /dataonly`); lag is computed from
the local clock.

## Call budgets per run

Each script enforces its own token bucket and run cap (`ProviderBudget`). Two scripts
running at once each hold their own bucket, so the caps below are set so that any two
together stay under the published limit.

| Provider | Published free limit | Freshness run cap | Probe run cap |
|---|---|---|---|
| Finnhub | 60/min, 30/s | 50/min, 260 per run | 30/min, 30 per run |
| Twelve Data Basic | 8 credits/min, 800/day | 7/min, 70 per run | 3/min, 14 per run |
| Tiingo free | 50/hour, 1,000/day, 500 symbols/month | 40/hour, 14 per run | 20/hour, 10 per run |
| Yahoo (unofficial; opt-in only) | none published | 6 per run | 4 per run |
| Pyth Hermes | API key required since 2026-08-26 | 4 per run | none |

## Measuring the sessions this spike could not observe

The spike ran on Thursday 2026-12-03 from 14:00 to 15:00 UTC (US pre-market, the start of
the US regular session, the end of the TASE session) and from 21:40 to 22:00 UTC (US
post-market, one short pass). To measure the rest, rerun the two freshness scripts with
these labels:

| Session | When (UTC, winter time) | Label | Notes |
|---|---|---|---|
| US post-market, later in the session | 21:00 to 01:00 | `us_post_market` | Measured once, 21:41 to 21:56 UTC; repeat near 00:00 UTC and on an earnings evening |
| US overnight | 01:00 to 09:00 (ATSs), 02:00 to 09:00 (exchanges), Sunday to Thursday nights (New York) | `us_overnight` | From Sunday 2026-12-06 21:00 New York (Monday 02:00 UTC), Nasdaq and NYSE Arca run their own overnight session, reported to the SIP; check whether Finnhub's stream then carries overnight trades |
| TASE opening, and a Friday session | 07:59 to 08:30 Monday to Friday; Friday trading ends 11:45 | n/a | No compliant free TASE price source exists; Yahoo is excluded (owner decision 1, ADR 0012). Measure the **M2 TASE source** at the open and on a Friday once it is chosen, through its own adapter or a script added for it |
