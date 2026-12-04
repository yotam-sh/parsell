import { describe, expect, it } from 'vitest';
import { buildQuote } from '#lib/testing/fixtures.ts';
import {
	classifyPriceStatus,
	measurePriceAgeSeconds,
	STALE_AFTER_SECONDS_IN_EXTENDED_HOURS,
	STALE_AFTER_SECONDS_IN_REGULAR_SESSION
} from './classifyPriceStatus';

const NOW = Date.parse('2026-12-04T16:00:00Z');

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
		for (const session of ['pre_market', 'post_market', 'overnight'] as const) {
			const twentyMinutesOld = buildQuote({ session, priced_at: pricedSecondsAgo(20 * 60) });
			const tooOld = buildQuote({
				session,
				priced_at: pricedSecondsAgo(STALE_AFTER_SECONDS_IN_EXTENDED_HOURS + 60)
			});
			expect(classifyPriceStatus(twentyMinutesOld, NOW).kind).toBe('live');
			expect(classifyPriceStatus(tooOld, NOW).kind).toBe('stale');
		}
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
