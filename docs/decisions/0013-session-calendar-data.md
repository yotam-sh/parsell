# 0013. Session calendar: our own data file for both markets, no calendar library

- Status: Accepted (owner sign-off 2026-12-05, including holding Tel Aviv 2028 back)
- Date: 2026-12-05
- Deciders: owner, lead, market-data engineer

## Context

`SessionCalendar` ([ADR 0003](0003-market-data-provider-adapters.md)) tells every quote which
session its market is in now ([market sessions](../domain/market-sessions.md)). It needs each
market's weekly hours, holidays and shortened days, kept current every year. Until now
market-sessions.md said these would come from "configuration plus a maintained calendar
library", while [ADR 0012](0012-free-tier-source-matrix.md) already decided that TASE's
calendar is "TASE's own published hours and holidays, kept in configuration". This record
settles the US side and the mechanism for both markets.

Parsell's session model is its own and goes beyond what any calendar library provides. US
overnight runs 20:00 to 04:00 and belongs to the next trading day. On an early close, regular
hours end at 13:00 and the late session at 17:00. TASE's regular session runs from the 09:59
opening auction to the end of the closing auction (17:25 Monday to Thursday, 13:45 Friday,
14:25 on interim days of Passover and Sukkot). TASE has traded Monday to Friday from the
week of 4 January 2026; the first session was Monday 5 January.

Facts gathered on 2026-12-05 (measured unless marked otherwise):

1. **`exchange_calendars` 4.13.4** (Apache-2.0) is a pure-Python wheel that requires numpy,
   pandas, pyluach, python-dateutil, toolz, tzdata and korean_lunar_calendar. Installed into a
   clean Python 3.14 environment on Windows it takes **86 MB**: pandas 3.1.2 40 MB, numpy 2.5.5
   42 MB including its bundled libraries, tzdata 1.7 MB, exchange_calendars itself 0.9 MB.
   numpy and pandas publish cp314 wheels (measured on Windows; Linux wheels assumed, not
   checked).
2. **Its US data is right.** XNYS for 2026 to 2028 lists exactly the 29 holidays and 5 early
   closes on [NYSE's holidays page](https://www.nyse.com/markets/hours-calendars).
3. **Its Tel Aviv data is wrong for Parsell.** XTAE treats Sunday 4 January 2026 as a trading
   day, although TASE says "As of January 4th, 2026, the trading on TASE takes place Monday to
   Friday". It misses Knesset Election Day, 27 October 2026, which TASE's 2026 table closes.
   Its closes are 17:15 Monday to Thursday (end of continuous trading), 13:50 on Friday (end
   of trading at last price) and 15:40 on Sunday in 2025 (pre-closing). That is three
   different phase conventions, none of them the end of the closing auction that Parsell
   uses. Its data ends on 31 December 2027. On every other 2026 and 2027 closure it agrees
   with TASE's table.
4. **No library models the US overnight rule**, so a library would still need Parsell's own
   layer on top.
5. **Publication horizon.** NYSE's page lists 2026 to 2028.
   [TASE's schedule page](https://www.tase.co.il/en/content/knowledge_center/trading_vacation_schedule)
   lists 2025 to 2028, but its 2028 table leaves Friday 14 April 2028 open. Sunday 16 April
   2028 is the eve of Passover II, and TASE's own note says "On a Friday before a Sunday that
   is a holiday eve or a public holiday, no trading will take place".
6. **TASE does not shorten holiday eves; it closes on them.** The only shortened TASE days are
   the interim days of Passover and Sukkot, which close at 14:25, except on Fridays (TASE's
   example: Friday 3 April 2026 keeps Friday hours). Before 2026 TASE also traded on Sundays,
   closing at 15:50: TASE's support page gives "Sunday: 09:25-15:50", and
   [FESE's 2025 hours](https://www.fese.eu/app/uploads/2024/07/trading-hours-2025-1.pdf) give
   the Sunday closing auction as 15:49 to 15:50.
7. **Windows has no system time zone database.** `zoneinfo.TZPATH` is empty and
   `ZoneInfo("America/New_York")` raises without the `tzdata` package (under 2 MB installed,
   Apache-2.0).

## Options considered

### Option A: `exchange_calendars` for both markets
Maintained by a community, covers about 50 exchanges, and computes Hebrew-calendar holidays
for XTAE. But it adds 86 MB of numpy and pandas to an image that otherwise needs neither
([ADR 0009](0009-deployment-truenas-cloudflare.md) runs on a home server). Its Tel Aviv
calendar is wrong for 2026 in two ways and uses different session ends, so Parsell would
override most of it. The overnight rule would still be Parsell's own code. And a library
upgrade can change answers without any change in this repository. Rejected.

### Option B: `exchange_calendars` for the US, our own file for Tel Aviv
The US data is right (fact 2), but 86 MB buys about 30 dates a year. It also leaves two
mechanisms to understand and test. Rejected.

### Option C: TASE Data Hub "Trading and Vacation Schedules" product for Tel Aviv
This product is free for internal use once registered (per the
[research](../research/2026-12-free-source-evaluation.md); its contents were not examined
here). It would automate the TASE update. But it needs registration and an API client, the
Data Hub API is reportedly reachable only from Israel, and the data changes once a year. Not
chosen now; it may later feed the yearly update.

### Option D: our own data file for both markets
A TOML file in the package records the hours per weekday, the holidays and the shortened
days. Each entry names a source with its URL and the date it was checked. Pydantic validates
the file when it is loaded. This adds no dependency beyond `tzdata`, uses one mechanism for
both markets, models exactly Parsell's sessions, and leaves an audit trail where every change
is a reviewed commit. The costs: a yearly manual update of about 30 lines per market, a risk
of typing a date wrong, and unscheduled closures that must be entered by hand. A library has
the same lag on unscheduled closures: it needs a release.

## Decision

**Option D.** The lead leaned towards it, and facts 1 to 4 confirm it. The heavy dependency
buys little, the one calendar that would save the most effort (Tel Aviv) is the one the
library gets wrong, and the overnight rule needs Parsell's own code either way.

- **Data:** `backend/src/parsell/market_data/session_calendar.toml`, with its schema and checks
  in `session_calendar_data.py`. Data covers the weekly hours per weekday with effective dates
  (so the January 2026 switch is two schedules, not code), named day hours (full day, early
  close, interim holiday), holidays, shortened days, each market's MICs and coverage window,
  and the sources. Code covers the session model (spans per trading day, the overnight span
  belonging to the next day) and the lookups, in `session_calendar.py`.
- **Checks at load** refuse a source or day-hours name that does not exist, a source nothing
  refers to, overlapping or zero-length sessions, `CLOSED` listed as a session, a date listed
  twice or outside the coverage, a holiday on a weekday that never trades (the usual typo),
  a MIC in two markets, an unknown time zone, and unknown keys. They also refuse coverage
  that ends on any day but 31 December, and a whole covered year without a single holiday:
  every market closes on several weekdays a year, so such a year was never entered. This
  catches the likeliest slip in the yearly update, moving `covered_through` without adding
  the year's dates, which would otherwise label every holiday of that year a trading day.
- **A session boundary inside a daylight-saving transition** (a wall-clock time that is
  skipped or occurs twice) raises `SessionCalendarError` rather than silently picking one
  reading; a test resolves every covered day of the bundled data to prove none does.
- **Coverage today:** US 1 January 2026 to 31 December 2028. Tel Aviv 1 November 2025
  (so the January 2026 switch can be tested) to 31 December 2027. 2028 is held back until
  TASE resolves 14 April 2028 (fact 5); ask TASE, or wait for a corrected table.
- **US MICs:** `XNYS`, `XNAS`, `ARCX`, `XASE`, `BATS`, `IEXG`, `TXSE`. These are the exchange
  listings Finnhub's US symbol list reported on 2026-12-03, checked against ISO 10383 on
  2026-12-05: `XNYS`, `XNAS`, `TXSE` and `IEXG` are operating MICs, `ARCX` and `XASE` are
  segments of `XNYS`, and `BATS` is a segment of `XCBO`. `OOTC` (FINRA's "Other OTC", 17,616 of
  Finnhub's 31,159 rows) is left out on purpose. OTC securities are not NMS securities, so
  neither BOATS nor NYSE Arca trades them overnight, and they would need their own schedule.
  An unknown MIC raises `UnknownMarketError`; it is never treated as US by default.

### Past the end of the data: refuse, loudly and early

The calendar never guesses. A question whose answer depends on a day outside a market's
coverage raises `CalendarCoverageError`. The US overnight that could start at 20:00 on the
last covered day already depends on the next year. Falling back to weekday hours was
rejected: on a holiday it would show tiles at full strength in a "regular session" with
stale prices. That is the mislabelling Parsell's honesty rule exists to prevent, and it
would go unnoticed for days.

Three guard rails keep the data from running out:

1. **A weekly reminder:** `parsell check-calendar-coverage` exits with 1 once fewer than
   60 days of data remain for any market (`CALENDAR_UPDATE_LEAD_TIME`); with today's data,
   from 2 November 2027, for Tel Aviv. The `Calendar coverage` GitHub Actions workflow runs it
   every Monday, and GitHub emails the owner when a scheduled run fails, whether or not
   anyone is opening pull requests. It is deliberately **not** part of the test suite: a
   suite that reads today's date would make every old commit fail its own tests from that
   day (breaking bisecting and rebuilding a known-good tag to roll back), and would block
   unrelated fixes while a year is rightly held back, as 2028 is for Tel Aviv. The `main`
   branch is not protected today, so a failing check in a pull request would not block a
   merge anyway. GitHub disables schedules in public repositories after 60 days without
   activity, so this is a reminder, not the guard that protects the running service.
2. **Live mode (M2, to build):** call `markets_needing_calendar_update(today)` at startup
   **and once a day while running**, because a long-running container may not restart for
   months. Log an error naming the markets while fewer than 60 days remain. Refuse to start
   live mode once a market's data has ended. This is the same principle as
   `PARSELL_DATA_MODE` having no default: stop rather than serve something wrong.
3. **The yearly update procedure** below, in November each year.

How the quote service handles `CalendarCoverageError` while running is M2's design. The
calendar's contract is only that it raises.

### Yearly update procedure

1. **When:** each November, or as soon as the weekly coverage check fails, whichever comes
   first.
   Unscheduled closures (an election day, a day of national mourning, an emergency) are
   entered as soon as the exchange announces them, outside the yearly cycle.
2. **Read the sources:** NYSE's [holidays page](https://www.nyse.com/markets/hours-calendars)
   and [extended-hours FAQ](https://www.nyse.com/publicdocs/nyse/NYSE_Extended_Hours_Trading_FAQ.pdf)
   (hours, early closes, late-session closes), the
   [Blue Ocean FAQ](https://blueocean-tech.io/faq/) (overnight hours), and TASE's
   [trading and vacation schedule](https://www.tase.co.il/en/content/knowledge_center/trading_vacation_schedule)
   (hours tables, the new year's vacation table, and the interim days named in the note
   above it).
3. **Add a source entry** with today's `checked_on`. Keep the old ones, because they back the
   older entries.
4. **Add the new year's holidays and shortened days.** For Tel Aviv:
   - Leave out rows on Sundays: since 2026 they concern settlement only.
   - Holiday eves are closed, not shortened.
   - A Friday marked `*` (before a holiday-eve or holiday Sunday) is a holiday.
   - Interim days of Passover and Sukkot get `interim_holiday` hours, except Fridays.
   - If the table contradicts TASE's own rules (as 2028 does), ask TASE and hold that year
     back.
5. **Re-check entries already in the file** against the pages, for moved or added closures.
6. **If hours changed,** add a new weekly schedule with its `effective_from`. Never edit the
   old one, which still describes the past.
7. **Move `covered_through`** to the last day of the newly verified year. Loading refuses a
   whole covered year without holidays, so this step cannot stand in for step 4.
8. **Run the backend checks.** Add a boundary test for any new kind of day. Commit with the
   sources in the message body. Optionally cross-check the US dates against
   `exchange_calendars` in a throwaway environment, as was done on 2026-12-05.

### Licensing

The holiday dates and trading hours are facts that the exchanges publish on their public
websites. Parsell records the dates and times, not the documents, and links each source. No
exchange data product or API is used, so no data licence applies. TASE Data Hub's schedule
product (Option C) would bring an internal-use licence if adopted later. `tzdata` and
`exchange_calendars` are Apache-2.0, and only `tzdata` is used. The underlying IANA time zone
database is in the public domain.

## Consequences

- **Easier:** no numpy or pandas in the image, and one mechanism for every market. The
  overnight rule and the TASE switch are tested at their boundaries. Every date traces to a
  page and a day it was checked. Fixture scenarios use the same calendar, so fixture mode
  exercises it.
- **Harder:** someone must do the yearly update for two markets, and a mistyped date is
  possible. Validation catches structural mistakes and weekday typos, but not a valid wrong
  date; the boundary tests pin the dates tested today. Adding a market means writing its
  hours and holidays by hand.
- **Not modelled:** closures that apply to individual instruments, not the exchange. TASE does
  not trade foreign ETFs on 25 and 26 December, 1 January and Easter Monday, even when those
  are trading days. Trading halts are not modelled either. Such tiles show the market's
  session with a stale price.
- **We would know this is wrong if:**
  - a session label is wrong on a real day because the data was wrong, more than once a year;
  - the yearly update is repeatedly done late, only when the weekly check fails;
  - Parsell adds several more exchanges, so that keeping N calendars by hand costs more than a
    library. Then reconsider `exchange_calendars` for the markets whose data checks out
    against their exchange.
