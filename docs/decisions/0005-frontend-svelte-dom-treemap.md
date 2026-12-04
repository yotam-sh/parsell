# 0005. Frontend: Svelte 5, TypeScript, DOM-rendered treemap

- Status: Accepted (amended 2026-12-04)
- Date: 2026-12-03
- Deciders: lead, frontend engineer (the owner delegated the framework choice to the lead on 2026-12-03)

## Context

The frontend is a single-page app whose centre is a treemap that must feel snappy, update
live without stutter, animate tastefully when stocks are added or removed, and look clearly
more polished than finviz. A personal board holds tens of stocks, rarely more than about
200. The owner asked for TypeScript.

## Options considered

### Framework

| Option | For | Against |
|---|---|---|
| **Svelte 5 (SvelteKit, static SPA mode)** | Compiles to small bundles with almost no runtime; fine-grained reactivity updates only the tiles whose price changed; built-in transitions, springs and FLIP animation fit treemap re-layouts; file-based routing for `/`, `/[username]`, `/[username]/[map]`. | Smaller ecosystem than React. |
| React | Largest ecosystem and hiring pool. | Virtual-DOM diffing on every price tick across many tiles; animation needs extra libraries; larger runtime. |
| No framework | Smallest possible bundle. | Routing, state, auth flows and search UI by hand; harder to keep readable. |

### Treemap rendering

| Option | For | Against |
|---|---|---|
| **DOM elements positioned by a layout algorithm** | Crisp text at any zoom; each tile is focusable and readable by screen readers; CSS handles hover, focus and transitions on the GPU. Comfortable up to several hundred tiles. | Slower than canvas beyond roughly 1,000 tiles. |
| SVG | Vector output, good text. | Text sizing and clipping are fiddlier; similar element counts to DOM. |
| Canvas | Fastest for thousands of tiles (finviz renders an index this way). | No native accessibility or text selection; hover and animation re-implemented by hand. |

## Decision

- **Svelte 5 + SvelteKit** with the static adapter in single-page mode, **TypeScript** strict,
  built with **Vite**. The FastAPI backend serves the build ([ADR 0004](0004-backend-python-fastapi-sqlite.md)).
- **Layout**: `d3-hierarchy`'s squarified treemap only (the layout maths, not the rest of
  d3), so tiles stay close to square and labels stay readable.
- **Rendering**: DOM tiles. Canvas is reconsidered only if a real board exceeds about 500 tiles.
- **Live updates** arrive over one WebSocket per page; each tile subscribes to its own
  instrument so a price tick re-renders one tile, not the board.
- **Motion**: short, purposeful animations (layout re-flow when the board changes, a brief
  tint when a price moves, number transitions). All motion respects `prefers-reduced-motion`.
- **API types** are generated from the backend's OpenAPI schema.

## Performance budgets

Checked by the reviewer on every frontend pull request. Numbers are targets to measure
against, refined once a first build exists.

| Budget | Target |
|---|---|
| JavaScript shipped on first load | under 100 KB compressed |
| Treemap visible after navigation, broadband | under 1 second |
| Re-render after one price tick | under 4 ms on a mid-range laptop |
| Re-layout animation after add or remove | 60 frames per second, no dropped frames on 200 tiles |

## Consequences

- The visual-quality loop ([ADR 0010](0010-visual-quality-process.md)) works on real DOM, so
  screenshots match what users see.
- The Equal view ([ADR 0008](0008-treemap-sizing-and-color.md)) is a CSS grid rather than a
  treemap; both views share the same tile component so styling and live updates stay identical.

## Amendment (2026-12-04): the first build (milestone M3)

The decision (Svelte 5, SvelteKit static SPA, TypeScript strict, Vite, `d3-hierarchy` layout,
DOM tiles, one WebSocket per page) stands; these details were settled while building it:

- **Versions as installed:** SvelteKit 3, Svelte 5.60, Vite 8, TypeScript 6 (SvelteKit 3
  requires it). SvelteKit 3 configures through `vite.config.ts` (there is no
  `svelte.config.js`), replaces `$lib` with subpath imports (`#lib/...`, written with the file's
  extension because TypeScript does not add one to wildcard subpath imports) and renames
  `$app/environment` to `$app/env`.
- **Static adapter** with `fallback: 'index.html'` and nothing prerendered, so FastAPI can
  answer every non-API path with one file.
- **Component tests run in jsdom** (`@testing-library/svelte`) instead of Vitest's browser mode,
  so CI needs no browser download. Real-browser checks (screenshots, budgets) use a locally
  installed browser outside the repository.
- **Per-tile updates** use one reactive cell per instrument (`InstrumentQuoteStore`): a tile
  reads only its own cell, so a tick re-renders only the tiles whose quotes changed.
- **Re-layout motion** uses CSS transitions on each tile's position and size, switched on only
  for the board change itself (never on resize or ticks), rather than FLIP transforms, because
  scaling a tile mid-animation distorts its text. **Numbers are not tweened**: in-between
  values would be prices that never traded. A changed number slides a few pixels in the
  direction of the move, and a ring in the gain or loss hue marks the tile. With reduced motion
  nothing moves; the ring (a color fade, no movement) stays because it says which price changed.
- **Budgets measured** with the method and numbers in [frontend/README.md](../../frontend/README.md#performance-budgets-adr-0005).
  First-load JavaScript, time to visible and one-tick cost meet their targets. Re-layout at
  200 tiles glides at a steady frame rate but drops about one frame when the change is
  committed, so that budget is not yet strictly met (follow-up in the visual pass).
