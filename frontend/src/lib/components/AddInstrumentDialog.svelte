<!--
@component
The one way to add a stock: a command palette (a modal search dialog), opened by the "Add a
stock" button or by Control+K (Command+K on a Mac) anywhere. Typing searches
`/api/instruments/search` (debounced, earlier requests cancelled), results show ticker, name
and exchange, and the keyboard works throughout (ARIA combobox pattern: arrows move, Enter
adds, Escape closes). A native `<dialog>` opened with `showModal()` traps focus and makes the
page behind it inert; the parent returns focus to where it was when the palette closes.
-->
<script module lang="ts">
	/** Wait for a pause in typing before searching, so each keystroke is not a request. */
	export const SEARCH_DEBOUNCE_MILLISECONDS = 200;
</script>

<script lang="ts">
	import type { InstrumentId, InstrumentMatch } from '#lib/api/types.ts';

	interface Props {
		open: boolean;
		/** Search by ticker or name; must honour `signal` so stale searches can be cancelled. */
		searchInstruments: (query: string, signal: AbortSignal) => Promise<InstrumentMatch[]>;
		/**
		 * Add the chosen instrument. Resolves to `null` on success (the parent closes the dialog)
		 * or to a message to show in the dialog.
		 */
		onChoose: (match: InstrumentMatch) => Promise<string | null>;
		onClose: () => void;
		boardInstrumentIds: readonly InstrumentId[];
		isBoardFull: boolean;
		instrumentLimit: number;
	}

	let {
		open,
		searchInstruments,
		onChoose,
		onClose,
		boardInstrumentIds,
		isBoardFull,
		instrumentLimit
	}: Props = $props();

	const MAXIMUM_QUERY_LENGTH = 50;
	const RESULTS_LIST_ID = 'instrument-search-results';

	type SearchState = 'idle' | 'searching' | 'done' | 'failed';

	let dialogElement: HTMLDialogElement | undefined = $state();
	let inputElement: HTMLInputElement | undefined = $state();
	let query = $state('');
	let results = $state.raw<InstrumentMatch[]>([]);
	let searchState = $state<SearchState>('idle');
	let activeIndex = $state(-1);
	let chooseMessage = $state<string | null>(null);
	let isAdding = $state(false);

	const boardInstrumentIdSet = $derived(new Set(boardInstrumentIds));
	const activeOptionId = $derived(
		activeIndex >= 0 ? `${RESULTS_LIST_ID}-option-${activeIndex}` : undefined
	);
	const statusText = $derived.by(() => {
		if (chooseMessage) return chooseMessage;
		if (searchState === 'searching') return 'Searching';
		if (searchState === 'failed') return 'Search failed. Check your connection and try again.';
		if (searchState === 'done' && results.length === 0) return `No matches for "${query.trim()}".`;
		if (searchState === 'done')
			return `${results.length} ${results.length === 1 ? 'match' : 'matches'}`;
		return 'Search any exchange Parsell covers.';
	});

	let debounceTimer: ReturnType<typeof setTimeout> | null = null;
	let inFlightSearch: AbortController | null = null;

	$effect(() => {
		if (!dialogElement) return;
		if (open && !dialogElement.open) {
			resetSearch();
			dialogElement.showModal();
			inputElement?.focus();
		} else if (!open && dialogElement.open) {
			dialogElement.close();
		}
	});

	$effect(() => () => cancelPendingSearch());

	function resetSearch() {
		cancelPendingSearch();
		query = '';
		results = [];
		searchState = 'idle';
		activeIndex = -1;
		chooseMessage = null;
		isAdding = false;
	}

	function cancelPendingSearch() {
		if (debounceTimer !== null) clearTimeout(debounceTimer);
		debounceTimer = null;
		inFlightSearch?.abort();
		inFlightSearch = null;
	}

	function handleQueryInput() {
		chooseMessage = null;
		cancelPendingSearch();
		const trimmedQuery = query.trim().slice(0, MAXIMUM_QUERY_LENGTH);
		if (trimmedQuery.length === 0) {
			results = [];
			searchState = 'idle';
			activeIndex = -1;
			return;
		}
		searchState = 'searching';
		debounceTimer = setTimeout(() => void runSearch(trimmedQuery), SEARCH_DEBOUNCE_MILLISECONDS);
	}

	async function runSearch(trimmedQuery: string) {
		debounceTimer = null;
		const controller = new AbortController();
		inFlightSearch = controller;
		try {
			const matches = await searchInstruments(trimmedQuery, controller.signal);
			if (controller.signal.aborted) return;
			results = matches;
			activeIndex = matches.findIndex((match) => !boardInstrumentIdSet.has(match.instrument_id));
			searchState = 'done';
		} catch {
			if (controller.signal.aborted) return;
			results = [];
			activeIndex = -1;
			searchState = 'failed';
		} finally {
			if (inFlightSearch === controller) inFlightSearch = null;
		}
	}

	function moveActiveOption(step: 1 | -1) {
		if (results.length === 0) return;
		activeIndex = (activeIndex + step + results.length) % results.length;
		document
			.getElementById(`${RESULTS_LIST_ID}-option-${activeIndex}`)
			?.scrollIntoView({ block: 'nearest' });
	}

	async function choose(match: InstrumentMatch) {
		if (isAdding) return;
		if (boardInstrumentIdSet.has(match.instrument_id)) {
			chooseMessage = `${match.ticker} is already on your board.`;
			return;
		}
		isAdding = true;
		chooseMessage = `Adding ${match.ticker}`;
		const failureMessage = await onChoose(match);
		isAdding = false;
		chooseMessage = failureMessage;
	}

	function handleInputKeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			moveActiveOption(1);
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			moveActiveOption(-1);
		} else if (event.key === 'Enter') {
			event.preventDefault();
			const activeMatch = results[activeIndex];
			if (activeMatch) void choose(activeMatch);
		}
	}
</script>

<dialog
	bind:this={dialogElement}
	class="add-instrument-dialog"
	aria-labelledby="add-instrument-title"
	onclose={() => {
		cancelPendingSearch();
		if (open) onClose();
	}}
	oncancel={(event) => {
		// Escape: close through the parent, which also returns focus where it was.
		event.preventDefault();
		onClose();
	}}
	onkeydown={(event) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
		}
	}}
	onclick={(event) => {
		// A click on the backdrop lands on the dialog element itself: close.
		if (event.target === dialogElement) onClose();
	}}
>
	<div class="dialog-body">
		<h2 id="add-instrument-title" class="visually-hidden">Add a stock</h2>

		{#if isBoardFull}
			<div class="search-row">
				<p class="board-full-message" role="status">
					Your board has {instrumentLimit} stocks, the most a guest board can hold. Remove one to make
					room for another.
				</p>
				<button type="button" class="close-button" aria-label="Close (Esc)" onclick={onClose}>
					<kbd>Esc</kbd>
				</button>
			</div>
		{:else}
			<div class="search-row">
				<svg class="search-icon" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
					<circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" stroke-width="1.5" />
					<path
						d="M10.5 10.5 14 14"
						stroke="currentColor"
						stroke-width="1.5"
						stroke-linecap="round"
					/>
				</svg>
				<label class="visually-hidden" for="instrument-search-input">Ticker or company name</label>
				<input
					bind:this={inputElement}
					bind:value={query}
					id="instrument-search-input"
					class="search-input"
					type="text"
					role="combobox"
					autocomplete="off"
					spellcheck="false"
					maxlength={MAXIMUM_QUERY_LENGTH}
					placeholder="Ticker or company, for example AAPL or Teva"
					aria-autocomplete="list"
					aria-expanded={results.length > 0}
					aria-controls={RESULTS_LIST_ID}
					aria-activedescendant={activeOptionId}
					aria-describedby="instrument-search-status"
					oninput={handleQueryInput}
					onkeydown={handleInputKeydown}
				/>
				<button type="button" class="close-button" aria-label="Close (Esc)" onclick={onClose}>
					<kbd>Esc</kbd>
				</button>
			</div>
			<ul
				id={RESULTS_LIST_ID}
				class="search-results"
				class:has-results={results.length > 0}
				role="listbox"
				aria-label="Matching instruments"
			>
				{#each results as match, index (match.instrument_id)}
					{@const isOnBoard = boardInstrumentIdSet.has(match.instrument_id)}
					<!-- Keyboard users choose through the combobox input (arrows and Enter). -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<li
						id="{RESULTS_LIST_ID}-option-{index}"
						class="search-result"
						class:active={index === activeIndex}
						role="option"
						aria-selected={index === activeIndex}
						aria-disabled={isOnBoard}
						onclick={() => void choose(match)}
						onpointermove={() => (activeIndex = index)}
					>
						<span class="result-ticker">{match.ticker}</span>
						<span class="result-name">{match.name}</span>
						<span class="result-exchange">
							{#if isOnBoard}
								<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
									<path
										d="M3.5 8.5l3 3 6-7"
										fill="none"
										stroke="currentColor"
										stroke-width="1.6"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								</svg>
								On your board
							{:else}
								{match.exchange_name}
								{#if index === activeIndex}
									<kbd class="enter-hint" aria-hidden="true">Enter</kbd>
								{/if}
							{/if}
						</span>
					</li>
				{/each}
			</ul>
			<div class="palette-footer">
				<p id="instrument-search-status" class="search-status" role="status" aria-live="polite">
					{statusText}
				</p>
				<p class="keyboard-hints" aria-hidden="true">
					<span><kbd>↑</kbd><kbd>↓</kbd> move</span>
					<span><kbd>Enter</kbd> add</span>
					<span><kbd>Esc</kbd> close</span>
				</p>
			</div>
		{/if}
	</div>
</dialog>

<style>
	/* A command palette: near the top, raised, quick to appear (ADR 0010 amendment). */
	.add-instrument-dialog {
		width: min(40rem, calc(100vw - 1.5rem));
		max-height: min(34rem, calc(100dvh - 4rem));
		margin: min(16vh, 8.5rem) auto auto;
		padding: 0;
		border: 1px solid var(--panel-border-color);
		border-radius: 14px;
		background: var(--raised-background-color);
		color: var(--text-color);
		box-shadow: var(--shadow-raised);
		overflow: hidden;
	}

	.add-instrument-dialog[open] {
		animation: palette-appears var(--duration-medium) var(--ease-out);
	}

	.add-instrument-dialog::backdrop {
		background: rgb(4 5 7 / 0.62);
		backdrop-filter: blur(2px);
	}

	.add-instrument-dialog[open]::backdrop {
		animation: backdrop-appears var(--duration-medium) var(--ease-out);
	}

	@keyframes palette-appears {
		from {
			opacity: 0;
			translate: 0 -6px;
			scale: 0.985;
		}
	}

	@keyframes backdrop-appears {
		from {
			opacity: 0;
		}
	}

	.dialog-body {
		display: flex;
		flex-direction: column;
		max-height: inherit;
	}

	.search-row {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		padding: 0.5rem 0.6rem 0.5rem 1rem;
		border-bottom: 1px solid var(--hairline-color);
	}

	.search-icon {
		flex: none;
		color: var(--text-muted-color);
	}

	.search-input {
		flex: 1;
		min-width: 0;
		height: 3rem;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--text-color);
		font: inherit;
		font-size: 1.0625rem;
		outline: none;
	}

	.search-input::placeholder {
		color: var(--text-subtle-color);
	}

	/* The input holds focus; the row shows it with a ring along its bottom edge. */
	.search-row:has(.search-input:focus-visible) {
		box-shadow: inset 0 -2px 0 var(--focus-ring-color);
	}

	.close-button {
		flex: none;
		display: grid;
		place-items: center;
		padding: 0.25rem;
		border: 0;
		border-radius: var(--radius-small);
		background: transparent;
		color: var(--text-muted-color);
		font: inherit;
		cursor: pointer;
	}

	.close-button:hover kbd {
		color: var(--text-color);
		border-color: #3d424a;
	}

	.close-button:focus-visible {
		outline: 2px solid var(--focus-ring-color);
		outline-offset: 1px;
	}

	kbd {
		display: inline-block;
		min-width: 1.4em;
		padding: 0.1rem 0.35rem;
		border: 1px solid var(--panel-border-color);
		border-radius: 5px;
		background: var(--card-background-color);
		color: var(--text-muted-color);
		font: inherit;
		font-size: 0.75rem;
		font-weight: 500;
		line-height: 1.3;
		text-align: center;
	}

	.board-full-message {
		flex: 1;
		margin: 0;
		padding: 0.75rem 0;
		color: var(--text-color);
		font-size: 0.875rem;
		line-height: 1.45;
	}

	.search-results {
		flex: 1;
		margin: 0;
		padding: 0;
		list-style: none;
		overflow-y: auto;
	}

	.search-results.has-results {
		padding: 0.375rem;
	}

	.search-result {
		display: grid;
		grid-template-columns: 4.25rem minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.75rem;
		padding: 0.7rem 0.75rem;
		border-radius: var(--radius-small);
		font-size: 0.875rem;
		cursor: pointer;
		transition: background-color var(--duration-quick) var(--ease-out);
	}

	.search-result.active {
		background: rgb(255 255 255 / 0.09);
		box-shadow: inset 2px 0 0 var(--focus-ring-color);
	}

	.enter-hint {
		margin-left: 0.35rem;
	}

	.search-result[aria-disabled='true'] {
		cursor: default;
		color: var(--text-muted-color);
	}

	.result-ticker {
		font-weight: 650;
		letter-spacing: -0.005em;
	}

	.result-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.result-exchange {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		font-size: 0.8125rem;
		color: var(--text-muted-color);
		white-space: nowrap;
	}

	.palette-footer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.35rem 1rem;
		padding: 0.55rem 1rem;
		border-top: 1px solid var(--hairline-color);
		background: var(--card-background-color);
	}

	.search-status {
		margin: 0;
		font-size: 0.75rem;
		color: var(--text-muted-color);
	}

	.keyboard-hints {
		display: flex;
		gap: 0.9rem;
		margin: 0;
		font-size: 0.75rem;
		color: var(--text-muted-color);
	}

	.keyboard-hints span {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
	}

	@media (prefers-reduced-motion: reduce) {
		.add-instrument-dialog[open],
		.add-instrument-dialog[open]::backdrop {
			animation: none;
		}

		.search-result {
			transition: none;
		}
	}

	@media (max-width: 640px) {
		.keyboard-hints {
			display: none;
		}
	}
</style>
