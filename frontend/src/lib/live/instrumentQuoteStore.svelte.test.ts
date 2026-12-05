import { describe, expect, it } from 'vitest';
import { buildQuote } from '#lib/testing/fixtures.ts';
import { InstrumentQuoteStore } from './instrumentQuoteStore.svelte.ts';
import { reduceLiveServerMessage } from './reduceLiveServerMessage.ts';

const tevaQuote = buildQuote({
	instrument_id: 'XTAE:TEVA',
	last_price: 78.5,
	currency_code: 'ILS',
	session: 'closed'
});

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

	it('marks unpriced instruments from a snapshot, for their tiles and for the board note', () => {
		const store = new InstrumentQuoteStore();
		let readUnpricedIds: () => string[] = () => [];
		const stopEffects = $effect.root(() => {
			const unpricedIds = $derived([...store.unpricedInstrumentIds]);
			readUnpricedIds = () => unpricedIds;
		});
		const effect = reduceLiveServerMessage(store.storedQuotes, {
			type: 'snapshot',
			quotes: [buildQuote({ instrument_id: 'XNAS:AAPL' })],
			unpriced_instrument_ids: ['XTAE:TEVA'],
			unknown_instrument_ids: []
		});
		store.applyQuoteReplacements(effect.replacements);
		store.markInstrumentsUnpriced(effect.unpricedInstrumentIds);

		expect(store.quoteCellFor('XTAE:TEVA').isUnpriced).toBe(true);
		expect(store.quoteCellFor('XTAE:TEVA').quote).toBeUndefined();
		expect(store.quoteCellFor('XNAS:AAPL').isUnpriced).toBe(false);
		expect(readUnpricedIds()).toEqual(['XTAE:TEVA']);
		stopEffects();
	});

	it('turns an unpriced instrument into a priced one when an update brings its quote', () => {
		const store = new InstrumentQuoteStore();
		store.markInstrumentsUnpriced(['XTAE:TEVA']);
		const effect = reduceLiveServerMessage(store.storedQuotes, {
			type: 'updates',
			quotes: [tevaQuote]
		});
		store.applyQuoteReplacements(effect.replacements);

		const tevaCell = store.quoteCellFor('XTAE:TEVA');
		expect(tevaCell.isUnpriced).toBe(false);
		expect(tevaCell.quote).toBe(tevaQuote);
		expect(tevaCell.session).toBe('closed');
		// Its first price, not a move: no flash.
		expect(tevaCell.recentPriceMove).toBeNull();
		expect(store.unpricedInstrumentIds.size).toBe(0);
	});

	it('drops an earlier quote when a later snapshot says the instrument has no price now', () => {
		const store = new InstrumentQuoteStore();
		store.applyQuoteReplacements([{ quote: tevaQuote, priceMove: null }]);
		const sessionChangesBefore = store.sessionChangeCount;
		store.markInstrumentsUnpriced(['XTAE:TEVA']);

		expect(store.storedQuotes.has('XTAE:TEVA')).toBe(false);
		expect(store.quoteCellFor('XTAE:TEVA').quote).toBeUndefined();
		expect(store.quoteCellFor('XTAE:TEVA').session).toBeUndefined();
		expect(store.sessionChangeCount).toBe(sessionChangesBefore + 1);
	});
});
