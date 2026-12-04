<!--
@component
The one way to add a stock: a modal search dialog. Typing searches `/api/instruments/search`
(debounced, earlier requests cancelled), results show ticker, name and exchange, and the
keyboard works throughout (ARIA combobox pattern: arrows move, Enter adds, Escape closes).
A native `<dialog>` opened with `showModal()` traps focus and makes the page behind it inert.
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
		return 'Search by ticker or company name, on any exchange Parsell covers.';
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
	onclick={(event) => {
		// A click on the backdrop lands on the dialog element itself: close.
		if (event.target === dialogElement) onClose();
	}}
>
	<div class="dialog-body">
		<div class="dialog-heading">
			<h2 id="add-instrument-title">Add a stock</h2>
			<button type="button" class="close-button" aria-label="Close" onclick={onClose}>
				<svg viewBox="0 0 16 16" aria-hidden="true" width="16" height="16">
					<path
						d="M4 4l8 8M12 4l-8 8"
						stroke="currentColor"
						stroke-width="1.6"
						stroke-linecap="round"
					/>
				</svg>
			</button>
		</div>

		{#if isBoardFull}
			<p class="board-full-message" role="status">
				Your board has {instrumentLimit} stocks, the most a guest board can hold. Remove one to make room
				for another.
			</p>
		{:else}
			<label class="search-label" for="instrument-search-input">Ticker or company name</label>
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
				placeholder="For example AAPL or Teva"
				aria-autocomplete="list"
				aria-expanded={results.length > 0}
				aria-controls={RESULTS_LIST_ID}
				aria-activedescendant={activeOptionId}
				aria-describedby="instrument-search-status"
				oninput={handleQueryInput}
				onkeydown={handleInputKeydown}
			/>
			<p id="instrument-search-status" class="search-status" role="status" aria-live="polite">
				{statusText}
			</p>
			<ul
				id={RESULTS_LIST_ID}
				class="search-results"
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
							{isOnBoard ? 'On your board' : match.exchange_name}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</dialog>

<style>
	.add-instrument-dialog {
		width: min(32rem, calc(100vw - 2rem));
		max-height: min(36rem, calc(100vh - 4rem));
		padding: 0;
		border: 1px solid var(--panel-border-color);
		border-radius: 12px;
		background: var(--panel-background-color);
		color: var(--text-color);
		box-shadow: 0 16px 48px rgb(0 0 0 / 0.5);
	}

	.add-instrument-dialog::backdrop {
		background: rgb(5 7 10 / 0.6);
	}

	.dialog-body {
		display: grid;
		gap: 0.5rem;
		padding: 1rem 1.125rem 1.125rem;
	}

	.dialog-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	h2 {
		margin: 0;
		font-size: 1.0625rem;
		font-weight: 650;
	}

	.close-button {
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--text-muted-color);
		cursor: pointer;
	}

	.close-button:hover {
		background: var(--control-hover-background-color);
		color: var(--text-color);
	}

	.search-label {
		font-size: 0.8125rem;
		color: var(--text-muted-color);
	}

	.search-input {
		width: 100%;
		box-sizing: border-box;
		padding: 0.6rem 0.75rem;
		border: 1px solid var(--control-border-color);
		border-radius: 8px;
		background: var(--page-background-color);
		color: var(--text-color);
		font: inherit;
		font-size: 1rem;
	}

	.search-input:focus-visible,
	.close-button:focus-visible {
		outline: 2px solid var(--focus-ring-color);
		outline-offset: 1px;
	}

	.search-status,
	.board-full-message {
		margin: 0;
		font-size: 0.8125rem;
		color: var(--text-muted-color);
	}

	.board-full-message {
		padding: 0.75rem;
		border-radius: 8px;
		background: var(--control-background-color);
		color: var(--text-color);
		font-size: 0.875rem;
		line-height: 1.45;
	}

	.search-results {
		margin: 0;
		padding: 0;
		list-style: none;
		max-height: 20rem;
		overflow-y: auto;
	}

	.search-result {
		display: grid;
		grid-template-columns: 4.5rem 1fr auto;
		align-items: baseline;
		gap: 0.75rem;
		padding: 0.55rem 0.6rem;
		border-radius: 6px;
		cursor: pointer;
	}

	.search-result.active {
		background: var(--control-hover-background-color);
		box-shadow: inset 2px 0 0 var(--focus-ring-color);
	}

	.search-result[aria-disabled='true'] {
		cursor: default;
		color: var(--text-muted-color);
	}

	.result-ticker {
		font-weight: 650;
	}

	.result-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.result-exchange {
		font-size: 0.8125rem;
		color: var(--text-muted-color);
		white-space: nowrap;
	}
</style>
