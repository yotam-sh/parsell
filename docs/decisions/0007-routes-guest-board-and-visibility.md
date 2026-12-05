# 0007. Routes, the guest board, and per-map visibility

- Status: Accepted (amended 2026-12-05)
- Date: 2026-12-03
- Deciders: owner, lead

## Context

The owner's direction: *"the homepage is the treemap viewer for either logged-in users or
guests. Guests see an example board with the option to customize it, but they can only save
it if they sign up. A clean and clear way into the core of the app without a requirement up
front."* Members return to their own route. Each map's owner chooses whether others can see it.

## Decision

### Routes

| Route | Guest sees | Member sees |
|---|---|---|
| `/` | The example board, plus their own local customizations | Their default map |
| `/<username>` | That member's default map if it is public, otherwise not found | Same; owners always see their own maps, with edit controls |
| `/<username>/<map-slug>` | That map if public, otherwise not found | Same |
| `/api/...` | JSON API | JSON API |
| `/api/live` | WebSocket for live quotes | WebSocket for live quotes |

- A private map and a nonexistent map return the **same** not-found response, so nobody can
  discover which usernames or maps exist.
- Usernames cannot collide with app routes because of the reserved list
  ([ADR 0006](0006-identity-passkeys-and-invites.md)).

### Guest board
- The example board's contents come from the server (about 20 stocks), so it can change
  without a frontend release.
- A guest's edits are stored in the browser (`localStorage`) and survive reloads.
- **Save** opens sign-up (username, invite code while invite-only, passkey). On success the
  server creates the account and turns the guest's board into the member's first map, then
  clears the local copy. Nothing the guest built is lost.
- Guests can hold at most **20 stocks** on their board (configurable). This protects the
  free data quotas, since every new symbol costs provider requests.

### Visibility
- Each map is **private** (owner only) or **public** (read-only for anyone, including guests).
  New maps start private.
- Members can own up to **10 maps** of up to **200 stocks** each at launch (configurable).

### Data shown to guests and viewers of public maps
Live prices, the same as members (owner's decision; accepted risk recorded in
[ADR 0002](0002-product-scope.md), with the `GUEST_QUOTE_DELAY_MINUTES` switch).

## Consequences

- The first visit shows the product immediately; sign-up becomes a reason ("keep this"),
  not a gate.
- The server shares one quote stream per symbol among all viewers, so guest traffic costs
  provider requests only for symbols nobody else is already watching.
- Guest boards live in one browser only; the UI says so near the Save button.

## Amendment (2026-12-04): the guest board as built (milestone M3)

The decision stands; the first build fills in how the guest board is kept:

- Until a guest adds or removes a stock, their board **follows the server's example board**,
  so changes to the example still reach them; only their chosen view is saved. After their
  first add or remove, their own list (instrument identifiers in board order) and view are
  saved in `localStorage` under `parsell.guestBoard.v1`. A "Reset to the example board" action
  returns to following the example.
- Saved identifiers the server returns no profile for, and instruments the live stream reports
  as unknown, are **hidden for this visit**, never deleted: with live providers a brief gap
  looks the same as an unknown instrument, and a guest must not lose stocks to it. A notice
  names them and offers "Remove from board"; only that explicit action changes the saved board.
  Hidden stocks keep their place in the saved order and count toward the limit. (A backend
  contract follow-up will tell "unknown" apart from "no price right now".)
- Notices stay until dismissed or replaced (no time limit, WCAG 2.2.1). After a removal,
  Undo is offered in the notice and by Control+Z (Command+Z on a Mac), and announced.
- At the guest limit the add-stock dialog explains the limit instead of searching.
- The page says "Changes are saved in this browser only." The Save button and sign-up arrive
  with accounts in milestone M5; no placeholder button is shown before then.

## Amendment (2026-12-04): guest limit 25

The example board holds 20 stocks, which equalled the guest limit, so a first-time guest had
to remove a stock before adding one. The owner raised the guest limit to **25**: the example
stays a rich first impression and leaves five free slots. The cost is at most five more
symbols per guest on the data quotas.

## Amendment (2026-12-05): only unknown instruments are hidden

The contract follow-up promised above has landed: the live snapshot now lists known
instruments without a price (`unpriced_instrument_ids`) apart from identifiers the server does
not know (`unknown_instrument_ids`) ([API contract](../api/contract.md#live-quotes-websocket-apilive)).
The guest board now hides only **unknown** instruments (no profile, or listed as unknown by the
live stream), with the same treatment as before: hidden for this visit, kept in place on the
saved board, counted toward the limit, and removed only through "Remove from board". The notice
now says "Parsell no longer recognizes TEVA (it may have been delisted or renamed)." Known
stocks without a price are **never hidden**: they stay on the board as gray "No price" tiles
([ADR 0008, amendment of 2026-12-05](0008-treemap-sizing-and-color.md#amendment-2026-12-05-known-stocks-without-a-price-and-no-trade-since-the-close)).
