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
}

export interface MarketSessionSummaryItem {
	exchangeNames: string[];
	session: TradingSession;
}

/**
 * Each exchange's session (the most common one among its instruments, which normally all
 * agree), with exchanges in the same session merged. Exchanges keep board order.
 */
export function summarizeMarketSessions(
	entries: readonly ExchangeSessionEntry[]
): MarketSessionSummaryItem[] {
	const sessionCountsByExchange = new Map<string, Map<TradingSession, number>>();
	for (const { exchangeName, session } of entries) {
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
		const sameSessionItem = summary.find((item) => item.session === mostCommonSession);
		if (sameSessionItem) sameSessionItem.exchangeNames.push(exchangeName);
		else summary.push({ exchangeNames: [exchangeName], session: mostCommonSession });
	}
	return summary;
}
