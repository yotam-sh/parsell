# 0010. Visual quality through the cook loop

- Status: Accepted (amended 2026-12-04)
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
  modern finance and data interfaces); the **owner picks 3 to 8**. The aim is the *same
  quality in our own style*, not a copy of any one reference.
- **References are never published.** They are third-party images and live in `cook/`,
  which is gitignored.
- **Rubric**, cook's dimensions mapped to a UI:

  | cook dimension | Parsell meaning |
  |---|---|
  | Composition | Layout, spacing, hierarchy, how the treemap fills the viewport |
  | Light | Depth, elevation, contrast between chrome and content |
  | Color | Palette, gain/loss scale, neutral tones; never washed out, never garish |
  | Materials | Typography, component styling, borders, radii |
  | Detail density | Information density; label legibility on small tiles |
  | Motion | Interaction feedback, layout transitions, price-change animation |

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
