/**
 * Live quotes, one reactive cell per instrument. A tile reads only its own cell, so a price
 * tick re-renders exactly the tile whose quote changed, not the board (ADR 0005).
 */
import type { InstrumentId, Quote, TradingSession } from '#lib/api/types.ts';
import type { PriceMoveDirection, QuoteReplacement } from './reduceLiveServerMessage';

/** A recent price move; `sequence` grows with every move so the tint replays each time. */
export interface RecentPriceMove {
	direction: PriceMoveDirection;
	sequence: number;
}

/** The live state of one instrument. */
export class InstrumentQuoteCell {
	/** Latest quote, replaced whole on every message (`$state.raw`: never mutated in place). */
	quote = $state.raw<Quote | undefined>(undefined);
	/**
	 * The quote's session, stored separately so views that only care about sessions (the market
	 * status line) do not re-render on every price tick.
	 */
	session = $state<TradingSession | undefined>(undefined);
	recentPriceMove = $state.raw<RecentPriceMove | null>(null);
}

/** All live quotes the page has received, keyed by instrument. */
export class InstrumentQuoteStore {
	// Deliberately plain maps: reactivity lives in each cell, so adding a cell or a quote never
	// re-renders tiles that read other cells.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#cellsByInstrumentId = new Map<InstrumentId, InstrumentQuoteCell>();
	/** Plain (non-reactive) copy of the latest quotes, for the message reducer. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#latestQuotesByInstrumentId = new Map<InstrumentId, Quote>();
	#priceMoveSequence = 0;
	/**
	 * Grows whenever any instrument's session changes (rarely: at session boundaries). Board-level
	 * summaries read it first. Svelte does not track state that the reading `$derived` itself
	 * created, so a summary that is the first to ask for a cell (the market line in the heading
	 * renders before the tiles) would otherwise never see that cell's later sessions.
	 */
	sessionChangeCount = $state(0);

	/**
	 * The live cell for one instrument, created empty if no quote has arrived yet. Reading
	 * `cell.quote` inside a component or `$derived` subscribes to that instrument only.
	 */
	quoteCellFor(instrumentId: InstrumentId): InstrumentQuoteCell {
		let cell = this.#cellsByInstrumentId.get(instrumentId);
		if (!cell) {
			cell = new InstrumentQuoteCell();
			this.#cellsByInstrumentId.set(instrumentId, cell);
		}
		return cell;
	}

	/** The latest quote per instrument, without subscribing to anything. */
	get storedQuotes(): ReadonlyMap<InstrumentId, Quote> {
		return this.#latestQuotesByInstrumentId;
	}

	/** Replace the stored quote of each instrument in `replacements`. */
	applyQuoteReplacements(replacements: readonly QuoteReplacement[]): void {
		for (const { quote, priceMove } of replacements) {
			const cell = this.quoteCellFor(quote.instrument_id);
			this.#latestQuotesByInstrumentId.set(quote.instrument_id, quote);
			cell.quote = quote;
			if (cell.session !== quote.session) {
				cell.session = quote.session;
				this.sessionChangeCount += 1;
			}
			if (priceMove) {
				this.#priceMoveSequence += 1;
				cell.recentPriceMove = { direction: priceMove, sequence: this.#priceMoveSequence };
			}
		}
	}

	/** Clear an instrument's price-move tint, so a re-added tile does not replay an old one. */
	clearRecentPriceMove(instrumentId: InstrumentId): void {
		const cell = this.#cellsByInstrumentId.get(instrumentId);
		if (cell) cell.recentPriceMove = null;
	}
}
