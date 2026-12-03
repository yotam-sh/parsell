# 0002. Product scope: view-only, private launch, public-ready

- Status: Accepted
- Date: 2026-12-03
- Deciders: owner, lead

## Context

The owner wants a single-page stock treemap where users each get their own page, with
stocks from any exchange and all trading sessions. Kickoff research
([market-data landscape](../research/2026-12-market-data-landscape.md)) found that the
binding constraint is **licensing, not technology**:

- Affordable data plans (Twelve Data, Finnhub, Tiingo) are licensed for personal or
  internal use. Displaying prices to other people on a website is redistribution and needs
  business plans plus exchange display fees.
- This applies to view-only products too. Exchanges charge for receiving and displaying
  prices, not for trading.

The owner chose a budget of **free data for now**.

## Options considered

1. **Personal tool only.** Cleanest licensing, but abandons the "users get their own page" goal.
2. **Public from day one.** Matches the goal, but requires redistribution licences
   (hundreds to thousands of dollars per month) before any value is proven.
3. **Private launch, public-ready architecture.** Launch for the owner and invited members on
   free sources; isolate every data source behind an adapter so licensed feeds can replace
   free ones before sign-up opens.

## Decision

Option 3, with these product rules:

- Parsell is **view-only**. No trading, no broker integration, ever, unless a future ADR says so.
- The homepage is the treemap for everyone. Guests can customize an example board; saving
  requires an account ([ADR 0007](0007-routes-guest-board-and-visibility.md)).
- Sign-up is **invite-only** at launch; one setting opens it later
  ([ADR 0006](0006-identity-passkeys-and-invites.md)).
- Guests see **live** data, the same as members (owner's decision, see below).

## Consequences

- The architecture must make a data-source swap a configuration change, not a rewrite
  ([ADR 0003](0003-market-data-provider-adapters.md)).
- **Accepted risk (owner's decision):** guests and public maps show live prices to anyone on
  the internet while we use sources whose terms say personal use. Mitigations: invite-only
  sign-up keeps the audience small; a `GUEST_QUOTE_DELAY_MINUTES` setting (default 0) can
  switch guest views to 15-minute-delayed prices without code changes, because exchanges
  generally do not charge display fees for data delayed 15 minutes or more.
- Before opening sign-up to the public, a data source licensed for public display must be in
  place. This is a release gate, tracked in the [roadmap](../roadmap.md).
