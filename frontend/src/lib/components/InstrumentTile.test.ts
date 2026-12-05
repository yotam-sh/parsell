import { render, screen } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import type { Quote } from '#lib/api/types.ts';
import {
	InstrumentQuoteCell,
	InstrumentQuoteStore
} from '#lib/live/instrumentQuoteStore.svelte.ts';
import { PriceClock } from '#lib/live/priceClock.svelte.ts';
import { buildProfile, buildQuote } from '#lib/testing/fixtures.ts';
import InstrumentTile from './InstrumentTile.svelte';
import type { TileInteractions } from './tileInteractions';

const NOW_MILLISECONDS = Date.parse('2026-12-04T15:00:00Z');
const minutesAgo = (minutes: number) => new Date(NOW_MILLISECONDS - minutes * 60_000).toISOString();

const profile = buildProfile({
	instrument_id: 'XTAE:ESLT',
	name: 'Elbit Systems',
	sector: 'Industrials'
});

/** One quote per status a tile can show; the expected cue and accessible-name phrase. */
const STATUS_CASES: {
	status: string;
	quote: Partial<Quote>;
	cue: 'dashed_edge' | 'corner_mark' | null;
	spokenStatus: RegExp;
}[] = [
	{
		status: 'live',
		quote: { priced_at: minutesAgo(0.2) },
		cue: null,
		spokenStatus: /regular session, live price\.$/
	},
	{
		status: 'delayed',
		quote: { freshness: 'delayed', delay_minutes: 15, priced_at: minutesAgo(15) },
		cue: 'corner_mark',
		spokenStatus: /regular session, delayed 15 min by its source\.$/
	},
	{
		status: 'end of day',
		quote: { freshness: 'end_of_day', priced_at: minutesAgo(60 * 6) },
		cue: 'corner_mark',
		spokenStatus: /regular session, end-of-day price only\.$/
	},
	{
		status: 'stale',
		quote: { priced_at: minutesAgo(20) },
		cue: 'dashed_edge',
		spokenStatus: /regular session, stale: no new price for 20 min\.$/
	},
	{
		status: 'market closed',
		quote: {
			session: 'closed',
			freshness: 'delayed',
			delay_minutes: 15,
			priced_at: minutesAgo(600)
		},
		cue: null,
		spokenStatus: /market closed, market closed, last price shown\.$/
	},
	{
		status: 'traded after hours',
		quote: {
			session: 'post_market',
			change_window: 'since_regular_close',
			priced_at: minutesAgo(2)
		},
		cue: null,
		spokenStatus: /since the last regular close, .*, after hours, live price\.$/
	},
	{
		status: 'no trade since the close',
		// Priced at the close an hour ago: neither stale nor live.
		quote: { session: 'post_market', change_window: 'regular_session', priced_at: minutesAgo(60) },
		cue: null,
		spokenStatus: /in the last regular session, .*, after hours, no trade since the close\.$/
	}
];

/** Tiny tiles: no text at all, ticker only, and ticker with change but no room for the badge. */
const TINY_TILE_SIZES = [
	[10, 8],
	[44, 24],
	[70, 44]
] as const;

const inertInteractions: TileInteractions = {
	showDetails() {},
	followPointer() {},
	hideDetails() {},
	openActions() {},
	removeInstrument() {},
	describedInstrumentId: null,
	actionsInstrumentId: null,
	tooltipElementId: 'tooltip'
};

function renderTile(quoteOverrides: Partial<Quote>, width: number, height: number) {
	const quoteCell = new InstrumentQuoteCell();
	quoteCell.quote = buildQuote({
		instrument_id: profile.instrument_id,
		currency_code: 'ILS',
		...quoteOverrides
	});
	const clock = new PriceClock();
	clock.nowMilliseconds = NOW_MILLISECONDS;
	return render(InstrumentTile, {
		props: {
			profile,
			quoteCell,
			clock,
			width,
			height,
			paletteName: 'red_green',
			interactions: inertInteractions
		}
	});
}

describe('InstrumentTile status cue', () => {
	for (const { status, quote, cue, spokenStatus } of STATUS_CASES) {
		for (const [width, height] of TINY_TILE_SIZES) {
			it(`${status} at ${width}x${height}: ${cue ?? 'no cue'}, status in the accessible name`, () => {
				const { container } = renderTile(quote, width, height);
				const tile = screen.getByRole('button', { name: spokenStatus });
				const cueElement = container.querySelector('[data-status-cue]');
				if (cue === null) {
					expect(cueElement).toBeNull();
				} else {
					expect(cueElement?.getAttribute('data-status-cue')).toBe(cue);
					expect(tile.contains(cueElement)).toBe(true);
				}
			});
		}
	}

	it('shows a move on a small delayed tile only together with its cue', () => {
		const { container } = renderTile(
			{ freshness: 'delayed', delay_minutes: 15, priced_at: minutesAgo(15) },
			70,
			44
		);
		expect(container.querySelector('.change')?.textContent?.trim()).toBe('+1.00%');
		expect(container.querySelector('.status-badge')).toBeNull();
		expect(container.querySelector('[data-status-cue="corner_mark"]')).not.toBeNull();
	});
});

describe('InstrumentTile without a price', () => {
	function renderUnpricedTile(store: InstrumentQuoteStore, width: number, height: number) {
		store.markInstrumentsUnpriced([profile.instrument_id]);
		const clock = new PriceClock();
		clock.nowMilliseconds = NOW_MILLISECONDS;
		return render(InstrumentTile, {
			props: {
				profile,
				quoteCell: store.quoteCellFor(profile.instrument_id),
				clock,
				width,
				height,
				paletteName: 'blue_orange',
				interactions: inertInteractions
			}
		});
	}

	it('keeps its tile, gray, with its ticker and "No price", and says so to screen readers', () => {
		const { container } = renderUnpricedTile(new InstrumentQuoteStore(), 160, 110);
		const tile = screen.getByRole('button', {
			name: 'ESLT, Elbit Systems, no price right now.'
		});
		expect(tile.getAttribute('data-status')).toBe('unpriced');
		// The gray comes from the app.css tokens, the same in both palettes, not from the scale.
		expect(tile.style.backgroundColor).toBe('');
		expect(container.querySelector('.ticker')?.textContent?.trim()).toBe('ESLT');
		expect(container.querySelector('.change')?.textContent?.trim()).toBe('No price');
		expect(container.querySelector('.price')).toBeNull();
		expect(container.querySelector('[data-status-cue]')).toBeNull();
	});

	it('becomes an ordinary tile when an update brings its first quote', () => {
		const store = new InstrumentQuoteStore();
		const { container } = renderUnpricedTile(store, 160, 110);
		store.applyQuoteReplacements([
			{
				quote: buildQuote({
					instrument_id: profile.instrument_id,
					currency_code: 'ILS',
					last_price: 640.5,
					change_percent: -0.8,
					priced_at: minutesAgo(0.1)
				}),
				priceMove: null
			}
		]);
		flushSync();
		const tile = screen.getByRole('button', { name: /^ESLT, Elbit Systems, down 0\.80 percent/ });
		expect(tile.getAttribute('data-status')).toBe('live');
		expect(tile.style.backgroundColor).not.toBe('');
		expect(container.querySelector('.change')?.textContent?.trim()).toBe('−0.80%');
	});
});
