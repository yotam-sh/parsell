# 0007. Routes, the guest board, and per-map visibility

- Status: Accepted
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
