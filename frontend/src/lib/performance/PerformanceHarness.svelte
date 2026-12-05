<!--
@component
Performance harness (not linked from the app). Renders a synthetic board with the real tile and
view components and exposes measurement functions on `window.parsellPerformanceHarness` for the
budget measurements in frontend/README.md. Query parameters: `tiles` (default 200), `view`
(`by_sector` or `equal`). Served at `/dev/performance-harness` only in the dev server and in
harness builds; a normal production build does not contain it (vite.config.ts).
-->
<script lang="ts">
	import { flushSync, onMount } from 'svelte';
	import { page } from '$app/state';
	import type { InstrumentProfile } from '#lib/api/types.ts';
	import EqualTileGrid from '#lib/components/EqualTileGrid.svelte';
	import SectorTreemap from '#lib/components/SectorTreemap.svelte';
	import type { TileInteractions } from '#lib/components/tileInteractions.ts';
	import { InstrumentQuoteStore } from '#lib/live/instrumentQuoteStore.svelte.ts';
	import { PriceClock } from '#lib/live/priceClock.svelte.ts';
	import { reduceLiveServerMessage } from '#lib/live/reduceLiveServerMessage.ts';
	import { LAYOUT_ANIMATION_WINDOW_MILLISECONDS } from '#lib/motion/boardMotion.ts';
	import {
		buildSyntheticBoard,
		createSeededRandom,
		moveSyntheticQuote
	} from '#lib/performance/syntheticBoard.ts';

	const BOARD_WIDTH = 1400;
	const BOARD_HEIGHT = 820;

	const tileCount = Number(page.url.searchParams.get('tiles') ?? 200);
	const view = page.url.searchParams.get('view') === 'equal' ? 'equal' : 'by_sector';
	const syntheticBoard = buildSyntheticBoard(tileCount);
	const quoteStore = new InstrumentQuoteStore();
	const clock = new PriceClock();
	const random = createSeededRandom(7);

	let profiles = $state.raw<InstrumentProfile[]>(syntheticBoard.profiles);
	let animateLayout = $state(false);
	let animateTileEntry = $state(false);
	let boardElement: HTMLDivElement | undefined = $state();

	quoteStore.applyQuoteReplacements(
		reduceLiveServerMessage(quoteStore.storedQuotes, {
			type: 'snapshot',
			quotes: syntheticBoard.quotes,
			unpriced_instrument_ids: [],
			unknown_instrument_ids: []
		}).replacements
	);

	const interactions: TileInteractions = {
		showDetails() {},
		followPointer() {},
		hideDetails() {},
		openActions() {},
		removeInstrument() {},
		describedInstrumentId: null,
		actionsInstrumentId: null,
		tooltipElementId: 'harness-tooltip'
	};

	function nextFrame(): Promise<number> {
		return new Promise((resolve) => requestAnimationFrame(resolve));
	}

	function summarize(durations: number[]) {
		const sorted = [...durations].sort((first, second) => first - second);
		const at = (fraction: number) =>
			sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))] ?? 0;
		return {
			samples: sorted.length,
			median: at(0.5),
			p95: at(0.95),
			max: sorted[sorted.length - 1] ?? 0
		};
	}

	/**
	 * Time from applying one `updates` message to the DOM, styles and layout being up to date
	 * (script + style + layout; paint and compositing happen afterwards, off this measure).
	 */
	async function measureTicks(iterations: number, quotesPerMessage: number) {
		const durations: number[] = [];
		for (let iteration = 0; iteration < iterations; iteration += 1) {
			await nextFrame();
			const movedQuotes = Array.from({ length: quotesPerMessage }, () => {
				const profile = profiles[Math.floor(random() * profiles.length)] as InstrumentProfile;
				return moveSyntheticQuote(
					quoteStore.storedQuotes.get(profile.instrument_id) ?? syntheticBoard.quotes[0]!,
					random
				);
			});
			const startedAt = performance.now();
			const effect = reduceLiveServerMessage(quoteStore.storedQuotes, {
				type: 'updates',
				quotes: movedQuotes
			});
			quoteStore.applyQuoteReplacements(effect.replacements);
			flushSync();
			boardElement?.getBoundingClientRect(); // force style and layout now
			durations.push(performance.now() - startedAt);
		}
		return summarize(durations);
	}

	/**
	 * Frame intervals while tiles glide after one remove and one re-add, the cost of the change's
	 * first frame (commit), and the cost of refitting labels once the glide ends (settle).
	 */
	async function measureRelayout(rounds: number) {
		const frameIntervals: number[] = [];
		const commitDurations: number[] = [];
		const settleDurations: number[] = [];
		const longAnimationFrames: number[] = [];
		const observer =
			typeof PerformanceObserver !== 'undefined' &&
			PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')
				? new PerformanceObserver((list) => {
						for (const entry of list.getEntries()) longAnimationFrames.push(entry.duration);
					})
				: null;
		observer?.observe({ type: 'long-animation-frame' });
		animateTileEntry = true;
		for (let round = 0; round < rounds; round += 1) {
			for (const change of ['remove', 'add'] as const) {
				await nextFrame();
				const removedProfile =
					syntheticBoard.profiles[(round * 37) % syntheticBoard.profiles.length]!;
				const commitStartedAt = performance.now();
				animateLayout = true;
				profiles =
					change === 'remove'
						? profiles.filter((profile) => profile.instrument_id !== removedProfile.instrument_id)
						: [...profiles, removedProfile];
				flushSync();
				boardElement?.getBoundingClientRect(); // style and layout of the change itself
				commitDurations.push(performance.now() - commitStartedAt);
				let previousFrame = await nextFrame();
				const stopAt = previousFrame + LAYOUT_ANIMATION_WINDOW_MILLISECONDS + 200;
				while (previousFrame < stopAt) {
					const frame = await nextFrame();
					frameIntervals.push(frame - previousFrame);
					previousFrame = frame;
				}
				// The glide is over: labels refit to the new sizes (deferred work, measured too).
				const settleStartedAt = performance.now();
				animateLayout = false;
				flushSync();
				boardElement?.getBoundingClientRect();
				settleDurations.push(performance.now() - settleStartedAt);
			}
		}
		observer?.disconnect();
		const summary = summarize(frameIntervals);
		return {
			...summary,
			commit: summarize(commitDurations),
			commitDurations,
			settle: summarize(settleDurations),
			framesOver20Milliseconds: frameIntervals.filter((interval) => interval > 20).length,
			longAnimationFrames: longAnimationFrames.length,
			longestAnimationFrame: Math.max(0, ...longAnimationFrames)
		};
	}

	onMount(() => {
		const stopClock = clock.start();
		(window as unknown as Record<string, unknown>).parsellPerformanceHarness = {
			tileCount,
			view,
			measureTicks,
			measureRelayout
		};
		return stopClock;
	});
</script>

<svelte:head><title>Parsell performance harness</title></svelte:head>

<div class="harness" bind:this={boardElement} data-ready="true">
	{#if view === 'by_sector'}
		<SectorTreemap
			{profiles}
			width={BOARD_WIDTH}
			height={BOARD_HEIGHT}
			{quoteStore}
			{clock}
			paletteName="red_green"
			{interactions}
			{animateLayout}
			{animateTileEntry}
			boardLabel="Synthetic board"
		/>
	{:else}
		<EqualTileGrid
			{profiles}
			width={BOARD_WIDTH}
			height={BOARD_HEIGHT}
			{quoteStore}
			{clock}
			paletteName="red_green"
			{interactions}
			{animateLayout}
			{animateTileEntry}
			boardLabel="Synthetic board"
		/>
	{/if}
</div>

<style>
	.harness {
		padding: 8px;
	}
</style>
