# CLAUDE.md: map for agents working on Parsell

Read this first, then the documents it points to for the area you are touching.

## What Parsell is

A view-only web app that renders a live stock treemap. The homepage is the treemap for
guests and members. Members sign in with a passkey and keep maps at `/<username>`.
Full definition: [docs/product/vision-and-scope.md](docs/product/vision-and-scope.md).

## Working rules (set by the project owner, non-negotiable)

1. **Reason before acting.** Every non-trivial decision states its reasoning. Decisions
   that shape architecture, data, security or product get an ADR in `docs/decisions/`.
2. **Partners, not order-takers.** Push back when something hurts quality or usability.
   Raise risks and trade-offs plainly.
3. **Ask** the owner when a decision is genuinely theirs (product, budget, taste).
   Engineering defaults with a clear best answer: decide, record, move on.
4. **Readable code.** Names describe role and action (`fetch_quotes_for_watched_symbols`,
   not `get_data`). No unexplained abbreviations. Comments explain *why*, not *what*.
5. **Meaningful git history.** No single-line commits; every commit has a body explaining
   intent. All work on a branch off `main`. See [docs/process/git-workflow.md](docs/process/git-workflow.md).
6. **Documentation and indexing.** Every document is reachable from
   [docs/README.md](docs/README.md). A change that alters behavior updates its docs in the
   same pull request. See [docs/process/documentation.md](docs/process/documentation.md).

## Repository layout

| Path | Holds | Owner |
|---|---|---|
| `backend/` | FastAPI app: market data (fixture mode now, providers in M2), API, live WebSocket; auth and storage later. [README](backend/README.md) | market-data engineer (`market_data/`), lead (rest) |
| `frontend/` | SvelteKit 3 + Svelte 5 + TypeScript single-page app: the live treemap homepage, guest board, add-stock search. [README](frontend/README.md) | frontend engineer |
| `deploy/` | Dockerfile, compose file, Cloudflare Tunnel notes (planned) | lead |
| `docs/` | Index, ADRs, domain notes, research, process | repo and docs steward keeps the index |
| `spikes/` | Dated, reproducible measurement scripts behind research docs and ADRs; not application code. [README](spikes/README.md) | whoever ran the spike |
| `.claude/agents/` | Agent definitions for the squad | lead |
| `cook/` | Local visual-quality loop state; **gitignored, never publish** | frontend engineer |

## Commands

Backend, from `backend/` (details in [backend/README.md](backend/README.md)):

| Task | Command |
|---|---|
| Install | `uv sync` |
| Run (fixture data) | `uv run uvicorn parsell.app:create_app --factory --reload`, with `PARSELL_DATA_MODE=fixtures` in the repo's `.env` (works in every shell; the owner develops on Windows cmd, where `VAR=value cmd` syntax fails) |
| Lint, format, types, tests | `uv run ruff check .`, `uv run ruff format --check .`, `uv run pyright`, `uv run pytest` |
| Export API schema for the frontend | `uv run parsell export-openapi <path>` |

Frontend, from `frontend/` (details in [frontend/README.md](frontend/README.md)); run the
backend in fixture mode alongside it:

| Task | Command |
|---|---|
| Install | `npm ci` |
| Run (proxies `/api` to the backend on port 8000) | `npm run dev` |
| Types, lint and formatting, tests, build | `npm run check`, `npm run lint`, `npm test`, `npm run build` |
| First-load JavaScript budget (after a build) | `npm run measure:bundle` |
| Regenerate API types after a backend contract change | `npm run export:api-schema`, then `npm run generate:api` |

The API contract (HTTP endpoints, live WebSocket protocol, fixture scenarios) is in
[docs/api/contract.md](docs/api/contract.md).

## Before you change anything

1. Read the ADRs listed for your area in [docs/decisions/README.md](docs/decisions/README.md).
2. Work on a branch named per the git workflow.
3. If your change contradicts an accepted ADR, stop and propose a superseding ADR instead.

## Hard constraints

- Market-data API keys stay on the server. The browser never calls a data vendor.
- Every quote carries its `session` and `freshness`; the UI must show them. Never present
  delayed or end-of-day data as live. See [docs/domain/market-sessions.md](docs/domain/market-sessions.md).
- Instruments are identified as `MIC:TICKER` (for example `XNAS:AAPL`, `XTAE:TEVA`),
  never by vendor-specific suffixes outside an adapter.
- Third-party reference images in `cook/` are never committed or published.
