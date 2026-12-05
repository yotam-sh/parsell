import { describe, expect, it } from 'vitest';
import type { Quote } from '#lib/api/types.ts';
import { buildQuote } from '#lib/testing/fixtures.ts';
import { InstrumentQuoteStore } from './instrumentQuoteStore.svelte';
import { parseLiveServerMessage, reduceLiveServerMessage } from './reduceLiveServerMessage';

const apple = buildQuote({ instrument_id: 'XNAS:AAPL', last_price: 100 });
const teva = buildQuote({ instrument_id: 'XTAE:TEVA', last_price: 78.5, currency_code: 'ILS' });

describe('reduceLiveServerMessage', () => {
	it('applies snapshot and updates identically: replace the quote per instrument', () => {
		const stored = new Map<string, Quote>([['XNAS:AAPL', apple]]);
		const movedApple = { ...apple, last_price: 101 };
		const fromSnapshot = reduceLiveServerMessage(stored, {
			type: 'snapshot',
			quotes: [movedApple, teva],
			unpriced_instrument_ids: [],
			unknown_instrument_ids: []
		});
		const fromUpdates = reduceLiveServerMessage(stored, {
			type: 'updates',
			quotes: [movedApple, teva]
		});
		expect(fromSnapshot.replacements).toEqual(fromUpdates.replacements);
		expect(fromUpdates.replacements).toEqual([
			{ quote: movedApple, priceMove: 'up' },
			{ quote: teva, priceMove: null }
		]);
	});

	it('does not modify the stored quotes it is given', () => {
		const stored = new Map<string, Quote>([['XNAS:AAPL', apple]]);
		reduceLiveServerMessage(stored, { type: 'updates', quotes: [{ ...apple, last_price: 1 }] });
		expect(stored.get('XNAS:AAPL')).toBe(apple);
	});

	it('reports price moves down, and no move when only the session changed', () => {
		const stored = new Map<string, Quote>([['XNAS:AAPL', apple]]);
		expect(
			reduceLiveServerMessage(stored, { type: 'updates', quotes: [{ ...apple, last_price: 99 }] })
				.replacements[0]?.priceMove
		).toBe('down');
		expect(
			reduceLiveServerMessage(stored, {
				type: 'updates',
				quotes: [{ ...apple, session: 'post_market' }]
			}).replacements[0]
		).toEqual({ quote: { ...apple, session: 'post_market' }, priceMove: null });
	});

	it('keeps the latest quote when one message repeats an instrument', () => {
		const effect = reduceLiveServerMessage(new Map([['XNAS:AAPL', apple]]), {
			type: 'updates',
			quotes: [
				{ ...apple, last_price: 102 },
				{ ...apple, last_price: 101 }
			]
		});
		expect(effect.replacements).toEqual([
			{ quote: { ...apple, last_price: 101 }, priceMove: 'down' }
		]);
	});

	it('splits a snapshot three ways: priced, known but unpriced, and unknown', () => {
		const effect = reduceLiveServerMessage(new Map(), {
			type: 'snapshot',
			quotes: [apple],
			unpriced_instrument_ids: ['XTAE:TEVA'],
			unknown_instrument_ids: ['XNAS:GONE']
		});
		expect(effect.replacements).toEqual([{ quote: apple, priceMove: null }]);
		expect(effect.unpricedInstrumentIds).toEqual(['XTAE:TEVA']);
		expect(effect.unknownInstrumentIds).toEqual(['XNAS:GONE']);
	});

	it('reports neither unpriced nor unknown instruments for updates, which carry only quotes', () => {
		const effect = reduceLiveServerMessage(new Map(), { type: 'updates', quotes: [teva] });
		expect(effect.unpricedInstrumentIds).toEqual([]);
		expect(effect.unknownInstrumentIds).toEqual([]);
	});

	it('surfaces server errors without changing quotes', () => {
		expect(
			reduceLiveServerMessage(new Map(), { type: 'error', message: 'Expected a watch message' })
		).toEqual({
			replacements: [],
			unpricedInstrumentIds: [],
			unknownInstrumentIds: [],
			serverErrorMessage: 'Expected a watch message'
		});
	});
});

describe('parseLiveServerMessage', () => {
	it('accepts the three server message types and ignores anything else', () => {
		expect(parseLiveServerMessage('{"type":"updates","quotes":[]}')).toEqual({
			type: 'updates',
			quotes: []
		});
		expect(parseLiveServerMessage('{"type":"error","message":"x"}')?.type).toBe('error');
		expect(parseLiveServerMessage('{"type":"watch","instrument_ids":[]}')).toBeNull();
		expect(parseLiveServerMessage('not json')).toBeNull();
		expect(parseLiveServerMessage('42')).toBeNull();
	});
});

describe('InstrumentQuoteStore', () => {
	it('updates only the cell of the instrument whose quote changed', () => {
		const store = new InstrumentQuoteStore();
		const appleCell = store.quoteCellFor('XNAS:AAPL');
		const tevaCell = store.quoteCellFor('XTAE:TEVA');
		store.applyQuoteReplacements([
			{ quote: apple, priceMove: null },
			{ quote: teva, priceMove: null }
		]);
		const tevaQuoteBefore = tevaCell.quote;
		store.applyQuoteReplacements([{ quote: { ...apple, last_price: 101 }, priceMove: 'up' }]);
		expect(appleCell.quote?.last_price).toBe(101);
		expect(appleCell.recentPriceMove?.direction).toBe('up');
		expect(tevaCell.quote).toBe(tevaQuoteBefore);
		expect(tevaCell.recentPriceMove).toBeNull();
		expect(store.storedQuotes.get('XNAS:AAPL')?.last_price).toBe(101);
	});

	it('numbers each price move so the tint replays even for the same direction', () => {
		const store = new InstrumentQuoteStore();
		store.applyQuoteReplacements([{ quote: apple, priceMove: 'up' }]);
		const firstSequence = store.quoteCellFor('XNAS:AAPL').recentPriceMove?.sequence ?? 0;
		store.applyQuoteReplacements([{ quote: apple, priceMove: 'up' }]);
		expect(store.quoteCellFor('XNAS:AAPL').recentPriceMove?.sequence).toBeGreaterThan(
			firstSequence
		);
		store.clearRecentPriceMove('XNAS:AAPL');
		expect(store.quoteCellFor('XNAS:AAPL').recentPriceMove).toBeNull();
	});
});
