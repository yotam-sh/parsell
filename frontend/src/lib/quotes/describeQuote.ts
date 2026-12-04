/**
 * Words and numbers for quotes: what tiles, tooltips and screen-reader labels say.
 * UI text avoids em dashes and all-caps labels (ADR 0010).
 */
import type { InstrumentProfile, Quote, TradingSession } from '#lib/api/types.ts';
import type { PriceStatus } from './classifyPriceStatus';

/** Typographic minus sign: same width as the plus sign, so numbers do not jump on a flip. */
const MINUS_SIGN = '−';

const priceFormattersByCurrency = new Map<string, Intl.NumberFormat>();

/** A price with its currency, for example `$285.20` or `₪78.50`. */
export function formatPrice(price: number, currencyCode: string): string {
	let formatter = priceFormattersByCurrency.get(currencyCode);
	if (!formatter) {
		formatter = new Intl.NumberFormat('en-US', {
			style: 'currency',
			currency: currencyCode,
			minimumFractionDigits: 2,
			maximumFractionDigits: 2
		});
		priceFormattersByCurrency.set(currencyCode, formatter);
	}
	return formatter.format(price);
}

/** A signed change percentage with two decimals: `+1.23%`, `−0.45%`, `0.00%`. */
export function formatChangePercent(changePercent: number): string {
	const rounded = Math.round(changePercent * 100) / 100;
	if (rounded === 0) return '0.00%';
	return `${rounded > 0 ? '+' : MINUS_SIGN}${Math.abs(rounded).toFixed(2)}%`;
}

/** A change percentage in words, for screen readers: `up 1.23 percent`. */
export function describeChangePercentInWords(changePercent: number): string {
	const rounded = Math.round(changePercent * 100) / 100;
	if (rounded === 0) return 'unchanged';
	return `${rounded > 0 ? 'up' : 'down'} ${Math.abs(rounded).toFixed(2)} percent`;
}

/** A market cap in US dollars, compact: `$4.10T`, `$26.0B`, `$850M`. */
export function formatMarketCapUsd(marketCapUsd: number): string {
	const units: [number, string][] = [
		[1e12, 'T'],
		[1e9, 'B'],
		[1e6, 'M']
	];
	for (const [size, suffix] of units) {
		if (marketCapUsd >= size) {
			const scaled = marketCapUsd / size;
			return `$${scaled.toFixed(scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2)}${suffix}`;
		}
	}
	return `$${Math.round(marketCapUsd).toLocaleString('en-US')}`;
}

/** How long ago a price was set: `just now`, `12 s ago`, `4 min ago`, `3 h ago`, `2 days ago`. */
export function formatPriceAge(ageSeconds: number): string {
	if (ageSeconds < 5) return 'just now';
	if (ageSeconds < 60) return `${Math.floor(ageSeconds)} s ago`;
	if (ageSeconds < 3600) return `${Math.floor(ageSeconds / 60)} min ago`;
	if (ageSeconds < 48 * 3600) return `${Math.floor(ageSeconds / 3600)} h ago`;
	return `${Math.floor(ageSeconds / 86400)} days ago`;
}

const SESSION_NAMES: Record<TradingSession, string> = {
	pre_market: 'Pre-market',
	regular: 'Regular session',
	post_market: 'After hours',
	overnight: 'Overnight session',
	closed: 'Market closed'
};

/** The session's name as tooltips show it. */
export function describeSession(session: TradingSession): string {
	return SESSION_NAMES[session];
}

/**
 * The accessible label of a session icon (ADR 0008: "After-hours price"), or `null` for
 * sessions that show no icon.
 */
export function describeSessionIcon(session: TradingSession): string | null {
	switch (session) {
		case 'pre_market':
			return 'Pre-market price';
		case 'post_market':
			return 'After-hours price';
		case 'overnight':
			return 'Overnight price';
		default:
			return null;
	}
}

/** What the change is measured from, per session (docs/domain/market-sessions.md). */
export function describeChangeBaseline(session: TradingSession): string {
	switch (session) {
		case 'regular':
			return 'since the previous close';
		case 'closed':
			return 'in the last regular session';
		default:
			return 'since the last regular close';
	}
}

/** Short text for the tile badge, or `null` when the tile needs none (live, closed). */
export function describePriceStatusBadge(status: PriceStatus): string | null {
	switch (status.kind) {
		case 'delayed':
			return `Delayed ${status.delayMinutes}m`;
		case 'end_of_day':
			return 'End of day';
		case 'stale':
			return 'Stale';
		default:
			return null;
	}
}

/** Full sentence about how current the price is, for tooltips and screen readers. */
export function describePriceStatus(status: PriceStatus): string {
	switch (status.kind) {
		case 'live':
			return 'Live price';
		case 'delayed':
			return `Delayed ${status.delayMinutes} min by its source`;
		case 'end_of_day':
			return 'End-of-day price only';
		case 'stale': {
			const quietFor = formatPriceAge(status.ageSeconds).replace(' ago', '');
			return status.delayMinutes > 0
				? `Stale: no new price for ${quietFor} (source delays ${status.delayMinutes} min)`
				: `Stale: no new price for ${quietFor}`;
		}
		case 'market_closed':
			return 'Market closed, last close shown';
	}
}

/** The ticker part of `MIC:TICKER`. */
export function tickerOf(instrumentId: string): string {
	const separatorIndex = instrumentId.indexOf(':');
	return separatorIndex === -1 ? instrumentId : instrumentId.slice(separatorIndex + 1);
}

/**
 * One sentence that tells a screen-reader user everything the tile shows:
 * `AAPL, Apple Inc., up 1.23 percent since the previous close, $285.20, regular session, live price.`
 */
export function buildTileAccessibleLabel(
	profile: Pick<InstrumentProfile, 'ticker' | 'name'>,
	quote: Quote | undefined,
	status: PriceStatus | undefined
): string {
	if (!quote || !status) return `${profile.ticker}, ${profile.name}, waiting for a price.`;
	return (
		[
			profile.ticker,
			profile.name,
			`${describeChangePercentInWords(quote.change_percent)} ${describeChangeBaseline(quote.session)}`,
			formatPrice(quote.last_price, quote.currency_code),
			describeSession(quote.session).toLowerCase(),
			describePriceStatus(status).toLowerCase()
		].join(', ') + '.'
	);
}
