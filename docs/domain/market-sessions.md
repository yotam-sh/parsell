# Market sessions and data freshness

Last updated: 2026-12-05. Owner of this document: market-data engineer.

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

### United States, New York time

Instruments listed on NYSE `XNYS`, Nasdaq `XNAS`, NYSE Arca `ARCX`, NYSE American `XASE`,
Cboe BZX `BATS`, IEX `IEXG` and the Texas Stock Exchange `TXSE` all follow this schedule. These
are the listing MICs in Finnhub's US symbol list; OTC securities (`OOTC`) are not covered, see
[the session calendar](#the-session-calendar).

| Session | Hours (America/New_York) | Notes |
|---|---|---|
| Overnight | 20:00 to 04:00, starting Sunday to Thursday evenings | Alternative trading systems (BOATS, reported by [Databento](https://databento.com/blog/us-equities-overnight-trading) to have had about 90% of overnight volume in early 2026, plus Bruce and MOON) trade 20:00 to 04:00. From **Sunday 6 December 2026** NYSE Arca also trades 21:00 to 04:00 (NYSE's FAQ), and Nasdaq reportedly does too (see below). A session that starts on the evening of day D belongs to trading day D+1 and runs only if D+1 is a trading day. |
| Pre-market | 04:00 to 09:30 | |
| Regular | 09:30 to 16:00 | Early close at 13:00 on some days (for example the day after Thanksgiving, Christmas Eve) |
| Post-market | 16:00 to 20:00 | On early-close days, 13:00 to 17:00 |
| Closed | Friday 20:00 to Sunday 20:00; the evening before a holiday (no overnight); holidays all day (no pre-market or post-market); after an early close, 17:00 until an overnight session starts at 20:00, if the next day trades | |

On an early-close day the regular session ends at 13:00 and the late session at 17:00: NYSE's
holidays page says the late sessions of NYSE Arca, NYSE American, NYSE National and NYSE
Texas "will close at 5:00 p.m.", and its FAQ lists Christmas Eve 2026 as "Late Session through
5:00 PM". In 2026 to 2028 every early close comes before a day without trading, so none of
them is followed by an overnight session.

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

The calendar is therefore **data-driven**: hours, holidays and shortened days live in one data
file, each entry with its source and the date it was checked, never as constants scattered
through code. No calendar library is used ([ADR 0013](../decisions/0013-session-calendar-data.md));
see [the session calendar](#the-session-calendar).

**One US schedule for every venue** (decided 2026-12-04): overnight runs 20:00 to 04:00, the
ATSs' hours. The exchanges' 20:00 to 21:00 pause does not end the session, because the ATSs
trade through it; labelling that hour `CLOSED` would flip every US tile's presentation twice
a night. Which venues a data source covers (ATSs, exchanges, or both) is a coverage property
of its adapter, visible through `priced_at` staleness, not a different session.

### Tel Aviv Stock Exchange (`XTAE`), Israel time

From the week of **4 January 2026** TASE trades **Monday to Friday** (previously Sunday to
Thursday); the first session was Monday 5 January. TASE's own page words it as "As of January
4th, 2026", that Sunday being the first day without trading. Calendars or libraries that still assume
Sunday to Thursday are wrong.

| Day | Pre-opening | Opening auction | Continuous trading | Closing auction | End of trading phase | Source |
|---|---|---|---|---|---|---|
| Monday to Thursday | 09:25 | 09:59 to 10:00 (group A), 10:15 (group B) | to 17:14 to 17:15 (pre-closing) | 17:24 to 17:25 | 17:30 | [TASE hours](https://www.tase.co.il/en/content/knowledge_center/trading_vacation_schedule), checked 2026-12-03 |
| Friday | 09:25 | same | to 13:34 to 13:35 | 13:44 to 13:45 | 13:50 | same |
| Interim days of Passover and Sukkot, except Fridays | 09:25 | same | to 14:14 to 14:15 | 14:24 to 14:25 | 14:30 | same, checked 2026-12-05 |
| Sunday, until 28 December 2025 | 09:25 | same | to 15:39 to 15:40 | 15:49 to 15:50 | | [FESE 2025 hours](https://www.fese.eu/app/uploads/2024/07/trading-hours-2025-1.pdf) and TASE's support page ("Sunday: 09:25-15:50"), checked 2026-12-05 |

Group A is the Tamar universe of shares plus share-market ETFs; group B is other shares and
convertibles. Phase starts are randomized within the stated ranges and can move with
volatility extensions; the calendar takes them from the source, not from this table. TASE's
"Trading and Vacation Schedules" API product is free (internal use) once registered with
TASE Data Hub ([research](../research/2026-12-free-source-evaluation.md)). Parsell treats the
whole span from the group A opening auction (09:59) to the end of the closing auction (17:25,
Friday 13:45) as `REGULAR` for every TASE instrument (decided 2026-12-04): group B shares
opening at 10:15 simply have no trade yet, which staleness shows, and the 17:25 to 17:30
end-of-trading phase is `CLOSED` because the closing price is already set. TASE has no
retail pre-market or post-market session for Parsell's purposes.

Jewish holidays, their eves, and some public days (Memorial Day, Independence Day, Knesset
election day) close the exchange. TASE does **not** shorten holiday eves; it closes on them.
It also closes on a Friday before a Sunday that is a holiday eve or a public holiday (for
example Friday 18 September 2026, before Yom Kippur Eve). The only shortened days are the
interim days of Passover and Sukkot, which close at 14:25; an interim day that falls on a
Friday keeps Friday hours. TASE's tables also list Sundays from 2026 on, but those rows concern
settlement only. TASE does not trade foreign ETFs on 25 and 26 December, 1 January and Easter
Monday, even on trading days. That rule applies to instruments, not to the exchange, and the
calendar does not model it.

## The session calendar

`SessionCalendar` (`backend/src/parsell/market_data/session_calendar.py`) implements the rules
above. Each trading day of a market has an ordered list of session spans in local time. The
US overnight span starts on the evening before the day it belongs to, so a day that does not
trade has no overnight session the evening before. Any instant outside every span is
`CLOSED`. Its public methods take a MIC and a timezone-aware instant, and return UTC:

| Method | Answers | Used for |
|---|---|---|
| `active_session_for` | The session the market is in at that instant | Labelling every quote's `session` |
| `most_recent_regular_close` | When the latest regular session that ended at or before the instant ended | The baseline rule's "traded since the most recent regular close?" |
| `next_session_change_after` | The next instant the session changes, and the new session | Re-labelling quotes at a boundary (for example 16:00 New York) without polling |
| `covered_through`, `markets_needing_calendar_update` | How far the data reaches | The weekly coverage check and live mode's startup and daily checks (below) |

An unknown MIC raises `UnknownMarketError`: it is never treated as US by default. `OOTC`
(FINRA's "Other OTC") is deliberately unknown, because OTC securities have no overnight
session and would need their own schedule.

**Data.** Hours per weekday, holidays and shortened days live in
`backend/src/parsell/market_data/session_calendar.toml`. Each entry names a source with its
URL and the date it was checked, and the file is validated when loaded. Coverage always
ends on a 31 December, and every whole covered year must list its holidays, so moving the end
date without entering the year's dates is refused.
[ADR 0013](../decisions/0013-session-calendar-data.md) explains why there is no calendar
library and lists the checks.

**Coverage, as of 2026-12-05:** US from 1 January 2026 to 31 December 2028 (NYSE publishes
three years ahead). Tel Aviv from 1 November 2025 (before the switch to Monday-to-Friday
trading) to 31 December 2027. TASE's 2028 table is published but leaves Friday 14 April 2028
open against its own Friday rule, so 2028 waits for TASE to resolve it.

**Past the end of the data the calendar refuses to answer.** It raises
`CalendarCoverageError` rather than guess, because falling back to weekday hours would label a
holiday as a regular session. `parsell check-calendar-coverage` fails once fewer than 60 days
of data remain for any market (from 2 November 2027 with today's data); a scheduled GitHub
Actions workflow runs it every Monday, and GitHub emails the owner when it fails. Live mode
is to run the same check at startup and daily while it runs (M2). The yearly update
procedure, done each November, is in ADR 0013.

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
Neither is an extended-hours quote whose `change_window` is `regular_session`: it has not
traded since the close, so its price is the close by design ([below](#change--and-its-baseline)).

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

| When | Latest price from | Baseline | What the color shows | `change_window` | Presentation ([ADR 0008](../decisions/0008-treemap-sizing-and-color.md)) |
|---|---|---|---|---|---|
| Regular session, day D | Regular | Close of D-1 | The day's move, as on finviz | `regular_session` | Full strength |
| Post-market, day D, after a post-market trade | Post-market | Close of D | The after-hours reaction only (earnings releases stand out) | `since_regular_close` | Dimmed, sunset icon |
| Overnight, evening of D, after an extended-hours trade | Overnight or post-market | Close of D | Continues the after-hours move | `since_regular_close` | Dimmed, moon icon |
| Pre-market, day D+1, after an extended-hours trade | Pre-market or earlier | Close of D | The move since yesterday's close | `since_regular_close` | Dimmed, sunrise icon |
| Any extended session, no trade since the close of D | The close of D | Close of D-1 | Day D's regular-session move | `regular_session` | Dimmed, that session's icon |
| Closed (weekend, holiday) | Last regular close | The close before it | The last regular session's move | `regular_session` | Dimmed, no icon |

Why this definition: extended-hours sessions are where earnings and news reactions happen,
and they are invisible if the after-hours move is blended into the day's move. Dimming every
non-regular state makes it obvious that main hours are off, and the icon says which session
the market is in now (the staleness marker shows when the price itself is older). When nothing trades, the most meaningful summary is how the last
regular session ended. The day's regular-session change is always available in the tooltip.

**In the quote.** `Quote.change_window` says which row applies, so the UI never infers it
from `session` alone:

- `regular_session`: `change_percent` is a regular session's move, the current one in the
  regular session and otherwise the most recent one; `baseline_close` is the close before
  that session. During extended hours this means **no trade since the close**: normal for
  thinly traded stocks, and not staleness, even though `priced_at` is as old as the close.
- `since_regular_close`: the move since the most recent regular close, from trades after
  it; `baseline_close` is that close. The model rejects it outside pre-market, post-market
  and overnight.

In both, `regular_session_change_percent` is the move of the current or most recent regular
session (for `regular_session`, the same move as `change_percent`).

**One implementation.** `quote_after_trade` in
`backend/src/parsell/market_data/change_baseline.py` applies the rule to one trade at a time.
The fixture gateway's simulated ticks use it, and M2's quote service is to run every live
trade through it. "Since the close" means strictly after `SessionCalendar.most_recent_regular_close`,
so the closing print at the close instant belongs to the regular session. The quote's session
is the market's session when the trade becomes known, so a 15-minute-delayed TASE trade from
17:20 arrives as a `closed` quote at 17:35, still measuring its regular session. Edge cases
are in the function's docstring and tested in `backend/tests/test_change_baseline.py`.

**Open for M2.** Entering a closed market after extended-hours trades (Friday 20:00 New York,
the evening before a holiday, 17:00 after an early close) returns a tile to the last regular
session's move, whose price is older than the after-hours trade the page already has; the
live protocol's never-older rule would drop that update. The next extended session (Sunday
20:00) should show the Friday trade again, which a quote alone does not remember. Both are
open questions in the [API contract](../api/contract.md#open-questions-for-m2).

TASE has no extended sessions, so its tiles are either full strength (regular session) or
dimmed without an icon (closed), and its baseline is the previous trading day's close. On a
mixed board during US regular hours (evening in Israel), TASE tiles are dimmed while US tiles
are at full strength, which is exactly the situation the dimming exists to communicate.

## Identifiers and currencies

- Instruments are identified as `MIC:TICKER`, for example `XNAS:AAPL`, `XNYS:IBM`,
  `XTAE:TEVA`. Adapters translate vendor formats (`TEVA.TA`, `TEVA:TASE`) at the boundary.
- Vendors may report a **segment MIC** for a market tier: Twelve Data returns `XNGS` (Nasdaq
  Global Select) for Apple. Parsell uses the listing exchange's MIC (`XNAS`), so adapters map
  tier MICs such as `XNGS`, `XNMS` and `XNCM` to `XNAS` using the ISO 10383 list. Note that
  ISO 10383 also classifies `ARCX` and `XASE` as segments of `XNYS`, and `BATS` as a segment of
  `XCBO` (checked 2026-12-05). Finnhub's list and Parsell's identifiers keep them, because each
  is a separate listing exchange. Earlier notes call all of Finnhub's MICs "operating MICs",
  which ISO 10383 does not support; [ADR 0012's amendment](../decisions/0012-free-tier-source-matrix.md#amendment-2026-12-05-mic-wording)
  corrects it there. The exact mapping rule is settled with the M2 search
  adapter.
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
