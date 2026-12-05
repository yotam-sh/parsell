/** Builders for test data shaped like the API's types. Used by tests only. */
import type { InstrumentMatch, InstrumentProfile, Quote } from '#lib/api/types.ts';

/** A stock profile; override any field. */
export function buildProfile(overrides: Partial<InstrumentProfile> = {}): InstrumentProfile {
	const instrumentId = overrides.instrument_id ?? 'XNAS:AAPL';
	const [marketIdentifierCode = 'XNAS', ticker = 'AAPL'] = instrumentId.split(':');
	return {
		instrument_id: instrumentId,
		ticker,
		market_identifier_code: marketIdentifierCode,
		name: `${ticker} Incorporated`,
		exchange_name: 'Nasdaq',
		instrument_type: 'stock',
		currency_code: 'USD',
		sector: 'Information Technology',
		market_cap_usd: 1e12,
		...overrides
	};
}

/** The search-result fields of a profile. */
export function matchOf(profile: InstrumentProfile): InstrumentMatch {
	return {
		instrument_id: profile.instrument_id,
		ticker: profile.ticker,
		market_identifier_code: profile.market_identifier_code,
		name: profile.name,
		exchange_name: profile.exchange_name,
		instrument_type: profile.instrument_type,
		currency_code: profile.currency_code
	};
}

/** A fresh real-time regular-session quote; override any field. */
export function buildQuote(overrides: Partial<Quote> = {}): Quote {
	return {
		instrument_id: 'XNAS:AAPL',
		last_price: 101,
		currency_code: 'USD',
		baseline_close: 100,
		change_percent: 1,
		regular_session_change_percent: 1,
		change_window: 'regular_session',
		session: 'regular',
		freshness: 'real_time',
		delay_minutes: 0,
		priced_at: new Date().toISOString(),
		source_provider: 'fixtures',
		...overrides
	};
}
