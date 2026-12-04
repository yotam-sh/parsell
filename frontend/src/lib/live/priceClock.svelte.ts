/**
 * A shared "now" for staleness and price ages. One timer for the whole page instead of one per
 * tile; a tile re-renders on a clock tick only if its status actually changes, because tiles
 * derive plain strings (status kind, badge text) from it.
 */

/** How often price ages and staleness are re-evaluated. */
export const PRICE_CLOCK_INTERVAL_MILLISECONDS = 1000;

export class PriceClock {
	nowMilliseconds = $state(Date.now());
	#timer: ReturnType<typeof setInterval> | null = null;

	/** Start ticking; returns a function that stops it (fits `$effect` cleanup). */
	start(): () => void {
		this.nowMilliseconds = Date.now();
		this.#timer ??= setInterval(() => {
			this.nowMilliseconds = Date.now();
		}, PRICE_CLOCK_INTERVAL_MILLISECONDS);
		return () => {
			if (this.#timer !== null) clearInterval(this.#timer);
			this.#timer = null;
		};
	}
}
