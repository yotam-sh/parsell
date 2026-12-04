"""Measure how fresh free-tier REST quotes are, per provider, in the session observed now.

For every sample the script records the quote's own timestamp and the wall-clock UTC time at
receipt; the difference is the observed lag. The lag mixes three things: the provider's
designed delay, its processing time, and the time since the instrument last traded. That is
why each run samples liquid symbols (where the last trade is seconds old) and one illiquid
symbol (where it can be minutes old).

Yahoo is off by default: the owner decided on 2026-12-04 not to use Yahoo (decision 1 in
ADR 0012), and `--include-yahoo` exists only to reproduce the measurement of 2026-12-03.

Usage (from this directory, as in README.md):
    uv run --no-project --python 3.14 --with httpx python measure_rest_freshness.py \
        --run-label us_regular --duration-minutes 25 --tick-seconds 30

Output: one JSON line per quote in `results/rest-samples.jsonl`, plus the quota ledger.
"""

from __future__ import annotations

import argparse
import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from spike_common import (
    FINNHUB_KEY_VARIABLE,
    RESULTS_DIRECTORY,
    TIINGO_KEY_VARIABLE,
    TWELVE_DATA_KEY_VARIABLE,
    YAHOO_BROWSER_USER_AGENT,
    CallBudgetExhausted,
    ProviderBudget,
    TimedResponse,
    append_jsonl,
    describe_error,
    get_json_within_budget,
    isoformat_utc,
    load_api_keys,
    safe_print,
)

REST_SAMPLES_PATH = RESULTS_DIRECTORY / "rest-samples.jsonl"


@dataclass(frozen=True)
class WatchedInstrument:
    """An instrument in the spike's watch list, with each vendor's spelling of it."""

    instrument_id: str
    finnhub_symbol: str | None = None
    twelve_data_symbol: str | None = None
    twelve_data_mic: str | None = None
    tiingo_symbol: str | None = None
    yahoo_symbol: str | None = None


# Liquid names show the feed's own delay; CKX (a thinly traded NYSE American stock) shows how
# staleness from infrequent trading looks; TEVA trades in New York and Tel Aviv, so its two
# prices can be cross-checked through USD/ILS (the Tel Aviv price came only from Yahoo, so
# that cross-check now needs `--include-yahoo`).
# Twelve Data Basic answers XTAE symbols with "available starting with the Pro or Venture
# plan" (measured 2026-12-03), so XTAE:TEVA has no Twelve Data spelling here; run
# probe_search_profiles_fx.py to re-check that.
WATCHED_INSTRUMENTS = (
    WatchedInstrument("XNAS:AAPL", "AAPL", "AAPL", None, "aapl", "AAPL"),
    WatchedInstrument("XNAS:NVDA", "NVDA", None, None, "nvda", None),
    WatchedInstrument("ARCX:SPY", "SPY", "SPY", None, "spy", None),
    WatchedInstrument("XASE:CKX", "CKX", None, None, "ckx", None),
    WatchedInstrument("XNYS:TEVA", "TEVA", None, None, None, None),
    WatchedInstrument("XTAE:TEVA", "TEVA.TA", None, None, None, "TEVA.TA"),
)


def from_unix_seconds(value: Any) -> datetime | None:
    """Convert a vendor Unix timestamp in seconds to UTC, treating 0 and junk as missing."""
    try:
        seconds = float(value)
    except (TypeError, ValueError):
        return None
    if seconds <= 0:
        return None
    return datetime.fromtimestamp(seconds, UTC)


def from_iso8601(value: Any) -> datetime | None:
    """Parse an ISO 8601 timestamp with offset (Tiingo's format) to UTC."""
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return None
    return parsed.astimezone(UTC)


def build_sample_record(
    *,
    run_label: str,
    sample_index: int,
    provider: str,
    endpoint: str,
    instrument: WatchedInstrument,
    vendor_symbol: str,
    response: TimedResponse,
    price: Any,
    source_timestamp: datetime | None,
    source_timestamp_kind: str,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Assemble one measurement record; lag is receipt time minus the quote's own time."""
    lag_seconds = (
        round((response.received_at - source_timestamp).total_seconds(), 3) if source_timestamp is not None else None
    )
    return {
        "run_label": run_label,
        "sample_index": sample_index,
        "provider": provider,
        "endpoint": endpoint,
        "instrument_id": instrument.instrument_id,
        "vendor_symbol": vendor_symbol,
        "status": response.status_code,
        "requested_at": isoformat_utc(response.requested_at),
        "received_at": isoformat_utc(response.received_at),
        "server_date": response.server_date_header,
        "price": price,
        "source_timestamp": isoformat_utc(source_timestamp) if source_timestamp else None,
        "source_timestamp_kind": source_timestamp_kind,
        "lag_seconds": lag_seconds,
        "extra": extra or {},
    }


class FreshnessSampler:
    """Polls each provider on its own schedule within its budget and records samples."""

    def __init__(self, client: httpx.AsyncClient, api_keys: dict[str, str], run_label: str) -> None:
        self._client = client
        self._api_keys = api_keys
        self._run_label = run_label
        # Each bucket's burst plus one window of refill stays within the published limit (the
        # sizing rule in ProviderBudget, checked at construction), with a margin of a credit or
        # more for network jitter between this clock and the vendor's window. Bursts cover one
        # tick: 6 Finnhub calls (5 US symbols, plus the TASE probe on the first tick), 2 Twelve
        # Data calls, 1 Tiingo call. Run caps stay far below the daily allowances.
        self.finnhub_budget = ProviderBudget("finnhub", 6, 50 / 60, 260, published_limit=60, limit_window_seconds=60)
        self.twelve_data_budget = ProviderBudget(
            "twelve_data", 2, 5 / 60, 70, published_limit=8, limit_window_seconds=60
        )
        self.tiingo_budget = ProviderBudget("tiingo", 5, 40 / 3600, 14, published_limit=50, limit_window_seconds=3600)
        # Yahoo (opt-in only) and Pyth publish no rate limit; these buckets only keep the
        # request count small.
        self.yahoo_budget = ProviderBudget("yahoo", 2, 1 / 10, 6)
        self.pyth_budget = ProviderBudget("pyth", 5, 1, 4)

    def _record(self, record: dict[str, Any]) -> None:
        append_jsonl(REST_SAMPLES_PATH, record)
        lag = record["lag_seconds"]
        safe_print(
            f"  {record['provider']:<11} {record['instrument_id']:<10} status={record['status']} "
            f"price={record['price']} ts={record['source_timestamp']} lag={lag}"
        )

    async def sample_finnhub(self, sample_index: int) -> None:
        """Finnhub /quote: `t` is the time of the latest price Finnhub holds."""
        headers = {"X-Finnhub-Token": self._api_keys[FINNHUB_KEY_VARIABLE]}
        for instrument in WATCHED_INSTRUMENTS:
            if instrument.finnhub_symbol is None:
                continue
            # The TASE symbol is probed once per run: the free plan is expected to refuse it.
            if instrument.instrument_id.startswith("XTAE:") and sample_index > 0:
                continue
            response = await get_json_within_budget(
                self._client,
                self.finnhub_budget,
                "https://finnhub.io/api/v1/quote",
                endpoint_label="finnhub /quote",
                params={"symbol": instrument.finnhub_symbol},
                headers=headers,
            )
            payload: Any = response.payload
            is_quote = isinstance(payload, dict) and "c" in payload
            self._record(
                build_sample_record(
                    run_label=self._run_label,
                    sample_index=sample_index,
                    provider="finnhub",
                    endpoint="/quote",
                    instrument=instrument,
                    vendor_symbol=instrument.finnhub_symbol,
                    response=response,
                    price=payload.get("c") if is_quote else None,
                    source_timestamp=from_unix_seconds(payload.get("t")) if is_quote else None,
                    source_timestamp_kind="quote_t",
                    extra={"previous_close": payload.get("pc")} if is_quote else {"body": payload},
                )
            )

    async def sample_twelve_data(self, sample_index: int) -> None:
        """Twelve Data /quote with 1-minute interval: the price is the close of the bar at `timestamp`.

        The price time recorded is the end of that bar (`timestamp` plus one minute): the
        close is the bar's last trade, so its age at receipt is at least receipt minus bar end.
        `last_quote_at` is kept in `extra` only: it turned out to be the start of the minute
        in which the request was made, not the time of the price (2026-12-03, every
        regular-session sample), so a lag computed from it read about 6 s for prices that
        were at least 66 s old.
        """
        headers = {"Authorization": f"apikey {self._api_keys[TWELVE_DATA_KEY_VARIABLE]}"}
        for instrument in WATCHED_INSTRUMENTS:
            if instrument.twelve_data_symbol is None:
                continue
            params = {"symbol": instrument.twelve_data_symbol, "interval": "1min"}
            if instrument.twelve_data_mic:
                params["mic_code"] = instrument.twelve_data_mic
            response = await get_json_within_budget(
                self._client,
                self.twelve_data_budget,
                "https://api.twelvedata.com/quote",
                endpoint_label="twelve_data /quote",
                params=params,
                headers=headers,
            )
            payload: Any = response.payload
            is_quote = isinstance(payload, dict) and "close" in payload
            last_quote_at = from_unix_seconds(payload.get("last_quote_at")) if is_quote else None
            bar_start = from_unix_seconds(payload.get("timestamp")) if is_quote else None
            bar_end = bar_start + timedelta(minutes=1) if bar_start else None
            extra: dict[str, Any] = (
                {
                    "datetime": payload.get("datetime"),
                    "bar_start": isoformat_utc(bar_start) if bar_start else None,
                    "last_quote_at": isoformat_utc(last_quote_at) if last_quote_at else None,
                    "is_market_open": payload.get("is_market_open"),
                    "currency": payload.get("currency"),
                    "exchange": payload.get("exchange"),
                    "mic_code": payload.get("mic_code"),
                    "previous_close": payload.get("previous_close"),
                }
                if is_quote
                else {"body": payload}
            )
            self._record(
                build_sample_record(
                    run_label=self._run_label,
                    sample_index=sample_index,
                    provider="twelve_data",
                    endpoint="/quote?interval=1min",
                    instrument=instrument,
                    vendor_symbol=f"{instrument.twelve_data_symbol}:{instrument.twelve_data_mic or ''}",
                    response=response,
                    price=payload.get("close") if is_quote else None,
                    source_timestamp=bar_end,
                    source_timestamp_kind="1min_bar_end",
                    extra=extra,
                )
            )

    async def sample_tiingo(self, sample_index: int) -> None:
        """Tiingo IEX top-of-book: one request covers every ticker."""
        instruments = [item for item in WATCHED_INSTRUMENTS if item.tiingo_symbol]
        tickers = ",".join(item.tiingo_symbol for item in instruments if item.tiingo_symbol)
        response = await get_json_within_budget(
            self._client,
            self.tiingo_budget,
            "https://api.tiingo.com/iex/",
            endpoint_label="tiingo /iex",
            params={"tickers": tickers},
            headers={
                "Authorization": f"Token {self._api_keys[TIINGO_KEY_VARIABLE]}",
                "Content-Type": "application/json",
            },
        )
        rows: Any = response.payload if isinstance(response.payload, list) else []
        rows_by_ticker = {str(row.get("ticker", "")).lower(): row for row in rows if isinstance(row, dict)}
        for instrument in instruments:
            row = rows_by_ticker.get(instrument.tiingo_symbol or "")
            # On the free plan `last` and `lastSaleTimestamp` came back null (measured
            # 2026-12-03); `tngoLast` with its `timestamp` is the price Tiingo actually serves.
            last_sale = from_iso8601(row.get("lastSaleTimestamp")) if row else None
            tngo_last_time = from_iso8601(row.get("timestamp")) if row else None
            self._record(
                build_sample_record(
                    run_label=self._run_label,
                    sample_index=sample_index,
                    provider="tiingo",
                    endpoint="/iex",
                    instrument=instrument,
                    vendor_symbol=instrument.tiingo_symbol or "",
                    response=response,
                    price=(row.get("last") or row.get("tngoLast")) if row else None,
                    source_timestamp=last_sale or tngo_last_time,
                    source_timestamp_kind="iex_last_sale" if last_sale else "tngo_last_timestamp",
                    extra=(
                        {
                            "tngo_last": row.get("tngoLast"),
                            "timestamp": row.get("timestamp"),
                            "quote_timestamp": row.get("quoteTimestamp"),
                            "bid": row.get("bidPrice"),
                            "ask": row.get("askPrice"),
                            "prev_close": row.get("prevClose"),
                            "volume": row.get("volume"),
                        }
                        if row
                        else {"body": response.payload if not rows else "ticker missing"}
                    ),
                )
            )

    async def sample_yahoo(self, sample_index: int) -> None:
        """Yahoo chart endpoint (unofficial), 1-minute bars including extended hours."""
        for instrument in WATCHED_INSTRUMENTS:
            if instrument.yahoo_symbol is None:
                continue
            response = await get_json_within_budget(
                self._client,
                self.yahoo_budget,
                f"https://query1.finance.yahoo.com/v8/finance/chart/{instrument.yahoo_symbol}",
                endpoint_label="yahoo /v8/finance/chart",
                params={"interval": "1m", "range": "1d", "includePrePost": "true"},
                headers={"User-Agent": YAHOO_BROWSER_USER_AGENT},
            )
            payload: Any = response.payload
            price: Any = None
            bar_start: datetime | None = None
            extra: dict[str, Any] = {}
            try:
                result = payload["chart"]["result"][0]
                meta = result["meta"]
                closes = result["indicators"]["quote"][0]["close"]
                timestamps = result["timestamp"]
                for bar_time, close in zip(reversed(timestamps), reversed(closes), strict=True):
                    if close is not None:
                        price, bar_start = close, from_unix_seconds(bar_time)
                        break
                regular_market_time = from_unix_seconds(meta.get("regularMarketTime"))
                extra = {
                    "currency": meta.get("currency"),
                    "exchange_name": meta.get("exchangeName"),
                    "regular_market_price": meta.get("regularMarketPrice"),
                    "regular_market_time": isoformat_utc(regular_market_time) if regular_market_time else None,
                    "previous_close": meta.get("chartPreviousClose"),
                    "has_pre_post_market_data": meta.get("hasPrePostMarketData"),
                    "data_granularity": meta.get("dataGranularity"),
                }
            except (KeyError, IndexError, TypeError):
                extra = {"body": str(payload)[:300]}
            self._record(
                build_sample_record(
                    run_label=self._run_label,
                    sample_index=sample_index,
                    provider="yahoo",
                    endpoint="/v8/finance/chart?interval=1m",
                    instrument=instrument,
                    vendor_symbol=instrument.yahoo_symbol,
                    response=response,
                    price=price,
                    source_timestamp=bar_start,
                    source_timestamp_kind="1min_bar_start",
                    extra=extra,
                )
            )

    async def probe_pyth(self, sample_index: int) -> None:
        """Pyth Hermes latest price for AAPL: records whether the public endpoint answers."""
        response = await get_json_within_budget(
            self._client,
            self.pyth_budget,
            "https://hermes.pyth.network/v2/updates/price/latest",
            endpoint_label="pyth /v2/updates/price/latest",
            params={
                "ids[]": "49f6b65cb1de6b10eaf75e7c03ca029c306d0357e91b5311b175084a5ad55688",
                "parsed": "true",
            },
        )
        payload: Any = response.payload
        price: Any = None
        publish_time: datetime | None = None
        try:
            parsed_price = payload["parsed"][0]["price"]
            price = int(parsed_price["price"]) * 10 ** int(parsed_price["expo"])
            publish_time = from_unix_seconds(parsed_price["publish_time"])
        except (KeyError, IndexError, TypeError, ValueError):
            pass
        self._record(
            build_sample_record(
                run_label=self._run_label,
                sample_index=sample_index,
                provider="pyth",
                endpoint="/v2/updates/price/latest",
                instrument=WATCHED_INSTRUMENTS[0],
                vendor_symbol="Equity.US.AAPL/USD",
                response=response,
                price=price,
                source_timestamp=publish_time,
                source_timestamp_kind="publish_time",
                extra={} if price is not None else {"body": str(payload)[:200]},
            )
        )


async def run_sampling(run_label: str, duration_minutes: float, tick_seconds: float, *, include_yahoo: bool) -> None:
    """Sample the providers for `duration_minutes`, one tick every `tick_seconds`.

    Args:
        run_label: Session observed, recorded on every sample.
        duration_minutes: How long to sample.
        tick_seconds: Interval between ticks.
        include_yahoo: Also sample Yahoo's unofficial chart endpoint. Off unless asked for:
            the owner excluded Yahoo on 2026-12-04 (decision 1 in ADR 0012), because its
            terms prohibit automated access; the option is kept only to reproduce the
            measurement of 2026-12-03.
    """
    api_keys = load_api_keys()
    required_keys = (FINNHUB_KEY_VARIABLE, TWELVE_DATA_KEY_VARIABLE, TIINGO_KEY_VARIABLE)
    missing = [name for name in required_keys if name not in api_keys]
    if missing:
        raise SystemExit(f"Missing keys: {', '.join(missing)}")
    total_ticks = max(1, int(duration_minutes * 60 / tick_seconds))
    # When Yahoo is included, it is sampled only at the first and last tick: a handful of
    # requests, by design.
    yahoo_ticks: set[int] = {0, total_ticks - 1} if include_yahoo else set()
    async with httpx.AsyncClient(timeout=20.0) as client:
        sampler = FreshnessSampler(client, api_keys, run_label)
        schedule: list[tuple[str, int, Callable[[int], Awaitable[None]]]] = [
            ("finnhub", 1, sampler.sample_finnhub),
            ("twelve_data", 2, sampler.sample_twelve_data),
            ("tiingo", 6, sampler.sample_tiingo),
        ]
        loop = asyncio.get_running_loop()
        started = loop.time()
        for tick in range(total_ticks):
            safe_print(f"[{run_label}] tick {tick + 1}/{total_ticks} at {isoformat_utc(datetime.now(UTC))}")
            tasks: list[Awaitable[None]] = [sample(tick) for _, every, sample in schedule if tick % every == 0]
            if tick in yahoo_ticks:
                tasks.append(sampler.sample_yahoo(tick))
            if tick == 0:
                tasks.append(sampler.probe_pyth(tick))
            results = await asyncio.gather(*tasks, return_exceptions=True)
            for result in results:
                if isinstance(result, CallBudgetExhausted):
                    safe_print(f"  budget: {result}")
                elif isinstance(result, BaseException):
                    safe_print(f"  error: {describe_error(result)}")
            next_tick_at = started + (tick + 1) * tick_seconds
            await asyncio.sleep(max(0.0, next_tick_at - loop.time()))
        safe_print(
            "credits spent this run:",
            {
                budget.provider: budget.spent_credits
                for budget in (
                    sampler.finnhub_budget,
                    sampler.twelve_data_budget,
                    sampler.tiingo_budget,
                    sampler.yahoo_budget,
                    sampler.pyth_budget,
                )
            },
        )


def main() -> None:
    """Parse arguments and run one sampling session."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--run-label", required=True, help="Session observed, e.g. us_pre_market")
    parser.add_argument("--duration-minutes", type=float, default=15)
    parser.add_argument("--tick-seconds", type=float, default=30)
    # Off by default: owner decision 1 of 2026-12-04 (ADR 0012) excludes Yahoo, whose terms
    # prohibit automated access. Kept only to reproduce the historical measurement.
    parser.add_argument(
        "--include-yahoo",
        action="store_true",
        help="Also sample Yahoo (excluded by the owner; only to reproduce the 2026-12-03 measurement)",
    )
    arguments = parser.parse_args()
    asyncio.run(
        run_sampling(
            arguments.run_label,
            arguments.duration_minutes,
            arguments.tick_seconds,
            include_yahoo=arguments.include_yahoo,
        )
    )


if __name__ == "__main__":
    main()
