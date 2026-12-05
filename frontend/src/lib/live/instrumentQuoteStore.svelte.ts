/**
 * Live quotes, one reactive cell per instrument. A tile reads only its own cell, so a price
 * tick re-renders exactly the tile whose quote changed, not the board (ADR 0005).
 *
 * A cell is in one of three states: waiting for its first message (no quote, not unpriced),
 * priced (a quote), or unpriced (the latest snapshot said the instrument is known but has no
 * price right now). Its next quote, from a snapshot or an update, makes it priced.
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
	/**
	 * The server's latest snapshot listed this instrument as known but without a price right now
	 * (`unpriced_instrument_ids`); cleared by its next quote. The tile stays, gray, saying so.
	 */
	isUnpriced = $state(false);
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
	 * Instruments whose cell is unpriced, replaced whole when it changes (at a snapshot, or when
	 * an unpriced instrument gets its first quote), for board-level summaries such as the note
	 * that names stocks without prices. Tiles read their own cell's `isUnpriced` instead.
	 * A plain set, never mutated once stored: one snapshot is one change for its readers, where
	 * a `SvelteSet` would notify them once per instrument.
	 */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	unpricedInstrumentIds = $state.raw<ReadonlySet<InstrumentId>>(new Set());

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

	/**
	 * Replace the stored quote of each instrument in `replacements`. An unpriced instrument that
	 * gets a quote becomes an ordinary priced tile.
	 */
	applyQuoteReplacements(replacements: readonly QuoteReplacement[]): void {
		let pricedAgainInstrumentIds: InstrumentId[] | null = null;
		for (const { quote, priceMove } of replacements) {
			const cell = this.quoteCellFor(quote.instrument_id);
			this.#latestQuotesByInstrumentId.set(quote.instrument_id, quote);
			cell.quote = quote;
			if (cell.isUnpriced) {
				cell.isUnpriced = false;
				(pricedAgainInstrumentIds ??= []).push(quote.instrument_id);
			}
			if (cell.session !== quote.session) {
				cell.session = quote.session;
				this.sessionChangeCount += 1;
			}
			if (priceMove) {
				this.#priceMoveSequence += 1;
				cell.recentPriceMove = { direction: priceMove, sequence: this.#priceMoveSequence };
			}
		}
		if (pricedAgainInstrumentIds) {
			const pricedAgain = pricedAgainInstrumentIds;
			// A new plain set replaces the stored one whole (see `unpricedInstrumentIds`).
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			this.unpricedInstrumentIds = new Set(
				[...this.unpricedInstrumentIds].filter(
					(instrumentId) => !pricedAgain.includes(instrumentId)
				)
			);
		}
	}

	/**
	 * Mark instruments a snapshot reported as known but without a price right now. The snapshot
	 * is the server's current word for its watch set, so a quote stored earlier for one of them
	 * is dropped: the tile says "No price" rather than keep a price the server no longer has.
	 */
	markInstrumentsUnpriced(instrumentIds: readonly InstrumentId[]): void {
		if (instrumentIds.length === 0) return;
		for (const instrumentId of instrumentIds) {
			const cell = this.quoteCellFor(instrumentId);
			this.#latestQuotesByInstrumentId.delete(instrumentId);
			cell.quote = undefined;
			cell.recentPriceMove = null;
			cell.isUnpriced = true;
			if (cell.session !== undefined) {
				cell.session = undefined;
				this.sessionChangeCount += 1;
			}
		}
		// A new plain set replaces the stored one whole (see `unpricedInstrumentIds`).
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.unpricedInstrumentIds = new Set([...this.unpricedInstrumentIds, ...instrumentIds]);
	}

	/** Clear an instrument's price-move tint, so a re-added tile does not replay an old one. */
	clearRecentPriceMove(instrumentId: InstrumentId): void {
		const cell = this.#cellsByInstrumentId.get(instrumentId);
		if (cell) cell.recentPriceMove = null;
	}
}
