/**
 * A synthetic board for the performance harness: up to 200 instruments with realistic spreads
 * of sector, market cap (log-uniform, a few unknown), session and freshness. Deterministic for
 * a given size, so measurements are repeatable.
 */
import type { InstrumentProfile, Quote, TradingSession } from '#lib/api/types.ts';

const SECTORS = [
	'Information Technology',
	'Health Care',
	'Financials',
	'Consumer Discretionary',
	'Communication Services',
	'Industrials',
	'Consumer Staples',
	'Energy',
	'Utilities',
	'Real Estate',
	'Materials'
];

/** Small deterministic pseudo-random generator (mulberry32). */
export function createSeededRandom(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let mixed = state;
		mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
		mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
	};
}

export interface SyntheticBoard {
	profiles: InstrumentProfile[];
	quotes: Quote[];
}

/** Build `instrumentCount` profiles and their first quotes. */
export function buildSyntheticBoard(instrumentCount: number, seed = 42): SyntheticBoard {
	const random = createSeededRandom(seed);
	const profiles: InstrumentProfile[] = [];
	const quotes: Quote[] = [];
	const now = Date.now();
	for (let index = 0; index < instrumentCount; index += 1) {
		const isTelAviv = index % 4 === 3;
		const isEtf = index % 17 === 5;
		const ticker = `T${String(index).padStart(3, '0')}${isTelAviv ? 'A' : ''}`;
		const marketIdentifierCode = isTelAviv ? 'XTAE' : index % 2 === 0 ? 'XNAS' : 'XNYS';
		const instrumentId = `${marketIdentifierCode}:${ticker}`;
		const unknownMarketCap = isEtf || random() < 0.04;
		profiles.push({
			instrument_id: instrumentId,
			ticker,
			market_identifier_code: marketIdentifierCode,
			name: `Synthetic Company ${index}`,
			exchange_name: isTelAviv ? 'Tel Aviv Stock Exchange' : 'Nasdaq',
			instrument_type: isEtf ? 'etf' : 'stock',
			currency_code: isTelAviv ? 'ILS' : 'USD',
			sector: isEtf ? null : (SECTORS[Math.floor(random() * SECTORS.length)] ?? null),
			market_cap_usd: unknownMarketCap ? null : 10 ** (9 + random() * 3.6)
		});
		const session: TradingSession = isTelAviv ? 'closed' : 'regular';
		const baselineClose = 20 + random() * 500;
		const lastPrice = baselineClose * (1 + (random() - 0.5) * 0.08);
		quotes.push({
			instrument_id: instrumentId,
			last_price: lastPrice,
			currency_code: isTelAviv ? 'ILS' : 'USD',
			baseline_close: baselineClose,
			change_percent: ((lastPrice - baselineClose) / baselineClose) * 100,
			regular_session_change_percent: ((lastPrice - baselineClose) / baselineClose) * 100,
			// Regular or closed: both measure a regular session's move.
			change_window: 'regular_session',
			session,
			freshness: isTelAviv ? 'delayed' : 'real_time',
			delay_minutes: isTelAviv ? 15 : 0,
			priced_at: new Date(now - (isTelAviv ? 15 * 60_000 : 0)).toISOString(),
			source_provider: 'synthetic'
		});
	}
	return { profiles, quotes };
}

/** The same quote, moved by a small random step and freshly priced. */
export function moveSyntheticQuote(quote: Quote, random: () => number): Quote {
	const lastPrice = quote.last_price * (1 + (random() - 0.5) * 0.004);
	const changePercent = ((lastPrice - quote.baseline_close) / quote.baseline_close) * 100;
	return {
		...quote,
		last_price: lastPrice,
		change_percent: changePercent,
		regular_session_change_percent: changePercent,
		priced_at: new Date(Date.now() - quote.delay_minutes * 60_000).toISOString()
	};
}
