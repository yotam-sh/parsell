# Market sessions and data freshness

Last updated: 2026-12-04. Owner of this document: market-data engineer.

This note defines how Parsell models *when* a price was set and *how fresh* it is. Every
quote shown in the UI carries both ([ADR 0003](../decisions/0003-market-data-provider-adapters.md)).

## Sessions

`TradingSession` has five values: `PRE_MARKET`, `REGULAR`, `POST_MARKET`, `OVERNIGHT`, `CLOSED`.

**A quote's session is the session the instrument's market is in now**, when the quote is
served, not the session its latest price came from (decided 2026-12-04). The session drives
the tile's dimming and icon, which tell the viewer what is happening in that market right
now; a price left over from an earlier session is still shown, and the staleness rule
(`priced_at`, below) makes its age visible. At 03:00 New York a tile shows the moon icon and
a stale marker, never the sunset icon of its last trade.

The **market** is the US equity market as a whole for US-listed instruments (they trade on
many venues, so one consolidated schedule applies), and TASE for Tel Aviv instruments. One
board can show tiles in different sessions at the same moment.

### United States (NYSE `XNYS`, Nasdaq `XNAS`, NYSE Arca `ARCX`, and others), New York time

| Session | Hours (America/New_York) | Notes |
|---|---|---|
| Overnight | 20:00 to 04:00, starting Sunday to Thursday evenings | Alternative trading systems (BOATS, reported by [Databento](https://databento.com/blog/us-equities-overnight-trading) to have had about 90% of overnight volume in early 2026, plus Bruce and MOON) trade 20:00 to 04:00. From **Sunday 6 December 2026** NYSE Arca also trades 21:00 to 04:00 (NYSE's FAQ), and Nasdaq reportedly does too (see below). A session that starts on the evening of day D belongs to trading day D+1. |
| Pre-market | 04:00 to 09:30 | |
| Regular | 09:30 to 16:00 | Early close at 13:00 on some days (for example the day after Thanksgiving, Christmas Eve) |
| Post-market | 16:00 to 20:00 | |
| Closed | Weekends from Friday 20:00 to Sunday 20:00, and exchange holidays | |

**Overnight venues (verified 2026-12-03 in the M1 spike):**

- **BOATS trades Sunday to Thursday nights only**, because it opens only when the FINRA/NYSE
  trade reporting facility is open the next morning; there is no Friday-night session. BOATS
  trades are reported to the facility the next morning (for a Sunday session, by 08:15 on
  Monday), so they are **not on the consolidated tape in real time**: overnight prices come
  only from vendors licensed for BOATS's own feed. Source:
  [Blue Ocean FAQ](https://blueocean-tech.io/faq/).
- **NYSE Arca's overnight session starts Sunday 6 December 2026, 21:00; Nasdaq's
  reportedly the same day.** NYSE Arca adds an
  Overnight Session from 21:00 to 04:00, Sunday to Thursday evenings, with a pause from 20:00
  to 21:00 for clearing and the trade-date roll; Early (04:00), Core (09:30) and Late
  (16:00 to 20:00) sessions are unchanged. Nasdaq targets the same schedule (reported by law-firm and press summaries, not checked against a Nasdaq notice). NYSE, NYSE
  American, NYSE National and NYSE Texas keep their current hours. Overnight trades after
  21:00 carry the **next** day's trade date, matching the rule above. Source:
  [NYSE extended-hours FAQ v5.0, November 2026](https://www.nyse.com/publicdocs/nyse/NYSE_Extended_Hours_Trading_FAQ.pdf).
  The ATSs reportedly keep trading through the 20:00 to 21:00 exchange pause (Databento, same link).
- **Exchange overnight trades are on the consolidated tape in real time.** The SIPs
  disseminate quotes and trades from 21:00 Sunday to 20:00 Friday, with a maintenance window
  from 20:00 to 21:00. Overnight, early and late trades carry sale condition `T` and are **not
  last-sale eligible**, so a vendor's "last price" field may ignore them while its trade
  stream carries them (same NYSE FAQ). Whether free feeds carry these trades is to be
  measured from Monday 7 December 2026, 02:00 UTC
  ([ADR 0012](../decisions/0012-free-tier-source-matrix.md)).
- **Holidays in the 23-hour schedule.** When a holiday falls Monday to Friday, NYSE Arca ends
  the Late Session the evening before (sometimes early) and the next Overnight Session starts
  at 21:00 on the evening of the holiday. Examples from the NYSE FAQ: Christmas (Friday
  25 December 2026): Late Session until 17:00 on Thursday 24 December, overnight resumes
  Sunday 27 December, 21:00. Martin Luther King Jr. Day (Monday 18 January 2027): no overnight
  session on Sunday 17 January; it resumes Monday 18 January, 21:00.

The calendar is therefore **data-driven**: sessions and holidays are configuration plus a
maintained calendar library, never constants scattered through code.

**One US schedule for every venue** (decided 2026-12-04): overnight runs 20:00 to 04:00, the
ATSs' hours. The exchanges' 20:00 to 21:00 pause does not end the session, because the ATSs
trade through it; labelling that hour `CLOSED` would flip every US tile's presentation twice
a night. Which venues a data source covers (ATSs, exchanges, or both) is a coverage property
of its adapter, visible through `priced_at` staleness, not a different session.

### Tel Aviv Stock Exchange (`XTAE`), Israel time

Since **5 January 2026** TASE trades **Monday to Friday** (previously Sunday to Thursday).
TASE's own page words it as "As of January 4th, 2026" (a Sunday, the first day without
trading); the first Monday session was 5 January. Calendars or libraries that still assume
Sunday to Thursday are wrong.

| Day | Pre-opening | Opening auction | Continuous trading | Closing auction | End of trading phase | Source |
|---|---|---|---|---|---|---|
| Monday to Thursday | 09:25 | 09:59 to 10:00 (group A), 10:15 (group B) | to 17:14 to 17:15 (pre-closing) | 17:24 to 17:25 | 17:30 | [TASE hours](https://www.tase.co.il/en/content/knowledge_center/trading_vacation_schedule), checked 2026-12-03 |
| Friday | 09:25 | same | to 13:34 to 13:35 | 13:44 to 13:45 | 13:50 | same |

Group A is the Tamar universe of shares plus share-market ETFs; group B is other shares and
convertibles. Phase starts are randomized within the stated ranges and can move with
volatility extensions; the calendar takes them from the source, not from this table. TASE's
"Trading and Vacation Schedules" API product is free (internal use) once registered with
TASE Data Hub ([research](../research/2026-12-free-source-evaluation.md)). Parsell treats the
whole span from the group A opening auction (09:59) to the end of the closing auction (17:25,
Friday 13:45) as `REGULAR` for every TASE instrument (decided 2026-12-04): group B shares
opening at 10:15 simply have no trade yet, which staleness shows, and the 17:25 to 17:30
end-of-trading phase is `CLOSED` because the closing price is already set. TASE has no
retail pre-market or post-market session for Parsell's purposes. Jewish holidays close the
exchange.

## Freshness

`Freshness` states how old a price is **by design** of its source:

| Value | Meaning | Example |
|---|---|---|
| `REAL_TIME` | Price as soon as the venue publishes it (`delay_minutes = 0`) | US quotes from a real-time feed |
| `DELAYED` | Deliberately delayed by the source (`delay_minutes = N`) | TASE quotes delayed 15 to 20 minutes |
| `END_OF_DAY` | Only the official close is available | Exchanges a provider covers end-of-day only |

**Staleness is different from freshness.** A real-time quote can be stale because the stock
is thinly traded or a provider is failing. The UI computes staleness from `priced_at`: during
an active session, a price older than the expected refresh interval (plus the source's
designed delay) is shown as stale. Users must be able to tell "delayed by design",
"stale right now" and "market closed" apart at a glance.

The frontend's allowances past the designed delay are **5 minutes in the regular session**
and **30 minutes in extended hours**, where minutes without a trade are normal
(`frontend/src/lib/quotes/classifyPriceStatus.ts`, [ADR 0008 amendment](../decisions/0008-treemap-sizing-and-color.md)).
A closed market's price is never called stale, and an end-of-day source is labelled as such.

## Change % and its baseline

Tile color is the percentage change from a baseline close to the latest price.

**Definition (accepted 2026-12-03, refined by the owner 2026-12-04):**

- **Regular session:** the baseline is the previous regular close; the color is the day's move.
- **Extended sessions** (pre-market, post-market, overnight):
  - once the instrument has **traded since the most recent regular close**, the baseline is
    that close and the color is the move since it;
  - until then, the tile shows the **most recent regular session's move**, exactly as when
    the market is closed. A stock that has not traded after hours is not "flat": showing
    0.00% would turn most of the board neutral every evening, especially on free data,
    which carries few extended-hours trades ([ADR 0012](../decisions/0012-free-tier-source-matrix.md)).
- **Closed:** the tile shows the last regular session's move.

| When | Latest price from | Baseline | What the color shows | Presentation ([ADR 0008](../decisions/0008-treemap-sizing-and-color.md)) |
|---|---|---|---|---|
| Regular session, day D | Regular | Close of D-1 | The day's move, as on finviz | Full strength |
| Post-market, day D, after a post-market trade | Post-market | Close of D | The after-hours reaction only (earnings releases stand out) | Dimmed, sunset icon |
| Overnight, evening of D, after an extended-hours trade | Overnight or post-market | Close of D | Continues the after-hours move | Dimmed, moon icon |
| Pre-market, day D+1, after an extended-hours trade | Pre-market or earlier | Close of D | The move since yesterday's close | Dimmed, sunrise icon |
| Any extended session, no trade since the close of D | The close of D | Close of D-1 | Day D's regular-session move | Dimmed, that session's icon |
| Closed (weekend, holiday) | Last regular close | The close before it | The last regular session's move | Dimmed, no icon |

Why this definition: extended-hours sessions are where earnings and news reactions happen,
and they are invisible if the after-hours move is blended into the day's move. Dimming every
non-regular state makes it obvious that main hours are off, and the icon says which session
the market is in now (the staleness marker shows when the price itself is older). When nothing trades, the most meaningful summary is how the last
regular session ended. The day's regular-session change is always available in the tooltip.

TASE has no extended sessions, so its tiles are either full strength (regular session) or
dimmed without an icon (closed), and its baseline is the previous trading day's close. On a
mixed board during US regular hours (evening in Israel), TASE tiles are dimmed while US tiles
are at full strength, which is exactly the situation the dimming exists to communicate.

## Identifiers and currencies

- Instruments are identified as `MIC:TICKER`, for example `XNAS:AAPL`, `XNYS:IBM`,
  `XTAE:TEVA`. Adapters translate vendor formats (`TEVA.TA`, `TEVA:TASE`) at the boundary.
- Vendors may report a **segment MIC** instead of the operating MIC: Twelve Data returns
  `XNGS` (Nasdaq Global Select) for Apple. Parsell uses operating MICs (`XNAS`), so adapters
  map segment MICs to their operating MIC using the ISO 10383 list.
- **TASE prices are quoted in agorot** (ILA, hundredths of a shekel) by many sources, and in
  shekels (ILS) by others. Adapters normalize every price to major currency units (ILS) and
  set `currency_code`; nothing downstream divides by 100. Measured on 2026-12-03: Yahoo
  reports `TEVA.TA` as `ILA` 13010 (ILS 130.10); Twelve Data's search reports TASE shares as
  `ILA` while its TASE instrument list reports `ILS` for the same exchange. **Currency labels
  from vendors are not trusted on their own**: each adapter states the unit it has verified
  per endpoint.
- Market caps carry the same trap: Finnhub's company profile for Teva and Elbit (listed in
  Tel Aviv) labels the currency `USD` while the market-cap value is in **shekels** (it equals
  shares outstanding times the Tel Aviv price in ILS, not the New York price in USD).
- Market caps are converted to USD with a daily exchange rate for treemap sizing only;
  prices are always displayed in their own currency.
