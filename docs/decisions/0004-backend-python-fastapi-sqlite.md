# 0004. Backend: Python 3.14, FastAPI, SQLite

- Status: Accepted (amended 2026-12-03)
- Date: 2026-12-03
- Deciders: owner, lead

## Context

The backend fetches quotes from several providers concurrently, pushes live updates to
browsers, serves a JSON API, handles passkey login, and stores users, maps and invite codes.
It runs on one home server (TrueNAS) for a small audience at launch. The owner works in
Python and will maintain the code.

## Options considered

| Option | For | Against |
|---|---|---|
| **Python + FastAPI** | Owner's main language. Async I/O suits many concurrent provider calls and WebSocket push. Pydantic models generate an OpenAPI schema, from which frontend types are generated. Mature passkey library (`webauthn` by Duo Labs). | Two languages in the repo (Python + TypeScript). |
| TypeScript end-to-end (Node) | One language; types shared directly. | Not the owner's primary language, which hurts long-term readability and ownership. |
| Python + Django | Batteries included (admin, ORM, auth). | Built around server-rendered pages and password auth; async and WebSocket support are add-ons; most of its batteries go unused in an API plus single-page app. |

Storage:

| Option | For | Against |
|---|---|---|
| **SQLite (WAL mode)** | Zero operations; one file; backed up for free by TrueNAS ZFS snapshots; more than fast enough for a small audience. | One writer at a time; not suited to multiple app instances. |
| PostgreSQL | Scales to many writers and instances. | A second service to run, secure and back up, with no benefit at launch scale. |

## Decision

- **Python 3.14** (matches the local toolchain), **FastAPI**, **Uvicorn**, **Pydantic v2**,
  **httpx** for async provider calls.
- **SQLite** in WAL mode through **SQLAlchemy 2.0**, schema migrations with **Alembic**.
- **uv** for dependency and environment management; **ruff** for linting and formatting;
  **pyright** in strict mode for type checking; **pytest** for tests.
- The backend also serves the built frontend as static files, so the whole app is one
  origin and one container.

## Consequences

- One origin means no CORS configuration, simple cookie sessions, and a single passkey
  relying-party domain.
- Frontend TypeScript types are generated from the backend's OpenAPI schema, so API drift
  shows up as a type error instead of a runtime bug.
- SQLAlchemy keeps the door open: moving to PostgreSQL when Parsell goes public is a
  connection-string change plus a data migration, not a rewrite.
- We would revisit if Parsell ever needs more than one app instance.

## Amendment (2026-12-03): libraries and checks as installed

The decision (Python, FastAPI, SQLite, the listed tool families) stands; these details
changed while building the skeleton:

- **httpx2 is used in place of httpx.** It is httpx's maintained successor from the Pydantic
  organization, with the same API, and Starlette 1.10 (FastAPI's foundation) deprecated
  httpx for its test client in its favour. Providers and tests share it.
- **anyio** is a direct dependency. WebSocket handlers use anyio task groups because anyio
  is the concurrency library Starlette is built on: its task group behaves correctly inside
  anyio cancel scopes (Starlette's test client runs every app in one), where
  `asyncio.TaskGroup` let the cancellation escape.
- **uvicorn without the `[standard]` extra**, plus `websockets` explicitly: fewer native
  extensions to build, with no speed difference that matters at Parsell's scale.
- **pyright is strict for application code (`src/`) and standard for tests**, because test
  client JSON payloads are untyped by nature; strict mode there would add noise, not safety.
- **pytest-timeout** (30 s per test), so a hung WebSocket test fails instead of stalling CI.
