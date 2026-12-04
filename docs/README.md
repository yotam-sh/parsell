# Parsell documentation index

Every document in this repository is listed here. If you add a document, add it to this
index in the same pull request (see [documentation process](process/documentation.md)).

## Product

| Document | Summary |
|---|---|
| [Vision and scope](product/vision-and-scope.md) | What Parsell is, who it serves, what is in and out of scope |
| [Roadmap](roadmap.md) | Milestones from foundation to first deploy, and what comes after |

## Decisions (ADRs)

The full list with status is in the [decision log](decisions/README.md). New records start
from the [ADR template](decisions/template.md). Grouped by area:

| Area | Records |
|---|---|
| Process | [0001 Record decisions as ADRs](decisions/0001-record-architecture-decisions.md), [0010 Visual quality process (cook)](decisions/0010-visual-quality-process.md), [0011 Git workflow](decisions/0011-git-workflow.md) |
| Product | [0002 Product scope](decisions/0002-product-scope.md), [0007 Routes, guest board and visibility](decisions/0007-routes-guest-board-and-visibility.md), [0008 Treemap views, sizing and color](decisions/0008-treemap-sizing-and-color.md) |
| Data | [0003 Market-data provider adapters](decisions/0003-market-data-provider-adapters.md) |
| Architecture | [0004 Backend: Python, FastAPI, SQLite](decisions/0004-backend-python-fastapi-sqlite.md), [0005 Frontend: Svelte and DOM treemap](decisions/0005-frontend-svelte-dom-treemap.md) |
| Security | [0006 Identity: passkeys and invite codes](decisions/0006-identity-passkeys-and-invites.md) |
| Operations | [0009 Deployment: Portainer on TrueNAS SCALE, Cloudflare Tunnel](decisions/0009-deployment-truenas-cloudflare.md) |

## API and components

| Document | Summary |
|---|---|
| [API contract](api/contract.md) | HTTP endpoints, the quote model, the live WebSocket protocol, fixture scenarios |
| [Backend README](../backend/README.md) | Backend layout, setup, run, checks, schema export |
| [Frontend README](../frontend/README.md) | Frontend layout, setup, running with the backend, checks, regenerating API types, honesty rules, keyboard use, performance budget method and latest numbers |

## Domain knowledge

| Document | Summary |
|---|---|
| [Market sessions and data freshness](domain/market-sessions.md) | Trading sessions per exchange (US incl. overnight, TASE), how a quote's session and age are modelled, change-% baseline, currency quirks |

## Research

| Document | Summary |
|---|---|
| [Market-data landscape, December 2026](research/2026-12-market-data-landscape.md) | Providers, coverage, prices and licensing terms found during kickoff, with sources |

## Process and team

| Document | Summary |
|---|---|
| [Team](team.md) | The agent squad: roles, ownership, handoffs, who reviews whom |
| [Git workflow](process/git-workflow.md) | Branch names, commit message format, pull requests, merging |
| [Documentation process](process/documentation.md) | How docs are written, indexed and kept current |
| [CLAUDE.md](../CLAUDE.md) | Short map every agent reads first |

## Glossary

| Term | Meaning |
|---|---|
| Board / map | One user-curated treemap. A member can own several; guests have one, stored in their browser. |
| BOATS | Blue Ocean ATS, the venue for overnight US stock trading (20:00 to 04:00 New York time). |
| Freshness | How old a price is by design: real-time, delayed by N minutes, or end-of-day. |
| MIC | ISO 10383 Market Identifier Code, e.g. `XNYS` (NYSE), `XNAS` (Nasdaq), `XTAE` (Tel Aviv). |
| Session | The trading period a price comes from: pre-market, regular, post-market, overnight, or closed. |
| Watch set | The symbols currently on screen for at least one viewer; the only symbols the server keeps live. |
