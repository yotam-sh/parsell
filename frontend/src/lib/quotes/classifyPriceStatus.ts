/**
 * What a tile says about how current its price is. Freshness (from the server) is how old a
 * price is *by design*; staleness (computed here, from `priced_at`) is whether it is older than
 * it should be *right now*. Users must be able to tell "delayed by design", "stale right now"
 * and "market closed" apart (docs/domain/market-sessions.md).
 *
 * During extended hours a quote whose `change_window` is `regular_session` has not traded since
 * the regular close: its price is that close by design, so it is "no trade since the close",
 * never stale, however old `priced_at` is. Thin after-hours trading is normal.
 */
import type { Quote, TradingSession } from '#lib/api/types.ts';

/**
 * Regular session: how long past its designed delay a price may go without changing before
 * it counts as stale. Liquid stocks trade many times a minute, so five quiet minutes signal a
 * provider problem or a halted stock. Generous enough for sources that refresh about once a
 * minute (expected free-tier cadence, ADR 0003), so normal polling never flags a tile.
 */
export const STALE_AFTER_SECONDS_IN_REGULAR_SESSION = 5 * 60;

/**
 * Pre-market, post-market and overnight: trading is thin, and many minutes without a trade
 * are normal, so the allowance is longer.
 */
export const STALE_AFTER_SECONDS_IN_EXTENDED_HOURS = 30 * 60;

/** How current a tile's price is, in the terms the UI shows. */
export type PriceStatus =
	| { kind: 'live' }
	| { kind: 'delayed'; delayMinutes: number }
	| { kind: 'end_of_day' }
	| { kind: 'stale'; ageSeconds: number; delayMinutes: number }
	| { kind: 'market_closed' }
	/**
	 * Extended hours, and the instrument has not traded since the regular close: the price is
	 * that close and the change is the last regular session's move. `delayMinutes` is the
	 * source's designed delay (a delayed source may not have reported a trade yet).
	 */
	| { kind: 'no_trade_since_close'; delayMinutes: number };

/** Seconds since the venue set the price; never negative (guards small clock differences). */
export function measurePriceAgeSeconds(
	quote: Pick<Quote, 'priced_at'>,
	nowMilliseconds: number
): number {
	return Math.max(0, (nowMilliseconds - Date.parse(quote.priced_at)) / 1000);
}

/** The staleness allowance for a trading session, in seconds past the designed delay. */
export function staleAllowanceSecondsFor(session: Exclude<TradingSession, 'closed'>): number {
	return session === 'regular'
		? STALE_AFTER_SECONDS_IN_REGULAR_SESSION
		: STALE_AFTER_SECONDS_IN_EXTENDED_HOURS;
}

/**
 * Classify a quote at a moment in time.
 *
 * - A closed market is `market_closed`: its price is the last close and cannot be stale.
 * - An end-of-day source is `end_of_day` whatever the session: old by design.
 * - In pre-market, post-market or overnight hours, a quote that still measures a regular
 *   session's move (`change_window` is `regular_session`) is `no_trade_since_close`: its
 *   price is the close by design, so it is never stale.
 * - Otherwise the price is `stale` when it is older than its designed delay plus the session's
 *   allowance; if not, it is `delayed` (delay greater than zero) or `live`.
 */
export function classifyPriceStatus(
	quote: Pick<Quote, 'session' | 'change_window' | 'freshness' | 'delay_minutes' | 'priced_at'>,
	nowMilliseconds: number
): PriceStatus {
	if (quote.session === 'closed') return { kind: 'market_closed' };
	if (quote.freshness === 'end_of_day') return { kind: 'end_of_day' };
	if (quote.session !== 'regular' && quote.change_window === 'regular_session') {
		return { kind: 'no_trade_since_close', delayMinutes: quote.delay_minutes };
	}
	const ageSeconds = measurePriceAgeSeconds(quote, nowMilliseconds);
	const designedDelaySeconds = quote.delay_minutes * 60;
	if (ageSeconds > designedDelaySeconds + staleAllowanceSecondsFor(quote.session)) {
		return { kind: 'stale', ageSeconds, delayMinutes: quote.delay_minutes };
	}
	if (quote.freshness === 'delayed') return { kind: 'delayed', delayMinutes: quote.delay_minutes };
	return { kind: 'live' };
}

/**
 * How a tile marks its status whatever its size (ADR 0008): a dashed inner edge for a stale
 * price, a corner mark for one that is old by design (delayed or end of day). `null` for a live
 * price, and for a closed market, which the dimmed fill already shows.
 *
 * "No trade since the close" gets no cue of its own: like a closed market, the tile shows the
 * last regular session's move under the session's dimming and icon (ADR 0008 amendment of
 * 2026-12-04), and the details card and accessible name say there was no trade. A delayed
 * source still gets its corner mark, because its delay is still the reason a trade may be
 * missing.
 */
export type PriceStatusCue = 'dashed_edge' | 'corner_mark';

/** The status cue a tile draws for `status`, or `null` when it needs none. */
export function choosePriceStatusCue(status: PriceStatus): PriceStatusCue | null {
	switch (status.kind) {
		case 'stale':
			return 'dashed_edge';
		case 'delayed':
		case 'end_of_day':
			return 'corner_mark';
		case 'no_trade_since_close':
			return status.delayMinutes > 0 ? 'corner_mark' : null;
		default:
			return null;
	}
}
