"""Probe what each free source offers for search, company profiles, ETF size and USD/ILS.

Unlike the freshness scripts, this one makes a fixed, small set of calls (31 with every
provider, 29 by default without Yahoo) and records a digest of each answer: HTTP status, the
fields Parsell would need, and how results map to `MIC:TICKER`. It answers coverage
questions, not freshness questions.

Requests that carry a key never follow redirects (see `get_json_within_budget`); only the
keyless Bank of Israel and Yahoo requests do.

Each budget keeps this script alone within the published limit: burst plus one window of
refill stays at or under it (the sizing rule in `spike_common.ProviderBudget`). Two scripts
on the same key hold separate buckets, so do not run this at the same time as the freshness
script (README, "Call budgets per run").

Usage (from this directory, as in README.md):
    uv run --no-project --python 3.14 --with httpx python probe_search_profiles_fx.py \
        --providers finnhub,twelve_data
"""

from __future__ import annotations

import argparse
import asyncio
import json
from typing import Any

import httpx

from spike_common import (
    FINNHUB_KEY_VARIABLE,
    RESULTS_DIRECTORY,
    TIINGO_KEY_VARIABLE,
    TWELVE_DATA_KEY_VARIABLE,
    YAHOO_BROWSER_USER_AGENT,
    ProviderBudget,
    append_jsonl,
    describe_error,
    get_json_within_budget,
    isoformat_utc,
    load_api_keys,
    safe_print,
)

PROBE_RESULTS_PATH = RESULTS_DIRECTORY / "probe-results.jsonl"

SEARCH_QUERIES = ("TEVA", "leumi", "elbit", "apple")


def digest_payload(payload: Any, interesting_keys: tuple[str, ...], list_key: str | None = None) -> Any:
    """Keep only the fields the spike reports on, so the digest stays readable."""
    if isinstance(payload, dict) and list_key and isinstance(payload.get(list_key), list):
        rows: list[Any] = payload[list_key]
        return {
            "result_count": len(rows),
            "first_results": [
                {key: row.get(key) for key in interesting_keys if isinstance(row, dict)} for row in rows[:12]
            ],
        }
    if isinstance(payload, list):
        rows_list: list[Any] = payload
        return {
            "result_count": len(rows_list),
            "first_results": [
                {key: row.get(key) for key in interesting_keys} if isinstance(row, dict) else row
                for row in rows_list[:12]
            ],
        }
    if isinstance(payload, dict):
        picked = {key: payload.get(key) for key in interesting_keys if key in payload}
        return picked or {"raw": json.dumps(payload)[:400]}
    return {"raw": str(payload)[:400]}


class CoverageProbe:
    """Runs the fixed probe list against each provider and records digests."""

    def __init__(self, client: httpx.AsyncClient, api_keys: dict[str, str]) -> None:
        # Credential headers are built on first use, so a run limited to some providers
        # needs only those providers' keys (`run_probes` checks them before starting).
        self._client = client
        self._api_keys = api_keys
        # Burst plus one window of refill, against the published limit: Finnhub 10 + 30 = 40
        # of 60 a minute, Twelve Data 3 + 3 = 6 of 8 a minute, Tiingo 3 + 20 = 23 of 50 an
        # hour. Construction checks the rule (ProviderBudget).
        self.finnhub_budget = ProviderBudget("finnhub", 10, 30 / 60, 30, published_limit=60, limit_window_seconds=60)
        self.twelve_data_budget = ProviderBudget(
            "twelve_data", 3, 3 / 60, 14, published_limit=8, limit_window_seconds=60
        )
        self.tiingo_budget = ProviderBudget("tiingo", 3, 20 / 3600, 10, published_limit=50, limit_window_seconds=3600)
        # Yahoo (opt-in only) and the Bank of Israel publish no rate limit.
        self.yahoo_budget = ProviderBudget("yahoo", 2, 1 / 10, 4)
        self.bank_of_israel_budget = ProviderBudget("bank_of_israel", 2, 1, 3)

    @property
    def _finnhub_headers(self) -> dict[str, str]:
        return {"X-Finnhub-Token": self._api_keys[FINNHUB_KEY_VARIABLE]}

    @property
    def _twelve_data_headers(self) -> dict[str, str]:
        return {"Authorization": f"apikey {self._api_keys[TWELVE_DATA_KEY_VARIABLE]}"}

    @property
    def _tiingo_headers(self) -> dict[str, str]:
        return {"Authorization": f"Token {self._api_keys[TIINGO_KEY_VARIABLE]}", "Content-Type": "application/json"}

    async def _probe(
        self,
        budget: ProviderBudget,
        label: str,
        url: str,
        *,
        params: dict[str, str] | None = None,
        headers: dict[str, str] | None = None,
        interesting_keys: tuple[str, ...] = (),
        list_key: str | None = None,
        credits: int = 1,
        follow_redirects: bool = False,
    ) -> Any:
        response = await get_json_within_budget(
            self._client,
            budget,
            url,
            endpoint_label=f"{budget.provider} {label}",
            params=params,
            headers=headers,
            credits=credits,
            follow_redirects=follow_redirects,
        )
        digest = digest_payload(response.payload, interesting_keys, list_key)
        record = {
            "provider": budget.provider,
            "probe": label,
            "params": params or {},
            "status": response.status_code,
            "received_at": isoformat_utc(response.received_at),
            "digest": digest,
        }
        append_jsonl(PROBE_RESULTS_PATH, record)
        safe_print(f"{budget.provider:<14} {label:<40} {response.status_code} {json.dumps(digest)[:700]}")
        return response.payload

    async def probe_finnhub(self) -> None:
        """Search, symbol lists, profiles, metrics, ETF profile and forex on Finnhub free."""
        base = "https://finnhub.io/api/v1"
        search_keys = ("symbol", "displaySymbol", "description", "type")
        for query in SEARCH_QUERIES:
            await self._probe(
                self.finnhub_budget,
                "/search",
                f"{base}/search",
                params={"q": query},
                headers=self._finnhub_headers,
                interesting_keys=search_keys,
                list_key="result",
            )
        await self._probe(
            self.finnhub_budget,
            "/search exchange=TA",
            f"{base}/search",
            params={"q": "TEVA", "exchange": "TA"},
            headers=self._finnhub_headers,
            interesting_keys=search_keys,
            list_key="result",
        )
        await self._probe(
            self.finnhub_budget,
            "/stock/symbol exchange=TA",
            f"{base}/stock/symbol",
            params={"exchange": "TA"},
            headers=self._finnhub_headers,
            interesting_keys=("symbol", "displaySymbol", "description", "type", "mic", "currency"),
        )
        profile_keys = (
            "ticker",
            "name",
            "exchange",
            "country",
            "currency",
            "marketCapitalization",
            "shareOutstanding",
            "finnhubIndustry",
            "ipo",
        )
        for symbol in ("AAPL", "TEVA", "TEVA.TA", "LUMI.TA", "ESLT", "SPY"):
            await self._probe(
                self.finnhub_budget,
                "/stock/profile2",
                f"{base}/stock/profile2",
                params={"symbol": symbol},
                headers=self._finnhub_headers,
                interesting_keys=profile_keys,
            )
        await self._probe(
            self.finnhub_budget,
            "/stock/metric",
            f"{base}/stock/metric",
            params={"symbol": "TEVA.TA", "metric": "all"},
            headers=self._finnhub_headers,
            interesting_keys=("symbol", "metricType", "error"),
        )
        await self._probe(
            self.finnhub_budget,
            "/etf/profile",
            f"{base}/etf/profile",
            params={"symbol": "SPY"},
            headers=self._finnhub_headers,
            interesting_keys=("symbol", "profile", "error"),
        )
        await self._probe(
            self.finnhub_budget,
            "/forex/rates",
            f"{base}/forex/rates",
            params={"base": "USD"},
            headers=self._finnhub_headers,
            interesting_keys=("base", "error"),
        )

    async def probe_finnhub_reference(self) -> None:
        """Finnhub's US symbol list: the only Finnhub source of a MIC per US ticker.

        `/search` returns bare US tickers without an exchange, so mapping a search result to
        `MIC:TICKER` needs this list (one large call, meant to be cached daily).
        """
        response = await get_json_within_budget(
            self._client,
            self.finnhub_budget,
            "https://finnhub.io/api/v1/stock/symbol",
            endpoint_label="finnhub /stock/symbol exchange=US",
            params={"exchange": "US"},
            headers=self._finnhub_headers,
        )
        rows: Any = response.payload if isinstance(response.payload, list) else []
        mic_counts: dict[str, int] = {}
        type_counts: dict[str, int] = {}
        picked: dict[str, Any] = {}
        for row in rows:
            if not isinstance(row, dict):
                continue
            mic_counts[str(row.get("mic"))] = mic_counts.get(str(row.get("mic")), 0) + 1
            type_counts[str(row.get("type"))] = type_counts.get(str(row.get("type")), 0) + 1
            if row.get("symbol") in ("AAPL", "SPY", "TEVA", "CKX", "ESLT", "BRK.B"):
                picked[str(row.get("symbol"))] = row
        digest = {
            "result_count": len(rows),
            "mic_counts": dict(sorted(mic_counts.items(), key=lambda item: -item[1])[:15]),
            "type_counts": dict(sorted(type_counts.items(), key=lambda item: -item[1])[:10]),
            "examples": picked,
        }
        append_jsonl(
            PROBE_RESULTS_PATH,
            {
                "provider": "finnhub",
                "probe": "/stock/symbol exchange=US",
                "status": response.status_code,
                "received_at": isoformat_utc(response.received_at),
                "digest": digest if rows else {"raw": str(response.payload)[:300]},
            },
        )
        safe_print(f"finnhub /stock/symbol exchange=US {response.status_code} {json.dumps(digest)[:1500]}")

    async def probe_twelve_data(self) -> None:
        """Search, TASE reference list, profile and USD/ILS on Twelve Data Basic."""
        base = "https://api.twelvedata.com"
        search_keys = (
            "symbol",
            "instrument_name",
            "exchange",
            "mic_code",
            "exchange_timezone",
            "instrument_type",
            "country",
            "currency",
            "access",
        )
        for query in ("TEVA", "leumi"):
            await self._probe(
                self.twelve_data_budget,
                "/symbol_search",
                f"{base}/symbol_search",
                params={"symbol": query, "outputsize": "30"},
                headers=self._twelve_data_headers,
                interesting_keys=search_keys,
                list_key="data",
            )
        await self._probe(
            self.twelve_data_budget,
            "/stocks mic_code=XTAE",
            f"{base}/stocks",
            params={"mic_code": "XTAE"},
            headers=self._twelve_data_headers,
            interesting_keys=("symbol", "name", "currency", "exchange", "mic_code", "type", "access"),
            list_key="data",
        )
        await self._probe(
            self.twelve_data_budget,
            "/profile",
            f"{base}/profile",
            params={"symbol": "AAPL"},
            headers=self._twelve_data_headers,
            interesting_keys=("symbol", "name", "exchange", "mic_code", "sector", "industry", "code", "message"),
        )
        await self._probe(
            self.twelve_data_budget,
            "/exchange_rate",
            f"{base}/exchange_rate",
            params={"symbol": "USD/ILS"},
            headers=self._twelve_data_headers,
            interesting_keys=("symbol", "rate", "timestamp", "code", "message"),
        )
        await self._probe(
            self.twelve_data_budget,
            "/quote prepost=true",
            f"{base}/quote",
            params={"symbol": "AAPL", "interval": "1min", "prepost": "true"},
            headers=self._twelve_data_headers,
            interesting_keys=("symbol", "datetime", "timestamp", "close", "is_market_open", "code", "message"),
        )

    async def probe_tiingo(self) -> None:
        """Search, fundamentals (market cap, sector) and FX on Tiingo free."""
        base = "https://api.tiingo.com"
        search_keys = ("ticker", "name", "assetType", "countryCode", "isActive", "permaTicker", "openFIGIComposite")
        for query in ("teva", "leumi"):
            await self._probe(
                self.tiingo_budget,
                "/tiingo/utilities/search",
                f"{base}/tiingo/utilities/search",
                params={"query": query},
                headers=self._tiingo_headers,
                interesting_keys=search_keys,
            )
        await self._probe(
            self.tiingo_budget,
            "/tiingo/fundamentals/meta",
            f"{base}/tiingo/fundamentals/meta",
            params={"tickers": "aapl,teva"},
            headers=self._tiingo_headers,
            interesting_keys=(
                "ticker",
                "name",
                "sector",
                "industry",
                "sicSector",
                "sicIndustry",
                "location",
                "isADR",
                "reportingCurrency",
                "detail",
            ),
        )
        for ticker in ("aapl", "teva"):
            await self._probe(
                self.tiingo_budget,
                "/tiingo/fundamentals/{ticker}/daily",
                f"{base}/tiingo/fundamentals/{ticker}/daily",
                params={"startDate": "2026-12-01"},
                headers=self._tiingo_headers,
                interesting_keys=("date", "marketCap", "enterpriseVal", "detail"),
            )
        await self._probe(
            self.tiingo_budget,
            "/tiingo/fx/top",
            f"{base}/tiingo/fx/top",
            params={"tickers": "usdils"},
            headers=self._tiingo_headers,
            interesting_keys=("ticker", "quoteTimestamp", "midPrice", "bidPrice", "askPrice", "detail"),
        )

    async def probe_yahoo(self) -> None:
        """Yahoo search and quote (unofficial). Two requests, and only when named in --providers."""
        await self._probe(
            self.yahoo_budget,
            "/v1/finance/search",
            "https://query1.finance.yahoo.com/v1/finance/search",
            params={"q": "teva", "quotesCount": "10", "newsCount": "0"},
            headers={"User-Agent": YAHOO_BROWSER_USER_AGENT},
            interesting_keys=("symbol", "shortname", "exchange", "exchDisp", "quoteType", "sector", "industry"),
            list_key="quotes",
            follow_redirects=True,
        )
        await self._probe(
            self.yahoo_budget,
            "/v7/finance/quote",
            "https://query1.finance.yahoo.com/v7/finance/quote",
            params={"symbols": "AAPL,TEVA.TA"},
            headers={"User-Agent": YAHOO_BROWSER_USER_AGENT},
            interesting_keys=("quoteResponse", "finance"),
            follow_redirects=True,
        )

    async def probe_bank_of_israel(self) -> None:
        """Bank of Israel representative USD/ILS rate: official, public SDMX API, no key."""
        response = await get_json_within_budget(
            self._client,
            self.bank_of_israel_budget,
            "https://edge.boi.org.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/RER_USD_ILS",
            endpoint_label="bank_of_israel EXR RER_USD_ILS",
            params={"startperiod": "2026-11-25", "format": "csv"},
            follow_redirects=True,
        )
        text = response.payload if isinstance(response.payload, str) else json.dumps(response.payload)
        record = {
            "provider": "bank_of_israel",
            "probe": "EXR/1.0/RER_USD_ILS csv",
            "status": response.status_code,
            "received_at": isoformat_utc(response.received_at),
            "digest": {"raw_tail": text[-500:]},
        }
        append_jsonl(PROBE_RESULTS_PATH, record)
        safe_print(f"bank_of_israel EXR RER_USD_ILS {response.status_code} {text[-500:]}")


# Each probe group and the key it needs (None: the source needs no key).
REQUIRED_KEY_BY_PROVIDER: dict[str, str | None] = {
    "finnhub": FINNHUB_KEY_VARIABLE,
    "finnhub_reference": FINNHUB_KEY_VARIABLE,
    "twelve_data": TWELVE_DATA_KEY_VARIABLE,
    "tiingo": TIINGO_KEY_VARIABLE,
    "yahoo": None,
    "bank_of_israel": None,
}
ALL_PROVIDERS = tuple(REQUIRED_KEY_BY_PROVIDER)
# Yahoo runs only when named in --providers: owner decision 1 of 2026-12-04 (ADR 0012)
# excludes it, because its terms prohibit automated access. Naming it is kept only to
# reproduce the measurement of 2026-12-03.
DEFAULT_PROVIDERS = tuple(name for name in ALL_PROVIDERS if name != "yahoo")


async def run_probes(selected_providers: tuple[str, ...]) -> None:
    """Run the selected providers' probes concurrently; each stays within its own budget.

    Args:
        selected_providers: Names from `ALL_PROVIDERS`, already validated.

    Raises:
        SystemExit: A selected provider's key is missing, or a probe group failed.
    """
    api_keys = load_api_keys()
    needed_keys = {key for name in selected_providers if (key := REQUIRED_KEY_BY_PROVIDER[name]) is not None}
    missing_keys = sorted(needed_keys - set(api_keys))
    if missing_keys:
        raise SystemExit(f"Missing keys for the selected providers: {', '.join(missing_keys)}")
    failed_providers: list[str] = []
    # Redirects are off for the whole client and enabled per request only where no key is sent.
    async with httpx.AsyncClient(timeout=30.0) as client:
        probe = CoverageProbe(client, api_keys)
        probes_by_provider = {
            "finnhub": probe.probe_finnhub,
            "finnhub_reference": probe.probe_finnhub_reference,
            "twelve_data": probe.probe_twelve_data,
            "tiingo": probe.probe_tiingo,
            "yahoo": probe.probe_yahoo,
            "bank_of_israel": probe.probe_bank_of_israel,
        }
        # return_exceptions keeps one failing provider from cancelling the others, and lets
        # every failure be reported through the redactor instead of a raw traceback, whose
        # message could quote a URL or a header value.
        results = await asyncio.gather(
            *(probes_by_provider[name]() for name in selected_providers), return_exceptions=True
        )
        for name, result in zip(selected_providers, results, strict=True):
            if isinstance(result, BaseException):
                failed_providers.append(name)
                safe_print(f"{name}: probe failed: {describe_error(result)}")
        safe_print(
            f"probes run: {', '.join(selected_providers)}; credits spent:",
            {
                budget.provider: budget.spent_credits
                for budget in (
                    probe.finnhub_budget,
                    probe.twelve_data_budget,
                    probe.tiingo_budget,
                    probe.yahoo_budget,
                    probe.bank_of_israel_budget,
                )
            },
        )
    if failed_providers:
        raise SystemExit(f"probes failed for: {', '.join(failed_providers)}")


def main() -> None:
    """Parse arguments and run the probes."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--providers",
        default=",".join(DEFAULT_PROVIDERS),
        help=f"Comma-separated subset of: {', '.join(ALL_PROVIDERS)} (default leaves out yahoo, excluded by the owner)",
    )
    arguments = parser.parse_args()
    selected = tuple(dict.fromkeys(name.strip() for name in arguments.providers.split(",") if name.strip()))
    # A typo must stop the run, not silently shrink it to the names that happen to match.
    unknown = [name for name in selected if name not in REQUIRED_KEY_BY_PROVIDER]
    if unknown:
        parser.error(f"unknown provider(s): {', '.join(unknown)}; choose from {', '.join(ALL_PROVIDERS)}")
    if not selected:
        parser.error(f"no provider given; choose from {', '.join(ALL_PROVIDERS)}")
    asyncio.run(run_probes(selected))


if __name__ == "__main__":
    main()
