# 0010. Visual quality through the cook loop

- Status: Accepted (amended 2026-12-05)
- Date: 2026-12-03
- Deciders: owner, lead, frontend engineer

## Context

The owner asked to use [Leonxlnx/cook](https://github.com/Leonxlnx/cook) for the frontend
and wants a result more polished, modern and alluring than the finviz map, with small
animations. cook is not a component library. It is a working method for agents:

1. Agree a **target** (reference images) and a **bar** (a score per quality dimension).
2. Loop: build, take screenshots at fixed viewports, place them **side by side** with the
   references, have **fresh-context critic agents** score them against a rubric, fix the
   weakest dimension, log the round.
3. Ship only after the owner approves the screenshots.

Its defaults target multi-hour autonomous runs for 3D worlds and films, so they need
adapting to a product UI.

## Decision

- **References**: the frontend engineer collects candidate screenshots (heatmap products and
  modern finance and data interfaces); the **owner picks 3 to 8**. The aim is the _same
  quality in our own style_, not a copy of any one reference.
- **References are never published.** They are third-party images and live in `cook/`,
  which is gitignored.
- **Rubric**, cook's dimensions mapped to a UI:

  | cook dimension | Parsell meaning                                                         |
  | -------------- | ----------------------------------------------------------------------- |
  | Composition    | Layout, spacing, hierarchy, how the treemap fills the viewport          |
  | Light          | Depth, elevation, contrast between chrome and content                   |
  | Color          | Palette, gain/loss scale, neutral tones; never washed out, never garish |
  | Materials      | Typography, component styling, borders, radii                           |
  | Detail density | Information density; label legibility on small tiles                    |
  | Motion         | Interaction feedback, layout transitions, price-change animation        |

- **Bar**: critics rate the references themselves on a 10-point scale (typically about 8.5);
  Parsell must reach **at least 9/10 on every dimension**, by critic median. The owner's own
  estimate overrides critic scores when they disagree.
- **Measured checks** run alongside critics: the performance budgets in
  [ADR 0005](0005-frontend-svelte-dom-treemap.md) and text contrast ratios from
  [ADR 0008](0008-treemap-sizing-and-color.md). Numbers are labelled measured or eyeballed.
- **Time**: a **cap of about 3 hours per visual pass**; further passes when the owner wants
  more polish.
- **Banned patterns** (cook's list, adopted): eyebrow labels, monospace uppercase text,
  random serif fonts, purple gradients and purple as a default accent, beige, 01/02/03
  counters, glowing orbs, shockwave rings, decorative particles, long thin decorative lines,
  em dashes in UI text, and motion that exists for no reason.
- The cook skill is added to the project (MIT licensed, attributed) when milestone M4 starts.

## Consequences

- Visual quality is judged against an agreed bar by reviewers who did not build the work,
  which counters the builder's natural optimism.
- Each pass costs a few hours of agent time; the cap keeps that predictable.

## Amendment (2026-12-04): visual pass 1 (milestone M4)

The process stands. The owner picked three references and set these direction decisions for
the first pass (owner, 2026-12-04):

- **App-like card direction, led by the third reference:** the board sits in a raised card with
  its own header (what the view encodes, the color-blind switch, the view switch) and the
  legend in its footer, under an app bar and a heading that names each market's session.
- **Adding a stock is a command palette**, opened by Control+K (Command+K on a Mac) anywhere
  and by the one visible "Add a stock" button, which looks like a search field because it opens
  one. The shortcut also closes it; closing without adding returns focus to where it was.
- **A live price flash** on ticks: a ring in a light step of the move's hue that fades in
  700 ms, drawn on the tile's edge so it never covers text or lowers its contrast. The change
  slides in from the direction of the move only when motion is allowed; with
  `prefers-reduced-motion` only the color fade remains.
- **Inter, self-hosted** from `@fontsource-variable/inter`: the Latin subset of the variable
  woff2 only, `font-display: swap`, tabular figures for numbers, its OFL 1.1 license shipped in
  `frontend/static/licenses/Inter-OFL.txt`. Characters outside the subset (the shekel sign)
  use the system font rather than load the 85 KB extended subset.
- **Motion quick and subtle:** 120 to 240 ms with one ease-out curve (`--ease-out`), for the
  palette, tooltip, switches and the segmented control's indicator; all of it off under
  reduced motion.

How the pass ran: six fixed shots (three fixture scenarios, the palette, a phone and a hover
state) rendered from a production build, each paired with a reference, scored by two
zero-context critics per round on Sonnet (to spare the owner's usage). Critic medians rose
from 5 to 8 (round 1) to 7 to 8 (round 5) against a bar of 9; the bar was not reached within
the pass. UI colors now live as tokens in `frontend/src/app.css`, and a unit test reads that
file and checks every text token for 4.5:1 on every surface, so the tokens cannot drift below
the contrast floor. Details and numbers: [frontend/README.md](../../frontend/README.md).

## Amendment (2026-12-05): visual pass 2 (milestone M4)

The owner asked for a second pass after seeing pass 1's stills. The process stands; this pass
changed these parts of the direction (lead's focus list, decided by the frontend engineer):

- **Surfaces form one hierarchy:** the page darkest, the board card lifted off it (lighter, a lit
  top edge, an outline and a soft shadow), the board tray recessed into the card, tiles raised on
  the tray (top highlight, tight drop shadow, darkening-only shading), popovers above all on the
  lightest surface. Values are tokens in `frontend/src/app.css`, covered by the contrast test.
- **The sample-data notice is an amber pill in the app bar** rather than a full-width strip above
  it: in view on every screen without costing a row (the full sentence on wide screens, "Sample
  data, not real prices." on phones).
- **Phones get compact chrome:** the brand mark and "Add" in the app bar, session chips with
  short market names on one line ("US", "Tel Aviv"), the stock count in the card's toolbar, the
  routine "saved in this browser" note hidden (warnings stay). The board starts at about a fifth
  of a 390 by 844 screen and fills the rest of it.
- **The details card sits beside its tile**, never over it when any side has room, level with
  the pointer (or the tile's top when reached by keyboard), flipped near the viewport's edges.
- **Re-layout motion is cheaper:** label sizes are whole pixels, and labels keep their fitted
  size while tiles glide and refit once at the end, so the change's first frame does less work.

How it was judged: the critics' prompt was made stricter ("be strict, do not reward effort",
and full-size stills for small text), which lowered every score by about a point. A control run
of pass 1's final stills under the same prompt keeps the comparison honest: control 199.5 (sum
of 30 medians), pass 2's best round 201.75, its last 200. Medians stay between 6 and 7.5 against
a bar of 9; the phone shot's detail (5) is lowest, because tiles about 44 px wide cannot hold a
signed change at a legible size. Color rose about a point on most shots; light and the dimmed
after-hours color stay at about 6. Numbers and the measured budgets are in
[frontend/README.md](../../frontend/README.md); the base-share sizing change is an
amendment to [ADR 0008](0008-treemap-sizing-and-color.md), accepted by the owner at the gate.

## Amendment (2026-12-05): the owner's gate for visual pass 2

The owner reviewed pass 2's stills and decided to **approve and ship** rather than run a third
pass now, with two changes:

- **The base share of area for every tile** ([ADR 0008](0008-treemap-sizing-and-color.md)) is
  accepted.
- **Surfaces lift from near-black to charcoal**, answering the critics' repeated "page, card and
  tiles read as one near-black": the page moves from OKLCH lightness 0.13 to 0.18, and the board
  tray, card, raised surfaces, controls, edges and the neutral tile color each move up 0.015,
  so the steps between page, card and tiles are kept. Hue and chroma are unchanged. The
  subtle text color rises from 0.69 to 0.71 lightness so it keeps 4.5:1 on the lightest
  control surface (the token contrast test caught the shortfall).

A light theme was offered and not chosen. Deferred to a later pass, best run with real data
when boards look like real use: signed changes on phone tiles about 44 px wide, motion tuning
judged live, and the after-hours dimmed color, on which the critics disagreed. The critics'
plateau near 7 under the stricter prompt is recorded above; the owner's judgment is the bar.
