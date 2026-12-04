/**
 * Turns one message from `/api/live` into the changes a page applies. Pure, so the protocol
 * rules are unit-tested without a socket (docs/api/contract.md):
 *
 * - `snapshot` and `updates` are applied the same way: replace the stored quote per instrument.
 * - A snapshot also lists `unknown_instrument_ids`, which the page removes from its board.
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

export interface LiveMessageEffect {
	replacements: QuoteReplacement[];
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
		return { replacements: [], unknownInstrumentIds: [], serverErrorMessage: message.message };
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
	return {
		replacements: [...replacementsByInstrument.values()],
		unknownInstrumentIds: message.type === 'snapshot' ? message.unknown_instrument_ids : [],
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
