/**
 * The board's note about stocks without a price (ADR 0008, amendment of 2026-12-05). Their
 * tiles stay in place, gray, saying "No price"; the note names them in one place, so a board
 * with many of them (every Tel Aviv stock in live mode until a compliant source exists) is
 * explained once rather than tile by tile.
 */
import type { InstrumentId, InstrumentProfile } from '#lib/api/types.ts';
import { describeMarketShortName } from './summarizeMarketSessions';

/** Tickers named before the rest are counted ("and 2 more"), so the note stays short. */
export const MOST_TICKERS_NAMED_IN_NOTE = 8;

/** The note in two parts, so narrow screens can drop the second. */
export interface UnpricedInstrumentsNote {
	/** What has no price, for example `No Tel Aviv prices right now: TEVA, NICE and ESLT.` */
	headline: string;
	/** What that means for the tiles. */
	detail: string;
}

/** `A`, `A and B`, `A, B and C`. */
function joinWithAnd(words: readonly string[]): string {
	if (words.length <= 1) return words.join('');
	return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/**
 * The note for the shown stocks the server has no price for, or `null` when every shown stock
 * has one.
 *
 * When every shown stock of a market is unpriced, the note names the market ("No Tel Aviv
 * prices right now"), because then the market, not the stock, is what lacks prices; otherwise
 * it names only the stocks. Either way it lists their tickers, up to
 * {@link MOST_TICKERS_NAMED_IN_NOTE}. It says "right now", never "yet": the frontend does not
 * know why a price is missing, so the note must stay true in every case (a market without a
 * source, a provider gap, sample data that withholds a market).
 *
 * @param boardProfiles - the stocks the board shows, in board order.
 * @param unpricedInstrumentIds - known instruments without a price right now.
 */
export function describeUnpricedInstruments(
	boardProfiles: readonly Pick<InstrumentProfile, 'instrument_id' | 'ticker' | 'exchange_name'>[],
	unpricedInstrumentIds: ReadonlySet<InstrumentId>
): UnpricedInstrumentsNote | null {
	const unpricedProfiles = boardProfiles.filter((profile) =>
		unpricedInstrumentIds.has(profile.instrument_id)
	);
	if (unpricedProfiles.length === 0) return null;

	const marketNameOf = (profile: (typeof boardProfiles)[number]) =>
		describeMarketShortName(profile.instrument_id, profile.exchange_name);
	const unpricedMarketNames = [...new Set(unpricedProfiles.map(marketNameOf))];
	const onlyWholeMarketsUnpriced = unpricedMarketNames.every((marketName) =>
		boardProfiles
			.filter((profile) => marketNameOf(profile) === marketName)
			.every((profile) => unpricedInstrumentIds.has(profile.instrument_id))
	);

	const namedTickers = unpricedProfiles
		.slice(0, MOST_TICKERS_NAMED_IN_NOTE)
		.map((profile) => profile.ticker);
	const unnamedCount = unpricedProfiles.length - namedTickers.length;
	const tickerList = joinWithAnd(
		unnamedCount > 0 ? [...namedTickers, `${unnamedCount} more`] : namedTickers
	);
	const marketList = unpricedMarketNames.join(' or ');

	return {
		headline: onlyWholeMarketsUnpriced
			? `No ${marketList} prices right now: ${tickerList}.`
			: `No price right now for ${tickerList}.`,
		detail:
			unpricedProfiles.length === 1
				? 'Its tile stays in place until a price arrives.'
				: 'Their tiles stay in place until prices arrive.'
	};
}
