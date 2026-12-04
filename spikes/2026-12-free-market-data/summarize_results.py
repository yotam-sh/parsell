"""Summarize the spike's raw results into the tables used in the research document.

Reads `results/*.jsonl` and prints Markdown tables:

1. REST lag per run, provider and instrument: samples, distinct source timestamps (how often
   the price actually changed), median and worst lag.
2. Price agreement: each REST price against the latest Finnhub WebSocket trade received at
   or before the same moment, in basis points. The stream is the freshest US source the
   spike has, so it serves as the reference.
3. Finnhub WebSocket cadence per run and symbol.
4. Quota used per provider, from the ledger.

Usage (from this directory, as in README.md):
    uv run --no-project --python 3.14 python summarize_results.py
"""

from __future__ import annotations

import bisect
import json
import statistics
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any

RESULTS_DIRECTORY = Path(__file__).resolve().parent / "results"


def read_jsonl(name: str) -> list[dict[str, Any]]:
    """Read one results file; missing files read as empty."""
    path = RESULTS_DIRECTORY / name
    if not path.is_file():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def parse_time(value: str) -> datetime:
    """Parse the ISO 8601 timestamps written by the spike scripts."""
    return datetime.fromisoformat(value)


def effective_lag_seconds(record: dict[str, Any]) -> float | None:
    """Lag of a REST sample, falling back to Tiingo's `timestamp` for early records.

    The first pre-market run read Tiingo's `lastSaleTimestamp`, which the free plan leaves
    null; the raw record kept `timestamp`, so the lag is recomputed from it here.
    """
    if record.get("lag_seconds") is not None:
        return float(record["lag_seconds"])
    tiingo_timestamp = record.get("extra", {}).get("timestamp")
    if record["provider"] == "tiingo" and tiingo_timestamp:
        return (parse_time(record["received_at"]) - parse_time(tiingo_timestamp)).total_seconds()
    return None


def effective_price(record: dict[str, Any]) -> float | None:
    """Price in the vendor's unit, with the same Tiingo fallback as the lag."""
    price = record.get("price")
    if price is None and record["provider"] == "tiingo":
        price = record.get("extra", {}).get("tngo_last")
    try:
        return float(price) if price is not None else None
    except (TypeError, ValueError):
        return None


def format_seconds(value: float) -> str:
    """Seconds below two minutes, minutes below two hours, hours above."""
    if abs(value) < 120:
        return f"{value:.1f} s"
    if abs(value) < 7200:
        return f"{value / 60:.1f} min"
    return f"{value / 3600:.1f} h"


def print_rest_lag_table(samples: list[dict[str, Any]]) -> None:
    """Table 1: lag per run, provider and instrument."""
    groups: dict[tuple[str, str, str], list[dict[str, Any]]] = defaultdict(list)
    for record in samples:
        groups[(record["run_label"], record["provider"], record["instrument_id"])].append(record)
    print(
        "| Run | Provider | Instrument | Samples (ok/total) | Distinct source times "
        "| Median lag | Worst lag | Timestamp kind |"
    )
    print("|---|---|---|---|---|---|---|---|")
    for (run_label, provider, instrument_id), records in sorted(groups.items()):
        lags = [lag for record in records if (lag := effective_lag_seconds(record)) is not None]
        ok_count = sum(1 for record in records if record["status"] == 200 and effective_price(record) is not None)
        distinct_times = len(
            {record.get("source_timestamp") or record.get("extra", {}).get("timestamp") for record in records} - {None}
        )
        kinds = sorted(
            {
                "tngo_last_timestamp"
                if record["provider"] == "tiingo" and record.get("lag_seconds") is None
                else record["source_timestamp_kind"]
                for record in records
            }
        )
        statuses = Counter(record["status"] for record in records)
        median = format_seconds(statistics.median(lags)) if lags else f"n/a (HTTP {dict(statuses)})"
        worst = format_seconds(max(lags)) if lags else "n/a"
        print(
            f"| {run_label} | {provider} | {instrument_id} | {ok_count}/{len(records)} | {distinct_times} | "
            f"{median} | {worst} | {', '.join(kinds)} |"
        )


def print_price_agreement_table(samples: list[dict[str, Any]], stream_messages: list[dict[str, Any]]) -> None:
    """Table 2: REST price against the latest stream trade at the same moment."""
    stream_by_symbol: dict[str, list[tuple[datetime, float]]] = defaultdict(list)
    for message in stream_messages:
        stream_by_symbol[message["symbol"]].append((parse_time(message["received_at"]), float(message["last_price"])))
    for series in stream_by_symbol.values():
        series.sort()
    differences: dict[tuple[str, str, str], list[float]] = defaultdict(list)
    for record in samples:
        instrument_id = record["instrument_id"]
        if instrument_id.startswith("XTAE:"):
            continue
        ticker = instrument_id.split(":", 1)[1]
        series = stream_by_symbol.get(ticker)
        price = effective_price(record)
        if not series or price is None:
            continue
        received_at = parse_time(record["received_at"])
        position = bisect.bisect_right([moment for moment, _ in series], received_at) - 1
        if position < 0 or (received_at - series[position][0]).total_seconds() > 120:
            continue
        reference_price = series[position][1]
        differences[(record["run_label"], record["provider"], instrument_id)].append(
            (price - reference_price) / reference_price * 10_000
        )
    print("| Run | Provider | Instrument | Pairs | Median difference (bp) | Worst absolute difference (bp) |")
    print("|---|---|---|---|---|---|")
    for (run_label, provider, instrument_id), values in sorted(differences.items()):
        print(
            f"| {run_label} | {provider} | {instrument_id} | {len(values)} | "
            f"{statistics.median(values):+.1f} | {max(abs(value) for value in values):.1f} |"
        )


def show_seconds(summary: dict[str, Any], key: str) -> str:
    """Format one optional seconds field of a stream summary."""
    value = summary.get(key)
    return format_seconds(float(value)) if value is not None else "n/a"


def print_stream_cadence_table(stream_summaries: list[dict[str, Any]]) -> None:
    """Table 3: Finnhub WebSocket cadence per run and symbol."""
    print(
        "| Run | Symbol | Observed | Messages | Trades | Gap median | Gap p90 | Gap worst "
        "| Trade lag median | Trade lag worst |"
    )
    print("|---|---|---|---|---|---|---|---|---|---|")
    for summary in stream_summaries:
        print(
            f"| {summary['run_label']} | {summary['symbol']} | {summary['observed_seconds'] / 60:.0f} min | "
            f"{summary['messages']} | {summary['trades']} | {show_seconds(summary, 'gap_median_seconds')} | "
            f"{show_seconds(summary, 'gap_p90_seconds')} | {show_seconds(summary, 'gap_worst_seconds')} | "
            f"{show_seconds(summary, 'trade_lag_median_seconds')} | "
            f"{show_seconds(summary, 'trade_lag_worst_seconds')} |"
        )


def print_quota_table(ledger: list[dict[str, Any]]) -> None:
    """Table 4: calls and credits per provider, with HTTP status counts."""
    calls: Counter[str] = Counter()
    credits: Counter[str] = Counter()
    statuses: dict[str, Counter[int]] = defaultdict(Counter)
    for entry in ledger:
        calls[entry["provider"]] += 1
        credits[entry["provider"]] += int(entry["credits"])
        statuses[entry["provider"]][int(entry["status"])] += 1
    print("| Provider | Calls | Credits (as metered by the script) | HTTP statuses |")
    print("|---|---|---|---|")
    for provider in sorted(calls):
        print(f"| {provider} | {calls[provider]} | {credits[provider]} | {dict(statuses[provider])} |")


def main() -> None:
    """Print every summary table."""
    samples = read_jsonl("rest-samples.jsonl")
    stream_messages = read_jsonl("finnhub-websocket-messages.jsonl")
    print("## REST lag\n")
    print_rest_lag_table(samples)
    print("\n## Price agreement against the Finnhub stream\n")
    print_price_agreement_table(samples, stream_messages)
    print("\n## Finnhub WebSocket cadence\n")
    print_stream_cadence_table(read_jsonl("finnhub-websocket-summary.jsonl"))
    print("\n## Quota used\n")
    print_quota_table(read_jsonl("quota-ledger.jsonl"))


if __name__ == "__main__":
    main()
