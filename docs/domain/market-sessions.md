# Market sessions and data freshness

Last updated: 2026-12-04. Owner of this document: market-data engineer.

This note defines how Parsell models *when* a price was set and *how fresh* it is. Every
quote shown in the UI carries both ([ADR 0003](../decisions/0003-market-data-provider-adapters.md)).

## Sessions

`TradingSession` has five values: `PRE_MARKET`, `REGULAR`, `POST_MARKET`, `OVERNIGHT`, `CLOSED`.

Each instrument's session is determined by its **own** exchange's calendar, so one board can
show tiles in different sessions at the same moment.

### United States (NYSE `XNYS`, Nasdaq `XNAS`, NYSE Arca `ARCX`, and others), New York time

| Session | Hours (America/New_York) | Notes |
|---|---|---|
| Overnight | 20:00 to 04:00, starting Sunday to Thursday evenings | Traded on Blue Ocean ATS (BOATS). A session that starts on the evening of day D belongs to trading day D+1. |
| Pre-market | 04:00 to 09:30 | |
| Regular | 09:30 to 16:00 | Early close at 13:00 on some days (for example the day after Thanksgiving, Christmas Eve) |
| Post-market | 16:00 to 20:00 | |
| Closed | Weekends from Friday 20:00 to Sunday 20:00, and exchange holidays | |

Exchanges have announced longer trading days (Nasdaq and NYSE Arca plans toward near-24-hour
trading). Whether any of these are live is to be verified in milestone M1. The calendar is
therefore **data-driven**: sessions and holidays are configuration plus a maintained calendar
library, never constants scattered through code.

### Tel Aviv Stock Exchange (`XTAE`), Israel time

Since **5 January 2026** TASE trades **Monday to Friday** (previously Sunday to Thursday).
Calendars or libraries that still assume Sunday to Thursday are wrong.

| Day | Opening auction | Continuous trading | Closing auction | Source |
|---|---|---|---|---|
| Monday to Thursday | about 09:59 | to about 17:14 | about 17:24 | [TASE hours](https://www.tase.co.il/en/content/knowledge_center/trading_vacation_schedule) |
| Friday | about 09:59 | to about 13:34 | about 13:44, trading ends 13:50 | same |

Exact phase times differ slightly between stock groups and change with exchange notices; the
calendar takes them from the source, not from this table. Parsell treats the whole span from
the opening auction to the end of the closing auction as `REGULAR`. TASE has no retail
pre-market or post-market session for Parsell's purposes. Jewish holidays close the exchange.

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

**Definition (accepted 2026-12-03):** while a session is trading, the baseline is the **most
recent completed regular-session close** before the latest price. While the instrument's
market is closed, the tile shows the **last regular session's move**.

| When | Latest price from | Baseline | What the color shows | Presentation ([ADR 0008](../decisions/0008-treemap-sizing-and-color.md)) |
|---|---|---|---|---|
| Regular session, day D | Regular | Close of D-1 | The day's move, as on finviz | Full strength |
| Post-market, day D | Post-market | Close of D | The after-hours reaction only (earnings releases stand out) | Dimmed, sunset icon |
| Overnight, evening of D | Overnight | Close of D | Continues the after-hours move | Dimmed, moon icon |
| Pre-market, day D+1 | Pre-market | Close of D | The move since yesterday's close | Dimmed, sunrise icon |
| Closed (weekend, holiday) | Last regular close | The close before it | The last regular session's move | Dimmed, no icon |

Why this definition: extended-hours sessions are where earnings and news reactions happen,
and they are invisible if the after-hours move is blended into the day's move. Dimming every
non-regular state makes it obvious that main hours are off, and the icon says which session
the price comes from. When nothing trades, the most meaningful summary is how the last
regular session ended. The day's regular-session change is always available in the tooltip.

TASE has no extended sessions, so its tiles are either full strength (regular session) or
dimmed without an icon (closed), and its baseline is the previous trading day's close. On a
mixed board during US regular hours (evening in Israel), TASE tiles are dimmed while US tiles
are at full strength, which is exactly the situation the dimming exists to communicate.

## Identifiers and currencies

- Instruments are identified as `MIC:TICKER`, for example `XNAS:AAPL`, `XNYS:IBM`,
  `XTAE:TEVA`. Adapters translate vendor formats (`TEVA.TA`, `TEVA:TASE`) at the boundary.
- **TASE prices are quoted in agorot** (ILA, hundredths of a shekel) by many sources, and in
  shekels (ILS) by others. Adapters normalize every price to major currency units (ILS) and
  set `currency_code`; nothing downstream divides by 100.
- Market caps are converted to USD with a daily exchange rate for treemap sizing only;
  prices are always displayed in their own currency.
