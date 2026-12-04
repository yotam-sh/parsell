"""Measure Finnhub's free WebSocket trade stream: update cadence and lag per symbol.

Finnhub's WebSocket requires the token in the connection URL, so this script never prints
or stores the URL, and every exception message passes through the redactor.

For each message the script records the receipt time and the trades it carried. The summary
reports, per symbol: messages received, trades received, the gap between consecutive
messages (median, 90th percentile, worst), and the lag from each trade's own timestamp to
receipt (median, worst).

Usage (from this directory, as in README.md):
    uv run --no-project --python 3.14 --with httpx --with websockets python measure_finnhub_websocket.py \
        --run-label us_regular --duration-minutes 15
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import statistics
from collections import defaultdict
from datetime import UTC, datetime
from itertools import pairwise
from typing import Any

from websockets.asyncio.client import connect
from websockets.exceptions import WebSocketException

from spike_common import (
    FINNHUB_KEY_VARIABLE,
    RESULTS_DIRECTORY,
    append_jsonl,
    describe_error,
    isoformat_utc,
    load_api_keys,
    safe_print,
)

MESSAGES_PATH = RESULTS_DIRECTORY / "finnhub-websocket-messages.jsonl"
SUMMARY_PATH = RESULTS_DIRECTORY / "finnhub-websocket-summary.jsonl"

# Liquid names plus two thinly traded ones (CKX on NYSE American, CIZN on Nasdaq), so the
# summary shows both the feed's delay and what infrequent trading looks like on a tile.
DEFAULT_SYMBOLS = ("AAPL", "NVDA", "TSLA", "SPY", "TEVA", "CKX", "CIZN")


def percentile(sorted_values: list[float], fraction: float) -> float:
    """Nearest-rank percentile of an already sorted, non-empty list.

    The value at rank ceil(fraction * n), counting from 1: the smallest value with at least
    `fraction` of the values at or below it. Always one of the observed values, never an
    interpolation.

    Args:
        sorted_values: Values in ascending order.
        fraction: Percentile as a fraction, greater than 0 and at most 1 (0.9 for p90).

    Returns:
        The nearest-rank percentile.
    """
    rank = max(1, math.ceil(fraction * len(sorted_values)))
    return sorted_values[rank - 1]


async def record_trade_stream(run_label: str, symbols: tuple[str, ...], duration_seconds: float) -> None:
    """Subscribe to `symbols`, record messages for `duration_seconds`, then summarize."""
    api_keys = load_api_keys()
    token = api_keys.get(FINNHUB_KEY_VARIABLE)
    if not token:
        raise SystemExit(f"Missing {FINNHUB_KEY_VARIABLE}")
    message_receipts: dict[str, list[datetime]] = defaultdict(list)
    trade_lags: dict[str, list[float]] = defaultdict(list)
    trade_counts: dict[str, int] = defaultdict(int)
    condition_counts: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    other_message_types: dict[str, int] = defaultdict(int)
    started_at = datetime.now(UTC)
    loop = asyncio.get_running_loop()
    deadline = loop.time() + duration_seconds
    try:
        async with connect(f"wss://ws.finnhub.io?token={token}", open_timeout=20) as websocket:
            for symbol in symbols:
                await websocket.send(json.dumps({"type": "subscribe", "symbol": symbol}))
            safe_print(f"[{run_label}] subscribed to {', '.join(symbols)} at {isoformat_utc(started_at)}")
            while (remaining := deadline - loop.time()) > 0:
                try:
                    raw_message = await asyncio.wait_for(websocket.recv(), timeout=remaining)
                except TimeoutError:
                    break
                received_at = datetime.now(UTC)
                message: Any = json.loads(raw_message)
                message_type = message.get("type") if isinstance(message, dict) else None
                if message_type != "trade":
                    other_message_types[str(message_type)] += 1
                    if message_type not in ("ping",):
                        safe_print(f"  non-trade message: {str(message)[:200]}")
                    continue
                trades_by_symbol: dict[str, list[dict[str, Any]]] = defaultdict(list)
                for trade in message.get("data", []):
                    trades_by_symbol[str(trade.get("s"))].append(trade)
                for symbol, trades in trades_by_symbol.items():
                    message_receipts[symbol].append(received_at)
                    trade_counts[symbol] += len(trades)
                    trade_times = [datetime.fromtimestamp(trade["t"] / 1000, UTC) for trade in trades]
                    for trade, trade_time in zip(trades, trade_times, strict=True):
                        trade_lags[symbol].append((received_at - trade_time).total_seconds())
                        conditions = ",".join(str(code) for code in (trade.get("c") or [])) or "none"
                        condition_counts[symbol][conditions] += 1
                    append_jsonl(
                        MESSAGES_PATH,
                        {
                            "run_label": run_label,
                            "received_at": isoformat_utc(received_at),
                            "symbol": symbol,
                            "trade_count": len(trades),
                            "newest_trade_at": isoformat_utc(max(trade_times)),
                            "oldest_trade_at": isoformat_utc(min(trade_times)),
                            "last_price": trades[-1].get("p"),
                        },
                    )
    except (OSError, WebSocketException) as error:
        safe_print(f"  websocket error: {describe_error(error)}")
    finished_at = datetime.now(UTC)
    observed_seconds = (finished_at - started_at).total_seconds()
    safe_print(f"[{run_label}] observed {observed_seconds:.0f} s; other message types: {dict(other_message_types)}")
    for symbol in symbols:
        receipts = message_receipts.get(symbol, [])
        gaps = sorted((later - earlier).total_seconds() for earlier, later in pairwise(receipts))
        lags = sorted(trade_lags.get(symbol, []))
        summary: dict[str, Any] = {
            "run_label": run_label,
            "symbol": symbol,
            "observed_from": isoformat_utc(started_at),
            "observed_to": isoformat_utc(finished_at),
            "observed_seconds": round(observed_seconds),
            "messages": len(receipts),
            "trades": trade_counts.get(symbol, 0),
            "first_message_after_seconds": round((receipts[0] - started_at).total_seconds(), 1) if receipts else None,
            "gap_median_seconds": round(statistics.median(gaps), 2) if gaps else None,
            "gap_p90_seconds": round(percentile(gaps, 0.9), 2) if gaps else None,
            "gap_worst_seconds": round(gaps[-1], 1) if gaps else None,
            "trade_lag_median_seconds": round(statistics.median(lags), 2) if lags else None,
            "trade_lag_p90_seconds": round(percentile(lags, 0.9), 2) if lags else None,
            "trade_lag_worst_seconds": round(lags[-1], 1) if lags else None,
            "trade_conditions": dict(condition_counts.get(symbol, {})),
        }
        append_jsonl(SUMMARY_PATH, summary)
        safe_print("  " + json.dumps(summary))


def main() -> None:
    """Parse arguments and record one stream session."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--run-label", required=True)
    parser.add_argument("--duration-minutes", type=float, default=10)
    parser.add_argument("--symbols", default=",".join(DEFAULT_SYMBOLS))
    arguments = parser.parse_args()
    symbols = tuple(symbol.strip().upper() for symbol in arguments.symbols.split(",") if symbol.strip())
    asyncio.run(record_trade_stream(arguments.run_label, symbols, arguments.duration_minutes * 60))


if __name__ == "__main__":
    main()
