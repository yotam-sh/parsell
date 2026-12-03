# Vision and scope

Last updated: 2026-12-03

## One sentence

Parsell is a fast, beautiful, view-only stock treemap that anyone can start using
immediately and that members can make their own.

## The problem

Market heatmaps such as the finviz map are excellent at showing a whole index at a glance,
but they are fixed lists (the S&P 500), look dated, and cannot mix exchanges. Investors who
follow a personal set of stocks across markets (for example US and Tel Aviv) have no
single, glanceable view of "how is my world doing right now", including outside regular
trading hours.

## Who it serves

| Audience | Phase | What they get |
|---|---|---|
| The owner and invited members | Launch | Personal boards at `/<username>`, live data, all sessions |
| Guests (anyone who opens the site) | Launch | An example board they can customize; must sign up to save |
| The public, via open sign-up | Later | Same as members, once a data source licensed for public display is in place |

Sign-up is invite-only at launch because the free data sources we start on are licensed for
personal use (see [ADR 0002](../decisions/0002-product-scope.md) and
[ADR 0006](../decisions/0006-identity-passkeys-and-invites.md)).

## Core experience

1. **Arrive.** The homepage is the treemap. No sign-up wall, no splash screen.
2. **Read at a glance.** Two views, one switch: by sector (tile area shows company size) or
   equal tiles. Tile color shows the move since the previous close; outside regular hours
   tiles dim and show a session icon; each tile states how fresh its price is.
3. **Make it yours.** One button adds a stock, with a search that spans exchanges.
   Tiles can be removed. Guests can do all of this before having an account.
4. **Keep it.** "Save" leads to sign-up with a chosen name and a passkey. The board the
   guest built becomes their first saved map, nothing is lost.
5. **Return.** `/<username>` always brings a member back to their board.
   Each map is private by default; the owner can make it public (read-only for others).

## Quality bar

- **Snappy.** The treemap is visible and usable within about one second on a normal
  connection; live updates never stutter the page. Budgets live in
  [ADR 0005](../decisions/0005-frontend-svelte-dom-treemap.md).
- **Polished.** Visibly more modern and refined than finviz, with small, purposeful
  animations. Enforced through the cook loop ([ADR 0010](../decisions/0010-visual-quality-process.md)).
- **Honest.** Never shows stale or delayed data as live.

## In scope

- Stocks and ETFs from any exchange a configured data provider covers.
- US sessions: pre-market, regular, post-market, overnight (BOATS). Tel Aviv: regular
  session, Monday to Friday.
- Multiple maps per member, each with its own visibility.
- Desktop and mobile layouts.

## Out of scope

- Trading, order placement, broker connections. Parsell is view-only.
- Portfolio accounting (cost basis, P&L). Possibly later as a sizing mode, not a ledger.
- Charts, news and fundamentals pages. A tile may link out to a detail source.
- Alerts and notifications (candidate for later).

## Open product questions

Tracked here until they are decided and moved into an ADR.

| Question | Proposed default | Status |
|---|---|---|
| How are tiles grouped on a mixed board? | Two views: by sector (market-cap sized) or equal (ungrouped) | Decided 2026-12-03, [ADR 0008](../decisions/0008-treemap-sizing-and-color.md) |
| How do tiles look outside regular hours? | Dimmed fill; sunrise, sunset and moon icons for pre-market, post-market and overnight | Decided 2026-12-03, [ADR 0008](../decisions/0008-treemap-sizing-and-color.md) |
| Which stocks make up the guest example board? | Large US names plus well-known Tel Aviv stocks, about 20 | To decide in milestone M3 |
