<!--
@component
The homepage: the guest's treemap (ADR 0007). Loads the example board or the guest's saved
board, streams live quotes over one WebSocket, and offers the view switch, the palette setting
and the one "Add a stock" button. Dependencies (API, storage, socket) are injectable so the
add-stock flow can be tested without a server.
-->
<script lang="ts">
	import { flushSync, onMount, tick } from 'svelte';
	import type {
		BoardView,
		DataMode,
		InstrumentId,
		InstrumentMatch,
		LiveServerMessage
	} from '#lib/api/types.ts';
	import {
		APPLY_LIVE_MESSAGE_MEASURE,
		TREEMAP_VISIBLE_MARK,
		type GuestBoardScreenDependencies,
		type LiveQuoteStream
	} from '#lib/board/guestBoardScreenDependencies.ts';
	import { GuestBoardStore, type RemovedInstrument } from '#lib/board/guestBoardStore.svelte.ts';
	import {
		CHANGE_COLOR_PALETTES,
		type ChangeColorPaletteName
	} from '#lib/color/changeColorScale.ts';
	import { InstrumentQuoteStore } from '#lib/live/instrumentQuoteStore.svelte.ts';
	import type { LiveConnectionState } from '#lib/live/liveQuoteConnection.ts';
	import { PriceClock } from '#lib/live/priceClock.svelte.ts';
	import { reduceLiveServerMessage } from '#lib/live/reduceLiveServerMessage.ts';
	import {
		isReducedMotionPreferred,
		LAYOUT_ANIMATION_WINDOW_MILLISECONDS
	} from '#lib/motion/boardMotion.ts';
	import { ViewerPreferences } from '#lib/preferences/viewerPreferences.svelte.ts';
	import { summarizeMarketSessions } from '#lib/quotes/summarizeMarketSessions.ts';
	import { resolveTileAreaWeights } from '#lib/treemap/layoutTreemapTiles.ts';
	import AddInstrumentDialog from './AddInstrumentDialog.svelte';
	import BoardLegend from './BoardLegend.svelte';
	import EqualTileGrid from './EqualTileGrid.svelte';
	import FloatingPanel from './FloatingPanel.svelte';
	import SectorTreemap from './SectorTreemap.svelte';
	import TileDetails from './TileDetails.svelte';
	import TileMenu from './TileMenu.svelte';
	import type { ScreenPoint, TileInteractions } from './tileInteractions';

	let { dependencies }: { dependencies: GuestBoardScreenDependencies } = $props();

	// The dependencies are fixed for the screen's lifetime.
	// svelte-ignore state_referenced_locally
	const services = dependencies;

	const board = new GuestBoardStore(services.storage, services);
	const preferences = new ViewerPreferences(services.storage);
	const quoteStore = new InstrumentQuoteStore();
	const clock = new PriceClock();
	let liveQuoteStream: LiveQuoteStream | null = null;

	let dataMode = $state<DataMode | null>(null);
	let connectionState = $state<LiveConnectionState>('connecting');
	let boardAreaWidth = $state(0);
	let boardAreaHeight = $state(0);
	let animateLayout = $state(false);
	let animateTileEntry = $state(false);
	let isAddDialogOpen = $state(false);
	let boardAreaElement: HTMLElement | undefined = $state();
	let addButtonElement: HTMLButtonElement | undefined = $state();

	// Tooltip (hover or focus) and tile menu (click, Enter, context menu).
	let describedInstrumentId = $state<InstrumentId | null>(null);
	let tooltipAnchor = $state<ScreenPoint>({ x: 0, y: 0 });
	let menuInstrumentId = $state<InstrumentId | null>(null);
	let menuAnchor = $state<ScreenPoint>({ x: 0, y: 0 });
	let menuTileElement: HTMLElement | null = null;

	interface BoardNotice {
		id: number;
		message: string;
		action?: { label: string; run: () => void };
	}
	let notices = $state<BoardNotice[]>([]);
	let nextNoticeId = 1;
	const NOTICE_DISPLAY_MILLISECONDS = 10_000;

	const profilesById = $derived(
		new Map(board.profiles.map((profile) => [profile.instrument_id, profile]))
	);
	const areaWeights = $derived(resolveTileAreaWeights(board.profiles));
	const boardLabel = $derived(
		`${board.title}, ${board.profiles.length} ${board.profiles.length === 1 ? 'stock' : 'stocks'}, ${
			board.view === 'by_sector'
				? 'grouped by sector, sized by market cap'
				: 'equal tiles in board order'
		}`
	);
	const marketSessions = $derived(
		summarizeMarketSessions(
			board.profiles.map((profile) => ({
				exchangeName: profile.exchange_name,
				session: quoteStore.quoteCellFor(profile.instrument_id).session
			}))
		)
	);
	const describedProfile = $derived(
		describedInstrumentId ? profilesById.get(describedInstrumentId) : undefined
	);
	const menuProfile = $derived(menuInstrumentId ? profilesById.get(menuInstrumentId) : undefined);

	onMount(() => {
		const stopClock = clock.start();
		liveQuoteStream = services.openLiveQuoteStream({
			onServerMessage: applyLiveServerMessage,
			onConnectionStateChange: (state) => (connectionState = state)
		});
		// A saved board's instruments are known before its profiles load: start streaming now.
		if (board.savedInstrumentIds) liveQuoteStream.watchInstruments(board.savedInstrumentIds);
		void loadHealthStatus();
		void loadBoard();
		return () => {
			stopClock();
			liveQuoteStream?.close();
		};
	});

	// Watch exactly what the board shows, after every change (docs/api/contract.md).
	$effect(() => {
		const instrumentIds = board.instrumentIds;
		if (board.loadState === 'ready') liveQuoteStream?.watchInstruments(instrumentIds);
	});

	async function loadHealthStatus() {
		try {
			dataMode = (await services.fetchHealthStatus()).data_mode;
		} catch {
			dataMode = null;
		}
	}

	async function loadBoard() {
		try {
			const { unavailableInstrumentIds } = await board.load();
			if (unavailableInstrumentIds.length > 0) {
				showNotice(describeRemovedUnavailable(unavailableInstrumentIds));
			}
			markTreemapVisibleWhenReady();
		} catch {
			// The board shows its failed state with a retry button.
		}
	}

	function applyLiveServerMessage(message: LiveServerMessage) {
		const startedAt = performance.now();
		const effect = reduceLiveServerMessage(quoteStore.storedQuotes, message);
		quoteStore.applyQuoteReplacements(effect.replacements);
		// Apply the DOM changes now, so the measure below covers the whole tick.
		flushSync();
		performance.measure(APPLY_LIVE_MESSAGE_MEASURE, {
			start: startedAt,
			detail: { type: message.type, quoteCount: effect.replacements.length }
		});
		if (effect.unknownInstrumentIds.length > 0) {
			const removedProfiles = board.removeUnavailableInstruments(effect.unknownInstrumentIds);
			if (removedProfiles.length > 0) {
				showNotice(describeRemovedUnavailable(removedProfiles.map((profile) => profile.ticker)));
			}
		}
		if (effect.serverErrorMessage) {
			console.warn(`Live quotes: the server rejected a message: ${effect.serverErrorMessage}`);
		}
		if (message.type === 'snapshot') markTreemapVisibleWhenReady();
	}

	let treemapVisibleMarked = false;
	/** Record when the board first shows every tile with a price (ADR 0005 budget). */
	function markTreemapVisibleWhenReady() {
		if (treemapVisibleMarked || board.loadState !== 'ready' || board.profiles.length === 0) return;
		if (!board.instrumentIds.every((instrumentId) => quoteStore.storedQuotes.has(instrumentId)))
			return;
		treemapVisibleMarked = true;
		void tick().then(() =>
			requestAnimationFrame(() => {
				// The frame with the tiles is being painted; mark right after it.
				setTimeout(() => {
					performance.mark(TREEMAP_VISIBLE_MARK);
					animateTileEntry = true;
				});
			})
		);
	}

	function describeRemovedUnavailable(tickersOrIds: readonly string[]): string {
		const names = tickersOrIds.join(', ');
		return tickersOrIds.length === 1
			? `No prices are available for ${names}, so it was removed from the board.`
			: `No prices are available for ${names}, so they were removed from the board.`;
	}

	function showNotice(message: string, action?: BoardNotice['action']) {
		const notice: BoardNotice = { id: nextNoticeId++, message, action };
		notices = [...notices.slice(-2), notice];
		setTimeout(() => dismissNotice(notice.id), NOTICE_DISPLAY_MILLISECONDS);
	}

	function dismissNotice(noticeId: number) {
		notices = notices.filter((notice) => notice.id !== noticeId);
	}

	let layoutAnimationTimer: ReturnType<typeof setTimeout> | null = null;
	/** Let tiles glide for one board change; resizes and ticks never animate the layout. */
	function animateNextLayoutChange() {
		if (isReducedMotionPreferred()) return;
		animateLayout = true;
		if (layoutAnimationTimer !== null) clearTimeout(layoutAnimationTimer);
		layoutAnimationTimer = setTimeout(
			() => (animateLayout = false),
			LAYOUT_ANIMATION_WINDOW_MILLISECONDS
		);
	}

	async function focusTile(instrumentId: InstrumentId | undefined) {
		await tick();
		// Identifiers are validated MIC:TICKER strings (letters, digits, ".", "-", ":"), so they
		// are safe inside a quoted attribute selector.
		const tileElement = instrumentId
			? boardAreaElement?.querySelector<HTMLElement>(`[data-instrument-id="${instrumentId}"]`)
			: null;
		(tileElement ?? addButtonElement)?.focus();
	}

	function removeInstrument(instrumentId: InstrumentId) {
		const formerIds = board.instrumentIds;
		animateNextLayoutChange();
		const removed = board.removeInstrument(instrumentId);
		if (!removed) return;
		closeTileMenu({ returnFocusToTile: false });
		describedInstrumentId = null;
		quoteStore.clearRecentPriceMove(instrumentId);
		showNotice(`Removed ${removed.profile.ticker} from your board.`, {
			label: 'Undo',
			run: () => restoreInstrument(removed)
		});
		// Keep keyboard users in place: focus the tile that took the removed one's spot.
		const remainingIds = formerIds.filter((id) => id !== instrumentId);
		void focusTile(remainingIds[Math.min(removed.formerIndex, remainingIds.length - 1)]);
	}

	function restoreInstrument(removed: RemovedInstrument) {
		animateNextLayoutChange();
		const outcome = board.restoreInstrument(removed);
		if (outcome === 'board_full') {
			showNotice(`Your board is full, so ${removed.profile.ticker} could not be put back.`);
		} else if (outcome === 'added') {
			void focusTile(removed.profile.instrument_id);
		}
	}

	async function addInstrumentFromSearch(match: InstrumentMatch): Promise<string | null> {
		if (board.isFull) {
			return `Your board has ${board.instrumentLimit} stocks, the most a guest board can hold.`;
		}
		try {
			const [profile] = await services.fetchInstrumentProfiles([match.instrument_id]);
			if (!profile) return `${match.ticker} is not available right now. Try another stock.`;
			animateNextLayoutChange();
			const outcome = board.addInstrument(profile);
			if (outcome === 'already_on_board') return `${match.ticker} is already on your board.`;
			if (outcome === 'board_full') {
				return `Your board has ${board.instrumentLimit} stocks, the most a guest board can hold.`;
			}
			isAddDialogOpen = false;
			// Show where the new tile went: focus it, which also opens its details.
			void focusTile(profile.instrument_id);
			return null;
		} catch {
			return `Could not add ${match.ticker}. Check your connection and try again.`;
		}
	}

	function chooseView(view: BoardView) {
		if (view === board.view) return;
		board.setView(view);
	}

	function closeTileMenu({ returnFocusToTile }: { returnFocusToTile: boolean }) {
		const tileElement = menuTileElement;
		menuInstrumentId = null;
		menuTileElement = null;
		if (returnFocusToTile) tileElement?.focus();
	}

	function anchorForTile(tileElement: HTMLElement): ScreenPoint {
		const rectangle = tileElement.getBoundingClientRect();
		return {
			x: rectangle.left + Math.min(rectangle.width / 2, 48),
			y: rectangle.top + Math.min(rectangle.height / 2, 24)
		};
	}

	const interactions: TileInteractions = {
		showDetails(instrumentId, tileElement, pointer) {
			if (menuInstrumentId !== null) return;
			describedInstrumentId = instrumentId;
			tooltipAnchor = pointer ?? anchorForTile(tileElement);
		},
		followPointer(pointer) {
			if (describedInstrumentId !== null) tooltipAnchor = pointer;
		},
		hideDetails(instrumentId) {
			if (describedInstrumentId === instrumentId) describedInstrumentId = null;
		},
		openActions(instrumentId, tileElement, pointer) {
			describedInstrumentId = null;
			menuTileElement = tileElement;
			menuAnchor = pointer ?? anchorForTile(tileElement);
			menuInstrumentId = instrumentId;
		},
		removeInstrument,
		get describedInstrumentId() {
			return describedInstrumentId;
		},
		get actionsInstrumentId() {
			return menuInstrumentId;
		},
		tooltipElementId: 'tile-details-tooltip'
	};

	const capacityText = $derived(`${board.profiles.length} of ${board.instrumentLimit} stocks`);
</script>

<div class="guest-board-screen">
	{#if dataMode === 'fixtures'}
		<p class="sample-data-notice" role="note">
			<strong>Sample data, not real prices.</strong>
			This server shows illustrative values for development.
		</p>
	{/if}

	<header class="board-toolbar">
		<div class="board-identity">
			<span class="wordmark">Parsell</span>
			<h1 class="board-title">{board.title}</h1>
			<span class="board-capacity" class:at-capacity={board.isFull}>{capacityText}</span>
		</div>
		<div class="board-controls">
			<fieldset class="view-switch">
				<legend class="visually-hidden">View</legend>
				{#each [{ view: 'by_sector', label: 'By sector' }, { view: 'equal', label: 'Equal' }] as option (option.view)}
					<label class:selected={board.view === option.view}>
						<input
							type="radio"
							name="board-view"
							value={option.view}
							checked={board.view === option.view}
							onchange={() => chooseView(option.view as BoardView)}
						/>
						{option.label}
					</label>
				{/each}
			</fieldset>
			<button
				bind:this={addButtonElement}
				type="button"
				class="add-button"
				aria-haspopup="dialog"
				onclick={() => (isAddDialogOpen = true)}
			>
				<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
					<path
						d="M8 3v10M3 8h10"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linecap="round"
					/>
				</svg>
				Add a stock
			</button>
		</div>
	</header>

	{#if connectionState === 'reconnecting'}
		<p class="connection-notice" role="status">
			Live prices paused: reconnecting to the server. Tiles show the last prices received.
		</p>
	{/if}

	<div class="notices" role="status" aria-live="polite">
		{#each notices as notice (notice.id)}
			<p class="notice">
				<span>{notice.message}</span>
				{#if notice.action}
					{@const action = notice.action}
					<button
						type="button"
						class="notice-action"
						onclick={() => {
							dismissNotice(notice.id);
							action.run();
						}}
					>
						{action.label}
					</button>
				{/if}
				<button
					type="button"
					class="notice-dismiss"
					aria-label="Dismiss"
					onclick={() => dismissNotice(notice.id)}
				>
					×
				</button>
			</p>
		{/each}
	</div>

	<main
		class="board-area"
		bind:this={boardAreaElement}
		bind:clientWidth={boardAreaWidth}
		bind:clientHeight={boardAreaHeight}
	>
		{#if board.loadState === 'failed'}
			<div class="board-message">
				<p>The board could not be loaded. Check that the Parsell server is running.</p>
				<button type="button" onclick={() => void loadBoard()}>Try again</button>
			</div>
		{:else if board.loadState === 'loading' && board.profiles.length === 0}
			<p class="board-message" role="status">Loading the board</p>
		{:else if board.profiles.length === 0}
			<div class="board-message">
				<p>Your board is empty. Use "Add a stock" to start one.</p>
				<button type="button" onclick={() => void board.resetToExampleBoard()}>
					Restore the example board
				</button>
			</div>
		{:else if board.view === 'by_sector'}
			<SectorTreemap
				profiles={board.profiles}
				width={boardAreaWidth}
				height={boardAreaHeight}
				{quoteStore}
				{clock}
				paletteName={preferences.paletteName}
				{interactions}
				{animateLayout}
				{animateTileEntry}
				{boardLabel}
			/>
		{:else}
			<EqualTileGrid
				profiles={board.profiles}
				width={boardAreaWidth}
				height={boardAreaHeight}
				{quoteStore}
				{clock}
				paletteName={preferences.paletteName}
				{interactions}
				{animateLayout}
				{animateTileEntry}
				{boardLabel}
			/>
		{/if}
	</main>

	<footer class="board-footer">
		<div class="legend-row">
			<label class="palette-setting">
				<span>Colors</span>
				<select
					value={preferences.paletteName}
					onchange={(event) =>
						preferences.choosePalette(event.currentTarget.value as ChangeColorPaletteName)}
				>
					{#each Object.entries(CHANGE_COLOR_PALETTES) as [paletteName, palette] (paletteName)}
						<option value={paletteName}>{palette.label}</option>
					{/each}
				</select>
			</label>
			<BoardLegend paletteName={preferences.paletteName} {marketSessions} />
		</div>
		<p class="saved-note">
			{#if board.persistenceWorks}
				Changes are saved in this browser only.
			{:else}
				This browser is not saving changes; they last until you close the page.
			{/if}
			{#if !board.followsExampleBoard}
				<button type="button" class="text-button" onclick={() => void board.resetToExampleBoard()}>
					Reset to the example board
				</button>
			{/if}
		</p>
	</footer>
</div>

{#if describedProfile}
	<FloatingPanel anchor={tooltipAnchor} role="tooltip" id={interactions.tooltipElementId}>
		<TileDetails
			profile={describedProfile}
			quoteCell={quoteStore.quoteCellFor(describedProfile.instrument_id)}
			{clock}
			sizeEstimated={board.view === 'by_sector' &&
				(areaWeights.get(describedProfile.instrument_id)?.sizeEstimated ?? false)}
		/>
	</FloatingPanel>
{/if}

{#if menuProfile}
	<TileMenu
		profile={menuProfile}
		quoteCell={quoteStore.quoteCellFor(menuProfile.instrument_id)}
		{clock}
		sizeEstimated={board.view === 'by_sector' &&
			(areaWeights.get(menuProfile.instrument_id)?.sizeEstimated ?? false)}
		anchor={menuAnchor}
		onRemove={() => removeInstrument(menuProfile.instrument_id)}
		onClose={closeTileMenu}
	/>
{/if}

<AddInstrumentDialog
	open={isAddDialogOpen}
	searchInstruments={services.searchInstruments}
	onChoose={addInstrumentFromSearch}
	onClose={() => (isAddDialogOpen = false)}
	boardInstrumentIds={board.instrumentIds}
	isBoardFull={board.isFull}
	instrumentLimit={board.instrumentLimit}
/>

<style>
	.guest-board-screen {
		display: flex;
		flex-direction: column;
		height: 100dvh;
		padding: 0.75rem 1rem 0.75rem;
		box-sizing: border-box;
		gap: 0.6rem;
	}

	.sample-data-notice,
	.connection-notice {
		margin: 0;
		padding: 0.45rem 0.75rem;
		border-radius: 8px;
		font-size: 0.8125rem;
		line-height: 1.4;
	}

	.sample-data-notice {
		border: 1px solid var(--sample-notice-border-color);
		background: var(--sample-notice-background-color);
		color: var(--text-color);
	}

	.connection-notice {
		border: 1px dashed var(--text-muted-color);
		color: var(--text-color);
	}

	.board-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem 1rem;
	}

	.board-identity {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 0.25rem 0.75rem;
		min-width: 0;
	}

	.wordmark {
		font-weight: 700;
		font-size: 1.0625rem;
		letter-spacing: -0.01em;
	}

	.board-title {
		margin: 0;
		font-size: 1rem;
		font-weight: 500;
		color: var(--text-color);
	}

	.board-capacity {
		font-size: 0.8125rem;
		color: var(--text-muted-color);
	}

	.board-capacity.at-capacity {
		color: var(--text-color);
	}

	.board-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
	}

	.view-switch {
		display: inline-flex;
		margin: 0;
		padding: 2px;
		border: 1px solid var(--control-border-color);
		border-radius: 8px;
		background: var(--control-background-color);
	}

	.view-switch label {
		position: relative;
		padding: 0.3rem 0.7rem;
		border-radius: 6px;
		font-size: 0.8125rem;
		cursor: pointer;
		color: var(--text-muted-color);
	}

	.view-switch label.selected {
		background: var(--control-selected-background-color);
		color: var(--text-color);
	}

	.view-switch input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}

	.view-switch label:has(input:focus-visible) {
		outline: 2px solid var(--focus-ring-color);
		outline-offset: 1px;
	}

	.legend-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 1rem;
	}

	.palette-setting {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.75rem;
		color: var(--text-muted-color);
	}

	select,
	.board-message button {
		padding: 0.3rem 0.5rem;
		border: 1px solid var(--control-border-color);
		border-radius: 6px;
		background: var(--control-background-color);
		color: var(--text-color);
		font: inherit;
		font-size: 0.8125rem;
	}

	.add-button {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.4rem 0.85rem;
		border: 1px solid var(--accent-border-color);
		border-radius: 8px;
		background: var(--accent-background-color);
		color: var(--accent-text-color);
		font: inherit;
		font-size: 0.875rem;
		font-weight: 600;
		cursor: pointer;
	}

	.add-button:hover {
		background: var(--accent-hover-background-color);
	}

	button:focus-visible,
	select:focus-visible {
		outline: 2px solid var(--focus-ring-color);
		outline-offset: 2px;
	}

	.notices {
		display: grid;
		gap: 0.4rem;
	}

	.notices:empty {
		display: none;
	}

	.notice {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin: 0;
		padding: 0.4rem 0.5rem 0.4rem 0.75rem;
		border: 1px solid var(--panel-border-color);
		border-radius: 8px;
		background: var(--panel-background-color);
		font-size: 0.8125rem;
	}

	.notice span {
		flex: 1;
	}

	.notice-action,
	.notice-dismiss,
	.text-button {
		border: 0;
		background: transparent;
		color: var(--link-color);
		font: inherit;
		cursor: pointer;
		padding: 0.15rem 0.35rem;
		border-radius: 4px;
	}

	.notice-action {
		font-weight: 600;
	}

	.notice-dismiss {
		color: var(--text-muted-color);
		font-size: 1rem;
		line-height: 1;
	}

	.board-area {
		position: relative;
		flex: 1;
		min-height: 12rem;
		overflow: hidden;
	}

	.board-message {
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 0.75rem;
		height: 100%;
		margin: 0;
		color: var(--text-muted-color);
		text-align: center;
	}

	.board-message p {
		margin: 0;
	}

	.board-footer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem 1rem;
	}

	.saved-note {
		margin: 0;
		font-size: 0.75rem;
		color: var(--text-muted-color);
	}

	@media (max-width: 640px) {
		.guest-board-screen {
			padding: 0.5rem;
			gap: 0.5rem;
		}

		.board-controls {
			width: 100%;
			justify-content: space-between;
		}
	}
</style>
