# Decision log

Architecture Decision Records (ADRs) capture the significant decisions on Parsell: the
context, the options considered, the decision, and its consequences. Why we keep them:
[ADR 0001](0001-record-architecture-decisions.md). New records start from the
[template](template.md).

Statuses: **Proposed** (written, awaiting owner confirmation or a spike result),
**Accepted** (in force), **Accepted (amended YYYY-MM-DD)** (in force, with a dated
clarification appended; see the [documentation process](../process/documentation.md)),
**Superseded by NNNN** (replaced; kept for history).

| #                                                 | Title                                                                                             | Status                                                        | Date       |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------- |
| [0001](0001-record-architecture-decisions.md)     | Record decisions as ADRs                                                                          | Accepted                                                      | 2026-12-03 |
| [0002](0002-product-scope.md)                     | Product scope: view-only, private launch, public-ready                                            | Accepted                                                      | 2026-12-03 |
| [0003](0003-market-data-provider-adapters.md)     | Market data through provider adapters, free tier first                                            | Accepted (amended 2026-12-03; source matrix pending M1 spike) | 2026-12-03 |
| [0004](0004-backend-python-fastapi-sqlite.md)     | Backend: Python 3.14, FastAPI, SQLite                                                             | Accepted (amended 2026-12-03)                                 | 2026-12-03 |
| [0005](0005-frontend-svelte-dom-treemap.md)       | Frontend: Svelte 5, TypeScript, DOM-rendered treemap                                              | Accepted (amended 2026-12-04)                                 | 2026-12-03 |
| [0006](0006-identity-passkeys-and-invites.md)     | Identity: passkeys, chosen usernames, invite codes                                                | Accepted                                                      | 2026-12-03 |
| [0007](0007-routes-guest-board-and-visibility.md) | Routes, the guest board, and per-map visibility                                                   | Accepted (amended 2026-12-04)                                 | 2026-12-03 |
| [0008](0008-treemap-sizing-and-color.md)          | Treemap views, sizing and color                                                                   | Accepted (amended 2026-12-05)                                 | 2026-12-03 |
| [0009](0009-deployment-truenas-cloudflare.md)     | Deployment: Portainer stack on TrueNAS SCALE behind Cloudflare Tunnel                             | Accepted                                                      | 2026-12-03 |
| [0010](0010-visual-quality-process.md)            | Visual quality through the cook loop                                                              | Accepted (amended 2026-12-05)                                 | 2026-12-03 |
| [0011](0011-git-workflow.md)                      | Git workflow: branches, meaningful commits, rebase merges                                         | Accepted (amended 2026-12-03)                                 | 2026-12-03 |
| [0012](0012-free-tier-source-matrix.md)           | Free-tier source matrix: Finnhub for US, Bank of Israel for FX, a compliant Tel Aviv source by M2 | Accepted (amended 2026-12-05)                                 | 2026-12-03 |
| [0013](0013-session-calendar-data.md)             | Session calendar: our own data file for both markets, no calendar library                         | Proposed                                                      | 2026-12-05 |
