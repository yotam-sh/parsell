/**
 * One line that says which markets on the board are open and how: "Nasdaq, NYSE: Regular
 * session · Tel Aviv Stock Exchange: Market closed". It explains at board level what the
 * dimming on individual tiles means, which matters on mixed boards (US regular hours are
 * evening in Israel, when Tel Aviv is closed).
 */
import type { TradingSession } from '#lib/api/types.ts';

export interface ExchangeSessionEntry {
	exchangeName: string;
	/** `undefined` until the instrument's first quote arrives. */
	session: TradingSession | undefined;
	/** The instrument's `MIC:TICKER` identifier, for the short market name on narrow screens. */
	instrumentId?: string;
}

export interface MarketSessionSummaryItem {
	exchangeNames: string[];
	/**
	 * Short names of the markets these exchanges belong to ("US", "Tel Aviv"), for narrow
	 * screens where the full exchange names would wrap onto several lines.
	 */
	marketNames: string[];
	session: TradingSession;
}

/**
 * Exchanges grouped under one short market name. US exchanges share one calendar (regular,
 * pre-market, after hours, overnight), so "US" names them all truthfully.
 */
const MARKET_NAME_BY_MIC: Readonly<Record<string, string>> = {
	XNAS: 'US',
	XNYS: 'US',
	ARCX: 'US',
	XASE: 'US',
	BATS: 'US',
	IEXG: 'US',
	XTAE: 'Tel Aviv'
};

/**
 * The short market name for an instrument (`XNAS:AAPL` gives "US", `XTAE:TEVA` "Tel Aviv"), or
 * the exchange's own name for a market code without a short name.
 */
export function describeMarketShortName(
	instrumentId: string | undefined,
	exchangeName: string
): string {
	const marketIdentifierCode = instrumentId?.split(':')[0] ?? '';
	return MARKET_NAME_BY_MIC[marketIdentifierCode] ?? exchangeName;
}

/**
 * Each exchange's session (the most common one among its instruments, which normally all
 * agree), with exchanges in the same session merged. Exchanges keep board order.
 */
export function summarizeMarketSessions(
	entries: readonly ExchangeSessionEntry[]
): MarketSessionSummaryItem[] {
	const sessionCountsByExchange = new Map<string, Map<TradingSession, number>>();
	const marketNameByExchange = new Map<string, string>();
	for (const { exchangeName, session, instrumentId } of entries) {
		if (!marketNameByExchange.has(exchangeName)) {
			marketNameByExchange.set(exchangeName, describeMarketShortName(instrumentId, exchangeName));
		}
		if (!session) continue;
		let sessionCounts = sessionCountsByExchange.get(exchangeName);
		if (!sessionCounts) {
			sessionCounts = new Map();
			sessionCountsByExchange.set(exchangeName, sessionCounts);
		}
		sessionCounts.set(session, (sessionCounts.get(session) ?? 0) + 1);
	}
	const summary: MarketSessionSummaryItem[] = [];
	for (const [exchangeName, sessionCounts] of sessionCountsByExchange) {
		const [mostCommonSession] = [...sessionCounts.entries()].reduce((best, candidate) =>
			candidate[1] > best[1] ? candidate : best
		);
		const marketName = marketNameByExchange.get(exchangeName) ?? exchangeName;
		const sameSessionItem = summary.find((item) => item.session === mostCommonSession);
		if (sameSessionItem) {
			sameSessionItem.exchangeNames.push(exchangeName);
			if (!sameSessionItem.marketNames.includes(marketName)) {
				sameSessionItem.marketNames.push(marketName);
			}
		} else {
			summary.push({
				exchangeNames: [exchangeName],
				marketNames: [marketName],
				session: mostCommonSession
			});
		}
	}
	return summary;
}
