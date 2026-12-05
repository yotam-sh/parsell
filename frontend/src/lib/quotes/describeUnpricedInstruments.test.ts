import { describe, expect, it } from 'vitest';
import { buildProfile } from '#lib/testing/fixtures.ts';
import {
	describeUnpricedInstruments,
	MOST_TICKERS_NAMED_IN_NOTE
} from './describeUnpricedInstruments';

const apple = buildProfile({ instrument_id: 'XNAS:AAPL' });
const teva = buildProfile({
	instrument_id: 'XTAE:TEVA',
	exchange_name: 'Tel Aviv Stock Exchange'
});
const nice = buildProfile({ instrument_id: 'XTAE:NICE', exchange_name: 'Tel Aviv Stock Exchange' });
const elbit = buildProfile({
	instrument_id: 'XTAE:ESLT',
	exchange_name: 'Tel Aviv Stock Exchange'
});

describe('describeUnpricedInstruments', () => {
	it('says nothing when every shown stock has a price', () => {
		expect(describeUnpricedInstruments([apple, teva], new Set())).toBeNull();
		// An unpriced instrument that is not on the board (removed, or hidden) is not named.
		expect(describeUnpricedInstruments([apple], new Set(['XTAE:TEVA']))).toBeNull();
	});

	it("names the market when none of its stocks has a price (Tel Aviv in M2's live mode)", () => {
		expect(
			describeUnpricedInstruments(
				[apple, teva, nice, elbit],
				new Set(['XTAE:TEVA', 'XTAE:NICE', 'XTAE:ESLT'])
			)
		).toEqual({
			headline: 'No Tel Aviv prices right now: TEVA, NICE and ESLT.',
			detail: 'Their tiles stay in place until prices arrive.'
		});
	});

	it('names only the stocks when others of their market have prices', () => {
		expect(describeUnpricedInstruments([apple, teva, nice], new Set(['XTAE:TEVA']))).toEqual({
			headline: 'No price right now for TEVA.',
			detail: 'Its tile stays in place until a price arrives.'
		});
	});

	it('counts the rest after the first tickers, so the note stays short', () => {
		const telAvivProfiles = Array.from({ length: MOST_TICKERS_NAMED_IN_NOTE + 2 }, (_, index) =>
			buildProfile({ instrument_id: `XTAE:T${index}`, exchange_name: 'Tel Aviv Stock Exchange' })
		);
		const note = describeUnpricedInstruments(
			telAvivProfiles,
			new Set(telAvivProfiles.map((profile) => profile.instrument_id))
		);
		expect(note?.headline).toBe(
			'No Tel Aviv prices right now: T0, T1, T2, T3, T4, T5, T6, T7 and 2 more.'
		);
	});

	it('uses no em dashes (ADR 0010)', () => {
		const note = describeUnpricedInstruments([teva, nice], new Set(['XTAE:TEVA', 'XTAE:NICE']));
		expect(`${note?.headline} ${note?.detail}`).not.toContain('—');
	});
});
