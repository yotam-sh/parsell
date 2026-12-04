import { describe, expect, it } from 'vitest';
import { buildQuote } from '#lib/testing/fixtures.ts';
import { InstrumentQuoteStore } from './instrumentQuoteStore.svelte.ts';

describe('InstrumentQuoteStore', () => {
	it('lets a summary that asked for a cell before any tile did see its later sessions', () => {
		const store = new InstrumentQuoteStore();
		let readSession: () => string | undefined = () => undefined;
		const stopEffects = $effect.root(() => {
			// The first reader of the cell is this derived: it creates the cell.
			const session = $derived.by(() => {
				void store.sessionChangeCount;
				return store.quoteCellFor('XNAS:AAPL').session;
			});
			readSession = () => session;
		});
		expect(readSession()).toBeUndefined();

		store.applyQuoteReplacements([
			{ quote: buildQuote({ instrument_id: 'XNAS:AAPL', session: 'post_market' }), priceMove: null }
		]);
		expect(readSession()).toBe('post_market');
		stopEffects();
	});
});
