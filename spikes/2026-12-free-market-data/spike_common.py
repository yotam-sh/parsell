"""Shared helpers for the free market-data source spike (December 2026).

Why this module exists: every spike script needs the same three safety properties, and
getting them right once is easier to review than getting them right five times.

1. API keys come from the main checkout's env file or from environment variables, and are
   sent in HTTP headers, never in URLs, so an exception message or log line that contains a
   URL cannot leak a key. (Finnhub's WebSocket is the one exception: its token must be in the
   URL, so that script never prints the URL.)
2. Every line written to the console or to disk goes through `redact_secrets`, as a second
   line of defence.
3. Every outgoing request passes a per-provider token bucket and is recorded in a quota
   ledger, so free-tier limits are respected by design and usage can be reported.
"""

from __future__ import annotations

import asyncio
import json
import os
import time
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

DEFAULT_ENV_FILE = Path(r"C:\python\repos\parsell\.env")
SPIKE_DIRECTORY = Path(__file__).resolve().parent
RESULTS_DIRECTORY = SPIKE_DIRECTORY / "results"
QUOTA_LEDGER_PATH = RESULTS_DIRECTORY / "quota-ledger.jsonl"

FINNHUB_KEY_VARIABLE = "PARSELL_FINNHUB_API_KEY"
TWELVE_DATA_KEY_VARIABLE = "PARSELL_TWELVE_DATA_API_KEY"
TIINGO_KEY_VARIABLE = "PARSELL_TIINGO_API_KEY"
KEY_VARIABLE_NAMES = (FINNHUB_KEY_VARIABLE, TWELVE_DATA_KEY_VARIABLE, TIINGO_KEY_VARIABLE)

# Sent on Yahoo requests only, and Yahoo itself is opt-in (owner decision 1 of 2026-12-04 in
# ADR 0012 excludes it). Yahoo's unofficial endpoints reject some library user agents; vendors
# with a documented API get httpx's default User-Agent, which names the HTTP library and
# nothing about the project or its owner, rather than a browser string that misdescribes the
# client.
YAHOO_BROWSER_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"

_registered_secrets: set[str] = set()


def load_api_keys(env_file: Path | None = None) -> dict[str, str]:
    """Load provider API keys without ever printing them.

    Environment variables win over the env file so the scripts can run in CI or on another
    machine. The env file tolerates `NAME = value`, `export NAME=value` and quoted values.

    Args:
        env_file: Path to a dotenv-style file. Defaults to `PARSELL_ENV_FILE` or the main
            checkout's `.env`.

    Returns:
        Mapping of variable name to key, containing only the keys that were found.
    """
    path = env_file or Path(os.environ.get("PARSELL_ENV_FILE", str(DEFAULT_ENV_FILE)))
    keys: dict[str, str] = {}
    if path.is_file():
        for raw_line in path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            name, value = line.split("=", 1)
            name = name.strip().removeprefix("export ").strip()
            value = value.strip().strip('"').strip("'")
            if name in KEY_VARIABLE_NAMES and value:
                keys[name] = value
    for name in KEY_VARIABLE_NAMES:
        environment_value = os.environ.get(name)
        if environment_value:
            keys[name] = environment_value
    _registered_secrets.update(keys.values())
    return keys


def redact_secrets(text: str) -> str:
    """Replace every loaded key value in `text` with a placeholder."""
    for secret in _registered_secrets:
        text = text.replace(secret, "<redacted>")
    return text


def safe_print(*parts: object) -> None:
    """Print through the redactor, so a key can never reach the console."""
    print(redact_secrets(" ".join(str(part) for part in parts)), flush=True)


def describe_error(error: BaseException) -> str:
    """Describe an exception as `Type: message`, redacted and cut to 300 characters.

    Every error a script reports goes through here, whether it is an expected transport error
    or an unexpected one, because an exception message can quote a URL or header value.
    """
    return f"{type(error).__name__}: {redact_secrets(str(error))[:300]}"


def utc_now() -> datetime:
    """Wall-clock time in UTC (the local clock was checked against NTP before each run)."""
    return datetime.now(UTC)


def isoformat_utc(moment: datetime) -> str:
    """Format a datetime as ISO 8601 in UTC with millisecond precision."""
    return moment.astimezone(UTC).isoformat(timespec="milliseconds")


def append_jsonl(path: Path, record: Mapping[str, Any]) -> None:
    """Append one JSON record to a JSON Lines file, redacting secrets first."""
    path.parent.mkdir(parents=True, exist_ok=True)
    line = redact_secrets(json.dumps(record, default=str, ensure_ascii=False))
    with path.open("a", encoding="utf-8") as output:
        output.write(line + "\n")


class CallBudgetExhausted(RuntimeError):
    """Raised when a script has used the call budget it planned for one provider."""


@dataclass
class ProviderBudget:
    """Token bucket plus a hard per-run cap for one provider.

    The bucket keeps one script within the provider's published rate (for example 8 credits
    per minute on Twelve Data Basic) and the cap keeps one run from spending the day's
    allowance.

    Sizing rule: a bucket that starts full can spend its whole capacity and then everything
    it refills inside one rate-limit window, so

        bucket_capacity + refill_credits_per_second * limit_window_seconds <= published_limit

    must hold, or the bucket alone does not keep the script under the limit. When
    `published_limit` and `limit_window_seconds` are given, construction checks this. The
    rule covers one script: two scripts on the same key each hold their own bucket and
    together can exceed the limit (README, "Call budgets per run").

    Attributes:
        provider: Provider name used in the ledger.
        bucket_capacity: Maximum burst, in credits.
        refill_credits_per_second: Sustained rate, in credits per second.
        run_credit_cap: Credits this run may spend in total.
        published_limit: The provider's published limit for one window, in credits, or None
            when the provider publishes none.
        limit_window_seconds: Length of that window, in seconds.

    Raises:
        ValueError: The bucket could exceed `published_limit` within one window.
    """

    provider: str
    bucket_capacity: float
    refill_credits_per_second: float
    run_credit_cap: int
    published_limit: float | None = None
    limit_window_seconds: float | None = None
    available_credits: float = field(init=False)
    spent_credits: int = field(init=False, default=0)
    _last_refill_monotonic: float = field(init=False)
    _lock: asyncio.Lock = field(init=False, default_factory=asyncio.Lock)

    def __post_init__(self) -> None:
        if (self.published_limit is None) != (self.limit_window_seconds is None):
            raise ValueError(f"{self.provider}: give both published_limit and limit_window_seconds, or neither")
        if self.published_limit is not None and self.limit_window_seconds is not None:
            most_in_one_window = self.bucket_capacity + self.refill_credits_per_second * self.limit_window_seconds
            # A small tolerance absorbs float error in rates written as fractions (50 / 60).
            if most_in_one_window > self.published_limit + 1e-9:
                raise ValueError(
                    f"{self.provider}: burst {self.bucket_capacity} plus refill over {self.limit_window_seconds} s "
                    f"allows {most_in_one_window:.1f} credits, above the published {self.published_limit}"
                )
        self.available_credits = self.bucket_capacity
        self._last_refill_monotonic = time.monotonic()

    def _refill(self) -> None:
        now = time.monotonic()
        elapsed = now - self._last_refill_monotonic
        self._last_refill_monotonic = now
        self.available_credits = min(
            self.bucket_capacity,
            self.available_credits + elapsed * self.refill_credits_per_second,
        )

    def can_spend(self, credits: int) -> bool:
        """Whether the run cap still allows spending `credits`."""
        return self.spent_credits + credits <= self.run_credit_cap

    async def acquire(self, credits: int = 1) -> None:
        """Wait until `credits` are available, then spend them.

        Raises:
            CallBudgetExhausted: The run cap would be exceeded.
        """
        async with self._lock:
            if not self.can_spend(credits):
                raise CallBudgetExhausted(f"{self.provider}: run cap {self.run_credit_cap} reached")
            while True:
                self._refill()
                if self.available_credits >= credits:
                    self.available_credits -= credits
                    self.spent_credits += credits
                    return
                shortfall = credits - self.available_credits
                await asyncio.sleep(shortfall / self.refill_credits_per_second)


@dataclass(frozen=True)
class TimedResponse:
    """An HTTP response with the wall-clock moments around it."""

    status_code: int
    payload: Any
    requested_at: datetime
    received_at: datetime
    server_date_header: str | None


async def get_json_within_budget(
    client: httpx.AsyncClient,
    budget: ProviderBudget,
    url: str,
    *,
    endpoint_label: str,
    params: Mapping[str, str] | None = None,
    headers: Mapping[str, str] | None = None,
    credits: int = 1,
    follow_redirects: bool = False,
) -> TimedResponse:
    """GET a JSON resource after taking credits from the provider's budget.

    The ledger records the endpoint label (never the URL or query string, which could carry
    a key on providers that require one in the URL) and the credits spent.

    Args:
        client: Shared HTTP client.
        budget: The provider's token bucket.
        url: Resource URL without credentials.
        endpoint_label: Short label for the ledger, such as `finnhub /quote`.
        params: Query parameters (never credentials).
        headers: Extra headers, including credential headers.
        credits: Credits this call costs on the provider's meter.
        follow_redirects: Follow HTTP redirects. Keep it off for any request that carries a
            key: httpx drops `Authorization` on a cross-origin redirect but forwards custom
            credential headers such as `X-Finnhub-Token` to wherever the redirect points.

    Returns:
        The decoded payload (or the raw text when the body is not JSON) and timing.
    """
    await budget.acquire(credits)
    requested_at = utc_now()
    status_code = -1
    payload: Any = None
    server_date_header: str | None = None
    rate_limit_headers: dict[str, str] = {}
    try:
        response = await client.get(url, params=params, headers=headers, follow_redirects=follow_redirects)
        status_code = response.status_code
        server_date_header = response.headers.get("date")
        # Vendors' own meters (Twelve Data `api-credits-*`, Finnhub `x-ratelimit-*`) show the
        # real cost of a call, which the script's own credit counts can only assume.
        rate_limit_headers = {
            name: value
            for name, value in response.headers.items()
            if name.lower().startswith(("api-credits", "x-ratelimit", "ratelimit"))
        }
        try:
            payload = response.json()
        except ValueError:
            # Keep enough of a non-JSON body (Bank of Israel answers in CSV) that its newest
            # rows survive; an earlier 500-character cut made fresh rates look missing.
            payload = response.text[:20_000]
    except httpx.HTTPError as error:
        payload = {"transport_error": type(error).__name__, "detail": redact_secrets(str(error))[:300]}
    received_at = utc_now()
    append_jsonl(
        QUOTA_LEDGER_PATH,
        {
            "at": isoformat_utc(requested_at),
            "provider": budget.provider,
            "endpoint": endpoint_label,
            "credits": credits,
            "status": status_code,
            "vendor_rate_limit_headers": rate_limit_headers,
        },
    )
    return TimedResponse(status_code, payload, requested_at, received_at, server_date_header)
