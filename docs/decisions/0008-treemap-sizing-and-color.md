# 0008. Treemap views, sizing and color

- Status: Accepted (amended 2026-12-05)
- Date: 2026-12-03
- Deciders: owner, lead, frontend engineer

## Context

A treemap encodes two values per tile: **area** and **color**. Finviz sizes by market cap
and colors by daily change, grouped by sector. Parsell boards are hand-picked and mix
exchanges and currencies, which creates problems finviz never has:

- One multi-trillion-dollar company next to a Tel Aviv small cap turns the small cap into a
  sliver too thin to label.
- Market caps arrive in different currencies (USD, ILS), and TASE prices are quoted in
  agorot (hundredths of a shekel).
- ETFs have no market cap, and free sources sometimes lack one.
- A board mixes markets that are open, in extended hours, and closed at the same moment
  (US regular hours are evening in Israel, when TASE is closed).

## Options considered

Sizing and grouping could be two independent switches (market cap or equal, sector or none),
giving four combinations. The owner chose **one switch with two views**: the two useful
combinations, without asking users to understand two controls.

## Decision

### Two views, one switch

| View                    | Grouping  | Tile area  | Layout              |
| ----------------------- | --------- | ---------- | ------------------- |
| **By sector** (default) | By sector | Market cap | Squarified treemap  |
| **Equal**               | None      | Equal      | Grid of equal tiles |

- In **By sector**, ETFs and funds form their own group; stocks without a known sector go to
  "Other". Sector headers show the group's combined change, weighted by market cap.
- In **Equal**, tiles keep the **board's own order** (the order stocks were added).
  Sorting by change would reshuffle tiles on every price tick, and users find their stocks by
  position. A grid, not a treemap, because equal areas make a grid both simpler and tidier.
- The chosen view is saved per map (guests: in the browser).

### Area in By sector view

- Market caps are normalized to **USD** with daily exchange rates before layout, so sizes are
  comparable across exchanges.
- When a market cap is unknown (ETFs without assets-under-management data, data gaps), the
  tile takes the **median size of its board** and its tooltip says the size is estimated.
  Hiding the tile or shrinking it to nothing would silently drop the user's choice.

### Color by session

The baseline for change % is defined in [market sessions](../domain/market-sessions.md).

| Instrument's session                     | Color shows                              | Treatment                     |
| ---------------------------------------- | ---------------------------------------- | ----------------------------- |
| Regular                                  | The day's move since the previous close  | Full strength                 |
| Pre-market                               | Move since the most recent regular close | **Dimmed** fill, sunrise icon |
| Post-market                              | Move since today's regular close         | **Dimmed** fill, sunset icon  |
| Overnight (BOATS)                        | Move since the most recent regular close | **Dimmed** fill, moon icon    |
| Closed (weekend, holiday, TASE evenings) | The last regular session's move          | **Dimmed** fill, no icon      |

- Dimming makes it obvious at a glance that main hours are off, without hiding the move.
  Only the **fill** is dimmed; text keeps full contrast.
- Icons are small, carry an accessible label ("After-hours price"), and the tooltip names the
  session and shows both the extended-hours move and the regular-session move.
- Scale: diverging, centred on 0%, losses one hue and gains another, near-zero a dark neutral.
  Full saturation at **±3%** (finviz's convention), adjustable later.
- Colors are interpolated in the **OKLCH** color space so equal steps in change look like
  equal steps in color.
- A **color-blind-safe palette** (blue and orange instead of red and green) is available as a
  setting, because red-green is the most common color-vision deficiency.
- Tile text meets **WCAG contrast 4.5:1** against its tile at every point on the scale, dimmed
  or not; the text color flips automatically where needed.
- Exact color values and icon designs are set during the visual pass ([ADR 0010](0010-visual-quality-process.md)).

### Labels

- Ticker, then change %, on every tile big enough to hold them; name and price added as space
  allows. Font size scales with tile size between a minimum and maximum. Text is never rotated.
- Tiles too small for text show nothing until hovered or focused; the tooltip shows full detail
  including session and price age.

## Consequences

- The backend must supply market cap, sector, currency, a USD exchange rate, and the session
  of each quote ([ADR 0003](0003-market-data-provider-adapters.md), `CompanyProfileCache`).
- Sectors must come from **one taxonomy** across exchanges; TASE's own sector classification
  has to be mapped onto it. Finding a free sector source for TASE is part of the M1 spike.
- Equal view needs a minimum readable tile size on small screens; the frontend engineer sets it
  during the first build.

## Amendment (2026-12-04): color before the first extended-hours trade

The free-source spike ([ADR 0012](0012-free-tier-source-matrix.md)) measured that most US
stocks have no trade for long stretches of the extended sessions, especially on free data.
Under the original table, such a tile measures its unchanged price against the close it
equals and shows a neutral 0.00% all evening. The owner decided that **until an instrument
trades after the most recent regular close, its tile shows the most recent regular
session's move** (dimmed, with the session's icon); once it trades, the color switches to
the move since the close, as before. The tooltip always shows both moves. The rule and its
table: [market sessions](../domain/market-sessions.md#change--and-its-baseline).

Clarified the same day: a tile's session (dimming and icon) is the session its market is in
**now**, not the session its last price came from; the age of that price is shown by the
staleness marker.

## Amendment (2026-12-04): values and gaps filled by the first build (milestone M3)

The decision stands. The first build set these values, all of which the visual pass
([ADR 0010](0010-visual-quality-process.md)) may tune; unit tests enforce the contrast rule for
whatever values are chosen:

- **Scale:** the neutral midpoint is achromatic (OKLCH lightness 0.34), so the scale is
  continuous through 0%. Lightness and chroma move linearly to each side's full color at ±3%;
  out-of-gamut colors keep their lightness and hue and lose chroma.
- **Dimming:** an off-hours fill moves 40% of the way toward the board background in lightness
  and keeps 45% of its chroma.
- **Text color** is chosen per fill (light or dark, whichever contrasts more). With the current
  palettes light text wins everywhere, at 4.7:1 or more.
- **Status on tiles:** every tile whose price is not live carries a **status cue** drawn on its
  edge rather than in its text, so it survives the smallest tile: a dashed inner edge when the
  price is stale, a small folded-corner mark when it is delayed or end-of-day by design. Both
  use the tile's text color, so they keep its 4.5:1 contrast. Where there is room, badges spell
  the status out: "Delayed 15m", "End of day" and a dashed "Stale". The tile's accessible name
  always states it. Staleness counts from `priced_at`, past the source's designed delay, with
  allowances of 5 minutes in the regular session and 30 minutes in extended hours. Closed
  tiles carry no cue or badge (dimmed, no icon, as decided); a footer line names each
  exchange's session. The legend explains the cues, "End of day" and the sector "*".
- **Label priority:** the status cue first, then ticker, change, status badge, price, name.
  The cue needs no text space and is drawn on any tile at least 6 px on each side; where it
  cannot be drawn the change is not shown either, so a move is never shown without its status.
  Text fitting stops at the first line that does not fit, so a price is never shown without
  the badge that qualifies it. Ticker text runs from 11 to 34 px, other lines from 10 to 20 px.
  Every text line uses the tile's text color at full opacity; the badge has its own darker
  backing, and unit tests check both for 4.5:1.
- **Sector headers** appear only on groups at least 64 px wide and 2.5 header heights tall;
  smaller groups show none (the tooltip names the sector). The header's change is weighted by
  the same area weight as the tiles (see the square-root amendment below).
- **Equal view:** the smallest tile is 88 by 64 px; below that the grid scrolls. Tiles are at
  most square, so a short board does not stretch into slivers.

## Amendment (2026-12-04): area by the square root of market cap

The first build showed that linear market-cap sizing hides the stocks Parsell exists to mix:
next to a USD 4 trillion company, a USD 26 billion Tel Aviv company is a sliver (about 1/150 of
the area). The owner decided that in the By sector view **tile area is proportional to the
square root of market cap**: order is preserved (a bigger company always gets a bigger tile),
the range is compressed (about 1/12 instead of 1/150), and tooltips still show the real market
cap. The median stand-in for unknown market caps is the median of these weights.

**Sector headers** show the average move of the tiles in the sector, weighted by the same
area weights, which is the average of what the viewer sees (owner decision). When a sector mixes
open and closed markets (for example US banks trading while Tel Aviv banks are closed), the
number is marked with an asterisk. The asterisk is a button that opens the explanation (closed
markets count with their last session's move), so it works by keyboard and touch; the legend
says it too.

## Amendment (2026-12-04): tile visuals from visual pass 1 (milestone M4)

The decision stands; [ADR 0010](0010-visual-quality-process.md)'s first visual pass tuned the
values the M3 amendment left open, and changed how some of them are shown:

- **Scale values:** loss OKLCH (0.54, 0.16, 10), gain (0.53, 0.13, 160), a cool achromatic
  neutral at lightness 0.33. Hues sit away from orange and yellow so small moves tint mauve and
  teal-green, not brown and olive. The blue and orange palette is (0.55, 0.13, 55) and
  (0.53, 0.14, 252).
- **Eased strength instead of linear:** a tile's strength is (|change| / 3%) ^ 0.7. Most daily
  moves are within 1%, and on a linear scale they all read as the same gray. The scale stays
  monotonic (a bigger move is always a stronger color) and still reaches full color at ±3%.
- **Dimming** moves an off-hours fill 30% toward the board card's surface and keeps 80% of its
  chroma, so gains and losses still separate after hours; the session icon, the heading's
  session chips and the legend say why tiles are dimmed.
- **Depth without touching contrast:** tiles under light text darken slightly toward the
  bottom (shading can only raise light text's contrast); a hairline and top highlight give the
  tile an edge. The contrast tests still measure the flat fill, now for change text on the card
  and raised surfaces too.
- **Labels:** ticker 12 to 28 px, other lines 11 to 16 px. Price and name need detail text of
  at least 12 px, so small tiles show ticker and change only. A name shows only whole, and only
  with a spare line of room. Width estimates are more generous (Inter's digits and "%"), so no
  label is clipped (checked in the browser on every shot). The delayed corner mark grows to
  16 px; the session icon on tiles is 0.75 em.
- **Sector headers** use a shorter form of the name when the full one does not fit
  ("Communication", then "Comms"), and drop the change rather than squeeze the name to a letter.
  Their change is written in a light step of the side's hue, with its sign.
- **The market-session line moved** from the footer to the board's heading, as one chip per
  session (open green, extended hours amber with the session icon, closed neutral). The
  palette select became a "Color-blind safe" switch in the board card's header.

## Amendment (2026-12-05): a base share of area for every tile

**Accepted by the owner on 2026-12-05**, after reviewing visual pass 2's stills. It refines the
owner's square-root sizing rule above (proposed by the frontend engineer, decided by the owner).

Visual pass 2 found that square-root sizing still made slivers on real screens: on a phone, a
USD 9 billion Tel Aviv company next to USD 4 trillion companies became a tile 7 px wide (14 px on
a desktop), too thin for any label and for a finger (WCAG 2.2 asks for 24 by 24 px targets).
Raising slivers by geometry alone (a minimum pixel area) does not help, because squarified rows
make slivers out of tiles with enough area.

Rule: every tile's area weight is the square root of its market cap **plus 1/8 of the
board's largest weight**. Order is kept (a bigger company always gets a bigger tile), the range
is compressed further (on the example board the largest tile is about 6.6 times the smallest
instead of 22 times), and the thinnest tile on the example board is 24 px on a 390 px phone and
43 px on a desktop. Tooltips still show the real market cap; sector averages use the same
weights as the tiles. Alternatives considered: a hard floor at a fraction of the largest weight
(rejected: every small company would get the same size, losing their order); dropping tiny
tiles into an "Other" tile (rejected: hides the user's own choices).

## Amendment (2026-12-05): tile visuals from visual pass 2 (milestone M4)

The decision stands; the second visual pass ([ADR 0010](0010-visual-quality-process.md)) tuned
these values. Unit tests still sweep every fill for 4.5:1.

- **Neutral and hue path:** the neutral is a charcoal with the UI's faint cool tint (OKLCH 0.325
  since the charcoal lift of 2026-12-05, 0.31 before;
  0.007, 260), because an achromatic gray beside the cool surfaces read as brownish. Colors blend
  from it in OKLab, so losses pass through cool rose and gains through teal; a test checks that
  no move from -6% to +6% has a hue in the brown (30 to 80 degrees) or olive (90 to 135 degrees)
  bands.
- **Scale values:** loss (0.535, 0.155, 20), a calmer crimson than pass 1's rose; gain
  (0.53, 0.15, 150). Strength is eased separately for lightness ((|change| / 3%) ^ 0.5) and
  chroma (^ 0.38, faster), and faded in by a smoothstep between 0.05% and 0.25%: a few
  hundredths of a percent is the plain neutral, a quarter percent already reads as muted wine
  or green. Still monotonic in lightness and in distance from the neutral, and full at ±3%.
- **Dimming** works through lightness only: an off-hours fill moves 28% of the way toward the
  board's tray surface and keeps its chroma where the sRGB gamut allows, so an after-hours gain
  still reads green and a loss red. The session icon and the heading's chips still say why.
- **Labels:** font sizes are whole pixels (rounded down). A wide, short tile writes the change
  beside its ticker when there is no room for a second line. Price and name are drawn a step
  smaller than the change (never below 11 px). Sector headers are 14 px; a name with no short
  form that does not fit is written at 12 px instead of being cut with an ellipsis.

## Amendment (2026-12-05): known stocks without a price, and no trade since the close

The decision stands. The API now tells apart what it could not before
([API contract](../api/contract.md#live-quotes-websocket-apilive)): the live snapshot lists
known instruments without a price right now (`unpriced_instrument_ids`) separately from
identifiers it does not know, and each quote states what its change measures
(`change_window`, [market sessions](../domain/market-sessions.md#change--and-its-baseline)).

**A gray "No price" tile (owner decision, 2026-12-05).** In live mode every Tel Aviv stock will
be known but unpriced until a compliant source exists ([ADR 0012](0012-free-tier-source-matrix.md)).
Such a stock keeps its place and its normal size (its profile, and so its market cap, is
known) and is drawn as a neutral gray tile with its ticker and "No price":

- **The gray** is OKLCH (0.48, 0.006, 260), the UI's faint cool tint, as the
  `--unpriced-tile-background-color` token in `frontend/src/app.css`, with text in
  `--unpriced-tile-text-color` (6.2:1). It is 0.156 in OKLab from the flat-move neutral and
  0.187 from the dimmed one, above the 0.15 that the dataviz method takes as a clear
  difference; both are pure lightness differences, so every color-vision deficiency keeps
  them. It does not depend on the palette, so it is the same in the color-blind mode. Because
  the scale passes through every lightness near the gray, small colored moves come closer
  (at least 0.09; about 0.07 to 0.08 under simulated color-vision deficiency): there the
  difference is carried by the tile's "No price", the board note and the accessible name.
  Unit tests hold all three floors and the text contrast.
- **On the tile**, "No price" takes the change's place and follows the same label priority:
  on a tile too small for it only the ticker (or nothing) shows. The accessible name is
  "TEVA, Teva Pharmaceutical Industries, no price right now."
- **The details card** shows a "No price" pill in the tile's gray and says: "Parsell has no
  price for this stock right now. Its tile keeps its place and size, and shows the price as
  soon as one arrives."
- **A note above the board** names the stocks without prices: "No Tel Aviv prices right now:
  TEVA, NICE and ESLT." when every shown stock of a market lacks one, otherwise "No price right
  now for TEVA.", followed by "Their tiles stay in place until prices arrive." It says "right
  now", never "yet", because the frontend does not know the reason, and is announced politely
  to screen readers.
- **The legend leaves it out**: the gray is not a value on the color scale.
- Sector headers average only the tiles with a price; the heading's session chips name only
  markets with a quote, so a market with no prices at all has no chip (the note covers it).
- A later `updates` message with a quote turns the tile into an ordinary one. A later snapshot
  that lists a shown stock as unpriced turns it gray again: the snapshot is the server's
  current word for its watch set.
- Unknown identifiers keep [ADR 0007](0007-routes-guest-board-and-visibility.md)'s treatment
  (hidden for this visit, kept on the saved board, "Remove from board" offered).

**No trade since the close (frontend engineer, within the amendment of 2026-12-04).** A
pre-market, after-hours or overnight quote whose `change_window` is `regular_session` has not
traded since the regular close. Its price status is "No trade since the close": never stale
(its price is the close by design), and with no tile cue of its own, like a closed market,
because the dimmed fill and the session icon already say main hours are off and the color is
the last session's move, as decided on 2026-12-04. The details card and the accessible name
say it. A delayed source keeps its corner mark and "Delayed" badge; an end-of-day source stays
"End of day". The change is worded from `change_window`: "since the previous close" (regular
session), "in the last regular session" (closed, or no trade since the close), "since the last
regular close" (after an extended-hours trade).
