# 0008. Treemap sizing, grouping and color

- Status: Accepted (sizing and color). Grouping is Proposed until the owner confirms.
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

## Decision

### Area
- Two modes per map: **market cap** (default, finviz-like) and **equal**. One click switches.
- Market caps are normalized to **USD** with daily exchange rates before layout, so sizes are
  comparable across exchanges.
- When a market cap is unknown (ETFs without assets-under-management data, data gaps), the
  tile takes the **median size of the board** and its tooltip says the size is estimated.
  Hiding the tile or shrinking it to nothing would silently drop the user's choice.

### Color
- **Change since the previous regular-session close**, using the latest price from any
  session (definition and edge cases in [market sessions](../domain/market-sessions.md)).
- A diverging scale centred on 0%: losses one hue, gains another, near-zero a dark neutral.
  Saturation reaches full strength at **±3%** (finviz's convention), adjustable later.
- Colors are interpolated in the **OKLCH** color space so equal steps in change look like
  equal steps in color.
- A **color-blind-safe palette** (blue and orange instead of red and green) is available as
  a setting, because red-green is the most common color-vision deficiency.
- Tile text must meet **WCAG contrast 4.5:1** against its tile at every point on the scale;
  the text color flips automatically where needed.
- Exact color values are set during the visual pass ([ADR 0010](0010-visual-quality-process.md)).

### Labels
- Ticker, then change %, on every tile big enough to hold them; name and price added as
  space allows. Font size scales with tile size between a minimum and maximum.
- Tiles too small for text show nothing until hovered or focused; the tooltip shows the full
  detail including session and price age.

### Grouping (Proposed)
- Default: **by sector**, with a switch to **no grouping**. Grouping keeps related stocks
  together and gives the eye landmarks, as in finviz. Awaiting owner confirmation; tracked in
  [vision and scope](../product/vision-and-scope.md).

## Consequences

- The backend must supply market cap, sector, currency and a USD exchange rate alongside
  quotes ([ADR 0003](0003-market-data-provider-adapters.md), `CompanyProfileCache`).
- Every tile needs a stable minimum readable size in equal mode on small screens; the
  frontend engineer defines it during the first build.
