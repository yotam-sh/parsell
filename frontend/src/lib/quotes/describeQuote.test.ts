import { describe, expect, it } from 'vitest';
import { buildProfile, buildQuote } from '#lib/testing/fixtures.ts';
import {
	buildTileAccessibleLabel,
	describeChangeBaseline,
	describePriceStatus,
	describePriceStatusBadge,
	describeSessionIcon,
	formatChangePercent,
	formatMarketCapUsd,
	formatPrice,
	formatPriceAge,
	tickerOf
} from './describeQuote';
import { describeMarketShortName, summarizeMarketSessions } from './summarizeMarketSessions';

describe('number formatting', () => {
	it('signs changes with a plus or a typographic minus, two decimals', () => {
		expect(formatChangePercent(1.234)).toBe('+1.23%');
		expect(formatChangePercent(-0.456)).toBe('−0.46%');
		expect(formatChangePercent(0.001)).toBe('0.00%');
	});

	it('formats prices in their own currency', () => {
		expect(formatPrice(285.2, 'USD')).toBe('$285.20');
		expect(formatPrice(78.5, 'ILS')).toBe('₪78.50');
	});

	it('formats market caps compactly', () => {
		expect(formatMarketCapUsd(4.1e12)).toBe('$4.10T');
		expect(formatMarketCapUsd(2.6e10)).toBe('$26.0B');
		expect(formatMarketCapUsd(8.5e8)).toBe('$850M');
	});

	it('describes price ages in words', () => {
		expect(formatPriceAge(2)).toBe('just now');
		expect(formatPriceAge(42)).toBe('42 s ago');
		expect(formatPriceAge(4 * 60 + 10)).toBe('4 min ago');
		expect(formatPriceAge(3 * 3600)).toBe('3 h ago');
		expect(formatPriceAge(3 * 86400)).toBe('3 days ago');
	});
});

describe('status and session wording', () => {
	it('gives badges only to prices that are not plainly live', () => {
		expect(describePriceStatusBadge({ kind: 'live' })).toBeNull();
		expect(describePriceStatusBadge({ kind: 'market_closed' })).toBeNull();
		expect(describePriceStatusBadge({ kind: 'delayed', delayMinutes: 15 })).toBe('Delayed 15m');
		expect(describePriceStatusBadge({ kind: 'end_of_day' })).toBe('End of day');
		expect(describePriceStatusBadge({ kind: 'stale', ageSeconds: 900, delayMinutes: 0 })).toBe(
			'Stale'
		);
	});

	it('says when there has been no trade since the close, without calling it stale', () => {
		const untraded = { kind: 'no_trade_since_close', delayMinutes: 0 } as const;
		expect(describePriceStatus(untraded)).toBe('No trade since the close');
		expect(describePriceStatusBadge(untraded)).toBeNull();
		const untradedFromDelayedSource = { kind: 'no_trade_since_close', delayMinutes: 15 } as const;
		expect(describePriceStatus(untradedFromDelayedSource)).toBe(
			'No trade since the close (source delays 15 min)'
		);
		expect(describePriceStatusBadge(untradedFromDelayedSource)).toBe('Delayed 15m');
	});

	it('says how stale a stale price is', () => {
		expect(describePriceStatus({ kind: 'stale', ageSeconds: 12 * 60, delayMinutes: 0 })).toBe(
			'Stale: no new price for 12 min'
		);
		expect(describePriceStatus({ kind: 'stale', ageSeconds: 46 * 60, delayMinutes: 15 })).toBe(
			'Stale: no new price for 46 min (source delays 15 min)'
		);
	});

	it('names an icon for each extended-hours session only', () => {
		expect(describeSessionIcon('post_market')).toBe('After-hours price');
		expect(describeSessionIcon('pre_market')).toBe('Pre-market price');
		expect(describeSessionIcon('overnight')).toBe('Overnight price');
		expect(describeSessionIcon('regular')).toBeNull();
		expect(describeSessionIcon('closed')).toBeNull();
	});

	it('builds a tile label a screen reader can speak', () => {
		const label = buildTileAccessibleLabel(
			buildProfile({ instrument_id: 'XTAE:TEVA', name: 'Teva Pharmaceutical Industries' }),
			buildQuote({
				instrument_id: 'XTAE:TEVA',
				last_price: 78.5,
				currency_code: 'ILS',
				change_percent: -1.35,
				session: 'regular',
				freshness: 'delayed',
				delay_minutes: 15
			}),
			{ kind: 'delayed', delayMinutes: 15 }
		);
		expect(label).toBe(
			'TEVA, Teva Pharmaceutical Industries, down 1.35 percent since the previous close, ₪78.50, regular session, delayed 15 min by its source.'
		);
	});

	it('names a tile with no trade since the close by its last session and its status', () => {
		const label = buildTileAccessibleLabel(
			buildProfile({ instrument_id: 'XNAS:AVGO', name: 'Broadcom Inc.' }),
			buildQuote({
				instrument_id: 'XNAS:AVGO',
				last_price: 341.2,
				change_percent: -1.85,
				change_window: 'regular_session',
				session: 'post_market'
			}),
			{ kind: 'no_trade_since_close', delayMinutes: 0 }
		);
		expect(label).toBe(
			'AVGO, Broadcom Inc., down 1.85 percent in the last regular session, $341.20, after hours, no trade since the close.'
		);
	});

	it('takes the ticker from an instrument id', () => {
		expect(tickerOf('XNYS:BRK.B')).toBe('BRK.B');
	});

	it('contains no em dashes in any UI wording (ADR 0010)', () => {
		const wording = [
			describePriceStatus({ kind: 'live' }),
			describePriceStatus({ kind: 'market_closed' }),
			describePriceStatus({ kind: 'end_of_day' }),
			describePriceStatus({ kind: 'delayed', delayMinutes: 15 }),
			describePriceStatus({ kind: 'no_trade_since_close', delayMinutes: 15 }),
			describeChangeBaseline({ change_window: 'since_regular_close', session: 'overnight' })
		].join(' ');
		expect(wording).not.toContain('—');
	});
});

describe('describeChangeBaseline', () => {
	it("words the day's move in the regular session", () => {
		expect(describeChangeBaseline({ change_window: 'regular_session', session: 'regular' })).toBe(
			'since the previous close'
		);
	});

	it("words the last regular session's move in every other session", () => {
		// Closed, or extended hours before the first trade since the close.
		for (const session of ['closed', 'pre_market', 'post_market', 'overnight'] as const) {
			expect(describeChangeBaseline({ change_window: 'regular_session', session })).toBe(
				'in the last regular session'
			);
		}
	});

	it('words the move since the last regular close once an extended-hours trade arrives', () => {
		for (const session of ['pre_market', 'post_market', 'overnight'] as const) {
			expect(describeChangeBaseline({ change_window: 'since_regular_close', session })).toBe(
				'since the last regular close'
			);
		}
	});
});

describe('summarizeMarketSessions', () => {
	it('gives each exchange its session and merges exchanges in the same session', () => {
		expect(
			summarizeMarketSessions([
				{ exchangeName: 'Nasdaq', session: 'regular' },
				{ exchangeName: 'Tel Aviv Stock Exchange', session: 'closed' },
				{ exchangeName: 'New York Stock Exchange', session: 'regular' },
				{ exchangeName: 'Nasdaq', session: undefined }
			])
		).toEqual([
			{
				exchangeNames: ['Nasdaq', 'New York Stock Exchange'],
				marketNames: ['Nasdaq', 'New York Stock Exchange'],
				session: 'regular'
			},
			{
				exchangeNames: ['Tel Aviv Stock Exchange'],
				marketNames: ['Tel Aviv Stock Exchange'],
				session: 'closed'
			}
		]);
	});

	it('names markets briefly for narrow screens: US exchanges merge into one "US"', () => {
		expect(
			summarizeMarketSessions([
				{ exchangeName: 'Nasdaq', session: 'regular', instrumentId: 'XNAS:AAPL' },
				{ exchangeName: 'New York Stock Exchange', session: 'regular', instrumentId: 'XNYS:JPM' },
				{ exchangeName: 'NYSE Arca', session: 'regular', instrumentId: 'ARCX:SPY' },
				{ exchangeName: 'Tel Aviv Stock Exchange', session: 'closed', instrumentId: 'XTAE:TEVA' }
			]).map((item) => item.marketNames)
		).toEqual([['US'], ['Tel Aviv']]);
	});

	it('falls back to the exchange name for a market without a short name', () => {
		expect(describeMarketShortName('XLON:VOD', 'London Stock Exchange')).toBe(
			'London Stock Exchange'
		);
		expect(describeMarketShortName(undefined, 'Nasdaq')).toBe('Nasdaq');
	});
});
