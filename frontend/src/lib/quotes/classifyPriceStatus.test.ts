import { describe, expect, it } from 'vitest';
import { buildQuote } from '#lib/testing/fixtures.ts';
import {
	choosePriceStatusCue,
	classifyPriceStatus,
	measurePriceAgeSeconds,
	STALE_AFTER_SECONDS_IN_EXTENDED_HOURS,
	STALE_AFTER_SECONDS_IN_REGULAR_SESSION
} from './classifyPriceStatus';

const NOW = Date.parse('2026-12-04T16:00:00Z');
const EXTENDED_SESSIONS = ['pre_market', 'post_market', 'overnight'] as const;

function pricedSecondsAgo(seconds: number): string {
	return new Date(NOW - seconds * 1000).toISOString();
}

describe('classifyPriceStatus', () => {
	it('calls a fresh real-time regular-session price live', () => {
		expect(classifyPriceStatus(buildQuote({ priced_at: pricedSecondsAgo(3) }), NOW)).toEqual({
			kind: 'live'
		});
	});

	it('calls a real-time price stale once it is older than the regular-session allowance', () => {
		const justInside = buildQuote({
			priced_at: pricedSecondsAgo(STALE_AFTER_SECONDS_IN_REGULAR_SESSION)
		});
		const justOutside = buildQuote({
			priced_at: pricedSecondsAgo(STALE_AFTER_SECONDS_IN_REGULAR_SESSION + 1)
		});
		expect(classifyPriceStatus(justInside, NOW).kind).toBe('live');
		expect(classifyPriceStatus(justOutside, NOW)).toEqual({
			kind: 'stale',
			ageSeconds: STALE_AFTER_SECONDS_IN_REGULAR_SESSION + 1,
			delayMinutes: 0
		});
	});

	it('allows thin extended-hours trading a longer quiet spell before calling it stale', () => {
		for (const session of EXTENDED_SESSIONS) {
			const traded = { session, change_window: 'since_regular_close' as const };
			const twentyMinutesOld = buildQuote({ ...traded, priced_at: pricedSecondsAgo(20 * 60) });
			const tooOld = buildQuote({
				...traded,
				priced_at: pricedSecondsAgo(STALE_AFTER_SECONDS_IN_EXTENDED_HOURS + 60)
			});
			expect(classifyPriceStatus(twentyMinutesOld, NOW).kind).toBe('live');
			expect(classifyPriceStatus(tooOld, NOW).kind).toBe('stale');
		}
	});

	it('calls an extended-hours quote with no trade since the close by that name, never stale', () => {
		for (const session of EXTENDED_SESSIONS) {
			// Priced at the close, hours ago: the price is the close by design.
			const untraded = buildQuote({
				session,
				change_window: 'regular_session',
				priced_at: pricedSecondsAgo(15 * 3600)
			});
			expect(classifyPriceStatus(untraded, NOW)).toEqual({
				kind: 'no_trade_since_close',
				delayMinutes: 0
			});
		}
	});

	it('keeps a delayed source visible on a quote with no trade since the close', () => {
		const untradedFromDelayedSource = buildQuote({
			session: 'post_market',
			change_window: 'regular_session',
			freshness: 'delayed',
			delay_minutes: 15,
			priced_at: pricedSecondsAgo(3600)
		});
		const status = classifyPriceStatus(untradedFromDelayedSource, NOW);
		expect(status).toEqual({ kind: 'no_trade_since_close', delayMinutes: 15 });
		expect(choosePriceStatusCue(status)).toBe('corner_mark');
	});

	it('still calls a quiet regular-session price stale: the exemption is for extended hours only', () => {
		const quietRegularSession = buildQuote({
			session: 'regular',
			change_window: 'regular_session',
			priced_at: pricedSecondsAgo(STALE_AFTER_SECONDS_IN_REGULAR_SESSION + 60)
		});
		expect(classifyPriceStatus(quietRegularSession, NOW).kind).toBe('stale');
	});

	it('names an end-of-day source as such even with no trade since the close', () => {
		const endOfDayAfterHours = buildQuote({
			session: 'post_market',
			change_window: 'regular_session',
			freshness: 'end_of_day',
			priced_at: pricedSecondsAgo(3600)
		});
		expect(classifyPriceStatus(endOfDayAfterHours, NOW)).toEqual({ kind: 'end_of_day' });
	});

	it('tells delayed by design apart from stale: the allowance starts after the designed delay', () => {
		const delayedQuote = { freshness: 'delayed' as const, delay_minutes: 15 };
		expect(
			classifyPriceStatus(
				buildQuote({ ...delayedQuote, priced_at: pricedSecondsAgo(15 * 60) }),
				NOW
			)
		).toEqual({ kind: 'delayed', delayMinutes: 15 });
		expect(
			classifyPriceStatus(
				buildQuote({
					...delayedQuote,
					priced_at: pricedSecondsAgo(15 * 60 + STALE_AFTER_SECONDS_IN_REGULAR_SESSION + 30)
				}),
				NOW
			).kind
		).toBe('stale');
	});

	it('calls a closed market closed however old its price, never stale', () => {
		const lastClose = buildQuote({ session: 'closed', priced_at: pricedSecondsAgo(3 * 24 * 3600) });
		expect(classifyPriceStatus(lastClose, NOW)).toEqual({ kind: 'market_closed' });
	});

	it('labels end-of-day sources as such during trading hours', () => {
		const endOfDay = buildQuote({
			freshness: 'end_of_day',
			priced_at: pricedSecondsAgo(20 * 3600)
		});
		expect(classifyPriceStatus(endOfDay, NOW)).toEqual({ kind: 'end_of_day' });
	});

	it('treats a price stamped slightly in the future (clock skew) as brand new', () => {
		expect(measurePriceAgeSeconds({ priced_at: pricedSecondsAgo(-30) }, NOW)).toBe(0);
	});
});

describe('choosePriceStatusCue', () => {
	it('draws no cue for no trade since the close from a real-time source', () => {
		// Like a closed market: the dimming and the session icon already say main hours are off.
		expect(choosePriceStatusCue({ kind: 'no_trade_since_close', delayMinutes: 0 })).toBeNull();
		expect(choosePriceStatusCue({ kind: 'stale', ageSeconds: 900, delayMinutes: 0 })).toBe(
			'dashed_edge'
		);
	});
});
