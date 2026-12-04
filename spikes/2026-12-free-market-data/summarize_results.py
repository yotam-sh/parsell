"""Summarize the spike's raw results into the tables used in the research document.

Reads `results/*.jsonl` and prints Markdown tables:

1. REST lag per run, provider and instrument: samples, distinct price times (how often the
   price actually changed), median and worst lag.
2. Price agreement: each REST price against the latest Finnhub WebSocket trade received at
   or before the same moment, in basis points. The stream is the freshest US source the
   spike has, so it serves as the reference.
3. Twelve Data's bar close against the stream at the end of that bar, which separates price
   agreement from the age of Twelve Data's price.
4. Finnhub WebSocket cadence per run and symbol.
5. Quota used per provider, from the ledger.

Tables 1 to 3 leave out the samples the research document leaves out (see
`EXCLUDED_PRE_OPEN_WINDOWS_UTC`), so the numbers match it exactly.

Usage (from this directory, as in README.md):
    uv run --no-project --python 3.14 python summarize_results.py
"""

from __future__ import annotations

import bisect
import json
import statistics
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

RESULTS_DIRECTORY = Path(__file__).resolve().parent / "results"

# Samples requested inside these windows (UTC, start inclusive, end exclusive) are left out of
# the lag and price-agreement tables, as in the research document. The regular-session run's
# first tick (requested 14:30:05 to 14:30:07 on 2026-12-03) came before the opening prints had
# reached any source, so it measures the previous close rather than any source's delay.
EXCLUDED_PRE_OPEN_WINDOWS_UTC = (
    (datetime(2026, 12, 3, 14, 30, tzinfo=UTC), datetime(2026, 12, 3, 14, 30, 30, tzinfo=UTC)),
)

# Stream trades older than this are not used as the reference price.
STREAM_REFERENCE_MAX_AGE_SECONDS = 120


def read_jsonl(name: str) -> list[dict[str, Any]]:
    """Read one results file; missing files read as empty."""
    path = RESULTS_DIRECTORY / name
    if not path.is_file():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def parse_time(value: str) -> datetime:
    """Parse the ISO 8601 timestamps written by the spike scripts."""
    return datetime.fromisoformat(value)


def is_pre_open_sample(record: dict[str, Any]) -> bool:
    """Whether the sample was requested inside one of `EXCLUDED_PRE_OPEN_WINDOWS_UTC`."""
    requested_at = parse_time(record["requested_at"])
    return any(start <= requested_at < end for start, end in EXCLUDED_PRE_OPEN_WINDOWS_UTC)


def price_time(record: dict[str, Any]) -> datetime | None:
    """When the sample's price was set, as far as the source reveals it.

    Twelve Data: the end of the 1-minute bar whose close is the price. Its records from
    2026-12-03 carry `last_quote_at` as `source_timestamp`, which is the start of the minute
    in which the request was made, not the time of the price; using it understated the lag
    by a minute (about 6 s instead of at least 66 s), so the bar end is recomputed here.

    Tiingo: the first pre-market run read `lastSaleTimestamp`, which the free plan leaves
    null; the raw record kept `timestamp` (the time of `tngoLast`), which is used instead.

    Other sources: the recorded `source_timestamp`.
    """
    extra: dict[str, Any] = record.get("extra", {})
    if record["provider"] == "twelve_data" and extra.get("bar_start"):
        return parse_time(extra["bar_start"]) + timedelta(minutes=1)
    if record.get("source_timestamp"):
        return parse_time(record["source_timestamp"])
    if record["provider"] == "tiingo" and extra.get("timestamp"):
        return parse_time(extra["timestamp"])
    return None


def price_time_kind(record: dict[str, Any]) -> str:
    """Name of the timestamp `price_time` used, for the table's last column."""
    if record["provider"] == "twelve_data" and record.get("extra", {}).get("bar_start"):
        return "1min_bar_end"
    if record["provider"] == "tiingo" and not record.get("source_timestamp"):
        return "tngo_last_timestamp"
    return str(record["source_timestamp_kind"])


def effective_lag_seconds(record: dict[str, Any]) -> float | None:
    """Receipt time minus `price_time`, in seconds."""
    moment = price_time(record)
    if moment is None:
        return None
    return (parse_time(record["received_at"]) - moment).total_seconds()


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
        "| Run | Provider | Instrument | Samples (ok/total) | Distinct price times "
        "| Median lag | Worst lag | Timestamp kind |"
    )
    print("|---|---|---|---|---|---|---|---|")
    for (run_label, provider, instrument_id), records in sorted(groups.items()):
        lags = [lag for record in records if (lag := effective_lag_seconds(record)) is not None]
        ok_count = sum(1 for record in records if record["status"] == 200 and effective_price(record) is not None)
        distinct_times = len({price_time(record) for record in records} - {None})
        kinds = sorted({price_time_kind(record) for record in records})
        statuses = Counter(record["status"] for record in records)
        median = format_seconds(statistics.median(lags)) if lags else f"n/a (HTTP {dict(statuses)})"
        worst = format_seconds(max(lags)) if lags else "n/a"
        print(
            f"| {run_label} | {provider} | {instrument_id} | {ok_count}/{len(records)} | {distinct_times} | "
            f"{median} | {worst} | {', '.join(kinds)} |"
        )


StreamSeries = dict[str, list[tuple[datetime, float]]]


def build_stream_series(stream_messages: list[dict[str, Any]]) -> StreamSeries:
    """Per symbol, the stream's last trade price by receipt time, sorted by time."""
    stream_by_symbol: StreamSeries = defaultdict(list)
    for message in stream_messages:
        stream_by_symbol[message["symbol"]].append((parse_time(message["received_at"]), float(message["last_price"])))
    for series in stream_by_symbol.values():
        series.sort()
    return stream_by_symbol


def latest_stream_price(stream_by_symbol: StreamSeries, ticker: str, moment: datetime) -> float | None:
    """The latest stream trade received at or before `moment`, if recent enough."""
    series = stream_by_symbol.get(ticker)
    if not series:
        return None
    position = bisect.bisect_right([received_at for received_at, _ in series], moment) - 1
    if position < 0 or (moment - series[position][0]).total_seconds() > STREAM_REFERENCE_MAX_AGE_SECONDS:
        return None
    return series[position][1]


def print_difference_table(differences: dict[tuple[str, str, str], list[float]]) -> None:
    """Print median and worst difference in basis points per run, provider and instrument."""
    print("| Run | Provider | Instrument | Pairs | Median difference (bp) | Worst absolute difference (bp) |")
    print("|---|---|---|---|---|---|")
    for (run_label, provider, instrument_id), values in sorted(differences.items()):
        print(
            f"| {run_label} | {provider} | {instrument_id} | {len(values)} | "
            f"{statistics.median(values):+.1f} | {max(abs(value) for value in values):.1f} |"
        )


def print_price_agreement_table(samples: list[dict[str, Any]], stream_by_symbol: StreamSeries) -> None:
    """Table 2: REST price against the latest stream trade at the moment of receipt."""
    differences: dict[tuple[str, str, str], list[float]] = defaultdict(list)
    for record in samples:
        instrument_id = record["instrument_id"]
        price = effective_price(record)
        if instrument_id.startswith("XTAE:") or price is None:
            continue
        reference_price = latest_stream_price(
            stream_by_symbol, instrument_id.split(":", 1)[1], parse_time(record["received_at"])
        )
        if reference_price is None:
            continue
        differences[(record["run_label"], record["provider"], instrument_id)].append(
            (price - reference_price) / reference_price * 10_000
        )
    print_difference_table(differences)


def print_bar_close_agreement_table(samples: list[dict[str, Any]], stream_by_symbol: StreamSeries) -> None:
    """Table 3: Twelve Data's bar close against the latest stream trade at the bar's end.

    Twelve Data's price is the close of a 1-minute bar that ended a minute or more before
    receipt, so table 2 mixes in the market's move since then. Comparing at the bar's end
    measures agreement alone; a small difference here confirms the price is that bar's close.
    """
    differences: dict[tuple[str, str, str], list[float]] = defaultdict(list)
    for record in samples:
        price = effective_price(record)
        bar_end = price_time(record)
        if record["provider"] != "twelve_data" or price is None or bar_end is None:
            continue
        instrument_id = record["instrument_id"]
        reference_price = latest_stream_price(stream_by_symbol, instrument_id.split(":", 1)[1], bar_end)
        if reference_price is None:
            continue
        differences[(record["run_label"], record["provider"], instrument_id)].append(
            (price - reference_price) / reference_price * 10_000
        )
    print_difference_table(differences)


def show_seconds(summary: dict[str, Any], key: str) -> str:
    """Format one optional seconds field of a stream summary."""
    value = summary.get(key)
    return format_seconds(float(value)) if value is not None else "n/a"


def print_stream_cadence_table(stream_summaries: list[dict[str, Any]]) -> None:
    """Table 4: Finnhub WebSocket cadence per run and symbol."""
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
    """Table 5: calls and credits per provider, with HTTP status counts."""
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
    all_samples = read_jsonl("rest-samples.jsonl")
    samples = [record for record in all_samples if not is_pre_open_sample(record)]
    stream_by_symbol = build_stream_series(read_jsonl("finnhub-websocket-messages.jsonl"))
    print("## REST lag\n")
    print_rest_lag_table(samples)
    print(f"\nLeft out as pre-open (EXCLUDED_PRE_OPEN_WINDOWS_UTC): {len(all_samples) - len(samples)} samples.")
    print("\n## Price agreement against the Finnhub stream, at receipt\n")
    print_price_agreement_table(samples, stream_by_symbol)
    print("\n## Twelve Data bar close against the Finnhub stream, at the bar's end\n")
    print_bar_close_agreement_table(samples, stream_by_symbol)
    print("\n## Finnhub WebSocket cadence\n")
    print_stream_cadence_table(read_jsonl("finnhub-websocket-summary.jsonl"))
    print("\n## Quota used\n")
    print_quota_table(read_jsonl("quota-ledger.jsonl"))


if __name__ == "__main__":
    main()
