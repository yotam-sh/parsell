<!--
@component
The homepage: the guest's treemap (ADR 0007), framed as an app: an app bar with the one "Add a
stock" button (it opens the command palette, as Control+K or Command+K does anywhere), the
board's heading with each market's session, and the board in a card with its view switch,
color-blind setting and legend. Loads the example board or the guest's saved board and streams
live quotes over one WebSocket. Dependencies (API, storage, socket) are injectable so the
add-stock flow can be tested without a server.

Notices stay until dismissed or replaced (no time limit, WCAG 2.2.1) and are announced in a
live region. After a removal, Control+Z (Command+Z on a Mac) or the notice's Undo button puts
the stock back.

Known stocks the server has no price for stay on the board as gray "No price" tiles, and a note
above the board names them; identifiers the server does not know are hidden for this visit,
with a notice offering to remove them (docs/api/contract.md, snapshot lists).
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
	import { InstrumentQuoteStore } from '#lib/live/instrumentQuoteStore.svelte.ts';
	import {
		computeReconnectDelayMilliseconds,
		type LiveConnectionState
	} from '#lib/live/liveQuoteConnection.ts';
	import { PriceClock } from '#lib/live/priceClock.svelte.ts';
	import { reduceLiveServerMessage } from '#lib/live/reduceLiveServerMessage.ts';
	import {
		isReducedMotionPreferred,
		LAYOUT_ANIMATION_WINDOW_MILLISECONDS
	} from '#lib/motion/boardMotion.ts';
	import { ViewerPreferences } from '#lib/preferences/viewerPreferences.svelte.ts';
	import { describeSession, tickerOf } from '#lib/quotes/describeQuote.ts';
	import { describeUnpricedInstruments } from '#lib/quotes/describeUnpricedInstruments.ts';
	import { summarizeMarketSessions } from '#lib/quotes/summarizeMarketSessions.ts';
	import { resolveTileAreaWeights } from '#lib/treemap/layoutTreemapTiles.ts';
	import AddInstrumentDialog from './AddInstrumentDialog.svelte';
	import BoardLegend from './BoardLegend.svelte';
	import EqualTileGrid from './EqualTileGrid.svelte';
	import FloatingPanel from './FloatingPanel.svelte';
	import type { ScreenRectangle } from './placeFloatingPanel.ts';
	import {
		describePaletteShortcut,
		detectApplePlatform,
		isPaletteShortcut
	} from './keyboardPlatform.ts';
	import { isTextEntryElement } from './keyboardTargets.ts';
	import SectorTreemap from './SectorTreemap.svelte';
	import SessionIcon from './SessionIcon.svelte';
	import TileDetails from './TileDetails.svelte';
	import TileMenu from './TileMenu.svelte';
	import type { ScreenPoint, TileInteractions } from './tileInteractions';

	let { dependencies }: { dependencies: GuestBoardScreenDependencies } = $props();

	/** `source_provider` of quotes from the backend's fixture mode (illustrative values). */
	const SAMPLE_DATA_PROVIDER = 'fixtures';

	// The dependencies are fixed for the screen's lifetime.
	// svelte-ignore state_referenced_locally
	const services = dependencies;

	const board = new GuestBoardStore(services.storage, services);
	const preferences = new ViewerPreferences(services.storage);
	const quoteStore = new InstrumentQuoteStore();
	const clock = new PriceClock();
	let liveQuoteStream: LiveQuoteStream | null = null;

	/** The server's data mode from its last successful health check; `null` until one succeeds. */
	let dataMode = $state<DataMode | null>(null);
	/** Whether any quote received came from the fixture provider (sample data). */
	let hasReceivedSampleQuotes = $state(false);
	/**
	 * The sample-data notice fails closed: a failed health check never hides it while the
	 * quotes themselves say they are samples.
	 */
	const showsSampleData = $derived(dataMode === 'fixtures' || hasReceivedSampleQuotes);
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
	/** The pointer over the described tile, or `null` when it was reached by keyboard. */
	let tooltipPointer = $state<ScreenPoint | null>(null);
	/** The described tile's rectangle: the details card goes beside it, not over it. */
	let tooltipTileRectangle = $state<ScreenRectangle | null>(null);
	let menuInstrumentId = $state<InstrumentId | null>(null);
	let menuAnchor = $state<ScreenPoint>({ x: 0, y: 0 });
	let menuTileElement: HTMLElement | null = null;

	interface BoardNotice {
		id: number;
		message: string;
		action?: { label: string; run: () => void; undoesRemoval?: boolean };
	}
	let notices = $state<BoardNotice[]>([]);
	let nextNoticeId = 1;
	/** Most notices shown at once; a new one replaces the oldest. */
	const MAXIMUM_NOTICES = 3;
	/** What the live region says; notices are announced here, not by the visible list. */
	let announcement = $state('');

	// Detected once: the platform does not change while the page is open.
	const isApplePlatform = detectApplePlatform(
		typeof navigator === 'undefined' ? undefined : navigator
	);
	const undoShortcutName = isApplePlatform ? 'Command+Z' : 'Control+Z';
	const undoShortcutHint = isApplePlatform ? '⌘Z' : 'Ctrl+Z';
	const paletteShortcutHint = isApplePlatform ? '⌘K' : 'Ctrl K';
	const paletteShortcutNames = describePaletteShortcut(isApplePlatform);
	/** Where focus was before the palette opened; it goes back there when the palette closes. */
	let focusBeforePalette: HTMLElement | null = null;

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
	const marketSessions = $derived.by(() => {
		// Re-summarize whenever any session changes, even for cells this summary created.
		void quoteStore.sessionChangeCount;
		return summarizeMarketSessions(
			board.profiles.map((profile) => ({
				exchangeName: profile.exchange_name,
				instrumentId: profile.instrument_id,
				session: quoteStore.quoteCellFor(profile.instrument_id).session
			}))
		);
	});
	/** The note above the board naming shown stocks without a price, or `null`. */
	const unpricedInstrumentsNote = $derived(
		describeUnpricedInstruments(board.profiles, quoteStore.unpricedInstrumentIds)
	);
	const describedProfile = $derived(
		describedInstrumentId ? profilesById.get(describedInstrumentId) : undefined
	);
	const menuProfile = $derived(menuInstrumentId ? profilesById.get(menuInstrumentId) : undefined);

	onMount(() => {
		const stopClock = clock.start();
		liveQuoteStream = services.openLiveQuoteStream({
			onServerMessage: applyLiveServerMessage,
			onConnectionStateChange: (state) => {
				// The server may have restarted in another data mode: ask again.
				if (state === 'open' && connectionState === 'reconnecting') void checkHealthStatus();
				connectionState = state;
			}
		});
		// A saved board's instruments are known before its profiles load: start streaming now.
		if (board.savedInstrumentIds) liveQuoteStream.watchInstruments(board.savedInstrumentIds);
		void checkHealthStatus();
		void loadBoard();
		return () => {
			isScreenClosed = true;
			if (healthCheckRetryTimer !== null) clearTimeout(healthCheckRetryTimer);
			stopClock();
			liveQuoteStream?.close();
		};
	});

	// Watch exactly what the board shows, after every change (docs/api/contract.md).
	$effect(() => {
		const instrumentIds = board.instrumentIds;
		if (board.loadState === 'ready') liveQuoteStream?.watchInstruments(instrumentIds);
	});

	let isScreenClosed = false;
	let healthCheckAttempt = 0;
	let healthCheckRetryTimer: ReturnType<typeof setTimeout> | null = null;

	/**
	 * Ask the server whether it serves sample data. A failure keeps the last known answer and
	 * retries with the live connection's backoff (doubling, with jitter, up to 15 s).
	 */
	async function checkHealthStatus() {
		if (healthCheckRetryTimer !== null) clearTimeout(healthCheckRetryTimer);
		healthCheckRetryTimer = null;
		try {
			dataMode = (await services.fetchHealthStatus()).data_mode;
			healthCheckAttempt = 0;
		} catch {
			if (isScreenClosed) return;
			const delay = computeReconnectDelayMilliseconds(healthCheckAttempt, Math.random());
			healthCheckAttempt += 1;
			healthCheckRetryTimer = setTimeout(() => void checkHealthStatus(), delay);
		}
	}

	async function loadBoard() {
		try {
			const { unavailableInstrumentIds } = await board.load();
			if (unavailableInstrumentIds.length > 0) noticeHiddenInstruments(unavailableInstrumentIds);
			markTreemapVisibleWhenReady();
		} catch {
			// The board shows its failed state with a retry button.
		}
	}

	function applyLiveServerMessage(message: LiveServerMessage) {
		const startedAt = performance.now();
		const effect = reduceLiveServerMessage(quoteStore.storedQuotes, message);
		quoteStore.applyQuoteReplacements(effect.replacements);
		quoteStore.markInstrumentsUnpriced(effect.unpricedInstrumentIds);
		// Apply the DOM changes now, so the measure below covers the whole tick.
		flushSync();
		// Only the latest measure is kept, so a long session does not grow the timeline;
		// a PerformanceObserver still sees every one (frontend/README.md).
		performance.clearMeasures(APPLY_LIVE_MESSAGE_MEASURE);
		performance.measure(APPLY_LIVE_MESSAGE_MEASURE, {
			start: startedAt,
			detail: { type: message.type, quoteCount: effect.replacements.length }
		});
		if (
			!hasReceivedSampleQuotes &&
			effect.replacements.some(({ quote }) => quote.source_provider === SAMPLE_DATA_PROVIDER)
		) {
			hasReceivedSampleQuotes = true;
		}
		if (effect.unknownInstrumentIds.length > 0) {
			const hiddenProfiles = board.hideUnavailableInstruments(effect.unknownInstrumentIds);
			if (hiddenProfiles.length > 0) {
				noticeHiddenInstruments(hiddenProfiles.map((profile) => profile.instrument_id));
			}
		}
		if (effect.serverErrorMessage) {
			console.warn(`Live quotes: the server rejected a message: ${effect.serverErrorMessage}`);
		}
		if (message.type === 'snapshot') markTreemapVisibleWhenReady();
	}

	let treemapVisibleMarked = false;
	/**
	 * Record when the board first shows every tile in its settled state: with its price, or
	 * saying "No price" when the server has none (ADR 0005 budget).
	 */
	function markTreemapVisibleWhenReady() {
		if (treemapVisibleMarked || board.loadState !== 'ready' || board.profiles.length === 0) return;
		const isSettled = (instrumentId: InstrumentId) =>
			quoteStore.storedQuotes.has(instrumentId) ||
			quoteStore.unpricedInstrumentIds.has(instrumentId);
		if (!board.instrumentIds.every(isSettled)) return;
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

	/**
	 * Identifiers the server does not know (no profile, or listed as unknown by the live stream)
	 * are hidden for this visit, never removed for the guest: an identifier can come back, for
	 * example after a data-source fix (README, "Unknown instruments"). The guest may remove them
	 * explicitly. Known stocks without a price are not hidden: they stay as "No price" tiles.
	 */
	function noticeHiddenInstruments(instrumentIds: readonly string[]) {
		const tickers = instrumentIds.map(tickerOf).join(', ');
		const message =
			instrumentIds.length === 1
				? `Parsell no longer recognizes ${tickers} (it may have been delisted or renamed). It is hidden for this visit and stays on your board.`
				: `Parsell no longer recognizes ${tickers} (they may have been delisted or renamed). They are hidden for this visit and stay on your board.`;
		showNotice(message, {
			label: 'Remove from board',
			run: () => {
				board.removeHiddenInstruments(instrumentIds);
				showNotice(`Removed ${tickers} from your board.`);
			}
		});
	}

	function showNotice(message: string, action?: BoardNotice['action'], spokenMessage = message) {
		const notice: BoardNotice = { id: nextNoticeId++, message, action };
		notices = [...notices.slice(-(MAXIMUM_NOTICES - 1)), notice];
		// Cleared first, so the same words twice in a row are announced twice.
		announcement = '';
		void tick().then(() => (announcement = spokenMessage));
	}

	function dismissNotice(noticeId: number) {
		notices = notices.filter((notice) => notice.id !== noticeId);
	}

	function runNoticeAction(notice: BoardNotice) {
		dismissNotice(notice.id);
		notice.action?.run();
	}

	/**
	 * Control+Z (Command+Z on a Mac) anywhere on the page undoes the latest removal still
	 * offering Undo, except in text fields (they keep their own undo) and while the modal add
	 * dialog is open.
	 */
	function handleUndoShortcut(event: KeyboardEvent) {
		const isUndoShortcut =
			(event.ctrlKey || event.metaKey) &&
			!event.altKey &&
			!event.shiftKey &&
			event.key.toLowerCase() === 'z';
		// Text fields keep their own undo; the add dialog is modal.
		if (!isUndoShortcut || isAddDialogOpen || isTextEntryElement(event.target)) return;
		const undoNotice = notices.findLast((notice) => notice.action?.undoesRemoval);
		if (!undoNotice) return;
		event.preventDefault();
		runNoticeAction(undoNotice);
	}

	/**
	 * Control+K (Command+K, and only Command, on Apple platforms, where Control+K edits text)
	 * anywhere opens the add-stock palette, and closes it again when it is open. It works from
	 * text fields too: it is the page's one command shortcut.
	 */
	function handleGlobalKeydown(event: KeyboardEvent) {
		if (!isPaletteShortcut(event, isApplePlatform)) {
			handleUndoShortcut(event);
			return;
		}
		event.preventDefault();
		if (isAddDialogOpen) closeAddPalette();
		else openAddPalette();
	}

	function openAddPalette() {
		if (isAddDialogOpen) return;
		focusBeforePalette =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		isAddDialogOpen = true;
	}

	/** Close without adding: focus returns to where it was (the button, a tile), else the button. */
	function closeAddPalette() {
		if (!isAddDialogOpen) return;
		isAddDialogOpen = false;
		const returnTarget =
			focusBeforePalette?.isConnected && focusBeforePalette !== document.body
				? focusBeforePalette
				: addButtonElement;
		focusBeforePalette = null;
		void tick().then(() => returnTarget?.focus());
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
		const message = `Removed ${removed.profile.ticker} from your board.`;
		showNotice(
			message,
			{ label: 'Undo', run: () => restoreInstrument(removed), undoesRemoval: true },
			`${message} Press ${undoShortcutName} to undo.`
		);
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
			focusBeforePalette = null;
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
			tooltipTileRectangle = tileElement.getBoundingClientRect();
			tooltipPointer = pointer;
		},
		followPointer(pointer) {
			if (describedInstrumentId !== null) tooltipPointer = pointer;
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

	const capacityText = $derived(
		`${board.instrumentCount} of ${board.instrumentLimit} stocks` +
			(board.hiddenInstrumentIds.length > 0
				? `, ${board.hiddenInstrumentIds.length} hidden for now`
				: '')
	);
	/** The phone toolbar's short form ("20/25"); screen readers always get `capacityText`. */
	const shortCapacityText = $derived(`${board.instrumentCount}/${board.instrumentLimit}`);
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<div class="guest-board-screen">
	<header class="app-bar">
		<span class="brand">
			<svg class="brand-mark" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
				<rect x="1" y="1" width="10.5" height="18" rx="2.5" fill="currentColor" />
				<rect x="13" y="1" width="6" height="9.5" rx="2" fill="currentColor" opacity="0.6" />
				<rect x="13" y="12" width="6" height="7" rx="2" fill="currentColor" opacity="0.35" />
			</svg>
			<span class="wordmark">Parsell</span>
		</span>
		<!-- The sample-data notice sits in the app bar: always in view, without a row of its own. -->
		{#if showsSampleData}
			<p class="sample-data-notice" role="note">
				<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
					<circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5" />
					<path d="M8 7.25v4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
					<circle cx="8" cy="4.9" r="0.9" fill="currentColor" />
				</svg>
				<span>
					<strong>Sample data, not real prices.</strong>
					<span class="sample-data-detail">
						This server shows illustrative values for development.
					</span>
				</span>
			</p>
		{/if}
		<button
			bind:this={addButtonElement}
			type="button"
			class="add-button"
			aria-label="Add a stock"
			aria-haspopup="dialog"
			aria-keyshortcuts={paletteShortcutNames}
			onclick={openAddPalette}
		>
			<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
				<circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" stroke-width="1.6" />
				<path
					d="M10.5 10.5 14 14"
					stroke="currentColor"
					stroke-width="1.6"
					stroke-linecap="round"
				/>
			</svg>
			<!-- Phones show "Add"; the button's name stays "Add a stock" (it contains the visible words). -->
			<span class="add-button-label">Add <span class="add-label-rest">a stock</span></span>
			<kbd class="shortcut-key" aria-hidden="true">{paletteShortcutHint}</kbd>
		</button>
	</header>

	<section class="board-heading" aria-labelledby="board-title">
		<div class="board-heading-text">
			<h1 class="board-title" id="board-title">{board.title}</h1>
			{#if marketSessions.length > 0}
				<p class="market-sessions">
					{#each marketSessions as item (item.session)}
						{@const sessionWords = describeSession(item.session).toLowerCase()}
						<span class="market-session session-{item.session}">
							{#if item.session === 'regular' || item.session === 'closed'}
								<span class="session-dot" aria-hidden="true"></span>
							{:else}
								<!-- The chip's words name the session; the icon repeats them. -->
								<SessionIcon session={item.session} decorative />
							{/if}
							<!-- Phones show the short market name ("US"), so the chips stay on one line. -->
							<span class="exchange-names">{item.exchangeNames.join(', ')}: {sessionWords}</span>
							<span class="market-names">{item.marketNames.join(', ')}: {sessionWords}</span>
						</span>
					{/each}
				</p>
			{/if}
		</div>
		<div class="board-heading-meta">
			<!-- On phones the routine note gives way to the board; the warning and reset stay. -->
			<span class="saved-note" class:routine={board.persistenceWorks}>
				{#if board.persistenceWorks}
					Changes are saved in this browser only.
				{:else}
					This browser is not saving changes; they last until you close the page.
				{/if}
			</span>
			{#if !board.followsExampleBoard}
				<button type="button" class="text-button" onclick={() => void board.resetToExampleBoard()}>
					Reset to the example board
				</button>
			{/if}
		</div>
	</section>

	{#if connectionState === 'reconnecting'}
		<p class="connection-notice" role="status">
			Live prices paused: reconnecting to the server. Tiles show the last prices received.
		</p>
	{/if}

	<p class="visually-hidden" role="status">{announcement}</p>
	<div class="notices">
		{#each notices as notice (notice.id)}
			<p class="notice">
				<span>{notice.message}</span>
				{#if notice.action}
					<button
						type="button"
						class="notice-action"
						aria-keyshortcuts={notice.action.undoesRemoval ? 'Control+Z Meta+Z' : undefined}
						onclick={() => runNoticeAction(notice)}
					>
						{notice.action.label}
						{#if notice.action.undoesRemoval}
							<kbd class="shortcut-hint" aria-hidden="true">{undoShortcutHint}</kbd>
						{/if}
					</button>
				{/if}
				<button
					type="button"
					class="notice-dismiss"
					aria-label="Dismiss"
					onclick={() => dismissNotice(notice.id)}
				>
					<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
						<path
							d="M4.5 4.5l7 7M11.5 4.5l-7 7"
							stroke="currentColor"
							stroke-width="1.6"
							stroke-linecap="round"
						/>
					</svg>
				</button>
			</p>
		{/each}
	</div>

	<main class="board-card">
		<div class="board-card-header">
			<p class="board-description">
				{board.view === 'by_sector'
					? 'Grouped by sector, sized by market cap, colored by change'
					: 'Equal tiles in the order you added them, colored by change'}
			</p>
			<div class="board-controls">
				<span class="board-capacity" class:at-capacity={board.isFull}>
					<span class="capacity-full">{capacityText}</span>
					<span class="capacity-short" aria-hidden="true">{shortCapacityText}</span>
				</span>
				<button
					type="button"
					class="palette-switch"
					role="switch"
					aria-checked={preferences.paletteName === 'blue_orange'}
					onclick={() =>
						preferences.choosePalette(
							preferences.paletteName === 'blue_orange' ? 'red_green' : 'blue_orange'
						)}
				>
					<span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span>
					Color-blind safe
				</button>
				<fieldset class="view-switch" class:second-selected={board.view === 'equal'}>
					<legend class="visually-hidden">View</legend>
					<span class="view-switch-indicator" aria-hidden="true"></span>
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
			</div>
		</div>

		<!-- Names the stocks without a price, whose tiles are gray; announced when it appears.
		     The live region stays rendered while empty: one that enters the accessibility tree
		     together with its content is often not announced (NVDA with Chrome, for example). -->
		<p class="unpriced-note" aria-live="polite" aria-atomic="true">
			{#if unpricedInstrumentsNote}
				<span class="unpriced-swatch" aria-hidden="true"></span>
				<span>
					<span class="unpriced-headline">{unpricedInstrumentsNote.headline}</span>
					<span class="unpriced-detail">{unpricedInstrumentsNote.detail}</span>
				</span>
			{/if}
		</p>

		<!-- The tray: the board's recessed surface inside the card, so tiles stand out from it. -->
		<div class="board-tray">
			<div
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
			</div>
		</div>

		<footer class="board-card-footer">
			<BoardLegend paletteName={preferences.paletteName} />
		</footer>
	</main>
</div>

{#if describedProfile}
	<FloatingPanel
		anchor={tooltipPointer}
		anchorRectangle={tooltipTileRectangle}
		role="tooltip"
		id={interactions.tooltipElementId}
	>
		<TileDetails
			profile={describedProfile}
			quoteCell={quoteStore.quoteCellFor(describedProfile.instrument_id)}
			{clock}
			sizeEstimated={board.view === 'by_sector' &&
				(areaWeights.get(describedProfile.instrument_id)?.sizeEstimated ?? false)}
			paletteName={preferences.paletteName}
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
		paletteName={preferences.paletteName}
		anchor={menuAnchor}
		onRemove={() => removeInstrument(menuProfile.instrument_id)}
		onClose={closeTileMenu}
	/>
{/if}

<AddInstrumentDialog
	open={isAddDialogOpen}
	searchInstruments={services.searchInstruments}
	onChoose={addInstrumentFromSearch}
	onClose={closeAddPalette}
	boardInstrumentIds={board.instrumentIds}
	isBoardFull={board.isFull}
	instrumentLimit={board.instrumentLimit}
/>

<style>
	.guest-board-screen {
		display: flex;
		flex-direction: column;
		height: 100dvh;
		max-width: 1800px;
		margin: 0 auto;
		padding: 0.75rem 1.5rem 1.25rem;
		gap: 0.875rem;
	}

	/* An amber pill in the middle of the app bar: on every screen, never scrolled away from. */
	.sample-data-notice {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		min-width: 0;
		margin: 0 auto;
		padding: 0.3rem 0.8rem 0.3rem 0.65rem;
		border: 1px solid var(--sample-notice-border-color);
		border-radius: 999px;
		background: var(--sample-notice-background-color);
		color: var(--sample-notice-text-color);
		font-size: 0.8125rem;
		line-height: 1.3;
	}

	.sample-data-notice svg {
		flex: none;
	}

	.sample-data-notice strong {
		font-weight: 600;
	}

	.connection-notice {
		margin: 0;
		padding: 0.45rem 0.75rem;
		border: 1px dashed var(--text-muted-color);
		border-radius: var(--radius-medium);
		color: var(--text-color);
		font-size: 0.8125rem;
	}

	/* App bar: the brand on the left, the one add-stock command on the right. */
	.app-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		min-height: 2.75rem;
	}

	.brand {
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
		color: var(--text-color);
	}

	.wordmark {
		font-size: 1.0625rem;
		font-weight: 650;
		letter-spacing: -0.02em;
	}

	/* Looks like a search field, because it opens one: the palette. */
	.add-button {
		display: inline-flex;
		align-items: center;
		gap: 0.55rem;
		width: min(20rem, 100%);
		height: 2.375rem;
		padding: 0 0.4rem 0 0.75rem;
		border: 1px solid var(--control-border-color);
		border-radius: var(--radius-medium);
		background: var(--control-background-color);
		color: var(--text-muted-color);
		font: inherit;
		font-size: 0.875rem;
		cursor: pointer;
		box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.03);
		transition:
			border-color var(--duration-quick) var(--ease-out),
			background-color var(--duration-quick) var(--ease-out),
			color var(--duration-quick) var(--ease-out);
	}

	.add-button:hover {
		border-color: #3d424a;
		background: var(--control-hover-background-color);
		color: var(--text-color);
	}

	.add-button-label {
		flex: 1;
		text-align: left;
	}

	.shortcut-key {
		padding: 0.15rem 0.4rem;
		border: 1px solid var(--panel-border-color);
		border-radius: var(--radius-small);
		background: var(--card-background-color);
		color: var(--text-muted-color);
		font-size: 0.75rem;
		font-weight: 500;
		line-height: 1.2;
	}

	/* The board's heading: its name and which markets are open on one row, saving on the right. */
	.board-heading {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1.5rem;
	}

	.board-heading-text {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.board-title {
		margin: 0;
		font-size: 1.625rem;
		font-weight: 650;
		letter-spacing: -0.025em;
		line-height: 1.15;
	}

	.market-sessions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.5rem;
		margin: 0;
		font-size: 0.8125rem;
		color: var(--text-muted-color);
	}

	/* Full exchange names on wide screens, short market names on phones. */
	.market-names {
		display: none;
	}

	/* Each market's state as a chip, so it is stated, not only hinted by a dot. */
	.market-session {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		padding: 0.2rem 0.65rem 0.2rem 0.55rem;
		border: 1px solid var(--hairline-color);
		/* A pill on one line; still tidy when a long list of exchanges wraps on a phone. */
		border-radius: 0.9rem;
		background: var(--card-background-color);
		color: var(--text-color);
	}

	/* The chip's tint repeats its state: open green, extended hours amber, closed neutral. */
	.market-session.session-regular {
		border-color: rgb(76 195 138 / 0.35);
		background: rgb(76 195 138 / 0.08);
	}

	.market-session.session-pre_market,
	.market-session.session-post_market,
	.market-session.session-overnight {
		border-color: rgb(226 191 118 / 0.35);
		background: rgb(226 191 118 / 0.08);
	}

	.market-session :global(.session-icon) {
		width: 0.95em;
		height: 0.95em;
		color: var(--session-extended-color);
	}

	/* The dot repeats what the words say (open, extended hours, closed); it is not the cue. */
	.session-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--session-extended-color);
	}

	.session-regular .session-dot {
		background: var(--session-open-color);
		box-shadow: 0 0 0 3px rgb(76 195 138 / 0.18);
	}

	.session-closed .session-dot {
		background: transparent;
		box-shadow: inset 0 0 0 1.5px var(--session-closed-color);
	}

	.board-heading-meta {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.15rem;
		text-align: right;
	}

	/* How full the board is, in the card's toolbar next to the controls that change it. */
	.board-capacity {
		font-size: 0.8125rem;
		font-weight: 550;
		color: var(--text-color);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.capacity-short {
		display: none;
	}

	.board-capacity.at-capacity {
		color: var(--sample-notice-text-color);
	}

	.saved-note {
		font-size: 0.75rem;
		color: var(--text-subtle-color);
	}

	/* The board card (R03-led direction): the treemap with its own header and legend. */
	.board-card {
		position: relative;
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
		padding: 0.625rem 0.75rem 0.75rem;
		border: 1px solid var(--card-edge-color);
		border-radius: var(--radius-large);
		/* Lit from above: a touch lighter at the top edge, the card color everywhere else. */
		background:
			linear-gradient(to bottom, rgb(255 255 255 / 0.025), transparent 6rem),
			var(--card-background-color);
		box-shadow: var(--shadow-card);
	}

	.board-card-header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
		padding: 0 0.25rem 0.625rem;
	}

	.board-description {
		margin: 0;
		font-size: 0.8125rem;
		color: var(--text-muted-color);
	}

	.board-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.palette-switch {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.3rem 0.4rem;
		border: 0;
		border-radius: var(--radius-small);
		background: transparent;
		color: var(--text-muted-color);
		font: inherit;
		font-size: 0.8125rem;
		cursor: pointer;
		transition: color var(--duration-quick) var(--ease-out);
	}

	.palette-switch:hover,
	.palette-switch[aria-checked='true'] {
		color: var(--text-color);
	}

	.switch-track {
		position: relative;
		width: 1.75rem;
		height: 1rem;
		border-radius: 999px;
		background: var(--control-selected-background-color);
		box-shadow: inset 0 0 0 1px #3d424a;
		transition: background-color var(--duration-medium) var(--ease-out);
	}

	.switch-thumb {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 12px;
		height: 12px;
		border-radius: 50%;
		background: var(--text-muted-color);
		transition:
			translate var(--duration-medium) var(--ease-out),
			background-color var(--duration-medium) var(--ease-out);
	}

	.palette-switch[aria-checked='true'] .switch-track {
		background: var(--focus-ring-color);
		box-shadow: none;
	}

	.palette-switch[aria-checked='true'] .switch-thumb {
		translate: 12px 0;
		background: var(--page-background-color);
	}

	/* Segmented control; the indicator glides to the chosen view (cheap: transform only). */
	.view-switch {
		position: relative;
		display: grid;
		grid-template-columns: 1fr 1fr;
		margin: 0;
		padding: 3px;
		border: 1px solid var(--hairline-color);
		border-radius: var(--radius-medium);
		background: var(--page-background-color);
	}

	.view-switch-indicator {
		position: absolute;
		top: 3px;
		bottom: 3px;
		left: 3px;
		width: calc(50% - 3px);
		border-radius: 7px;
		background: var(--control-selected-background-color);
		box-shadow:
			inset 0 1px 0 rgb(255 255 255 / 0.06),
			0 1px 2px rgb(0 0 0 / 0.4);
		transition: translate var(--duration-medium) var(--ease-out);
	}

	.view-switch.second-selected .view-switch-indicator {
		translate: 100% 0;
	}

	.view-switch label {
		position: relative;
		z-index: 1;
		padding: 0.3rem 0.9rem;
		border-radius: 7px;
		font-size: 0.8125rem;
		font-weight: 500;
		text-align: center;
		white-space: nowrap;
		cursor: pointer;
		color: var(--text-muted-color);
		transition: color var(--duration-quick) var(--ease-out);
	}

	.view-switch label.selected,
	.view-switch label:hover {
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

	/* A quiet line above the board, with a swatch of the gray "No price" tile it explains. */
	.unpriced-note {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		margin: 0 0 0.5rem;
		padding: 0 0.25rem;
		font-size: 0.8125rem;
		line-height: 1.4;
		color: var(--text-muted-color);
	}

	/* Empty, it takes no space but stays rendered, so its first content is announced. */
	.unpriced-note:empty {
		margin: 0;
	}

	/* A miniature gray tile: wider than tall, filled, without an outline, and level with the
	   first line, so it reads as a sample of the tiles rather than as a checkbox to tick. */
	.unpriced-swatch {
		flex: none;
		align-self: flex-start;
		width: 1.1rem;
		height: 0.75rem;
		margin-top: calc((1lh - 0.75rem) / 2);
		border-radius: 3px;
		background: var(--unpriced-tile-background-color);
	}

	.unpriced-headline {
		color: var(--text-color);
	}

	.board-message button {
		padding: 0.4rem 0.75rem;
		border: 1px solid var(--control-border-color);
		border-radius: var(--radius-small);
		background: var(--control-background-color);
		color: var(--text-color);
		font: inherit;
		font-size: 0.8125rem;
		cursor: pointer;
	}

	button:focus-visible {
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
		padding: 0.4rem 0.4rem 0.4rem 0.85rem;
		border: 1px solid var(--panel-border-color);
		border-radius: var(--radius-medium);
		background: var(--raised-background-color);
		box-shadow: var(--shadow-card);
		font-size: 0.8125rem;
	}

	.notice span {
		flex: 1;
	}

	.notice-action,
	.notice-dismiss,
	.text-button {
		display: inline-flex;
		align-items: center;
		gap: 0.4em;
		border: 0;
		background: transparent;
		color: var(--link-color);
		font: inherit;
		cursor: pointer;
		padding: 0.25rem 0.45rem;
		border-radius: var(--radius-small);
	}

	.notice-action:hover,
	.notice-dismiss:hover {
		background: var(--control-hover-background-color);
	}

	.text-button {
		padding: 0;
		font-size: 0.75rem;
	}

	.notice-action {
		font-weight: 600;
	}

	.shortcut-hint {
		font-weight: 400;
		color: var(--text-muted-color);
	}

	.notice-dismiss {
		color: var(--text-muted-color);
	}

	/*
	 * The board's recessed tray: darker than the card, shaded at its top inner edge, so the card
	 * reads as lifted off the page and the tiles as raised off the tray.
	 */
	.board-tray {
		display: flex;
		flex: 1;
		min-height: 0;
		padding: 6px;
		border-radius: 12px;
		background: var(--board-background-color);
		box-shadow: var(--shadow-tray);
	}

	.board-area {
		position: relative;
		flex: 1;
		min-width: 0;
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

	.board-card-footer {
		padding: 0.7rem 0.25rem 0;
	}

	@media (prefers-reduced-motion: reduce) {
		.view-switch-indicator,
		.switch-thumb,
		.switch-track {
			transition: none;
		}
	}

	/*
	 * Phones: the chrome is compact so the board starts in the top quarter of the screen; the
	 * page scrolls and the board takes most of the first screen.
	 */
	@media (max-width: 640px) {
		.guest-board-screen {
			height: auto;
			min-height: 100dvh;
			padding: 0.5rem 0.75rem 1rem;
			gap: 0.5rem;
		}

		/* The app bar holds the mark, the sample-data pill and a short "Add" in one row. */
		.app-bar {
			gap: 0.5rem;
			min-height: 2.25rem;
		}

		.wordmark,
		.add-label-rest {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}

		.sample-data-notice {
			padding: 0.25rem 0.6rem 0.25rem 0.5rem;
			font-size: 0.75rem;
			white-space: nowrap;
		}

		/* The first sentence carries the warning; the second waits for wider screens. */
		.sample-data-detail {
			display: none;
		}

		.add-button {
			flex: none;
			width: auto;
			height: 2.125rem;
			padding-right: 0.75rem;
		}

		.shortcut-key {
			display: none;
		}

		.board-heading {
			gap: 0.25rem;
		}

		.board-heading-text {
			gap: 0.35rem 0.75rem;
		}

		.board-title {
			font-size: 1.25rem;
		}

		/*
		 * Short market names ("US", "Tel Aviv") instead of every exchange keep the chips on one
		 * line on most phones; on the narrowest they wrap rather than run off the screen.
		 */
		.market-sessions {
			gap: 0.35rem;
			font-size: 0.75rem;
		}

		.market-session {
			padding: 0.1rem 0.5rem 0.1rem 0.45rem;
			gap: 0.35rem;
			white-space: nowrap;
		}

		.exchange-names {
			display: none;
		}

		.market-names {
			display: inline;
		}

		.board-heading-meta {
			flex-direction: row;
			flex-wrap: wrap;
			align-items: baseline;
			gap: 0.15rem 0.6rem;
			text-align: left;
		}

		/* The routine "saved in this browser" note gives way; a warning or reset still shows. */
		.saved-note.routine {
			display: none;
		}

		/*
		 * The card's toolbar (count, color-blind switch, view switch) comes first and its
		 * description moves under the legend, so the board starts right below the toolbar.
		 */
		.board-card {
			flex: none;
			padding: 0.375rem 0.375rem 0.625rem;
			border-radius: 14px;
		}

		.board-card-header {
			display: contents;
		}

		.board-controls {
			order: 0;
			flex-wrap: nowrap;
			justify-content: space-between;
			gap: 0.5rem;
			padding: 0 0 0.375rem 0.3rem;
		}

		.board-capacity {
			font-size: 0.75rem;
		}

		/* The short count shows; the full one stays for screen readers. */
		.capacity-full {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}

		.capacity-short {
			display: inline;
		}

		.palette-switch {
			font-size: 0.75rem;
			padding: 0.25rem 0.2rem;
		}

		.board-tray {
			order: 1;
			flex: none;
			padding: 4px;
			border-radius: 10px;
		}

		.board-area {
			flex: none;
			width: 100%;
			/*
			 * The rest of the first screen below the compact chrome (about 10rem), less the first row
			 * of the legend, which stays in view; never shorter than 30rem.
			 */
			height: max(30rem, calc(100dvh - 12.5rem));
		}

		.board-card-footer {
			order: 2;
			padding-inline: 0.25rem;
		}

		/* Above the board, under the toolbar; the second sentence waits for wider screens. */
		.unpriced-note {
			order: 0;
			margin-bottom: 0.375rem;
			font-size: 0.75rem;
		}

		.unpriced-detail {
			display: none;
		}

		.board-description {
			order: 3;
			margin-top: 0.4rem;
			padding-inline: 0.25rem;
			font-size: 0.75rem;
		}

		.view-switch label {
			padding: 0.25rem 0.65rem;
			font-size: 0.75rem;
		}
	}

	/*
	 * Under about 360 px (in rem, so a larger default font moves the switch with it) the mark,
	 * the whole warning and "Add" no longer fit one row. The warning takes a row of its own
	 * rather than be clipped, and may wrap there as a last resort: it must always be readable.
	 */
	@media (max-width: 22.4375rem) {
		.app-bar {
			flex-wrap: wrap;
			row-gap: 0;
		}

		/* A zero-height full-width item ends the first row, so the warning starts the second. */
		.app-bar::after {
			content: '';
			order: 1;
			flex-basis: 100%;
		}

		.sample-data-notice {
			order: 2;
			margin: 0.375rem 0 0;
			white-space: normal;
		}
	}
</style>
