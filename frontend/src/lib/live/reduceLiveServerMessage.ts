/**
 * Turns one message from `/api/live` into the changes a page applies. Pure, so the protocol
 * rules are unit-tested without a socket (docs/api/contract.md):
 *
 * - `snapshot` and `updates` are applied the same way: replace the stored quote per instrument.
 * - A snapshot puts every watched instrument in exactly one of three lists: `quotes`,
 *   `unpriced_instrument_ids` (known, but no price right now: the page keeps the tile and says
 *   there is no price) and `unknown_instrument_ids` (the page hides them for this visit).
 * - `error` means the server could not use the last client message; the connection stays open.
 */
import type { InstrumentId, LiveServerMessage, Quote } from '#lib/api/types.ts';

/** Which way a price moved relative to the quote it replaces. */
export type PriceMoveDirection = 'up' | 'down';

/** One instrument's new quote, and how its price moved compared with the stored one. */
export interface QuoteReplacement {
	quote: Quote;
	/** `null` for the first quote of an instrument, or when the price did not change. */
	priceMove: PriceMoveDirection | null;
}

/** What one server message changes on the page. */
export interface LiveMessageEffect {
	/** New quotes, one per instrument. */
	replacements: QuoteReplacement[];
	/** Known instruments with no price right now (snapshot only): keep their tiles, gray. */
	unpricedInstrumentIds: InstrumentId[];
	/** Identifiers the server does not know (snapshot only): hidden for this visit. */
	unknownInstrumentIds: InstrumentId[];
	serverErrorMessage: string | null;
}

const LIVE_SERVER_MESSAGE_TYPES = new Set(['snapshot', 'updates', 'error']);

/**
 * Parse a text frame from the server, or return `null` for anything that is not a message
 * this client understands (the page then ignores it rather than failing).
 */
export function parseLiveServerMessage(frameText: string): LiveServerMessage | null {
	try {
		const parsed: unknown = JSON.parse(frameText);
		if (
			typeof parsed === 'object' &&
			parsed !== null &&
			'type' in parsed &&
			typeof parsed.type === 'string' &&
			LIVE_SERVER_MESSAGE_TYPES.has(parsed.type)
		) {
			return parsed as LiveServerMessage;
		}
	} catch {
		// Not JSON: fall through to null.
	}
	return null;
}

/**
 * The changes one server message makes to the stored quotes.
 *
 * @param storedQuotes - the quote currently stored per instrument; not modified.
 * @param message - a parsed server message.
 */
export function reduceLiveServerMessage(
	storedQuotes: ReadonlyMap<InstrumentId, Quote>,
	message: LiveServerMessage
): LiveMessageEffect {
	if (message.type === 'error') {
		return {
			replacements: [],
			unpricedInstrumentIds: [],
			unknownInstrumentIds: [],
			serverErrorMessage: message.message
		};
	}
	// Latest per instrument wins within one message, and each replacement compares against
	// the quote before it, so a batch is equivalent to applying its quotes one by one.
	const replacementsByInstrument = new Map<InstrumentId, QuoteReplacement>();
	for (const quote of message.quotes) {
		const previousQuote =
			replacementsByInstrument.get(quote.instrument_id)?.quote ??
			storedQuotes.get(quote.instrument_id);
		replacementsByInstrument.set(quote.instrument_id, {
			quote,
			priceMove: comparePrices(previousQuote?.last_price, quote.last_price)
		});
	}
	const isSnapshot = message.type === 'snapshot';
	return {
		replacements: [...replacementsByInstrument.values()],
		unpricedInstrumentIds: isSnapshot ? message.unpriced_instrument_ids : [],
		unknownInstrumentIds: isSnapshot ? message.unknown_instrument_ids : [],
		serverErrorMessage: null
	};
}

function comparePrices(
	previousPrice: number | undefined,
	nextPrice: number
): PriceMoveDirection | null {
	if (previousPrice === undefined || previousPrice === nextPrice) return null;
	return nextPrice > previousPrice ? 'up' : 'down';
}
