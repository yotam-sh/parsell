# Roadmap

Last updated: 2026-12-04. Milestones are ordered by dependency; M1 and M3 can run in
parallel because the frontend starts against mocked quotes.

| # | Milestone | Owner | Exit criteria | Status |
|---|---|---|---|---|
| M0 | Foundation | lead, steward | Docs index, ADRs 0001 to 0011, agent roster, git workflow merged | Done (PR #1) |
| M1 | Market-data spike | market-data engineer | Free sources evaluated and measured against the criteria in [ADR 0003](decisions/0003-market-data-provider-adapters.md); source matrix recorded as ADR 0012; session calendar (US incl. overnight, TASE Monday to Friday) implemented with tests, following the [session model of 2026-12-04](domain/market-sessions.md): **one US schedule** for every venue, overnight 20:00 to 04:00 (the exchanges' 20:00 to 21:00 pause is not `CLOSED`); the **TASE span**, `REGULAR` from 09:59 to 17:25 (Friday 13:45) for every TASE instrument; **current-session semantics** (a quote's `session` is the session its market is in now, not that of its latest price), with the `TradingSession` docstring in `backend/src/parsell/market_data/quotes.py` updated to match; the **"no trade since the close" baseline rule** ([ADR 0008 amendment](decisions/0008-treemap-sizing-and-color.md#amendment-2026-12-04-color-before-the-first-extended-hours-trade)), including a way for fixtures to represent "no extended-hours trade yet"; a free sector source covering TASE identified (none compliant exists, so TASE sectors wait for the M2 TASE source, [ADR 0012](decisions/0012-free-tier-source-matrix.md)) | Spike done (ADR 0012); session calendar is next |
| M2 | Backend core | lead, market-data engineer | uv project, lint, type check and tests in CI; domain models; adapters from ADR 0012; `QuoteService` with watch set, WebSocket push and per-provider rate budgets (so open guest boards cannot exhaust free quotas), as token buckets sized so that burst plus one window of refill stays within each published limit ([ADR 0012](decisions/0012-free-tier-source-matrix.md)); a contract state for instruments with no price source (TASE until a compliant source exists: `Quote` currently requires `last_price > 0`, and the live protocol only has `unknown_instrument_ids`); a per-client limit on `/api/live` connections; timeouts on every provider call, so a slow source never blocks a page's live stream; search and profile endpoints; OpenAPI schema | In progress: skeleton, API contract and fixture mode built; live providers next |
| M3 | Frontend core | frontend engineer | SvelteKit app; squarified DOM treemap; live updates; add-stock search; guest board in `localStorage`; view switch (by sector / equal); dimmed off-hours tiles with session icons; meets performance budgets with neutral styling | In review: built on `feat/frontend-core` against fixture mode; budgets measured ([frontend README](../frontend/README.md#performance-budgets-adr-0005)): bundle, time to visible and tick met, re-layout at 200 tiles drops about one frame per change. FastAPI does not serve the build yet |
| M4 | Visual pass 1 | frontend engineer, critics, owner | Owner picks references; cook loop (cap about 3 hours) reaches 9/10 per dimension on the treemap and add-stock flow; owner approves screenshots | References picked (3); waits for M3 |
| M5 | Accounts and maps | lead | Passkey sign-up and sign-in, invite codes, recovery codes, maps with visibility, guest board becomes first map on sign-up, routes per [ADR 0007](decisions/0007-routes-guest-board-and-visibility.md); short cook pass on account screens | Not started |
| M6 | First deploy | lead, steward | Docker image via CI to GitHub Container Registry; Portainer stack with `cloudflared` on TrueNAS SCALE, updated by Git polling; FastAPI serves
the built frontend with a single-page-app fallback and compression; backups by ZFS snapshot; install guide | Not started |

## After launch (unordered)

- Paid US data: Tiingo Power plus BOATS add-on (about $39 per month) for consolidated real-time and overnight prices.
- Real-time TASE through TASE Data Hub, after a pricing inquiry.
- **Release gate:** before `SIGNUP_MODE=open`, a data source licensed for public display must be in place ([ADR 0002](decisions/0002-product-scope.md)).
- Possible later features: position-value sizing, alerts, installable app (PWA).
