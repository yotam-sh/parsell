# Parsell backend

FastAPI service that serves market data, boards and the live quote stream to the Parsell
frontend. Decisions behind it: [ADR 0003](../docs/decisions/0003-market-data-provider-adapters.md)
(market data), [ADR 0004](../docs/decisions/0004-backend-python-fastapi-sqlite.md) (stack).
API contract: [docs/api/contract.md](../docs/api/contract.md).

## Layout

| Path | Holds |
|---|---|
| `src/parsell/app.py` | Application factory; picks the market-data gateway for the data mode |
| `src/parsell/config.py` | All settings (`PARSELL_*` environment variables, documented in `../.env.example`) |
| `src/parsell/models.py` | `ParsellModel`, the base for every model that crosses the API |
| `src/parsell/market_data/` | Instruments, quotes, the `MarketDataGateway` seam, and providers |
| `src/parsell/market_data/session_calendar.py` | `SessionCalendar`: which session each market is in, the most recent regular close, the next session change ([market sessions](../docs/domain/market-sessions.md#the-session-calendar)) |
| `src/parsell/market_data/change_baseline.py` | `quote_after_trade`: the change-% baseline rule applied to each trade, shared by fixture ticks and the live quote service ([market sessions](../docs/domain/market-sessions.md#change--and-its-baseline)) |
| `src/parsell/market_data/session_calendar.toml` | Hours, holidays and shortened days per market, each with its source; updated every November ([ADR 0013](../docs/decisions/0013-session-calendar-data.md)) |
| `src/parsell/market_data/session_calendar_data.py` | Schema and load-time checks for the calendar data file |
| `src/parsell/market_data/fixtures/` | Sample data and simulated ticks for development, tests and screenshots; each scenario is a fixed instant whose sessions come from the session calendar |
| `src/parsell/boards/` | Board models and the guests' example board |
| `src/parsell/api/` | HTTP routes, the `/api/live` WebSocket, and the extended OpenAPI schema |
| `src/parsell/cli.py` | The `parsell` command (for example `parsell export-openapi`) |
| `tests/` | pytest suite; runs in fixture mode and never calls real providers |

## Setup

Requires [uv](https://docs.astral.sh/uv/). From this directory:

```sh
uv sync
```

## Run

`PARSELL_DATA_MODE` is required (no default, so sample prices are never served by accident).
The simplest way, which works in every shell, is one line in the repository's `.env` (see
`../.env.example`); the backend reads it automatically:

```text
PARSELL_DATA_MODE=fixtures
```

Then, from this directory:

```sh
uv run uvicorn parsell.app:create_app --factory --reload
```

To set it for one session instead, the syntax depends on the shell:

| Shell | Command |
|---|---|
| bash, zsh, Git Bash | `PARSELL_DATA_MODE=fixtures uv run uvicorn parsell.app:create_app --factory --reload` |
| Windows cmd | `set PARSELL_DATA_MODE=fixtures` then `uv run uvicorn parsell.app:create_app --factory --reload` |
| PowerShell | `$env:PARSELL_DATA_MODE = "fixtures"` then `uv run uvicorn parsell.app:create_app --factory --reload` |

The API listens on `http://127.0.0.1:8000`; interactive docs at `/api/docs`.
**Fixture mode** serves illustrative sample prices with simulated ticks, never real market
data; the server logs a warning at startup and `/api/health` reports the mode so the
frontend can say so.

Simulate another moment of the trading week, or freeze prices for screenshots (bash syntax;
on Windows put the same variables in `.env`, or use `set` / `$env:` as above):

```sh
PARSELL_DATA_MODE=fixtures PARSELL_FIXTURE_SCENARIO=us_post_market \
  PARSELL_FIXTURE_TICK_INTERVAL_SECONDS=0 uv run uvicorn parsell.app:create_app --factory
```

Scenarios: `israel_morning`, `us_pre_market`, `us_regular`, `us_post_market`, `weekend`
(what each one means: [contract](../docs/api/contract.md#fixture-mode)). The three
extended-hours scenarios show some US stocks with no trade since the close beside ones that
traded.

Preview a market without a price source, as live mode will show Tel Aviv until a compliant
source exists ([ADR 0012](../docs/decisions/0012-free-tier-source-matrix.md)): its
instruments stay searchable but the live snapshot lists them as unpriced.

```sh
PARSELL_DATA_MODE=fixtures PARSELL_FIXTURE_MARKETS_WITHOUT_PRICES=XTAE \
  uv run uvicorn parsell.app:create_app --factory
```

The value is a comma-separated list of MICs (default empty); an unknown MIC stops the app at
startup.

## Check

```sh
uv run ruff check .          # lint
uv run ruff format --check . # formatting
uv run pyright               # types (strict for src/)
uv run pytest                # tests
```

CI runs the same four commands on every pull request and every push to `main`
(`.github/workflows/backend.yml`).

## Check the session calendar's coverage

```sh
uv run parsell check-calendar-coverage
```

Exits with 1 once the holiday data in `src/parsell/market_data/session_calendar.toml` runs out
within 60 days for any market. The `Calendar coverage` workflow
(`.github/workflows/calendar-coverage.yml`) runs it every Monday; when it fails, follow the
yearly update procedure in [ADR 0013](../docs/decisions/0013-session-calendar-data.md). It is
kept out of `pytest` on purpose, so the test suite gives the same answer on any date.

## Export the API schema

The frontend generates its TypeScript types from this file:

```sh
uv run parsell export-openapi ../frontend/src/lib/api/openapi.json
```
