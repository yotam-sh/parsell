# Parsell frontend

The single-page app: the live treemap that is Parsell's homepage. SvelteKit 3 (static adapter,
SPA mode), Svelte 5 runes, TypeScript strict, Vite. Decisions behind it:
[ADR 0005](../docs/decisions/0005-frontend-svelte-dom-treemap.md) (stack, rendering, budgets),
[ADR 0007](../docs/decisions/0007-routes-guest-board-and-visibility.md) (routes, guest board),
[ADR 0008](../docs/decisions/0008-treemap-sizing-and-color.md) (views, sizing, color, labels),
[ADR 0010](../docs/decisions/0010-visual-quality-process.md) (visual quality, banned patterns).
The browser talks only to Parsell's own API: [docs/api/contract.md](../docs/api/contract.md).

## Layout

| Path                                  | Holds                                                                                                                                |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `src/routes/+page.svelte`             | The homepage: the guest board (`/`). Member routes arrive with M5                                                                    |
| `src/routes/dev/performance-harness/` | Route of the 200-tile measurement page; only the dev server and harness builds contain the harness                                   |
| `src/lib/api/`                        | `openapi.json` (exported by the backend), `schema.d.ts` (generated), named type aliases, HTTP client                                 |
| `src/lib/live/`                       | The one WebSocket per page (`LiveQuoteConnection`), the message reducer, per-instrument reactive quote cells, the shared price clock |
| `src/lib/board/`                      | Guest board rules (25-stock cap, saved form), the reactive `GuestBoardStore`, the screen's injectable dependencies                   |
| `src/lib/treemap/`                    | Squarified sector layout (`layoutTreemapTiles`, `d3-hierarchy` only), the Equal grid, label fitting                                  |
| `src/lib/color/`                      | OKLCH maths and contrast, the diverging change scale with session dimming                                                            |
| `src/lib/quotes/`                     | Staleness classification, wording and number formatting, the market-status line, the note on stocks without a price                  |
| `src/lib/components/`                 | Svelte components; `InstrumentTile.svelte` is shared by both views                                                                   |
| `src/lib/motion/`                     | Layout enter and exit transitions, reduced-motion handling                                                                           |
| `src/lib/theme/`                      | The test that reads the color tokens in `src/app.css` and checks every text token for 4.5:1 on every surface                         |
| `src/lib/performance/`                | The performance harness and its synthetic 200-tile board                                                                             |
| `scripts/`                            | `report-first-load-javascript.js`, the bundle budget check                                                                           |
| `static/licenses/`                    | Licenses of assets the app ships: `Inter-OFL.txt` for the Inter font                                                                 |

Imports use SvelteKit 3's subpath imports with the real file name, for example
`#lib/quotes/describeQuote.ts` or `#lib/live/priceClock.svelte.ts`: TypeScript does not add
extensions to wildcard subpath imports, so the extension is part of the path.

## Setup

Node 24 and npm. From this directory:

```sh
npm ci
```

## Run with the backend

Two terminals. The backend in fixture mode (sample data, no keys), from `../backend`, with
`PARSELL_DATA_MODE=fixtures` in the repository's `.env` (works in every shell; see the
[backend README](../backend/README.md#run) for setting it per session instead):

```sh
uv sync
uv run uvicorn parsell.app:create_app --factory --port 8000
```

Add `PARSELL_FIXTURE_SCENARIO=us_post_market` (or `israel_morning`, `us_pre_market`,
`us_regular`, `weekend`) to `.env` to see each session state,
`PARSELL_FIXTURE_TICK_INTERVAL_SECONDS=0` to freeze prices, and
`PARSELL_FIXTURE_MARKETS_WITHOUT_PRICES=XTAE` to see Tel Aviv stocks as known but without a
price (live mode's state until a Tel Aviv source exists); restart the backend after a change.
Then the frontend, from here (`npm install` once first):

```sh
npm run dev
```

Open <http://localhost:5173>. Vite forwards `/api`, including the `/api/live` WebSocket, to
`http://127.0.0.1:8000` (override with `PARSELL_BACKEND_ORIGIN`). `npm run build` writes the
static app to `build/` with `index.html` as the fallback for every route; `npm run preview`
serves that build with the same proxy.

## Checks

```sh
npm run check           # svelte-check: TypeScript and Svelte diagnostics
npm run lint            # prettier --check, then eslint
npm test                # vitest: unit and component tests (jsdom, no browser download)
npm run build           # production build into build/
npm run measure:bundle  # first-load JavaScript, gzipped, against the 100 KB budget
```

CI runs all five on every pull request (`.github/workflows/frontend.yml`).

## API types

`src/lib/api/openapi.json` is exported from the backend and committed, so the frontend builds
without Python. After a backend contract change:

```sh
npm run export:api-schema   # runs `uv run parsell export-openapi` in ../backend
npm run generate:api        # openapi-typescript: openapi.json -> schema.d.ts
```

Never edit `schema.d.ts` by hand; add a named alias in `src/lib/api/types.ts` instead.

## How the screen stays honest

- **Color** comes from the server's `change_percent`, never re-derived. Diverging scale centred
  on 0 (a charcoal with the UI's faint cool tint, so it reads neutral rather than brownish), full
  strength at ±3%, blended in OKLab so losses pass through cool rose and gains through teal,
  never brown or olive (tested). Strength is eased (chroma faster than lightness) and faded in
  between 0.05% and 0.25%, so a flat tile is plainly neutral and a quarter-percent move already
  reads as a color. A color-blind-safe blue and orange palette sits behind the "Color-blind
  safe" switch in the board card's header. Off-hours sessions dim the fill through lightness
  only, keeping its hue and chroma; tiles under light text are shaded darker toward the bottom,
  which can only raise their contrast.
  Every text line uses the tile's text color at full opacity; the status badge has its own
  darker backing. Unit tests sweep every fill from -6% to +6%, both palettes, every session, for
  4.5:1 contrast of both.
- **Session**: regular at full strength; pre-market, after hours and overnight dimmed with a
  sunrise, sunset or moon icon (accessible names "Pre-market price" and so on); closed dimmed
  with no icon. The board's heading names each exchange's session as a chip (open green,
  extended hours amber with the session icon, closed neutral). Sector headers write their change
  with its sign in a light step of the side's hue; the UI color tokens in `src/app.css` are
  checked for 4.5:1 by `src/lib/theme/uiColorTokens.test.ts`.
- **What the change measures** is worded from the quote's `change_window`, never guessed from
  its session (`describeChangeBaseline` in `src/lib/quotes/describeQuote.ts`): "since the
  previous close" (the day's move, regular session), "in the last regular session" (closed, or
  extended hours with no trade since the close), "since the last regular close" (after an
  extended-hours trade). The details card shows the regular session's move beside an
  after-hours move, and only then: without a trade since the close they are the same move.
- **Freshness and staleness** (`src/lib/quotes/classifyPriceStatus.ts`): a closed market is
  "market closed" and never stale; an end-of-day source is "End of day"; in pre-market, after
  hours and overnight, a quote with `change_window` `regular_session` is **"No trade since the
  close"**, never stale (its price is the close by design, and thin after-hours trading is
  normal); otherwise a price is stale when older than its designed delay plus **5 minutes in
  the regular session** or **30 minutes in extended hours** (thin trading). "No trade since the
  close" has no cue of its own on the tile, like a closed market: the dimmed fill and the
  session icon say main hours are off, and the color is the last session's move (ADR 0008,
  amendment of 2026-12-04). The details card and the tile's accessible name say it; a delayed
  source keeps its corner mark and "Delayed" badge.
- **Status cue on every tile, whatever its size:** a dashed inner edge when stale, a folded
  corner mark when delayed or end-of-day by design, in the tile's text color. It is drawn on the
  edge, so it needs no text space; a tile too small for it shows no change either. Badges spell
  the status out where they fit ("Delayed 15m", "End of day", a dashed "Stale"), a price is
  never shown without its badge, and every tile's accessible name states its status. The legend
  explains the cues, "End of day" and the sector "*".
- **Sample data**: a persistent amber notice in the app bar says "Sample data, not real prices."
  (with a second sentence on wide screens) when `/api/health`
  reports `data_mode: "fixtures"` or any quote received has `source_provider: "fixtures"`, so
  a failed health check never hides it. A failed check is retried with backoff, and the health
  is checked again after every live reconnect (the server may have restarted in another mode).
  Once shown, the notice stays until the page is reloaded, even if the server later switches
  to live data: erring towards "sample" is the safe direction.
- **Connection**: while the socket reconnects, a notice says live prices are paused.
- **Stocks without a price** (ADR 0008, amendment of 2026-12-05): a stock the live snapshot
  lists in `unpriced_instrument_ids` is known (it has a profile) but has no price right now, as
  every Tel Aviv stock will in live mode until a compliant source exists. Its tile **keeps its
  place and normal size** and is drawn in a mid gray (`--unpriced-tile-background-color`,
  OKLCH 0.48) with its ticker and "No price" (`--unpriced-tile-text-color`, 6.2:1); the gray is
  at least 0.15 in OKLab from the flat-move neutral and the dimmed one, and the same in the
  color-blind palette (`uiColorTokens.test.ts`). "No price" takes the change's place and, like
  the change, drops on tiles too small for it. The tile's accessible name is "TEVA, Teva
  Pharmaceutical Industries, no price right now."; its details card shows a "No price" pill
  and explains it. A note above the board names the stocks without prices ("No Tel Aviv prices
  right now: TEVA, NICE and ESLT." when every shown stock of a market lacks one, otherwise "No
  price right now for TEVA."), worded "right now", never "yet", so it stays true whatever the
  reason. The gray is not in the legend: it is not a value on the scale. Sector headers average
  only tiles with a price, and the heading's session chips name only markets with a quote.
  When a later `updates` message brings a quote, the tile becomes an ordinary tile; a later
  snapshot that lists a shown stock as unpriced turns it gray again. Sample data:
  `PARSELL_FIXTURE_MARKETS_WITHOUT_PRICES=XTAE` (backend README).
- **Unknown instruments**: a saved stock the server returns no profile for, or one the live
  snapshot lists in `unknown_instrument_ids`, is hidden for this visit and stays on the saved
  board; a notice says "Parsell no longer recognizes TEVA (it may have been delisted or
  renamed). It is hidden for this visit and stays on your board." and offers "Remove from
  board", and only that removes it.

## Keyboard and screen readers

Every tile is a button named with its ticker, name, change and baseline, price, session and
price status (a stock without a price: its ticker, name and "no price right now"). Hover or focus shows the details tooltip (`aria-describedby`) beside the tile, never
over it when any side has room (`placeFloatingPanel.ts`): level with the pointer, or with the
tile's top when the tile was reached by keyboard. Enter, Space or the
context-menu key opens the tile menu (details and "Remove"); Escape closes it and returns focus.
Delete or Backspace removes the focused tile; focus moves to the tile that took its place, a
live region announces the removal, and Control+Z (Command+Z on a Mac) anywhere on the page
except text fields, or the notice's Undo button, puts it back. Notices have no time limit (WCAG 2.2.1): they stay until dismissed or
replaced. A sector's "*" is a button that opens its explanation.

Adding a stock is a command palette: Control+K (Command+K on a Mac) anywhere, or the one visible
"Add a stock" button (`aria-keyshortcuts="Control+K Meta+K"`), opens it with the search field
focused; the same shortcut closes it. It is a modal dialog with an ARIA combobox: arrows move
through results (and wrap), Enter adds, Escape or the "Esc" button closes. After an add, focus
moves to the new tile; after closing without adding, focus returns to where it was (a tile, the
button), else to the button.

## Look and type

The board is an app card (ADR 0010, visual passes 1 and 2): an app bar with the brand, the
sample-data notice and the "Add a stock" button; a heading with the board's name and one chip per
market session; and the board in a card with its own toolbar (stock count, color-blind switch,
view switch) and the legend in its footer. Surfaces form one hierarchy: the page darkest, the
card lifted off it, the board tray recessed into the card, the tiles raised on the tray, and
popovers above everything; tokens live in `src/app.css`.

On phones (640 px and narrower) the chrome is compact: the brand mark and "Add" (the button's
name stays "Add a stock"), the first sentence of the sample-data notice, session chips with short
market names ("US", "Tel Aviv"), the count as "20/25" (the full text for screen readers), and no
routine "saved in this browser" note (a warning that the browser is not saving, and the reset
button, still show). The board starts at about a fifth of the screen and fills the rest of it.

Type is **Inter**, self-hosted from `@fontsource-variable/inter`: only the Latin subset of the
variable woff2 (47 KB), `font-display: swap`, tabular figures for numbers. Its OFL 1.1 license
ships in `static/licenses/Inter-OFL.txt`. Characters outside the subset (the shekel sign) use
the system font rather than load the 85 KB extended subset.

## Motion

Quick and subtle: 120 to 240 ms with one ease-out curve (`--ease-out` in `src/app.css`).

Tiles glide to new places after an add, a remove or an undo (CSS transitions on position and
size, only for that change, never on resize or ticks). While they glide, labels keep the size
they were fitted to and refit once when the glide ends, so the change's first frame stays cheap. A new tile grows in after the others start
moving; a removed one fades where it stood. A price move flashes the tile: a ring in a light step
of the move's hue fades in 700 ms on the tile's edge (never over its text), and the change
slides in from the direction of the move. Numbers are not tweened, because in-between values
would show prices that never traded. The palette, the tooltip, the switch and the view
indicator appear or move in 120 to 180 ms. With `prefers-reduced-motion`, nothing moves: the
tile reports `data-motion="reduced"`, the change does not slide, and only the flash's color fade
remains, because it marks which price changed.

## Performance budgets (ADR 0005)

### Method

| Budget                   | How it is measured                                                                                                                                                                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JavaScript on first load | `npm run build && npm run measure:bundle`: every module the SPA fallback page preloads plus the static imports of the `/` page, gzip level 9 (Starlette's `GZipMiddleware` default)                                                                                                                      |
| Treemap visible          | User Timing mark `parsell:treemap-visible`, set after the first frame that shows every tile settled: with its price, or saying "No price" when the server has none. Read it with `performance.getEntriesByName('parsell:treemap-visible')` after a cold load of a production build                       |
| One price tick           | User Timing measure `parsell:apply-live-message` wraps applying each live message and flushing the DOM; only the latest stays in the timeline, so collect them with a `PerformanceObserver`. The harness's `measureTicks(iterations, quotesPerMessage)` adds forced style and layout on a 200-tile board |
| Re-layout at 200 tiles   | The harness's `measureRelayout(rounds)` removes and re-adds a tile per round and records frame intervals, long animation frames and the commit cost                                                                                                                                                      |

The harness is at `/dev/performance-harness?tiles=200&view=by_sector` (or `view=equal`). In
the dev server it always exists; for production numbers build with
`VITE_PARSELL_PERFORMANCE_HARNESS=true npm run build`, run `npm run preview`, and call
`window.parsellPerformanceHarness.measureTicks(200, 1)` or `.measureRelayout(5)` from the console
or a browser driver. A normal build answers "not found" there and contains none of the harness
code: `__PARSELL_PERFORMANCE_HARNESS__` (set in `vite.config.ts`) is `false`, so the bundler
drops it (`grep -r parsellPerformanceHarness build/` finds nothing).

### First-load JavaScript after the change-window and "No price" change (2026-12-05)

**65.7 KB** gzip of the 100 KB budget (64.7 KB after visual pass 2, below), measured with
`npm run measure:bundle` on the production build. The other rows were not measured again for
this change.

### Latest numbers (2026-12-05, M4 visual pass 2)

Same method and machine as below: headless Microsoft Edge 158, Playwright, harness build served by
`vite preview` with the fixture backend; "4x CPU" is DevTools CPU throttling. All values measured.
The harness now also returns each change's commit time and the deferred label refit ("settle").

| Budget                                      | Target                    | Result (pass 1 in brackets)                                                                                                                                                                                                           |
| ------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First-load JavaScript                       | under 100 KB gzip         | **64.7 KB** (63.6). Inter adds a 47 KB font file, not JavaScript                                                                                                                                                                      |
| Treemap visible, no throttling              | under 1 s                 | median **136 ms** (141), 5 cold loads                                                                                                                                                                                                 |
| Treemap visible, 20 Mbps / 40 ms            | under 1 s                 | median **392 ms** (395)                                                                                                                                                                                                               |
| Treemap visible, 20 Mbps / 40 ms and 4x CPU | under 1 s                 | median **869 ms** (868)                                                                                                                                                                                                               |
| One-quote tick, 200 tiles                   | under 4 ms                | median **1.6 ms**, p95 2.2 ms (1.7 and 2.6); 4x CPU median 6.5 ms (6.9)                                                                                                                                                               |
| 60-quote tick, 200 tiles                    | (not a budget)            | median 11.8 ms (11.0)                                                                                                                                                                                                                 |
| Re-layout glide, 200 tiles                  | 60 fps, no dropped frames | median met; worst case slightly over one frame: steady 7 ms frames; commit median **10.3 ms**, max **17 ms**, over the 16.7 ms frame (14 and 48; M3 9.8 and 22), no long animation frame; labels refit after the glide: median 3.8 ms |

The re-layout row uses the original harness run (5 removes and 5 adds after the tick
measurements in the same page). A dedicated run of 3 fresh pages x 16 changes, By sector, 1x CPU,
gives: before this pass median 10.8 ms, max 42.8 ms, longest animation frame 208 ms; after it
median 8.5 ms, max 12.9 ms, no animation frame over 50 ms, and the deferred refit median 3.2 ms, max 5.8 ms. At 4x CPU the commit is still about 50 ms (dedicated run: median 62.6 -> 47.4 ms, max 263 -> 70.8 ms), so a
slow laptop still drops a frame or two at the start of a change. Labels are whole pixels and keep
their fitted size during the glide; width and height still glide (transform-only movement would
mainly help the 4x CPU glide frames and is the next step if needed).

### Numbers after visual pass 1 (2026-12-04)

Same method and machine as M3 (below): headless Microsoft Edge 158, Playwright, production build
served by `vite preview` with the fixture backend; "4x CPU" is DevTools CPU throttling. All
values measured.

| Budget                                      | Target                    | Result (M3 in brackets)                                                                                        |
| ------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| First-load JavaScript                       | under 100 KB gzip         | **63.6 KB** (62.2). Inter adds a 47 KB font file, not JavaScript                                               |
| Treemap visible, no throttling              | under 1 s                 | median **141 ms** (122), 5 cold loads                                                                          |
| Treemap visible, 20 Mbps / 40 ms            | under 1 s                 | median **395 ms** (378)                                                                                        |
| Treemap visible, 20 Mbps / 40 ms and 4x CPU | under 1 s                 | median **868 ms** (738)                                                                                        |
| One-quote tick, 200 tiles                   | under 4 ms                | median **1.7 ms**, p95 2.6 ms (1.4 and 2.7); 4x CPU median 6.9 ms (5.8)                                        |
| 60-quote tick, 200 tiles                    | (not a budget)            | median 11.0 ms (8.9)                                                                                           |
| Re-layout glide, 200 tiles                  | 60 fps, no dropped frames | steady 7 ms frames; the commit costs median 14 ms, max 48 ms (9.8 and 22). **Not met strictly**, and now worse |

The richer tiles (shading, hairline, larger corner mark) and sector-header fitting make the
re-layout commit heavier; it was already the one budget not strictly met. Follow-up: transform-
only movement with deferred label refits, or no glide above some tile count.

### Numbers at M3 (2026-12-04)

Headless Microsoft Edge 158 on the development laptop, driven by Playwright, production build
served by `vite preview` (uncompressed) with the fixture backend. "4x CPU" is Chrome DevTools CPU
throttling, a stand-in for a slower laptop. All values measured, none estimated.

| Budget                                            | Target                    | Result                                                                                                                                                                                                  |
| ------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First-load JavaScript                             | under 100 KB gzip         | **62.2 KB** (12 files; remeasured after the review fixes, other rows not)                                                                                                                               |
| Treemap visible, no throttling                    | under 1 s                 | median **122 ms** (5 cold loads)                                                                                                                                                                        |
| Treemap visible, 20 Mbps / 40 ms                  | under 1 s                 | median **378 ms**                                                                                                                                                                                       |
| Treemap visible, 20 Mbps / 40 ms and 4x CPU       | under 1 s                 | median **738 ms**                                                                                                                                                                                       |
| One-quote tick, 200 tiles                         | under 4 ms                | median **1.4 ms**, p95 2.7 ms (4x CPU: median 5.8 ms)                                                                                                                                                   |
| Live message in the real app (6 quotes, 20 tiles) |                           | median **0.9 ms** (in-app measure)                                                                                                                                                                      |
| 60-quote tick, 200 tiles                          | (not a budget)            | median 8.9 ms                                                                                                                                                                                           |
| Re-layout glide, 200 tiles                        | 60 fps, no dropped frames | steady **8 ms** frames during the glide; the add or remove itself costs median 9.8 ms, max 22 ms, so about one frame per change runs past 20 ms. **Not met strictly.** Equal view: commit median 4.9 ms |

Re-layout at 200 tiles drops about one frame at the start of a change: the commit (new layout,
200 tiles' sizes and label fits, style and layout) runs in one frame. Candidates for the visual
pass: transform-only movement with deferred label refits, or skipping the glide above some
tile count.
