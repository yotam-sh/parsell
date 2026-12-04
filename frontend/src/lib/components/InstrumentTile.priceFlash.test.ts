import { render } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstrumentQuoteCell } from '#lib/live/instrumentQuoteStore.svelte.ts';
import { PriceClock } from '#lib/live/priceClock.svelte.ts';
import { buildProfile, buildQuote } from '#lib/testing/fixtures.ts';
import InstrumentTile from './InstrumentTile.svelte';
import type { TileInteractions } from './tileInteractions';

/** The viewer's reduced-motion preference, switched per test. */
const motionPreference = vi.hoisted(() => ({ reduced: false }));

vi.mock('#lib/motion/boardMotion.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/motion/boardMotion.ts')>()),
	isReducedMotionPreferred: () => motionPreference.reduced
}));

const profile = buildProfile({ instrument_id: 'XNAS:NVDA', name: 'NVIDIA Corporation' });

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

/** A large live tile; returns its quote cell so a test can deliver a price move. */
function renderLiveTile() {
	const quoteCell = new InstrumentQuoteCell();
	const quote = buildQuote({ instrument_id: profile.instrument_id });
	quoteCell.quote = quote;
	const clock = new PriceClock();
	clock.nowMilliseconds = Date.parse(quote.priced_at);
	const { container } = render(InstrumentTile, {
		props: {
			profile,
			quoteCell,
			clock,
			width: 240,
			height: 160,
			paletteName: 'red_green',
			interactions: inertInteractions
		}
	});
	return { container, quoteCell, quote };
}

function deliverPriceMove(
	quoteCell: InstrumentQuoteCell,
	direction: 'up' | 'down',
	sequence: number
) {
	const previous = quoteCell.quote;
	if (!previous) throw new Error('the tile has no quote yet');
	quoteCell.quote = {
		...previous,
		change_percent: previous.change_percent + (direction === 'up' ? 0.25 : -0.25)
	};
	quoteCell.recentPriceMove = { direction, sequence };
	flushSync();
}

afterEach(() => {
	motionPreference.reduced = false;
});

describe('InstrumentTile live price flash', () => {
	it('flashes in the direction of the move and slides the new change in', () => {
		const { container, quoteCell } = renderLiveTile();
		expect(container.querySelector('.price-flash')).toBeNull();

		deliverPriceMove(quoteCell, 'up', 1);
		expect(container.querySelector('.price-flash')?.getAttribute('data-price-flash')).toBe('up');
		expect(container.querySelector('.change')?.classList.contains('arrived-moving-up')).toBe(true);

		deliverPriceMove(quoteCell, 'down', 2);
		expect(container.querySelector('.price-flash')?.getAttribute('data-price-flash')).toBe('down');
		expect(container.querySelector('.change')?.classList.contains('arrived-moving-down')).toBe(
			true
		);
	});

	it('keeps only the color flash under reduced motion: nothing slides', () => {
		motionPreference.reduced = true;
		const { container, quoteCell } = renderLiveTile();
		deliverPriceMove(quoteCell, 'up', 1);

		const tile = container.querySelector('[data-instrument-id]');
		expect(tile?.getAttribute('data-motion')).toBe('reduced');
		expect(container.querySelector('.price-flash')?.getAttribute('data-price-flash')).toBe('up');
		const change = container.querySelector('.change');
		expect(change?.classList.contains('arrived-moving-up')).toBe(false);
		expect(change?.classList.contains('arrived-moving-down')).toBe(false);
	});
});
